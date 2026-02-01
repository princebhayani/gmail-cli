import fs from "node:fs";
import path from "node:path";
import { homedir } from "node:os";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const ALG = "aes-256-gcm";
const IV_LEN = 12;
const AUTH_TAG_LEN = 16;
const KEY_LEN = 32;
const PREFIX = "enc:";

function getConfigDir(): string {
  const base =
    process.platform === "win32"
      ? process.env.APPDATA || path.join(homedir(), "AppData", "Roaming")
      : process.env.XDG_CONFIG_HOME || path.join(homedir(), ".config");
  return path.join(base, "gmail-cli");
}

function getAccountsPath(): string {
  return path.join(getConfigDir(), "accounts.json");
}

/** Normalize account identifier (email or name) for storage key. */
export function normalizeAccountKey(account: string): string {
  const trimmed = account.trim().toLowerCase();
  if (!trimmed) return "default";
  return trimmed.replace(/[^a-z0-9._@+-]/g, "_");
}

/** @deprecated Legacy path - used for migration only */
function getTokensPath(): string {
  return path.join(getConfigDir(), "tokens.json");
}

function getKeyMaterial(encryptionKey: string): Buffer | null {
  if (!encryptionKey?.trim()) return null;
  const trimmed = encryptionKey.trim();
  let key: Buffer;
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    key = Buffer.from(trimmed, "hex");
  } else if (trimmed.length >= 44) {
    try {
      key = Buffer.from(trimmed, "base64");
    } catch {
      return null;
    }
  } else {
    return null;
  }
  return key.length >= KEY_LEN ? key.subarray(0, KEY_LEN) : null;
}

function encrypt(plaintext: string, key: Buffer): string {
  const iv = randomBytes(IV_LEN);
  const cipher = createCipheriv(ALG, key, iv);
  const enc = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  const combined = Buffer.concat([iv, authTag, enc]);
  return PREFIX + combined.toString("base64");
}

function decrypt(ciphertext: string, key: Buffer): string | null {
  if (!ciphertext.startsWith(PREFIX)) return ciphertext;
  try {
    const combined = Buffer.from(ciphertext.slice(PREFIX.length), "base64");
    if (combined.length < IV_LEN + AUTH_TAG_LEN) return null;
    const iv = combined.subarray(0, IV_LEN);
    const authTag = combined.subarray(IV_LEN, IV_LEN + AUTH_TAG_LEN);
    const enc = combined.subarray(IV_LEN + AUTH_TAG_LEN);
    const decipher = createDecipheriv(ALG, key, iv);
    decipher.setAuthTag(authTag);
    return decipher.update(enc) + decipher.final("utf8");
  } catch {
    return null;
  }
}

export interface TokenData {
  email: string;
  googleId: string;
  accessToken: string;
  refreshToken: string;
  expiry: string;
}

export interface StoredTokens {
  version?: number;
  email: string;
  googleId: string;
  accessToken: string;
  refreshToken: string;
  expiry: string;
}

/** Multi-account storage format (version 2). */
interface AccountsFile {
  version: 2;
  defaultAccount: string;
  accounts: Record<string, StoredTokens>;
}

function getEncryptionKey(): Buffer | null {
  const key = process.env.ENCRYPTION_KEY?.trim();
  return key ? getKeyMaterial(key) : null;
}

function decryptTokens(data: StoredTokens, encKey: Buffer | null): StoredTokens {
  let accessToken = data.accessToken;
  let refreshToken = data.refreshToken;
  if (encKey && (accessToken.startsWith(PREFIX) || refreshToken.startsWith(PREFIX))) {
    const decAccess = decrypt(accessToken, encKey);
    const decRefresh = decrypt(refreshToken, encKey);
    if (decAccess) accessToken = decAccess;
    if (decRefresh) refreshToken = decRefresh;
  }
  return { ...data, accessToken, refreshToken };
}

