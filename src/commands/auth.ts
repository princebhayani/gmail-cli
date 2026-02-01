import http from "node:http";
import crypto from "node:crypto";
import open from "open";
import { OAuth2Client } from "google-auth-library";
import { info, successBox, errorBox, aiResponse } from "../ui.js";
import {
  loadTokens,
  saveTokens,
  deleteAccountTokens,
  listAccounts,
  type TokenData,
} from "../auth/store.js";
import { getCliConfig, parseAccountFlag, getSelectedAccount } from "../config.js";

const GMAIL_SCOPES = [
  "openid",
  "https://www.googleapis.com/auth/userinfo.email",
  "https://www.googleapis.com/auth/userinfo.profile",
  "https://www.googleapis.com/auth/gmail.readonly",
  "https://www.googleapis.com/auth/gmail.modify",
  "https://www.googleapis.com/auth/gmail.send",
  "https://www.googleapis.com/auth/gmail.compose",
];

const OAUTH_PORT = parseInt(process.env.OAUTH_PORT ?? "3847", 10) || 3847;
const LOGIN_TIMEOUT_MS = 5 * 60 * 1000;

function randomState(): string {
  const bytes = new Uint8Array(24);
  crypto.randomFillSync(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function findAvailablePort(startPort: number): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = http.createServer();
    server.on("error", (err: NodeJS.ErrnoException) => {
      if (err.code === "EADDRINUSE" && startPort < 65535) {
        findAvailablePort(startPort + 1).then(resolve).catch(reject);
      } else {
        reject(err);
      }
    });
    server.listen(startPort, "127.0.0.1", () => {
      const addr = server.address();
      const port = typeof addr === "object" && addr ? addr.port : startPort;
      server.close(() => resolve(port));
    });
  });
}

export async function authLogin(args: string[] = []): Promise<void> {
  const { clientId, clientSecret } = getCliConfig();
  if (!clientId?.trim() || !clientSecret?.trim()) {
    errorBox(
      "Google OAuth not configured. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET\n  in environment or in a config file. See README for setup."
    );
    process.exitCode = 1;
    return;
  }

  const port = await findAvailablePort(OAUTH_PORT);
  const redirectUri = `http://localhost:${port}/callback`;
  const state = randomState();

  const client = new OAuth2Client(clientId, clientSecret, redirectUri);
  const authUrl = client.generateAuthUrl({
    access_type: "offline",
    prompt: "consent",
    scope: GMAIL_SCOPES,
    state,
  });

  const codePromise = new Promise<{ code: string; state: string }>((resolve, reject) => {
    const timeout = setTimeout(() => {
      server.close();
      reject(new Error("Login timed out"));
    }, LOGIN_TIMEOUT_MS);

    const server = http.createServer((req, res) => {
      const url = new URL(req.url ?? "/", `http://localhost`);
      if (url.pathname !== "/callback") {
        res.writeHead(404, { "Content-Type": "text/plain" });
        res.end("Not found");
        return;
      }

      const code = url.searchParams.get("code");
      const returnedState = url.searchParams.get("state");

      if (!code || !returnedState) {
        res.writeHead(400, { "Content-Type": "text/html" });
        res.end(
          "<!DOCTYPE html><html><body><p>Missing code or state. Please try again.</p></body></html>"
        );
        return;
      }

      clearTimeout(timeout);
      resolve({ code, state: returnedState });

      res.writeHead(200, { "Content-Type": "text/html" });
      res.end(`
<!DOCTYPE html>
<html>
<head><title>Gmail CLI – Signed in</title></head>
<body>
  <p>You are signed in. You can close this window and return to the CLI.</p>
  <script>setTimeout(function(){ window.close(); }, 2000);</script>
</body>
</html>
      `);
      server.close();
    });

    server.listen(port, "127.0.0.1", () => {});
  });

  info("Opening browser for Google sign-in...");
  info(`  Redirect URI: ${redirectUri}`);
  await open(authUrl);

  try {
    const { code, state: returnedState } = await codePromise;
    if (returnedState !== state) {
      errorBox("State mismatch. Please try again.");
      process.exitCode = 1;
      return;
    }

    const { tokens } = await client.getToken(code);
    if (!tokens.access_token || !tokens.refresh_token) {
      errorBox("Missing access or refresh token from Google.");
      process.exitCode = 1;
      return;
    }

    let googleId = "";
    let email = "";

    if (tokens.id_token) {
      try {
        const ticket = await client.verifyIdToken({
          idToken: tokens.id_token,
          audience: clientId,
        });
        const payload = ticket.getPayload();
        googleId = payload?.sub ?? "";
        email = payload?.email ?? "";
      } catch {
        // fall through to userinfo
      }
    }

    if (!googleId || !email) {
      const resp = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
        headers: { Authorization: `Bearer ${tokens.access_token}` },
      });
      if (!resp.ok) {
        errorBox("Could not fetch user info.");
        process.exitCode = 1;
        return;
      }
      const user = (await resp.json()) as { id?: string; email?: string };
      googleId = user.id ?? "";
      email = user.email ?? "";
    }

    if (!email) {
      errorBox("Could not read user email.");
      process.exitCode = 1;
      return;
    }

    const expiry = tokens.expiry_date
      ? new Date(tokens.expiry_date).toISOString()
      : new Date(Date.now() + 3600 * 1000).toISOString();

    const tokenData: TokenData = {
      email,
      googleId: googleId || email,
      accessToken: tokens.access_token,
      refreshToken: tokens.refresh_token,
      expiry,
    };
    const { account: fromFlag, rest } = parseAccountFlag(args);
    const accountAlias = fromFlag?.trim() ?? rest.find((a) => !a.startsWith("--"))?.trim();
    const setAsDefault = listAccounts().length === 0;
    saveTokens(tokenData, setAsDefault, accountAlias || undefined);
    successBox(`Logged in as ${email}`, "✓ Success");
    process.exit(0);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Login failed";
    if (msg.includes("timed out")) {
      errorBox("Login timed out. Please try again.");
    } else {
      errorBox(msg);
    }
    info("Run 'pgm help' for usage.");
    process.exit(1);
  }
}

