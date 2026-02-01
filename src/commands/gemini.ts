import { saveGeminiConfig, getGeminiConfigStatus } from "../auth/store.js";
import { successBox, errorBox, info, aiResponse } from "../ui.js";

export async function geminiSet(args: string[]): Promise<void> {
  const apiKey = args.find((a) => !a.startsWith("--") && a !== "set");
  const modelFlag = args.find((a) => a.startsWith("--model="));
  const model = modelFlag ? modelFlag.replace("--model=", "").trim() : undefined;

  if (!apiKey?.trim()) {
    errorBox(
      "Usage: pgm gemini set <api-key> [--model=<model>]\n\n  api-key  Your Gemini API key from https://aistudio.google.com/apikey\n  model    Optional. Default: gemini-2.5-flash\n\nExample: pgm gemini set AIzaSy... --model=gemini-2.5-flash"
    );
    process.exitCode = 1;
    return;
  }

  try {
    saveGeminiConfig(apiKey.trim(), model || "gemini-2.5-flash");
    const modelName = model || "gemini-2.5-flash (default)";
    successBox(
      `Model: ${modelName}\n\nYou can now use:\n  pgm summarize <n>     AI summaries\n  pgm send-ai           AI compose and send\n  pgm reply <n> --ai    AI draft replies`,
      "✓ Gemini configured"
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to save config";
    errorBox(msg);
    process.exitCode = 1;
  }
}

export async function geminiStatus(): Promise<void> {
  try {
    const { configured, model } = getGeminiConfigStatus();

    if (configured) {
      aiResponse("Gemini: configured");
      aiResponse(`Model: ${model}`);
      console.log("");
      aiResponse("Use: pgm summarize <n>, pgm send-ai, pgm reply <n> --ai");
    } else {
      info("Gemini: not configured");
      console.log("");
      info("To enable AI summarization:");
      info("  pgm gemini set <your-api-key> [--model=<model>]");
      console.log("");
      info("Get your API key at https://aistudio.google.com/apikey");
      info("Default model: gemini-2.5-flash");
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Failed to get config";
    errorBox(msg);
    process.exitCode = 1;
  }
}
