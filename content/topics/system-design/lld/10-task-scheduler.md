---
title: Design a task scheduler
summary: Job model, priority queues and timing wheels, worker leasing, retries, idempotency, and Express plus NestJS implementations with PostgreSQL and MongoDB.
difficulty: advanced
topic: design-a-task-scheduler
catalogTracks: [backend-system-design]
tags: [system-design, lld, scheduler, queues, workers, express, nestjs, postgresql, mongodb]
objectives:
  - Model one-off and recurring jobs
  - Schedule jobs with a priority queue or timing wheel
  - Lease work to workers without double execution
  - Persist jobs and execution history
---

## Overview

A task scheduler accepts jobs, runs them at or after a time, retries failures, and tracks execution history. The low-level design focuses on job state, leasing, and idempotency. The distributed version adds partitioning and leader election.

## Requirements

- Schedule one-off and recurring jobs.
- Support priority and delay.
- Run jobs on workers with concurrency limits.
- Retry failures with backoff.
- Prevent duplicate execution.
- List, pause, cancel, and inspect jobs.

## Core entities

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

## Scheduling strategy

- **Priority queue** — a min-heap keyed by `(runAt, priority)`. Simple and accurate for in-memory scheduling.
- **Timing wheel** — buckets jobs by time slot. Efficient for many timers, but coarse resolution.
- **Database polling** — workers claim due jobs with `FOR UPDATE SKIP LOCKED`. Durable and simple for a first version.

```mermaid title="Job lifecycle"
stateDiagram-v2
  [*] --> pending
  pending --> leased: worker claims
  leased --> completed: success
  leased --> retrying: failure
  retrying --> pending: backoff elapsed
  retrying --> dead: max attempts
  leased --> pending: lease expired
```

## Express implementation

```ts title="express/scheduler/scheduler.service.ts"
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

## NestJS implementation

```ts title="nestjs/scheduler/scheduler.service.ts"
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

## PostgreSQL persistence

```sql title="postgres/scheduler.sql"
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
```

The partial indexes keep the poll and lease-recovery queries small. A lease expiry sweeper returns abandoned jobs to `pending`.

## MongoDB persistence

```ts title="mongo/job.model.ts"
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

MongoDB can store jobs and execution history. Use `findOneAndUpdate` with a status filter to claim a job atomically; run multiple schedulers only when you have a reliable lease.

## Leasing and idempotency

- A worker receives a lease with an expiry. If it crashes, the lease expires and another worker can claim the job.
- The job handler must be idempotent; at-least-once execution is the realistic guarantee.
- Use a deterministic job id and a unique execution record to avoid double side effects.
- Pause and cancel are state transitions, not deletes.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| DB polling | Durable and simple | Polling latency |
| In-memory heap | Very low latency | Lost on restart |
| Timing wheel | Scales many timers | Coarse resolution |
| Leases | Recover from crashes | Duplicate execution risk |
| Priority queue | Fair ordering | Starvation without aging |

## Common mistakes

- Marking a job complete before the side effect commits.
- No lease, so a crashed worker leaves jobs stuck.
- Retrying non-idempotent handlers.
- Polling without a partial index.
- Deleting cancelled jobs and losing the audit trail.

## Key takeaways

- Store jobs durably and claim them atomically.
- Leases recover from worker crashes; handlers must be idempotent.
- Use partial indexes for due and leased jobs.
- Retry with backoff and a dead-letter state.

## Next

You have covered all twenty LLD and HLD designs. Return to the [system design solutions](/system-design) or the [guided lesson hub](/topics).
