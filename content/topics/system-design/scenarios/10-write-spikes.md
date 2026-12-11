---
title: Write spikes
summary: Buffer bursts with a durable queue, process idempotently, and apply backpressure instead of letting the database absorb the spike.
difficulty: intermediate
topic: write-spikes
catalogTracks: [backend-system-design]
tags: [scenario, queue, messaging, backpressure, idempotency, workers]
objectives:
  - Recognize bursty writes that do not fit synchronous handling
  - Buffer work in a durable queue
  - Make consumers idempotent and bounded
  - Handle failures with retries and a dead-letter queue
---

## Overview

Write spikes are bursts of demand, such as a sale, upload, or bulk import. Synchronous writes make the database absorb the burst, which causes timeouts and cascading failures. A queue buffers the burst and lets consumers drain it at a safe rate.

## Symptom

Write latency spikes at predictable times. Timeouts increase, connection pools saturate, and retries amplify the load. After the spike, the system returns to normal.

## Diagnose first

```mermaid title="Buffered write path"
flowchart LR
  Producer[Producer] --> API[API]
  API -->|durable write| Queue[Queue]
  API -->|202 accepted| Client[Client]
  Queue --> W1[Worker 1]
  Queue --> W2[Worker 2]
  W1 --> DB[(Database)]
  W2 --> DB
  Queue --> DLQ[Dead-letter queue]
```

## Evidence to collect

- Request rate over time and burst shape.
- Database write latency and lock waits during the burst.
- Queue depth and consumer throughput.
- Retry counts and duplicate writes.
- Acceptable processing delay for the business.

## Fix

```ts title="express/enqueue.ts"
export async function acceptImport(input: ImportInput) {
  const jobId = `import:${input.id}`;
  await queue.add("import", input, {
    jobId,
    attempts: 5,
    backoff: { type: "exponential", delay: 1000 },
    removeOnComplete: 1000,
    removeOnFail: 5000,
  });
  return { accepted: true, jobId };
}
```

```ts title="express/worker.ts"
new Worker(
  "import",
  async (job) => {
    const rows = await parseImport(job.data);
    await db.query("BEGIN");
    try {
      for (const chunk of chunks(rows, 500)) {
        await insertChunk(chunk);
      }
      await db.query("COMMIT");
    } catch (error) {
      await db.query("ROLLBACK");
      throw error;
    }
  },
  { connection: redis, concurrency: 4 }
);
```

Make the job id deterministic and the handler idempotent. If a worker crashes after writing but before acknowledging, the retry must not duplicate rows; use a unique key or an upsert.

## Backpressure

- Bound the queue and reject with `503` or queue-full messaging when it is full.
- Scale consumers with queue depth, not CPU alone.
- Process in batches to reduce database round trips.
- Cap retries and route poison messages to a dead-letter queue.
- Separate queues by priority so urgent work is not blocked by bulk imports.

## Prevention

- Load-test with realistic burst shapes.
- Pre-size connection pools and batch sizes.
- Monitor queue age, not only depth.
- Add idempotency from the first version.
- Rehearse draining a large backlog.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Queue | Absorbs bursts | Eventual processing |
| Synchronous writes | Immediate consistency | Fragile under spikes |
| Larger batches | Higher throughput | Longer transactions |
| More consumers | Faster drain | More DB contention |
| Dead-letter queue | Captures poison messages | Operational follow-up |

## Key takeaways

- Buffer bursts with a durable queue and return 202.
- Consumers must be idempotent and bounded.
- Apply backpressure when the queue fills.
- Monitor queue age and dead-letter volume.

## Next

Read [Long-running tasks](/topics/long-running-tasks) when the work is slow rather than bursty.
