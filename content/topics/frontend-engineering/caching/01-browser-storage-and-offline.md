---
title: Browser storage and offline-first caching
summary: HTTP cache, service workers, Cache API, IndexedDB, localStorage, CDN caching, cache busting, PWA, background sync, quotas, eviction, update flow, and conflict resolution for apps that must work with no network.
difficulty: intermediate
catalogTracks: [frontend-engineering]
tags: [frontend, caching, service-worker, indexeddb, pwa, offline, cdn, quota, background-sync]
objectives:
  - Choose the right storage layer for each kind of data
  - Implement a versioned service-worker cache with a controlled update flow
  - Design an offline-first write queue with idempotency and a conflict policy
  - Avoid quota, eviction, and staleness bugs in production
  - Reason about what offline behavior does to accessibility and search indexing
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

The production scenario in this lesson is a field-service application at `jobs.example.com`. Eight thousand technicians use it on company tablets and their own phones, and about one session in five starts without usable connectivity: basements, warehouses, rural sites, and shared Wi-Fi that authenticates but never routes. A job report is 40-120 KB of structured data plus 3-8 photos, and a report that cannot be saved is a truck that has to drive back.

Two incidents define the current design:

- A technician completed six job reports in a basement. Everything sat in a `localStorage` string, the app hit the 5 MB ceiling on the fourth photo, and `QuotaExceededError` was swallowed by a `try/catch` with an empty body. Four hours of work was lost.
- A service worker cached the app shell with a cache-first strategy and never activated a new version, because the new worker waited for a tab to close and the tablets never closed a tab. For three days every device served a release with a broken submit button.

The current architecture: HTTP cache for hashed assets, a service worker with an explicit cache-per-strategy policy and a waiting-worker prompt, IndexedDB for job data, drafts, and the replay queue, and server-side idempotency keys so a replay is safe.

## What browser storage does — and what it does not do

| A browser storage layer does | Why it matters |
| --- | --- |
| Serve a page and its assets with no network | The app opens and renders in a basement |
| Store structured records far beyond 5 MB | Job reports and photo blobs need real space |
| Queue writes and replay them later | A completed job is not lost when the network drops |
| Survive tabs, restarts, and updates | The device is the system of record until sync |
| Give a per-origin sandbox | Another site cannot read your data |
| Let you precache a versioned shell | Deterministic first paint offline |

| A browser storage layer does not do | Use instead |
| --- | --- |
| Guarantee the data stays forever | Server persistence; browsers evict under pressure |
| Guarantee cross-device consistency | A server with a version or timestamp |
| Resolve conflicts for you | An explicit merge policy and server version checks |
| Store a durable audit log | The server; local state is not a ledger |
| Provide unlimited space | Quota estimation and data lifecycle rules |
| Sync in the background on every browser | Foreground replay plus retry on `online` |
| Encrypt data at rest | OS-level device encryption; the origin can read its own storage |
| Make the app work offline with no design work | A cache policy per route and a queue per mutation |

> [!INFO]
> Storage is not a right, it is a best-effort allocation. An origin gets a share of free disk, and the browser evicts it — least-recently-used first — when the device runs low. `navigator.storage.persist()` asks for an exemption from eviction, and even with it granted, users can clear site data from settings at any time.

## How it works

Every storage layer is scoped to one **origin**, and since browser storage partitioning it is scoped to the origin *and* the top-level site that embedded it — an iframe on `partner.example` does not share the same storage bucket as a first-party visit to the same origin. Inside that bucket the layers have different lifetimes and different read APIs:

- **HTTP cache** is keyed by URL plus `Vary`, obeys `Cache-Control`, and the page cannot inspect it directly.
- **Cache API / service worker caches** are a key-value store of `Request` → `Response` that your code owns completely, including deletion and versioning.
- **IndexedDB** is a transactional object store with indexes, cursors, and structured-clone values (including `Blob` and `ArrayBuffer`).
- **`localStorage` and `sessionStorage`** are synchronous string maps on the main thread, capped at roughly 5 MB per origin.

Quota is shared across all of them for the origin. The browser computes a limit from free disk, then evicts the least recently used origin's data when the device runs low — unless the origin has been granted persistent storage or the user has installed the app. A write that would exceed the quota throws `QuotaExceededError` from IndexedDB and `setItem` alike, and `navigator.storage.estimate()` is the only reliable way to see the limit before hitting it.

### Cache layers

```mermaid title="Frontend cache layers"
flowchart TD
  Request[Request] --> Memory[Memory cache]
  Memory -->|miss| HTTP[HTTP cache]
  HTTP -->|miss| SW[Service worker cache]
  SW -->|miss| CDN[CDN edge]
  CDN -->|miss| Origin[Origin server]
  IndexedDB[IndexedDB] --> App[App data layer]
```

