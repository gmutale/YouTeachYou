import assert from "node:assert/strict";
import test from "node:test";
import {
  markdownToPlainText,
  parseInlineMarkdown,
  parseMarkdown,
  sanitizeMarkdownHref,
} from "../src/lib/markdown.ts";
import {
  findWordBoundsInSentence,
  splitIntoSentences,
} from "../src/lib/readAloud.ts";

function collectLeaves(blocks, out = []) {
  const walkInlines = (nodes) => {
    for (const node of nodes) {
      if (node.type === "text" || node.type === "code") {
        out.push(node);
      } else if (node.type !== "break") {
        walkInlines(node.children);
      }
    }
  };
  for (const block of blocks) {
    if (block.type === "heading" || block.type === "paragraph") {
      walkInlines(block.inlines);
    } else if (block.type === "code") {
      out.push(block);
    } else if (block.type === "blockquote") {
      collectLeaves(block.blocks, out);
    } else if (block.type === "list") {
      for (const item of block.items) {
        collectLeaves(item.blocks, out);
      }
    } else if (block.type === "table") {
      for (const cell of block.headers) walkInlines(cell);
      for (const row of block.rows) {
        for (const cell of row) walkInlines(cell);
      }
    }
  }
  return out;
}

function assertLeafOffsetsMatchPlainText(doc) {
  const leaves = collectLeaves(doc.blocks);
  let prevEnd = 0;
  for (const leaf of leaves) {
    assert.ok(
      leaf.start >= prevEnd,
      `Expected monotonic offsets: leaf.start=${leaf.start} < prevEnd=${prevEnd} (${JSON.stringify(leaf.value)})`,
    );
    assert.equal(
      doc.plainText.slice(leaf.start, leaf.end),
      leaf.value,
      `Leaf offset mismatch for ${JSON.stringify(leaf.value)}`,
    );
    prevEnd = leaf.end;
  }
}

test("parseMarkdown parses AI-generated lesson content with headings, bold text, ordered lists, and clean read-aloud sentences", () => {
  const lesson = [
    "### The #1 Cause of Silent Business Death",
    "Many small retail shops never show a formal loss on paper, yet suddenly find themselves unable to buy stock. The culprit is almost always the commingling of personal and business cash.",
    "",
    "### Why Mixing Cash Blinds You",
    "1. **Illusion of Wealth:** Having $150 in the drawer does not mean you made $150 in profit. Most of that cash belongs to suppliers to replace items sold.",
    "2. **Unrecorded Withdrawals:** Taking $5 for lunch or school supplies without recording it looks like stock theft or shrinkage at the end of the month.",
  ].join("\n");

  const doc = parseMarkdown(lesson);
  assertLeafOffsetsMatchPlainText(doc);

  assert.equal(doc.blocks.length, 4);
  assert.equal(doc.blocks[0].type, "heading");
  assert.equal(doc.blocks[0].level, 3);
  assert.deepEqual(
    doc.blocks[0].inlines.map((n) => n.value),
    ["The #1 Cause of Silent Business Death"],
  );

  assert.equal(doc.blocks[1].type, "paragraph");
  assert.equal(doc.blocks[2].type, "heading");
  assert.equal(doc.blocks[2].level, 3);

  assert.equal(doc.blocks[3].type, "list");
  assert.equal(doc.blocks[3].ordered, true);
  assert.equal(doc.blocks[3].start, 1);
  assert.equal(doc.blocks[3].items.length, 2);

  // First list item starts with bold "Illusion of Wealth:" followed by plain text
  const firstItemPara = doc.blocks[3].items[0].blocks[0];
  assert.equal(firstItemPara.type, "paragraph");
  assert.equal(firstItemPara.inlines[0].type, "strong");
  assert.equal(firstItemPara.inlines[0].children[0].value, "Illusion of Wealth:");
  assert.equal(firstItemPara.inlines[1].type, "text");

  // Spoken sentences contain NO raw markdown markers (`###` or `**`)
  const sentences = splitIntoSentences(doc.plainText);
  assert.deepEqual(
    sentences.map((s) => s.text),
    [
      "The #1 Cause of Silent Business Death",
      "Many small retail shops never show a formal loss on paper, yet suddenly find themselves unable to buy stock.",
      "The culprit is almost always the commingling of personal and business cash.",
      "Why Mixing Cash Blinds You",
      "Illusion of Wealth: Having $150 in the drawer does not mean you made $150 in profit.",
      "Most of that cash belongs to suppliers to replace items sold.",
      "Unrecorded Withdrawals: Taking $5 for lunch or school supplies without recording it looks like stock theft or shrinkage at the end of the month.",
    ],
  );

  // Sentence 4 spans across both the <strong> leaf and the following text leaf,
  // and word bounds inside it resolve cleanly back to doc.plainText!
  const illusionSentence = sentences[4];
  const wordBounds = findWordBoundsInSentence(illusionSentence.text, 0, 8);
  assert.deepEqual(wordBounds, { start: 0, end: 8 });
  assert.equal(
    doc.plainText.slice(
      illusionSentence.start + wordBounds.start,
      illusionSentence.start + wordBounds.end,
    ),
    "Illusion",
  );
  const strongLeaf = firstItemPara.inlines[0].children[0];
  assert.equal(strongLeaf.start, illusionSentence.start);
  assert.ok(strongLeaf.end < illusionSentence.end);
});

