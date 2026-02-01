import { OAuth2Client } from "google-auth-library";
import { convert as htmlToText } from "html-to-text";
import { loadTokens, saveTokens } from "../auth/store.js";
import { getCliConfig } from "../config.js";

const GMAIL_API_BASE = "https://gmail.googleapis.com/gmail/v1/users/me";
const EXPIRY_BUFFER_MS = 5 * 60 * 1000;

interface GmailMessageListResponse {
  messages?: Array<{ id: string; threadId: string }>;
  nextPageToken?: string;
}

interface GmailMessageGetResponse {
  id: string;
  threadId: string;
  labelIds?: string[];
  internalDate?: string;
  payload?: {
    headers?: Array<{ name: string; value: string }>;
  };
}

interface MessagePart {
  mimeType?: string;
  filename?: string;
  body?: { attachmentId?: string; size?: number; data?: string };
  parts?: MessagePart[];
}

interface GmailMessageFullResponse {
  id: string;
  threadId: string;
  labelIds?: string[];
  internalDate?: string;
  payload?: {
    headers?: Array<{ name: string; value: string }>;
    mimeType?: string;
    body?: { attachmentId?: string; size?: number; data?: string };
    parts?: MessagePart[];
  };
}

export interface MessageMetadata {
  id: string;
  threadId?: string;
  from: string;
  subject: string;
  date: string;
}

export interface ListMessagesResult {
  messages: MessageMetadata[];
  nextPageToken: string | null;
}

export interface FullMessageResult {
  headers: Record<string, string>;
  body: string;
  links: string[];
  attachments: AttachmentInfo[];
}

export interface AttachmentInfo {
  attachmentId: string;
  filename: string;
  size: number;
}

export interface ActionResult {
  id: string;
  success: boolean;
  error?: string;
}

export type MessageAction = "read" | "archive" | "delete" | "label" | "unlabel" | "relabel";

export interface SendMessageOpts {
  to: string;
  subject: string;
  body: string;
  cc?: string;
  bcc?: string;
  attachments?: Array<{ filename: string; contentBase64: string; mimeType: string }>;
}

function getHeader(
  headers: Array<{ name: string; value: string }> | undefined,
  name: string
): string {
  if (!headers) return "";
  const h = headers.find((x) => x.name.toLowerCase() === name.toLowerCase());
  return h?.value ?? "";
}

export type AccountOrNull = string | null | undefined;

async function getValidAccessToken(
  account?: AccountOrNull
): Promise<{ token: string; email: string }> {
  const tokens = loadTokens(account ?? null);
  if (!tokens?.accessToken || !tokens?.refreshToken) {
    throw new Error("Not authenticated. Run: pgm auth login");
  }

  const expiry = tokens.expiry ? new Date(tokens.expiry) : null;
  const now = Date.now();
  if (expiry && expiry.getTime() - EXPIRY_BUFFER_MS > now) {
    return { token: tokens.accessToken, email: tokens.email };
  }

  const { clientId, clientSecret } = getCliConfig();
  if (!clientId || !clientSecret) {
    throw new Error("OAuth not configured. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.");
  }

  const redirectUri = "http://localhost:3847/callback";
  const client = new OAuth2Client(clientId, clientSecret, redirectUri);
  client.setCredentials({ refresh_token: tokens.refreshToken });

  const { credentials } = await client.refreshAccessToken();
  if (!credentials.access_token) {
    throw new Error("Failed to refresh access token");
  }

  const newExpiry = credentials.expiry_date
    ? new Date(credentials.expiry_date).toISOString()
    : new Date(Date.now() + 3600 * 1000).toISOString();

  saveTokens({
    email: tokens.email,
    googleId: tokens.googleId,
    accessToken: credentials.access_token,
    refreshToken: credentials.refresh_token ?? tokens.refreshToken,
    expiry: newExpiry,
  });

  return { token: credentials.access_token, email: tokens.email };
}

