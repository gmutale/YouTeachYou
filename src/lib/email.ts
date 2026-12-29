import crypto from "node:crypto";
import net from "node:net";
import tls from "node:tls";

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

type EmailSender = (msg: EmailMessage) => Promise<void>;

let testSenderOverride: EmailSender | null = null;

export function setEmailSenderForTest(sender: EmailSender | null): void {
  testSenderOverride = sender;
}

export function isEmailDeliveryConfigured(
  env: Record<string, string | undefined> = process.env,
): boolean {
  if (testSenderOverride) return true;
  const from = env.EMAIL_FROM?.trim();
  if (!from) return false;
  if (env.RESEND_API_KEY?.trim()) return true;
  if (env.SMTP_HOST?.trim()) return true;
  return false;
}

function sanitizeHeader(value: string): string {
  return value.replace(/[\r\n]+/g, " ").trim();
}

async function sendViaResend(
  msg: EmailMessage,
  apiKey: string,
  from: string,
): Promise<void> {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from,
      to: [msg.to],
      subject: sanitizeHeader(msg.subject),
      text: msg.text,
      ...(msg.html ? { html: msg.html } : {}),
    }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Email provider rejected request (${res.status}): ${body}`);
  }
}

async function sendViaSmtp(
  msg: EmailMessage,
  opts: {
    host: string;
    port: number;
    secure: boolean;
    user?: string;
    pass?: string;
    from: string;
  },
): Promise<void> {
  const envelopeFrom =
    opts.from.match(/<([^>]+)>/)?.[1]?.trim() || opts.from.trim();
  const envelopeTo = sanitizeHeader(msg.to);

  let socket: net.Socket | tls.TLSSocket = opts.secure
    ? tls.connect({ host: opts.host, port: opts.port, servername: opts.host })
    : net.connect({ host: opts.host, port: opts.port });

  socket.setTimeout(15_000);

  let buffer = "";
  let waitingResolve: ((line: string) => void) | null = null;
  let waitingReject: ((err: Error) => void) | null = null;

  const attachListeners = (sock: net.Socket | tls.TLSSocket) => {
    sock.on("data", (chunk: Buffer) => {
      buffer += chunk.toString("utf8");
      const lines = buffer.split("\r\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        // Multi-line SMTP replies have '-' after the 3-digit code; wait for final line with space.
        if (/^\d{3} /.test(line) && waitingResolve) {
          const resolve = waitingResolve;
          waitingResolve = null;
          waitingReject = null;
          resolve(line);
        }
      }
    });
    sock.on("error", (err) => {
      if (waitingReject) {
        const reject = waitingReject;
        waitingResolve = null;
        waitingReject = null;
        reject(err);
      }
    });
    sock.on("timeout", () => {
      sock.destroy();
      if (waitingReject) {
        const reject = waitingReject;
        waitingResolve = null;
        waitingReject = null;
        reject(new Error("SMTP connection timed out."));
      }
    });
  };

  const readReply = (): Promise<string> =>
    new Promise((resolve, reject) => {
      waitingResolve = resolve;
      waitingReject = reject;
    });

  const sendCommand = async (cmd: string, expectedPrefix: string) => {
    const replyPromise = readReply();
    socket.write(`${cmd}\r\n`);
    const reply = await replyPromise;
    if (!reply.startsWith(expectedPrefix)) {
      throw new Error(`SMTP error on "${cmd.split(" ")[0]}": ${reply}`);
    }
    return reply;
  };

  attachListeners(socket);

  try {
    const greeting = await readReply();
    if (!greeting.startsWith("220")) {
      throw new Error(`SMTP greeting failed: ${greeting}`);
    }

    await sendCommand("EHLO youteachyou.local", "250");

    if (!opts.secure && opts.port === 587) {
      await sendCommand("STARTTLS", "220");
      socket.removeAllListeners("data");
      socket.removeAllListeners("error");
      socket.removeAllListeners("timeout");
      socket = tls.connect({
        socket,
        servername: opts.host,
      });
      socket.setTimeout(15_000);
      buffer = "";
      attachListeners(socket);
      await sendCommand("EHLO youteachyou.local", "250");
    }

    if (opts.user && opts.pass) {
      const token = Buffer.from(
        `\u0000${opts.user}\u0000${opts.pass}`,
        "utf8",
      ).toString("base64");
      await sendCommand(`AUTH PLAIN ${token}`, "235");
    }

    await sendCommand(`MAIL FROM:<${envelopeFrom}>`, "250");
    await sendCommand(`RCPT TO:<${envelopeTo}>`, "250");
    await sendCommand("DATA", "354");

    const dotStuff = (raw: string) =>
      raw.replace(/\r?\n/g, "\r\n").replace(/^\./gm, "..");
    const safeText = dotStuff(msg.text);
    const payloadLines = [
      `From: ${sanitizeHeader(opts.from)}`,
      `To: ${envelopeTo}`,
      `Subject: ${sanitizeHeader(msg.subject)}`,
      "MIME-Version: 1.0",
    ];
    if (msg.html) {
      const boundary = `yty-${crypto.randomBytes(12).toString("hex")}`;
      const safeHtml = dotStuff(msg.html);
      payloadLines.push(
        `Content-Type: multipart/alternative; boundary="${boundary}"`,
        "",
        `--${boundary}`,
        "Content-Type: text/plain; charset=UTF-8",
        "",
        safeText,
        `--${boundary}`,
        "Content-Type: text/html; charset=UTF-8",
        "",
        safeHtml,
        `--${boundary}--`,
        ".",
      );
    } else {
      payloadLines.push(
        "Content-Type: text/plain; charset=UTF-8",
        "",
        safeText,
        ".",
      );
    }
    const payload = payloadLines.join("\r\n");

    const dataReply = readReply();
    socket.write(`${payload}\r\n`);
    const finalReply = await dataReply;
    if (!finalReply.startsWith("250")) {
      throw new Error(`SMTP DATA rejected: ${finalReply}`);
    }

    await sendCommand("QUIT", "221").catch(() => {});
  } finally {
    socket.end();
  }
}

export async function sendEmail(
  msg: EmailMessage,
  env: Record<string, string | undefined> = process.env,
): Promise<void> {
  if (testSenderOverride) {
    await testSenderOverride(msg);
    return;
  }
  const from = env.EMAIL_FROM?.trim();
  if (!from) {
    throw new Error("Email delivery is not configured (EMAIL_FROM missing).");
  }
  const resendKey = env.RESEND_API_KEY?.trim();
  if (resendKey) {
    await sendViaResend(msg, resendKey, from);
    return;
  }
  const host = env.SMTP_HOST?.trim();
  if (host) {
    const port = Number(env.SMTP_PORT || 587);
    const secure =
      env.SMTP_SECURE === "true" || env.SMTP_SECURE === "1" || port === 465;
    await sendViaSmtp(msg, {
      host,
      port,
      secure,
      user: env.SMTP_USER?.trim() || undefined,
      pass: env.SMTP_PASS || undefined,
      from,
    });
    return;
  }
  throw new Error("Email delivery is not configured.");
}
