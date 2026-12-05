export const OWNER_MANIFEST = JSON.stringify({
  id: "/",
  name: "homectl owner",
  short_name: "homectl",
  start_url: "/#/",
  scope: "/",
  display: "standalone",
  background_color: "#0b1017",
  theme_color: "#0b1017",
  icons: [192, 512].map((size) => ({
    src: `/app-${size}.png`,
    sizes: `${size}x${size}`,
    type: "image/png",
    purpose: "any",
  })),
});

// The worker handles notifications only. Authenticated pages and requests
// always come from the network and receive the normal owner session checks.
export const OWNER_WORKER = `
function approvalUrl(value) {
  const fallback = new URL("/#/", self.location.origin);
  if (typeof value !== "string") return fallback;
  try {
    const target = new URL(value, fallback);
    const [root, route, id, ...extra] = target.hash.split("/");
    if (target.origin === fallback.origin && target.pathname === "/" &&
        target.search === "" && root === "#" && route === "approvals" && id && extra.length === 0) {
      return target;
    }
  } catch {}
  return fallback;
}

self.addEventListener("push", (event) => {
  let payload;
  try {
    payload = event.data?.json();
  } catch {}
  const note = payload?.notification;
  const target = approvalUrl(note?.navigate);
  event.waitUntil(self.registration.showNotification("homectl", {
    body: "An approval is waiting. Open homectl to review it.",
    tag: typeof note?.tag === "string" ? note.tag : "homectl-approval",
    icon: "/app-192.png",
    data: { navigate: target.href },
    actions: [{ action: "review", title: "Review and decide" }],
  }));
});

self.addEventListener("notificationclick", (event) => {
  const target = approvalUrl(event.notification.data?.navigate);
  event.notification.close();
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({
      type: "window",
      includeUncontrolled: true,
    });
    for (const window of windows) {
      const current = new URL(window.url);
      if (current.origin !== target.origin || current.pathname !== "/") continue;
      try {
        const updated = current.href === target.href
          ? window
          : await window.navigate(target.href);
        if (updated) return updated.focus();
      } catch {
        // The window may have closed while dispatching the event.
      }
    }
    return self.clients.openWindow(target.href);
  })());
});
`;
