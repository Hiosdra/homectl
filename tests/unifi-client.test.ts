import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ModuleContext, ModuleFetch } from "../src/modules/types";
import {
  certificateDigest,
  redactUnifi,
  runUnifi,
  type UnifiConfig,
} from "../src/modules/unifi/client";
import { fakeConsole, UNIFI_TEST_CERT } from "./unifi-fixture";

let dir: string;
let config: UnifiConfig;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "homectl-unifi-"));
  const certFile = join(dir, "unifi-cert.pem");
  await writeFile(certFile, UNIFI_TEST_CERT);
  config = {
    url: "https://192.0.2.1",
    site: "default",
    cert_file: certFile,
    cert_sha256: certificateDigest(UNIFI_TEST_CERT),
    credential_entry: "homectl-unifi",
    mode: "read-write",
  };
});
afterEach(() => rm(dir, { recursive: true, force: true }));

function context(fetcher: ModuleFetch): ModuleContext {
  return {
    credentials: async () => ({ username: "homectl", password: "pw-fixture" }),
    inventoryDirectory: dir,
    fetcher,
  };
}

describe("UniFi client", () => {
  test("signs in, sends the session on the site path, redacts, and signs out", async () => {
    const fake = fakeConsole({
      "/proxy/network/api/s/default/rest/wlanconf": [
        { name: "Home", x_passphrase: "secret-fixture", enabled: true },
      ],
    });
    const result = await runUnifi(
      config,
      { method: "GET", path: "rest/wlanconf" },
      context(fake.fetcher),
    );
    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout)).toEqual([
      { name: "Home", x_passphrase: "[hidden]", enabled: true },
    ]);
    expect(result.stdout).not.toContain("secret-fixture");
    expect(fake.calls.map((c) => `${c.method} ${c.path}`)).toEqual([
      "POST /api/auth/login",
      "GET /proxy/network/api/s/default/rest/wlanconf",
      "POST /api/auth/logout",
    ]);
    expect(fake.calls[0]?.body).toEqual({
      username: "homectl",
      password: "pw-fixture",
      rememberMe: false,
    });
    // Every call pins the saved certificate.
    for (const call of fake.calls)
      expect(call.tls).toMatchObject({ ca: UNIFI_TEST_CERT });
  });

  test("v2 paths go to the newer API and bodies are sent as JSON", async () => {
    const fake = fakeConsole();
    await runUnifi(
      config,
      { method: "POST", path: "v2/firewall-policies", body: { name: "x" } },
      context(fake.fetcher),
    );
    expect(fake.calls[1]).toMatchObject({
      method: "POST",
      path: "/proxy/network/v2/api/site/default/firewall-policies",
      body: { name: "x" },
    });
  });

  test("a failed sign-in sends nothing else", async () => {
    const fake = fakeConsole({}, { loginStatus: 401 });
    const result = await runUnifi(
      config,
      { method: "GET", path: "stat/device" },
      context(fake.fetcher),
    );
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("sign-in failed");
    expect(fake.calls).toHaveLength(1);
  });

  test("an error status fails and still signs out", async () => {
    const fake = fakeConsole({}, { status: 400 });
    const result = await runUnifi(
      config,
      { method: "GET", path: "stat/device" },
      context(fake.fetcher),
    );
    expect(result).toMatchObject({
      exitCode: 1,
      stderr: "UniFi returned HTTP 400",
    });
    expect(fake.calls.at(-1)?.path).toBe("/api/auth/logout");
  });

  test("an API error in an HTTP 200 response fails without exposing its body", async () => {
    const fake = fakeConsole();
    const result = await runUnifi(
      config,
      { method: "GET", path: "rest/new-resource" },
      context((url, init) =>
        new URL(url).pathname.endsWith("/rest/new-resource")
          ? Promise.resolve(
              Response.json({ meta: { rc: "error", msg: "private-fixture" } }),
            )
          : fake.fetcher(url, init),
      ),
    );
    expect(result).toEqual({
      exitCode: 1,
      stderr: "UniFi rejected the request",
      stdout: "",
    });
    expect(fake.calls.at(-1)?.path).toBe("/api/auth/logout");
  });

  test("a non-JSON response does not look like a successful API call", async () => {
    const fake = fakeConsole();
    const result = await runUnifi(
      config,
      { method: "GET", path: "stat/device" },
      context((url, init) =>
        new URL(url).pathname.endsWith("/stat/device")
          ? Promise.resolve(new Response("<html>sign in</html>"))
          : fake.fetcher(url, init),
      ),
    );
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("non-JSON response");
    expect(fake.calls.at(-1)?.path).toBe("/api/auth/logout");
  });

  test("a certificate that does not match its fingerprint is refused before any request", async () => {
    const fake = fakeConsole();
    await expect(
      runUnifi(
        { ...config, cert_sha256: "0".repeat(64) },
        { method: "GET", path: "stat/device" },
        context(fake.fetcher),
      ),
    ).rejects.toThrow("does not match");
    expect(fake.calls).toEqual([]);
  });

  test("redaction hides secret-looking keys at any depth", () => {
    expect(
      redactUnifi({ a: [{ x_shadow: "s", password: "p", ok: 1 }], token: "t" }),
    ).toEqual({
      a: [{ x_shadow: "[hidden]", password: "[hidden]", ok: 1 }],
      token: "[hidden]",
    });
  });
});
