---
title: Design a task scheduler
summary: A platform running 4 million jobs a day — job and execution models, a database claim queue with SKIP LOCKED, leases with heartbeats, idempotent handlers, jittered retries and dead letters, recurring-job materialization, priority aging, Express plus NestJS implementations, and the metrics that expose stuck and duplicated work.
difficulty: advanced
topic: design-a-task-scheduler
catalogTracks: [backend-system-design]
tags: [system-design, lld, scheduler, queues, workers, leases, idempotency, retries, express, nestjs, postgresql, mongodb]
objectives:
  - Model one-off and recurring jobs
  - Schedule jobs with a priority queue or timing wheel
  - Lease work to workers without double execution
  - Make handlers idempotent under at-least-once execution
  - Recover abandoned jobs without manual intervention
  - Persist jobs and execution history
---

## Overview

A task scheduler accepts jobs, runs them at or after a time, retries failures, and tracks execution history. The low-level design focuses on job state, leasing, and idempotency. The distributed version adds partitioning and leader election.

The production example in this lesson is a platform scheduler at `jobs.platform.example.com`. It runs about 4.2 million jobs a day: payment retries every few minutes, nightly invoice generation, weekly report builds, webhook redelivery, cache warmups, and image transcodes. Sixty workers across three availability zones pull from one PostgreSQL table. Job runtimes range from 20 ms to 40 minutes, so a single fixed lease is not enough, and long jobs are exactly where lease bugs surface.

> [!WARNING]
> The invoice job ran twice for 2,300 customers. The worker had taken a 60-second lease, the job took 9 minutes, and nothing renewed the lease. A second worker reclaimed the job at 60 seconds and started the same run while the first worker was still inside the payment loop. The `complete` update from the first worker arrived later and overwrote the status, so the duplicate was invisible in the job table and only showed up in Stripe. This lesson fixes it in three places: a heartbeat that renews the lease, a deterministic attempt key that makes the handler's side effect idempotent, and a `complete` that only applies to the current lease owner.

> [!INFO]
> "Exactly once" is not on the menu. Any scheduler built on a lease gives at-least-once execution, because a worker can always finish its work and then fail to report it. Design for it: idempotent handlers, deterministic keys, and a reconciliation query that can prove what happened.

## What this design does — and what it does not do

| The design does | Why it belongs here |
| --- | --- |
| A durable job row with `run_at` and priority | Restartability and ordering are the product |
| An atomic claim with `SKIP LOCKED` | Many workers, one job, no coordination service |
| Leases with a heartbeat | A crashed or paused worker must not hold a job forever |
| Attempts, backoff, and a dead state | Failures must converge, not loop |
| An execution record | Audit, duplicate detection, and support |
| Idempotent handlers keyed by job and attempt | At-least-once execution is the honest guarantee |
| Recurring jobs materialised per slot | One instance per scheduled time, even with several schedulers |
| Cancellation as state, not deletion | History and audit survive |
| Priority with aging | High priority wins, low priority does not starve |

| The design does not do by itself | Use instead |
| --- | --- |
| Guaranteed exactly-once side effects | Idempotency keys inside the handler and the downstream service |
| Sub-second scheduling precision | An in-memory timer or a dedicated timer service |
| Workflow orchestration with branches and compensation | A durable workflow engine |
| Job fan-out and result aggregation | A queue with batch semantics or a workflow engine |
| Clock-accurate cron in every time zone | A timezone-aware cron library plus stored tz per schedule |
| Leadership and sharding across regions | A coordination service or a partitioned claim |
| Payloads above a few kilobytes | Object storage with a reference in the job row |
| Rate limiting against a downstream provider | A token bucket per provider, not a worker concurrency limit |

## How it works

A job is a row with a name, a payload, a due time, a priority, and a state. Everything else is bookkeeping around the claim.

- **`run_at`** — when the job may run. A future `run_at` is a delay; a past one is ready now.
- **`priority`** — higher runs first among due jobs.
- **`status`** — `pending`, `leased`, `retrying`, `completed`, `dead`, `cancelled`.
- **lease** — `worker_id` plus `lease_expires_at`. The worker owns the job until the lease runs out, and a heartbeat extends it.
- **attempts** — incremented at claim, so a worker that crashes mid-run still consumes an attempt.

