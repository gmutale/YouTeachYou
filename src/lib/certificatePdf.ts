import type { Certificate } from "./types.ts";

/**
 * Pure, zero-dependency PDF 1.4 certificate generator that works identically on
 * the server (Node) and in the browser (including completely offline in /offline).
 * Prints learner display name, course, university (with brand accent colour),
 * completion date, teacher-approved summary of what was done (never a grade),
 * certificate ID, and the public lookup page address.
 */

function toPdfAscii(text: string): string {
  // Replace common Unicode punctuation with clean ASCII/WinAnsi equivalents and
  // escape PDF literal string delimiters.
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
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    if (!current) {
      current = word;
    } else if (current.length + 1 + word.length <= maxChars) {
      current += ` ${word}`;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function hexToRgbPdf(hex: string | undefined, fallback: [number, number, number]): [number, number, number] {
  if (!hex || !/^#[0-9a-fA-F]{6}$/.test(hex)) return fallback;
  return [
    Number((parseInt(hex.slice(1, 3), 16) / 255).toFixed(3)),
    Number((parseInt(hex.slice(3, 5), 16) / 255).toFixed(3)),
    Number((parseInt(hex.slice(5, 7), 16) / 255).toFixed(3)),
  ];
}

function formatDateReadable(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toISOString().slice(0, 10);
}

export function generateCertificatePdfBytes(
  cert: Pick<
    Certificate,
    | "id"
    | "learnerDisplayName"
    | "courseTitle"
    | "universityName"
    | "universityBrandPrimary"
    | "universityBrandAccent"
    | "completionDate"
    | "summary"
    | "language"
    | "issuedByName"
    | "creditedTeachBacks"
  >,
  verifyBaseUrl = "https://youteachyou.com/verify",
): Uint8Array {
  // Landscape A4: 842 x 595 pt
  const pageW = 842;
  const pageH = 595;

  const primary = hexToRgbPdf(cert.universityBrandPrimary, [0.09, 0.294, 0.255]); // #174B41
  const accent = hexToRgbPdf(cert.universityBrandAccent, [0.875, 0.38, 0.192]); // #DF6131

  const cleanBase = verifyBaseUrl.replace(/\/+$/, "");
  const lookupDisplay = cleanBase;
  const directVerifyUrl = `${cleanBase}?id=${cert.id}`;

  const cmds: string[] = [];

  // Warm ivory paper background (#FAF9F4)
  cmds.push("0.980 0.976 0.957 rg");
  cmds.push(`0 0 ${pageW} ${pageH} re f`);

  // Outer brand border & inner thin rule
  cmds.push(`${primary[0]} ${primary[1]} ${primary[2]} RG`);
  cmds.push("3 w");
  cmds.push(`28 28 ${pageW - 56} ${pageH - 56} re S`);
  cmds.push(`${accent[0]} ${accent[1]} ${accent[2]} RG`);
  cmds.push("1 w");
  cmds.push(`38 38 ${pageW - 76} ${pageH - 76} re S`);

  // Top accent bar
  cmds.push(`${primary[0]} ${primary[1]} ${primary[2]} rg`);
  cmds.push(`28 ${pageH - 42} ${pageW - 56} 14 re f`);

  const addText = (
    font: "F1" | "F2" | "F3",
    size: number,
    x: number,
    y: number,
    value: string,
    color: [number, number, number] = [0.11, 0.12, 0.11],
  ) => {
    cmds.push(`${color[0]} ${color[1]} ${color[2]} rg`);
    cmds.push("BT");
    cmds.push(`/${font} ${size} Tf`);
    cmds.push(`1 0 0 1 ${x} ${y} Tm`);
    cmds.push(`(${toPdfAscii(value)}) Tj`);
    cmds.push("ET");
  };

  // Header
  addText(
    "F2",
    11,
    64,
    pageH - 86,
    `YOU TEACH YOU  |  CERTIFICATE OF COMPLETION${cert.language && cert.language !== "default" ? `  (${cert.language})` : ""}`,
    primary,
  );
  addText("F1", 22, 64, pageH - 122, cert.universityName, primary);

  // Horizontal accent rule
  cmds.push(`${accent[0]} ${accent[1]} ${accent[2]} rg`);
  cmds.push(`64 ${pageH - 138} 120 2.5 re f`);

  // Recipient
  addText("F2", 11, 64, pageH - 172, "THIS CERTIFIES THAT", [0.35, 0.37, 0.35]);
  addText("F1", 30, 64, pageH - 210, cert.learnerDisplayName, [0.08, 0.09, 0.08]);

  // Course completed
  addText("F2", 11, 64, pageH - 246, "COMPLETED THE COURSE", [0.35, 0.37, 0.35]);
  const courseLines = wrapText(cert.courseTitle, 52).slice(0, 2);
  let y = pageH - 278;
  for (const line of courseLines) {
    addText("F1", 22, 64, y, line, primary);
    y -= 28;
  }

  // What was built or done
  y -= 8;
  addText("F2", 11, 64, y, "WHAT WAS BUILT OR DONE", [0.35, 0.37, 0.35]);
  y -= 20;
  const hasTeachBacks = Boolean(
    cert.creditedTeachBacks && cert.creditedTeachBacks.length > 0,
  );
  const summaryLines = wrapText(cert.summary, 88).slice(0, hasTeachBacks ? 3 : 5);
  for (const line of summaryLines) {
    addText("F2", 12, 64, y, line, [0.14, 0.16, 0.14]);
    y -= 18;
  }

  // Optional learner-credited teach-back lessons (off by default)
  if (hasTeachBacks && cert.creditedTeachBacks) {
    y -= 6;
    addText("F2", 10.5, 64, y, "PUBLISHED TEACH-BACK LESSONS", primary);
    y -= 16;
    const titlesText = cert.creditedTeachBacks.map((tb) => tb.title).join("  |  ");
    const tbLines = wrapText(titlesText, 92).slice(0, 2);
    for (const line of tbLines) {
      addText("F2", 11, 64, y, line, [0.14, 0.16, 0.14]);
      y -= 15;
    }
  }

  // Footer metadata: completion date, confirmed by, certificate ID, lookup address
  const footerY = 128;
  cmds.push("0.82 0.84 0.80 RG");
  cmds.push("0.8 w");
  cmds.push(`64 ${footerY + 20} m ${pageW - 64} ${footerY + 20} l S`);

  addText("F2", 10, 64, footerY, "COMPLETION DATE", [0.38, 0.4, 0.38]);
  addText("F2", 12, 64, footerY - 16, formatDateReadable(cert.completionDate));

  addText("F2", 10, 230, footerY, "CONFIRMED BY", [0.38, 0.4, 0.38]);
  addText("F2", 12, 230, footerY - 16, cert.issuedByName);

  addText("F2", 10, 470, footerY, "CERTIFICATE ID", [0.38, 0.4, 0.38]);
  addText("F3", 12, 470, footerY - 16, cert.id, primary);

  addText(
    "F2",
    9.5,
    64,
    72,
    `Verify online at: ${lookupDisplay}  (Direct link: ${directVerifyUrl})`,
    [0.3, 0.32, 0.3],
  );
  addText(
    "F2",
    9,
    64,
    56,
    "Issued by You Teach You. Public verification shows only the fields made public by the learner or university.",
    [0.42, 0.44, 0.42],
  );

  const streamContent = `${cmds.join("\n")}\n`;
  const encoder = new TextEncoder();
  const streamByteLen = encoder.encode(streamContent).length;

  const objects: string[] = [
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
    `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW} ${pageH}] /Resources << /Font << /F1 4 0 R /F2 5 0 R /F3 6 0 R >> >> /Contents 7 0 R >>\nendobj\n`,
    "4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Times-Bold >>\nendobj\n",
    "5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
    "6 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Courier-Bold >>\nendobj\n",
    `7 0 obj\n<< /Length ${streamByteLen} >>\nstream\n${streamContent}endstream\nendobj\n`,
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

export function downloadCertificatePdfInBrowser(
  cert: Pick<
    Certificate,
    | "id"
    | "learnerDisplayName"
    | "courseTitle"
    | "universityName"
    | "universityBrandPrimary"
    | "universityBrandAccent"
    | "completionDate"
    | "summary"
    | "language"
    | "issuedByName"
    | "creditedTeachBacks"
  >,
): void {
  const origin =
    typeof window !== "undefined" && window.location?.origin
      ? `${window.location.origin}/verify`
      : "https://youteachyou.com/verify";
  const bytes = generateCertificatePdfBytes(cert, origin);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  const slug =
    cert.courseTitle.replace(/[^a-z0-9]+/gi, "-").toLowerCase() ||
    "certificate";
  const a = document.createElement("a");
  a.href = url;
  a.download = `${slug}-${cert.id.toLowerCase()}.pdf`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
