import { hostname } from "node:os";
import { createInterface } from "node:readline/promises";
import { callBroker } from "../broker/client";
import type { Endpoint } from "../broker/paths";
import { HomectlError } from "../types";
import { connectAgent, describeConnect } from "./agent-connect";

function commaList(value: string | undefined): string[] | undefined {
  return value
    ?.split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

async function confirm(question: string): Promise<boolean> {
  if (!process.stdin.isTTY) return false;
  const rl = createInterface({ input: process.stdin, output: process.stderr });
  try {
    return /^y(es)?$/i.test((await rl.question(question)).trim());
  } finally {
    rl.close();
  }
}

export async function agentCommand(
  action: string | undefined,
  id: string | undefined,
  v: { hosts?: string; scopes?: string; name?: string; client?: string },
  auth: { endpoint: Endpoint; authorization: string; password: string },
  emit: (value: unknown, human?: string) => void,
): Promise<number> {
  if (action === "list") {
    emit(await callBroker("/v1/owner/clients/list", {}, auth));
    return 0;
  }
  if (!id)
    throw new HomectlError(
      2,
      "Usage: home-ctl agent connect|access|rotate|revoke <id>",
    );
  if (action === "connect") {
    const kind = id as "codex" | "claude" | "other";
    if (!["codex", "claude", "other"].includes(kind))
      throw new HomectlError(
        2,
        "Usage: home-ctl agent connect codex|claude|other [--hosts a,b] [--name <id>] | home-ctl agent connect claude --client <id>",
      );
    const onboard = await import("../broker/onboard");
    const hosts = commaList(v.hosts);
    // Plans first; creates or rotates only after the owner says yes (cli/agent-connect.ts).
    const result = await connectAgent(
      {
        list: () =>
          callBroker<{ id: string }[]>("/v1/owner/clients/list", {}, auth),
        defaultHosts: async () =>
          (
            await callBroker<{ hosts: string[] }>(
              "/v1/owner/clients/access-options",
              {},
              auth,
            )
          ).hosts,
        create: (input) =>
          callBroker<{ token: string }>(
            "/v1/owner/clients/create",
            { ...input, password: auth.password },
            auth,
          ),
        rotate: (id) =>
          callBroker<{ token: string }>(
            "/v1/owner/clients/rotate",
            { id, password: auth.password },
            auth,
          ),
        plan: onboard.planAgentConfig,
        apply: onboard.applyAgentConfig,
        storeToken: onboard.storeClientToken,
        whoami: async (token) =>
          (
            await callBroker<{ id: string }>(
              "/v1/whoami",
              {},
              { endpoint: auth.endpoint, authorization: `Bearer ${token}` },
            )
          ).id,
        confirm,
        note: (line) => console.error(line),
        setupPrompt: onboard.setupPrompt,
        hostName: hostname(),
      },
      { kind, hosts, name: v.name, client: v.client },
    );
    emit(result, describeConnect(result, kind));
    return 0;
  }
  if (action === "access") {
    const hosts = commaList(v.hosts);
    const scopes = commaList(v.scopes);
    if (hosts === undefined && scopes === undefined)
      throw new HomectlError(
        2,
        "Usage: home-ctl agent access <id> [--hosts a,b] [--scopes scope,scope]",
      );
    emit(
      await callBroker(
        "/v1/owner/clients/access",
        { id, hosts, scopes, password: auth.password },
        auth,
      ),
      `Updated access for ${id}.`,
    );
    return 0;
  }
  if (action === "rotate") {
    const rotated = await callBroker<{ token: string }>(
      "/v1/owner/clients/rotate",
      { id, password: auth.password },
      auth,
    );
    await (await import("../broker/onboard")).storeClientToken(rotated.token);
    emit({ id, rotated: true }, `Token for ${id} rotated.`);
    return 0;
  }
  if (action === "revoke") {
    emit(
      await callBroker("/v1/owner/clients/revoke", { id }, auth),
      `Agent client ${id} revoked.`,
    );
    return 0;
  }
  throw new HomectlError(
    2,
    "Usage: home-ctl agent connect|list|access|rotate|revoke",
  );
}
