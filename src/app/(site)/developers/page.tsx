import fs from "node:fs";
import path from "node:path";
import { DevelopersGuide } from "@/components/DevelopersGuide";
import { getOpenApiSpec } from "@/lib/openapiSpec";

function extractTaggedCodeBlock(markdown: string, tag: string): string {
  const regex = /```[a-zA-Z0-9_-]*\n([\s\S]*?)```/g;
  for (const match of markdown.matchAll(regex)) {
    const content = match[1] ?? "";
    if (content.includes(tag)) {
      return content
        .split("\n")
        .filter((line) => !line.includes(tag))
        .join("\n")
        .trim();
    }
  }
  return "";
}

export default function DevelopersPage() {
  const spec = getOpenApiSpec();
  const guidePath = path.join(process.cwd(), "docs", "api", "README.md");
  const guideMarkdown = fs.existsSync(guidePath)
    ? fs.readFileSync(guidePath, "utf8")
    : "";

  const curlDraftSnippet = extractTaggedCodeBlock(
    guideMarkdown,
    "docs-check:curl-draft",
  );
  const curlPublishSnippet = extractTaggedCodeBlock(
    guideMarkdown,
    "docs-check:curl-publish",
  );
  const nodeWalkthroughSnippet = extractTaggedCodeBlock(
    guideMarkdown,
    "docs-check:node-walkthrough",
  );

  return (
    <DevelopersGuide
      spec={spec}
      curlDraftSnippet={curlDraftSnippet}
      curlPublishSnippet={curlPublishSnippet}
      nodeWalkthroughSnippet={nodeWalkthroughSnippet}
    />
  );
}
