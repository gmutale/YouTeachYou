export type MarkdownInlineNode =
  | { type: "text"; value: string; start: number; end: number }
  | { type: "code"; value: string; start: number; end: number }
  | { type: "strong"; children: MarkdownInlineNode[] }
  | { type: "em"; children: MarkdownInlineNode[] }
  | { type: "del"; children: MarkdownInlineNode[] }
  | { type: "link"; href: string; children: MarkdownInlineNode[] }
  | { type: "break" };

export interface MarkdownListItem {
  checked?: boolean;
  blocks: MarkdownBlock[];
}

export type MarkdownTableAlign = "left" | "center" | "right" | null;

export type MarkdownBlock =
  | { type: "heading"; level: 1 | 2 | 3 | 4 | 5 | 6; inlines: MarkdownInlineNode[] }
  | { type: "paragraph"; inlines: MarkdownInlineNode[] }
  | { type: "list"; ordered: boolean; start: number; items: MarkdownListItem[] }
  | { type: "blockquote"; blocks: MarkdownBlock[] }
  | { type: "code"; lang?: string; value: string; start: number; end: number }
  | {
      type: "table";
      headers: MarkdownInlineNode[][];
      alignments: MarkdownTableAlign[];
      rows: MarkdownInlineNode[][][];
    }
  | { type: "hr" };

export interface MarkdownDocument {
  blocks: MarkdownBlock[];
  /**
   * Canonical plain text extracted from the parsed document (without markdown
   * syntax such as `###`, `**`, or backticks). Every leaf node's `start`/`end`
   * offsets index directly into this string.
   */
  plainText: string;
}

const HEADING_RE = /^[ \t]{0,3}(#{1,6})(?:[ \t]+(.*))?$/;
const FENCE_OPEN_RE = /^[ \t]{0,3}(`{3,}|~{3,})([^\n]*)$/;
const HR_RE = /^[ \t]{0,3}(?:(?:-[ \t]*){3,}|(?:\*[ \t]*){3,}|(?:_[ \t]*){3,})$/;
const BLOCKQUOTE_RE = /^[ \t]{0,3}>[ \t]?(.*)$/;
const UL_ITEM_RE = /^([ \t]*)([-*+])[ \t]+(.*)$/;
const OL_ITEM_RE = /^([ \t]*)(\d{1,9})[.)][ \t]+(.*)$/;
const TABLE_DELIM_RE =
  /^[ \t]*\|?(?:[ \t]*:?-{3,}:?[ \t]*\|)+[ \t]*:?-{3,}:?[ \t]*\|?[ \t]*$/;
const TABLE_SINGLE_COL_DELIM_RE = /^[ \t]*\|[ \t]*:?-{3,}:?[ \t]*\|[ \t]*$/;
const TASK_PREFIX_RE = /^\[([ xX])\][ \t]+(.*)$/;

const ESCAPABLE_CHARS = new Set([
  "\\",
  "`",
  "*",
  "_",
  "{",
  "}",
  "[",
  "]",
  "(",
  ")",
  "#",
  "+",
  "-",
  ".",
  "!",
  "|",
  "~",
  ">",
]);

function expandIndent(ws: string): number {
  let count = 0;
  for (let i = 0; i < ws.length; i += 1) {
    count += ws[i] === "\t" ? 2 : 1;
  }
  return count;
}

function stripLeadingIndent(line: string, maxSpaces: number): string {
  let removed = 0;
  let i = 0;
  while (i < line.length && removed < maxSpaces) {
    if (line[i] === " ") {
      removed += 1;
      i += 1;
    } else if (line[i] === "\t") {
      removed += 2;
      i += 1;
    } else {
      break;
    }
  }
  return line.slice(i);
}

function isWordChar(ch: string | undefined): boolean {
  if (!ch) return false;
  return /[\p{L}\p{N}]/u.test(ch);
}

