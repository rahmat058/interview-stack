# State, cache, and jobs

Pick the smallest storage that is correct. Database is the truth. Cache and memory are copies.

## Levels

| Level | Store | Use for |
|---|---|---|
| request | request context | request id, user id, trace id |
| durable | database | every business fact |
| shared volatile | cache | reads that can be rebuilt |
| background | queue plus job row | work that outlives a request |
| process | in-memory variable | constants only, never shared state |

## Decide in one question

Ask: what happens if the value disappears on restart?

| Answer | Home |
|---|---|
| nothing, it is derivable | cache |
| the request fails | request context or database |
| work is lost | queue plus database row |
| every instance must agree | database or shared cache |

## Cache rules

| Rule | Meaning |
|---|---|
| key has a shape | `domain:entity:id[:version]` |
| every entry has a TTL | no permanent cache |
| write invalidates or updates | no stale reads after write |
| cache fails open | fall back to the database |
| never cache permissions without a version | role changes take effect |
| no secrets or PII in cache keys | keys can appear in logs |

## Jobs and queues

| Rule | Meaning |
|---|---|
| enqueue after commit | no job for a rolled back write |
| every job has an idempotency key | delivery is at least once |
| retries use backoff and jitter | no retry storms |
| failed jobs move to dead-letter | failures stay visible |
| payloads are versioned | workers can deploy apart |
| handlers are small | call a service, do not reimplement rules |

## Transactions

- Open a transaction in the service, pass it to repositories.
- Keep transactions short, no network calls inside.
- Do not hold locks across user interaction.
- Write an audit row in the same transaction as the change.