async function gmailFetch<T>(
  path: string,
  params?: Record<string, string>,
  account?: AccountOrNull
): Promise<T> {
  const { token } = await getValidAccessToken(account);
  const url = new URL(`${GMAIL_API_BASE}${path}`);
  if (params) {
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  }
  const res = await fetch(url.toString(), {
    headers: { Authorization: `Bearer ${token}` },
  });

  if (!res.ok) {
    const body = await res.text();
    let errMessage = `Gmail API error ${res.status}`;
    try {
      const json = JSON.parse(body) as { error?: { message?: string } };
      if (json.error?.message) errMessage = json.error.message;
    } catch {
      if (body) errMessage += `: ${body.slice(0, 200)}`;
    }
    throw new Error(errMessage);
  }

  return res.json() as Promise<T>;
}

async function gmailFetchPost<T>(
  path: string,
  body?: Record<string, unknown>,
  account?: AccountOrNull
): Promise<T> {
  const { token } = await getValidAccessToken(account);
  const url = `${GMAIL_API_BASE}${path}`;
  const init: RequestInit = {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
  };
  if (body) (init as { body: string }).body = JSON.stringify(body);
  const res = await fetch(url, init);

  if (!res.ok) {
    const text = await res.text();
    let errMessage = `Gmail API error ${res.status}`;
    try {
      const json = JSON.parse(text) as { error?: { message?: string } };
      if (json.error?.message) errMessage = json.error.message;
    } catch {
      if (text) errMessage += `: ${text.slice(0, 200)}`;
    }
    throw new Error(errMessage);
  }

  const contentType = res.headers.get("content-type");
  const text = await res.text();
  if (contentType?.includes("application/json") && text) {
    return JSON.parse(text) as T;
  }
  return undefined as T;
}

export async function listMessages(
  q: string,
  maxResults: number,
  pageToken: string | null,
  account?: AccountOrNull
): Promise<ListMessagesResult> {
  const listParams: Record<string, string> = {
    maxResults: String(Math.min(Math.max(1, maxResults), 100)),
  };
  if (q) listParams.q = q;
  if (pageToken) listParams.pageToken = pageToken;

  const list = await gmailFetch<GmailMessageListResponse>(
    "/messages",
    listParams,
    account
  );

  const messageIds = list.messages?.map((m) => m.id) ?? [];
  const messages: MessageMetadata[] = [];

  for (const id of messageIds) {
    try {
      const msg = await gmailFetch<GmailMessageGetResponse>(
        `/messages/${id}`,
        { format: "metadata" },
        account
      );
      const headers = msg.payload?.headers ?? [];
      const from = getHeader(headers, "From");
      const subject = getHeader(headers, "Subject");
      const dateHeader = getHeader(headers, "Date");
      const internalDate = msg.internalDate
        ? new Date(parseInt(msg.internalDate, 10)).toISOString()
        : dateHeader;
      messages.push({
        id: msg.id,
        threadId: msg.threadId,
        from,
        subject: subject.slice(0, 80) + (subject.length > 80 ? "…" : ""),
        date: internalDate,
      });
    } catch {
      messages.push({
        id,
        from: "",
        subject: "(failed to load)",
        date: "",
      } as MessageMetadata);
    }
  }

  return {
    messages,
    nextPageToken: list.nextPageToken ?? null,
  };
}

function decodeBase64Url(data: string | undefined): string {
  if (!data) return "";
  try {
    const buf = Buffer.from(data, "base64url");
    return buf.toString("utf-8");
  } catch {
    return "";
  }
}

function collectParts(part: MessagePart, acc: { plain: string; html: string }): void {
  const mime = (part.mimeType ?? "").toLowerCase();
  if (part.body?.data) {
    const decoded = decodeBase64Url(part.body.data);
    if (mime === "text/plain") acc.plain += decoded;
    else if (mime === "text/html") acc.html += decoded;
  }
  for (const p of part.parts ?? []) {
    collectParts(p, acc);
  }
}

function htmlToPlainText(html: string): string {
  if (!html.trim()) return "";
  try {
    return htmlToText(html, {
      wordwrap: 80,
      selectors: [{ selector: "a", options: { hideLinkHrefIfSameAsText: false } }],
    });
  } catch {
    return html;
  }
}

