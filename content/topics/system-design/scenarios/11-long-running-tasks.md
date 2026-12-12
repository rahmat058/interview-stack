---
title: Long-running tasks
summary: Move slow work out of the request path — a durable job record, a worker that reports progress, 202 with a status URL, signed completion webhooks, graceful drains, and the metrics that expose stuck jobs.
difficulty: intermediate
topic: long-running-tasks
catalogTracks: [backend-system-design]
tags: [scenario, background-jobs, async, workers, status, webhooks, bullmq, queues]
objectives:
  - Decide which work must leave the request path and which must not
  - Persist a job record so status survives a worker crash, a retry, or a deploy
  - Return 202 with a status URL and serve a cheap, cacheable status endpoint
  - Report progress and completion without holding a connection open
  - Bound runtime, concurrency, and result retention, and drain workers on deploy
---

## Overview

At 08:00 UTC on a Monday, Pulse Analytics — a product-analytics SaaS at `app.pulse.example.com` — generates a weekly CSV export for every workspace. 3,800 workspaces had the export scheduled inside the same five-minute window, and another 41% of users clicked **Export** a second time when nothing appeared within a few seconds.

The export was one Express handler. It ran a `GROUP BY` over 2.4 million `events` rows for a single workspace, serialized roughly 180 MB of CSV in process memory, and streamed the result. Per-request latency was 8 s at p50 and 74 s at p99. Nginx `proxy_read_timeout 30s` returned `504` to the browser while PostgreSQL kept executing the query, and the mobile client retried three times, so one workspace could have four identical aggregations in flight. At 08:19 the primary hit 100% CPU and p99 for unrelated endpoints — `/api/dashboard`, `/api/auth/session` — went from 180 ms to 4.1 s. At 09:00 a routine deploy replaced the API pods mid-export and killed 1,900 requests in flight; nothing was persisted, so no user could learn whether their file would ever arrive.

The fix was not "make the query faster". It was to stop doing the work inside the request: one durable job row per request, a worker that claims it, `202 Accepted` with a status URL, and a completion notification. That refactor, and the parts of it that break in production, is this lesson.

## What background jobs do — and what they do not do

A queue moves work and state out of the request/response cycle. It does not make the work free; it makes the work schedulable, observable, and retryable.

| A background job system gives you | Why it matters |
| --- | --- |
| A fast request path that returns `202` in milliseconds | Connections, memory, and proxy timeouts stop being coupled to work duration |
| A durable record of intent written before the work starts | A crash or deploy leaves a job that can be found and finished |
| At-least-once delivery with visible attempts | Transient failures retry without a user pressing the button again |
| Per-queue concurrency and rate control | Slow work cannot starve interactive work |
| Progress and status as first-class data | Users get progress instead of a spinner and a duplicate click |
| A place to enforce a hard runtime cap | Runaway jobs are killed, not allowed to pin a worker |
| Ordering and priority per queue | Weekly bulk exports and single-file exports stop competing |
| Failure isolation and a dead-letter path | A poison payload stops after N attempts and lands where a human can see it |
| Backpressure through queue depth | You can refuse or delay work before the database feels it |

| It does not do by itself | Use instead |
| --- | --- |
| Make a slow query fast | Indexes, pre-aggregation, and a columnar store for reporting |
| Guarantee exactly-once execution | An idempotent handler plus a unique business key |
| Keep a user's browser updated | Polling, SSE, WebSocket, or a webhook on the client side |
| Preserve a request-scoped identity after the response | The job payload carries `workspaceId` and the actor explicitly |
| Replace durable business state | A `jobs` table or an order record; the queue is transport |
| Retry forever without cost | Capped attempts, a dead-letter queue, and alerting |
| Store large artifacts | Object storage with a signed URL and a lifecycle rule |
| Prevent duplicate user intent | A dedupe key or unique partial index at enqueue time |
| Survive a lost Redis instance on its own | Persistence for the broker, or a database-backed queue |
| Give ordering across queues | A single queue with a partition key, or a serialized workflow |
| Cancel work reliably once it has started | Cooperative cancellation checks inside the handler |
| Replace capacity planning | Workers need CPU, memory, and database connections like any service |

