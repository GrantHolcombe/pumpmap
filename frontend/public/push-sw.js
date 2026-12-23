// The rest alert on a locked phone. Loaded into the app's service worker (workbox.importScripts
// in vite.config.ts), which the browser wakes when the API's push arrives (backend/app/push.py).
//
// The push is empty, so the words are here. It always shows something: iPhones take the
// permission away from an app that gets a push and stays quiet. When PumpMap is on screen it has
// already told the API not to send one (src/lib/push.ts).
self.addEventListener("push", (event) => {
  event.waitUntil(
    self.registration.showNotification("Rest done", {
      body: "Time for your next set.",
      tag: "rest", // a new one replaces the last instead of piling up
      renotify: true,
      icon: "/pwa-192x192.png",
      vibrate: [200, 100, 200],
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((open) => {
      // Back to the screen they left, not a fresh start.
      return open.length ? open[0].focus() : self.clients.openWindow("/");
    }),
  );
});
