import type { PublicPortfolioItem } from "./portfoliosShared.ts";
import type { OfflinePortfolioItem } from "./types.ts";

/**
 * Pure, zero-dependency multi-page PDF 1.4 generator for learner portfolios.
 * Works identically on the server (Node) and in the browser (including
 * completely offline in /offline).
 *
 * Privacy guarantee: prints display name only (never student ID, PIN, email,
 * age, school class, or teacher feedback/grades unless written by the learner
 * in their own note). Every certificate shows its certificate ID and the
 * public lookup URL.
 */

export interface PortfolioPdfInput {
  displayName: string;
  bio?: string;
  exportedAt?: string;
  items: Array<
    Pick<
      PublicPortfolioItem,
      | "kind"
      | "title"
      | "note"
      | "courseTitle"
      | "universityName"
      | "itemTitle"
      | "projectSummary"
      | "externalUrl"
      | "answerText"
      | "fileName"
      | "teachBackTitle"
      | "teachBackBody"
      | "teachBackAudioTranscript"
      | "certificateId"
      | "completionDate"
      | "certificateSummary"
      | "certificateWithdrawn"
      | "verifyPath"
    > & {
      teachBackTranscript?: string;
      photoCount?: number;
      teachBackPhotos?: Array<unknown>;
    }
  >;
}

function toPdfAscii(text: string): string {
  const normalized = text
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\u2026/g, "...")
    .replace(/\u00A0/g, " ")
    .replace(/\r?\n+/g, " ")
    .trim();

  let out = "";
  for (let i = 0; i < normalized.length; i++) {
    const code = normalized.charCodeAt(i);
    const ch = normalized[i];
    if (ch === "\\" || ch === "(" || ch === ")") {
      out += `\\${ch}`;
    } else if (code >= 32 && code <= 126) {
      out += ch;
    } else if (code >= 160 && code <= 255) {
      out += `\\${code.toString(8).padStart(3, "0")}`;
    } else {
      out += " ";
    }
  }
  return out;
}