> [!INFO]
> A queue is a scheduler, not a database. The job row is the source of truth for "what the user asked for"; the queue entry is only a hint that says "someone should look at this row". If the queue loses the entry, a reaper that scans for `queued` rows older than a few minutes can re-enqueue the work. If the job row is lost, no amount of queue durability helps.

## Symptom

- Requests time out at the gateway or load balancer with `504` while the backend keeps working on an abandoned request.
- Worker memory and connection counts climb with the size of the dataset, not with the number of users.
- Users retry, and each retry starts a second copy of the same expensive operation.
- A deploy, autoscale event, or OOM kill silently discards in-flight work with no record that it existed.
- The status page cannot answer "is my export running?" because the only state lived in a request that already died.
- Slow endpoints and fast endpoints share a process, so bulk work inflates p99 for interactive traffic.

The signature is that latency and failure scale with *work size* and *deploy timing*, not with request rate.

## Diagnose first

Collect these before changing anything. The first two tell you whether the work belongs in a queue at all; the rest size the queue and the worker.

| Evidence | What it decides |
| --- | --- |
| Endpoint duration histogram p50/p95/p99 by payload size | Whether the work is genuinely long or just unindexed |
| Nginx `upstream_header_time` versus `upstream_response_time` | Whether time is spent before the first byte — the query — or while streaming |
| Client retry behaviour and `Idempotency-Key` presence | How many duplicate jobs a double click currently creates |
| Worker RSS per job and peak row width | Whether the export must stream instead of buffering |
| Deploy log times versus abandoned-job times | How much work is destroyed by routine releases |
| Business tolerance for delay | Whether `202` plus a minute of latency is acceptable at all |

```mermaid title="Async task flow"
flowchart LR
  Client[Client] --> API[API]
  API -->|create job| DB[(Job record)]
  API -->|202 plus jobId| Client
  DB --> Worker[Worker]
  Worker -->|status and progress| DB
  Worker -->|artifact| Storage[(Object storage)]
  Client -->|poll status| API
  Worker -->|completion webhook| Client
```

The three failure points in that picture are the ones to instrument: the API between `INSERT` and `queue.add`, the worker between claim and completion, and the client between "202 returned" and "result seen".

## How it works

A job is a state machine with one authoritative row. The queue is a notification mechanism that moves the row from `queued` to `running` to a terminal state.

```mermaid title="Job lifecycle"
stateDiagram-v2
  [*] --> queued
  queued --> running: worker claims
  running --> completed: artifact stored
  running --> failed: error thrown
  failed --> queued: retry with attempts left
  failed --> dead: attempts exhausted
  queued --> cancelled: user cancels
  running --> cancelled: cooperative check
  completed --> [*]
  dead --> [*]
  cancelled --> [*]
```

Four properties carry the design:

- **Write the intent before the work.** Insert the row, then enqueue. If the process dies between the two, the row still exists and can be re-enqueued by a reconciler. The reverse order loses work permanently.
- **Claim with a conditional update.** `UPDATE jobs SET status = 'running' WHERE id = $1 AND status = 'queued'` returns a row only to the winner, which is what makes a redelivered message safe.
- **Delivery is at-least-once.** A worker that crashes after storing the artifact but before acknowledging re-runs the job. The handler must make a second run harmless: an upsert on the artifact path, a deterministic object key, and a terminal guard that refuses to move a `completed` job back to `running`.
- **Runtime is bounded.** A max-runtime timer in the handler, plus the broker's lock duration, plus a reaper that fails rows stuck in `running` past the cap. Without all three, one wedged job consumes a worker slot indefinitely.

> [!WARNING]
> `queue.add()` after `INSERT` is not atomic. If the API process is killed between the two statements, the job row sits in `queued` forever and every status poll says "in progress". Either enqueue inside the same transaction with an outbox, or run a reconciler every minute: `SELECT id FROM jobs WHERE status = 'queued' AND created_at < now() - interval '2 minutes'` and re-enqueue each one with the same deterministic `jobId` so duplicates collapse.

