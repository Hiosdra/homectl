// Integration modules: optional, built-in extensions of homectl's core (approved
// commands over SSH plus the owner panel). Each module describes its settings for
// the panel, plans one request into an operation the owner approves, and runs it
// after approval. Modules are compiled in; nothing is loaded at run time.
import type { Classification, Risk } from "../core/contracts";
import type { ProcessResult } from "../types";

export type ModuleFieldKind = "text" | "url" | "secret-entry" | "choice";

// One setting the panel shows. Secrets never appear here: a secret-entry field
// names the vault entry that holds them, and the panel writes that entry itself.
export interface ModuleField {
  key: string;
  label: string;
  kind: ModuleFieldKind;
  required: boolean;
  help?: string;
  placeholder?: string;
}

// What the owner approves. argv is display only; request is what runs.
export interface ModulePlan {
  request: Record<string, unknown>;
  argv: string[];
  impact: string;
  classification: Classification;
  risk: Risk;
  ownerOnly: boolean;
  area: string;
}

export interface ModuleCredentials {
  username: string;
  password: string;
}

export interface ModuleContext {
  // Reads the module's credentials from the unlocked vault. Throws when locked.
  credentials(entry: string): Promise<ModuleCredentials>;
  // The directory of the inventory, for files the module stored (certificates).
  inventoryDirectory: string;
  // Test seam for HTTP. Production uses fetch.
  fetcher?: ModuleFetch;
}

export type ModuleFetch = (
  url: string,
  init: RequestInit & {
    tls?: {
      ca?: string;
      checkServerIdentity?: (host: string, cert: unknown) => Error | undefined;
    };
  },
) => Promise<Response>;

export interface ModuleCheck {
  ok: boolean;
  detail: string;
}

export interface IntegrationModule<Config = Record<string, unknown>> {
  id: string;
  title: string;
  summary: string;
  fields: ModuleField[];
  // Validates the stored settings (without `enabled`). Throws HomectlError 2.
  parseConfig(raw: Record<string, unknown>): Config;
  // The name agents are granted, like a machine name. Undefined: the module acts
  // on machines that are already in the inventory.
  target?: string;
  // Plans one agent request. Undefined: the module keeps its own request path.
  plan?(input: Record<string, unknown>, config: Config): ModulePlan;
  run?(
    request: Record<string, unknown>,
    config: Config,
    ctx: ModuleContext,
  ): Promise<ProcessResult>;
  // A read-only connection check for the panel's Test button.
  check?(config: Config, ctx: ModuleContext): Promise<ModuleCheck>;
}
