// Option checks for `exec` when no broker is connected. The command then runs
// locally, which cannot wait for an owner or use a task, so those options are
// refused or checked here with a plain message instead of an "Unknown option".
import { parseArgs } from "node:util";
import { validateExecInput } from "../broker/plan";
import { loadInventory, resolveHost } from "../inventory";
import { planExecution } from "../policies";
import { HomectlError } from "../types";

export function checkLocalExecOptions(cliArgs: string[]): void {
  if (
    cliArgs.some(
      (arg) => arg === "--context-file" || arg.startsWith("--context-file="),
    )
  )
    throw new HomectlError(
      2,
      "--context-file needs the homectl broker and an agent connection",
    );
  if (cliArgs.includes("--task"))
    throw new HomectlError(
      2,
      "--task needs the homectl broker. Start it with `home-ctl daemon run` and connect this agent with `home-ctl agent connect`.",
    );
  const { values } = parseArgs({
    args: cliArgs.slice(1),
    allowPositionals: true,
    strict: false,
    options: { wait: { type: "string" } },
  });
  if (values.wait === undefined) return;
  const seconds = Number(values.wait);
  if (!Number.isFinite(seconds) || seconds < 0 || seconds > 600)
    throw new HomectlError(2, "--wait takes 0 to 600 seconds");
}

export async function previewExec(inventoryPath: string, request: unknown) {
  const { host, argv, impact } = validateExecInput(request);
  const inventory = await loadInventory(inventoryPath);
  return {
    plan: planExecution(host, resolveHost(inventory, host), argv, impact),
  };
}
