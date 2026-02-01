import { getMessageFull } from "../gmail/client.js";
import { loadGeminiConfig } from "../auth/store.js";
import { loadLastList } from "../lastList.js";
import { parseAccountFlag, requireAccount } from "../config.js";
import { info, aiResponseBox, errorBox } from "../ui.js";

const MAX_INPUT_CHARS = 12_000;
const GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta/models";

const SYSTEM_PROMPT = `You are an email summarizer. Given the email body text, respond with a JSON object only (no markdown, no code block) with exactly these keys:
- "summary": string, 2-3 sentence brief summary
- "actionItems": array of strings, bullet points of actionable items (empty array if none)
- "urgency": one of "low", "medium", "high"

Be concise. If the email has no clear action items, use [].`;

interface SummarizeResult {
  summary: string;
  actionItems: string[];
  urgency: "low" | "medium" | "high";
}

function buildUserPrompt(text: string): string {
  const truncated =
    text.length > MAX_INPUT_CHARS ? text.slice(0, MAX_INPUT_CHARS) + "\n\n[truncated]" : text;
  return `Summarize this email:\n\n${truncated}`;
}

function parseResponse(content: string): SummarizeResult {
  const raw = content
    .trim()
    .replace(/^```json\s*/i, "")
    .replace(/\s*```$/i, "");
  const parsed = JSON.parse(raw) as Record<string, unknown>;
  const summary = typeof parsed.summary === "string" ? parsed.summary : "";
  const actionItems = Array.isArray(parsed.actionItems)
    ? (parsed.actionItems as unknown[]).map((x) => String(x)).filter(Boolean)
    : [];
  const urgencyRaw = typeof parsed.urgency === "string" ? parsed.urgency.toLowerCase() : "low";
  const urgency =
    urgencyRaw === "high" || urgencyRaw === "medium" ? (urgencyRaw as "low" | "medium" | "high") : "low";
  return { summary, actionItems, urgency };
}

async function callGemini(apiKey: string, model: string, text: string): Promise<SummarizeResult> {
  const url = `${GEMINI_API_BASE}/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
      contents: [{ parts: [{ text: buildUserPrompt(text) }] }],
      generationConfig: {
        temperature: 0.3,
        maxOutputTokens: 1024,
      },
    }),
  });

  if (!res.ok) {
    const errBody = await res.text();
    throw new Error(`Summarization failed: ${res.status} - ${errBody.slice(0, 200)}`);
  }

  const data = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const parts = data.candidates?.[0]?.content?.parts;
  const content = parts?.[0]?.text;
  if (!content) throw new Error("Empty response from summarization provider");
  return parseResponse(content);
}

export async function gmailSummarize(args: string[]): Promise<void> {
  const { account: explicitAccount, rest } = parseAccountFlag(args);
  const account = requireAccount(explicitAccount);
  const indexArg = rest.find((a) => !a.startsWith("--"));
  const index = indexArg ? parseInt(indexArg, 10) : NaN;

  if (!Number.isInteger(index) || index < 1) {
    info("Usage: pgm summarize <index>");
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

  const geminiCfg = loadGeminiConfig();
  if (!geminiCfg) {
    info("Summarization is not configured.");
    console.log("");
    info("To enable (each user uses their own Gemini API key):");
    info("  pgm gemini set <your-api-key> [--model=gemini-2.5-flash]");
    console.log("");
    info("Get your API key at https://aistudio.google.com/apikey");
    return;
  }

  try {
    const full = await getMessageFull(msg.id, account);
    const text = full.body ?? "";

    const result = await callGemini(geminiCfg.apiKey, geminiCfg.model, text);

    const items = result.actionItems ?? [];
    const actionLines = items.length === 0 ? "(none)" : items.map((i) => "  • " + i).join("\n");
    const content = [
      "Summary",
      "-------",
      result.summary,
      "",
      "Action items",
      "-------------",
      actionLines,
      "",
      "Urgency: " + (result.urgency ?? "low"),
      "(via gemini)",
    ].join("\n");
    aiResponseBox(content, "📋 AI Summary");
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Summarization failed";
    errorBox(msg);
    process.exitCode = 1;
  }
}
