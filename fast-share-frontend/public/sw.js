/*
 * FastShare service worker. One job: receive files from the phone's share sheet (manifest
 * share_target) and pass them to the home page. No offline caching, nothing else.
 *
 * Low-end phones: a fetch handler normally puts the worker in front of every request. Static
 * routes (Chrome 123+) send everything except the share POST straight to the network, so the
 * worker isn't even started for normal browsing.
 */
self.addEventListener("install", (event) => {
  if (event.addRoutes) {
    event.waitUntil(
      event.addRoutes([
        { condition: { urlPattern: "/share-target", requestMethod: "post" }, source: "fetch-event" },
        ...["get", "head", "post", "put", "patch", "delete"].map((m) => ({ condition: { requestMethod: m }, source: "network" })),
      ]).catch(() => {})
    );
  }
  self.skipWaiting();
});

self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== "POST" || url.origin !== location.origin || url.pathname !== "/share-target") return;
  event.respondWith(
    (async () => {
      const form = await event.request.formData();
      const files = form.getAll("files").filter((f) => f instanceof File && f.size > 0);
      // Hand-off box: Cache Storage holds the files until the page picks them up (then deletes it)
      await caches.delete("share-target");
      const box = await caches.open("share-target");
      await Promise.all(
        files.map((f, i) =>
          box.put(`/shared/${i}`, new Response(f, { headers: { "content-type": f.type || "application/octet-stream", "x-name": encodeURIComponent(f.name) } }))
        )
      );
      return Response.redirect(`/?shared=${files.length}`, 303);
    })()
  );
});
