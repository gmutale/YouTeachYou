# Swappable AI Provider Layer (`src/lib/ai/`)

Prompt-to-build routes every AI call through one small interface in [`src/lib/ai/types.ts`](../src/lib/ai/types.ts):

```ts
export interface AiProviderAdapter {
  readonly name: string;
  generatePlan(input: GeneratePlanInput): Promise<GeneratePlanOutput>;
  runAgentStep(input: RunAgentStepInput): Promise<RunAgentStepOutput>;
}
```

The rest of the platform — the build manager, the `/api/v1/`-only agent runner, the limits, the usage log, and the UI — never talks to any AI vendor directly.

## Configuration

Configure the active provider and safety limits with environment variables:

| Variable | Default | Purpose |
| --- | --- | --- |
| `YTY_AI_PROVIDER` | `openai-compatible` | Adapter name registered in `src/lib/ai/registry.ts` |
| `YTY_AI_BASE_URL` | `https://api.openai.com/v1` | Provider base URL (e.g. `http://localhost:11434/v1` for self-hosted Ollama) |
| `YTY_AI_API_KEY` | *(empty)* | API key (optional for local/self-hosted servers) |
| `YTY_AI_MODEL` | `gpt-4o-mini` | Model identifier understood by that provider |
| `YTY_AI_DAILY_BUILD_LIMIT` | `10` | Maximum builds per creator per UTC day |
| `YTY_AI_MAX_COURSES_PER_BUILD` | `6` | Maximum new courses created in one build |
| `YTY_AI_MAX_LESSONS_PER_BUILD` | `30` | Maximum lessons & projects created in one build |
| `YTY_AI_MAX_QUIZZES_PER_BUILD` | `12` | Maximum quizzes created in one build |
| `YTY_AI_MAX_STEPS_PER_BUILD` | `60` | Maximum API steps executed in one build |

## Using Command Code or your own server with the launch adapter

The launch adapter (`src/lib/ai/adapters/openaiCompatible.ts`) works out of the box with any server exposing `/chat/completions` (Command Code, Ollama, vLLM, LiteLLM, LM Studio, OpenRouter, OpenAI, etc.):

```bash
# Command Code Provider API (supports /chat/completions models such as google/gemini-3.8-flash)
YTY_AI_PROVIDER=openai-compatible
YTY_AI_BASE_URL=https://api.commandcode.ai/provider/v1
YTY_AI_API_KEY=...
YTY_AI_MODEL=google/gemini-3.8-flash
```

Or with a self-hosted Ollama server:

```bash
YTY_AI_PROVIDER=openai-compatible
YTY_AI_BASE_URL=http://127.0.0.1:11434/v1
YTY_AI_MODEL=llama3.2
```

## Adding a new provider adapter

Switching to a provider with a different wire protocol (such as Anthropic Messages, native Gemini API, or a custom in-house model server) requires only **one new adapter file**, one registration line, and updated environment variables:

1. Create `src/lib/ai/adapters/<providerName>.ts` exporting a factory `(config: AiProviderConfig) => AiProviderAdapter` that implements `generatePlan(input)` and `runAgentStep(input)`. Reuse `buildPlanSystemPrompt`, `buildPlanUserMessage`, `buildAgentStepSystemPrompt`, `buildAgentStepUserMessage`, and `normalizeBuildPlan` from `src/lib/ai/prompts.ts` so the platform teaching stance, children's safety rules, and language matching stay consistent across providers.
2. Register the adapter in `src/lib/ai/registry.ts`:
   ```ts
   import { createMyProviderAdapter } from "./adapters/myProvider.ts";
   // inside registry map (or call registerAiAdapter("my-provider", createMyProviderAdapter))
   ```
3. Update `.env.local` (or production environment):
   ```bash
   YTY_AI_PROVIDER=my-provider
   YTY_AI_BASE_URL=https://api.my-provider.example/v1
   YTY_AI_API_KEY=...
   YTY_AI_MODEL=my-model
   ```

Nothing else in the runner, API routes, limits, usage logging, or UI needs to change.