test("parseMarkdown handles unordered/nested/task lists, blockquotes, fenced code, tables, and horizontal rules", () => {
  const md = [
    "# Weekly Cash Log",
    "",
    "> **Rule:** Always count the drawer *before* opening.",
    "",
    "- [x] Separate personal wallet",
    "- [ ] Record every sale",
    "  - Morning shift",
    "  - Afternoon shift",
    "",
    "| Day | Sales | Cost |",
    "| :--- | :---: | ---: |",
    "| Mon | **$120** | `$80` |",
    "| Tue | $95 | $60 |",
    "",
    "---",
    "",
    "```text",
    "Profit = Sales - Stock Cost - Expenses",
    "```",
  ].join("\n");

  const doc = parseMarkdown(md);
  assertLeafOffsetsMatchPlainText(doc);

  assert.deepEqual(
    doc.blocks.map((b) => b.type),
    ["heading", "blockquote", "list", "table", "hr", "code"],
  );

  // Blockquote contains a paragraph with strong + em
  const bq = doc.blocks[1];
  assert.equal(bq.blocks[0].type, "paragraph");
  assert.equal(bq.blocks[0].inlines[0].type, "strong");

  // Task list + nested sub-list
  const ul = doc.blocks[2];
  assert.equal(ul.ordered, false);
  assert.equal(ul.items[0].checked, true);
  assert.equal(ul.items[1].checked, false);
  assert.equal(ul.items[1].blocks.length, 2);
  assert.equal(ul.items[1].blocks[1].type, "list");
  assert.equal(ul.items[1].blocks[1].items.length, 2);

  // Table alignments & cell inline formatting
  const table = doc.blocks[3];
  assert.deepEqual(table.alignments, ["left", "center", "right"]);
  assert.equal(table.headers.length, 3);
  assert.equal(table.rows.length, 2);
  assert.equal(table.rows[0][1][0].type, "strong");
  assert.equal(table.rows[0][2][0].type, "code");

  // Code block
  const code = doc.blocks[5];
  assert.equal(code.lang, "text");
  assert.equal(code.value, "Profit = Sales - Stock Cost - Expenses");
});

test("inline parsing preserves snake_case, math multiplication, escapes, and rejects unsafe link schemes and raw HTML", () => {
  const md = [
    "Use `my_func()` and my_var_name without italics; 2 * 3 = 6 and 4 * 5 = 20.",
    "Combine ***bold italic***, ~~old~~, and \\*literal\\*.",
    "Safe [guide](https://youteachyou.com/about) and [relative](/discover).",
    "Blocked [click](javascript:alert(1)) and [data](data:text/html,hi) and <script>alert(1)</script>.",
  ].join("\n");

  const doc = parseMarkdown(md);
  assertLeafOffsetsMatchPlainText(doc);

  assert.equal(doc.blocks.length, 1);
  const inlines = doc.blocks[0].inlines;

  // Should preserve single line breaks as <br />
  const breakCount = inlines.filter((n) => n.type === "break").length;
  assert.equal(breakCount, 3);

  // Verify no accidental <em> created for snake_case or math `*`
  const emNodes = inlines.filter((n) => n.type === "em");
  assert.equal(emNodes.length, 0);

  // Verify only safe links are emitted as link nodes
  const links = inlines.filter((n) => n.type === "link");
  assert.deepEqual(
    links.map((l) => l.href),
    ["https://youteachyou.com/about", "/discover"],
  );

  // Plain text contains literal `<script>` (never executed) and inert labels for rejected links
  assert.ok(doc.plainText.includes("<script>alert(1)</script>"));
  assert.ok(doc.plainText.includes("Blocked click and data"));
  assert.ok(doc.plainText.includes("*literal*"));

  // Direct URL sanitizer checks
  assert.equal(sanitizeMarkdownHref("https://example.org/a"), "https://example.org/a");
  assert.equal(sanitizeMarkdownHref("mailto:hi@example.org"), "mailto:hi@example.org");
  assert.equal(sanitizeMarkdownHref("/university"), "/university");
  assert.equal(sanitizeMarkdownHref("#section-1"), "#section-1");
  assert.equal(sanitizeMarkdownHref("//evil.example.com"), null);
  assert.equal(sanitizeMarkdownHref("javascript:alert(1)"), null);
  assert.equal(sanitizeMarkdownHref("  JaVaScRiPt:void(0)"), null);
  assert.equal(sanitizeMarkdownHref("data:text/html,<svg>"), null);
});

test("parseInlineMarkdown and markdownToPlainText clean quiz prompts and plain-text notes safely", () => {
  const inline = parseInlineMarkdown("Why is **profit** different from `cash_on_hand`?");
  assert.equal(
    inline.plainText,
    "Why is profit different from cash_on_hand?",
  );
  assert.equal(
    markdownToPlainText("## Heading\n1. **First** point.\n2. *Second* point."),
    "Heading\nFirst point.\nSecond point.",
  );
  assert.equal(markdownToPlainText(""), "");
});
