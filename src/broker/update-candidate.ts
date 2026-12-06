import { realpath } from "node:fs/promises";
import { join, resolve } from "node:path";
import {
  MANIFEST_NAME,
  SIGNATURE_NAME,
  UPDATE_VERSION,
} from "../release-trust";
import { HomectlError } from "../types";
import { RELEASE_DOWNLOAD_BASE } from "../update-apply";

export interface UpdateCandidate {
  version: string;
  source: "github" | "local";
  manifestSha256: string;
}

export function parseUpdateCandidate(
  input: Record<string, unknown>,
): UpdateCandidate {
  const { version, source, manifestSha256 } = input;
  if (
    typeof version !== "string" ||
    version.length > 80 ||
    !UPDATE_VERSION.test(version)
  )
    throw new HomectlError(
      2,
      "Use an exact version such as 0.4.7 or 0.4.7-rc.1",
    );
  if (source !== "github" && source !== "local")
    throw new HomectlError(2, "Choose github or local as the package source");
  if (
    typeof manifestSha256 !== "string" ||
    !/^[0-9a-f]{64}$/.test(manifestSha256)
  )
    throw new HomectlError(2, "Supply the SHA-256 of manifest.json");
  return { version, source, manifestSha256 };
}

// Only requests for these three asset names reach disk. Signed manifest and
// archive verification still run in the common installer.
export function localUpdateFetcher(
  version: string,
  inbox = join(
    process.env.PUBLIC ?? "C:\\Users\\Public",
    "Documents",
    "homectl-updates",
  ),
) {
  const archive = `homectl-${version}-windows-x64.zip`;
  const limits = new Map([
    [MANIFEST_NAME, 1024 * 1024],
    [SIGNATURE_NAME, 16 * 1024],
    [archive, 128 * 1024 * 1024],
  ]);
  const base = `${RELEASE_DOWNLOAD_BASE}/v${version}/`;
  return async (url: string): Promise<Response> => {
    const asset = url.startsWith(base) ? url.slice(base.length) : "";
    const limit = limits.get(asset);
    if (limit === undefined) return new Response(null, { status: 404 });
    const target = resolve(inbox, version, asset);
    try {
      const actual = await realpath(target);
      if (
        process.platform === "win32"
          ? actual.toLowerCase() !== target.toLowerCase()
          : actual !== target
      )
        return new Response(null, { status: 404 });
      const file = Bun.file(actual);
      if (file.size > limit)
        throw new HomectlError(
          5,
          "The local update package exceeds the size limit.",
        );
      return new Response(file.slice(0, limit + 1));
    } catch (error) {
      if (error instanceof HomectlError) throw error;
      return new Response(null, { status: 404 });
    }
  };
}
