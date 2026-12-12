---
title: Data loss risk
summary: How a delete that replicated in 400 ms became a 19-hour outage — why replication is not a backup, how base backups plus WAL archiving produce point-in-time recovery, how to compute RPO and RTO from measured restore throughput, and how to drill it.
difficulty: advanced
topic: data-loss-risk
catalogTracks: [backend-system-design]
tags: [scenario, backup, replication, durability, rpo, rto, disaster-recovery, pitr]
objectives:
  - Distinguish replication, snapshots, and point-in-time recovery
  - Define RPO and RTO per dataset and derive them from measurements
  - Archive WAL, verify backups, and restore to an arbitrary second
  - Store backups where a compromised primary account cannot reach them
  - Run a restore drill that produces a number, not an opinion
---

## Overview

The scenario is `shop.example.com` on 14 March 2026. At 02:10 UTC an engineer ran a cleanup script to remove test orders from the production database before a reporting migration. The predicate depended on a flag that had been backfilled inconsistently, so the `DELETE` matched 183,000 real orders instead of the 900 intended. The cascading foreign keys removed 410,000 `order_items` rows. PostgreSQL streamed the deletes to both replicas within 400 ms, which is exactly what streaming replication is designed to do: it made three copies of the damage.

The team did the right first thing — stop the job, take the replicas out of the read path, and try to restore a copy from before 02:10. That is when the real outage started. The nightly `pg_dump` had completed at 01:00, and restoring it would lose five hours and forty minutes of orders. Point-in-time recovery should have covered the gap, but `pg_stat_archiver.failed_count` had been climbing since 23:40: the archive target was a directory on the database host, and the volume had filled at 23:38. Nobody was alerting on it. The last restorable point was the 01:00 dump, the drill had never been run, and the logical dump restored at 40 MB/s single-threaded — 240 GB took 19 hours instead of the one hour the runbook claimed. Reconciliation against the payment provider's records took another three days.

The interesting failure is not the `DELETE`. It is that the company *had* backups and *had* replication and still failed both of its own targets: an RPO of five minutes became five hours and forty minutes, and an RTO of one hour became nineteen hours. Replication bought availability, not history. The archive was unmonitored. The restore path was unmeasured. A backup that has never been restored is a hypothesis, and this one was wrong.

## Symptom

Data loss risk rarely announces itself. The signals are organisational before they are technical.

| Observation | What it tells you |
| --- | --- |
| A bad migration or delete is visible on replicas within seconds | Replication copies corruption; it does not preserve history |
| `pg_stat_archiver.failed_count` rising, `last_archived_time` stale | WAL archiving is broken, so PITR target range is frozen |
| Backups stored in the same account, region, or disk as the primary | One credential or one region loss removes both copies |
| No record of the last successful *restore* | Restore is untested and unmeasured |
| RPO and RTO undefined or aspirational | Nobody can decide when to stop trying to recover |
| Restore is attempted from a logical dump only | Recovery point is the last dump, and recovery takes hours |
| Backup job success is inferred from the absence of an alert | Silence is not verification |
| No offline or immutable copy | Ransomware or a compromised key deletes the backups too |

The test that separates a real strategy from a hope: name the exact timestamp to which you can currently restore, and the wall-clock time it would take to get there. If both numbers exist and have been produced by a drill in the last quarter, the strategy exists. If either number is a guess, it does not.

## Diagnose

```mermaid title="Durability layers and the restore path"
flowchart LR
  App[Checkout API] --> Primary[(PostgreSQL primary)]
  Primary -->|synchronous commit| SyncReplica[(Replica in second AZ)]
  Primary -->|WAL segments| Archive[(WAL archive bucket)]
  Primary -->|nightly base backup| Base[(Base backup bucket)]
  Archive --> PITR[Restore to any second]
  Base --> PITR
  PITR --> Drill[Monthly restore drill]
  Base --> Vault[(Immutable offsite copy)]
```

