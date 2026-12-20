/** Shared notification service worker. It never caches application data. */
async function showPush(event) {
  let payload;
  try {
    payload = event.data?.json();
  } catch {
    // Invalid payloads still produce a basic notification.
  }
  const data = payload && typeof payload === "object" ? payload : {};
  const root = new URL("/", self.registration.scope);
  const title = typeof data.title === "string" && data.title ? data.title : root.hostname;
  await self.registration.showNotification(title, {
    body: typeof data.body === "string" ? data.body : "",
    icon: "/icon.svg",
    tag: typeof data.tag === "string" ? data.tag : undefined,
    data: data.data && typeof data.data === "object" ? data.data : {},
  });
}

async function openNotification(notification) {
  const root = new URL("/", self.registration.scope);
  let target = root;
  const href = notification.data?.url;
  if (typeof href === "string" && URL.canParse(href, root)) {
    const candidate = new URL(href, root);
    if (candidate.origin === root.origin && !candidate.username && !candidate.password)
      target = candidate;
  }
  const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  const existing = windows.find((client) => client.url === target.href);
  if (existing) await existing.focus();
  else await self.clients.openWindow(target.href);
}

self.addEventListener("push", (event) => {
  event.waitUntil(showPush(event));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(openNotification(event.notification));
});