const LINK_REGEX = /https?:\/\/[^\s<>"']+/gi;

function extractLinks(text: string): string[] {
  const seen = new Set<string>();
  const links: string[] = [];
  let m: RegExpExecArray | null;
  const re = new RegExp(LINK_REGEX.source, "gi");
  while ((m = re.exec(text)) !== null) {
    const url = m[0].replace(/[.,;:)]+$/, "");
    if (!seen.has(url)) {
      seen.add(url);
      links.push(url);
    }
  }
  return links;
}

function collectAttachmentsFromPayload(
  payload: GmailMessageFullResponse["payload"]
): AttachmentInfo[] {
  const acc: AttachmentInfo[] = [];
  if (payload?.body?.attachmentId) {
    acc.push({
      attachmentId: payload.body.attachmentId,
      filename: "attachment",
      size: payload.body.size ?? 0,
    });
  }
  for (const part of payload?.parts ?? []) {
    collectAttachmentParts(part, acc);
  }
  return acc;
}

function collectAttachmentParts(part: MessagePart, acc: AttachmentInfo[]): void {
  if (part.body?.attachmentId) {
    acc.push({
      attachmentId: part.body.attachmentId,
      filename: (part.filename ?? "attachment").trim() || "attachment",
      size: part.body.size ?? 0,
    });
  }
  for (const p of part.parts ?? []) {
    collectAttachmentParts(p, acc);
  }
}

export async function getMessageFull(
  messageId: string,
  account?: AccountOrNull
): Promise<FullMessageResult> {
  const msg = await gmailFetch<GmailMessageFullResponse>(
    `/messages/${messageId}`,
    { format: "full" },
    account
  );

  const payload = msg.payload;
  const headersArr = payload?.headers ?? [];
  const headers: Record<string, string> = {};
  for (const h of headersArr) {
    headers[h.name.toLowerCase()] = h.value;
  }

  const acc = { plain: "", html: "" };

  if (payload?.body?.data) {
    const decoded = decodeBase64Url(payload.body.data);
    const mime = (payload.mimeType ?? "").toLowerCase();
    if (mime === "text/plain") acc.plain = decoded;
    else if (mime === "text/html") acc.html = decoded;
    else acc.plain = decoded;
  }

  for (const part of payload?.parts ?? []) {
    collectParts(part, acc);
  }

  const body = acc.plain.trim() || htmlToPlainText(acc.html);
  const bodyText = body || "(no body)";

  const links = extractLinks(bodyText);
  const attachments = collectAttachmentsFromPayload(payload);
  return { headers, body: bodyText, links, attachments };
}

export async function listAttachments(
  messageId: string,
  account?: AccountOrNull
): Promise<AttachmentInfo[]> {
  const msg = await gmailFetch<GmailMessageFullResponse>(
    `/messages/${messageId}`,
    { format: "full" },
    account
  );
  return collectAttachmentsFromPayload(msg.payload);
}

interface GmailAttachmentResponse {
  data?: string;
  size?: number;
}

export async function getAttachmentData(
  messageId: string,
  attachmentId: string,
  account?: AccountOrNull
): Promise<{ data: string }> {
  const res = await gmailFetch<GmailAttachmentResponse>(
    `/messages/${messageId}/attachments/${attachmentId}`,
    undefined,
    account
  );
  if (!res.data) {
    throw new Error("Attachment data not found");
  }
  return { data: res.data };
}

const SYSTEM_LABELS = new Set([
  "INBOX",
  "UNREAD",
  "STARRED",
  "SENT",
  "DRAFT",
  "TRASH",
  "SPAM",
  "IMPORTANT",
  "CATEGORY_PERSONAL",
  "CATEGORY_SOCIAL",
  "CATEGORY_UPDATES",
  "CATEGORY_FORUMS",
  "CATEGORY_PROMOTIONS",
]);

const FRIENDLY_LABEL_MAP: Record<string, string> = {
  primary: "CATEGORY_PERSONAL",
  personal: "CATEGORY_PERSONAL",
  social: "CATEGORY_SOCIAL",
  updates: "CATEGORY_UPDATES",
  promotions: "CATEGORY_PROMOTIONS",
  forums: "CATEGORY_FORUMS",
  forum: "CATEGORY_FORUMS",
};

interface GmailLabel {
  id: string;
  name?: string;
  type?: string;
}

interface GmailLabelsListResponse {
  labels?: GmailLabel[];
}

