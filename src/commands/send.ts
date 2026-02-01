import fs from "node:fs";
import path from "node:path";
import { getMessageFull, sendMessage, sendReply } from "../gmail/client.js";
import { loadLastList } from "../lastList.js";
import { parseAccountFlag, requireAccount } from "../config.js";
import { generateEmail, generateReply, requireGeminiConfig } from "./aiCompose.js";
import { promptEditAndReply, promptEditAndSend } from "../editDraft.js";
import { info, successBox, errorBox } from "../ui.js";

const DEFAULT_MIME = "application/octet-stream";
const MIME_MAP: Record<string, string> = {
  ".txt": "text/plain",
  ".html": "text/html",
  ".pdf": "application/pdf",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".gif": "image/gif",
  ".zip": "application/zip",
  ".json": "application/json",
};

function getMimeType(filename: string): string {
  const ext = path.extname(filename).toLowerCase();
  return MIME_MAP[ext] ?? DEFAULT_MIME;
}

function parseSendArgs(args: string[]): {
  to: string | null;
  subject: string | null;
  body: string | null;
  cc: string | null;
  bcc: string | null;
  attachments: string[];
} {
  let to: string | null = null;
  let subject: string | null = null;
  let body: string | null = null;
  let cc: string | null = null;
  let bcc: string | null = null;
  const attachments: string[] = [];

  function collectUntilNextFlag(start: number): { value: string; nextIndex: number } {
    const parts: string[] = [];
    let i = start;
    while (i < args.length && !args[i].startsWith("--")) {
      parts.push(args[i]);
      i++;
    }
    return { value: parts.join(" ").trim(), nextIndex: i - 1 };
  }

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    const next = args[i + 1];
    if (a === "--to" && next !== undefined) {
      to = next;
      i++;
    } else if (a === "--subject") {
      const { value, nextIndex } = collectUntilNextFlag(i + 1);
      subject = value || null;
      i = nextIndex;
    } else if (a === "--body") {
      const { value, nextIndex } = collectUntilNextFlag(i + 1);
      body = value || null;
      i = nextIndex;
    } else if (a === "--cc" && next !== undefined) {
      cc = next;
      i++;
    } else if (a === "--bcc" && next !== undefined) {
      bcc = next;
      i++;
    } else if (a === "--attach") {
      i++;
      while (i < args.length && !args[i].startsWith("--")) {
        attachments.push(args[i]);
        i++;
      }
      i--;
    }
  }
  return { to, subject, body, cc, bcc, attachments };
}

export async function gmailSend(args: string[]): Promise<void> {
  const { to, subject, body, cc, bcc, attachments } = parseSendArgs(args);

  if (!to?.trim()) {
    info("Usage: pgm send --to <address> --subject <subject> --body <text> [--cc <address>] [--bcc <address>] [--attach <path> ...]");
    info("Run 'pgm help' for usage.");
    process.exitCode = 1;
    return;
  }
  if (!subject?.trim()) {
    errorBox("--subject is required.");
    process.exitCode = 1;
    return;
  }
  if (body === null || (typeof body === "string" && !body.trim())) {
    errorBox("--body is required.");
    process.exitCode = 1;
    return;
  }

  const payload: {
    to: string;
    subject: string;
    body: string;
    cc?: string;
    bcc?: string;
    attachments?: Array<{ filename: string; contentBase64: string; mimeType: string }>;
  } = {
    to: to.trim(),
    subject: subject.trim(),
    body: (body ?? "").trim(),
  };
  if (cc?.trim()) payload.cc = cc.trim();
  if (bcc?.trim()) payload.bcc = bcc.trim();

  if (attachments.length > 0) {
    payload.attachments = [];
    for (const p of attachments) {
      const resolved = path.resolve(p);
      if (!fs.existsSync(resolved)) {
        errorBox(`File not found: ${p}`);
        process.exitCode = 1;
        return;
      }
      const stat = fs.statSync(resolved);
      if (!stat.isFile()) {
        errorBox(`Not a file: ${p}`);
        process.exitCode = 1;
        return;
      }
      const buf = fs.readFileSync(resolved);
      const contentBase64 = buf.toString("base64");
      const filename = path.basename(resolved);
      payload.attachments.push({
        filename,
        contentBase64,
        mimeType: getMimeType(filename),
      });
    }
  }

  try {
    const account = requireAccount(parseAccountFlag(args).account);
    const result = await sendMessage(payload, account);
    const details: string[] = [];
    if (result.id) details.push(`Id: ${result.id}`);
    if (result.threadId) details.push(`Thread: ${result.threadId}`);
    successBox(["Message sent.", ...details].join("\n"), "✓ Sent");
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Send failed";
    errorBox(msg);
    process.exitCode = 1;
  }
}