```mermaid title="Scheduler model"
classDiagram
  class Job {
    +id
    +name
    +payload
    +runAt
    +priority
    +status
    +attempts
  }
  class Lease {
    +jobId
    +workerId
    +expiresAt
  }
  class Scheduler {
    +enqueue(job)
    +poll(workerId)
    +complete(jobId)
    +fail(jobId, error)
  }
  class Worker {
    +id
    +concurrency
    +run(job)
  }
  Scheduler --> Job
  Scheduler --> Lease
  Worker --> Scheduler
```

```mermaid title="Job lifecycle"
stateDiagram-v2
  [*] --> pending
  pending --> leased: worker claims
  leased --> completed: success
  leased --> retrying: failure
  retrying --> pending: backoff elapsed
  retrying --> dead: max attempts
  leased --> pending: lease expired
  pending --> cancelled: user cancels
  leased --> leased: heartbeat renews
```

```mermaid title="Claim, heartbeat, reclaim"
sequenceDiagram
  participant W1 as Worker A
  participant D as PostgreSQL
  participant W2 as Worker B
  W1->>D: claim with SKIP LOCKED
  D-->>W1: job and 60 second lease
  loop every 20 seconds
    W1->>D: heartbeat extends the lease
  end
  Note over W1: Worker pauses or dies
  W2->>D: sweep finds an expired lease
  D-->>W2: job returned to pending
  W2->>D: claim the same job
  Note over W1,W2: Two runs may overlap so the handler must be idempotent
```

The heartbeat is the part most designs skip, and it is the difference between a lease that protects a job and a lease that manufactures a duplicate. A heartbeat that returns zero rows means the lease is gone: the worker must stop at the next checkpoint and let the new owner finish.

## Requirements

- Schedule one-off and recurring jobs.
- Support priority and delay.
- Run jobs on workers with concurrency limits.
- Retry failures with backoff.
- Prevent duplicate execution.
- List, pause, cancel, and inspect jobs.
- Recover jobs whose worker died.
- Keep an execution history.

## Scheduling strategy

- **Priority queue** — a min-heap keyed by `(runAt, priority)`. Simple and accurate for in-memory scheduling.
- **Timing wheel** — buckets jobs by time slot. Efficient for many timers, but coarse resolution.
- **Database polling** — workers claim due jobs with `FOR UPDATE SKIP LOCKED`. Durable and simple for a first version.

The database poll is the right default because it needs no extra infrastructure and it survives a full restart of every process. Its cost is a query per claim; at 4 million jobs a day that is about 50 claims per second, which is nothing for PostgreSQL if the due index is partial and the batch is small.

## Enqueue and claim

```ts tab="Express service" group="scheduler-queue" groupTitle="Enqueue, claim, complete, and fail in both frameworks"
import { Pool } from "pg";

export class SchedulerService {
  constructor(private readonly db: Pool) {}

  async enqueue(input: EnqueueJob) {
    const { rows } = await this.db.query(
      `INSERT INTO jobs (name, payload, run_at, priority, max_attempts)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [input.name, input.payload, input.runAt, input.priority ?? 0, input.maxAttempts ?? 5]
    );
    return rows[0];
  }

  async poll(workerId: string, leaseSeconds = 60) {
    // One statement does the claim: the subquery picks a due job and locks it,
    // the UPDATE stamps ownership and bumps attempts. A second worker's
    // SELECT SKIP LOCKED steps over the locked row instead of waiting.
    const { rows } = await this.db.query(
      `UPDATE jobs
          SET status = 'leased', worker_id = $1, attempts = attempts + 1,
              lease_expires_at = now() + ($2 || ' seconds')::interval
        WHERE id = (
          SELECT id FROM jobs
           WHERE status = 'pending' AND run_at <= now()
           ORDER BY priority DESC, run_at ASC
           FOR UPDATE SKIP LOCKED
           LIMIT 1
        )
        RETURNING id, name, payload, attempts`,
      [workerId, leaseSeconds]
    );
    return rows[0] ?? null;
  }

  async complete(jobId: string) {
    await this.db.query(
      `UPDATE jobs SET status = 'completed', completed_at = now() WHERE id = $1`,
      [jobId]
    );
  }

  async fail(jobId: string, error: string) {
    await this.db.query(
      `UPDATE jobs
          SET status = CASE WHEN attempts >= max_attempts THEN 'dead' ELSE 'retrying' END,
              last_error = $2,
              run_at = now() + (interval '1 second' * power(2, attempts))
        WHERE id = $1`,
      [jobId, error]
    );
  }
}
```

```ts tab="NestJS service" group="scheduler-queue"
import { Inject, Injectable } from "@nestjs/common";
import { Pool } from "pg";
import { PG_POOL } from "../database/pg.provider";