```sql
-- Is WAL actually leaving the primary?
SELECT archived_count,
       failed_count,
       last_archived_wal,
       last_archived_time,
       last_failed_wal,
       last_failed_time,
       now() - last_archived_time AS archive_lag
FROM pg_stat_archiver;

-- Replication lag: how much a failover would lose right now.
SELECT client_addr,
       state,
       sent_lsn,
       write_lsn,
       flush_lsn,
       replay_lsn,
       pg_wal_lsn_diff(sent_lsn, replay_lsn) AS replay_bytes
FROM pg_stat_replication;

-- How long would a restore take? Measure bytes and throughput, do not guess.
SELECT pg_size_pretty(pg_database_size(current_database())) AS db_size;
```

```mermaid title="The fourteen-hour gap"
sequenceDiagram
  participant Ops as Operator
  participant DB as Primary
  participant R as Replica
  participant A as WAL archive
  Ops->>DB: DELETE at 02:10
  DB->>R: streamed within 400 ms
  Ops->>A: restore to 02:09
  A-->>Ops: no WAL after 23:38
  Ops->>DB: last base backup 01:00
  Note over Ops,A: RPO degraded to 5 h 40 min
```

Three questions produce the diagnosis:

1. **What is the newest restorable timestamp?** Take the newest successful base backup and the last successfully archived WAL segment. The earlier of the two bounds it.
2. **How long does a restore take?** Throughput from object storage, plus restore write throughput, plus WAL replay rate, plus verification. All four are measurable.
3. **Who can delete the backups?** If the answer is "the same role that runs the application", the backup is one compromised credential away from being gone.

> [!WARNING]
> A replica is not a backup, and a snapshot in the same account is not a backup. Both fail the two scenarios that cause most real loss: logical corruption written by your own application, and credential compromise that deletes everything the credential can reach. Keep at least one copy somewhere the primary credentials cannot touch, with retention that cannot be shortened by a routine role.

## What backups do — and what they do not do

| A backup strategy does | Why you need it |
| --- | --- |
| Preserve history before the damage | Recovery from deletes, bad migrations, and application bugs |
| Restore to an arbitrary second with WAL | Point-in-time recovery, which is the only cure for "the data was fine ten minutes ago" |
| Satisfy retention and audit requirements | Regulatory and contractual obligations |
| Protect against operator error | The most common cause of loss, and the one replication faithfully copies |
| Provide ransomware resistance with immutable storage | Object lock and versioning defeat deletion and encryption attacks |
| Seed staging and test environments | Restores double as a way to test migrations on real data |
| Prove recoverability with drills | A measured RTO instead of a diagram |

| A backup strategy does not do by itself | Use instead |
| --- | --- |
| Keep the service available during a node loss | Replication and failover |
| Give zero data loss | Synchronous commit plus a durable archive; even then, an application bug is not a storage event |
| Fix logical corruption automatically | A restore to a chosen timestamp and a reconciliation plan |
| Preserve data that never existed durably | A durable store: Redis cart loss is a data-loss event if you treat it as a record |
| Stay valid if credentials leak | Immutability, separate accounts, and MFA on the backup plane |
| Restore itself | A drill, a runbook, and an owner |
| Cover the search index, cache, and queues | Rebuild paths, and those rebuild times belong in the RTO |
| Give you the RPO you wrote in a document | `archive_timeout`, WAL archiving, and monitoring |

## How it works

PostgreSQL writes every change to a write-ahead log before the data file is touched. Two mechanisms turn that log into recoverability. A **base backup** copies the data directory as a consistent starting point. **WAL archiving** ships each completed 16 MB segment (or partial segment, after `archive_timeout`) to durable storage. Recovery restores the base backup, points `restore_command` at the archive, and replays WAL forward to a target time, LSN, or transaction id, then promotes.

That gives a clean definition of the recovery point: the newest base backup you have, plus every WAL segment after it. The recoverable range is bounded by the oldest retained base backup at one end and the last successfully archived segment at the other. A logical `pg_dump` has neither property — it is a consistent snapshot with no replay, so its recovery point is exactly the moment the dump started.

