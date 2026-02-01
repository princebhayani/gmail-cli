import { createInterface } from "node:readline";
import { listMessages, getMessageFull } from "../gmail/client.js";
import { saveLastList, loadLastList } from "../lastList.js";
import { parseAccountFlag, requireAccount } from "../config.js";
import { info, aiResponse, errorBox } from "../ui.js";

const DEFAULT_LIMIT = 10;

type OutputFormat = "table" | "json" | "plain";

function parseArgs(
  args: string[],
  options: { hasQuery: boolean }
): {
  next: string | null;
  query: string | null;
  json: boolean;
  plain: boolean;
  rest: string[];
} {
  const { rest: afterAccount } = parseAccountFlag(args);
  let next: string | null = null;
  const queryParts: string[] = [];
  let json = false;
  let plain = false;

  for (let i = 0; i < afterAccount.length; i++) {
    const a = afterAccount[i];
    if (a === "--next" && afterAccount[i + 1] !== undefined) {
      next = afterAccount[i + 1];
      i++;
    } else if (a === "--json") {
      json = true;
    } else if (a === "--plain") {
      plain = true;
    } else if (a !== undefined && !a.startsWith("--")) {
      if (options.hasQuery) {
        queryParts.push(a.startsWith('"') && a.endsWith('"') ? a.slice(1, -1) : a);
      }
    }
  }
  const query = options.hasQuery
    ? queryParts.length > 0
      ? queryParts.join(" ").trim() || null
      : null
    : null;
  return { next, query, json, plain, rest: afterAccount };
}

function getOutputFormat(json: boolean, plain: boolean): OutputFormat {
  if (json) return "json";
  if (plain) return "plain";
  return "table";
}

function formatDate(iso: string): string {
  if (!iso) return "";
  try {
    const d = new Date(iso);
    return isNaN(d.getTime()) ? iso : d.toLocaleString();
  } catch {
    return iso;
  }
}

function truncate(s: string, max: number): string {
  if (s.length <= max) return s;
  return s.slice(0, max - 1) + "…";
}

export async function gmailUnread(args: string[]): Promise<void> {
  const { next, json, plain } = parseArgs(args, { hasQuery: false });
  const account = requireAccount(parseAccountFlag(args).account);
  await fetchAndDisplay("is:unread", next, getOutputFormat(json, plain), account);
}

export async function gmailToday(args: string[]): Promise<void> {
  const { next, json, plain } = parseArgs(args, { hasQuery: false });
  const account = requireAccount(parseAccountFlag(args).account);
  const today = new Date();
  const q = `after:${today.getFullYear()}/${today.getMonth() + 1}/${today.getDate()}`;
  await fetchAndDisplay(q, next, getOutputFormat(json, plain), account);
}

export async function gmailSearch(args: string[]): Promise<void> {
  const { next, query, json, plain } = parseArgs(args, { hasQuery: true });
  if (!query) {
    info('Usage: pgm search "<query>" [--next PAGE_TOKEN] [--json] [--plain]');
    info("Run 'pgm help' for usage.");
    process.exitCode = 1;
    return;
  }
  const account = requireAccount(parseAccountFlag(args).account);
  await fetchAndDisplay(query, next, getOutputFormat(json, plain), account);
}

/** Gmail category queries: in:inbox + category (Primary, Promotions, Social, Updates). */
const CATEGORY_QUERIES = {
  primary: "in:inbox category:primary",
  promotions: "in:inbox category:promotions",
  social: "in:inbox category:social",
  updates: "in:inbox category:updates",
  all: "in:inbox",
} as const;

export async function gmailPrimary(args: string[]): Promise<void> {
  const { next, json, plain } = parseArgs(args, { hasQuery: false });
  const account = requireAccount(parseAccountFlag(args).account);
  await fetchAndDisplay(CATEGORY_QUERIES.primary, next, getOutputFormat(json, plain), account);
}