function parseSendAIArgs(args: string[]): {
  to: string | null;
  prompt: string | null;
  edit: boolean;
} {
  let to: string | null = null;
  let prompt: string | null = null;
  let edit = true;

  function collectUntilNextFlag(start: number): { value: string; nextIndex: number } {
    const parts: string[] = [];
    let i = start;
    while (i < args.length && !args[i].startsWith("--")) {
      parts.push(args[i]);
      i++;
    }
    return { value: parts.join(" ").trim(), nextIndex: i - 1 };
  }

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    const next = args[i + 1];
    if (a === "--to" && next !== undefined) {
      to = next;
      i++;
    } else if (a === "--prompt") {
      const { value, nextIndex } = collectUntilNextFlag(i + 1);
      prompt = value || null;
      i = nextIndex;
    } else if (a === "--yes" || a === "-y") {
      edit = false;
    }
  }
  return { to, prompt, edit };
}

export async function gmailSendAI(args: string[]): Promise<void> {
  const { account: explicitAccount, rest } = parseAccountFlag(args);
  const account = requireAccount(explicitAccount);
  const { to, prompt, edit } = parseSendAIArgs(rest);

  if (!to?.trim()) {
    info("Usage: pgm send-ai --to <address> --prompt \"<describe what to write>\" [--yes]");
    info("Example: pgm send-ai --to john@example.com --prompt \"Introduce yourself and ask for a meeting\"");
    info("  --yes, -y  Send immediately without edit prompt (default: ask Send/Edit/Cancel)");
    process.exitCode = 1;
    return;
  }
  if (!prompt?.trim()) {
    errorBox("--prompt is required (describe what the email should say).");
    process.exitCode = 1;
    return;
  }

  const geminiCfg = requireGeminiConfig();

  try {
    info("Generating email with Gemini...");
    const { subject, body } = await generateEmail(
      geminiCfg.apiKey,
      geminiCfg.model,
      to.trim(),
      prompt.trim()
    );

    const draft = { to: to.trim(), subject, body };

    if (edit) {
      await promptEditAndSend(draft, async (d) => {
        const result = await sendMessage(d, account);
        const details: string[] = [];
        if (result.id) details.push(`Id: ${result.id}`);
        if (result.threadId) details.push(`Thread: ${result.threadId}`);
        successBox(["Message sent (via Gemini).", ...details].join("\n"), "✓ Sent");
      });
    } else {
      const result = await sendMessage(draft, account);
      const details: string[] = [];
      if (result.id) details.push(`Id: ${result.id}`);
      if (result.threadId) details.push(`Thread: ${result.threadId}`);
      successBox(["Message sent (via Gemini).", ...details].join("\n"), "✓ Sent");
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Send failed";
    errorBox(msg);
    process.exitCode = 1;
  }
}

function collectUntilNextFlag(args: string[], start: number): { value: string; nextIndex: number } {
  const parts: string[] = [];
  let i = start;
  while (i < args.length && !args[i].startsWith("--")) {
    parts.push(args[i]);
    i++;
  }
  return { value: parts.join(" ").trim(), nextIndex: i - 1 };
}

function parseReplyArgs(rest: string[]): {
  ai: boolean;
  prompt: string | null;
  body: string;
  edit: boolean;
} {
  const ai = rest.includes("--ai");
  const edit = !rest.includes("--yes") && !rest.includes("-y");
  let prompt: string | null = null;
  const processed: string[] = [];

  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (a === "--prompt") {
      const { value, nextIndex } = collectUntilNextFlag(rest, i + 1);
      prompt = value || null;
      i = nextIndex;
      continue;
    }
    if (a !== "--ai" && a !== "--yes" && a !== "-y") processed.push(a);
  }

  const bodyArgs = processed.filter((a) => !a.startsWith("--"));
  let body = bodyArgs.join(" ").trim();
  if (bodyArgs.length === 1 && bodyArgs[0]) {
    const s = bodyArgs[0];
    if (s.startsWith('"') && s.endsWith('"')) body = s.slice(1, -1);
    else if (s.startsWith("'") && s.endsWith("'")) body = s.slice(1, -1);
  }
  return { ai, prompt, body: body.trim(), edit };
}

