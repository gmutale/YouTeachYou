import {
  buildAgentStepSystemPrompt,
  buildAgentStepUserMessage,
  buildPlanSystemPrompt,
  buildPlanUserMessage,
  normalizeBuildPlan,
} from "../prompts.ts";
import {
  AiProviderError,
  type AgentApiAction,
  type AiAttachmentInput,
  type AiProviderAdapter,
  type AiProviderConfig,
  type AiUsageMetrics,
  type GeneratePlanInput,
  type GeneratePlanOutput,
  type RunAgentStepInput,
  type RunAgentStepOutput,
} from "../types.ts";

interface ChatCompletionResponse {
  choices?: {
    message?: {
      content?: string | null;
    };
  }[];
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
  };
  error?: {
    message?: string;
    code?: string;
  };
}

function extractJsonObject(raw: string): unknown {
  const trimmed = raw.trim();
  // Strip optional markdown code fences if a model emits them despite json_object mode
  const fenced = /^```(?:json)?\s*([\s\S]*?)```$/i.exec(trimmed);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  try {
    return JSON.parse(candidate);
  } catch {
    const firstBrace = candidate.indexOf("{");
    const lastBrace = candidate.lastIndexOf("}");
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      return JSON.parse(candidate.slice(firstBrace, lastBrace + 1));
    }
    throw new AiProviderError(
      "The AI provider returned a response that could not be read as JSON.",
      502,
      "AI_INVALID_JSON",
    );
  }
}

function buildUserContent(
  text: string,
  attachments: AiAttachmentInput[],
): string | Array<Record<string, unknown>> {
  const images = attachments.filter((a) => Boolean(a.imageDataUrl));
  if (images.length === 0) return text;

  const parts: Array<Record<string, unknown>> = [{ type: "text", text }];
  for (const img of images.slice(0, 3)) {
    parts.push({
      type: "image_url",
      image_url: { url: img.imageDataUrl },
    });
  }
  return parts;
}

