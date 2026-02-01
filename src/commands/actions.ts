import { executeMessageActions } from "../gmail/client.js";
import { loadLastList } from "../lastList.js";
import { parseAccountFlag, requireAccount } from "../config.js";
import { info, success, errorBox } from "../ui.js";

function parseIndices(args: string[]): number[] {
  const indices: number[] = [];
  for (const a of args) {
    if (a.startsWith("--")) continue;
    const n = parseInt(a, 10);
    if (Number.isInteger(n) && n >= 1) indices.push(n);
  }
  return [...new Set(indices)].sort((a, b) => a - b);
}

async function runAction(
  action: "read" | "archive" | "delete" | "label" | "unlabel" | "relabel",
  indices: number[],
  label?: string,
  relabelOpts?: { from: string; to: string },
  args: string[] = []
): Promise<void> {
  if (indices.length === 0) {
    info(`Usage: pgm ${action} <index> [index ...]`);
    if (action === "label") info("       pgm label <index> [index ...] <label>");
    if (action === "unlabel") info("       pgm unlabel <index> [index ...] <label>");
    if (action === "relabel") info("       pgm relabel <index> [index ...] <from> <to>");
    info("Run 'pgm help' for usage.");
    process.exitCode = 1;
    return;
  }

  const account = requireAccount(parseAccountFlag(args).account);
  const list = loadLastList(account);
  if (!list || list.length === 0) {
    errorBox("No recent list. Run 'pgm unread', 'pgm today', or 'pgm search \"...\"' first.");
    process.exitCode = 1;
    return;
  }

  const ids: string[] = [];
  const invalid: number[] = [];
  for (const i of indices) {
    const msg = list[i - 1];
    if (msg) ids.push(msg.id);
    else invalid.push(i);
  }
  if (invalid.length > 0) {
    errorBox(`Index(s) out of range (list has ${list.length} message(s)): ${invalid.join(", ")}`);
    process.exitCode = 1;
    return;
  }

  try {
    const opts =
      action === "relabel" && relabelOpts
        ? { from: relabelOpts.from, to: relabelOpts.to }
        : undefined;
    const results = await executeMessageActions(
      ids,
      action,
      label,
      opts,
      account
    );

    const ok = results.filter((r) => r.success).length;
    const fail = results.filter((r) => !r.success);

    const actionPast: Record<string, string> = {
      read: "Marked as read",
      archive: "Archived",
      delete: "Moved to trash",
      label: "Label applied",
      unlabel: "Label removed",
      relabel: "Label changed",
    };
    const verb = actionPast[action] ?? action;

    if (ok > 0) {
      success(`${verb}: ${ok} message(s).`);
    }
    if (fail.length > 0) {
      const failLines = fail.map((r) => `  ${r.id}: ${r.error ?? "failed"}`).join("\n");
      errorBox(failLines);
      process.exitCode = 1;
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Action failed";
    errorBox(msg);
    process.exitCode = 1;
  }
}

export async function gmailRead(args: string[]): Promise<void> {
  const indices = parseIndices(args);
  await runAction("read", indices, undefined, undefined, args);
}

export async function gmailArchive(args: string[]): Promise<void> {
  const indices = parseIndices(args);
  await runAction("archive", indices, undefined, undefined, args);
}

export async function gmailDelete(args: string[]): Promise<void> {
  const indices = parseIndices(args);
  await runAction("delete", indices, undefined, undefined, args);
}

export async function gmailLabel(args: string[]): Promise<void> {
  const nonFlag = args.filter((a) => !a.startsWith("--"));
  if (nonFlag.length < 2) {
    info("Usage: pgm label <index> [index ...] <label>");
    info("Run 'pgm help' for usage.");
    process.exitCode = 1;
    return;
  }
  const label = nonFlag[nonFlag.length - 1];
  const indexArgs = nonFlag.slice(0, -1);
  const indices = parseIndices(indexArgs);
  if (indices.length === 0) {
    info("Usage: pgm label <index> [index ...] <label>");
    info("Run 'pgm help' for usage.");
    process.exitCode = 1;
    return;
  }
  await runAction("label", indices, label, undefined, args);
}

export async function gmailUnlabel(args: string[]): Promise<void> {
  const nonFlag = args.filter((a) => !a.startsWith("--"));
  if (nonFlag.length < 2) {
    info("Usage: pgm unlabel <index> [index ...] <label>");
    info("Run 'pgm help' for usage.");
    process.exitCode = 1;
    return;
  }
  const label = nonFlag[nonFlag.length - 1];
  const indexArgs = nonFlag.slice(0, -1);
  const indices = parseIndices(indexArgs);
  if (indices.length === 0) {
    info("Usage: pgm unlabel <index> [index ...] <label>");
    info("Run 'pgm help' for usage.");
    process.exitCode = 1;
    return;
  }
  await runAction("unlabel", indices, label, undefined, args);
}

export async function gmailRelabel(args: string[]): Promise<void> {
  const nonFlag = args.filter((a) => !a.startsWith("--"));
  if (nonFlag.length < 3) {
    info("Usage: pgm relabel <index> [index ...] <from> <to>");
    info("  Remove label <from> and add label <to>.");
    info("Run 'pgm help' for usage.");
    process.exitCode = 1;
    return;
  }
  const to = nonFlag[nonFlag.length - 1];
  const from = nonFlag[nonFlag.length - 2];
  const indexArgs = nonFlag.slice(0, -2);
  const indices = parseIndices(indexArgs);
  if (indices.length === 0) {
    info("Usage: pgm relabel <index> [index ...] <from> <to>");
    info("Run 'pgm help' for usage.");
    process.exitCode = 1;
    return;
  }
  await runAction("relabel", indices, undefined, { from, to }, args);
}
