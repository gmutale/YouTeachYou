"use client";

import { Fragment, useMemo } from "react";
import {
  type MarkdownBlock,
  type MarkdownDocument,
  type MarkdownInlineNode,
  parseInlineMarkdown,
  parseMarkdown,
} from "@/lib/markdown";

export interface TextRange {
  start: number;
  end: number;
}

interface HighlightContext {
  sentenceRange: TextRange | null;
  wordRange: TextRange | null;
  activeSentenceRef?: React.RefObject<HTMLSpanElement | null>;
  refAssigned: boolean;
}

function renderHighlightedLeaf(
  value: string,
  leafStart: number,
  leafEnd: number,
  ctx: HighlightContext,
): React.ReactNode {
  const s = ctx.sentenceRange;
  if (!s || leafEnd <= s.start || leafStart >= s.end) {
    return value;
  }

  const hlStart = Math.max(leafStart, s.start);
  const hlEnd = Math.min(leafEnd, s.end);
  const before = value.slice(0, hlStart - leafStart);
  const activeSlice = value.slice(hlStart - leafStart, hlEnd - leafStart);
  const after = value.slice(hlEnd - leafStart);

  let activeInner: React.ReactNode = activeSlice;
  const w = ctx.wordRange;
  if (w && w.end > w.start && w.start < hlEnd && w.end > hlStart) {
    const wStart = Math.max(hlStart, w.start);
    const wEnd = Math.min(hlEnd, w.end);
    const wBefore = activeSlice.slice(0, wStart - hlStart);
    const wText = activeSlice.slice(wStart - hlStart, wEnd - hlStart);
    const wAfter = activeSlice.slice(wEnd - hlStart);
    activeInner = (
      <>
        {wBefore}
        <mark className="read-aloud-word-active">{wText}</mark>
        {wAfter}
      </>
    );
  }

  const attachRef = !ctx.refAssigned;
  if (attachRef) {
    ctx.refAssigned = true;
  }

  const activeEl = (
    <span
      ref={attachRef ? ctx.activeSentenceRef : undefined}
      className="read-aloud-sentence-active"
      data-read-aloud-active="true"
    >
      {activeInner}
    </span>
  );

  if (!before && !after) {
    return activeEl;
  }
  return (
    <>
      {before}
      {activeEl}
      {after}
    </>
  );
}

function renderInlines(
  nodes: MarkdownInlineNode[],
  ctx: HighlightContext,
  keyPrefix: string,
): React.ReactNode {
  return nodes.map((node, idx) => {
    const key = `${keyPrefix}-${idx}`;
    switch (node.type) {
      case "text":
        return (
          <Fragment key={key}>
            {renderHighlightedLeaf(node.value, node.start, node.end, ctx)}
          </Fragment>
        );
      case "code":
        return (
          <code key={key} className="md-inline-code">
            {renderHighlightedLeaf(node.value, node.start, node.end, ctx)}
          </code>
        );
      case "strong":
        return (
          <strong key={key}>
            {renderInlines(node.children, ctx, `${key}-s`)}
          </strong>
        );
      case "em":
        return (
          <em key={key}>{renderInlines(node.children, ctx, `${key}-e`)}</em>
        );
      case "del":
        return (
          <del key={key}>{renderInlines(node.children, ctx, `${key}-d`)}</del>
        );
      case "link": {
        const isExternal =
          node.href.startsWith("http://") || node.href.startsWith("https://");
        return (
          <a
            key={key}
            href={node.href}
            className="md-link"
            {...(isExternal
              ? { target: "_blank", rel: "noopener noreferrer" }
              : {})}
          >
            {renderInlines(node.children, ctx, `${key}-a`)}
          </a>
        );
      }
      case "break":
        return <br key={key} />;
    }
  });
}

