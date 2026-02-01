import fs from "node:fs";
import path from "node:path";
import {
  listDrafts,
  getDraft,
  createDraft,
  sendDraft,
  type SendMessageOpts,
} from "../gmail/client.js";
import { parseAccountFlag, requireAccount } from "../config.js";
import { info, aiResponse, successBox, errorBox } from "../ui.js";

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

function parseDraftCreateArgs(args: string[]): {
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

export async function gmailDraftsList(args: string[]): Promise<void> {
  const { account: explicitAccount, rest } = parseAccountFlag(args);
  const account = requireAccount(explicitAccount);
  const json = rest.includes("--json");
  let max = 10;
  let nextToken: string | null = null;

  for (let i = 0; i < rest.length; i++) {
    if (rest[i] === "--max" && rest[i + 1] !== undefined) {
      max = Math.min(100, Math.max(1, parseInt(rest[i + 1], 10) || 10));
      i++;
    } else if (rest[i] === "--next" && rest[i + 1] !== undefined) {
      nextToken = rest[i + 1];
      i++;
    }
  }

  try {
    const result = await listDrafts(max, nextToken, account);

    if (json) {
      console.log(
        JSON.stringify({
          drafts: result.drafts,
          nextPageToken: result.nextPageToken,
        })
      );
      return;
    }

    if (result.drafts.length === 0) {
      aiResponse("No drafts found.");
      if (result.nextPageToken) {
        info("To see the next page: --next " + result.nextPageToken);
      }
      return;
    }

    const idWidth = Math.max(20, ...result.drafts.map((d) => d.id.length));
    info(["Id".padEnd(idWidth), "Snippet"].join(" "));
    info("-".repeat(idWidth + 50));

    for (const d of result.drafts) {
      const snippet = (d.snippet ?? "").slice(0, 60).replace(/\s+/g, " ");
      aiResponse(d.id.padEnd(idWidth) + " " + snippet);
    }

    if (result.nextPageToken) {
      console.log("");
      info("Next page: --next " + result.nextPageToken);
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Request failed";
    errorBox(msg);
    process.exitCode = 1;
  }
}

export async function gmailDraftCreate(args: string[]): Promise<void> {
  const { account: explicitAccount, rest } = parseAccountFlag(args);
  const account = requireAccount(explicitAccount);
  const { to, subject, body, cc, bcc, attachments } = parseDraftCreateArgs(rest);

  if (!to?.trim()) {
    info("Usage: pgm draft create --to <address> --subject <subject> --body <text> [--cc <address>] [--bcc <address>] [--attach <path> ...]");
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

  const payload: SendMessageOpts = {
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
      payload.attachments!.push({
        filename,
        contentBase64,
        mimeType: getMimeType(filename),
      });
    }
  }

  try {
    const { id } = await createDraft(payload, account);
    successBox(`Id: ${id}\n\nSend with: pgm draft send ${id}`, "✓ Draft created");
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Create failed";
    errorBox(msg);
    process.exitCode = 1;
  }
}

export async function gmailDraftSend(args: string[]): Promise<void> {
  const { account: explicitAccount, rest } = parseAccountFlag(args);
  const account = requireAccount(explicitAccount);
  const draftId = rest.find((a) => !a.startsWith("--"));

  if (!draftId?.trim()) {
    info("Usage: pgm draft send <draftId>");
    process.exitCode = 1;
    return;
  }

  try {
    const result = await sendDraft(draftId.trim(), account);
    const details: string[] = [`Message id: ${result.id}`];
    if (result.threadId) details.push(`Thread: ${result.threadId}`);
    successBox(details.join("\n"), "✓ Draft sent");
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Send failed";
    errorBox(msg);
    process.exitCode = 1;
  }
}

export async function gmailDraftOpen(args: string[]): Promise<void> {
  const { account: explicitAccount, rest } = parseAccountFlag(args);
  const account = requireAccount(explicitAccount);
  const draftId = rest.find((a) => !a.startsWith("--"));

  if (!draftId?.trim()) {
    info("Usage: pgm draft open <draftId>");
    process.exitCode = 1;
    return;
  }

  try {
    const draft = await getDraft(draftId.trim(), account);
    console.log("");
    for (const [name, val] of Object.entries(draft.headers)) {
      if (["from", "to", "subject", "date", "cc", "bcc"].includes(name)) {
        aiResponse(`${name}: ${val}`);
      }
    }
    console.log("");
    aiResponse("---");
    console.log("");
    aiResponse(draft.body ?? "(no body)");
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Request failed";
    errorBox(msg);
    process.exitCode = 1;
  }
}