export async function listLabelsApi(
  account?: AccountOrNull
): Promise<Array<{ id: string; name: string; type?: string }>> {
  const res = await gmailFetch<GmailLabelsListResponse>("/labels", undefined, account);
  const labels = res.labels ?? [];
  return labels.map((l) => ({
    id: l.id,
    name: l.name ?? l.id,
    ...(l.type ? { type: l.type } : {}),
  }));
}

async function listLabelsInternal(account?: AccountOrNull): Promise<GmailLabel[]> {
  const res = await gmailFetch<GmailLabelsListResponse>("/labels", undefined, account);
  return res.labels ?? [];
}

async function resolveLabelId(
  labelNameOrId: string,
  account?: AccountOrNull
): Promise<string> {
  const trimmed = labelNameOrId.trim();
  const upper = trimmed.toUpperCase().replace(/\s+/g, "_");
  const lower = trimmed.toLowerCase();

  if (SYSTEM_LABELS.has(upper)) return upper;
  if (FRIENDLY_LABEL_MAP[lower]) return FRIENDLY_LABEL_MAP[lower];

  const labels = await listLabelsInternal(account);
  const byName = labels.find((l) => l.name?.toLowerCase() === lower);
  if (byName) return byName.id;
  const byId = labels.find((l) => l.id === trimmed);
  if (byId) return byId.id;

  const knownIds = new Set(labels.map((l) => l.id));
  if (!SYSTEM_LABELS.has(trimmed) && !knownIds.has(trimmed)) {
    const hints = ["Primary", "Social", "Updates", "Promotions", "INBOX", "STARRED"];
    throw new Error(
      `Label "${trimmed}" not found. Create it in Gmail (mail.google.com) first, or use: ${hints.join(", ")}`
    );
  }
  return trimmed;
}

async function modifyMessage(
  messageId: string,
  opts: { addLabelIds?: string[]; removeLabelIds?: string[] },
  account?: AccountOrNull
): Promise<void> {
  await gmailFetchPost(
    `/messages/${messageId}/modify`,
    {
      addLabelIds: opts.addLabelIds ?? [],
      removeLabelIds: opts.removeLabelIds ?? [],
    },
    account
  );
}

async function trashMessage(
  messageId: string,
  account?: AccountOrNull
): Promise<void> {
  await gmailFetchPost(`/messages/${messageId}/trash`, undefined, account);
}

export async function executeMessageActions(
  ids: string[],
  action: MessageAction,
  labelNameOrId?: string,
  opts?: { from?: string; to?: string },
  account?: AccountOrNull
): Promise<ActionResult[]> {
  const results: ActionResult[] = [];

  if (action === "read") {
    for (const id of ids) {
      try {
        await modifyMessage(id, { removeLabelIds: ["UNREAD"] }, account);
        results.push({ id, success: true });
      } catch (err) {
        results.push({
          id,
          success: false,
          error: err instanceof Error ? err.message : "Unknown error",
        });
      }
    }
    return results;
  }

  if (action === "archive") {
    for (const id of ids) {
      try {
        await modifyMessage(id, { removeLabelIds: ["INBOX"] }, account);
        results.push({ id, success: true });
      } catch (err) {
        results.push({
          id,
          success: false,
          error: err instanceof Error ? err.message : "Unknown error",
        });
      }
    }
    return results;
  }

  if (action === "delete") {
    for (const id of ids) {
      try {
        await trashMessage(id, account);
        results.push({ id, success: true });
      } catch (err) {
        results.push({
          id,
          success: false,
          error: err instanceof Error ? err.message : "Unknown error",
        });
      }
    }
    return results;
  }

  if (action === "label") {
    if (!labelNameOrId?.trim()) {
      throw new Error("Label name or ID required for 'label' action");
    }
    const labelId = await resolveLabelId(labelNameOrId.trim(), account);
    for (const id of ids) {
      try {
        await modifyMessage(id, { addLabelIds: [labelId] }, account);
        results.push({ id, success: true });
      } catch (err) {
        results.push({
          id,
          success: false,
          error: err instanceof Error ? err.message : "Unknown error",
        });
      }
    }
    return results;
  }

  if (action === "unlabel") {
    if (!labelNameOrId?.trim()) {
      throw new Error("Label name or ID required for 'unlabel' action");
    }
    const labelId = await resolveLabelId(labelNameOrId.trim(), account);
    for (const id of ids) {
      try {
        await modifyMessage(id, { removeLabelIds: [labelId] }, account);
        results.push({ id, success: true });
      } catch (err) {
        results.push({
          id,
          success: false,
          error: err instanceof Error ? err.message : "Unknown error",
        });
      }
    }
    return results;
  }

  if (action === "relabel") {
    const fromLabel = opts?.from?.trim();
    const toLabel = opts?.to?.trim();
    if (!fromLabel || !toLabel) {
      throw new Error("Both 'from' and 'to' labels required for 'relabel' action");
    }
    const removeId = await resolveLabelId(fromLabel, account);
    const addId = await resolveLabelId(toLabel, account);
    for (const id of ids) {
      try {
        await modifyMessage(
          id,
          {
            removeLabelIds: [removeId],
            addLabelIds: [addId],
          },
          account
        );
        results.push({ id, success: true });
      } catch (err) {
        results.push({
          id,
          success: false,
          error: err instanceof Error ? err.message : "Unknown error",
        });
      }
    }
    return results;
  }

  return results;
}

