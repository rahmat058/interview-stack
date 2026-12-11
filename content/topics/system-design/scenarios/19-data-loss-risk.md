---
title: Data loss risk
summary: Combine backups, replication, point-in-time recovery, and restore drills so the recovery point and recovery time are measured, not assumed.
difficulty: advanced
topic: data-loss-risk
catalogTracks: [backend-system-design]
tags: [scenario, backup, replication, durability, rpo, rto, disaster-recovery]
objectives:
  - Distinguish replication from backup
  - Define RPO and RTO for each dataset
  - Use point-in-time recovery and offsite storage
  - Test restores instead of trusting them
---

## Overview

Replication protects availability, not history. If a bad migration or a malicious delete hits the primary, the change replicates too. Backups preserve a recoverable copy; point-in-time recovery lets you restore to a moment before the damage.

## Symptom

A restore has never been tested. Backups live on the same disk or region as the primary. There is no record of the last successful restore. RPO and RTO are undefined.

## Diagnose first

```mermaid title="Durability layers"
flowchart LR
  Primary[(Primary)] --> Replica[(Replica)]
  Primary --> Snapshot[Snapshot]
  Snapshot --> Offsite[(Offsite storage)]
  Primary --> WAL[Write-ahead log]
  WAL --> PITR[Point-in-time recovery]
```

## Fix

- Take automated snapshots on a schedule.
- Archive write-ahead logs for point-in-time recovery.
- Store backups in a separate account and region.
- Encrypt backups and restrict restore permissions.
- Define RPO (how much data you can lose) and RTO (how long recovery may take).
- Run restore drills on a schedule.

```bash title="backup/restore.sh"
pg_dump --format=custom --file=/backup/app-$(date +%F).dump "$DATABASE_URL"
aws s3 cp /backup/app-$(date +%F).dump s3://company-backups/postgres/ --sse aws:kms

# Restore into a clean environment.
pg_restore --clean --if-exists --dbname="$RESTORE_DATABASE_URL" app-2026-05-01.dump
```

```sql title="sql/pitr.sql"
-- PostgreSQL point-in-time recovery is configured through recovery settings.
-- Restore the base backup, then replay WAL to a target timestamp.
recovery_target_time = '2026-05-01 10:15:00+00'
```

## Retention and verification

- Retain daily, weekly, and monthly backups.
- Verify checksums and restore a sample regularly.
- Track the last successful backup and last successful restore.
- Alert when a backup job fails or is overdue.
- Keep an offline copy for ransomware scenarios.

## Prevention

- Treat restore as a production runbook with an owner.
- Test recovery after schema changes.
- Separate backup credentials from application credentials.
- Document which datasets have stricter RPO.
- Rehearse a full disaster recovery, not only a single table.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Frequent snapshots | Low RPO | Storage and IO |
| WAL archiving | Point-in-time recovery | Operational complexity |
| Cross-region backups | Survives region loss | Egress cost |
| Long retention | Historical recovery | Storage cost |
| Immutable backups | Ransomware resistance | Limited deletion flexibility |

## Key takeaways

- Replication is not a backup.
- Define RPO and RTO per dataset.
- Use snapshots plus point-in-time recovery.
- Test restores; an unverified backup is a hope.

## Next

Read [Production issues](/topics/production-issues) for detecting problems before they become data loss.
