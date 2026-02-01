import { loadGeminiConfig } from "../auth/store.js";
import { infoBox } from "../ui.js";

const GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta/models";
const MAX_INPUT_CHARS = 16_000;
const MAX_PROMPT_CHARS = 4_000;

export interface GenerateEmailResult {
  subject: string;
  body: string;
}

export interface GenerateReplyResult {
  body: string;
}

function callGemini(
  apiKey: string,
  model: string,
  systemInstruction: string,
  userContent: string
): Promise<string> {
  const url = `${GEMINI_API_BASE}/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;

  return fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemInstruction }] },
      contents: [{ parts: [{ text: userContent }] }],
      generationConfig: {
        temperature: 0.6,
        maxOutputTokens: 2048,
      },
    }),
  }).then(async (res) => {
    if (!res.ok) {
      const errBody = await res.text();
      throw new Error(`Gemini API error: ${res.status} - ${errBody.slice(0, 200)}`);
    }
    const data = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const content = data.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!content) throw new Error("Empty response from Gemini");
    return content;
  });
}

/**
 * Generate an email (subject + body) based on recipient and user prompt.
 */
export async function generateEmail(
  apiKey: string,
  model: string,
  to: string,
  prompt: string
): Promise<GenerateEmailResult> {
  const truncatedPrompt =
    prompt.length > MAX_PROMPT_CHARS ? prompt.slice(0, MAX_PROMPT_CHARS) + " [truncated]" : prompt;

  const systemInstruction = `You are an email assistant. Given a recipient and a user prompt describing what the email should say, respond with a JSON object only (no markdown, no code block) with exactly these keys:
- "subject": string, a clear email subject line
- "body": string, the full email body in plain text (use line breaks for paragraphs; no HTML)

Be professional and concise. Match the tone implied by the prompt.`;

  const userContent = `Recipient: ${to}\n\nUser prompt: ${truncatedPrompt}\n\nRespond with JSON only: {"subject": "...", "body": "..."}`;

  const raw = await callGemini(apiKey, model, systemInstruction, userContent);
  const cleaned = raw
    .trim()
    .replace(/^```json\s*/i, "")
    .replace(/\s*```$/i, "");
  const parsed = JSON.parse(cleaned) as Record<string, unknown>;
  const subject = typeof parsed.subject === "string" ? parsed.subject.trim() : "No subject";
  const body = typeof parsed.body === "string" ? parsed.body.trim() : "";
  return { subject, body };
}

/**
 * Generate a reply body based on the original email and optional custom prompt.
 */
export async function generateReply(
  apiKey: string,
  model: string,
  originalEmailText: string,
  customPrompt?: string
): Promise<GenerateReplyResult> {
  const truncatedEmail =
    originalEmailText.length > MAX_INPUT_CHARS
      ? originalEmailText.slice(0, MAX_INPUT_CHARS) + "\n\n[truncated]"
      : originalEmailText;

  let systemInstruction = `You are an email assistant. Given an email, write a brief, appropriate reply in plain text. Use line breaks for paragraphs. No HTML.`;

  if (customPrompt?.trim()) {
    const truncatedCustom =
      customPrompt.length > MAX_PROMPT_CHARS
        ? customPrompt.slice(0, MAX_PROMPT_CHARS) + " [truncated]"
        : customPrompt;
    systemInstruction += `\n\nAdditional user instruction (follow this): ${truncatedCustom}`;
  }

  const userContent = `Original email to reply to:\n\n${truncatedEmail}\n\nWrite the reply body only (no subject, no "To:", just the message text):`;

  const body = (await callGemini(apiKey, model, systemInstruction, userContent)).trim();
  return { body };
}

export function requireGeminiConfig(): { apiKey: string; model: string } {
  const cfg = loadGeminiConfig();
  if (!cfg) {
    infoBox(
      "AI compose requires Gemini. Run: pgm gemini set <api-key>\n\nGet your key at https://aistudio.google.com/apikey"
    );
    process.exit(1);
  }
  return cfg;
}