@Injectable()
export class SchedulerService {
  constructor(@Inject(PG_POOL) private readonly db: Pool) {}

  async enqueue(input: EnqueueJob) {
    const { rows } = await this.db.query(
      `INSERT INTO jobs (name, payload, run_at, priority, max_attempts)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [input.name, input.payload, input.runAt, input.priority ?? 0, input.maxAttempts ?? 5]
    );
    return rows[0];
  }

  async poll(workerId: string) {
    const { rows } = await this.db.query(
      `UPDATE jobs SET status = 'leased', worker_id = $1, attempts = attempts + 1,
              lease_expires_at = now() + interval '60 seconds'
        WHERE id = (
          SELECT id FROM jobs WHERE status = 'pending' AND run_at <= now()
           ORDER BY priority DESC, run_at ASC FOR UPDATE SKIP LOCKED LIMIT 1
        ) RETURNING id, name, payload`,
      [workerId]
    );
    return rows[0] ?? null;
  }
}
```

`complete` above has a real bug, and it is the same one that hid the double invoice: it completes the job by id, whoever owns it. The version in the reliability section adds `AND worker_id = $2 AND status = 'leased'` and treats a zero-row result as "my lease was taken, do not touch the state".

## Persistence

```sql tab="PostgreSQL" group="scheduler-store" groupTitle="Jobs, executions, and recurring schedules"
CREATE TABLE jobs (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name             TEXT NOT NULL,
  payload          JSONB NOT NULL DEFAULT '{}',
  run_at           TIMESTAMPTZ NOT NULL,
  priority         INTEGER NOT NULL DEFAULT 0,
  status           TEXT NOT NULL DEFAULT 'pending'
                     CHECK (status IN ('pending', 'leased', 'retrying', 'completed', 'dead', 'cancelled')),
  attempts         INTEGER NOT NULL DEFAULT 0,
  max_attempts     INTEGER NOT NULL DEFAULT 5,
  worker_id        TEXT,
  lease_expires_at TIMESTAMPTZ,
  last_error       TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at     TIMESTAMPTZ
);

CREATE INDEX jobs_due_idx ON jobs (priority DESC, run_at ASC)
  WHERE status IN ('pending', 'retrying');

CREATE INDEX jobs_lease_idx ON jobs (lease_expires_at)
  WHERE status = 'leased';

-- One row per run. The unique key is what makes a duplicate run detectable and
-- a side effect repeatable without a second charge.
CREATE TABLE job_executions (
  id          BIGSERIAL PRIMARY KEY,
  job_id      UUID NOT NULL REFERENCES jobs (id) ON DELETE CASCADE,
  attempt_key TEXT NOT NULL,
  worker_id   TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'running'
                CHECK (status IN ('running', 'succeeded', 'failed')),
  started_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ,
  error       TEXT,
  UNIQUE (job_id, attempt_key)
);

-- Recurring definitions. Instances are materialised rows in jobs, so the
-- executor never needs to reason about cron expressions.
CREATE TABLE schedules (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name       TEXT NOT NULL,
  cron       TEXT NOT NULL,
  timezone   TEXT NOT NULL DEFAULT 'UTC',
  job_name   TEXT NOT NULL,
  payload    JSONB NOT NULL DEFAULT '{}',
  next_run_at TIMESTAMPTZ NOT NULL,
  enabled    BOOLEAN NOT NULL DEFAULT true
);

ALTER TABLE jobs ADD COLUMN schedule_id UUID REFERENCES schedules (id);
ALTER TABLE jobs ADD COLUMN scheduled_for TIMESTAMPTZ;

-- The idempotency anchor for recurring work: one job per schedule per slot,
-- even when two materialisers fire at the same instant.
CREATE UNIQUE INDEX jobs_schedule_slot_idx
  ON jobs (schedule_id, scheduled_for)
  WHERE schedule_id IS NOT NULL;
```

```ts tab="MongoDB" group="scheduler-store"
import { Schema, model } from "mongoose";

const JobSchema = new Schema(
  {
    name: { type: String, required: true, index: true },
    payload: { type: Schema.Types.Mixed },
    runAt: { type: Date, required: true, index: true },
    priority: { type: Number, default: 0 },
    status: { type: String, default: "pending", index: true },
    attempts: { type: Number, default: 0 },
    maxAttempts: { type: Number, default: 5 },
    workerId: String,
    leaseExpiresAt: Date,
    lastError: String,
  },
  { timestamps: true }
);

JobSchema.index({ status: 1, runAt: 1, priority: -1 });

export const Job = model("Job", JobSchema);
```

The partial indexes keep the poll and lease-recovery queries small: the claim never scans completed or dead rows, and the lease sweeper never scans pending ones. MongoDB can store jobs and execution history. Use `findOneAndUpdate` with a status filter to claim a job atomically; run multiple schedulers only when you have a reliable lease.

Recurring jobs deserve their own note. Do not store a cron expression on the job and mutate one row forever — you lose history and two materialisers will race. Keep the definition in `schedules`, compute `next_run_at`, and insert a normal job row with `ON CONFLICT (schedule_id, scheduled_for) DO NOTHING`. The unique index makes the materialisation idempotent, so two replicas that both fire at 00:00 produce exactly one job per slot:

```sql
INSERT INTO jobs (name, payload, run_at, schedule_id, scheduled_for)
SELECT s.job_name, s.payload, s.next_run_at, s.id, s.next_run_at
  FROM schedules s
 WHERE s.enabled AND s.next_run_at <= now()
ON CONFLICT (schedule_id, scheduled_for) DO NOTHING
RETURNING id;
```

Then advance `schedules.next_run_at` in the same transaction, so a crash after the insert does not materialise the same slot twice.

## Leases, idempotency, and recovery

```ts tab="Heartbeat and reclaim" group="scheduler-reliability" groupTitle="Surviving a paused worker, a duplicate run, and a starved priority"
import { Pool } from "pg";

/**
 * A long job renews its lease. The status and worker predicates matter: if the
 * lease was reclaimed, rowCount is zero and the worker must stop, because
 * somebody else is now running the same job.
 */
export async function heartbeat(
  db: Pool,
  jobId: string,
  workerId: string,
  leaseSeconds = 60
) {
  const { rowCount } = await db.query(
    `UPDATE jobs
        SET lease_expires_at = now() + make_interval(secs => $3)
      WHERE id = $1 AND worker_id = $2 AND status = 'leased'`,
    [jobId, workerId, leaseSeconds]
  );
  return rowCount === 1;
}

/**
 * The sweeper returns abandoned jobs. It is cheap because jobs_lease_idx is
 * partial on status = 'leased'. attempts was already incremented at claim, so a
 * job that kills its worker on every attempt still runs out of retries.
 */
export async function reclaimExpiredLeases(db: Pool, limit = 500) {
  const { rows } = await db.query(
    `WITH expired AS (
       SELECT id FROM jobs
        WHERE status = 'leased' AND lease_expires_at < now()
        ORDER BY lease_expires_at
        FOR UPDATE SKIP LOCKED
        LIMIT $1
     )
     UPDATE jobs j
        SET status = CASE WHEN attempts >= max_attempts THEN 'dead' ELSE 'pending' END,
            worker_id = NULL,
            lease_expires_at = NULL,
            last_error = 'lease_expired'
       FROM expired
      WHERE j.id = expired.id
      RETURNING j.id, j.status`,
    [limit]
  );
  return rows;
}
```

```ts tab="Idempotent execution" group="scheduler-reliability"
import { Pool } from "pg";

/**
 * The execution row is the idempotency anchor. Insert it first: if the key
 * already exists, this run is a duplicate and must not repeat the side effect.
 */
export async function runJobAttempt<T>(
  db: Pool,
  jobId: string,
  workerId: string,
  attemptKey: string,
  work: () => Promise<T>
) {
  const claim = await db.query(
    `INSERT INTO job_executions (job_id, attempt_key, worker_id)
     VALUES ($1, $2, $3) ON CONFLICT (job_id, attempt_key) DO NOTHING
     RETURNING id`,
    [jobId, attemptKey, workerId]
  );
  if (!claim.rows[0]) return { ran: false as const };

  try {
    // Side effect first. The job row is updated only after the work exists,
    // so a crash between the two leaves the job leasable and the execution
    // row 'running' for the reconciler to inspect.
    const result = await work();
    await db.query(
      `UPDATE job_executions SET status = 'succeeded', finished_at = now() WHERE id = $1`,
      [claim.rows[0].id]
    );
    await db.query(
      `UPDATE jobs SET status = 'completed', completed_at = now()
        WHERE id = $1 AND worker_id = $2 AND status = 'leased'`,
      [jobId, workerId]
    );
    return { ran: true as const, result };
  } catch (error) {
    await db.query(
      `UPDATE job_executions SET status = 'failed', finished_at = now(), error = $2
        WHERE id = $1`,
      [claim.rows[0].id, (error as Error).message]
    );
    await db.query(
      `UPDATE jobs
          SET status = CASE WHEN attempts >= max_attempts THEN 'dead' ELSE 'retrying' END,
              last_error = $2,
              worker_id = NULL,
              lease_expires_at = NULL,
              run_at = now() + make_interval(
                secs => LEAST(power(2, attempts) * (0.5 + random() * 0.5), 900)
              )
        WHERE id = $1 AND worker_id = $3 AND status = 'leased'`,
      [jobId, (error as Error).message, workerId]
    );
    throw error;
  }
}
```

```ts tab="Priority with aging" group="scheduler-reliability"
/**
 * Plain `ORDER BY priority DESC, run_at ASC` starves low-priority work: on a
 * busy queue a priority-0 job never reaches the front. Effective priority grows
 * by one point per minute of waiting, so everything eventually runs while high
 * priority still wins among jobs of similar age.
 */
const CLAIM_AGED = `
  UPDATE jobs
     SET status = 'leased', worker_id = $1, attempts = attempts + 1,
         lease_expires_at = now() + ($2 || ' seconds')::interval
   WHERE id = (
     SELECT id FROM jobs
      WHERE status = 'pending' AND run_at <= now()
      ORDER BY priority
             + floor(extract(epoch FROM (now() - run_at)) / 60)
             DESC,
             run_at ASC
      FOR UPDATE SKIP LOCKED
      LIMIT 1
   )
   RETURNING id, name, payload, attempts
`;
```

```ts tab="Tests" group="scheduler-reliability"
import test from "node:test";
import assert from "node:assert/strict";
import { Pool } from "pg";
import { SchedulerService } from "../express/scheduler/scheduler.service";
import { heartbeat, reclaimExpiredLeases, runJobAttempt } from "../express/scheduler/lease";

const db = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
const scheduler = new SchedulerService(db);

// Each test truncates jobs and seeds exactly one due job, so the assertions can
// talk about "the" claimed job without guessing which row came back.

test("a claimed job is not claimable by another worker", async () => {
  const job = await scheduler.enqueue({ name: "report", payload: {}, runAt: new Date(0), priority: 0 });
  const first = await scheduler.poll("worker-1");
  const second = await scheduler.poll("worker-2");
  assert.equal(first?.id, job.id);
  assert.equal(second, null);
});

test("a future run at is not claimed early", async () => {
  await scheduler.enqueue({
    name: "delayed",
    payload: {},
    runAt: new Date(Date.now() + 60_000),
    priority: 0,
  });
  assert.equal(await scheduler.poll("worker-1"), null);
});

test("an expired lease makes the job claimable again", async () => {
  const job = await scheduler.poll("worker-1");
  await db.query(
    `UPDATE jobs SET lease_expires_at = now() - interval '1 second' WHERE id = $1`,
    [job!.id]
  );

  const reclaimed = await reclaimExpiredLeases(db);
  assert.deepEqual(reclaimed.map((row) => row.id), [job!.id]);

  const again = await scheduler.poll("worker-2");
  assert.equal(again?.id, job!.id);
  assert.equal(again?.attempts, (job!.attempts as number) + 1);
});

test("a heartbeat from a reclaimed lease is refused", async () => {
  const job = await scheduler.poll("worker-1");
  await db.query(
    `UPDATE jobs SET status = 'pending', worker_id = NULL WHERE id = $1`,
    [job!.id]
  );
  assert.equal(await heartbeat(db, job!.id, "worker-1"), false);
});

test("a duplicate attempt key does not repeat the side effect", async () => {
  let calls = 0;
  const work = async () => {
    calls += 1;
    return "done";
  };

  const first = await runJobAttempt(db, "job-1", "worker-1", "job-1:attempt-1", work);
  const second = await runJobAttempt(db, "job-1", "worker-2", "job-1:attempt-1", work);

  assert.deepEqual(first, { ran: true, result: "done" });
  assert.deepEqual(second, { ran: false });
  assert.equal(calls, 1);
});

test("a job that exhausts its attempts becomes dead", async () => {
  await db.query(
    `UPDATE jobs SET attempts = max_attempts - 1 WHERE id = 'job-2'`
  );
  await assert.rejects(() =>
    runJobAttempt(db, "job-2", "worker-1", "job-2:attempt-1", async () => {
      throw new Error("downstream_500");
    })
  );
  const { rows } = await db.query(`SELECT status FROM jobs WHERE id = 'job-2'`);
  assert.equal(rows[0].status, "dead");
});
```

## Leasing and idempotency

- A worker receives a lease with an expiry. If it crashes, the lease expires and another worker can claim the job.
- The job handler must be idempotent; at-least-once execution is the realistic guarantee.
- Use a deterministic job id and a unique execution record to avoid double side effects.
- Pause and cancel are state transitions, not deletes.
- Renew the lease while work is running, and stop when the renewal fails.
- Derive the attempt key from the job id and the attempt number, not from a random UUID, or a duplicate run looks like a new attempt.
- Complete the job only after the side effect commits, and only if this worker still owns the lease.

## Production notes

- **Lease shorter than the health check.** Pick a lease of 60 seconds, a heartbeat every 20 seconds, and an alert when a `leased` row has fewer than 15 seconds left with no heartbeat. A lease longer than the process lifetime is not a lease.
- **Concurrency per worker and per queue.** A worker should run maybe 10 jobs at once, not 500. Cap concurrency per job name too: a thousand `transcode` jobs at once will saturate CPU and the object storage credentials.
- **Jitter the enqueue time.** Cron-style schedules that enqueue 50,000 report jobs at 00:00 create a stampede. Spread the actual `run_at` by a few minutes per job.
- **Timeouts inside the job.** The scheduler cannot kill a handler that hangs; the handler must have its own timeout and abort signal. A job without a timeout is a lease that expires forever.
- **Payload size.** Keep payloads under a few kilobytes. A 1 MB payload makes the due index heavy and the claim query slow. Store large inputs in object storage and put the reference in the payload.
- **Sweeper cadence.** Run the reclaim sweeper every few seconds with a small batch. A minute-long cadence turns every worker crash into a minute of idle capacity.
- **Cancellation.** `cancelled` is applied to `pending` rows directly and to `leased` rows as a flag the worker checks between checkpoints. Deleting the row loses the audit trail and can orphan executions.

## Bottlenecks

- **Due-index contention.** Every worker claims from the same partial index. Keep the batch at one row per claim, the index partial, and the poll interval short; a claim that takes longer than the interval means too many workers.
- **Poll overhead.** Polling every 100 ms from 60 workers is 600 queries per second of mostly empty results. Batch claims or back off when a poll returns nothing.
- **Long-running jobs.** A 40-minute job that holds a lease is a job that needs a heartbeat, a checkpoint, and an idempotent resume path. Without them, every retry restarts from zero and duplicates work.
- **Execution-table growth.** `job_executions` grows with attempts, not jobs. Partition by month and archive.
- **Priority inversion.** One queue for every job name means a burst of low-value jobs delays a payment retry. Separate queues per job class with their own priority and concurrency.
- **Lease sweeper lag.** If reclaim runs rarely, workers sit idle while abandoned jobs hold leases and dashboards look healthy because nothing is failing.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| DB polling | Durable and simple | Polling latency |
| In-memory heap | Very low latency | Lost on restart |
| Timing wheel | Scales many timers | Coarse resolution |
| Leases | Recover from crashes | Duplicate execution risk |
| Priority queue | Fair ordering | Starvation without aging |
| Long lease | Fewer duplicates | Slow recovery after a crash |
| Short lease | Fast recovery | Heartbeat traffic and more duplicates |
| One shared queue | Simple operations | One hot job class delays everything |
| Execution table | Audit and dedupe | More writes per run |
| Materialised recurring jobs | Idempotent per slot | More rows than a single cron row |

## Common mistakes

- Marking a job complete before the side effect commits.
- No lease, so a crashed worker leaves jobs stuck.
- Retrying non-idempotent handlers.
- Polling without a partial index.
- Deleting cancelled jobs and losing the audit trail.
- A fixed lease with no heartbeat, then wondering why the nightly job ran twice.
- Completing a job by id without checking the worker still owns the lease.
- Random attempt keys, so a duplicate run inserts a new execution row instead of colliding.
- Running the recurring-job materialiser on two replicas without a unique slot key.
- Payloads large enough to make the claim query the slowest query in the system.
- No per-job-name concurrency cap, so one burst starves the worker pool.

## Metrics to watch

| Metric | Why it matters | Alert threshold |
| --- | --- | --- |
| Claim latency p99 | Index size, lock waits, pool saturation | above 50 ms |
| Due backlog and oldest due job age | The queue is not keeping up | older than 2 minutes |
| Jobs in `leased` past their lease | Sweeper broken or workers paused | anything above zero |
| Run duration p50 and p99 per job name | Runtime drift and timeouts | p99 above the job budget |
| Attempts per job | Retry storms and poison payloads | p95 above 3 |
| `dead` rate per job name | Real failures versus a bad deploy | above 1 percent |
| Duplicate execution rate | Lease or idempotency bugs | above 0.01 percent |
| Heartbeat failures | Reclaimed leases and paused workers | anything above zero |
| Worker concurrency utilisation | Idle capacity or overload | below 50 percent with a backlog |

Verification before a release: a test that claims a job twice and asserts the second claim is empty, a test that expires a lease and asserts a second worker takes over with `attempts` incremented, a test that reuses an attempt key and asserts the side effect ran once, and a replay of one day of jobs to confirm the number of executions equals the number of completed jobs plus dead ones.

## Key takeaways

- Store jobs durably and claim them atomically.
- Leases recover from worker crashes; handlers must be idempotent.
- Use partial indexes for due and leased jobs.
- Retry with backoff and a dead-letter state.
- Renew the lease while the job runs, and stop when the renewal fails.
- Complete a job only after the side effect, and only as the current lease owner.
- Materialise recurring jobs per slot so two schedulers cannot double-fire.

## Next

You have covered all twenty LLD and HLD designs. Return to the [system design solutions](/system-design) or the [guided lesson hub](/topics).
