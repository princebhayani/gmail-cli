import { homedir } from "node:os";
import path from "node:path";
import fs from "node:fs";
import open from "open";
import { listAttachments, getAttachmentData } from "../gmail/client.js";
import { loadLastList } from "../lastList.js";
import { parseAccountFlag, requireAccount } from "../config.js";
import { info, aiResponse, success, error, errorBox } from "../ui.js";

const DOWNLOADS_DIR = path.join(homedir(), "Downloads", "pgm");

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function safeFilename(name: string): string {
  return (
    name
      .replace(/[/\\:*?"<>|]/g, "_")
      .replace(/\s+/g, "_")
      .trim() || "attachment"
  );
}

function base64urlDecode(data: string): Buffer {
  const base64 = data.replace(/-/g, "+").replace(/_/g, "/");
  const padding = base64.length % 4;
  const padded = padding ? base64 + "=".repeat(4 - padding) : base64;
  return Buffer.from(padded, "base64");
}

export async function gmailAttach(args: string[]): Promise<void> {
  const { account: explicitAccount, rest: afterAccount } = parseAccountFlag(args);
  const account = requireAccount(explicitAccount);
  const download = afterAccount.includes("--download");
  const openAfter = afterAccount.includes("--open");
  const rest = afterAccount.filter((a) => a !== "--download" && a !== "--open");
  const indexArg = rest.find((a) => !a.startsWith("--"));
  const index = indexArg ? parseInt(indexArg, 10) : NaN;

  if (!Number.isInteger(index) || index < 1) {
    info("Usage: pgm attach <index> [--download] [--open]");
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

  try {
    const attachments = await listAttachments(msg.id, account);

    if (attachments.length === 0) {
      aiResponse("No attachments.");
      return;
    }

    console.log("");
    info("Filename".padEnd(50) + "Size");
    info("-".repeat(60));
    for (const a of attachments) {
      const name = safeFilename(a.filename).slice(0, 48);
      const sizeStr = formatSize(a.size);
      aiResponse(name.padEnd(50) + sizeStr);
    }

    if (!download && !openAfter) {
      console.log("");
      info("To download: pgm attach " + index + " --download");
      info("To download and open in default app: pgm attach " + index + " --download --open");
      return;
    }
    if (openAfter && !download) {
      errorBox("--open only works with --download.");
      process.exitCode = 1;
      return;
    }

    const messageDir = path.join(DOWNLOADS_DIR, msg.id);
    try {
      if (!fs.existsSync(DOWNLOADS_DIR)) {
        fs.mkdirSync(DOWNLOADS_DIR, { recursive: true });
      }
      if (!fs.existsSync(messageDir)) {
        fs.mkdirSync(messageDir, { recursive: true });
      }
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      errorBox("Could not create download directory. " + detail);
      process.exitCode = 1;
      return;
    }

    const seen = new Map<string, number>();
    const savedPaths: string[] = [];
    for (const a of attachments) {
      let filePath = path.join(messageDir, safeFilename(a.filename));
      if (fs.existsSync(filePath)) {
        const n = (seen.get(a.filename) ?? 0) + 1;
        seen.set(a.filename, n);
        const ext = path.extname(filePath);
        const base = path.basename(filePath, ext);
        const dir = path.dirname(filePath);
        filePath = path.join(dir, `${base} (${n})${ext}`);
      } else {
        seen.set(a.filename, 1);
      }

      try {
        const { data } = await getAttachmentData(msg.id, a.attachmentId, account);
        const buf = base64urlDecode(data);
        fs.writeFileSync(filePath, buf);
        savedPaths.push(filePath);
        success(`  Saved: ${filePath}`);
      } catch (err) {
        const detail = err instanceof Error ? err.message : String(err);
        error(`Failed to download ${a.filename}: ${detail}`);
        process.exitCode = 1;
      }
    }

    console.log("");
    success("Downloaded to: " + messageDir);

    if (openAfter && savedPaths.length > 0) {
      try {
        await open(savedPaths[0]);
      } catch (err) {
        const detail = err instanceof Error ? err.message : String(err);
        error("Could not open file: " + detail);
      }
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Request failed";
    errorBox(msg);
    process.exitCode = 1;
  }
}