RPO math follows from the archive interval. With continuous archiving, RPO is roughly the time to fill one segment plus the archive latency — but only under write load. A quiet database might take twenty minutes to fill 16 MB, which is why `archive_timeout = 60` forces a switch and bounds the exposure. RTO is arithmetic you can do today: restore throughput from object storage, write throughput to the restore volume, WAL replay rate, plus verification and cutover. A 240 GB database at 200 MB/s is twenty minutes of data movement; the same database restored through a single-threaded logical restore at 40 MB/s is 1.7 hours, which is why parallel directory-format restores exist.

## Fix

```bash title="PostgreSQL" tab="PostgreSQL" group="dl-backup" groupTitle="Backups for each database"
# A logical dump is portable and easy to inspect, but it is not a PITR base.
# PITR pairs a physical base backup with the WAL archive:
#   pgbackrest --stanza=shop --type=full backup
# Use directory format for the dump so the restore can run in parallel later.
pg_dump --format=directory --jobs=4 --file=/backup/app-2026-03-15.dir "$DATABASE_URL"

# Ship it off the host, encrypted, into a different account and region.
aws s3 cp --recursive /backup/app-2026-03-15.dir \
  s3://company-backups/postgres/2026-03-15/ --sse aws:kms

# Restore into a clean environment. --jobs requires directory format.
pg_restore --clean --if-exists --jobs=8 \
  --dbname="$RESTORE_DATABASE_URL" /backup/app-2026-03-15.dir
```

```bash title="MongoDB" tab="MongoDB" group="dl-backup"
# --oplog captures a consistent snapshot including the oplog position,
# which is what makes a point-in-time replay possible.
mongodump --uri="$MONGO_URI" --gzip \
  --archive=/backup/app-2026-03-15.archive.gz --oplog

aws s3 cp /backup/app-2026-03-15.archive.gz \
  s3://company-backups/mongo/ --sse aws:kms

# Restore into an isolated namespace and replay the oplog to the target.
mongorestore --uri="$RESTORE_MONGO_URI" --gzip \
  --archive=/backup/app-2026-03-15.archive.gz \
  --oplogReplay --nsFrom='shop.*' --nsTo='shop_restore.*'

# The oplog is a capped collection: its window is your worst-case RPO.
mongosh "$MONGO_URI" --eval 'db.getSiblingDB("local").oplog.rs.stats().maxSize'
```

```conf title="postgresql.conf — archive the WAL" tab="WAL archiving" group="dl-pitr" groupTitle="Point-in-time recovery setup"
wal_level = replica
archive_mode = on

# pgBackRest pushes each segment to object storage. Never archive to the same
# volume as the data directory: a full disk silently stops your RPO clock.
archive_command = 'pgbackrest --stanza=shop archive-push %p'

# Force a segment switch even on a quiet database, so RPO has a ceiling.
archive_timeout = 60

wal_compression = on
max_wal_senders = 10
```

```conf title="restore target — stop at the last good second" tab="PITR restore" group="dl-pitr"
# PostgreSQL 12 and later read recovery settings from postgresql.conf;
# create a recovery.signal file in the data directory to enter recovery.
restore_command = 'pgbackrest --stanza=shop archive-get %f "%p"'

# Nine seconds before the destructive statement. Always restore past the damage,
# never to "now", and verify before promoting.
recovery_target_time = '2026-03-14 02:09:51+00'
recovery_target_inclusive = off
recovery_target_action = 'promote'

# Stop replay if the timeline is ambiguous rather than guessing.
recovery_target_timeline = 'latest'
```

```bash title="Restore drill" tab="Drill" group="dl-drill" groupTitle="Proving the restore works"
#!/usr/bin/env bash
set -euo pipefail

# Monthly: restore the newest backup into an isolated account, on a clock.
START=$(date +%s)

pg_restore --clean --if-exists --jobs=8 \
  --dbname="$RESTORE_DATABASE_URL" /backup/latest/

psql "$RESTORE_DATABASE_URL" -c "ANALYZE;" -f verify/invariants.sql

END=$(date +%s)
echo "restore_seconds=$((END - START)) drill=$(date -I)" >> drills.log

# Alert if the measured duration crosses the RTO, before the real incident does.
```