export async function gmailReply(args: string[]): Promise<void> {
  const { account: explicitAccount, rest } = parseAccountFlag(args);
  const account = requireAccount(explicitAccount);
  const indexArg = rest.find((a) => !a.startsWith("--") && a !== "--ai");
  const index = indexArg ? parseInt(indexArg, 10) : NaN;
  if (!Number.isInteger(index) || index < 1) {
    info('Usage: pgm reply <index> "<message>"');
    info('       pgm reply <index> --ai [--prompt "<optional instruction>"]');
    info("  index: 1-based position from last list (run unread/today/search first)");
    info("Run 'pgm help' for usage.");
    process.exitCode = 1;
    return;
  }

  const list = loadLastList(account);
  if (!list || list.length === 0) {
    errorBox("No recent list. Run 'pgm unread', 'pgm today', or 'pgm search \"...\"' first.");
    process.exitCode = 1;
    return;
  }

  const msg = list[index - 1];
  if (!msg) {
    errorBox(`Index ${index} out of range (list has ${list.length} message(s)).`);
    process.exitCode = 1;
    return;
  }

  const { ai, prompt: customPrompt, body, edit: wantEdit } = parseReplyArgs(
    rest.filter((a) => a !== indexArg)
  );

  if (ai) {
    const geminiCfg = requireGeminiConfig();
    try {
      const full = await getMessageFull(msg.id, account);
      const originalText = [
        `From: ${full.headers.from ?? ""}`,
        `To: ${full.headers.to ?? ""}`,
        `Subject: ${full.headers.subject ?? ""}`,
        "",
        full.body ?? "",
      ].join("\n");

      info("Generating reply with Gemini...");
      const { body: replyBody } = await generateReply(
        geminiCfg.apiKey,
        geminiCfg.model,
        originalText,
        customPrompt ?? undefined
      );

      if (!replyBody.trim()) {
        errorBox("Gemini returned an empty reply.");
        process.exitCode = 1;
        return;
      }

      if (wantEdit) {
        await promptEditAndReply({ body: replyBody }, async (finalBody) => {
          const result = await sendReply(msg.id, finalBody, account);
          const details: string[] = [];
          if (result.id) details.push(`Id: ${result.id}`);
          if (result.threadId) details.push(`Thread: ${result.threadId}`);
          successBox(["Reply sent (via Gemini).", ...details].join("\n"), "✓ Sent");
        });
      } else {
        const result = await sendReply(msg.id, replyBody, account);
        const details: string[] = [];
        if (result.id) details.push(`Id: ${result.id}`);
        if (result.threadId) details.push(`Thread: ${result.threadId}`);
        successBox(["Reply sent (via Gemini).", ...details].join("\n"), "✓ Sent");
      }
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : "Reply failed";
      errorBox(errMsg);
      process.exitCode = 1;
    }
    return;
  }

  if (!body) {
    errorBox('Reply message body is required (e.g. pgm reply 1 "Your reply text")\n       Or use --ai to let Gemini draft the reply: pgm reply 1 --ai');
    process.exitCode = 1;
    return;
  }

  try {
    const result = await sendReply(msg.id, body, account);
    const details: string[] = [];
    if (result.id) details.push(`Id: ${result.id}`);
    if (result.threadId) details.push(`Thread: ${result.threadId}`);
    successBox(["Reply sent.", ...details].join("\n"), "✓ Sent");
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : "Reply failed";
    errorBox(errMsg);
    process.exitCode = 1;
  }
}