function loadAccountsFile(): AccountsFile | null {
  try {
    const filePath = getAccountsPath();
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, "utf-8");
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === "object" && (parsed as AccountsFile).version === 2) {
      return parsed as AccountsFile;
    }
    return null;
  } catch {
    return null;
  }
}

/** Migrate legacy tokens.json to accounts.json if present. */
function migrateLegacyTokens(): boolean {
  const legacyPath = getTokensPath();
  if (!fs.existsSync(legacyPath)) return false;
  try {
    const raw = fs.readFileSync(legacyPath, "utf-8");
    const data = JSON.parse(raw) as StoredTokens & { version?: number };
    const encKey = getEncryptionKey();
    const decrypted = decryptTokens(data, encKey);
    if (!decrypted.email) return false;
    const key = normalizeAccountKey(decrypted.email);
    const accounts: AccountsFile = {
      version: 2,
      defaultAccount: key,
      accounts: { [key]: decrypted },
    };
    const dir = getConfigDir();
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(getAccountsPath(), JSON.stringify(accounts, null, 0), "utf-8");
    fs.unlinkSync(legacyPath);
    return true;
  } catch {
    return false;
  }
}

/** Resolve account identifier to storage key. email/name -> normalized key. */
export function resolveAccountKey(
  accountOrEmail: string | null | undefined
): string | null {
  if (!accountOrEmail?.trim()) return null;
  const trimmed = accountOrEmail.trim();
  const key = normalizeAccountKey(trimmed);
  const file = loadAccountsFile();
  if (!file) return null;
  if (file.accounts[key]) return key;
  const byEmail = Object.entries(file.accounts).find(
    ([, t]) => t.email?.toLowerCase() === trimmed.toLowerCase()
  );
  return byEmail ? byEmail[0] : key;
}

export function loadTokens(account?: string | null): StoredTokens | null {
  migrateLegacyTokens();
  const file = loadAccountsFile();
  if (!file) return null;
  const key =
    account
      ? resolveAccountKey(account) ?? normalizeAccountKey(account)
      : file.defaultAccount;
  const data = file.accounts[key];
  if (!data) return null;
  const encKey = getEncryptionKey();
  return decryptTokens(data, encKey);
}

export function getDefaultAccount(): string | null {
  migrateLegacyTokens();
  const file = loadAccountsFile();
  if (!file) return null;
  const tokens = file.accounts[file.defaultAccount];
  return tokens?.email ?? file.defaultAccount;
}

export function listAccounts(): Array<{ key: string; email: string; isDefault: boolean }> {
  migrateLegacyTokens();
  const file = loadAccountsFile();
  if (!file) return [];
  return Object.entries(file.accounts).map(([key, t]) => ({
    key,
    email: t.email,
    isDefault: key === file.defaultAccount,
  }));
}

export function saveTokens(
  data: TokenData,
  setAsDefault = true,
  explicitKey?: string | null
): void {
  const dir = getConfigDir();
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

  let accessToken = data.accessToken;
  let refreshToken = data.refreshToken;
  const encKey = getEncryptionKey();
  if (encKey) {
    accessToken = encrypt(data.accessToken, encKey);
    refreshToken = encrypt(data.refreshToken, encKey);
  }

  const stored: StoredTokens = {
    version: 1,
    email: data.email,
    googleId: data.googleId,
    accessToken,
    refreshToken,
    expiry: data.expiry,
  };

  migrateLegacyTokens();
  const key = explicitKey?.trim()
    ? normalizeAccountKey(explicitKey)
    : normalizeAccountKey(data.email);
  const existing = loadAccountsFile();
  const accounts: Record<string, StoredTokens> = existing
    ? { ...existing.accounts, [key]: stored }
    : { [key]: stored };
  const defaultAccount =
    setAsDefault || !existing ? key : existing.defaultAccount || key;

  const accountsFile: AccountsFile = {
    version: 2,
    defaultAccount,
    accounts,
  };
  fs.writeFileSync(getAccountsPath(), JSON.stringify(accountsFile, null, 0), "utf-8");
}