export function createOpenAiCompatibleAdapter(
  config: AiProviderConfig,
): AiProviderAdapter {
  async function callChatJson(params: {
    systemPrompt: string;
    userMessage: string;
    attachments: AiAttachmentInput[];
    signal?: AbortSignal;
  }): Promise<{ parsed: unknown; usage: AiUsageMetrics }> {
    const endpoint = `${config.baseUrl.replace(/\/+$/, "")}/chat/completions`;
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (config.apiKey) {
      headers.Authorization = `Bearer ${config.apiKey}`;
    }

    const inputChars =
      params.systemPrompt.length + params.userMessage.length;
    const startedAt = Date.now();

    const body = {
      model: config.model,
      temperature: 0.4,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: params.systemPrompt },
        {
          role: "user",
          content: buildUserContent(params.userMessage, params.attachments),
        },
      ],
    };

    let res: Response;
    try {
      res = await fetch(endpoint, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
        signal: params.signal,
      });
    } catch (err) {
      if (params.signal?.aborted) {
        throw new AiProviderError("Build was stopped.", 499, "BUILD_ABORTED");
      }
      throw new AiProviderError(
        `Could not connect to AI provider: ${err instanceof Error ? err.message : "network error"}`,
        502,
        "AI_NETWORK_ERROR",
      );
    }

    const latencyMs = Date.now() - startedAt;
    const data = (await res
      .json()
      .catch(() => null)) as ChatCompletionResponse | null;

    if (!res.ok) {
      const msg =
        data?.error?.message ||
        `AI provider returned HTTP ${res.status}.`;
      throw new AiProviderError(msg, res.status === 429 ? 429 : 502, "AI_UPSTREAM_ERROR");
    }

    const rawText = data?.choices?.[0]?.message?.content ?? "";
    if (!rawText.trim()) {
      throw new AiProviderError(
        "AI provider returned an empty response.",
        502,
        "AI_EMPTY_RESPONSE",
      );
    }

    const parsed = extractJsonObject(rawText);
    const usage: AiUsageMetrics = {
      provider: config.provider,
      model: config.model,
      inputChars,
      outputChars: rawText.length,
      ...(typeof data?.usage?.prompt_tokens === "number"
        ? { inputTokens: data.usage.prompt_tokens }
        : {}),
      ...(typeof data?.usage?.completion_tokens === "number"
        ? { outputTokens: data.usage.completion_tokens }
        : {}),
      ...(typeof data?.usage?.total_tokens === "number"
        ? { totalTokens: data.usage.total_tokens }
        : {}),
      latencyMs,
    };

    return { parsed, usage };
  }

  return {
    name: config.provider || "openai-compatible",

    async generatePlan(input: GeneratePlanInput): Promise<GeneratePlanOutput> {
      const systemPrompt = buildPlanSystemPrompt(input);
      const userMessage = buildPlanUserMessage(input);
      const { parsed, usage } = await callChatJson({
        systemPrompt,
        userMessage,
        attachments: input.attachments,
        signal: input.signal,
      });
      const plan = normalizeBuildPlan(
        parsed,
        input.prompt,
        input.universityContext,
      );
      return { plan, usage };
    },

    async runAgentStep(input: RunAgentStepInput): Promise<RunAgentStepOutput> {
      const systemPrompt = buildAgentStepSystemPrompt(input);
      const userMessage = buildAgentStepUserMessage(input);
      const { parsed, usage } = await callChatJson({
        systemPrompt,
        userMessage,
        attachments: input.attachments,
        signal: input.signal,
      });

      const obj =
        parsed && typeof parsed === "object" && !Array.isArray(parsed)
          ? (parsed as Record<string, unknown>)
          : {};

      const done = Boolean(obj.done);
      const message =
        typeof obj.message === "string" && obj.message.trim()
          ? obj.message.trim()
          : done
            ? "Finished building drafts."
            : "Running next step.";
      const progressLabel =
        typeof obj.progressLabel === "string" && obj.progressLabel.trim()
          ? obj.progressLabel.trim()
          : undefined;

      if (done) {
        return { done: true, message, progressLabel, usage };
      }

      const rawAction =
        obj.action && typeof obj.action === "object" && !Array.isArray(obj.action)
          ? (obj.action as Record<string, unknown>)
          : null;

      if (!rawAction) {
        return {
          done: true,
          message,
          progressLabel,
          usage,
        };
      }

      const methodRaw = String(rawAction.method ?? "POST").toUpperCase();
      const method: AgentApiAction["method"] =
        methodRaw === "PATCH" || methodRaw === "PUT" || methodRaw === "DELETE"
          ? methodRaw
          : "POST";
      const pathStr = typeof rawAction.path === "string" ? rawAction.path.trim() : "";

      const action: AgentApiAction = {
        method,
        path: pathStr,
        ...(rawAction.body &&
        typeof rawAction.body === "object" &&
        !Array.isArray(rawAction.body)
          ? { body: rawAction.body as Record<string, unknown> }
          : {}),
        ...(typeof rawAction.uploadAttachmentId === "string"
          ? { uploadAttachmentId: rawAction.uploadAttachmentId.trim() }
          : {}),
        ...(typeof rawAction.uploadUniversityId === "string"
          ? { uploadUniversityId: rawAction.uploadUniversityId.trim() }
          : {}),
        ...(typeof rawAction.uploadCourseId === "string"
          ? { uploadCourseId: rawAction.uploadCourseId.trim() }
          : {}),
        progressLabel:
          typeof rawAction.progressLabel === "string" &&
          rawAction.progressLabel.trim()
            ? rawAction.progressLabel.trim()
            : progressLabel || message,
      };

      return {
        done: false,
        message,
        progressLabel: action.progressLabel,
        action,
        usage,
      };
    },
  };
}
