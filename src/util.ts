import { errorBox, hint } from "./ui.js";

/** Print error to stderr with optional usage hint. Sets process.exitCode = 1. */
export function cliError(message: string, options?: { hint?: boolean }): void {
  errorBox(message);
  if (options?.hint !== false) {
    hint("Run 'pgm help' for usage.");
  }
  process.exitCode = 1;
}
