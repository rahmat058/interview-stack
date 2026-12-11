---
title: Duplicate requests
summary: Require an idempotency key, store the request hash and response, and make concurrent retries resolve to one effect.
difficulty: intermediate
topic: duplicate-requests
catalogTracks: [backend-system-design]
tags: [scenario, idempotency, retries, deduplication, payments, express]
objectives:
  - Explain why retries and double clicks create duplicates
  - Store an idempotency key with the request hash and response
  - Make concurrent retries safe with a unique constraint
  - Reject key reuse with a different payload
---

## Overview

Clients retry, users double-click, and networks replay requests. Without idempotency, a retried payment charges twice, a retried order ships twice, and a retried email sends twice.

## Symptom

Duplicate rows, charges, or messages appear around the same timestamp. Support sees repeated actions from one user. Logs show the same request body arriving more than once.

## Diagnose first

```mermaid title="Idempotent request flow"
flowchart TD
  Request[Incoming request] --> Key{Key present}
  Key -->|no| Reject[Reject or generate]
  Key -->|yes| Lookup{Key stored}
  Lookup -->|no| Insert[Insert key and run]
  Lookup -->|yes| Match{Hash matches}
  Match -->|yes| Replay[Return stored response]
  Match -->|no| Conflict[409 key reused]
```

## Fix

```ts title="express/idempotency.ts"
export function idempotency(store: IdempotencyStore) {
  return async (req: Request, res: Response, next: NextFunction) => {
    const key = req.header("Idempotency-Key");
    if (!key) return res.status(400).json({ error: "idempotency_key_required" });

    const hash = createHash("sha256").update(JSON.stringify(req.body)).digest("hex");
    const existing = await store.get(key);
    if (existing) {
      if (existing.hash !== hash) {
        return res.status(409).json({ error: "idempotency_key_reused" });
      }
      return res.status(existing.status).json(existing.body);
    }

    const inserted = await store.insertIfAbsent(key, hash);
    if (!inserted) {
      const current = await store.get(key);
      return res.status(current?.status ?? 409).json(current?.body ?? { error: "in_progress" });
    }

    const originalJson = res.json.bind(res);
    res.json = (body: unknown) => {
      void store.complete(key, { status: res.statusCode, body });
      return originalJson(body);
    };
    next();
  };
}
```

```sql title="sql/idempotency.sql"
CREATE TABLE idempotency_keys (
  key          TEXT PRIMARY KEY,
  request_hash TEXT NOT NULL,
  status       INTEGER,
  response     JSONB,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

The primary key makes the insert atomic. Two concurrent requests with the same key cannot both start work.

## Concurrency behavior

- If the first request is still running, return `409` or `202` with a retry hint instead of starting a second effect.
- If the first request completed, replay the stored response exactly.
- If the key is reused with a different body, return `409`.
- Expire keys after a window longer than the client retry horizon.

## Prevention

- Require idempotency keys on all unsafe endpoints.
- Generate client keys deterministically from the user action, not randomly per retry.
- Add unique constraints on natural business keys as a second line of defense.
- Log key reuse and conflicts.
- Test concurrent duplicate requests.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Stored response | Exact replay | Storage growth |
| In-progress state | Prevents double work | More complex client handling |
| Short expiry | Bounded storage | Late retries may duplicate |
| Long expiry | Safer retries | More storage |
| Natural unique keys | Simple | Not always available |

## Key takeaways

- Idempotency keys turn retries into replays.
- Store the request hash and response.
- Use a unique constraint for concurrent requests.
- Reject key reuse with a different payload.

## Next

Read [Failing services](/topics/failing-services) for dependency-level protection.
