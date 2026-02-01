import readline from "node:readline";
import { info, aiResponse } from "./ui.js";

function promptUser(question: string): Promise<string> {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    rl.question(question, (answer) => {
      rl.close();
      resolve((answer ?? "").trim().toLowerCase());
    });
  });
}

/**
 * Prompt with pre-filled editable input. User sees current value and can edit with arrow keys, backspace.
 * Efficient for changing 1 character without retyping.
 */
function askLinePrefilled(
  rl: readline.Interface,
  prompt: string,
  defaultValue: string
): Promise<string> {
  return new Promise((resolve) => {
    rl.setPrompt(`${prompt}: `);
    rl.prompt();
    if (defaultValue) {
      rl.write(defaultValue);
    }
    rl.once("line", (line) => {
      resolve((line ?? "").trimEnd());
    });
  });
}

/**
 * Edit body line by line with pre-filled input. Each line is editable in place (arrow keys, backspace).
 * Type - or d then Enter to delete line. . to finish adding new lines.
 */
async function editBodyInCli(rl: readline.Interface, currentBody: string): Promise<string> {
  const lines = currentBody.split(/\n/);
  const result: string[] = [];

  console.log("");
  info("Edit each line in place (arrows, backspace). -=delete line. Then add lines, . =done.");
  console.log("");

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const inp = await askLinePrefilled(rl, `${i + 1}`, line);
    if (inp === "-" || inp.toLowerCase() === "d" || inp.toLowerCase() === "delete") {
      continue;
    }
    result.push(inp);
  }

  console.log("");
  info("Add more lines? Type each and Enter. Single . to finish:");

  const readNext = (): Promise<string> =>
    new Promise((resolve) => {
      rl.setPrompt("> ");
      rl.prompt();
      rl.once("line", (line) => {
        const trimmed = (line ?? "").trimEnd();
        if (trimmed === ".") {
          resolve(result.join("\n"));
          return;
        }
        result.push(line ?? "");
        readNext().then(resolve);
      });
    });

  return readNext();
}

export interface SendAIDraft {
  to: string;
  subject: string;
  body: string;
}

async function editSendAIDraftInCli(draft: SendAIDraft): Promise<SendAIDraft> {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  console.log("");
  info("Edit in place (arrows, backspace to change 1 char). Press Enter when done.");
  const to = await askLinePrefilled(rl, "To", draft.to);
  const subject = await askLinePrefilled(rl, "Subject", draft.subject);
  const body = await editBodyInCli(rl, draft.body);
  rl.close();
  return { to, subject, body: body.trim() || draft.body };
}

/**
 * Interactive flow: show draft, prompt Send/Edit/Cancel. Returns edited draft or null if cancelled.
 */
export async function promptEditAndSend(
  draft: SendAIDraft,
  onSend: (d: SendAIDraft) => Promise<void>
): Promise<void> {
  let current = { ...draft };

  for (;;) {
    console.log("");
    info("--- Draft ---");
    aiResponse("To: " + current.to);
    aiResponse("Subject: " + current.subject);
    console.log("");
    aiResponse(current.body);
    info("-------------");
    console.log("");

    const answer = await promptUser("Send (s), Edit (e), or Cancel (c)? ");
    if (answer === "s" || answer === "send") {
      await onSend(current);
      return;
    }
    if (answer === "c" || answer === "cancel" || answer === "q" || answer === "quit") {
      info("Cancelled.");
      process.exitCode = 0;
      return;
    }
    if (answer === "e" || answer === "edit") {
      current = await editSendAIDraftInCli(current);
      continue;
    }
    info("Please enter s, e, or c.");
  }
}

export interface ReplyAIDraft {
  body: string;
}

/**
 * Interactive flow for reply: show draft, prompt Send/Edit/Cancel.
 */
export async function promptEditAndReply(
  draft: ReplyAIDraft,
  onSend: (body: string) => Promise<void>
): Promise<void> {
  let current = draft.body;

  for (;;) {
    console.log("");
    info("--- Reply draft ---");
    aiResponse(current);
    info("-------------------");
    console.log("");

    const answer = await promptUser("Send (s), Edit (e), or Cancel (c)? ");
    if (answer === "s" || answer === "send") {
      await onSend(current);
      return;
    }
    if (answer === "c" || answer === "cancel" || answer === "q" || answer === "quit") {
      info("Cancelled.");
      process.exitCode = 0;
      return;
    }
    if (answer === "e" || answer === "edit") {
      const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
      const edited = await editBodyInCli(rl, current);
      rl.close();
      current = edited.trim() || current;
      continue;
    }
    info("Please enter s, e, or c.");
  }
}