export async function authStatus(args: string[] = []): Promise<void> {
  const { account: explicitAccount } = parseAccountFlag(args);
  const selected = getSelectedAccount(explicitAccount);
  const tokens = loadTokens(selected);

  if (!tokens) {
    const accounts = listAccounts();
    if (accounts.length === 0) {
      info("Not logged in. Run: pgm auth login");
    } else if (selected) {
      info(`Account "${selected}" not found. Run: pgm auth list`);
    } else {
      info("No default account. Set GMAIL_ACCOUNT or use --account, or run: pgm auth login");
    }
    return;
  }

  const expiry = tokens.expiry ? new Date(tokens.expiry) : null;
  const expired = expiry ? expiry.getTime() < Date.now() : true;
  const hasToken = !!(tokens.accessToken && tokens.refreshToken);

  aiResponse(`Account:  ${tokens.email}`);
  aiResponse(
    `Token:   ${hasToken ? (expired ? "expired (will refresh on use)" : "valid") : "none"}`
  );
  if (expiry) {
    aiResponse(`Expiry:  ${expiry.toISOString()}`);
  }
}

export async function authList(): Promise<void> {
  const accounts = listAccounts();
  if (accounts.length === 0) {
    info("No accounts. Run: pgm auth login");
    return;
  }
  for (const a of accounts) {
    const def = a.isDefault ? " (default)" : "";
    aiResponse(`  ${a.email}${def}`);
  }
}

export async function authLogout(args: string[] = []): Promise<void> {
  const { account: explicitAccount, rest } = parseAccountFlag(args);
  const positionalEmail = rest.find((a) => !a.startsWith("--"))?.trim();
  const selected = getSelectedAccount(explicitAccount ?? positionalEmail ?? undefined);
  const accounts = listAccounts();

  if (accounts.length === 0) {
    info("No accounts to log out.");
    process.exit(0);
  }

  const target = selected ?? accounts.find((a) => a.isDefault)?.key ?? accounts[0].key;
  const tokens = loadTokens(target);
  if (!tokens) {
    errorBox(`Account not found: ${target}`);
    process.exit(1);
    return;
  }

  deleteAccountTokens(target);
  successBox(`Logged out: ${tokens.email}`, "✓ Success");
  process.exit(0);
}