```sql title="verify/invariants.sql" tab="Verification" group="dl-drill"
-- Row counts for the tables that matter, not every table.
SELECT 'orders' AS table_name, count(*) FROM orders
UNION ALL
SELECT 'order_items', count(*) FROM order_items
UNION ALL
SELECT 'payments', count(*) FROM payments;

-- Money must reconcile: every order total equals the sum of its items.
SELECT count(*) AS mismatched_orders
FROM orders o
WHERE o.total_minor <> coalesce(
  (SELECT sum(oi.unit_price_minor * oi.quantity)
     FROM order_items oi
    WHERE oi.order_id = o.id), 0
);

-- Confirm the restored cluster is a standalone primary, not still in recovery.
SELECT pg_is_in_recovery();
```

> [!INFO]
> RPO and RTO must be written per dataset, because "the database" is not one recovery target. Orders and payments justify synchronous commit and a one-minute archive interval. Carts in Redis can lose a day. The search index is rebuildable from the source and its reindex duration belongs in the RTO, not in the RPO.

| Dataset | RPO target | RTO target | Mechanism |
| --- | --- | --- | --- |
| Orders and payments | Under 1 minute | 1 hour | Synchronous replica in a second AZ, WAL archiving each segment, `archive_timeout 60` |
| Product catalog | 15 minutes | 2 hours | Base backup plus WAL; restore into a new cluster and cut over |
| Search index | Not applicable, rebuildable | 4 hours | Full reindex from the catalog behind an alias swap |
| Carts in Redis | 24 hours, loss accepted | 15 minutes | RDB snapshot to object storage |
| Analytics events | 1 hour | 8 hours | Daily export plus archived WAL from the replica |

## Retention and verification

- Retain daily, weekly, and monthly backups, with the monthly set in a separate account.
- Verify checksums on archive and on restore; a truncated dump that restores "successfully" is worse than a missing one.
- Track the last successful backup *and* the last successful restore, as timestamps, not booleans.
- Alert when a backup job fails, is overdue, or when `archive_lag` exceeds a few minutes.
- Keep one offline or immutable copy for ransomware scenarios: object lock, versioning, and a retention policy that a routine role cannot shorten.
- Store backup credentials separately from application credentials; the application role must not be able to delete backups.
- Re-verify restores after schema changes, major version upgrades, and changes to the backup tool.

## Production notes

- **Archive to storage, not to the database host.** The incident's root cause was an `archive_command` writing to a local path that filled. That failure is silent by construction.
- **Monitor `pg_stat_archiver` on every primary and every replica that archives.** `failed_count`, `last_failed_wal`, and `archive_lag` are three cheap queries that would have caught this nine hours earlier.
- **Bound the RPO with `archive_timeout`.** Low-traffic nights are exactly when a segment takes longest to fill.
- **Keep the restore off the production account.** A restore into the same account shares the blast radius; a separate account with its own keys is the point.
- **Test the runbook, not just the tool.** Whoever is on call at 02:10 needs a document that says which cluster to restore, which timestamp to pick, who approves the cutover, and how to notify support.
- **Rebuild the derived stores.** After a restore, the search index, caches, and materialized views are stale or missing; their rebuild time is part of the RTO and their rebuild order is part of the runbook.
- **Handle deletion requests against backups.** A user erasure request that ignores backups is a compliance gap; the standard answer is a documented retention window plus a replay-and-redact procedure.

## Bottlenecks

- **WAL archive bandwidth and latency.** A busy primary can generate hundreds of megabytes per minute; a slow archive target becomes an ever-growing RPO.
- **Base backup duration.** The backup competes with production I/O, and a long backup stretches the window in which a failure means redoing it.
- **Fork and copy-on-write memory.** A base backup forks the postmaster; a large shared buffer set makes the fork and copy-on-write noticeable.
- **Restore throughput.** Object storage download, disk write, and decompression are sequential and usually the dominant RTO term.
- **WAL replay.** Replay is single-threaded and applies changes in order; a long gap replays at whatever rate the disk allows.
- **Single-threaded logical restore.** `pg_restore` without `--jobs` on a non-directory dump is the reason the 19-hour restore happened.
- **Verification time.** Checksums, row counts, and reconciliation queries add real wall-clock minutes to every drill and every real recovery.
- **Object storage request rates and lifecycle rules.** Many small WAL objects plus an aggressive lifecycle policy is a self-inflicted data loss.
- **Oplog window for MongoDB.** A capped collection means PITR is only possible back to the oldest oplog entry.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Frequent snapshots | Low RPO | Storage and production I/O |
| Continuous WAL archiving | Restore to any second | Operational complexity and a target to monitor |
| Synchronous commit | Near-zero data loss on failover | Write latency bound by the second replica |
| Logical dumps | Portable, inspectable, selective | Slow restore, coarse RPO, no PITR |
| Cross-region backups | Survives region loss | Egress cost and restore latency |
| Long retention | Historical recovery | Storage cost and lifecycle management |
| Immutable backups | Ransomware resistance | Deletion needs a process, not a command |
| Frequent drills | Measured RTO and real confidence | Scheduled engineering time |

