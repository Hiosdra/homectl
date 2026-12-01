// Builds the release executables into dist/: one archive per target and a
// SHA256SUMS file. Every executable carries the web panel, so the panel is built
// first and the committed placeholder in src/web/embedded.ts is restored after.
//   bun scripts/build-release.ts            all targets
//   bun scripts/build-release.ts linux-x64  one target (for local checks)
// Bun embeds the Windows icon (assets/homectl.ico) only when it compiles on Windows.
// A Linux release build therefore takes the Windows archive from a Windows job:
// with HOMECTL_PREBUILT_DIR set, an archive already in that folder is copied
// instead of compiled.
import { copyFile, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join, relative, resolve } from "node:path";

const root = resolve(import.meta.dir, "..");
const dist = join(root, "dist");
const stage = join(dist, "stage");
const embedded = join(root, "src", "web", "embedded.ts");

const pkg = JSON.parse(await readFile(join(root, "package.json"), "utf8")) as {
  version: string;
};
const version = pkg.version;

// Bun's compile targets. Musl builds run on Alpine and other musl systems.
const targets = [
  { name: "linux-x64", target: "bun-linux-x64", exe: "" },
  { name: "linux-arm64", target: "bun-linux-arm64", exe: "" },
  { name: "linux-x64-musl", target: "bun-linux-x64-musl", exe: "" },
  { name: "linux-arm64-musl", target: "bun-linux-arm64-musl", exe: "" },
  { name: "macos-x64", target: "bun-darwin-x64", exe: "" },
  { name: "macos-arm64", target: "bun-darwin-arm64", exe: "" },
  { name: "windows-x64", target: "bun-windows-x64", exe: ".exe" },
];

const only = process.argv[2];
const prebuilt = process.env.HOMECTL_PREBUILT_DIR;
const onWindows = process.platform === "win32";
const selected = only ? targets.filter((t) => t.name === only) : targets;
if (selected.length === 0) throw new Error(`Unknown target: ${only}`);

async function run(argv: string[], cwd = root) {
  const child = Bun.spawn(argv, { cwd, stdout: "inherit", stderr: "inherit" });
  const code = await child.exited;
  if (code !== 0) throw new Error(`${argv.join(" ")} exited with ${code}`);
}

const placeholder = await readFile(embedded, "utf8");
await rm(dist, { recursive: true, force: true });
await mkdir(stage, { recursive: true });
const archives: string[] = [];
try {
  await run([process.execPath, "scripts/build-panel.ts"]);
  for (const t of selected) {
    const folder = `homectl-${version}-${t.name}`;
    const ready = prebuilt ? join(prebuilt, `${folder}.zip`) : "";
    if (ready && (await Bun.file(ready).exists())) {
      const archive = join(dist, `${folder}.zip`);
      await copyFile(ready, archive);
      archives.push(archive);
      console.log(`copied prebuilt ${folder}`);
      continue;
    }
    if (t.exe === ".exe" && !onWindows) {
      // A release build sets HOMECTL_PREBUILT_DIR and must not ship an icon-less build.
      if (prebuilt) throw new Error(`${ready} is missing`);
      console.warn(
        `warning: ${folder} is built off Windows, so it has no icon`,
      );
    }
    const binary = join(stage, folder, `home-ctl${t.exe}`);
    await mkdir(join(stage, folder), { recursive: true });
    await run([
      process.execPath,
      "build",
      "--compile",
      `--target=${t.target}`,
      "src/cli/main.ts",
      "--outfile",
      binary,
      ...(t.exe === ".exe" && onWindows
        ? ["--windows-icon=assets/homectl.ico"]
        : []),
    ]);
    if (t.exe === "") {
      const archive = join(dist, `${folder}.tar.gz`);
      // Relative paths: GNU tar reads a drive letter such as C: as a remote host.
      await run([
        "tar",
        "-czf",
        relative(root, archive),
        "-C",
        relative(root, stage),
        folder,
      ]);
      archives.push(archive);
    } else {
      const archive = join(dist, `${folder}.zip`);
      // Windows has no zip command; its bundled bsdtar writes zip archives with -a.
      const zip = onWindows
        ? [
            join(
              process.env.SystemRoot ?? "C:\\Windows",
              "System32",
              "tar.exe",
            ),
            "-a",
            "-cf",
            archive,
            folder,
          ]
        : ["zip", "-qr", archive, folder];
      await run(zip, stage);
      archives.push(archive);
    }
    console.log(`built ${folder}`);
  }
} finally {
  // Put the committed placeholder back, so the release build leaves no diff.
  await writeFile(embedded, placeholder);
  await rm(stage, { recursive: true, force: true });
}

const lines: string[] = [];
for (const archive of archives) {
  const hasher = new Bun.CryptoHasher("sha256");
  hasher.update(await Bun.file(archive).arrayBuffer());
  lines.push(`${hasher.digest("hex")}  ${archive.split(/[\\/]/).at(-1)}`);
}
await writeFile(join(dist, "SHA256SUMS"), `${lines.join("\n")}\n`);
console.log(`Wrote ${archives.length} archive(s) and SHA256SUMS to dist/`);