## Fix: the production implementation

The tab group below is the whole path: the code that caused the incident, the durable record in both databases, the producer, the worker, and the status endpoint. The `jobs` table is a queue-adjacent table, not a replacement for the broker.

```ts tab="Naive request path" group="jobs" groupTitle="From a synchronous export to a durable job"
// GET /api/exports/weekly.csv — the handler that produced the 74 s p99.
app.get("/api/exports/weekly.csv", async (request, response) => {
  // 2.4M rows, 180 MB of CSV, and 74 seconds of wall time inside the request.
  const result = await db.query(
    `SELECT workspace_id, event, count(*) AS total
       FROM events
      WHERE workspace_id = $1
        AND occurred_at >= now() - interval '7 days'
      GROUP BY 1, 2`,
    [request.auth.workspaceId]
  );

  // Buffered in process memory, then written to a socket the client may abandon.
  const csv = toCsv(result.rows);
  response.setHeader("Content-Type", "text/csv");
  response.setHeader(
    "Content-Disposition",
    'attachment; filename="weekly-export.csv"'
  );
  response.send(csv);
});
```

```sql tab="Job table" group="jobs"
CREATE TABLE jobs (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  type         TEXT NOT NULL,
  workspace_id UUID NOT NULL,
  status       TEXT NOT NULL DEFAULT 'queued'
               CHECK (status IN ('queued','running','completed','failed','cancelled')),
  progress     SMALLINT NOT NULL DEFAULT 0,
  result_url   TEXT,
  error        TEXT,
  attempts     SMALLINT NOT NULL DEFAULT 0,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  started_at   TIMESTAMPTZ,
  finished_at  TIMESTAMPTZ
);

-- The status endpoint reads one row by id and workspace; the jobs list reads
-- the newest rows per workspace, so the index is composite and descending.
CREATE INDEX jobs_workspace_created_idx
  ON jobs (workspace_id, created_at DESC);

-- One live export per workspace. A double click cannot start a second one.
CREATE UNIQUE INDEX jobs_one_active_idx
  ON jobs (workspace_id, type)
  WHERE status IN ('queued', 'running');

-- The reaper scans for work that was enqueued but never claimed.
CREATE INDEX jobs_stale_queued_idx
  ON jobs (created_at)
  WHERE status = 'queued';
```

```ts tab="Job document" group="jobs"
// The same states in MongoDB, with the same "one active job" guarantee.
await jobs.createIndex(
  { workspaceId: 1, type: 1 },
  {
    unique: true,
    partialFilterExpression: { status: { $in: ["queued", "running"] } },
  }
);

// Upsert returns the existing live job when one is already running, so a
// repeated click resolves to the job that is already doing the work.
const job = await jobs.findOneAndUpdate(
  { workspaceId, type: "weekly-export", status: { $in: ["queued", "running"] } },
  {
    $setOnInsert: {
      workspaceId,
      type: "weekly-export",
      status: "queued",
      progress: 0,
      attempts: 0,
      createdAt: new Date(),
    },
  },
  { upsert: true, returnDocument: "after" }
);

// Store the artifact reference, never the artifact.
await jobs.updateOne(
  { _id: job._id },
  { $set: { status: "completed", progress: 100, resultUrl, finishedAt: new Date() } }
);
```