function renderBlocks(
  blocks: MarkdownBlock[],
  ctx: HighlightContext,
  keyPrefix: string,
): React.ReactNode {
  return blocks.map((block, idx) => {
    const key = `${keyPrefix}-b${idx}`;
    switch (block.type) {
      case "heading": {
        const children = renderInlines(block.inlines, ctx, `${key}-h`);
        const cls = `md-heading md-h${block.level}`;
        if (block.level <= 2) {
          return (
            <h4 key={key} className={cls}>
              {children}
            </h4>
          );
        }
        if (block.level <= 4) {
          return (
            <h5 key={key} className={cls}>
              {children}
            </h5>
          );
        }
        return (
          <h6 key={key} className={cls}>
            {children}
          </h6>
        );
      }
      case "paragraph":
        return (
          <p key={key} className="md-p">
            {renderInlines(block.inlines, ctx, `${key}-p`)}
          </p>
        );
      case "list": {
        const ListTag = block.ordered ? "ol" : "ul";
        return (
          <ListTag
            key={key}
            className={block.ordered ? "md-ol" : "md-ul"}
            start={block.ordered && block.start !== 1 ? block.start : undefined}
          >
            {block.items.map((item, itemIdx) => {
              const itemKey = `${key}-li${itemIdx}`;
              const isTightSinglePara =
                item.blocks.length === 1 && item.blocks[0].type === "paragraph";
              const isTask = item.checked !== undefined;
              return (
                <li
                  key={itemKey}
                  className={isTask ? "md-li md-task-item" : "md-li"}
                >
                  {isTask && (
                    <input
                      type="checkbox"
                      checked={item.checked}
                      readOnly
                      disabled
                      className="md-task-check"
                      aria-label={
                        item.checked ? "Completed item" : "Incomplete item"
                      }
                    />
                  )}
                  {isTightSinglePara
                    ? renderInlines(
                        (
                          item.blocks[0] as Extract<
                            MarkdownBlock,
                            { type: "paragraph" }
                          >
                        ).inlines,
                        ctx,
                        `${itemKey}-i`,
                      )
                    : renderBlocks(item.blocks, ctx, `${itemKey}-b`)}
                </li>
              );
            })}
          </ListTag>
        );
      }
      case "blockquote":
        return (
          <blockquote key={key} className="md-blockquote">
            {renderBlocks(block.blocks, ctx, `${key}-q`)}
          </blockquote>
        );
      case "code":
        return (
          <pre key={key} className="md-pre">
            <code
              className={block.lang ? `language-${block.lang}` : undefined}
            >
              {renderHighlightedLeaf(block.value, block.start, block.end, ctx)}
            </code>
          </pre>
        );
      case "table":
        return (
          <div key={key} className="md-table-wrap">
            <table className="md-table">
              <thead>
                <tr>
                  {block.headers.map((cell, ci) => (
                    <th
                      key={`${key}-th${ci}`}
                      style={
                        block.alignments[ci]
                          ? { textAlign: block.alignments[ci] ?? undefined }
                          : undefined
                      }
                    >
                      {renderInlines(cell, ctx, `${key}-th${ci}`)}
                    </th>
                  ))}
                </tr>
              </thead>
              {block.rows.length > 0 && (
                <tbody>
                  {block.rows.map((row, ri) => (
                    <tr key={`${key}-tr${ri}`}>
                      {row.map((cell, ci) => (
                        <td
                          key={`${key}-td${ri}-${ci}`}
                          style={
                            block.alignments[ci]
                              ? { textAlign: block.alignments[ci] ?? undefined }
                              : undefined
                          }
                        >
                          {renderInlines(cell, ctx, `${key}-td${ri}-${ci}`)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              )}
            </table>
          </div>
        );
      case "hr":
        return <hr key={key} className="md-hr" />;
    }
  });
}

export function MarkdownContent({
  text,
  document,
  className,
  activeSentenceRange = null,
  activeWordRange = null,
  activeSentenceRef,
}: {
  text?: string;
  document?: MarkdownDocument;
  className?: string;
  activeSentenceRange?: TextRange | null;
  activeWordRange?: TextRange | null;
  activeSentenceRef?: React.RefObject<HTMLSpanElement | null>;
}) {
  const parsed = useMemo(
    () => document ?? parseMarkdown(text ?? ""),
    [document, text],
  );

  if (parsed.blocks.length === 0) {
    return null;
  }

  const ctx: HighlightContext = {
    sentenceRange: activeSentenceRange,
    wordRange: activeWordRange,
    activeSentenceRef,
    refAssigned: false,
  };

  // Strip whitespace-pre-wrap if passed by callers so HTML blocks/lists lay out cleanly
  const cleanedClassName = className
    ? className.replace(/\bwhitespace-pre-wrap\b/g, "").trim()
    : "";

  return (
    <div
      className={
        cleanedClassName
          ? `markdown-content ${cleanedClassName}`
          : "markdown-content"
      }
    >
      {renderBlocks(parsed.blocks, ctx, "md")}
    </div>
  );
}

/**
 * Renders inline-only Markdown (bold, italic, inline code, links, strikethrough)
 * for single-line contexts like quiz prompts and multiple-choice options.
 */
export function MarkdownInline({ text }: { text: string }) {
  const parsed = useMemo(() => parseInlineMarkdown(text), [text]);
  const ctx: HighlightContext = {
    sentenceRange: null,
    wordRange: null,
    refAssigned: false,
  };
  return <>{renderInlines(parsed.inlines, ctx, "mdi")}</>;
}
