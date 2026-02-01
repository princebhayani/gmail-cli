/**
 * Centralized CLI output styling.
 * Uses only colorette (colors) and boxen (boxes).
 *
 * Color semantics:
 * - User input / actions → cyan
 * - Gmail / AI responses → green
 * - System / info / progress → yellow
 * - Warnings → yellow (bold)
 * - Errors → red (bold)
 * - Success → green (bold)
 */

import { cyan, green, yellow, red, bold } from "colorette";
import boxen from "boxen";

// ─── Inline styled output (no box) ───────────────────────────────────────────

/** User input / user actions → cyan */
export function userPrompt(text: string): void {
  console.log(cyan(text));
}

/** Gmail / AI responses → green */
export function aiResponse(text: string): void {
  console.log(green(text));
}

/** System / info / progress messages → yellow */
export function info(text: string): void {
  console.log(yellow(text));
}

/** Warnings → yellow (bold) */
export function warning(text: string): void {
  console.error(yellow(bold(text)));
}

/** Hint text (stderr, yellow) — e.g. "Run 'pgm help' for usage" */
export function hint(text: string): void {
  console.error(yellow(text));
}

/** Errors → red (bold) */
export function error(text: string): void {
  console.error(red(bold(text)));
}

/** Success confirmations → green (bold) */
export function success(text: string): void {
  console.log(green(bold(text)));
}

// ─── Raw styled text (no newline) for composing ──────────────────────────────

export function cyanText(text: string): string {
  return cyan(text);
}

export function greenText(text: string): string {
  return green(text);
}

export function yellowText(text: string): string {
  return yellow(text);
}

export function redText(text: string): string {
  return red(text);
}

export function boldText(text: string): string {
  return bold(text);
}

// ─── Boxen (only for important summaries, final responses, errors) ────────────

const BOX_OPTS = {
  padding: 1,
  margin: 1,
  borderStyle: "round" as const,
};

/** Box for success / login / email sent confirmations */
export function successBox(content: string, title?: string): void {
  const opts = { ...BOX_OPTS, borderColor: "green" as const, ...(title && { title }) };
  console.log(boxen(green(content), opts));
}

/** Box for errors */
export function errorBox(content: string, title?: string): void {
  const opts = { ...BOX_OPTS, borderColor: "red" as const, title: title ?? "Error" };
  console.error(boxen(red(bold(content)), opts));
}

/** Box for Gmail / AI responses (inbox summary, email content, AI summary) */
export function aiResponseBox(content: string, title?: string): void {
  const opts = { ...BOX_OPTS, borderColor: "green" as const, ...(title && { title }) };
  console.log(boxen(green(content), opts));
}

/** Box for info / warnings (yellow border) */
export function infoBox(content: string, title?: string): void {
  const opts = { ...BOX_OPTS, borderColor: "yellow" as const, ...(title && { title }) };
  console.log(boxen(yellow(content), opts));
}