The layers answer different questions. The HTTP cache asks "did the server say this is reusable?". The service worker asks "what does my code want to do for this URL?". CDN and origin are outside the device. IndexedDB is not a cache at all — it is the client-side database that the app's data layer reads and writes.

Hierarchy matters for a specific reason: a service worker can answer a request the HTTP cache would have sent to the network, but it cannot bypass a response the browser already holds in the memory cache for the current navigation. Asset-versioning strategy has to satisfy all three layers, which is why hashed filenames beat header tuning for anything that ships weekly.

### Service worker lifecycle

A service worker is a programmable proxy with a lifecycle: it is fetched on navigation, installed, and then **waits** until every tab using the old version is gone. That waiting step is the source of both safety and the "stale app for three days" failure.

```mermaid title="Service worker lifecycle and activation"
sequenceDiagram
  participant B as Browser
  participant O as Old worker
  participant N as New worker
  participant P as Page
  B->>N: Fetch sw.js detects a byte change
  N->>N: install precache new shell
  N->>B: Enter waiting state
  B->>P: notifyUpdateReady event
  P->>N: postMessage skip waiting on user confirm
  N->>N: activate delete old caches
  N->>P: clients.claim takes control
  O-->>B: Retired
```

## Service workers

A service worker sits between the page and the network for every request in its scope. It can precache the app shell, serve a fallback offline page, and intercept API requests.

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

That handler is cache-first-with-refresh: it is right for immutable assets and wrong for two things — an API response that must be fresh, and a `fetch` that caches any response indiscriminately, including a `404` or a `500`. A production worker splits the strategy per route.

```js tab="Cache first" group="sw-strategy" groupTitle="One strategy per route, chosen deliberately"
// Hashed assets: the URL changes when the bytes change, so it is safe to
// answer from cache forever.
self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (!url.pathname.startsWith("/assets/")) return;

  event.respondWith(
    caches.match(event.request).then(
      (cached) =>
        cached ??
        fetch(event.request).then((response) => {
          const copy = response.clone();
          caches.open(SHELL).then((cache) => cache.put(event.request, copy));
          return response;
        })
    )
  );
});
```

```js tab="Network first" group="sw-strategy"
// Job data: freshness matters while online, availability matters while not.
self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (url.pathname !== "/api/jobs" || event.request.method !== "GET") return;

  event.respondWith(
    fetch(event.request)
      .then((response) => {
        // Never store an error as if it were data.
        if (response.ok) {
          const copy = response.clone();
          caches.open(DATA).then((cache) => cache.put(event.request, copy));
        }
        return response;
      })
      .catch(async () => {
        const cached = await caches.match(event.request);
        return cached ?? new Response(JSON.stringify({ offline: true }), {
          status: 503,
          headers: { "Content-Type": "application/json" },
        });
      })
  );
});
```

```js tab="Stale while revalidate" group="sw-strategy"
// Reference data that changes rarely: instant answer, background refresh.
self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (!url.pathname.startsWith("/api/reference/")) return;

  event.respondWith(
    caches.open(DATA).then(async (cache) => {
      const cached = await cache.match(event.request);

      const network = fetch(event.request).then((response) => {
        if (response.ok) cache.put(event.request, response.clone());
        return response;
      });

      // Keep the revalidation alive even if the response was served from cache.
      event.waitUntil(network.catch(() => undefined));

      return cached ?? network;
    })
  );
});
```

Three rules make a worker safe in production: scope every strategy to an explicit path, never store a response you would not render, and delete caches you no longer own during `activate`.

> [!WARNING]
> `self.skipWaiting()` in the `install` handler makes a new worker take control immediately — including in tabs running the old JavaScript, which may then request chunk hashes the new deployment deleted. The user sees a blank screen or a chunk load error mid-task. Either prompt the user to reload, or keep the old chunks served for a deprecation window.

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

```ts tab="Schema and indexes" group="idb-repo" groupTitle="A typed repository over IndexedDB"
request.onupgradeneeded = () => {
  const db = request.result;

  if (!db.objectStoreNames.contains("reports")) {
    const reports = db.createObjectStore("reports", { keyPath: "id" });

    // Index what you query. A queue replay scans by status and createdAt,
    // so both need indexes or every replay reads the whole store.
    reports.createIndex("by_status", "status");
    reports.createIndex("by_updated", "updatedAt");
  }

  if (!db.objectStoreNames.contains("photos")) {
    db.createObjectStore("photos", { keyPath: "id" });
  }
};
```

