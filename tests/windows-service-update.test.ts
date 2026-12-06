import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  stageWindowsServiceRelease,
  windowsServiceUpdates,
} from "../src/broker/windows-service-update";

test("a service launch accepts only a safe generation and ready marker", () => {
  const env = {
    HOMECTL_WINDOWS_UPDATE_GENERATION: "a".repeat(64),
    HOMECTL_WINDOWS_UPDATE_READY: `ready-${"b".repeat(32)}`,
  };
  expect(windowsServiceUpdates("state", env)).toEqual({
    root: join("state", "service-updates", "a".repeat(64)),
    ready: join(
      "state",
      "service-updates",
      "a".repeat(64),
      `ready-${"b".repeat(32)}`,
    ),
  });
  expect(windowsServiceUpdates("state", {})).toBeUndefined();
  expect(
    windowsServiceUpdates("state", {
      ...env,
      HOMECTL_WINDOWS_UPDATE_READY: "../elsewhere",
    }),
  ).toBeUndefined();
  expect(
    windowsServiceUpdates("state", {
      ...env,
      HOMECTL_WINDOWS_UPDATE_GENERATION: "../elsewhere",
    }),
  ).toBeUndefined();
});

test.each(["0.4.5", "0.4.5-rc.2"])(
  "stages %s with a digest and a slot accepted by installed service hosts",
  async (version) => {
    const root = await mkdtemp(join(tmpdir(), "homectl-windows-update-"));
    try {
      const executable = join(root, "verified.exe");
      const bytes = Buffer.from([1, 9, 127, 255]);
      await writeFile(executable, bytes);
      await expect(
        stageWindowsServiceRelease(root, "../other", executable),
      ).rejects.toThrow("Invalid Windows service update version");
      const staged = await stageWindowsServiceRelease(
        root,
        version,
        executable,
      );
      const [slot, digest] = (await readFile(join(root, "pending"), "utf8"))
        .trim()
        .split("\n");
      expect(staged).toMatchObject({ updated: true, version });
      expect(slot).toMatch(/^0\.4\.5-[a-f0-9-]{36}$/);
      expect(digest).toBe(createHash("sha256").update(bytes).digest("hex"));
      expect(
        await readFile(join(root, "versions", slot ?? "", "home-ctl.exe")),
      ).toEqual(bytes);
      expect(await Bun.file(join(root, "active")).exists()).toBe(false);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  },
);
