import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  generateVAPIDKeys,
  sendNotification,
  type PushSubscription,
} from "web-push";
import type { EventEnvelope } from "../core/contracts";
import { HomectlError } from "../types";
import { writeSecureFile } from "../vault/kdbx";
import type { RouteExtension } from "./server";

const MAX_DEVICES = 16;
const MAX_DELIVERIES = 32;
const MAX_ENDPOINT_LENGTH = 2048;

interface PushState {
  keys: { publicKey: string; privateKey: string };
  subscriptions: PushSubscription[];
}

export function acceptsOwnerPush(origin: string): boolean {
  const url = new URL(origin);
  return (
    url.protocol === "https:" ||
    ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
  );
}

// Push endpoints are provided by the browser. Restrict outbound requests to
// known browser push services. The transport does not follow redirects.
function pushEndpoint(raw: unknown): string {
  if (typeof raw !== "string" || raw.length > MAX_ENDPOINT_LENGTH) {
    throw new HomectlError(2, "Invalid browser push endpoint");
  }
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new HomectlError(2, "Invalid browser push endpoint");
  }
  const host = url.hostname;
  const supported =
    host === "fcm.googleapis.com" ||
    host === "updates.push.services.mozilla.com" ||
    host === "web.push.apple.com" ||
    host.endsWith(".web.push.apple.com") ||
    host.endsWith(".notify.windows.com");
  if (
    url.protocol !== "https:" ||
    !supported ||
    url.username ||
    url.password ||
    url.port ||
    url.hash
  ) {
    throw new HomectlError(2, "Unsupported browser push service");
  }
  return url.href;
}

function subscriptionOf(input: Record<string, unknown>): PushSubscription {
  const endpoint = pushEndpoint(input.endpoint);
  const { p256dh, auth } = input;
  if (
    typeof p256dh !== "string" ||
    !/^[\w-]{87}$/.test(p256dh) ||
    !p256dh.startsWith("B") ||
    typeof auth !== "string" ||
    !/^[\w-]{22}$/.test(auth)
  ) {
    throw new HomectlError(2, "Invalid browser push keys");
  }
  return { endpoint, keys: { p256dh, auth } };
}

export function approvalPushMessage(
  origin: string,
  operationId: string,
): string {
  const target = new URL("/", origin);
  target.hash = `/approvals/${encodeURIComponent(operationId)}`;
  return JSON.stringify({
    web_push: 8030,
    notification: {
      title: "homectl",
      body: "An approval is waiting. Open homectl to review it.",
      tag: `approval:${operationId}`,
      navigate: target.href,
    },
  });
}

// Sent once when the AI helper stops answering. No request details.
export function reviewerFailingPushMessage(origin: string): string {
  const target = new URL("/", origin);
  target.hash = "/policy";
  return JSON.stringify({
    web_push: 8030,
    notification: {
      title: "homectl: AI helper is not answering",
      body: "Its last requests failed. They now follow your fallback setting. Open homectl to check the AI helper.",
      tag: "ai-helper-health",
      navigate: target.href,
    },
  });
}

export class OwnerPushRoutes implements RouteExtension {
  private readonly path: string;
  private mutation: Promise<unknown> = Promise.resolve();
  private sending = 0;

  constructor(
    directory: string,
    private readonly origin: string,
    private readonly send = sendNotification,
  ) {
    this.path = join(directory, "owner-push.json");
  }

  async owner(path: string, input: Record<string, unknown>): Promise<unknown> {
    switch (path) {
      case "/v1/owner/push/status": {
        const endpoint =
          input.endpoint === undefined
            ? undefined
            : pushEndpoint(input.endpoint);
        return {
          subscribed:
            (await this.read())?.subscriptions.some(
              (item) => item.endpoint === endpoint,
            ) ?? false,
        };
      }
      case "/v1/owner/push/key":
        return this.update(async () => ({
          publicKey: (await this.ensureKeys()).keys.publicKey,
        }));
      case "/v1/owner/push/subscribe": {
        const next = subscriptionOf(input);
        return this.update(async () => {
          const state = await this.ensureKeys();
          const subscriptions = state.subscriptions.filter(
            (s) => s.endpoint !== next.endpoint,
          );
          if (subscriptions.length >= MAX_DEVICES) {
            throw new HomectlError(
              4,
              "Too many devices receive owner alerts. Disable alerts on another device first.",
            );
          }
          await this.write({
            ...state,
            subscriptions: [...subscriptions, next],
          });
          return { subscribed: true };
        });
      }
      case "/v1/owner/push/unsubscribe":
        await this.remove(pushEndpoint(input.endpoint));
        return { subscribed: false };
      default:
        return undefined;
    }
  }

  observe(event: EventEnvelope): void {
    if (event.type !== "approval.requested" || this.sending >= MAX_DELIVERIES)
      return;
    this.sending += 1;
    void this.deliver(approvalPushMessage(this.origin, event.subject))
      .catch(() => undefined)
      .finally(() => {
        this.sending -= 1;
      });
  }

  // Tells every subscribed device that the AI helper stopped answering.
  alertReviewerFailing(): Promise<void> {
    return this.deliver(reviewerFailingPushMessage(this.origin)).catch(
      () => undefined,
    );
  }

  private async deliver(message: string): Promise<void> {
    const state = await this.read();
    if (!state?.subscriptions.length) return;
    await Promise.all(
      state.subscriptions.map(async (sub) => {
        try {
          await this.send(sub, message, {
            TTL: 900,
            timeout: 5000,
            vapidDetails: {
              subject: "https://github.com/Hiosdra/homectl",
              ...state.keys,
            },
          });
        } catch (error) {
          const status = (error as { statusCode?: number }).statusCode;
          if (status === 404 || status === 410)
            await this.remove(sub.endpoint, sub);
        }
      }),
    );
  }

  private remove(endpoint: string, expired?: PushSubscription): Promise<void> {
    return this.update(async () => {
      const state = await this.read();
      if (!state) return;
      const subscriptions = state.subscriptions.filter(
        (item) =>
          item.endpoint !== endpoint ||
          (expired !== undefined &&
            (item.keys.auth !== expired.keys.auth ||
              item.keys.p256dh !== expired.keys.p256dh)),
      );
      if (subscriptions.length !== state.subscriptions.length)
        await this.write({ ...state, subscriptions });
    });
  }

  private update<T>(run: () => Promise<T>): Promise<T> {
    const next = this.mutation.then(run);
    this.mutation = next.catch(() => undefined);
    return next;
  }

  private async ensureKeys(): Promise<PushState> {
    const previous = await this.read();
    if (previous) return previous;
    const state = { keys: generateVAPIDKeys(), subscriptions: [] };
    await this.write(state);
    return state;
  }

  private async read(): Promise<PushState | undefined> {
    let source: string;
    try {
      source = await readFile(this.path, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
      throw new HomectlError(5, "Cannot read browser push settings");
    }
    const state = JSON.parse(source) as PushState;
    return {
      keys: state.keys,
      subscriptions: state.subscriptions.map(({ endpoint, keys }) =>
        subscriptionOf({ endpoint, ...keys }),
      ),
    };
  }

  private write(state: PushState): Promise<void> {
    return writeSecureFile(
      this.path,
      new TextEncoder().encode(JSON.stringify(state)),
      true,
    );
  }
}