## Common mistakes

- Treating streaming replication as a backup and discovering that every replica has the deletion.
- Archiving WAL to the database host's own disk, where a full volume stops the archive silently.
- Never alerting on `pg_stat_archiver.failed_count` or `archive_lag`.
- Backups in the same cloud account and region as the primary, with the same credentials.
- Never running a restore, so the first restore is the incident.
- Restoring a single-threaded logical dump for a multi-hundred-gigabyte database and calling the resulting duration the RTO.
- Leaving `archive_timeout` unset, so the RPO depends on write volume.
- Assuming the search index and caches will be there after a restore.
- Setting a retention policy that a routine role — or an object lifecycle rule — can shorten.
- Restoring to "now" instead of to a timestamp before the damage, then replaying the bad statement again.
- Forgetting roles, ownership, extensions, and sequences in a logical-only strategy.
- Storing backup credentials in the same secret manager path as application credentials.
- Writing an RPO in a design document that no measurement supports.

## Metrics to watch

- **Archive health:** `failed_count`, `last_failed_wal`, `last_archived_time`, and `archive_lag` per cluster. Alert within minutes, not hours.
- **Restorable range:** oldest base backup plus newest archived WAL, expressed as "you can restore to this second". Alert when the window shrinks.
- **Backup freshness:** hours since the last successful base backup and last successful WAL archive.
- **Restore drill duration:** measured seconds per drill, trended against RTO, plus the last successful restore date.
- **Replication lag:** `replay_lsn` versus `sent_lsn` in bytes and in seconds; a large gap is both a failover risk and an RPO risk.
- **WAL generation rate:** gigabytes per hour, compared with archive capacity and retention budget.
- **Backup size versus database size:** divergence means bloat, missing tables, or a silently partial dump.
- **Checksum and verification failures:** any nonzero count is an incident.
- **Restore throughput:** megabytes per second during drills, which is the number that determines RTO.
- **MongoDB oplog window:** hours of replay available from the oplog.

## Prevention

- Write the RPO and RTO per dataset, and derive each from a mechanism rather than a wish.
- Alert on archive failures, stale backups, and shrinking restorable range.
- Run a restore drill every month into an isolated account, on a timer, with the verification queries and the duration logged.
- Keep at least one immutable copy outside the production account's blast radius.
- Put database migrations behind a review that includes a rollback or restore plan, and require a backup checkpoint before destructive changes.
- Rehearse a full disaster recovery, not a single table restore: new cluster, restore, rebuild derived stores, cut over DNS, notify support.
- Recompute the RTO whenever the database size, restore tooling, or storage tier changes.

## Key takeaways

- Replication protects availability; backups protect history. A delete replicates in milliseconds.
- The recoverable range is the newest base backup plus every WAL segment archived after it.
- RPO is bounded by `archive_timeout` and archive health; RTO is bounded by measured restore throughput.
- A backup you cannot restore within your RTO is a partial backup.
- Keep one copy where the primary's credentials cannot delete it.
- Restore to just before the damage, verify invariants, then promote.
- Derived stores — search, caches, materialized views — have rebuild times that belong in the recovery plan.

## Next

Read [Production issues](/topics/production-issues) for detecting problems before they become data loss, then [Single point of failure](/topics/single-point-of-failure) for the availability half of durability.