```ts tab="Repository" group="idb-repo"
// One place that knows about transactions, so the app code reads like a repo.
export async function putReport(report: JobReport): Promise<void> {
  const db = await openDb();
  const tx = db.transaction("reports", "readwrite");
  tx.objectStore("reports").put({ ...report, updatedAt: Date.now() });
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export async function pendingReports(): Promise<JobReport[]> {
  const db = await openDb();
  const tx = db.transaction("reports", "readonly");
  const index = tx.objectStore("reports").index("by_status");

  return new Promise<JobReport[]>((resolve, reject) => {
    const request = index.getAll("pending");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
```

Blobs belong in IndexedDB or the Cache API, never in `localStorage` and rarely in a single giant record. Storing one photo per record keeps a write from rewriting every photo, and lets a partial sync resume.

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

```ts tab="localStorage" group="offline-write" groupTitle="Storing a job report three ways"
// Everything in one JSON string: a single 5 MB ceiling for all drafts, a
// synchronous main-thread write per keystroke, and no error handling.
function saveDraft(report: JobReport) {
  try {
    const all = JSON.parse(localStorage.getItem("drafts") ?? "{}");
    all[report.id] = report;
    localStorage.setItem("drafts", JSON.stringify(all));
  } catch {
    // Quota exceeded or serialisation failure: silently lost.
  }
}
```

```ts tab="IndexedDB" group="offline-write"
// One record per report: writes stay small, quota errors are catchable, and
// the main thread is not blocked by serialising every draft.
export async function saveDraft(report: JobReport): Promise<"saved" | "quota"> {
  try {
    await putReport({ ...report, status: "draft" });
    return "saved";
  } catch (error) {
    if (error instanceof DOMException && error.name === "QuotaExceededError") {
      // Tell the user, and offer to free space by syncing confirmed photos.
      await deleteConfirmedPhotos();
      return "quota";
    }
    throw error;
  }
}
```

```ts tab="Replay" group="offline-write"
// The queue is the contract: one entry per intent, one idempotency key,
// and a status that only moves forward after the server confirms.
self.addEventListener("sync", (event) => {
  if (event.tag !== "replay-queue") return;

  event.waitUntil(
    (async () => {
      const db = await openDb();
      const tx = db.transaction("queue", "readonly");
      const entries = await new Promise((resolve, reject) => {
        const request = tx.objectStore("queue").getAll();
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });

      for (const entry of entries) {
        const response = await fetch(entry.url, {
          method: entry.method,
          headers: { "Content-Type": "application/json", "Idempotency-Key": entry.id },
          body: JSON.stringify(entry.body),
        });

        // A 409 means the server already has a newer version: stop and surface
        // the conflict instead of overwriting someone else's edit.
        if (response.ok || response.status === 409) {
          const done = (await openDb()).transaction("queue", "readwrite");
          done.objectStore("queue").delete(entry.id);
        }
      }
    })()
  );
});
```

Background sync is not universal: it is Chromium-only in practice, so the app also replays on `online`, on app start, and when the user taps a visible "Sync now" control. The service worker replay path and the foreground path must share one function, or the two diverge and one of them drops entries.

## CDN and cache busting

- Fingerprinted assets (`app.abc123.js`) can be cached forever.
- HTML should usually be short-lived or revalidated.
- Use `Cache-Control: no-cache` when you want revalidation, not "do not cache."
- Purge the CDN on deploy when serving unhashed files.

## Storage quotas and cleanup

Browsers evict data under pressure. Request persistent storage for critical offline apps, handle `QuotaExceededError`, and clean old drafts and queue entries. Never assume storage is unlimited.

```ts title="offline/storage-budget.ts"
export async function ensureStorage(): Promise<{ ok: boolean; freeMb: number }> {
  // Ask the browser not to evict this origin under disk pressure.
  const persisted = await navigator.storage.persist();
  const { usage = 0, quota = 0 } = await navigator.storage.estimate();

  // Keep 30% headroom: eviction and quota failures arrive suddenly otherwise.
  const freeMb = Math.round(((quota - usage) / (1024 * 1024)) * 10) / 10;

  return { ok: persisted || freeMb > 200, freeMb };
}
```

Practical limits vary by device and browser: a Chromium origin typically gets a share of free disk rather than a fixed number, so a 16 GB tablet with 1 GB free has almost no room. Safari applies a much shorter retention window to script-writable storage for sites the user has not interacted with recently, which is why a "cached for offline" app can open empty after two weeks in a drawer.

## PWA and push

A PWA adds a manifest, service worker, and installability. Push notifications require permission, a push subscription, and a server-side sender. Permission prompts should be tied to a clear user action, not shown on first load.

## Production notes

