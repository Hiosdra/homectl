import { expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  localUpdateFetcher,
  parseUpdateCandidate,
} from "../src/broker/update-candidate";
import { publicKeyOf, signManifest } from "../src/release-trust";
import { installRelease, RELEASE_DOWNLOAD_BASE } from "../src/update-apply";
import { isNewer } from "../src/update-check";

const version = "0.4.7-rc.1";
const base = `${RELEASE_DOWNLOAD_BASE}/v${version}`;

test("a signed replacement manifest cannot replace the approval", async () => {
  const seed = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString(
    "hex",
  );
  const manifest = new TextEncoder().encode(
    JSON.stringify({ schema: 1, version, artifacts: [] }),
  );
  const files = new Map([
    [`${base}/manifest.json`, () => new Response(manifest)],
    [
      `${base}/manifest.json.sig`,
      () => Response.json(signManifest(manifest, seed)),
    ],
  ]);
  await expect(
    installRelease(version, {
      platform: "win32",
      arch: "x64",
      current: "0.4.6",
      trust: { keys: [publicKeyOf(seed)] },
      manifestSha256: "0".repeat(64),
      fetcher: async (url) =>
        files.get(url)?.() ?? new Response(null, { status: 404 }),
    }),
  ).rejects.toThrow("manifest changed");
});

test("the local inbox serves only the exact candidate's expected assets", async () => {
  const inbox = await mkdtemp(join(tmpdir(), "homectl-update-inbox-test-"));
  try {
    await mkdir(join(inbox, version));
    await writeFile(join(inbox, version, "manifest.json"), "{}");
    const fetch = localUpdateFetcher(version, inbox);
    expect(await (await fetch(`${base}/manifest.json`)).text()).toBe("{}");
    expect((await fetch(`${base}/manifest.json.sig`)).status).toBe(404);
    expect((await fetch(`${base}/../../manifest.json`)).status).toBe(404);
  } finally {
    await rm(inbox, { recursive: true, force: true });
  }
});

test("candidate versions reject paths and promote a prerelease to stable", () => {
  const input = { source: "local", manifestSha256: "a".repeat(64) };
  expect(() => parseUpdateCandidate({ ...input, version: "../0.4.7" })).toThrow(
    "exact version",
  );
  expect(isNewer("0.4.7", version)).toBe(true);
  expect(isNewer(version, "0.4.7")).toBe(false);
});
