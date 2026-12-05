import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { generateVAPIDKeys } from "web-push";
import {
  acceptsOwnerPush,
  approvalPushMessage,
  OwnerPushRoutes,
} from "../src/broker/owner-push";
import { OWNER_MANIFEST, OWNER_WORKER } from "../src/web/owner/pwa-assets";

const origin = "https://homectl.example.test";
const fixture = {
  id: "local:1",
  origin: "local",
  seq: 1,
  at: Date.now(),
  subject: "id-1",
  audience: [],
  data: { command: "secret-canary" },
};

test("the install manifest and push worker use the authenticated panel origin", async () => {
  const manifest = JSON.parse(OWNER_MANIFEST);
  expect(manifest.display).toBe("standalone");
  expect(manifest.icons.map((icon: { sizes: string }) => icon.sizes)).toEqual([
    "192x192",
    "512x512",
  ]);
  const handlers = new Map<string, (event: unknown) => void>();
  const shown = Promise.withResolvers<{ data: { navigate: string } }>();
  const opened = Promise.withResolvers<string>();
  runInNewContext(OWNER_WORKER, {
    URL,
    self: {
      location: { origin },
      addEventListener: (name: string, handler: (event: unknown) => void) =>
        handlers.set(name, handler),
      registration: {
        showNotification: (
          _title: string,
          options: { data: { navigate: string } },
        ) => shown.resolve(options),
      },
      clients: {
        matchAll: async () => [],
        openWindow: (url: string) => opened.resolve(url),
      },
    },
  });
  const note = JSON.parse(approvalPushMessage(origin, fixture.subject));
  handlers.get("push")?.({ data: { json: () => note }, waitUntil: () => {} });
  const options = await shown.promise;
  expect(options.data.navigate).toBe(`${origin}/#/approvals/id-1`);
  handlers.get("notificationclick")?.({
    notification: { ...options, close: () => {} },
    waitUntil: () => {},
  });
  expect(await opened.promise).toBe(`${origin}/#/approvals/id-1`);
});

test("approval subscriptions persist and receive minimal content only for pending-approval events", async () => {
  const dir = await mkdtemp(join(tmpdir(), "homectl-push-"));
  const endpoint = "https://fcm.googleapis.com/fcm/send/testing-only";
  const delivered = Promise.withResolvers<string>();
  let sends = 0;
  try {
    const routes = new OwnerPushRoutes(
      dir,
      origin,
      async (_subscription, message) => {
        sends += 1;
        delivered.resolve(String(message));
        return { statusCode: 201, body: "", headers: {} };
      },
    );
    const path = "/v1/owner/push/";
    const keys = {
      p256dh: generateVAPIDKeys().publicKey,
      auth: Buffer.alloc(16, 5).toString("base64url"),
    };
    await expect(
      routes.owner(`${path}subscribe`, {
        endpoint: "https://127.0.0.1/push",
        ...keys,
      }),
    ).rejects.toThrow("Unsupported browser push service");
    const initial = await routes.owner(`${path}key`, {});
    expect(initial).toEqual({ publicKey: expect.any(String) });
    await expect(
      routes.owner(`${path}subscribe`, { endpoint, ...keys }),
    ).resolves.toEqual({ subscribed: true });
    const restarted = new OwnerPushRoutes(dir, origin);
    await expect(restarted.owner(`${path}key`, {})).resolves.toEqual(initial);
    await expect(
      restarted.owner(`${path}status`, { endpoint }),
    ).resolves.toEqual({ subscribed: true });

    routes.observe({ ...fixture, type: "operation.updated" });
    routes.observe({ ...fixture, type: "approval.requested" });
    const message = await delivered.promise;
    expect(sends).toBe(1);
    expect(message).toContain(`${origin}/#/approvals/id-1`);
    expect(message).not.toContain("secret-canary");
    await expect(
      restarted.owner(`${path}unsubscribe`, { endpoint }),
    ).resolves.toEqual({ subscribed: false });
    await expect(routes.owner(`${path}status`, { endpoint })).resolves.toEqual({
      subscribed: false,
    });
    expect(acceptsOwnerPush(origin)).toBe(true);
    expect(acceptsOwnerPush("http://192.168.1.5:7451")).toBe(false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