function wrapText(text: string, maxChars: number): string[] {
  const paragraphs = text.split(/\r?\n/);
  const lines: string[] = [];
  for (const para of paragraphs) {
    const words = para.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) continue;
    let current = "";
    for (const word of words) {
      if (!current) {
        if (word.length <= maxChars) {
          current = word;
        } else {
          for (let i = 0; i < word.length; i += maxChars) {
            lines.push(word.slice(i, i + maxChars));
          }
        }
      } else if (current.length + 1 + word.length <= maxChars) {
        current += ` ${word}`;
      } else {
        lines.push(current);
        if (word.length <= maxChars) {
          current = word;
        } else {
          for (let i = 0; i < word.length; i += maxChars) {
            lines.push(word.slice(i, i + maxChars));
          }
          current = "";
        }
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

function formatDateReadable(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toISOString().slice(0, 10);
}

function kindLabel(kind: string): string {
  switch (kind) {
    case "project":
      return "PROJECT";
    case "submission":
      return "HAND-IN";
    case "teachback":
      return "TEACH-BACK";
    case "certificate":
      return "CERTIFICATE";
    default:
      return "ITEM";
  }
}

export function generatePortfolioPdfBytes(
  portfolio: PortfolioPdfInput,
  verifyBaseUrl = "https://youteachyou.com/verify",
): Uint8Array {
  // Portrait A4: 595 x 842 pt
  const pageW = 595;
  const pageH = 842;
  const marginX = 48;
  const topY = pageH - 54;
  const bottomY = 58;

  const primary: [number, number, number] = [0.09, 0.294, 0.255]; // #174B41
  const accent: [number, number, number] = [0.714, 0.259, 0.118]; // #B6421E
  const ink: [number, number, number] = [0.09, 0.14, 0.14];
  const muted: [number, number, number] = [0.33, 0.4, 0.39];

  const cleanVerifyBase = verifyBaseUrl.replace(/\/+$/, "");

  const pages: string[][] = [];
  let cmds: string[] = [];
  let y = topY;

  const startPage = (isFirst: boolean) => {
    cmds = [];
    // Warm ivory paper background (#FAF9F4)
    cmds.push("0.980 0.976 0.957 rg");
    cmds.push(`0 0 ${pageW} ${pageH} re f`);
    // Top forest-green bar
    cmds.push(`${primary[0]} ${primary[1]} ${primary[2]} rg`);
    cmds.push(`0 ${pageH - 12} ${pageW} 12 re f`);
    pages.push(cmds);
    y = isFirst ? topY : topY - 12;
  };

  const addText = (
    font: "F1" | "F2" | "F3",
    size: number,
    x: number,
    posY: number,
    value: string,
    color: [number, number, number] = ink,
  ) => {
    cmds.push(`${color[0]} ${color[1]} ${color[2]} rg`);
    cmds.push("BT");
    cmds.push(`/${font} ${size} Tf`);
    cmds.push(`1 0 0 1 ${x} ${posY} Tm`);
    cmds.push(`(${toPdfAscii(value)}) Tj`);
    cmds.push("ET");
  };

  const addRule = (posY: number, color: [number, number, number] = [0.85, 0.87, 0.84], width = 0.8) => {
    cmds.push(`${color[0]} ${color[1]} ${color[2]} RG`);
    cmds.push(`${width} w`);
    cmds.push(`${marginX} ${posY} m ${pageW - marginX} ${posY} l S`);
  };

  const ensureSpace = (neededPt: number) => {
    if (y - neededPt < bottomY) {
      startPage(false);
    }
  };

  const writeWrapped = (
    text: string,
    options: {
      font?: "F1" | "F2" | "F3";
      size?: number;
      maxChars?: number;
      lineHeight?: number;
      color?: [number, number, number];
      x?: number;
      maxLines?: number;
    } = {},
  ) => {
    const font = options.font ?? "F2";
    const size = options.size ?? 10.5;
    const maxChars = options.maxChars ?? 82;
    const lineHeight = options.lineHeight ?? 14.5;
    const color = options.color ?? ink;
    const x = options.x ?? marginX;
    let lines = wrapText(text, maxChars);
    if (options.maxLines && lines.length > options.maxLines) {
      lines = lines.slice(0, options.maxLines);
      lines[lines.length - 1] = `${lines[lines.length - 1].slice(0, maxChars - 3)}...`;
    }
    for (const line of lines) {
      ensureSpace(lineHeight + 4);
      addText(font, size, x, y, line, color);
      y -= lineHeight;
    }
  };

  // Start first page and write header
  startPage(true);

  addText("F2", 10, marginX, y, "YOU TEACH YOU  |  LEARNER PORTFOLIO", primary);
  y -= 28;
  writeWrapped(portfolio.displayName || "Learner", {
    font: "F1",
    size: 24,
    maxChars: 40,
    lineHeight: 28,
    color: ink,
  });

  if (portfolio.bio?.trim()) {
    y -= 2;
    writeWrapped(portfolio.bio.trim(), {
      font: "F2",
      size: 11,
      maxChars: 80,
      lineHeight: 15,
      color: muted,
      maxLines: 6,
    });
  }

  const exportedDate = formatDateReadable(
    portfolio.exportedAt || new Date().toISOString(),
  );
  y -= 2;
  addText(
    "F2",
    9,
    marginX,
    y,
    `Saved ${exportedDate}  |  ${portfolio.items.length} item${portfolio.items.length === 1 ? "" : "s"}  |  Display name only`,
    muted,
  );
  y -= 10;
  // Accent bar below header
  cmds.push(`${accent[0]} ${accent[1]} ${accent[2]} rg`);
  cmds.push(`${marginX} ${y} 96 2.5 re f`);
  y -= 22;

  if (portfolio.items.length === 0) {
    writeWrapped("No portfolio items are included in this export.", {
      font: "F2",
      size: 11,
      color: muted,
    });
  }

  for (let i = 0; i < portfolio.items.length; i++) {
    const item = portfolio.items[i];
    ensureSpace(88);

    // Item header line
    const badge = `${i + 1}. ${kindLabel(item.kind)}`;
    addText("F2", 9, marginX, y, badge, accent);
    const sourceMeta = [item.universityName, item.courseTitle]
      .filter(Boolean)
      .join(" - ");
    if (sourceMeta) {
      addText(
        "F2",
        9,
        marginX + 110,
        y,
        sourceMeta.slice(0, 62),
        muted,
      );
    }
    y -= 17;

    writeWrapped(item.title, {
      font: "F1",
      size: 14,
      maxChars: 64,
      lineHeight: 18,
      color: primary,
    });

    if (item.note?.trim()) {
      y -= 2;
      writeWrapped(`Learner note: ${item.note.trim()}`, {
        font: "F2",
        size: 10.5,
        maxChars: 82,
        lineHeight: 14.5,
        color: ink,
        maxLines: 10,
      });
    }

    if (item.kind === "project") {
      if (item.projectSummary?.trim()) {
        y -= 2;
        writeWrapped(item.projectSummary.trim(), {
          font: "F2",
          size: 10.5,
          maxChars: 82,
          lineHeight: 14.5,
          color: ink,
          maxLines: 14,
        });
      }
      if (item.fileName) {
        y -= 2;
        writeWrapped(`Attached file: ${item.fileName}`, {
          font: "F2",
          size: 9.5,
          color: muted,
        });
      }
      if (item.externalUrl) {
        y -= 2;
        writeWrapped(`Link: ${item.externalUrl}`, {
          font: "F2",
          size: 9.5,
          color: primary,
        });
      }
    }

    if (item.kind === "submission") {
      if (item.itemTitle) {
        y -= 2;
        writeWrapped(`Project task: ${item.itemTitle}`, {
          font: "F2",
          size: 9.5,
          color: muted,
        });
      }
      if (item.answerText?.trim()) {
        y -= 2;
        writeWrapped(item.answerText.trim(), {
          font: "F2",
          size: 10.5,
          maxChars: 82,
          lineHeight: 14.5,
          color: ink,
          maxLines: 14,
        });
      }
      if (item.fileName) {
        y -= 2;
        writeWrapped(`Hand-in file: ${item.fileName}`, {
          font: "F2",
          size: 9.5,
          color: muted,
        });
      }
    }

    if (item.kind === "teachback") {
      if (item.teachBackTitle && item.teachBackTitle !== item.title) {
        y -= 2;
        writeWrapped(`Lesson: ${item.teachBackTitle}`, {
          font: "F2",
          size: 9.5,
          color: muted,
        });
      }
      if (item.teachBackBody?.trim()) {
        y -= 2;
        writeWrapped(item.teachBackBody.trim(), {
          font: "F2",
          size: 10.5,
          maxChars: 82,
          lineHeight: 14.5,
          color: ink,
          maxLines: 14,
        });
      }
      const transcript =
        item.teachBackAudioTranscript || item.teachBackTranscript;
      if (transcript?.trim()) {
        y -= 2;
        writeWrapped(`Audio transcript: ${transcript.trim()}`, {
          font: "F2",
          size: 9.5,
          maxChars: 84,
          lineHeight: 13.5,
          color: muted,
          maxLines: 8,
        });
      }
      const photosCount = item.teachBackPhotos?.length ?? item.photoCount ?? 0;
      if (photosCount > 0) {
        y -= 2;
        writeWrapped(
          `Includes ${photosCount} photo${photosCount === 1 ? "" : "s"} in the online portfolio.`,
          {
            font: "F2",
            size: 9.5,
            color: muted,
          },
        );
      }
    }

    if (item.kind === "certificate") {
      if (item.completionDate) {
        y -= 2;
        writeWrapped(
          `Completed: ${formatDateReadable(item.completionDate)}${item.certificateWithdrawn ? " (WITHDRAWN)" : ""}`,
          {
            font: "F2",
            size: 9.5,
            color: item.certificateWithdrawn ? accent : muted,
          },
        );
      }
      if (item.certificateSummary?.trim()) {
        y -= 2;
        writeWrapped(`What was built or done: ${item.certificateSummary.trim()}`, {
          font: "F2",
          size: 10.5,
          maxChars: 82,
          lineHeight: 14.5,
          color: ink,
          maxLines: 8,
        });
      }
      if (item.certificateId) {
        y -= 3;
        ensureSpace(32);
        addText(
          "F3",
          10.5,
          marginX,
          y,
          `Certificate ID: ${item.certificateId}`,
          primary,
        );
        y -= 14;
        const verifyUrl = `${cleanVerifyBase}?id=${item.certificateId}`;
        writeWrapped(`Verify certificate: ${verifyUrl}`, {
          font: "F2",
          size: 9.5,
          maxChars: 84,
          lineHeight: 13,
          color: muted,
        });
      }
    }

    y -= 6;
    if (i < portfolio.items.length - 1) {
      ensureSpace(16);
      addRule(y);
      y -= 16;
    }
  }

  // Add page footer to every page
  const totalPages = pages.length;
  for (let p = 0; p < totalPages; p++) {
    const pageCmds = pages[p];
    pageCmds.push("0.85 0.87 0.84 RG");
    pageCmds.push("0.6 w");
    pageCmds.push(`${marginX} 42 m ${pageW - marginX} 42 l S`);
    pageCmds.push(`${muted[0]} ${muted[1]} ${muted[2]} rg`);
    pageCmds.push("BT");
    pageCmds.push("/F2 8.5 Tf");
    pageCmds.push(`1 0 0 1 ${marginX} 28 Tm`);
    pageCmds.push(
      `(${toPdfAscii(`You Teach You Learner Portfolio  |  Verify certificates at ${cleanVerifyBase}`)}) Tj`,
    );
    pageCmds.push("ET");
    pageCmds.push("BT");
    pageCmds.push("/F2 8.5 Tf");
    pageCmds.push(`1 0 0 1 ${pageW - marginX - 58} 28 Tm`);
    pageCmds.push(`(${toPdfAscii(`Page ${p + 1} of ${totalPages}`)}) Tj`);
    pageCmds.push("ET");
  }

  // Build PDF 1.4 objects
  // 1 = Catalog, 2 = Pages, 3 = F1 (Times-Bold), 4 = F2 (Helvetica), 5 = F3 (Courier-Bold)
  // Then for each page i: pageObj = 6 + i*2, streamObj = 7 + i*2
  const encoder = new TextEncoder();
  const pageObjNums: number[] = [];
  const pageObjects: string[] = [];

  for (let i = 0; i < totalPages; i++) {
    const pageNum = 6 + i * 2;
    const contentNum = 7 + i * 2;
    pageObjNums.push(pageNum);
    const streamContent = `${pages[i].join("\n")}\n`;
    const byteLen = encoder.encode(streamContent).length;
    pageObjects.push(
      `${pageNum} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW} ${pageH}] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >> >> /Contents ${contentNum} 0 R >>\nendobj\n`,
    );
    pageObjects.push(
      `${contentNum} 0 obj\n<< /Length ${byteLen} >>\nstream\n${streamContent}endstream\nendobj\n`,
    );
  }

  const objects: string[] = [
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    `2 0 obj\n<< /Type /Pages /Kids [${pageObjNums.map((n) => `${n} 0 R`).join(" ")}] /Count ${totalPages} >>\nendobj\n`,
    "3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Times-Bold >>\nendobj\n",
    "4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
    "5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Courier-Bold >>\nendobj\n",
    ...pageObjects,
  ];

  const header = "%PDF-1.4\n%\xE2\xE3\xCF\xD3\n";
  let body = header;
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(encoder.encode(body).length);
    body += obj;
  }

  const xrefOffset = encoder.encode(body).length;
  let xref = `xref\n0 ${objects.length + 1}\n`;
  xref += "0000000000 65535 f \n";
  for (let i = 1; i < offsets.length; i++) {
    xref += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  }

  const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return encoder.encode(body + xref + trailer);
}

export function downloadPortfolioPdfInBrowser(
  portfolio:
    | PortfolioPdfInput
    | {
        displayName: string;
        bio?: string;
        items: OfflinePortfolioItem[];
      },
): void {
  const origin =
    typeof window !== "undefined" && window.location?.origin
      ? `${window.location.origin}/verify`
      : "https://youteachyou.com/verify";
  const bytes = generatePortfolioPdfBytes(portfolio, origin);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  const slug =
    (portfolio.displayName || "learner")
      .replace(/[^a-z0-9]+/gi, "-")
      .replace(/^-+|-+$/g, "")
      .toLowerCase() || "learner";
  const a = document.createElement("a");
  a.href = url;
  a.download = `${slug}-portfolio.pdf`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
