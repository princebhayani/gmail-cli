import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  getDefaultAccount,
  listAccounts,
  loadTokens,
  resolveAccountKey,
} from "./auth/store.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

try {
  const dotenv = await import("dotenv");
  const repoRoot = path.resolve(__dirname, "..");
  dotenv.config({ path: path.join(repoRoot, ".env") });
  dotenv.config({ path: path.resolve(process.cwd(), ".env") });
} catch {
  // dotenv optional; env vars may be set by user
}

export interface CliConfig {
  clientId: string;
  clientSecret: string;
}

export function getCliConfig(): CliConfig {
  return {
    clientId: process.env.GOOGLE_CLIENT_ID?.trim() ?? "",
    clientSecret: process.env.GOOGLE_CLIENT_SECRET?.trim() ?? "",
  };
}

/** Parse --account from args. Returns { account, rest } where rest has --account and value removed. */
export function parseAccountFlag(args: string[]): {
  account: string | null;
  rest: string[];
} {
  const rest: string[] = [];
  let account: string | null = null;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--account" && args[i + 1] !== undefined) {
      account = args[i + 1];
      i++;
    } else {
      rest.push(a);
    }
  }
  return { account, rest };
}

/** Get the selected account: from explicitAccount (e.g. --account), then GMAIL_ACCOUNT env, then default. */
export function getSelectedAccount(explicitAccount?: string | null): string | null {
  const fromFlag = explicitAccount?.trim();
  if (fromFlag) return fromFlag;
  const fromEnv = process.env.GMAIL_ACCOUNT?.trim();
  if (fromEnv) return fromEnv;
  return getDefaultAccount();
}

/** Resolve selected account to a valid account key. Throws if multiple accounts exist and none selected. */
export function requireAccount(explicitAccount?: string | null): string {
  const selected = getSelectedAccount(explicitAccount);
  const accounts = listAccounts();
  if (accounts.length === 0) {
    throw new Error("Not authenticated. Run: pgm auth login");
  }
  if (accounts.length === 1 && !selected) {
    return accounts[0].key;
  }
  if (selected) {
    const key = resolveAccountKey(selected);
    const tokens = loadTokens(selected);
    if (tokens) return key ?? selected;
    throw new Error(`Account not found: ${selected}. Run: pgm auth list`);
  }
  throw new Error(
    "Multiple accounts exist. Set GMAIL_ACCOUNT or use --account <email|name>"
  );
}
