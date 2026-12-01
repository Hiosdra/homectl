// The owner panel has the homectl logo as its tab icon: the page links it and
// the panel serves it, under the same security headers as its other files.
import { expect, test } from "bun:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FAVICON_SVG } from "../src/web/owner/favicon";
import { startOwnerPanel } from "../src/web/owner/server";

test("the panel links and serves the homectl tab icon", async () => {
  const probe = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: () => new Response(),
  });
  const port = probe.port ?? 0;
  probe.stop(true);
  const dir = await mkdtemp(join(tmpdir(), "homectl-favicon-"));
  const panel = await startOwnerPanel({
    inventoryPath: join(dir, "inventory.yaml"),
    port,
  });
  try {
    const page = await (await fetch(`http://127.0.0.1:${port}/`)).text();
    expect(page).toContain(
      '<link rel="icon" type="image/svg+xml" href="/favicon.svg">',
    );
    const icon = await fetch(`http://127.0.0.1:${port}/favicon.svg`);
    expect(icon.status).toBe(200);
    expect(icon.headers.get("content-type")).toBe("image/svg+xml");
    expect(icon.headers.get("x-content-type-options")).toBe("nosniff");
    expect(await icon.text()).toBe(FAVICON_SVG);
  } finally {
    panel.stop();
  }
});
