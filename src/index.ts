#!/usr/bin/env node

import * as auth from "./commands/auth.js";
import * as gemini from "./commands/gemini.js";
import * as messages from "./commands/messages.js";
import * as actions from "./commands/actions.js";
import * as send from "./commands/send.js";
import * as attach from "./commands/attach.js";
import * as summarize from "./commands/summarize.js";
import * as labels from "./commands/labels.js";
import * as drafts from "./commands/drafts.js";
import * as completion from "./commands/completion.js";
import { cliError } from "./util.js";
import { userPrompt, hint } from "./ui.js";

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const cmd = argv[0];
  const sub = argv[1];

  if (cmd === "auth") {
    if (sub === "login") {
      await auth.authLogin(argv.slice(2));
    } else if (sub === "status") {
      await auth.authStatus(argv.slice(2));
    } else if (sub === "list") {
      await auth.authList();
    } else if (sub === "logout") {
      await auth.authLogout(argv.slice(2));
    } else {
      hint("Usage: pgm auth <login|status|list|logout>");
      cliError("Unknown auth subcommand.", { hint: true });
    }
  } else if (cmd === "gemini") {
    if (sub === "set") {
      await gemini.geminiSet(argv.slice(2));
    } else if (sub === "status" || sub === undefined) {
      await gemini.geminiStatus();
    } else {
      hint("Usage: pgm gemini <set|status>");
      hint("  set <api-key> [--model=<model>]  Configure your Gemini API key");
      hint("  status                            Show Gemini config status");
      cliError("Unknown gemini subcommand.", { hint: true });
    }
  } else if (cmd === "unread") {
    await messages.gmailUnread(argv.slice(1));
  } else if (cmd === "today") {
    await messages.gmailToday(argv.slice(1));
  } else if (cmd === "primary") {
    await messages.gmailPrimary(argv.slice(1));
  } else if (cmd === "promotions") {
    await messages.gmailPromotions(argv.slice(1));
  } else if (cmd === "social") {
    await messages.gmailSocial(argv.slice(1));
  } else if (cmd === "updates") {
    await messages.gmailUpdates(argv.slice(1));
  } else if (cmd === "all") {
    await messages.gmailAll(argv.slice(1));
  } else if (cmd === "search") {
    await messages.gmailSearch(argv.slice(1));
  } else if (cmd === "open") {
    await messages.gmailOpen(argv.slice(1));
  } else if (cmd === "read") {
    await actions.gmailRead(argv.slice(1));
  } else if (cmd === "archive") {
    await actions.gmailArchive(argv.slice(1));
  } else if (cmd === "delete") {
    await actions.gmailDelete(argv.slice(1));
  } else if (cmd === "label") {
    await actions.gmailLabel(argv.slice(1));
  } else if (cmd === "unlabel") {
    await actions.gmailUnlabel(argv.slice(1));
  } else if (cmd === "relabel") {
    await actions.gmailRelabel(argv.slice(1));
  } else if (cmd === "send") {
    await send.gmailSend(argv.slice(1));
  } else if (cmd === "send-ai") {
    await send.gmailSendAI(argv.slice(1));
  } else if (cmd === "reply") {
    await send.gmailReply(argv.slice(1));
  } else if (cmd === "attach") {
    await attach.gmailAttach(argv.slice(1));
  } else if (cmd === "summarize") {
    await summarize.gmailSummarize(argv.slice(1));
  } else if (cmd === "labels") {
    await labels.gmailLabels(argv.slice(1));
  } else if (cmd === "drafts") {
    await drafts.gmailDraftsList(argv.slice(1));
  } else if (cmd === "draft") {
    if (sub === "create") {
      await drafts.gmailDraftCreate(argv.slice(2));
    } else if (sub === "send") {
      await drafts.gmailDraftSend(argv.slice(2));
    } else if (sub === "open") {
      await drafts.gmailDraftOpen(argv.slice(2));
    } else {
      hint("Usage: pgm draft <create|send|open>");
      cliError("Unknown draft subcommand.", { hint: true });
    }
  } else if (cmd === "completion") {
    const shell = sub ?? argv[2];
    if (shell === "bash") {
      console.log(completion.completionBash());
    } else if (shell === "zsh") {
      console.log(completion.completionZsh());
    } else if (shell === "fish") {
      console.log(completion.completionFish());
    } else {
      hint("Usage: pgm completion <bash|zsh|fish>");
      process.exitCode = 1;
    }
  } else if (!cmd || cmd === "help" || cmd === "--help" || cmd === "-h") {
    userPrompt("Usage: pgm <command> [options]");
    console.log("");
    userPrompt("Auth");
    userPrompt("  auth login [email]   Sign in with Google (opens browser)");
    userPrompt("  auth list            List stored accounts");
    userPrompt("  auth status          Show current sign-in status");
    userPrompt("  auth logout [email]  Remove tokens for account");
    console.log("");
    userPrompt("Mail (list)");
    userPrompt("  unread        List unread (10) [--next PAGE_TOKEN] [--json] [--plain]");
    userPrompt("  today         List from today (10) [--next PAGE_TOKEN] [--json] [--plain]");
    userPrompt("  primary       List Primary tab (10) [--next PAGE_TOKEN] [--json] [--plain]");
    userPrompt("  promotions    List Promotions tab (10) [--next PAGE_TOKEN] [--json] [--plain]");
    userPrompt("  social        List Social tab (10) [--next PAGE_TOKEN] [--json] [--plain]");
    userPrompt("  updates       List Updates tab (10) [--next PAGE_TOKEN] [--json] [--plain]");
    userPrompt("  all           List all inbox (10) [--next PAGE_TOKEN] [--json] [--plain]");
    userPrompt('  search "q"    Search (10) [--next PAGE_TOKEN] [--json] [--plain]');
    userPrompt("  open <n>      Open message by index (run a list command first)");
    console.log("");
    userPrompt("Actions");
    userPrompt("  read <n> [...]     Mark as read");
    userPrompt("  archive <n> [...] Archive");
    userPrompt("  delete <n> [...]  Move to trash");
    userPrompt("  label <n> [...] <label>     Add label");
    userPrompt("  unlabel <n> [...] <label>   Remove label");
    userPrompt("  relabel <n> [...] <from> <to>  Change label (remove from, add to)");
    console.log("");
    userPrompt("Send");
    userPrompt("  send --to <addr> --subject <s> --body <text> [--cc] [--bcc] [--attach path ...]");
    userPrompt('  send-ai --to <addr> --prompt "<describe>" [--yes]  AI drafts; prompt Send/Edit/Cancel (--yes to skip)');
    userPrompt('  reply <n> "<message>"  Reply by index (threaded)');
    userPrompt('  reply <n> --ai [--prompt "<opt>"] [--yes]  AI drafts reply; prompt Send/Edit/Cancel');
    console.log("");
    userPrompt("Labels & Drafts");
    userPrompt("  labels [--json]        List Gmail labels");
    userPrompt("  drafts [--max N] [--next TOKEN] [--json]  List drafts");
    userPrompt("  draft create           Create draft (same flags as send)");
    userPrompt("  draft send <draftId>   Send a draft");
    userPrompt("  draft open <draftId>   Show draft content");
    console.log("");
    userPrompt("Other");
    userPrompt("  attach <n> [--download] [--open]  List, download, or open attachments");
    userPrompt("  summarize <n>           AI summary (requires pgm gemini set <api-key>)");
    console.log("");
    userPrompt("Gemini (AI summarization)");
    userPrompt("  gemini set <api-key> [--model=<model>]  Set your Gemini API key");
    userPrompt("  gemini status                           Show Gemini config");
    console.log("");
    userPrompt("Shell completions");
    userPrompt("  completion <bash|zsh|fish>  Print completion script for shell");
    console.log("");
    userPrompt("Account selection: use --account <email|name> or set GMAIL_ACCOUNT env.");
  } else {
    cliError(`Unknown command: ${cmd}`);
  }
}

main();