```ts tab="Producer" group="jobs"
import { Queue } from "bullmq";
import IORedis from "ioredis";

// maxRetriesPerRequest must be null for blocking BullMQ connections.
const redis = new IORedis(process.env.REDIS_URL!, { maxRetriesPerRequest: null });
const exportsQueue = new Queue("exports", { connection: redis });

export async function requestExport(workspaceId: string) {
  // Insert first. The row is the intent; the queue entry is only a hint.
  const { rows } = await db.query(
    `INSERT INTO jobs (type, workspace_id, status)
     VALUES ('weekly-export', $1, 'queued')
     ON CONFLICT (workspace_id, type) WHERE status IN ('queued','running')
     DO NOTHING
     RETURNING id`,
    [workspaceId]
  );

  if (!rows[0]) {
    // A live job already exists; return it rather than starting a second one.
    const existing = await db.query(
      `SELECT id, status FROM jobs
        WHERE workspace_id = $1 AND type = 'weekly-export'
          AND status IN ('queued','running')`,
      [workspaceId]
    );
    return { jobId: existing.rows[0].id, deduplicated: true };
  }

  const jobId: string = rows[0].id;

  // A deterministic jobId makes a repeated enqueue a no-op in the broker too.
  await exportsQueue.add(
    "weekly-export",
    { jobId, workspaceId },
    {
      jobId,
      attempts: 3,
      backoff: { type: "exponential", delay: 2_000 },
      removeOnComplete: 1_000,
      removeOnFail: 5_000,
    }
  );

  return { jobId, deduplicated: false };
}

app.post("/api/exports/weekly", async (request, response) => {
  const { jobId } = await requestExport(request.auth.workspaceId);
  const statusUrl = `/api/jobs/${jobId}`;

  // 202 plus Location is the contract: the work is accepted, not finished.
  response.setHeader("Location", statusUrl);
  response.setHeader("Retry-After", "5");
  return response.status(202).json({ jobId, statusUrl });
});
```

```ts tab="Worker" group="jobs"
import { Worker } from "bullmq";

export const worker = new Worker(
  "exports",
  async (job) => {
    const { jobId, workspaceId } = job.data;

    // Conditional claim: a redelivered message cannot restart a done job.
    const claimed = await db.query(
      `UPDATE jobs
          SET status = 'running', started_at = now(), attempts = attempts + 1
        WHERE id = $1 AND status = 'queued'
        RETURNING id`,
      [jobId]
    );
    if (!claimed.rowCount) return;

    try {
      // buildExport streams through the query result; it must not buffer 180 MB.
      const file = await buildExport(workspaceId, {
        // Progress is written every few thousand rows, not per row.
        onProgress: (percent: number) => job.updateProgress(percent),
      });

      // Deterministic key: a retry overwrites its own partial artifact.
      const url = await storage.put(`exports/${jobId}.csv`, file);

      await db.query(
        `UPDATE jobs
            SET status = 'completed', progress = 100,
                result_url = $2, finished_at = now()
          WHERE id = $1`,
        [jobId, url]
      );
    } catch (error) {
      await db.query(
        `UPDATE jobs
            SET status = 'failed', error = $2, finished_at = now()
          WHERE id = $1`,
        [jobId, String(error)]
      );
      // Rethrow so the broker applies the retry policy and the failure is visible.
      throw error;
    }
  },
  {
    connection: redis,
    // CPU-bound CSV work: one or two per pod, not per core.
    concurrency: 2,
    // A job longer than this is considered abandoned by the broker.
    lockDuration: 120_000,
  }
);

// Kubernetes sends SIGTERM. Stop accepting, finish in-flight work, then exit.
process.on("SIGTERM", async () => {
  await worker.close();
  await redis.quit();
});
```

```ts tab="Status endpoint" group="jobs"
app.get("/api/jobs/:id", async (request, response) => {
  const { rows } = await db.query(
    `SELECT id, status, progress, result_url, error, created_at, finished_at
       FROM jobs
      WHERE id = $1 AND workspace_id = $2`,
    [request.params.id, request.auth.workspaceId]
  );

  const job = rows[0];
  if (!job) return response.status(404).json({ error: "job_not_found" });

  const active = job.status === "queued" || job.status === "running";

  // Interactions with a status poll must not reach the database every second.
  response.setHeader("Cache-Control", active ? "no-store" : "private, max-age=60");
  if (active) response.setHeader("Retry-After", "5");

  return response.json(job);
});
```

The status endpoint is deliberately dumb and cheap: one indexed lookup, no queue introspection, no aggregation. Do not call the broker's job count from a per-user status route — it turns a cheap poll into a fan-out.

## Status and completion notifications

Offer polling and a push notification, not one or the other. Polling is simple, works through every proxy and corporate firewall, and survives a missed webhook. A webhook or email avoids thousands of pointless requests and is what users actually notice.