const CRLF = "\r\n";

function rfc2822Date(d: Date): string {
  return d.toUTCString().replace("GMT", "+0000");
}

function base64urlEncode(buf: Buffer): string {
  return buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function mimeEncodeHeaderValue(value: string): string {
  if (/^[\x20-\x7e]*$/.test(value)) return value;
  return `=?UTF-8?B?${Buffer.from(value, "utf-8").toString("base64")}?=`;
}

function formatAddress(email: string): string {
  email = email.trim();
  if (!email) return "";
  if (/^[^<>]+<[^>]+>$/.test(email)) return email;
  return email;
}

function buildMimeMessage(
  from: string,
  opts: SendMessageOpts,
  replyHeaders?: { inReplyTo: string; references: string; to: string; subject: string }
): string {
  const messageId = `<${Date.now()}.${Math.random().toString(36).slice(2)}@gmail-cli>`;
  const to = replyHeaders?.to ?? opts.to;
  const subject = replyHeaders?.subject ?? opts.subject;
  const lines: string[] = [];
  lines.push(`From: ${formatAddress(from)}`);
  lines.push(`To: ${formatAddress(to)}`);
  if (opts.cc?.trim()) lines.push(`Cc: ${formatAddress(opts.cc.trim())}`);
  if (opts.bcc?.trim()) lines.push(`Bcc: ${formatAddress(opts.bcc.trim())}`);
  lines.push(`Subject: ${mimeEncodeHeaderValue(subject)}`);
  lines.push(`Date: ${rfc2822Date(new Date())}`);
  lines.push(`Message-ID: ${messageId}`);
  lines.push("MIME-Version: 1.0");

  const hasAttachments = opts.attachments && opts.attachments.length > 0;
  if (replyHeaders) {
    lines.push(`In-Reply-To: ${replyHeaders.inReplyTo}`);
    lines.push(`References: ${replyHeaders.references}`);
  }

  if (!hasAttachments) {
    lines.push("Content-Type: text/plain; charset=utf-8");
    lines.push("Content-Transfer-Encoding: base64");
    lines.push("");
    const bodyBuf = Buffer.from(opts.body, "utf-8");
    const bodyB64 = bodyBuf.toString("base64");
    for (let i = 0; i < bodyB64.length; i += 76) {
      lines.push(bodyB64.slice(i, i + 76));
    }
    return lines.join(CRLF);
  }

  const boundary = `----=_Part_${Date.now()}_${Math.random().toString(36).slice(2)}`;
  lines.push(`Content-Type: multipart/mixed; boundary="${boundary}"`);
  lines.push("");
  lines.push(`--${boundary}`);
  lines.push("Content-Type: text/plain; charset=utf-8");
  lines.push("Content-Transfer-Encoding: base64");
  lines.push("");
  const bodyBuf = Buffer.from(opts.body, "utf-8");
  const bodyB64 = bodyBuf.toString("base64");
  for (let i = 0; i < bodyB64.length; i += 76) {
    lines.push(bodyB64.slice(i, i + 76));
  }
  lines.push("");

  for (const att of opts.attachments ?? []) {
    lines.push(`--${boundary}`);
    const safeName = att.filename.replace(/[\r\n"]/g, "_");
    lines.push(`Content-Type: ${att.mimeType}; name="${safeName}"`);
    lines.push("Content-Transfer-Encoding: base64");
    lines.push(`Content-Disposition: attachment; filename="${safeName}"`);
    lines.push("");
    const b64 = att.contentBase64.replace(/\s/g, "");
    for (let i = 0; i < b64.length; i += 76) {
      lines.push(b64.slice(i, i + 76));
    }
    lines.push("");
  }
  lines.push(`--${boundary}--`);
  return lines.join(CRLF);
}

export async function sendMessage(
  opts: SendMessageOpts,
  account?: AccountOrNull
): Promise<{ id: string; threadId: string }> {
  const { email, token } = await getValidAccessToken(account);
  const to = (opts.to ?? "").trim();
  const subject = (opts.subject ?? "").trim();
  if (!to) throw new Error("Missing or empty 'to' address");
  if (!subject) throw new Error("Missing or empty 'subject'");

  const mime = buildMimeMessage(email, {
    ...opts,
    to,
    subject,
    body: opts.body ?? "",
  });
  const raw = base64urlEncode(Buffer.from(mime, "utf-8"));
  const res = await fetch(`${GMAIL_API_BASE}/messages/send`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ raw }),
  });

  if (!res.ok) {
    const text = await res.text();
    let errMessage = `Gmail API send error ${res.status}`;
    try {
      const json = JSON.parse(text) as { error?: { message?: string } };
      if (json.error?.message) errMessage = json.error.message;
    } catch {
      if (text) errMessage += `: ${text.slice(0, 200)}`;
    }
    throw new Error(errMessage);
  }
  const data = (await res.json()) as { id: string; threadId: string };
  return { id: data.id, threadId: data.threadId };
}

