# Gmail CLI
![alt text](image.png)

A terminal client for Gmail: sign in with Google OAuth, read and search mail, send and reply, archive, label, and more. **Standalone CLI** — no server required. OAuth and Gmail run entirely inside the CLI; tokens are stored locally on your machine.

- **Auth**: Browser-based Google OAuth; CLI starts a temporary local server for the callback; tokens stored in `~/.config/gmail-cli/` (or `%AppData%\gmail-cli\` on Windows), with optional encryption. **Multiple accounts** supported.
- **Mail**: List unread/today, by tab (Primary, Promotions, Social, Updates, All), or search; open full message; pagination. List commands support `--json` for scripting.
- **Actions**: Mark read, archive, delete; add, remove, or change labels (batch supported).
- **Send**: Compose with to/subject/body, CC/BCC, attachments; threaded reply.
- **Optional**: List/download attachments; AI summarization (Gemini, opt-in, uses your own API key); AI compose and reply (`send-ai`, `reply --ai`); labels list; drafts (list, create, send); shell completions (bash, zsh, fish).

**Requirements:** Node.js ≥ 18.

**Commands:** `pgm help` · `pgm auth login` · `pgm auth list` · `pgm auth status` · `pgm auth logout` · `pgm unread` · `pgm today` · `pgm primary` · `pgm promotions` · `pgm social` · `pgm updates` · `pgm all` · `pgm search "<query>"` · `pgm open <n>` · `pgm read` · `pgm archive` · `pgm delete` · `pgm label` · `pgm unlabel` · `pgm relabel` · `pgm send` · `pgm send-ai` · `pgm reply` · `pgm attach` · `pgm summarize` · `pgm labels` · `pgm drafts` · `pgm draft create` · `pgm draft send <id>` · `pgm completion <shell>` — see [Command reference](#command-reference). **AI compose:** [send-ai & reply --ai](#ai-compose-send-ai--reply-ai).

---

## Quick start

### 1. Install

**Option A — Global install (recommended)**

```bash
git clone https://github.com/your-username/gmail-cli.git
cd gmail-cli
npm install
npm run build
npm install -g .
```

Then from anywhere:

```bash
pgm help
pgm auth login
pgm auth status
pgm unread
```

**Option B — Run from repo**

```bash
git clone https://github.com/your-username/gmail-cli.git
cd gmail-cli
npm install
npm run build
node dist/index.js auth login
node dist/index.js unread
```

Or in dev (no build):

```bash
npm run dev
```

### 2. Configure Google OAuth

Set your OAuth credentials (from [Google Cloud Console](https://console.cloud.google.com/)):

```bash
export GOOGLE_CLIENT_ID="your-client-id.apps.googleusercontent.com"
export GOOGLE_CLIENT_SECRET="your-client-secret"
```

Or create a `.env` file in the project root:

```
GOOGLE_CLIENT_ID=your-client-id.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=your-client-secret
```

**Redirect URI:** When creating OAuth credentials, add this as an authorized redirect URI:

- `http://localhost:3847/callback`

The CLI starts a temporary HTTP server on port 3847 (or the next available port) during `pgm auth login`, receives the OAuth callback, exchanges the code for tokens, then shuts down.

### 3. Log in

```bash
pgm auth login
```

A browser window opens for Google sign-in. Complete the flow; the CLI stores tokens locally and prints `Logged in as <your-email>`.

To add another account: run `pgm auth login` again. Use `pgm auth list` to see stored accounts. Set `GMAIL_ACCOUNT=<email>` or use `--account <email>` on any command to select an account. To remove an account and delete its tokens locally: `pgm auth logout` (default account) or `pgm auth logout <email>`.

**Optional:** Set `ENCRYPTION_KEY` (32-byte hex key) to encrypt tokens at rest:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
export ENCRYPTION_KEY="<paste-generated-key>"
```

---

## OAuth setup

### 1. Google Cloud project

1. Open [Google Cloud Console](https://console.cloud.google.com/).
2. Create a project (or select one) and enable the **Gmail API** (APIs & Services → Library → search "Gmail API" → Enable).
3. Go to **APIs & Services → Credentials** and create **OAuth 2.0 Client ID**.
4. If prompted, configure the OAuth consent screen (User type: External is fine for personal use; add your email as test user if in testing mode).
5. Application type: **Desktop app** (or **Web application**).
6. Under **Authorized redirect URIs** add:
   - `http://localhost:3847/callback`
7. Copy the **Client ID** and **Client Secret** into env or `.env` as `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.

### 2. Log in

Run `pgm auth login`. A browser opens for Google sign-in; after you complete it, the CLI saves tokens and exits. Use `pgm auth status` to verify.

Tokens are stored in:

- **Linux/macOS:** `~/.config/gmail-cli/accounts.json` (or `$XDG_CONFIG_HOME/gmail-cli/accounts.json`)
- **Windows:** `%AppData%\gmail-cli\accounts.json`

One file holds all accounts; each account has its own token set. If you had a legacy `tokens.json`, it is migrated to `accounts.json` on first run.

---

## Multiple accounts

You can sign in with multiple Gmail accounts and switch between them.

### Auth commands

| Command | Purpose |
|---------|---------|
| `pgm auth login [email]` | Sign in (optional alias for the account) |
| `pgm auth list` | List stored accounts and show default |
| `pgm auth status` | Show current account and token status |
| `pgm auth logout [email]` | Remove tokens for an account |

### Account selection

- **Environment:** `GMAIL_ACCOUNT=<email|name>` — default account for the session.
- **Flag:** `--account <email|name>` on any command — overrides env for that run.
- If only one account exists, it is used automatically. With multiple accounts, set `GMAIL_ACCOUNT` or use `--account` when needed.

### Example

```bash
pgm auth login
pgm auth login                    # Add a second account
pgm auth list                     # user1@gmail.com (default), user2@gmail.com
export GMAIL_ACCOUNT=user2@gmail.com
pgm unread                        # Uses user2
pgm unread --account user1@gmail.com   # Override for this command
pgm auth logout user2@gmail.com   # Remove account; tokens deleted locally
```

---

## Command reference

All mail commands require that you are logged in (`pgm auth login`). Indices (e.g. `1`, `2`) refer to the **last list** you fetched — run a list command first (`unread`, `today`, `primary`, etc.) before using `open`, `read`, `archive`, `delete`, `label`, `unlabel`, `relabel`, `reply`, `attach`, or `summarize`.

**Account selection:** Use `--account <email|name>` on any command, or set `GMAIL_ACCOUNT` in your environment to choose which account to use when multiple are configured.

### Quick reference

| Command | Purpose |
|---------|---------|
| `pgm help` | Show usage and list of all commands |
| `pgm auth login [email]` | Sign in with Google (opens browser) |
| `pgm auth list` | List stored accounts |
| `pgm auth status` | Show account and token status |
| `pgm auth logout [email]` | Remove tokens for an account (default or specified by email/--account) |
| `pgm unread` | List unread (10) [--next] [--json] [--plain] |
| `pgm today` | List messages from today |
| `pgm primary` | List Primary tab |
| `pgm promotions` | List Promotions tab |
| `pgm social` | List Social tab |
| `pgm updates` | List Updates tab |
| `pgm all` | List all inbox |
| `pgm search "<query>"` | Search messages |
| `pgm open <n>` | Open full message by index |
| `pgm read <n> [...]` | Mark as read |
| `pgm archive <n> [...]` | Archive messages |
| `pgm delete <n> [...]` | Move to Trash |
| `pgm label <n> [...] <label>` | Add label |
| `pgm unlabel <n> [...] <label>` | Remove label |
| `pgm relabel <n> [...] <from> <to>` | Change label |
| `pgm send --to --subject --body [--cc] [--bcc] [--attach]` | Compose and send |
| `pgm send-ai --to --prompt [--yes]` | AI compose and send |
| `pgm reply <n> "<message>"` | Reply with text |
| `pgm reply <n> --ai [--prompt] [--yes]` | AI draft reply |
| `pgm attach <n> [--download] [--open]` | List, download, or open attachments |
| `pgm summarize <n>` | AI summary |
| `pgm labels [--json]` | List Gmail labels |
| `pgm drafts [--max N] [--next TOKEN] [--json]` | List drafts |
| `pgm draft create` | Create draft (same flags as send) |
| `pgm draft send <id>` | Send a draft |
| `pgm draft open <id>` | Show draft content |
| `pgm gemini set <api-key> [--model]` | Set Gemini API key |
| `pgm gemini status` | Show Gemini config |
| `pgm completion <shell>` | Print shell completion script (bash, zsh, fish) |

---

### Auth commands

#### `pgm auth login [email]`

**Purpose:** Sign in with Google using OAuth 2.0. Opens your default browser for Google sign-in.

**How it works:** The CLI starts a temporary HTTP server on port 3847 (or the next available port if that's in use), opens the OAuth URL in your browser, and waits for the callback. After you complete sign-in, tokens are stored locally in your config directory.

**Arguments:**
- `[email]` — Optional alias for the account (e.g. "work", "personal"). If omitted, the account is identified by its Google email.

**Redirect URI:** You must add `http://localhost:3847/callback` in Google Cloud Console under your OAuth 2.0 credentials.

**Example:**
```bash
pgm auth login
pgm auth login work   # Add second account with alias "work"
```

---

#### `pgm auth list`

**Purpose:** List all stored Gmail accounts and show which one is the default.

**Output:** Prints each account email; the default account is marked with `(default)`.

**Example:**
```bash
pgm auth list
#   user1@gmail.com (default)
#   user2@gmail.com
```

---

#### `pgm auth status [--account <email>]`

**Purpose:** Show the currently selected account, token status (valid or expired), and expiry time.

**Explanation:** Tokens expire periodically; when expired, the CLI refreshes them automatically on the next API call. This command lets you verify that authentication is configured correctly.

**Example:**
```bash
pgm auth status
pgm auth status --account user2@gmail.com
```

---

#### `pgm auth logout [email]`

**Purpose:** Remove stored tokens for an account. The account will no longer be available until you run `pgm auth login` again. Tokens are deleted from your local config (`~/.config/gmail-cli/accounts.json` or `%AppData%\gmail-cli\accounts.json`).

**Arguments:**
- `[email]` — Optional. Account to log out: use a positional email (e.g. `user@gmail.com`) or `--account <email|name>`. If omitted, logs out the default account (or the only account).

**Example:**
```bash
pgm auth logout                              # Log out default/only account
pgm auth logout user2@gmail.com              # Log out by email (positional)
pgm auth logout --account user2@gmail.com    # Same, using flag
```

---

### Mail list commands

These commands list messages (10 per page by default). Each list is stored in memory so you can use indices with `open`, `read`, `archive`, `delete`, `label`, `unlabel`, `relabel`, `reply`, `attach`, or `summarize`.

**Shared flags (all list commands):**
| Flag | Description |
|------|-------------|
| `--next <PAGE_TOKEN>` | Paginate to the next page. The token is printed at the bottom of the previous list. |
| `--json` | Output JSON: `{ messages: [...], nextPageToken }` for scripting (e.g. `pgm unread --json \| jq .messages`). |
| `--plain` | Output TSV (tab-separated): one row per message with columns `id`, `threadId`, `from`, `subject`, `date`. `nextPageToken` is printed to stderr. |

---

#### `pgm unread [options]`

**Purpose:** List unread messages in your inbox (up to 10).

**Query used:** `is:unread`

**Example:**
```bash
pgm unread
pgm unread --json
pgm unread --plain
pgm unread --next eyJwYWdl...
```

---

#### `pgm today [options]`

**Purpose:** List messages received today (up to 10).

**Query used:** `after:YYYY/M/D` (today's date)

**Example:**
```bash
pgm today
pgm today --next eyJwYWdl...
```

---

#### `pgm primary [options]`

**Purpose:** List messages from the Primary tab (main inbox, up to 10).

**Query used:** `in:inbox category:primary`

---

#### `pgm promotions [options]`

**Purpose:** List messages from the Promotions tab (up to 10).

**Query used:** `in:inbox category:promotions`

---

#### `pgm social [options]`

**Purpose:** List messages from the Social tab (up to 10).

**Query used:** `in:inbox category:social`

---

#### `pgm updates [options]`

**Purpose:** List messages from the Updates tab (up to 10).

**Query used:** `in:inbox category:updates`

---

#### `pgm all [options]`

**Purpose:** List all messages in the inbox across all tabs (up to 10).

**Query used:** `in:inbox`

---

#### `pgm search "<query>" [options]`

**Purpose:** Search messages using Gmail search syntax.

**Arguments:** `"<query>"` is required. Use Gmail operators like `from:`, `to:`, `subject:`, `has:attachment`, `newer_than:7d`, etc.

**Examples:**
```bash
pgm search "from:boss@company.com"
pgm search "subject:meeting has:attachment"
pgm search "is:unread newer_than:3d"
pgm search "label:important"
```

---

#### `pgm open <n>`

**Purpose:** Fetch and display the full email (headers, body, links, attachment list) at index `n` from the last list.

**Arguments:** `<n>` — 1-based index (e.g. `1` for the first message in the last list).

**Requirement:** Run a list command first (`unread`, `today`, `search`, etc.). The full message is paginated if it's long; press Enter for more, or `q` to skip.

**Example:**
```bash
pgm unread
pgm open 1
```

---

### Action commands (read, archive, delete, labels)

These commands operate on one or more messages by index. All require a recent list (run `unread`, `today`, `search`, etc. first).

---

#### `pgm read <n> [n ...]`

**Purpose:** Mark one or more messages as read (remove the unread flag).

**Arguments:** One or more 1-based indices.

**Example:**
```bash
pgm read 1
pgm read 1 2 3 5
```

---

#### `pgm archive <n> [n ...]`

**Purpose:** Archive one or more messages (remove from inbox).

**Arguments:** One or more 1-based indices.

**Example:**
```bash
pgm archive 1
pgm archive 2 4 6
```

---

#### `pgm delete <n> [n ...]`

**Purpose:** Move one or more messages to Trash.

**Arguments:** One or more 1-based indices.

**Example:**
```bash
pgm delete 1
pgm delete 1 2 3
```

---

#### `pgm label <n> [n ...] <label>`

**Purpose:** Add a Gmail label to one or more messages.

**Arguments:** One or more indices, then the label name (last argument).

**Example:**
```bash
pgm label 1 Important
pgm label 2 3 4 Work
```

---

#### `pgm unlabel <n> [n ...] <label>`

**Purpose:** Remove a Gmail label from one or more messages.

**Arguments:** One or more indices, then the label name (last argument).

**Example:**
```bash
pgm unlabel 1 Promotions
pgm unlabel 2 3 Work
```

---

#### `pgm relabel <n> [n ...] <from> <to>`

**Purpose:** Change a label: remove `<from>` and add `<to>` on one or more messages.

**Arguments:** One or more indices, then the label to remove, then the label to add.

**Example:**
```bash
pgm relabel 1 Inbox Archive
pgm relabel 2 3 Promotions Important
```

---

### Send commands

---

#### `pgm send --to <address> --subject <subject> --body <text> [options]`

**Purpose:** Compose and send a new email.

**Required flags:**
| Flag | Description |
|------|-------------|
| `--to <address>` | Recipient email address. |
| `--subject <subject>` | Email subject. Can span multiple words until the next flag. |
| `--body <text>` | Email body. Can span multiple words until the next flag. |

**Optional flags:**
| Flag | Description |
|------|-------------|
| `--cc <address>` | CC recipient(s). |
| `--bcc <address>` | BCC recipient(s). |
| `--attach <path> [path ...]` | One or more file paths to attach. Supports common types (txt, html, pdf, images, zip, json). |

**Example:**
```bash
pgm send --to john@example.com --subject "Meeting tomorrow" --body "Hi John, let's meet at 3pm."
pgm send --to team@co.com --subject "Report" --body "See attached." --attach ./report.pdf
pgm send --to a@x.com b@x.com --subject "Hello" --body "Multi-recipient"
```

---

#### `pgm send-ai --to <address> --prompt "<description>" [--yes]`

**Purpose:** Use Gemini AI to draft an email from your description, then review, edit, and send.

**Required flags:**
| Flag | Description |
|------|-------------|
| `--to <address>` | Recipient email address. |
| `--prompt "<description>"` | Natural-language description of what the email should say. |

**Optional flags:**
| Flag | Description |
|------|-------------|
| `--yes`, `-y` | Skip the Send/Edit/Cancel prompt; send immediately without review. |

**Requirement:** Run `pgm gemini set <api-key>` first. See [AI Compose](#ai-compose-send-ai--reply-ai) for full workflow.

**Example:**
```bash
pgm send-ai --to john@example.com --prompt "Introduce yourself and ask for a meeting next week"
pgm send-ai --to team@co.com --prompt "Decline the invite politely" --yes
```

---

#### `pgm reply <n> "<message>"`

**Purpose:** Send a threaded reply to the message at index `n` with the given text.

**Arguments:**
- `<n>` — 1-based index from the last list.
- `"<message>"` — Reply body. Use quotes for multi-word text.

**Example:**
```bash
pgm unread
pgm reply 1 "Thanks, I'll be there!"
```

---

#### `pgm reply <n> --ai [--prompt "<instruction>"] [--yes]`

**Purpose:** Use Gemini AI to draft a reply to the message at index `n`, then review, edit, and send.

**Flags:**
| Flag | Description |
|------|-------------|
| `--ai` | Use AI to draft the reply (required for AI mode). |
| `--prompt "<instruction>"` | Optional extra instruction (e.g. tone, brevity, content). |
| `--yes`, `-y` | Skip Send/Edit/Cancel; send immediately. |

**Example:**
```bash
pgm reply 1 --ai
pgm reply 2 --ai --prompt "Keep it brief and professional"
pgm reply 3 --ai --yes
```

---

### Attachments & AI summary

---

#### `pgm attach <n> [--download] [--open]`

**Purpose:** List attachments for the message at index `n`. Optionally download them or download and open the first one.

**Arguments:**
- `<n>` — 1-based index from the last list.

**Flags:**
| Flag | Description |
|------|-------------|
| (none) | List attachment filenames and sizes only. |
| `--download` | Download all attachments to `~/Downloads/pgm/<messageId>/`. |
| `--open` | Must be used with `--download`; opens the first downloaded file with the system default app. |

**Example:**
```bash
pgm attach 1
pgm attach 1 --download
pgm attach 1 --download --open
```

---

#### `pgm summarize <n>`

**Purpose:** Generate an AI summary of the message at index `n` (summary, action items, urgency).

**Arguments:** `<n>` — 1-based index from the last list.

**Requirement:** Run `pgm gemini set <api-key>` first. Uses your own Gemini API key; content is sent to Gemini only when you run this command.

**Output:** Summary, bullet-point action items, and urgency (low/medium/high).

**Example:**
```bash
pgm summarize 1
```

---

### Labels & drafts

---

#### `pgm labels [--json]`

**Purpose:** List all Gmail labels (id, name, type).

**Flags:**
| Flag | Description |
|------|-------------|
| `--json` | Output a JSON array of `{ id, name, type }` objects. |

**Example:**
```bash
pgm labels
pgm labels --json
```

---

#### `pgm drafts [--max N] [--next TOKEN] [--json]`

**Purpose:** List drafts (up to 10 by default, or `--max`).

**Flags:**
| Flag | Description |
|------|-------------|
| `--max N` | Number of drafts to list (1–100). Default: 10. |
| `--next <TOKEN>` | Pagination token from the previous response. |
| `--json` | Output `{ drafts: [...], nextPageToken }`. |

**Example:**
```bash
pgm drafts
pgm drafts --max 20
pgm drafts --next eyJwYWdl... --json
```

---

#### `pgm draft create --to <address> --subject <subject> --body <text> [options]`

**Purpose:** Create a draft without sending. Same flags as `pgm send`.

**Required flags:** `--to`, `--subject`, `--body`

**Optional flags:** `--cc`, `--bcc`, `--attach <path> ...`

**Output:** Prints the draft ID and the command to send it.

**Example:**
```bash
pgm draft create --to john@example.com --subject "Draft" --body "Saving for later."
# Draft created.
#   Id: r-1234567890
#   Send with: pgm draft send r-1234567890
```

---

#### `pgm draft send <draftId>`

**Purpose:** Send an existing draft.

**Arguments:** `<draftId>` — The draft ID (e.g. from `pgm drafts` or `pgm draft create`).

**Example:**
```bash
pgm draft send r-1234567890
```

---

#### `pgm draft open <draftId>`

**Purpose:** Display the content of a draft (headers and body).

**Arguments:** `<draftId>` — The draft ID.

**Example:**
```bash
pgm draft open r-1234567890
```

---

### Gemini (AI) commands

---

#### `pgm gemini set <api-key> [--model=<model>]`

**Purpose:** Store your Gemini API key locally. Required for `pgm summarize`, `pgm send-ai`, and `pgm reply --ai`.

**Arguments:**
- `<api-key>` — Your API key from [Google AI Studio](https://aistudio.google.com/apikey).
- `--model=<model>` — Optional. Default: `gemini-2.5-flash`.

**Example:**
```bash
pgm gemini set AIzaSy...
pgm gemini set AIzaSy... --model=gemini-2.5-flash
```

---

#### `pgm gemini status`

**Purpose:** Show whether Gemini is configured and which model is set.

**Example:**
```bash
pgm gemini status
```

---

### Shell completions

---

#### `pgm completion <bash|zsh|fish>`

**Purpose:** Print a shell completion script. Source it to enable tab completion for commands and flags.

**Arguments:** `bash`, `zsh`, or `fish`.

**Example:**
```bash
# Bash
source <(pgm completion bash)

# Zsh
source <(pgm completion zsh)

# Fish
pgm completion fish | source
```

---

#### `pgm help`

**Purpose:** Show usage and a concise list of all commands.

---

## AI Compose (send-ai & reply --ai)

Use Gemini to draft emails and replies from a prompt. You can then review, edit inline in the CLI, and send—all without opening an external editor.

### Prerequisites

1. **Gemini API key** — Get one at [Google AI Studio](https://aistudio.google.com/apikey).
2. **Configure the CLI:**
   ```bash
   pgm gemini set <your-api-key>
   ```
   Optional: `pgm gemini set <key> --model=gemini-2.5-flash` (default model).

3. **Verify:** `pgm gemini status`

---

### `pgm send-ai` — AI compose and send

Drafts a new email from your description, then lets you review and edit before sending.

**Usage:**
```bash
pgm send-ai --to <address> --prompt "<describe what to write>" [--yes]
```

**Flags:**
| Flag | Required | Description |
|------|----------|-------------|
| `--to` | Yes | Recipient email address |
| `--prompt` | Yes | Natural-language description of what the email should say |
| `--yes` | No | Skip the Send/Edit/Cancel prompt; send immediately |

**Examples:**
```bash
pgm send-ai --to john@example.com --prompt "Introduce yourself and ask for a meeting next week"
pgm send-ai --to team@co.com --prompt "Decline the invite politely, mention a conflict"
pgm send-ai --to boss@co.com --prompt "Brief status update: project on track, demo Friday" --yes
```

**Workflow:**
1. Gemini generates subject and body from your prompt.
2. You see the draft and are prompted: **Send (s), Edit (e), or Cancel (c)?**
3. **s** — Send as-is  
   **e** — Edit inline (see [Inline editing](#inline-editing))  
   **c** — Abort without sending

---

### `pgm reply <n> --ai` — AI draft reply

Drafts a reply to a message based on its content. Optionally guide the tone with a custom prompt.

**Usage:**
```bash
pgm reply <index> --ai [--prompt "<optional instruction>"] [--yes]
```

Run a list command first (`pgm unread`, `pgm today`, `pgm search "..."`) so `<index>` refers to a message.

**Flags:**
| Flag | Required | Description |
|------|----------|-------------|
| `--ai` | Yes (for AI) | Use Gemini to draft the reply |
| `--prompt` | No | Extra instruction (e.g. tone, brevity, content) |
| `--yes` | No | Skip Send/Edit/Cancel; send immediately |

**Examples:**
```bash
pgm unread
pgm reply 1 --ai
pgm reply 2 --ai --prompt "Keep it brief and professional"
pgm reply 3 --ai --prompt "Decline politely" --yes
```

**Workflow:** Same as `send-ai` — review, then Send / Edit / Cancel.

---

### Inline editing

When you choose **Edit (e)**, you edit the draft directly in the terminal. No external editor (e.g. Notepad) is used.

#### To and Subject

Each field is shown with its current value **pre-filled** so you can change one character without retyping:

```
Edit in place (arrows, backspace to change 1 char). Press Enter when done.

To: john@example.com
Subject: Meeting request for next week
```

**How to edit:**
- **Arrow keys** — Move the cursor
- **Backspace** — Delete a character
- **Type** — Insert text
- **Enter** — Confirm and move on

To change a typo, move to it, fix it, and press Enter. You do not need to retype the whole field.

#### Body (line by line)

The body is edited line by line. Each line is pre-filled:

```
Edit each line in place (arrows, backspace). -=delete line. Then add lines, . =done.

1: Hey John,
2:
3: Hope you're doing great!
...
```

**Per-line actions:**
| Action | How |
|--------|-----|
| Edit a character or word | Use arrows and backspace, type changes, press Enter |
| Clear a line (make it blank) | Delete all text, press Enter — the line becomes empty |
| Delete a line entirely | Type `-` or `d` and press Enter |
| Keep the line | Press Enter without changing it |

**Add more lines:** After the last line, you see:

```
Add more lines? Type each and Enter. Single . to finish:

>
```

Type new lines, pressing Enter after each. Type `.` alone on a line when finished.

---

### Non-interactive mode (`--yes`)

For scripts or when you trust the draft:

```bash
pgm send-ai --to x@y.com --prompt "Quick follow-up" --yes
pgm reply 1 --ai --yes
```

Skips the Send/Edit/Cancel prompt and sends immediately.

---

### Summary: edit flow

| Step | Options |
|------|---------|
| 1. Draft shown | **s** = Send, **e** = Edit, **c** = Cancel |
| 2. Edit To | Pre-filled; arrows + backspace + type, Enter |
| 3. Edit Subject | Same |
| 4. Edit Body | Line by line, pre-filled; `-`/`d` = delete line; Enter = next; `.` = done adding |
| 5. Done | Draft updated; back to step 1 (Send/Edit/Cancel) |

---

## Shell completions

Install tab completion for commands and flags:

**Bash**
```bash
source <(pgm completion bash)
# Or persist: pgm completion bash > ~/.config/gmail-cli/pgm-completion.bash
# Then add to ~/.bashrc: source ~/.config/gmail-cli/pgm-completion.bash
```

**Zsh**
```bash
source <(pgm completion zsh)
# Or: pgm completion zsh > "${fpath[1]}/_pgm" && compinit
```

**Fish**
```bash
pgm completion fish | source
# Or persist: pgm completion fish > ~/.config/fish/completions/pgm.fish
```

---

## Project structure

```
gmail-cli/
├── src/               # CLI (pgm) source
├── types/             # Shared type declarations
├── .env.example
├── package.json
└── README.md
```

---

## Configuration

| Variable | Required | Description |
|----------|----------|-------------|
| `GOOGLE_CLIENT_ID` | Yes | OAuth Client ID |
| `GOOGLE_CLIENT_SECRET` | Yes | OAuth Client Secret |
| `GMAIL_ACCOUNT` | No | Default account (email or name) when multiple exist |
| `ENCRYPTION_KEY` | Optional | 32-byte hex key for token encryption at rest |
| `OAUTH_PORT` | No | Port for OAuth callback (default 3847) |

**Token storage:** `~/.config/gmail-cli/` (Linux/macOS) or `%AppData%\gmail-cli\` (Windows).

**Gemini (AI):** Set per user with `pgm gemini set <api-key>`. Used for summarization, AI compose (`send-ai`), and AI reply (`reply --ai`). Stored in the same config dir. Get key at [Google AI Studio](https://aistudio.google.com/apikey).

---

## Scripts

| Script | Description |
|--------|-------------|
| `npm run build` | Build CLI |
| `npm run dev` | Run CLI in dev (tsx) |
| `npm run lint` | ESLint |
| `npm run format` | Prettier |

---

## Security notes

- **Secrets**: Never commit `.env`. Use `ENCRYPTION_KEY` to encrypt tokens at rest (recommended).
- **OAuth**: Tokens stay on your machine. The CLI talks only to Google's APIs.
- **Gemini**: Opt-in; you supply your own API key. Email content is sent to Gemini only when you run `pgm summarize`, `pgm send-ai`, or `pgm reply --ai`.

---

## License

MIT. See [LICENSE](LICENSE).
