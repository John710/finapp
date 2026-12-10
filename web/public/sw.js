/**
 * FinApp web — the service worker.
 *
 * It exists for the browser push notifications: it shows the notification the backend sends and
 * focuses (or opens) the app when one is clicked. Nothing is cached — financial data must always be
 * fresh, and the static export serves its own files.
 */

function readPushPayload(event) {
  try {
    return event.data?.json() || {};
  } catch {
    return {};
  }
}

self.addEventListener("push", (event) => {
  // A push may carry no payload or non-JSON text: fall back to the defaults
  // instead of throwing and showing nothing.
  const data = readPushPayload(event);
  event.waitUntil(
    self.registration.showNotification(data.title || "FinApp", {
      body: data.body || "",
      icon: data.icon || "/icon.svg",
      data: data.data || {},
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = event.notification.data?.url || "/";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if (client.url === url && "focus" in client) return client.focus();
      }
      if (self.clients.openWindow) return self.clients.openWindow(url);
    }),
  );
});