- **Ship a kill switch.** A service worker that breaks the app is very hard to fix remotely. Keep a `sw.js` that unregisters and clears caches, deployable as a plain file, and test it before you need it.
- **Prompt for updates, do not force them.** Show "A new version is available — reload" and let the user finish the job. Forced reloads during data entry lose the entry.
- **Serve `sw.js` with `Cache-Control: no-cache`.** A worker cached for a year can never be updated. The browser also ignores byte-identical workers, so any change must change the bytes.
- **Test offline for real**: DevTools offline mode, then throttled 3G with packet loss, then airplane mode mid-upload. Most offline bugs appear during the transition, not in the steady state.
- **Make the offline page honest.** It should say what is available, show queued work, and offer a manual retry — not a generic "You are offline".
- **Bound cache growth.** Cap photo caches by count and age; an unbounded cache fills the device and then fails every write.
- **Log sync outcomes.** Without a server-side count of accepted replays, you cannot tell "offline" from "silently dropped".

### Accessibility and SEO implications

- Offline state must be announced. A `role="status"` or `aria-live="polite"` region that says "Offline — 2 reports saved on this device" is the difference between a usable app and a mystery.
- Never hide the sync control behind an icon that only appears when offline; expose it in the DOM with a text label so keyboard and screen reader users can trigger a retry.
- An offline shell that says "no connection" is not useful to a crawler. Serve real content from the origin for indexable pages; the worker is an enhancement, not the indexable source.
- The offline fallback page should be `noindex` — being indexed as the canonical version of a URL is a real failure mode for cache-first workers.
- Do not move focus when a background sync completes. Announce with a live region instead, or a keyboard user loses their place mid-form.
- An app that works offline still has to meet contrast, focus, and target-size requirements on a tablet in sunlight; test on the actual device.

## Bottlenecks

- **Quota.** IndexedDB writes fail at the origin quota, and the failure is a `DOMException`, not a warning.
- **Main-thread serialization.** Writing large JSON strings synchronously blocks rendering; structured clone of a 20 MB object is visible in INP.
- **Cache size.** A photo cache that grows without a cap eventually evicts the app shell.
- **Worker startup.** A large precache list makes install slow, and a failed install leaves the worker in a retry loop.
- **Replay storms.** A hundred queued mutations replayed at once saturate the uplink and the server.
- **Storage pressure eviction.** Low-end devices evict the least recently used origin, which may be yours.
- **Cross-browser feature gaps.** Background sync, periodic sync, and persistent storage are not uniformly supported.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| HTTP cache | Free and standards-based | Limited control |
| Service worker | Offline and precaching | Lifecycle complexity |
| IndexedDB | Large structured storage | Verbose API |
| localStorage | Trivial API | Small, synchronous, string-only |
| Background sync | Reliable replay | Browser support varies |
| Last-write-wins | Simple | Loses concurrent edits |
| Cache-first assets | Instant, offline-safe | Long-lived stale files without hashing |
| Network-first data | Freshness | Unusable when offline without a fallback |
| Persisted storage | Eviction resistance | An extra permission decision for the user |

## Common mistakes

- Caching API responses without a version and showing stale data forever.
- Using `localStorage` for access tokens or large datasets.
- Forgetting to clean old service-worker caches.
- Replaying queued mutations without idempotency keys.
- Prompting for push permission before the user understands the value.
- Swallowing `QuotaExceededError` in an empty `catch`.
- Calling `skipWaiting()` unconditionally and breaking tabs running the old bundle.
- Caching a `500` or an HTML error page as if it were a valid asset.
- Prefetching an unbounded list of URLs during install, so the worker never finishes installing.
- Assuming the browser will keep data because the user "installed" the app.

## Metrics to watch

- **Cache hit ratio per strategy** (assets, data, fallback) and the count of fallback-page serves.
- **Offline session share** and the share of sessions that start offline.
- **Queue depth and replay success rate**, plus the age of the oldest pending entry.
- **Storage usage and quota headroom** per device class, with an alert below 20% free.
- **Service worker update adoption** — the percentage of active clients on the current version after 24 hours.
- **Worker install failures and activation failures** per browser and version.
- **Conflict rate** (409s) during replay, which measures how wrong the merge policy is.
- **Time from job completion to server acknowledgement**, split into offline and online.

## Key takeaways

- Use HTTP cache, service worker, and IndexedDB for different jobs.
- Version caches and assets; clean up on activation.
- Offline writes need a queue, optimistic UI, and a conflict policy.
- Storage is evictable; design for quota and cleanup.
- The update flow is part of the product: prompt, never silently swap a running app.
- Offline behavior is an accessibility feature — announce it, and always offer a manual retry.

## Next

Read [Component architecture and design systems](/topics/component-and-app-architecture) to structure the app around these data layers.
