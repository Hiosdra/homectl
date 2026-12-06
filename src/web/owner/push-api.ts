import { ownerCall } from "./api";

const workerPath = "/owner-worker.js";
let registration: Promise<ServiceWorkerRegistration> | undefined;

export function supportsPush(): boolean {
  return (
    window.isSecureContext &&
    "serviceWorker" in navigator &&
    typeof window.PushManager === "function" &&
    "Notification" in window
  );
}

export function startOwnerWorker(): Promise<ServiceWorkerRegistration> {
  registration ??= navigator.serviceWorker
    .register(workerPath)
    .then(() => navigator.serviceWorker.ready)
    .catch((error: unknown) => {
      registration = undefined;
      throw error;
    });
  return registration;
}

export async function activePushSubscription(): Promise<PushSubscription | null> {
  if (!supportsPush()) return null;
  const worker = await navigator.serviceWorker.getRegistration("/");
  return (await worker?.pushManager.getSubscription()) ?? null;
}

export async function pushIsEnabled(): Promise<boolean> {
  const existing = await activePushSubscription();
  if (!existing) return false;
  const result = await ownerCall<{ subscribed: boolean }>(
    "/v1/owner/push/status",
    {
      endpoint: existing.endpoint,
    },
  );
  return result.subscribed;
}

export async function enablePush(): Promise<void> {
  const { publicKey } = await ownerCall<{ publicKey: string }>(
    "/v1/owner/push/key",
  );
  const worker = await startOwnerWorker();
  const base64 = publicKey.replaceAll("-", "+").replaceAll("_", "/");
  const applicationServerKey = Uint8Array.from(atob(base64), (char) =>
    char.charCodeAt(0),
  );
  let push = await worker.pushManager.getSubscription();
  const previous = push?.options.applicationServerKey;
  if (
    previous &&
    (previous.byteLength !== applicationServerKey.byteLength ||
      !new Uint8Array(previous).every(
        (byte, i) => byte === applicationServerKey[i],
      ))
  ) {
    await disablePush();
    push = null;
  }
  const fresh = push === null;
  push ??= await worker.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey,
  });
  const { endpoint, keys } = push.toJSON();
  try {
    await ownerCall("/v1/owner/push/subscribe", { endpoint, ...keys });
  } catch (error) {
    if (fresh) await push.unsubscribe().catch(() => undefined);
    throw error;
  }
}

export async function disablePush(): Promise<void> {
  const existing = await activePushSubscription();
  if (!existing) return;
  await ownerCall("/v1/owner/push/unsubscribe", {
    endpoint: existing.endpoint,
  });
  await existing.unsubscribe();
}
