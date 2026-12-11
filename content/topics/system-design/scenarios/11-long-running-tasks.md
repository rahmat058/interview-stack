---
title: Long-running tasks
summary: Move slow work out of the request path, expose job status, and notify clients on completion instead of holding connections open.
difficulty: intermediate
topic: long-running-tasks
catalogTracks: [backend-system-design]
tags: [scenario, background-jobs, async, workers, status, webhooks]
objectives:
  - Identify work that should not run synchronously
  - Move it to a background job with durable state
  - Expose job status and completion notifications
  - Handle retries, cancellation, and timeouts
---

## Overview

Some work is inherently slow: exports, video processing, report generation, bulk emails, or third-party reconciliation. Holding an HTTP connection open for minutes wastes resources and fails behind proxies.

## Symptom

Requests time out at the gateway or load balancer. Workers hold memory and connections for long periods. Users retry, creating duplicate jobs. Deploys interrupt in-flight work.

## Diagnose first

```mermaid title="Async task flow"
flowchart LR
  Client[Client] --> API[API]
  API -->|create job| DB[(Job record)]
  API -->|202 + jobId| Client
  DB --> Worker[Worker]
  Worker -->|status updates| DB
  Client -->|poll status| API
  Worker -->|completion webhook| Client
```

## Fix

```ts title="express/exports.service.ts"
export async function requestExport(userId: string) {
  const { rows } = await db.query(
    `INSERT INTO jobs (type, user_id, status) VALUES ('export', $1, 'queued') RETURNING id`,
    [userId]
  );
  await queue.add("export", { jobId: rows[0].id, userId }, { jobId: rows[0].id });
  return { jobId: rows[0].id, statusUrl: `/jobs/${rows[0].id}` };
}

export async function getJob(jobId: string) {
  const { rows } = await db.query(
    `SELECT id, status, progress, result_url, error FROM jobs WHERE id = $1`,
    [jobId]
  );
  return rows[0];
}
```

```ts title="express/export.worker.ts"
new Worker(
  "export",
  async (job) => {
    await jobs.update(job.data.jobId, { status: "running" });
    try {
      const file = await buildExport(job.data.userId);
      const url = await storage.put(`exports/${job.data.jobId}.csv`, file);
      await jobs.update(job.data.jobId, { status: "completed", resultUrl: url });
    } catch (error) {
      await jobs.update(job.data.jobId, { status: "failed", error: String(error) });
      throw error;
    }
  },
  { connection: redis, concurrency: 2 }
);
```

## Status and notification

Offer both polling and a completion notification. Polling is simple and works through proxies; webhooks or email avoid repeated requests. Return `202 Accepted` with a status URL, and make the status endpoint cheap.

## Prevention

- Set a maximum runtime per job and cancel runaway work.
- Store progress for long jobs.
- Use idempotent job ids so retries do not duplicate work.
- Separate queues for slow and fast jobs.
- Make deploys drain workers gracefully.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Async job | Frees request path | Eventual completion |
| Polling | Simple client | Extra requests |
| Webhook | Efficient notification | Delivery reliability |
| Single queue | Simple | Head-of-line blocking |
| Multiple queues | Isolation | More infrastructure |

## Key takeaways

- Slow work belongs in a background job.
- Persist job state and expose a status endpoint.
- Make jobs idempotent and bounded.
- Notify clients instead of holding connections.

## Next

Read [Temporary failures](/topics/temporary-failures) for retrying the work safely.