export function sanitizeMarkdownHref(rawHref: string): string | null {
  let trimmed = rawHref.trim();
  if (!trimmed) return null;

  // Strip optional angle brackets: [text](<https://example.com>)
  if (trimmed.startsWith("<") && trimmed.endsWith(">")) {
    trimmed = trimmed.slice(1, -1).trim();
  }

  // Strip optional trailing title: [text](https://example.com "Title")
  const titleSplit = trimmed.match(/^(\S+)(?:\s+["'(].*)?$/);
  if (titleSplit) {
    trimmed = titleSplit[1];
  }

  if (!trimmed) return null;

  // Reject ASCII control characters
  if (/[\u0000-\u001F\u007F]/.test(trimmed)) return null;

  // Allow safe relative paths and hash fragments, but reject protocol-relative "//"
  if (trimmed.startsWith("#")) return trimmed;
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) return trimmed;

  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith("https://") ||
    lower.startsWith("http://") ||
    lower.startsWith("mailto:")
  ) {
    return trimmed;
  }

  return null;
}

function findMatchingBracket(src: string, openIdx: number): number {
  let depth = 0;
  for (let i = openIdx; i < src.length; i += 1) {
    const ch = src[i];
    if (ch === "\\" && i + 1 < src.length) {
      i += 1;
      continue;
    }
    if (ch === "`") {
      let ticks = 1;
      while (i + ticks < src.length && src[i + ticks] === "`") ticks += 1;
      const close = src.indexOf("`".repeat(ticks), i + ticks);
      if (close !== -1) {
        i = close + ticks - 1;
        continue;
      }
    }
    if (ch === "[") depth += 1;
    else if (ch === "]") {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function findMatchingParen(src: string, openIdx: number): number {
  let depth = 0;
  for (let i = openIdx; i < src.length; i += 1) {
    const ch = src[i];
    if (ch === "\\" && i + 1 < src.length) {
      i += 1;
      continue;
    }
    if (ch === "\n") return -1;
    if (ch === "(") depth += 1;
    else if (ch === ")") {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function findClosingDelimiter(
  src: string,
  fromIdx: number,
  delim: string,
  wordBoundaryUnderscore: boolean,
): number {
  const dLen = delim.length;
  const dChar = delim[0];
  let i = fromIdx;

  while (i <= src.length - dLen) {
    const ch = src[i];
    if (ch === "\\" && i + 1 < src.length) {
      i += 2;
      continue;
    }
    // Skip inline code spans so delimiters inside `code` don't prematurely close
    if (ch === "`") {
      let ticks = 1;
      while (i + ticks < src.length && src[i + ticks] === "`") ticks += 1;
      const close = src.indexOf("`".repeat(ticks), i + ticks);
      if (close !== -1) {
        i = close + ticks;
        continue;
      }
    }
    if (src.startsWith(delim, i)) {
      const prev = i > 0 ? src[i - 1] : undefined;
      const next = i + dLen < src.length ? src[i + dLen] : undefined;

      // Closing delimiter must not be preceded by whitespace
      const validClose =
        prev !== undefined &&
        !/\s/.test(prev) &&
        // Don't match inside a longer run of the same character for single-char delim
        !(dLen === 1 && (prev === dChar || next === dChar)) &&
        // Underscore emphasis must not close mid-word (e.g. foo_bar_baz)
        !(wordBoundaryUnderscore && isWordChar(next));

      if (validClose && i > fromIdx) {
        return i;
      }
    }
    i += 1;
  }

  return -1;
}

function parseInlinesRaw(src: string): MarkdownInlineNode[] {
  const nodes: MarkdownInlineNode[] = [];
  let textBuf = "";

  const flushText = () => {
    if (textBuf) {
      nodes.push({ type: "text", value: textBuf, start: 0, end: 0 });
      textBuf = "";
    }
  };

  let i = 0;
  const len = src.length;

  while (i < len) {
    const ch = src[i];

    // Line break inside paragraph / block
    if (ch === "\n") {
      // Strip trailing spaces before a hard/soft break
      textBuf = textBuf.replace(/[ \t]+$/, "");
      flushText();
      nodes.push({ type: "break" });
      i += 1;
      continue;
    }

    // Backslash escape (or trailing `\` before newline -> hard break)
    if (ch === "\\" && i + 1 < len) {
      const next = src[i + 1];
      if (next === "\n") {
        flushText();
        nodes.push({ type: "break" });
        i += 2;
        continue;
      }
      if (ESCAPABLE_CHARS.has(next)) {
        textBuf += next;
        i += 2;
        continue;
      }
    }

    // Inline code span: `...` or ``...``
    if (ch === "`") {
      let ticks = 1;
      while (i + ticks < len && src[i + ticks] === "`") ticks += 1;
      const closeIdx = src.indexOf("`".repeat(ticks), i + ticks);
      if (closeIdx !== -1) {
        let codeVal = src.slice(i + ticks, closeIdx).replace(/\n/g, " ");
        if (
          codeVal.length >= 2 &&
          codeVal.startsWith(" ") &&
          codeVal.endsWith(" ") &&
          codeVal.trim().length > 0
        ) {
          codeVal = codeVal.slice(1, -1);
        }
        flushText();
        nodes.push({ type: "code", value: codeVal, start: 0, end: 0 });
        i = closeIdx + ticks;
        continue;
      }
      textBuf += "`".repeat(ticks);
      i += ticks;
      continue;
    }

    // Markdown image: ![alt](url) — render safely without unvetted external img loads
    if (ch === "!" && src[i + 1] === "[") {
      const closeBracket = findMatchingBracket(src, i + 1);
      if (
        closeBracket !== -1 &&
        closeBracket + 1 < len &&
        src[closeBracket + 1] === "("
      ) {
        const closeParen = findMatchingParen(src, closeBracket + 1);
        if (closeParen !== -1) {
          const altRaw = src.slice(i + 2, closeBracket).trim();
          const hrefRaw = src.slice(closeBracket + 2, closeParen);
          const safeHref = sanitizeMarkdownHref(hrefRaw);
          const altChildren = parseInlinesRaw(altRaw || "Image");
          flushText();
          if (safeHref) {
            nodes.push({
              type: "link",
              href: safeHref,
              children: altChildren,
            });
          } else {
            nodes.push(...altChildren);
          }
          i = closeParen + 1;
          continue;
        }
      }
    }

    // Markdown link: [label](url)
    if (ch === "[") {
      const closeBracket = findMatchingBracket(src, i);
      if (
        closeBracket !== -1 &&
        closeBracket + 1 < len &&
        src[closeBracket + 1] === "("
      ) {
        const closeParen = findMatchingParen(src, closeBracket + 1);
        if (closeParen !== -1) {
          const labelRaw = src.slice(i + 1, closeBracket);
          const hrefRaw = src.slice(closeBracket + 2, closeParen);
          const safeHref = sanitizeMarkdownHref(hrefRaw);
          const labelChildren = parseInlinesRaw(labelRaw);
          flushText();
          if (safeHref) {
            nodes.push({
              type: "link",
              href: safeHref,
              children: labelChildren,
            });
          } else {
            // Unsafe scheme (e.g. javascript:) — keep only inert label text
            nodes.push(...labelChildren);
          }
          i = closeParen + 1;
          continue;
        }
      }
    }

    // Strikethrough: ~~text~~
    if (ch === "~" && src[i + 1] === "~" && src[i + 2] && !/\s/.test(src[i + 2])) {
      const closeIdx = findClosingDelimiter(src, i + 2, "~~", false);
      if (closeIdx !== -1) {
        flushText();
        nodes.push({
          type: "del",
          children: parseInlinesRaw(src.slice(i + 2, closeIdx)),
        });
        i = closeIdx + 2;
        continue;
      }
    }

    // Bold + Italic: ***text*** or ___text___
    if (
      (ch === "*" || ch === "_") &&
      src[i + 1] === ch &&
      src[i + 2] === ch &&
      src[i + 3] &&
      !/\s/.test(src[i + 3])
    ) {
      const prev = i > 0 ? src[i - 1] : undefined;
      const isUnderscore = ch === "_";
      if (!isUnderscore || !isWordChar(prev)) {
        const delim = ch.repeat(3);
        const closeIdx = findClosingDelimiter(src, i + 3, delim, isUnderscore);
        if (closeIdx !== -1) {
          flushText();
          nodes.push({
            type: "strong",
            children: [
              {
                type: "em",
                children: parseInlinesRaw(src.slice(i + 3, closeIdx)),
              },
            ],
          });
          i = closeIdx + 3;
          continue;
        }
      }
    }

    // Bold: **text** or __text__
    if (
      (ch === "*" || ch === "_") &&
      src[i + 1] === ch &&
      src[i + 2] &&
      !/\s/.test(src[i + 2])
    ) {
      const prev = i > 0 ? src[i - 1] : undefined;
      const isUnderscore = ch === "_";
      if (!isUnderscore || !isWordChar(prev)) {
        const delim = ch.repeat(2);
        const closeIdx = findClosingDelimiter(src, i + 2, delim, isUnderscore);
        if (closeIdx !== -1) {
          flushText();
          nodes.push({
            type: "strong",
            children: parseInlinesRaw(src.slice(i + 2, closeIdx)),
          });
          i = closeIdx + 2;
          continue;
        }
      }
    }

    // Italic: *text* or _text_
    if ((ch === "*" || ch === "_") && src[i + 1] && !/\s/.test(src[i + 1])) {
      const prev = i > 0 ? src[i - 1] : undefined;
      const isUnderscore = ch === "_";
      if (src[i + 1] !== ch && (!isUnderscore || !isWordChar(prev))) {
        const closeIdx = findClosingDelimiter(src, i + 1, ch, isUnderscore);
        if (closeIdx !== -1) {
          flushText();
          nodes.push({
            type: "em",
            children: parseInlinesRaw(src.slice(i + 1, closeIdx)),
          });
          i = closeIdx + 1;
          continue;
        }
      }
    }

    textBuf += ch;
    i += 1;
  }

  flushText();
  return nodes;
}

function splitTableRow(line: string): string[] {
  let trimmed = line.trim();
  if (trimmed.startsWith("|")) trimmed = trimmed.slice(1);
  if (trimmed.endsWith("|") && !trimmed.endsWith("\\|")) {
    trimmed = trimmed.slice(0, -1);
  }
  const cells: string[] = [];
  let current = "";
  for (let i = 0; i < trimmed.length; i += 1) {
    if (trimmed[i] === "\\" && trimmed[i + 1] === "|") {
      current += "|";
      i += 1;
      continue;
    }
    if (trimmed[i] === "|") {
      cells.push(current.trim());
      current = "";
      continue;
    }
    current += trimmed[i];
  }
  cells.push(current.trim());
  return cells;
}

function isTableStart(lines: string[], idx: number): boolean {
  if (idx + 1 >= lines.length) return false;
  const headerLine = lines[idx];
  const delimLine = lines[idx + 1];
  if (!headerLine.includes("|")) return false;
  if (!TABLE_DELIM_RE.test(delimLine) && !TABLE_SINGLE_COL_DELIM_RE.test(delimLine)) {
    return false;
  }
  const headerCells = splitTableRow(headerLine);
  const delimCells = splitTableRow(delimLine);
  return headerCells.length > 0 && headerCells.length === delimCells.length;
}

function parseTableAlignments(delimLine: string): MarkdownTableAlign[] {
  return splitTableRow(delimLine).map((cell) => {
    const t = cell.trim();
    const left = t.startsWith(":");
    const right = t.endsWith(":");
    if (left && right) return "center";
    if (right) return "right";
    if (left) return "left";
    return null;
  });
}

function startsBlockInterruptingParagraph(lines: string[], idx: number): boolean {
  const line = lines[idx];
  if (!line.trim()) return true;
  if (HEADING_RE.test(line)) return true;
  if (FENCE_OPEN_RE.test(line)) return true;
  if (HR_RE.test(line)) return true;
  if (BLOCKQUOTE_RE.test(line)) return true;
  if (UL_ITEM_RE.test(line)) return true;
  const ol = line.match(OL_ITEM_RE);
  if (ol && ol[2] === "1") return true;
  if (isTableStart(lines, idx)) return true;
  return false;
}

function parseBlocksRaw(lines: string[]): MarkdownBlock[] {
  const blocks: MarkdownBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Skip blank lines
    if (!line.trim()) {
      i += 1;
      continue;
    }

    // Fenced code block
    const fenceMatch = line.match(FENCE_OPEN_RE);
    if (fenceMatch) {
      const fence = fenceMatch[1];
      const info = fenceMatch[2].trim();
      const fenceChar = fence[0];
      // Backtick fences cannot contain backticks in their info string
      if (!(fenceChar === "`" && info.includes("`"))) {
        const lang = info.split(/\s+/)[0] || undefined;
        const closeRe = new RegExp(
          `^[ \\t]{0,3}${fenceChar}{${fence.length},}[ \\t]*$`,
        );
        const codeLines: string[] = [];
        i += 1;
        while (i < lines.length && !closeRe.test(lines[i])) {
          codeLines.push(lines[i]);
          i += 1;
        }
        if (i < lines.length) i += 1; // consume closing fence
        blocks.push({
          type: "code",
          ...(lang ? { lang } : {}),
          value: codeLines.join("\n"),
          start: 0,
          end: 0,
        });
        continue;
      }
    }

    // ATX Heading
    const headingMatch = line.match(HEADING_RE);
    if (headingMatch) {
      const level = headingMatch[1].length as 1 | 2 | 3 | 4 | 5 | 6;
      const rawContent = (headingMatch[2] ?? "")
        .replace(/[ \t]+#+[ \t]*$/, "")
        .trim();
      blocks.push({
        type: "heading",
        level,
        inlines: parseInlinesRaw(rawContent),
      });
      i += 1;
      continue;
    }

    // Horizontal rule (check before unordered list so `* * *` or `---` becomes <hr>)
    if (HR_RE.test(line)) {
      blocks.push({ type: "hr" });
      i += 1;
      continue;
    }

    // Blockquote
    if (BLOCKQUOTE_RE.test(line)) {
      const quoteLines: string[] = [];
      while (i < lines.length) {
        const qm = lines[i].match(BLOCKQUOTE_RE);
        if (!qm) break;
        quoteLines.push(qm[1]);
        i += 1;
      }
      blocks.push({
        type: "blockquote",
        blocks: parseBlocksRaw(quoteLines),
      });
      continue;
    }

    // GFM Pipe Table
    if (isTableStart(lines, i)) {
      const headerCells = splitTableRow(lines[i]);
      const alignments = parseTableAlignments(lines[i + 1]);
      const colCount = headerCells.length;
      const headers = headerCells.map((cell) => parseInlinesRaw(cell));
      const rows: MarkdownInlineNode[][][] = [];
      i += 2;
      while (i < lines.length) {
        const rowLine = lines[i];
        if (!rowLine.trim() || !rowLine.includes("|")) break;
        if (
          HEADING_RE.test(rowLine) ||
          FENCE_OPEN_RE.test(rowLine) ||
          HR_RE.test(rowLine) ||
          BLOCKQUOTE_RE.test(rowLine)
        ) {
          break;
        }
        const rawCells = splitTableRow(rowLine);
        const normalized: MarkdownInlineNode[][] = [];
        for (let c = 0; c < colCount; c += 1) {
          normalized.push(parseInlinesRaw(rawCells[c] ?? ""));
        }
        rows.push(normalized);
        i += 1;
      }
      blocks.push({ type: "table", headers, alignments, rows });
      continue;
    }

    // Ordered or Unordered list
    const ulStart = line.match(UL_ITEM_RE);
    const olStart = !ulStart ? line.match(OL_ITEM_RE) : null;
    if (ulStart || olStart) {
      const ordered = Boolean(olStart);
      const baseIndent = expandIndent((ulStart ? ulStart[1] : olStart![1]) ?? "");
      const startNum = olStart ? Math.max(1, Number(olStart[2]) || 1) : 1;
      const items: MarkdownListItem[] = [];

      while (i < lines.length) {
        const cur = lines[i];
        const m = ordered ? cur.match(OL_ITEM_RE) : cur.match(UL_ITEM_RE);
        if (!m) break;
        const itemIndent = expandIndent(m[1]);
        if (itemIndent !== baseIndent) break;

        let firstText = m[3];
        let checked: boolean | undefined;
        if (!ordered) {
          const taskMatch = firstText.match(TASK_PREFIX_RE);
          if (taskMatch) {
            checked = taskMatch[1].toLowerCase() === "x";
            firstText = taskMatch[2];
          }
        }

        const markerWidth = itemIndent + m[2].length + (ordered ? 2 : 1);
        const itemLines: string[] = [firstText];
        i += 1;

        // Collect continuation lines and nested blocks belonging to this item
        while (i < lines.length) {
          const nextLine = lines[i];
          if (!nextLine.trim()) {
            // Look ahead to see if the list continues after this blank line
            let look = i + 1;
            while (look < lines.length && !lines[look].trim()) look += 1;
            if (look >= lines.length) break;
            const afterBlank = lines[look];
            const afterIndent = expandIndent(
              afterBlank.match(/^([ \t]*)/)?.[1] ?? "",
            );
            const afterSameList = ordered
              ? afterBlank.match(OL_ITEM_RE)
              : afterBlank.match(UL_ITEM_RE);
            if (afterSameList && expandIndent(afterSameList[1]) === baseIndent) {
              // Loose list: next item starts after the blank line
              i = look;
              break;
            }
            if (afterIndent > baseIndent) {
              itemLines.push("");
              i += 1;
              continue;
            }
            break;
          }

          const nextIndent = expandIndent(
            nextLine.match(/^([ \t]*)/)?.[1] ?? "",
          );

          // A sibling list item at the same indent ends the current item
          const nextUl = nextLine.match(UL_ITEM_RE);
          const nextOl = nextLine.match(OL_ITEM_RE);
          if ((nextUl || nextOl) && nextIndent <= baseIndent) {
            break;
          }

          // Top-level block at <= baseIndent ends the list
          if (
            nextIndent <= baseIndent &&
            (HEADING_RE.test(nextLine) ||
              FENCE_OPEN_RE.test(nextLine) ||
              HR_RE.test(nextLine) ||
              BLOCKQUOTE_RE.test(nextLine) ||
              isTableStart(lines, i))
          ) {
            break;
          }

          if (nextIndent > baseIndent) {
            itemLines.push(
              stripLeadingIndent(nextLine, Math.min(nextIndent, markerWidth)),
            );
            i += 1;
            continue;
          }

          // Lazy continuation line directly below a list item
          itemLines.push(nextLine.trim());
          i += 1;
        }

        const itemBlocks = parseBlocksRaw(itemLines);
        items.push({
          ...(checked !== undefined ? { checked } : {}),
          blocks: itemBlocks,
        });
      }

      blocks.push({
        type: "list",
        ordered,
        start: startNum,
        items,
      });
      continue;
    }

    // Paragraph
    const paraLines: string[] = [line];
    i += 1;
    while (i < lines.length && !startsBlockInterruptingParagraph(lines, i)) {
      paraLines.push(lines[i]);
      i += 1;
    }
    blocks.push({
      type: "paragraph",
      inlines: parseInlinesRaw(paraLines.join("\n")),
    });
  }

  return blocks;
}

function projectPlainTextOffsets(blocks: MarkdownBlock[]): string {
  const parts: string[] = [];
  let offset = 0;

  const appendRaw = (str: string) => {
    if (!str) return;
    parts.push(str);
    offset += str.length;
  };

  const ensureBlockBreak = () => {
    if (offset === 0) return;
    const last = parts[parts.length - 1];
    if (last && !last.endsWith("\n")) {
      appendRaw("\n");
    }
  };

  const walkInlines = (nodes: MarkdownInlineNode[]) => {
    for (const node of nodes) {
      if (node.type === "text" || node.type === "code") {
        node.start = offset;
        appendRaw(node.value);
        node.end = offset;
      } else if (node.type === "break") {
        appendRaw("\n");
      } else {
        walkInlines(node.children);
      }
    }
  };

  const walkBlocks = (list: MarkdownBlock[]) => {
    for (const block of list) {
      switch (block.type) {
        case "heading":
        case "paragraph":
          ensureBlockBreak();
          walkInlines(block.inlines);
          break;
        case "code":
          ensureBlockBreak();
          block.start = offset;
          appendRaw(block.value);
          block.end = offset;
          break;
        case "blockquote":
          ensureBlockBreak();
          walkBlocks(block.blocks);
          break;
        case "list":
          for (const item of block.items) {
            ensureBlockBreak();
            walkBlocks(item.blocks);
          }
          break;
        case "table": {
          const allRows = [block.headers, ...block.rows];
          for (const row of allRows) {
            ensureBlockBreak();
            let wroteCell = false;
            for (const cell of row) {
              if (cell.length === 0) continue;
              if (wroteCell) {
                appendRaw("; ");
              }
              const beforeCell = offset;
              walkInlines(cell);
              if (offset > beforeCell) {
                wroteCell = true;
              }
            }
          }
          break;
        }
        case "hr":
          break;
      }
    }
  };

  walkBlocks(blocks);
  return parts.join("");
}

/**
 * Parses Markdown into a safe structured AST and computes canonical plain text
 * (without markdown syntax) with exact character offsets attached to every leaf.
 */
export function parseMarkdown(input: string): MarkdownDocument {
  if (!input || !input.trim()) {
    return { blocks: [], plainText: "" };
  }
  const normalized = input.replace(/\r\n?/g, "\n");
  const blocks = parseBlocksRaw(normalized.split("\n"));
  const plainText = projectPlainTextOffsets(blocks);
  return { blocks, plainText };
}

/**
 * Parses single-line inline Markdown (e.g. quiz prompts, MCQ options) into
 * inline nodes with plain-text offsets.
 */
export function parseInlineMarkdown(input: string): {
  inlines: MarkdownInlineNode[];
  plainText: string;
} {
  if (!input) return { inlines: [], plainText: "" };
  const normalized = input.replace(/\r\n?/g, "\n");
  const inlines = parseInlinesRaw(normalized);
  const block: MarkdownBlock = { type: "paragraph", inlines };
  const plainText = projectPlainTextOffsets([block]);
  return { inlines, plainText };
}

/**
 * Converts Markdown into clean spoken/display plain text with syntax stripped.
 */
export function markdownToPlainText(input: string): string {
  if (!input || !input.trim()) return input ?? "";
  return parseMarkdown(input).plainText;
}
