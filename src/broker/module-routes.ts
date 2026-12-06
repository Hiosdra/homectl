// Owner routes for integration modules (panel: System, Integrations). The owner
// lists modules, turns them on or off, saves their settings and account, and
// tests the connection. The owner's panel session is enough: the owner chose not
// to ask for the password again here (2026-11-29). Secrets go to the vault only.
import { readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { withFileLock } from "../control/file-lock";
import { loadInventory, saveInventory } from "../inventory";
import {
  MODULES,
  activeConfig,
  moduleById,
  moduleEnabled,
  storedSettings,
} from "../modules/registry";
import type { ModuleCredentials, ModuleFetch } from "../modules/types";
import {
  certificateDigest,
  type PresentedCertificate,
  presentedCertificate,
} from "../modules/unifi/client";
import { parseUnifiMode } from "../modules/unifi/routes";
import { protect } from "../platform";
import { HomectlError } from "../types";
import { moduleContext } from "./module-exec";
import type { RouteExtension } from "./server";

interface Options {
  inventoryPath: string;
  credentials(entry: string): Promise<ModuleCredentials>;
  saveCredentials(
    entry: string,
    username: string,
    password: string,
  ): Promise<void>;
  // Test seams.
  certificate?: (url: string) => Promise<PresentedCertificate>;
  fetcher?: ModuleFetch;
}

function record(value: unknown, field: string): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value))
    throw new HomectlError(2, `${field} must be an object`);
  return value as Record<string, unknown>;
}

function short(value: unknown, field: string, max = 256): string {
  if (typeof value !== "string" || !value || value.length > max)
    throw new HomectlError(2, `${field} is required`);
  return value;
}

export class ModuleRoutes implements RouteExtension {
  private readonly inventoryPath: string;
  constructor(private readonly options: Options) {
    this.inventoryPath = resolve(options.inventoryPath);
  }

  async owner(path: string, input: Record<string, unknown>) {
    switch (path) {
      case "/v1/owner/modules":
        return this.list();
      case "/v1/owner/modules/certificate": {
        const { sha256, subject, validTo } = await this.certificate(
          short(input.url, "url"),
        );
        return { sha256, subject, validTo };
      }
      case "/v1/owner/modules/save":
        return this.save(input);
      case "/v1/owner/modules/test": {
        const id = short(input.id, "id", 32);
        const module = moduleById(id);
        if (!module.check) return { ok: true, detail: "Nothing to test." };
        const config = activeConfig(
          await loadInventory(this.inventoryPath),
          id,
        );
        return module.check(
          config as Record<string, unknown>,
          moduleContext(this.options),
        );
      }
      default:
        return undefined;
    }
  }

  private certificate(url: string) {
    if (!/^https:\/\/[A-Za-z0-9.-]{1,253}(:[0-9]{1,5})?$/.test(url))
      throw new HomectlError(
        2,
        "The address must look like https://192.168.1.1",
      );
    return (this.options.certificate ?? presentedCertificate)(url);
  }

  private async list() {
    const inventory = await loadInventory(this.inventoryPath);
    return {
      modules: await Promise.all(
        MODULES.map(async (module) => {
          const settings = storedSettings(inventory, module.id) ?? {};
          const entry = settings.credential_entry;
          const keys = module.fields.map((field) => field.key);
          if (module.id === "unifi") {
            settings.mode ??= settings.url ? "read-write" : "read-only";
          }
          const account =
            typeof entry === "string"
              ? await this.options
                  .credentials(entry)
                  .then((c) => ({ saved: true, username: c.username }))
                  .catch(() => ({ saved: false }))
              : { saved: false };
          return {
            id: module.id,
            title: module.title,
            summary: module.summary,
            enabled: moduleEnabled(inventory, module.id),
            target: module.target,
            fields: module.fields,
            // Only the settings the panel shows; never a secret.
            settings: Object.fromEntries(
              Object.entries(settings).filter(
                ([key]) => key === "cert_sha256" || keys.includes(key),
              ),
            ),
            account,
            ...(module.id === "proxmox"
              ? {
                  providers: Object.entries(inventory.providers ?? {}).map(
                    ([name, p]) => ({
                      name,
                      host: p.host,
                      api: p.api !== undefined,
                    }),
                  ),
                }
              : {}),
          };
        }),
      ),
    };
  }

  private async save(input: Record<string, unknown>) {
    const id = short(input.id, "id", 32);
    const module = moduleById(id);
    if (typeof input.enabled !== "boolean")
      throw new HomectlError(2, "enabled must be true or false");
    const enabled = input.enabled;
    const changes =
      input.settings === undefined ? {} : record(input.settings, "settings");
    const keys = module.fields.map((field) => field.key);
    if (Object.keys(changes).some((key) => !keys.includes(key)))
      throw new HomectlError(2, "Unknown module setting");
    if (changes.mode !== undefined) parseUnifiMode(changes.mode);
    const account =
      input.account === undefined
        ? undefined
        : record(input.account, "account");
    const confirmed =
      input.certificate === undefined
        ? undefined
        : short(input.certificate, "certificate", 64);

    // The certificate is read again and must be the one the owner confirmed.
    let pem: string | undefined;
    if (confirmed !== undefined) {
      const url = short(changes.url, "url");
      const presented = await this.certificate(url);
      if (presented.sha256 !== confirmed)
        throw new HomectlError(
          3,
          "The console now presents a different certificate. Check it again.",
        );
      pem = presented.pem;
    }

    return withFileLock(
      `${this.inventoryPath}.modules.lock`,
      "Integration settings",
      async () => {
        const inventory = await loadInventory(this.inventoryPath);
        const previous = storedSettings(inventory, id) ?? {};
        // A new address needs its certificate confirmed again.
        if (
          changes.url !== undefined &&
          changes.url !== previous.url &&
          pem === undefined
        )
          throw new HomectlError(
            3,
            "Check the certificate of the new address first",
          );
        const settings: Record<string, unknown> = {
          ...previous,
          ...Object.fromEntries(
            Object.entries(changes).filter(([, v]) => v !== "" && v !== null),
          ),
        };
        if (id === "unifi" && previous.url === undefined) {
          settings.mode ??= "read-only";
        }
        if (pem !== undefined) {
          const digest = certificateDigest(pem);
          const file = join(
            dirname(this.inventoryPath),
            `${id}-cert-${digest}.pem`,
          );
          try {
            await writeFile(file, pem, { flag: "wx", mode: 0o600 });
          } catch (error) {
            if (
              (error as NodeJS.ErrnoException).code !== "EEXIST" ||
              (await readFile(file, "utf8")) !== pem
            )
              throw new HomectlError(5, "Could not store the certificate");
          }
          await protect(file);
          settings.cert_file = file;
          settings.cert_sha256 = digest;
        }
        if (account !== undefined) {
          const entry = settings.credential_entry;
          if (typeof entry !== "string")
            throw new HomectlError(
              2,
              "Name the vault entry for the account first",
            );
          await this.options.saveCredentials(
            entry,
            short(account.username, "username", 128),
            short(account.password, "password", 512),
          );
        }
        if (enabled && module.fields.length > 0) {
          module.parseConfig(settings);
          await this.options.credentials(String(settings.credential_entry));
        }
        inventory.modules = {
          ...inventory.modules,
          [id]: { enabled, ...settings },
        };
        await saveInventory(this.inventoryPath, inventory);
        return { ok: true };
      },
    );
  }
}