interface ReplyMetadata {
  threadId: string;
  messageIdHeader: string;
  from: string;
  subject: string;
}

async function getMessageMetadataForReply(
  messageId: string,
  account?: AccountOrNull
): Promise<ReplyMetadata> {
  const msg = await gmailFetch<GmailMessageGetResponse>(
    `/messages/${messageId}`,
    { format: "metadata" },
    account
  );
  const headers = msg.payload?.headers ?? [];
  const messageIdHeader = getHeader(headers, "Message-ID") || getHeader(headers, "Message-Id");
  const from = getHeader(headers, "From");
  const subject = getHeader(headers, "Subject");
  if (!msg.threadId) throw new Error("Could not get thread for message");
  return {
    threadId: msg.threadId,
    messageIdHeader: messageIdHeader || `<${messageId}@mail.gmail.com>`,
    from,
    subject: subject.startsWith("Re:") ? subject : `Re: ${subject}`,
  };
}

export async function sendReply(
  messageId: string,
  body: string,
  account?: AccountOrNull
): Promise<{ id: string; threadId: string }> {
  const { email, token } = await getValidAccessToken(account);
  const bodyTrimmed = (body ?? "").trim();
  if (!bodyTrimmed) throw new Error("Reply body is required");

  const meta = await getMessageMetadataForReply(messageId, account);
  const mime = buildMimeMessage(
    email,
    { to: meta.from, subject: meta.subject, body: bodyTrimmed },
    {
      inReplyTo: meta.messageIdHeader,
      references: meta.messageIdHeader,
      to: meta.from,
      subject: meta.subject,
    }
  );
  const raw = base64urlEncode(Buffer.from(mime, "utf-8"));

  const res = await fetch(`${GMAIL_API_BASE}/messages/send`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ raw, threadId: meta.threadId }),
  });

  if (!res.ok) {
    const text = await res.text();
    let errMessage = `Gmail API send error ${res.status}`;
    try {
      const json = JSON.parse(text) as { error?: { message?: string } };
      if (json.error?.message) errMessage = json.error.message;
    } catch {
      if (text) errMessage += `: ${text.slice(0, 200)}`;
    }
    throw new Error(errMessage);
  }
  const data = (await res.json()) as { id: string; threadId: string };
  return { id: data.id, threadId: data.threadId };
}

