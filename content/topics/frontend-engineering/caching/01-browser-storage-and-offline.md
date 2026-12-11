---
title: Browser storage and offline-first caching
summary: HTTP cache, service workers, Cache API, IndexedDB, localStorage, CDN caching, cache busting, PWA, background sync, and conflict resolution.
difficulty: intermediate
catalogTracks: [frontend-engineering]
tags: [frontend, caching, service-worker, indexeddb, pwa, offline, cdn]
objectives:
  - Choose the right storage layer for each kind of data
  - Implement a versioned service-worker cache
  - Design an offline-first write queue
  - Avoid quota, staleness, and conflict bugs
---

## Overview

Browsers offer several storage layers, and they are not interchangeable:

| Layer | Size | Lifetime | Best for |
| --- | --- | --- | --- |
| HTTP cache | Varies | Per headers | Static assets and cacheable API responses |
| Service worker cache | Quota-bound | Until deleted | Offline app shell and assets |
| IndexedDB | Quota-bound | Until deleted | Structured offline data |
| localStorage | ~5 MB | Until deleted | Small preferences |
| sessionStorage | ~5 MB | Tab lifetime | Per-tab drafts |

Use HTTP caching first, the service worker for offline behavior, and IndexedDB for structured data. Do not put large datasets in `localStorage`.

## Cache layers

```mermaid title="Frontend cache layers"
flowchart TD
  Request[Request] --> Memory[Memory cache]
  Memory -->|miss| HTTP[HTTP cache]
  HTTP -->|miss| SW[Service worker cache]
  SW -->|miss| CDN[CDN edge]
  CDN -->|miss| Origin[Origin server]
  IndexedDB[IndexedDB] --> App[App data layer]
```

## Service workers

A service worker is a programmable proxy. It can precache the app shell, serve a fallback offline page, and intercept API requests.

```js title="public/sw.js"
const VERSION = "v3";
const SHELL = `shell-${VERSION}`;
const ASSETS = ["/", "/app.css", "/app.js", "/offline.html"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(SHELL).then((cache) => cache.addAll(ASSETS)));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((key) => key !== SHELL).map((key) => caches.delete(key)))
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;

  event.respondWith(
    caches.match(event.request).then((cached) => {
      const network = fetch(event.request)
        .then((response) => {
          const copy = response.clone();
          caches.open(SHELL).then((cache) => cache.put(event.request, copy));
          return response;
        })
        .catch(() => cached ?? caches.match("/offline.html"));
      return cached ?? network;
    })
  );
});
```

Changing `VERSION` creates a new cache and deletes the old one during activation. Versioned filenames plus long-lived immutable cache headers are another common strategy.

## IndexedDB for structured data

```ts title="offline/db.ts"
export function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("app", 2);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains("drafts")) {
        db.createObjectStore("drafts", { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains("queue")) {
        db.createObjectStore("queue", { keyPath: "id", autoIncrement: true });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
```

Wrap IndexedDB in a small repository layer. Raw callbacks make application code hard to test.

## Offline-first writes and conflict resolution

1. Write the mutation to a local queue with a client-generated id.
2. Return an optimistic response to the UI.
3. Replay the queue with background sync or on reconnect.
4. Mark the item confirmed only after the server acknowledges.
5. Resolve conflicts with a version, timestamp, or explicit merge policy.

```ts title="offline/queue.ts"
export async function enqueue(mutation: QueuedMutation) {
  const db = await openDb();
  const tx = db.transaction("queue", "readwrite");
  tx.objectStore("queue").add({ ...mutation, createdAt: Date.now() });
  await new Promise((resolve) => (tx.oncomplete = resolve));

  if ("serviceWorker" in navigator && "SyncManager" in window) {
    await (navigator.serviceWorker.ready as Promise<ServiceWorkerRegistration>).then((registration) =>
      (registration as ServiceWorkerRegistration & { sync: { register: (tag: string) => Promise<void> } }).sync.register("replay-queue")
    );
  }
}
```

Conflict policy must be explicit: last write wins is simple but lossy; version checks are safer for collaborative data.

## CDN and cache busting

- Fingerprinted assets (`app.abc123.js`) can be cached forever.
- HTML should usually be short-lived or revalidated.
- Use `Cache-Control: no-cache` when you want revalidation, not "do not cache."
- Purge the CDN on deploy when serving unhashed files.

## Storage quotas and cleanup

Browsers evict data under pressure. Request persistent storage for critical offline apps, handle `QuotaExceededError`, and clean old drafts and queue entries. Never assume storage is unlimited.

## PWA and push

A PWA adds a manifest, service worker, and installability. Push notifications require permission, a push subscription, and a server-side sender. Permission prompts should be tied to a clear user action, not shown on first load.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| HTTP cache | Free and standards-based | Limited control |
| Service worker | Offline and precaching | Lifecycle complexity |
| IndexedDB | Large structured storage | Verbose API |
| localStorage | Trivial API | Small, synchronous, string-only |
| Background sync | Reliable replay | Browser support varies |
| Last-write-wins | Simple | Loses concurrent edits |

## Common mistakes

- Caching API responses without a version and showing stale data forever.
- Using `localStorage` for access tokens or large datasets.
- Forgetting to clean old service-worker caches.
- Replaying queued mutations without idempotency keys.
- Prompting for push permission before the user understands the value.

## Key takeaways

- Use HTTP cache, service worker, and IndexedDB for different jobs.
- Version caches and assets; clean up on activation.
- Offline writes need a queue, optimistic UI, and a conflict policy.
- Storage is evictable; design for quota and cleanup.

## Next

Read [Component architecture and design systems](/topics/component-and-app-architecture) to structure the app around these data layers.
