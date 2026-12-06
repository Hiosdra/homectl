import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ModuleRoutes } from "../src/broker/module-routes";
import { loadInventory } from "../src/inventory";
import { certificateDigest } from "../src/modules/unifi/client";
import { HomectlError } from "../src/types";
import { fakeConsole, UNIFI_TEST_CERT } from "./unifi-fixture";

// The panel's Integrations routes, with a fake vault and a fake console.
const DIGEST = certificateDigest(UNIFI_TEST_CERT);
let dir: string;
let inventoryPath: string;
let vault: Map<string, { username: string; password: string }>;
let presented: string;

function routes() {
  const fake = fakeConsole();
  return new ModuleRoutes({
    inventoryPath,
    credentials: async (entry) => {
      const found = vault.get(entry);
      if (!found) throw new HomectlError(3, "missing");
      return found;
    },
    saveCredentials: async (entry, username, password) => {
      vault.set(entry, { username, password });
    },
    certificate: async () => ({
      sha256: certificateDigest(presented),
      pem: presented,
      subject: "CN=unifi.test",
      validTo: "2036",
    }),
    fetcher: fake.fetcher,
  });
}

const call = (path: string, input: Record<string, unknown> = {}) =>
  routes().owner(path, input) as Promise<Record<string, unknown>>;

const SETTINGS = {
  url: "https://192.0.2.1",
  site: "",
  credential_entry: "homectl-unifi",
};

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "homectl-modules-"));
  inventoryPath = join(dir, "inventory.yaml");
  await writeFile(inventoryPath, "version: 1\nmachines: {}\n");
  vault = new Map();
  presented = UNIFI_TEST_CERT;
});
afterEach(() => rm(dir, { recursive: true, force: true }));

describe("Integrations routes", () => {
  test("lists modules: Proxmox on by default, UniFi off and not set up", async () => {
    const { modules } = (await call("/v1/owner/modules")) as {
      modules: { id: string; enabled: boolean; account: { saved: boolean } }[];
    };
    expect(modules.map((m) => [m.id, m.enabled])).toEqual([
      ["proxmox", true],
      ["unifi", false],
    ]);
    expect(modules[1]?.account.saved).toBe(false);
  });

  test("UniFi set-up: confirmed certificate, account in the vault, then on", async () => {
    expect(
      await call("/v1/owner/modules/certificate", { url: SETTINGS.url }),
    ).toEqual({ sha256: DIGEST, subject: "CN=unifi.test", validTo: "2036" });
    await call("/v1/owner/modules/save", {
      id: "unifi",
      enabled: true,
      settings: SETTINGS,
      certificate: DIGEST,
      account: { username: "homectl", password: "pw-fixture" },
    });
    expect(vault.get("homectl-unifi")).toEqual({
      username: "homectl",
      password: "pw-fixture",
    });
    const stored = (await loadInventory(inventoryPath)).modules?.unifi;
    expect(stored).toMatchObject({
      enabled: true,
      url: SETTINGS.url,
      cert_sha256: DIGEST,
      credential_entry: "homectl-unifi",
      mode: "read-only",
    });
    expect(stored?.site).toBeUndefined();
    expect(await readFile(String(stored?.cert_file), "utf8")).toBe(
      UNIFI_TEST_CERT,
    );
    // The inventory never holds the password; the listing shows only the name.
    expect(await readFile(inventoryPath, "utf8")).not.toContain("pw-fixture");
    const listed = JSON.stringify(await call("/v1/owner/modules"));
    expect(listed).not.toContain("pw-fixture");
    expect(listed).toContain('"username":"homectl"');
    expect(listed).toContain('"mode":"read-only"');
    await call("/v1/owner/modules/save", {
      id: "unifi",
      enabled: true,
      settings: { mode: "read-write" },
    });
    expect((await loadInventory(inventoryPath)).modules?.unifi?.mode).toBe(
      "read-write",
    );
  });

  test("legacy settings read as Read-write and unsupported modes are refused", async () => {
    await writeFile(
      inventoryPath,
      `version: 1\nmachines: {}\nmodules:\n  unifi:\n    enabled: false\n    url: https://192.0.2.1\n`,
    );
    expect(await call("/v1/owner/modules")).toMatchObject({
      modules: [
        expect.objectContaining({ id: "proxmox" }),
        expect.objectContaining({
          id: "unifi",
          settings: { url: SETTINGS.url, mode: "read-write" },
        }),
      ],
    });
    await expect(
      call("/v1/owner/modules/save", {
        id: "unifi",
        enabled: false,
        settings: { mode: "admin" },
      }),
    ).rejects.toThrow("UniFi mode");
    expect(
      (await loadInventory(inventoryPath)).modules?.unifi?.mode,
    ).toBeUndefined();
  });

  test("a different certificate than the one confirmed is refused", async () => {
    presented =
      "-----BEGIN CERTIFICATE-----\nAAAA\n-----END CERTIFICATE-----\n";
    await expect(
      call("/v1/owner/modules/save", {
        id: "unifi",
        enabled: false,
        settings: SETTINGS,
        certificate: DIGEST,
      }),
    ).rejects.toThrow();
    expect((await loadInventory(inventoryPath)).modules).toBeUndefined();
  });

  test("turning on needs complete settings and a saved account", async () => {
    await expect(
      call("/v1/owner/modules/save", { id: "unifi", enabled: true }),
    ).rejects.toThrow("address");
    await expect(
      call("/v1/owner/modules/save", {
        id: "unifi",
        enabled: true,
        settings: SETTINGS,
        certificate: DIGEST,
      }),
    ).rejects.toThrow("missing");
    expect((await loadInventory(inventoryPath)).modules).toBeUndefined();
  });

  test("a new address needs its certificate checked again; turning off keeps settings", async () => {
    vault.set("homectl-unifi", { username: "u", password: "p" });
    await call("/v1/owner/modules/save", {
      id: "unifi",
      enabled: true,
      settings: SETTINGS,
      certificate: DIGEST,
    });
    await expect(
      call("/v1/owner/modules/save", {
        id: "unifi",
        enabled: true,
        settings: { ...SETTINGS, url: "https://192.0.2.2" },
      }),
    ).rejects.toThrow("certificate of the new address");
    await call("/v1/owner/modules/save", { id: "unifi", enabled: false });
    expect((await loadInventory(inventoryPath)).modules?.unifi).toMatchObject({
      enabled: false,
      url: SETTINGS.url,
    });
  });

  test("Proxmox can be turned off and on; it takes no settings here", async () => {
    await call("/v1/owner/modules/save", { id: "proxmox", enabled: false });
    expect((await loadInventory(inventoryPath)).modules?.proxmox).toEqual({
      enabled: false,
    });
    await expect(
      call("/v1/owner/modules/save", {
        id: "proxmox",
        enabled: true,
        settings: { url: "https://x" },
      }),
    ).rejects.toThrow();
    await expect(
      call("/v1/owner/modules/save", { id: "nope", enabled: true }),
    ).rejects.toThrow("Unknown integration module");
  });
});