export async function gmailPromotions(args: string[]): Promise<void> {
  const { next, json, plain } = parseArgs(args, { hasQuery: false });
  const account = requireAccount(parseAccountFlag(args).account);
  await fetchAndDisplay(CATEGORY_QUERIES.promotions, next, getOutputFormat(json, plain), account);
}

export async function gmailSocial(args: string[]): Promise<void> {
  const { next, json, plain } = parseArgs(args, { hasQuery: false });
  const account = requireAccount(parseAccountFlag(args).account);
  await fetchAndDisplay(CATEGORY_QUERIES.social, next, getOutputFormat(json, plain), account);
}

export async function gmailUpdates(args: string[]): Promise<void> {
  const { next, json, plain } = parseArgs(args, { hasQuery: false });
  const account = requireAccount(parseAccountFlag(args).account);
  await fetchAndDisplay(CATEGORY_QUERIES.updates, next, getOutputFormat(json, plain), account);
}

export async function gmailAll(args: string[]): Promise<void> {
  const { next, json, plain } = parseArgs(args, { hasQuery: false });
  const account = requireAccount(parseAccountFlag(args).account);
  await fetchAndDisplay(CATEGORY_QUERIES.all, next, getOutputFormat(json, plain), account);
}

async function fetchAndDisplay(
  q: string,
  pageToken: string | null,
  format: OutputFormat,
  account: string
): Promise<void> {
  try {
    const result = await listMessages(q, DEFAULT_LIMIT, pageToken, account);
    const messages = result.messages;

    if (format === "json") {
      const out = JSON.stringify({
        messages,
        nextPageToken: result.nextPageToken,
      });
      console.log(out);
      if (messages.length > 0) {
        saveLastList(messages, account);
      }
      return;
    }

    if (format === "plain") {
      for (const m of messages) {
        const row = [m.id, m.threadId ?? "", m.from, m.subject, m.date].join("\t");
        console.log(row);
      }
      if (messages.length > 0) {
        saveLastList(messages, account);
      }
      if (result.nextPageToken) {
        info("nextPageToken: " + result.nextPageToken);
      }
      return;
    }

    if (messages.length === 0) {
      aiResponse("No messages found.");
      if (result.nextPageToken) {
        info("To see the next page, run the same command with: --next " + result.nextPageToken);
      }
      return;
    }

    const fromWidth = Math.min(40, Math.max(10, ...messages.map((m) => m.from.length)));
    const subjectWidth = Math.min(60, Math.max(20, ...messages.map((m) => m.subject.length)));

    const header = ["Index".padEnd(6), "From".padEnd(fromWidth), "Subject".padEnd(subjectWidth), "Date"].join(" ");
    const sep = "-".repeat(6 + fromWidth + subjectWidth + 30);
    info(header);
    info(sep);

    messages.forEach((m, i) => {
      const idx = (i + 1).toString().padEnd(6);
      const from = truncate(m.from, fromWidth).padEnd(fromWidth);
      const subj = truncate(m.subject, subjectWidth).padEnd(subjectWidth);
      const date = formatDate(m.date);
      aiResponse([idx, from, subj, date].join(" "));
    });

    saveLastList(messages, account);

    const nextToken = result.nextPageToken;
    if (nextToken && nextToken !== pageToken) {
      console.log("");
      info("To see the next page, run the same command with: --next " + nextToken);
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Request failed";
    errorBox(msg);
    process.exitCode = 1;
  }
}

const DISPLAY_HEADERS = ["from", "to", "subject", "date", "cc", "bcc", "reply-to"];
const WRAP_WIDTH = Math.min(process.stdout.columns || 80, 100);
const LINES_PER_PAGE = Math.max(10, (process.stdout.rows || 24) - 4);

function wrapLine(s: string, width: number): string[] {
  const lines: string[] = [];
  let rest = s;
  while (rest.length > 0) {
    if (rest.length <= width) {
      lines.push(rest);
      break;
    }
    const chunk = rest.slice(0, width);
    const lastSpace = chunk.lastIndexOf(" ");
    const breakAt = lastSpace > width / 2 ? lastSpace + 1 : width;
    lines.push(rest.slice(0, breakAt));
    rest = rest.slice(breakAt).replace(/^\s+/, "");
  }
  return lines;
}

function wrapBody(body: string, width: number): string[] {
  const out: string[] = [];
  for (const line of body.split(/\r?\n/)) {
    out.push(...wrapLine(line, width));
  }
  return out;
}

/** Short type label from filename extension (doc, image, sheet, etc.). */
function attachmentTypeLabel(filename: string): string {
  const ext = filename.split(".").pop()?.toLowerCase() ?? "";
  if (["pdf", "doc", "docx", "odt", "rtf", "txt"].includes(ext)) return "doc";
  if (["xls", "xlsx", "ods", "csv"].includes(ext)) return "sheet";
  if (["ppt", "pptx", "odp"].includes(ext)) return "slides";
  if (["jpg", "jpeg", "png", "gif", "webp", "bmp", "svg"].includes(ext)) return "image";
  if (["zip", "rar", "7z", "tar", "gz"].includes(ext)) return "archive";
  return ext || "file";
}

function displayFullMessage(
  headers: Record<string, string>,
  body: string,
  links: string[],
  attachments: Array<{ filename: string }> = []
): string[] {
  const lines: string[] = [];
  lines.push("");
  for (const name of DISPLAY_HEADERS) {
    const val = headers[name];
    if (val) {
      const label = name.charAt(0).toUpperCase() + name.slice(1).replace(/-/g, "-");
      lines.push(`${label}: ${val}`);
    }
  }
  if (attachments.length > 0) {
    const parts = attachments.map((a) => {
      const type = attachmentTypeLabel(a.filename);
      return `${a.filename} (${type})`;
    });
    lines.push("");
    lines.push(`Attachments: ${parts.join(", ")}`);
    lines.push(`  → Use 'pgm attach <index>' to list or download.`);
  }
  lines.push("");
  lines.push("---");
  lines.push("");
  lines.push(...wrapBody(body, WRAP_WIDTH));
  if (links.length > 0) {
    lines.push("");
    lines.push("---");
    lines.push("Links:");
    for (const link of links) {
      lines.push(`  ${link}`);
    }
  }
  return lines;
}

async function paginate(lines: string[]): Promise<void> {
  if (!process.stdin.isTTY || lines.length <= LINES_PER_PAGE) {
    for (const line of lines) console.log(line);
    return;
  }
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  let offset = 0;
  while (offset < lines.length) {
    const chunk = lines.slice(offset, offset + LINES_PER_PAGE);
    for (const line of chunk) console.log(line);
    offset += LINES_PER_PAGE;
    if (offset < lines.length) {
      await new Promise<void>((resolve) => {
        rl.question("\n--- Press Enter for more (q to skip) ---", (ans) => {
          if (ans?.toLowerCase().startsWith("q")) {
            offset = lines.length;
          }
          resolve();
        });
      });
    }
  }
  rl.close();
}

export async function gmailOpen(args: string[]): Promise<void> {
  const { account: explicitAccount, rest } = parseAccountFlag(args);
  const account = requireAccount(explicitAccount);
  const indexArg = rest.find((a) => !a.startsWith("--"));
  const index = indexArg ? parseInt(indexArg, 10) : NaN;
  if (!Number.isInteger(index) || index < 1) {
    info("Usage: pgm open <index> [--account <email>]");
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
    const data = await getMessageFull(msg.id, account);

    const headers = data.headers ?? {};
    const body = data.body ?? "(no body)";
    const links = data.links ?? [];
    const attachments = data.attachments ?? [];
    const lines = displayFullMessage(headers, body, links, attachments);
    await paginate(lines);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Request failed";
    errorBox(msg);
    process.exitCode = 1;
  }
}
