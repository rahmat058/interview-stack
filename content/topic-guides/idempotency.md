---
topic: idempotency
title: Idempotency
summary: Why a retried request must not repeat its side effect, how an idempotency key is claimed and stored, and the bottleneck it adds to a write path.
solutions:
  - question: "What is Idempotency, in one or two sentences?"
    answer: "Idempotency means repeating the same operation produces the same result and the same side effect once. A create-payment call with an idempotency key charges once, no matter how many times the client retries."
  - question: "Why does Idempotency exist? What problem does it solve?"
    answer: "Networks fail after the server commits but before the client receives the response, so the client cannot tell whether the write happened. Without idempotency, a retry turns one intended charge into two. It makes retries safe, which is the only reliable way to handle timeouts."
  - question: "How does Idempotency work internally?"
    answer: "The client sends a unique key. The server atomically claims the key before doing work, runs the operation, then stores the status and response body under that key. A retry with the same key finds the record and replays the stored response instead of repeating the side effect. Concurrent requests with the same key either wait or receive a conflict."
  - question: "When would you use Idempotency, and when would you avoid it?"
    answer: "Use it for any write that can be retried: payments, order creation, webhooks, job submission, and provisioning calls. Skip it for naturally idempotent writes such as setting a value, and for read-only requests where a retry has no side effect."
  - question: "What trade-offs does Idempotency introduce in production?"
    answer: "Every write now performs an extra lookup and write for the key, which adds latency and storage. The key store becomes a hotspot and must survive restarts. You must define retention, handle in-progress requests, and scope keys per user or tenant so one client cannot replay another client's result."
  - question: "What are common mistakes or misconceptions about Idempotency?"
    answer: "Checking the key after performing the side effect, letting the client generate a new key on each retry, storing the key without the response, and assuming a database unique constraint alone makes the whole handler safe. Another mistake is treating a timeout as a failure when the write may have succeeded."
  - question: "Describe a production scenario involving Idempotency and how you would handle it."
    answer: "A checkout service charges a card, then times out before responding. The client retries. With an idempotency key stored in Redis and a unique constraint in the payments table, the second request finds the completed record and returns the original receipt instead of charging again. Alert on keys stuck in progress."
codeTabs:
  title: The same idempotency guard in both frameworks
  tabs:
    - label: Express
      language: ts
      code: |
        import type { Request, Response, NextFunction } from "express";

        export function idempotency(store: IdempotencyStore) {
          return async (req: Request, res: Response, next: NextFunction) => {
            if (req.method !== "POST") return next();

            const key = req.header("Idempotency-Key");
            if (!key) {
              return res.status(400).json({ error: "Idempotency-Key required" });
            }

            // Claim before doing work so two retries cannot both run.
            const claimed = await store.claim(key, req.user!.id);
            if (!claimed) {
              const saved = await store.get(key);
              return saved
                ? res.status(saved.status).json(saved.body)
                : res.status(409).json({ error: "Request in progress" });
            }

            const sendJson = res.json.bind(res);
            res.json = (body: unknown) => {
              void store.complete(key, res.statusCode, body);
              return sendJson(body);
            };

            next();
          };
        }
    - label: NestJS
      language: ts
      code: |
        import {
          BadRequestException,
          CallHandler,
          ConflictException,
          ExecutionContext,
          Injectable,
          NestInterceptor,
        } from "@nestjs/common";
        import { Observable, of, tap } from "rxjs";

        @Injectable()
        export class IdempotencyInterceptor implements NestInterceptor {
          constructor(private readonly store: IdempotencyStore) {}

          async intercept(
            context: ExecutionContext,
            next: CallHandler
          ): Promise<Observable<unknown>> {
            const req = context.switchToHttp().getRequest();
            const res = context.switchToHttp().getResponse();
            const key = req.header("Idempotency-Key");

            if (!key) throw new BadRequestException("Idempotency-Key required");

            const claimed = await this.store.claim(key, req.user?.id);
            if (!claimed) {
              const saved = await this.store.get(key);
              if (!saved) throw new ConflictException("Request in progress");
              res.status(saved.status);
              return of(saved.body);
            }

            return next.handle().pipe(
              tap((body) => void this.store.complete(key, res.statusCode, body))
            );
          }
        }
---

## What idempotency means

Idempotency is a property of an operation: performing it once or many times leaves the system in the same state. `SET balance = 100` is idempotent; `balance = balance + 100` is not. An idempotency key turns a non-idempotent request into an idempotent one by letting the server recognize a repeat and replay the original outcome.

## Why retries make it mandatory

A timeout is not a failure signal. The server may have committed the write and then lost the connection while sending the response. The client faces an impossible choice without idempotency: retry and risk a duplicate charge, or give up and risk a lost order. Idempotency collapses that choice — retrying becomes safe, so retries can be aggressive and automatic.

## How an idempotency key works

1. The client generates a key once per logical operation and reuses it for every retry.
2. The server atomically claims the key, scoped to the caller, before executing the handler.
3. The handler runs and produces a status and response body.
4. The server stores that outcome under the key for a defined retention window.
5. A retry with the same key returns the stored outcome instead of running the handler again.
6. A concurrent request with the same key waits, or receives `409 Conflict` while the first is in progress.

```mermaid title="Idempotent write flow"
sequenceDiagram
  participant Client
  participant API
  participant Store
  participant DB
  Client->>API: POST /payments (Idempotency-Key: k1)
  API->>Store: claim k1
  Store-->>API: claimed
  API->>DB: insert payment
  DB-->>API: committed
  API->>Store: complete k1 with 201 and body
  API-->>Client: 201 receipt
  Client->>API: retry POST /payments (k1)
  API->>Store: claim k1
  Store-->>API: already completed
  API-->>Client: replay stored 201 receipt
```

## Where the key must live

The claim must be a single atomic operation, usually `SET key value NX` in Redis or an `INSERT ... ON CONFLICT DO NOTHING` in PostgreSQL. Reading the key and writing it in two steps opens a race where two retries both see "missing" and both execute the handler. The record must include the status and the response body, because replaying only "already seen" without the receipt forces the client to guess.

## Trade-offs and bottlenecks

| Benefit | Cost | Mitigation |
| --- | --- | --- |
| Retries become safe and automatic | One extra read and write per request | Keep the store close to the handler; batch completion writes |
| Duplicate side effects disappear | The key store is a new shared dependency and hotspot | Shard by key, use Redis with persistence, monitor latency |
| Clients can safely time out | Storage grows with traffic | Set retention per operation, for example 24 hours or 7 days |

The key store is on the critical write path. If it is unavailable, you must decide whether to fail closed (reject writes) or fail open (risk duplicates). Payments usually fail closed; low-value writes may fail open with reconciliation.

## Common mistakes

- Checking the key after the side effect already happened.
- Generating a new key inside the retry loop, which defeats the mechanism.
- Storing only the key, not the response, so a replay cannot return the receipt.
- Scoping keys globally instead of per user or tenant, allowing cross-tenant replay.
- Assuming a unique index alone is enough when the handler performs several effects.

## Production notes

- Retain keys longer than the maximum client retry window, including queued retries.
- Record `in_progress` with a lease so a crashed worker does not block the key forever.
- Log the key with the request id so a duplicate can be traced end to end.
- Alert when keys stay `in_progress` beyond the handler timeout.
- Test the timeout path explicitly: commit, drop the response, retry, assert one side effect.

## Interview framing

Say what it is in one sentence, then describe the claim-execute-store-replay loop. Name the atomic-claim requirement and the store as a bottleneck, then give the payment timeout scenario and the metric you would watch. That structure shows you understand both the mechanism and the production cost.