- **Polling.** `202` with `Location` and `Retry-After`, then `GET /api/jobs/:id` on the same interval. Cache terminal results; a completed job's response never changes.
- **Server-sent events.** Hold one SSE connection per active browser tab and emit `progress` events; close it when the job reaches a terminal state. Cheap at a few thousand connections, and it removes the polling interval guesswork.
- **Webhook.** Sign the payload with an HMAC over the raw body and a timestamp, retry with backoff for at least 24 hours, and expose a delivery log. Consumers deduplicate on the job id because delivery is at-least-once.
- **Email or in-app notification.** The reliable fallback when the client is a browser tab that has already been closed.

```mermaid title="Completion notification with retries"
sequenceDiagram
  participant W as Worker
  participant D as Job record
  participant H as Tenant webhook
  participant U as User
  W->>D: status completed plus result url
  W->>H: POST signed payload
  H--xW: 503
  W->>D: delivery attempt 1 failed
  W->>H: POST signed payload after backoff
  H-->>W: 200 ok
  W->>D: delivery attempt 2 succeeded
  U->>D: opens export page
```

> [!INFO]
> A webhook delivery is its own job. Enqueue it as a separate `job.webhook` task with its own attempts and backoff instead of calling the tenant's endpoint from inside the export handler. Otherwise a tenant with a dead endpoint consumes export retries, and the export itself is marked failed for a delivery problem that has nothing to do with the file.

## Prevention

- **Make the queue the default for slow routes.** Any endpoint whose p99 approaches the proxy read timeout gets a job record and a `202` before it gets an index.
- **Cap runtime everywhere.** A handler deadline, the broker's lock duration, and a reaper for stale `running` rows. Three mechanisms because there are three ways to hang.
- **Deduplicate at enqueue.** A partial unique index on the active job per workspace stops the double click before it costs a worker slot.
- **Reconcile the gap.** A scheduled scan for stale `queued` rows re-enqueues work that was inserted but never dispatched.
- **Stream artifacts and store URLs.** No handler should hold a whole result set in memory.
- **Drain in the deploy pipeline.** Grace period longer than the longest job, a `SIGTERM` handler that stops accepting, and a pipeline check that refuses a shorter value.
- **Alert on the oldest job.** Queue depth hides a slow drain; the age of the oldest queued job does not.
- **Rehearse mid-job deploys.** Kill a worker during a long job in staging and confirm the retry completes exactly one artifact.

## Production notes

- **Separate queues by work shape.** `exports` (heavy, CPU-bound, concurrency 2), `notifications` (light, I/O-bound, concurrency 50), `webhooks` (external, low concurrency, long backoff). One queue means a 40-minute report blocks every password-reset email behind it.
- **Cap runtime in three places.** A handler-level deadline, the broker's `lockDuration`, and a reaper for rows stuck in `running` longer than the cap. Each catches a different failure: a slow loop, a stalled worker, and a lost worker.
- **Stream artifacts.** Write CSV to object storage through a stream, and store only the URL. A 180 MB buffer per concurrent job is how a 512 MB pod dies.
- **Sign and expire result URLs.** A signed URL with a 24-hour TTL, plus a lifecycle rule that deletes the object after 7 days. Never expose a bucket path that anyone can guess.
- **Drain, do not kill.** `terminationGracePeriodSeconds` must exceed the maximum job runtime, and the worker must stop accepting before it exits. A 30-second grace period against 90-second jobs guarantees lost work on every deploy.
- **Make payloads small and complete.** The job payload carries ids and options, not rows and not the user's session. A 200 KB payload copied into the broker for every attempt is invisible until the queue depth grows.
- **Keep cancellation cooperative.** A `cancelled` flag checked between chunks is honest; a promise you stop awaiting is not, because the database work keeps running.

## Bottlenecks