export function setDefaultAccount(account: string): boolean {
  const file = loadAccountsFile();
  if (!file) return false;
  const key = resolveAccountKey(account) ?? normalizeAccountKey(account);
  if (!file.accounts[key]) return false;
  file.defaultAccount = key;
  fs.writeFileSync(getAccountsPath(), JSON.stringify(file, null, 0), "utf-8");
  return true;
}

export function deleteAccountTokens(account: string): boolean {
  const file = loadAccountsFile();
  if (!file) return false;
  const key = resolveAccountKey(account) ?? normalizeAccountKey(account);
  if (!file.accounts[key]) return false;
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- intentional destructure to omit
  const { [key]: _removed, ...rest } = file.accounts;
  const newDefault =
    file.defaultAccount === key
      ? Object.keys(rest)[0] ?? "default"
      : file.defaultAccount;
  const accountsFile: AccountsFile = {
    version: 2,
    defaultAccount: newDefault,
    accounts: rest,
  };
  if (Object.keys(rest).length === 0) {
    try {
      fs.unlinkSync(getAccountsPath());
    } catch {
      fs.writeFileSync(
        getAccountsPath(),
        JSON.stringify({ version: 2, defaultAccount: "default", accounts: {} }, null, 0),
        "utf-8"
      );
    }
  } else {
    fs.writeFileSync(getAccountsPath(), JSON.stringify(accountsFile, null, 0), "utf-8");
  }
  return true;
}

/** @deprecated Use deleteAccountTokens. Removes all accounts (or default). */
export function deleteTokens(): void {
  const file = loadAccountsFile();
  if (!file) return;
  try {
    if (Object.keys(file.accounts).length > 0) {
      deleteAccountTokens(file.defaultAccount);
    } else {
      fs.unlinkSync(getAccountsPath());
    }
  } catch {
    // ignore
  }
}

/** Gemini config (API key + model) stored locally, optionally encrypted */
const GEMINI_FILE = "gemini.json";

function getGeminiPath(): string {
  return path.join(getConfigDir(), GEMINI_FILE);
}

export interface GeminiConfig {
  apiKey: string;
  model: string;
}

export function loadGeminiConfig(): GeminiConfig | null {
  try {
    const filePath = getGeminiPath();
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, "utf-8");
    const data = JSON.parse(raw) as { apiKey?: string; model?: string };
    const encKey = getEncryptionKey();
    let apiKey = data.apiKey ?? "";
    if (encKey && typeof apiKey === "string" && apiKey.startsWith(PREFIX)) {
      const dec = decrypt(apiKey, encKey);
      if (dec) apiKey = dec;
    }
    if (!apiKey?.trim()) return null;
    return {
      apiKey: apiKey.trim(),
      model: (data.model ?? "gemini-2.5-flash").trim() || "gemini-2.5-flash",
    };
  } catch {
    return null;
  }
}

export function saveGeminiConfig(apiKey: string, model?: string): void {
  const dir = getConfigDir();
  const filePath = getGeminiPath();
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const encKey = getEncryptionKey();
  let apiKeyToStore = apiKey.trim();
  if (encKey) {
    apiKeyToStore = encrypt(apiKeyToStore, encKey);
  }
  const data = {
    apiKey: apiKeyToStore,
    model: (model ?? "gemini-2.5-flash").trim() || "gemini-2.5-flash",
  };
  fs.writeFileSync(filePath, JSON.stringify(data, null, 0), "utf-8");
}

export function getGeminiConfigStatus(): { configured: boolean; model: string } {
  const cfg = loadGeminiConfig();
  return {
    configured: !!cfg,
    model: cfg?.model ?? "gemini-2.5-flash",
  };
}
