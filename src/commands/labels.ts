import { listLabelsApi } from "../gmail/client.js";
import { parseAccountFlag, requireAccount } from "../config.js";
import { info, aiResponse, errorBox } from "../ui.js";

export async function gmailLabels(args: string[]): Promise<void> {
  const { account: explicitAccount, rest } = parseAccountFlag(args);
  const json = rest.includes("--json");
  const account = requireAccount(explicitAccount);

  try {
    const labels = await listLabelsApi(account);

    if (json) {
      const out = JSON.stringify(
        labels.map((l) => ({ id: l.id, name: l.name, type: l.type ?? "user" }))
      );
      console.log(out);
      return;
    }

    if (labels.length === 0) {
      aiResponse("No labels found.");
      return;
    }

    const idWidth = Math.min(40, Math.max(10, ...labels.map((l) => l.id.length)));
    const nameWidth = Math.min(40, Math.max(10, ...labels.map((l) => l.name.length)));

    info(["Id".padEnd(idWidth), "Name".padEnd(nameWidth), "Type"].join(" "));
    info("-".repeat(idWidth + nameWidth + 20));

    for (const l of labels) {
      const idStr =
        l.id.length > idWidth ? l.id.slice(0, idWidth - 1) + "…" : l.id;
      const nameStr =
        l.name.length > nameWidth ? l.name.slice(0, nameWidth - 1) + "…" : l.name;
      const type = l.type ?? "user";
      aiResponse([idStr.padEnd(idWidth), nameStr.padEnd(nameWidth), type].join(" "));
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Request failed";
    errorBox(msg);
    process.exitCode = 1;
  }
}
