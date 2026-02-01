import { homedir } from "node:os";
import path from "node:path";
import fs from "node:fs";
import { normalizeAccountKey } from "./auth/store.js";

export interface CachedMessage {
  id: string;
  threadId?: string;
  from: string;
  subject: string;
  date: string;
}

const DIR = path.join(homedir(), ".pgm");

function getFilePath(accountKey: string): string {
  const safe = (accountKey || "default").replace(/[^a-z0-9._@+-]/gi, "_");
  return path.join(DIR, `last-list-${safe}.json`);
}

export function saveLastList(
  messages: CachedMessage[],
  accountKey?: string | null
): void {
  try {
    if (!fs.existsSync(DIR)) {
      fs.mkdirSync(DIR, { recursive: true });
    }
    const key = accountKey ? normalizeAccountKey(accountKey) : "default";
    const file = getFilePath(key);
    fs.writeFileSync(file, JSON.stringify({ messages }, null, 0), "utf-8");
  } catch {
    // ignore cache write errors
  }
}

export function loadLastList(accountKey?: string | null): CachedMessage[] | null {
  try {
    const key = accountKey ? normalizeAccountKey(accountKey) : "default";
    const file = getFilePath(key);
    if (!fs.existsSync(file)) return null;
    const raw = fs.readFileSync(file, "utf-8");
    const data = JSON.parse(raw) as { messages?: CachedMessage[] };
    return Array.isArray(data.messages) ? data.messages : null;
  } catch {
    return null;
  }
}