// --- Drafts ---

export interface DraftListItem {
  id: string;
  messageId?: string;
  threadId?: string;
  snippet?: string;
  date?: string;
}

export interface ListDraftsResult {
  drafts: DraftListItem[];
  nextPageToken: string | null;
}

interface GmailDraftListResponse {
  drafts?: Array<{ id: string; message?: { id?: string; threadId?: string; snippet?: string } }>;
  nextPageToken?: string;
}

export async function listDrafts(
  limit = 10,
  pageToken?: string | null,
  account?: AccountOrNull
): Promise<ListDraftsResult> {
  const params: Record<string, string> = {
    maxResults: String(Math.min(Math.max(1, limit), 100)),
  };
  if (pageToken) params.pageToken = pageToken;

  const res = await gmailFetch<GmailDraftListResponse>("/drafts", params, account);
  const drafts: DraftListItem[] = (res.drafts ?? []).map((d) => {
    const item: DraftListItem = { id: d.id };
    if (d.message?.id) item.messageId = d.message.id;
    if (d.message?.threadId) item.threadId = d.message.threadId;
    if (d.message?.snippet) item.snippet = d.message.snippet;
    return item;
  });
  return {
    drafts,
    nextPageToken: res.nextPageToken ?? null,
  };
}

export interface DraftMessage {
  id: string;
  threadId?: string;
  headers: Record<string, string>;
  snippet?: string;
  body?: string;
}

export async function getDraft(
  draftId: string,
  account?: AccountOrNull
): Promise<DraftMessage> {
  const draft = await gmailFetch<{
    id: string;
    message?: { id?: string; threadId?: string; payload?: { headers?: Array<{ name: string; value: string }>; body?: { data?: string }; parts?: MessagePart[] } };
  }>(`/drafts/${draftId}`, { format: "full" }, account);

  const payload = draft.message?.payload;
  const headersArr = payload?.headers ?? [];
  const headers: Record<string, string> = {};
  for (const h of headersArr) {
    headers[h.name.toLowerCase()] = h.value;
  }

  let body = "";
  if (payload?.body?.data) {
    body = decodeBase64Url(payload.body.data);
  } else {
    const acc = { plain: "", html: "" };
    for (const part of payload?.parts ?? []) {
      collectParts(part, acc);
    }
    body = acc.plain || htmlToPlainText(acc.html);
  }

  const result: DraftMessage = { id: draft.id, headers };
  if (draft.message?.threadId) result.threadId = draft.message.threadId;
  if (body) result.body = body;
  return result;
}

export async function createDraft(
  opts: SendMessageOpts,
  account?: AccountOrNull
): Promise<{ id: string }> {
  const { email } = await getValidAccessToken(account);
  const to = (opts.to ?? "").trim();
  const subject = (opts.subject ?? "").trim();
  if (!to) throw new Error("Missing or empty 'to' address");
  if (!subject) throw new Error("Missing or empty 'subject'");

  const mime = buildMimeMessage(email, {
    ...opts,
    to,
    subject,
    body: opts.body ?? "",
  });
  const raw = base64urlEncode(Buffer.from(mime, "utf-8"));

  const res = await gmailFetchPost<{ id: string }>(
    "/drafts",
    { message: { raw } },
    account
  );
  return { id: res.id };
}

export async function sendDraft(
  draftId: string,
  account?: AccountOrNull
): Promise<{ id: string; threadId: string }> {
  const { token } = await getValidAccessToken(account);
  const res = await fetch(`${GMAIL_API_BASE}/drafts/send`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ id: draftId }),
  });

  if (!res.ok) {
    const text = await res.text();
    let errMessage = `Gmail API send draft error ${res.status}`;
    try {
      const json = JSON.parse(text) as { error?: { message?: string } };
      if (json.error?.message) errMessage = json.error.message;
    } catch {
      if (text) errMessage += `: ${text.slice(0, 200)}`;
    }
    throw new Error(errMessage);
  }
  const data = (await res.json()) as { id: string; threadId: string };
  return { id: data.id, threadId: data.threadId };
}
