import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  serializeWindowsServiceConfig,
  WINDOWS_SERVICE_HOST_CS,
  windowsCscPath,
} from "../src/broker/windows-service-host";
import {
  stageWindowsServiceRelease,
  WINDOWS_UPDATE_EXIT,
} from "../src/broker/windows-service-update";

// Invoke the native host's real start/stop methods out of process, without
// registering a Windows service or touching its real state.
const HARNESS = `using System;
using System.IO;
using System.Reflection;
using System.Threading;
using HomectlServiceHost;

public class Harness {
    public static void Main(string[] args) {
        var host = new HomectlService();
        var flags = BindingFlags.Instance | BindingFlags.NonPublic;
        var type = typeof(HomectlService);
        type.GetMethod("OnStart", flags).Invoke(host, new object[] { new string[0] });
        for (int i = 0; i < 250 && !File.Exists(args[0]); ++i) Thread.Sleep(100);
        type.GetMethod("OnStop", flags).Invoke(host, new object[] {});
    }
}`;

function fakeBroker(identity: string, startFails: boolean) {
  return `using System;
using System.IO;
using System.Threading;

public class Worker {
    public static int Main() {
        var state = Directory.GetCurrentDirectory();
        File.AppendAllText(Path.Combine(state, "workers"), "${identity} " + System.Diagnostics.Process.GetCurrentProcess().Id + Environment.NewLine);
        ${
          startFails
            ? "return 1;"
            : `var generation = Environment.GetEnvironmentVariable("HOMECTL_WINDOWS_UPDATE_GENERATION");
        var ready = Environment.GetEnvironmentVariable("HOMECTL_WINDOWS_UPDATE_READY");
        File.WriteAllText(Path.Combine(state, "service-updates", generation, ready), "");
        var request = Path.Combine(state, "request-update");
        for (int i = 0; i < 250; ++i) {
            if (File.Exists(request)) { File.Delete(request); return ${WINDOWS_UPDATE_EXIT}; }
            Thread.Sleep(100);
        }
        return 0;`
        }
    }
}`;
}

async function eventually(check: () => Promise<boolean>) {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (await check()) return;
    await Bun.sleep(100);
  }
  throw new Error("Windows update test did not observe the expected process");
}

test("the Windows host falls back on a failed update and restarts into a healthy update", async () => {
  if (process.platform !== "win32") return;
  const csc = windowsCscPath();
  if (!(await Bun.file(csc).exists())) return;
  const root = await mkdtemp(join(tmpdir(), "homectl-windows-supervise-"));
  const stop = join(root, "stop-test");
  let host: ReturnType<typeof Bun.spawn> | undefined;
  const compile = async (
    target: string,
    source: string,
    extra: string[] = [],
  ) => {
    const path = join(root, `${target}.cs`);
    const exe = join(root, `${target}.exe`);
    await writeFile(path, source);
    const result = Bun.spawnSync({
      cmd: [csc, "/nologo", `/out:${exe}`, ...extra, path],
      stdout: "pipe",
      stderr: "pipe",
    });
    if (result.exitCode !== 0)
      throw new Error(new TextDecoder().decode(result.stdout));
    return exe;
  };
  try {
    const harnessPath = join(root, "Harness.cs");
    await writeFile(harnessPath, HARNESS);
    const launcher = await compile("host", WINDOWS_SERVICE_HOST_CS, [
      "/main:Harness",
      "/reference:System.ServiceProcess.dll",
      harnessPath,
    ]);
    const baseline = await compile("base", fakeBroker("base", false));
    const failing = await compile("failed", fakeBroker("failed", true));
    const candidate = await compile("candidate", fakeBroker("next", false));
    const state = join(root, "state");
    const log = join(state, "service.log");
    const workers = async () =>
      (await readFile(join(state, "workers"), "utf8").catch(() => ""))
        .trim()
        .split(/\r?\n/)
        .filter(Boolean)
        .map((line) => line.split(" ")[0]);
    const readyCount = async () =>
      (await readFile(log, "utf8").catch(() => "")).match(/Broker ready pid=/g)
        ?.length ?? 0;
    const updateRoot = join(
      state,
      "service-updates",
      createHash("sha256")
        .update(await readFile(baseline))
        .digest("hex"),
    );
    await mkdir(state);
    await writeFile(
      join(root, "service.conf"),
      serializeWindowsServiceConfig({
        executable: baseline,
        args: [],
        state,
        endpoint: join(root, "endpoint.json"),
        log,
        updates: true,
      }),
    );
    const run = () =>
      Bun.spawn([launcher, stop], {
        stdout: "ignore",
        stderr: "ignore",
        windowsHide: true,
      });
    host = run();
    await eventually(async () => (await readyCount()) === 1);
    await stageWindowsServiceRelease(updateRoot, "0.4.5", candidate);
    const [slot] = (await readFile(join(updateRoot, "pending"), "utf8"))
      .trim()
      .split("\n");
    await writeFile(
      join(updateRoot, "versions", slot ?? "", "home-ctl.exe"),
      "changed",
    );
    await writeFile(join(state, "request-update"), "");
    await eventually(async () => (await readyCount()) === 2);
    expect(await workers()).toEqual(["base", "base"]);

    await stageWindowsServiceRelease(updateRoot, "0.4.5", failing);
    await writeFile(join(state, "request-update"), "");
    await eventually(async () => (await readyCount()) === 3);
    expect(await workers()).toEqual(["base", "base", "failed", "base"]);
    expect(await Bun.file(join(updateRoot, "active")).exists()).toBe(false);

    await stageWindowsServiceRelease(updateRoot, "0.4.5", candidate);
    await writeFile(join(state, "request-update"), "");
    await eventually(() => Bun.file(join(updateRoot, "active")).exists());
    expect(await workers()).toEqual(["base", "base", "failed", "base", "next"]);
    await writeFile(stop, "");
    expect(await host.exited).toBe(0);
    await rm(stop);
    host = run();
    await eventually(async () => (await readyCount()) === 5);
    expect((await workers()).at(-1)).toBe("next");
  } finally {
    if (host?.exitCode === null) {
      await writeFile(stop, "");
      await host.exited;
    }
    await rm(root, { recursive: true, force: true });
  }
}, 40000);