- **Worker memory.** Buffered results, CSV strings, and large payloads move the bottleneck from the API to the worker without fixing it.
- **Database read throughput.** Ten workers each running a 2.4M-row aggregation is a self-inflicted analytics workload on an OLTP primary. Pre-aggregate or use a read replica.
- **Queue depth and job age.** A queue that drains 40 jobs/min while users create 90 jobs/min is an outage with a lagging indicator. Alert on the age of the oldest job, not on depth alone.
- **Concurrency versus database connections.** Each concurrent job holds a pool connection. `concurrency: 20` across five pods against a 100-connection pool starves the API tier.
- **Status polling.** 50k browsers polling every second is 50k rps of read traffic on a table you thought was small.
- **Object storage write throughput.** Large artifacts from many workers saturate the egress path and slow the downloads that users are waiting on.
- **Broker memory and lock churn.** Long jobs with a short `lockDuration` cause constant lock renewal and, eventually, duplicate execution.
- **The partial unique index.** A hot workspace that repeatedly enqueues and completes exports contends on the same index entry; keep the active window short.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Async job | Frees the request path immediately | Eventual completion and a new failure mode |
| Polling | Simple client, works everywhere | Extra requests and polling lag |
| Webhook | Efficient, near-real-time notification | Delivery reliability and an endpoint to operate |
| SSE | Live progress without polling | A held connection and proxy buffering rules |
| Single queue | Simple to operate | Head-of-line blocking between job types |
| Multiple queues | Isolation and independent scaling | More infrastructure and more dashboards |
| `jobs` table plus broker | Audit trail that survives broker loss | Two writes to keep consistent |
| Broker-only state | No extra table | No history, no reconciliation after a lost message |
| Deterministic job id | Free deduplication of double clicks | Retried enqueue cannot carry new options |
| Long `lockDuration` | Fewer false duplicate runs | Slower detection of a dead worker |
| Buffered artifact | Simplest code | Memory scales with result size |

## Common mistakes

- Enqueuing before inserting the job row, then losing the work when the insert fails.
- Inserting the row and never enqueuing, so the status endpoint reports progress forever.
- Returning `200` with an empty body instead of `202` and a status URL, leaving the client no way to follow the job.
- Making the status endpoint hit the queue for counts, so a cheap poll becomes expensive fan-out.
- Holding the HTTP connection open with a long-lived request instead of an SSE stream or a `202`.
- Running bulk exports and interactive work on the same queue and the same worker pool.
- Building the artifact in memory because "the dataset is only a few hundred megabytes".
- Using a random job id per enqueue, so the client's retry creates a second export.
- Deploying with a grace period shorter than the longest job, then calling the lost work "acceptable".
- Marking a job `failed` on a webhook delivery error that has nothing to do with the job.
- Skipping the conditional claim and letting a redelivered message redo completed work.
- Storing the result file in the job row or on the worker's local disk.

## Metrics to watch

- Job creation rate and queue depth per queue, plus **age of the oldest queued job**.
- Job duration p50, p95, and p99 by type, against the runtime cap.
- `queued` to `running` latency, which is the real wait the user experiences.
- Terminal outcome ratio: completed, failed, dead-lettered, cancelled.
- Retry attempts per job and the share of jobs that needed more than one attempt.
- Rows stuck in `running` longer than the cap — the reaper's own signal.
- Status endpoint rps, p99, and cache hit ratio for terminal jobs.
- Worker RSS and peak heap per job, plus OOM kills in the pod restart count.
- Object storage artifact count, total bytes, and deletion lag against the lifecycle rule.
- Webhook delivery success rate and p95 delivery delay.

## Key takeaways

- Slow work belongs in a background job with a durable record, not in a request that a proxy will cut at 30 seconds.
- Insert the intent first, then enqueue, and run a reconciler for the gap between the two.
- Return `202` with `Location` and `Retry-After`; make the status endpoint one indexed read.
- Claim conditionally and make the handler idempotent, because delivery is at-least-once.
- Bound runtime in the handler, in the broker, and in a reaper; bound memory by streaming artifacts.
- Separate queues by work shape, and drain workers on deploy with a grace period longer than the longest job.
- Alert on the age of the oldest job, not only on queue depth.

## Next

Read [Temporary failures](/topics/temporary-failures) for retrying the work safely, then [Duplicate requests](/topics/duplicate-requests) for the idempotency key that stops a double click from creating a second job.
