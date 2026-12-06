import { createHash, randomUUID } from "node:crypto";
import { copyFile, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { atomicReplace } from "../platform";
import { HomectlError } from "../types";
import type { UpdateApplied } from "../update-apply";

export const WINDOWS_UPDATE_EXIT = 75;

const SHA256 = /^[a-f0-9]{64}$/;
import { UPDATE_VERSION } from "../release-trust";
const READY_FILE = /^ready-[a-f0-9]{32}$/;

// The admin-installed service host binds its update slots to the hash of
// the protected bootstrap executable. Its service SID alone can stage files.
export function windowsServiceUpdates(
  state: string,
  env: NodeJS.ProcessEnv,
): { root: string; ready: string } | undefined {
  const generation = env.HOMECTL_WINDOWS_UPDATE_GENERATION;
  const ready = env.HOMECTL_WINDOWS_UPDATE_READY;
  if (
    !generation ||
    !SHA256.test(generation) ||
    !ready ||
    !READY_FILE.test(ready)
  )
    return undefined;
  const root = join(state, "service-updates", generation);
  return { root, ready: join(root, ready) };
}

// Only called with the executable extracted from the approved, verified
// release archive. The service host verifies this digest again before launch.
export async function stageWindowsServiceRelease(
  root: string,
  version: string,
  executable: string,
): Promise<UpdateApplied> {
  if (version.length > 80 || !UPDATE_VERSION.test(version))
    throw new HomectlError(2, "Invalid Windows service update version");

  const id = randomUUID();
  // Installed service hosts recognize a numeric slot prefix. The executable
  // and signed manifest preserve the full version, including a prerelease suffix.
  const slot = `${version.split("-")[0]}-${id}`;
  const versions = join(root, "versions");
  await mkdir(versions, { recursive: true });
  const destination = join(versions, slot);
  await mkdir(destination);
  const candidate = join(destination, "home-ctl.exe");
  await copyFile(executable, candidate);
  const hash = createHash("sha256");
  for await (const chunk of Bun.file(candidate).stream()) hash.update(chunk);

  const marker = join(root, `pending-${id}.tmp`);
  await writeFile(marker, `${slot}\n${hash.digest("hex")}\n`, {
    flag: "wx",
  });
  await atomicReplace(marker, join(root, "pending"));
  return {
    updated: true,
    version,
    next: "The service will restart the broker and activate this signed version.",
  };
}
