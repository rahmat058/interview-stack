---
title: Linux fundamentals and command-line operations
summary: Filesystem navigation, permissions and ACLs, processes and signals, pipes, package managers, environment variables, shell scripting, cron, SSH, systemd units, journald, and the disk and memory checks that turn a 3am failed-service page into a diagnosis.
difficulty: intermediate
catalogTracks: [software-engineering-core]
tags: [linux, bash, shell, permissions, processes, systemd, ssh, journald, logrotate, operations]
objectives:
  - Navigate and manipulate the filesystem confidently
  - Read and change permissions, ownership, umask, and ACLs
  - Inspect and manage processes, signals, and services
  - Diagnose a failing unit from journald, exit codes, and resource limits
  - Automate routine work with scripts and cron
---

## Overview

At 03:04, eight hosts page at once: `shop-api.service` is in a `failed` state. The alert has no detail, so the first ten minutes go to guessing. The actual sequence, once someone runs three commands, is mundane:

- `systemctl status shop-api` shows exit code `1` and a restart counter of 5 — the unit has been crash-looping since 02:58.
- `journalctl -u shop-api -n 50` shows `EACCES: permission denied, open '/var/log/shop/app.log'`. A deploy changed the log directory ownership to `root:root`, and the service runs as `app`.
- `df -h /var` shows 100 % usage on two of the eight hosts, because log rotation was added to the unit's docs but never to the host configuration.

Three separate failures with three separate layers: a permission bug in the deploy, a configuration that was never applied, and a disk that filled because retention was infinite. All three are visible in under a minute if you know where to look, and all three are invisible if you only read the alert.

This lesson is the fluency that turns that page into a fix: the filesystem layout, the permission model including ACLs and umask, processes and signals, systemd's lifecycle and hardening options, journald and log rotation, and the CLI-versus-configuration pairing that keeps a hand-run fix from being lost at the next boot.

## What Linux tooling gives you — and what it does not do

| Capability | What it buys | Production use |
| --- | --- | --- |
| Filesystem hierarchy | A predictable place for each artefact | `/etc` config, `/var` state, `/srv` app code |
| Users, groups, permission bits | Least-privilege access | A service user that owns only its own files |
| ACLs and umask | Fine-grained access without `777` | A deploy user that can read but not write |
| Processes and signals | Control a running program | `SIGTERM` for graceful shutdown |
| Pipes and redirection | Compose small tools | Log analysis without a special tool |
| systemd units | Supervised, restarting services | Node APIs, workers, timers |
| journald and logrotate | Bounded, queryable logs | Retention that does not fill the disk |
| SSH and keys | Remote administration | Deploys and incident access |
| cron and timers | Scheduled work | Backups, cleanup, certificate renewal |

| What it does not do | Use instead |
| --- | --- |
| Make a bad deploy safe | CI checks, canaries, and rollback |
| Replace configuration management | Ansible, Terraform, or a container image |
| Keep secrets out of a shell history by itself | A secret manager and a locked-down env file |
| Give you observability | Metrics, structured logs, and alerts |
| Isolate a noisy process by default | cgroups, containers, and resource limits |
| Recover deleted files | Backups and version control |
| Solve a full disk | Retention, rotation, and a size alert |
| Make a shell script idempotent | Explicit checks and `set -euo pipefail` |

> [!INFO]
> Exit codes are the contract between a process and its supervisor. `0` is success, `1` is a general error, `2` is usually a usage error, `126` means "found but not executable", `127` means "not found", and `128 + n` means the process died from signal `n` — so `137` is `SIGKILL`, usually the OOM killer or a timeout. Reading the code narrows the search faster than reading the stack trace.

## How it works

### Filesystem layout

| Path | Purpose |
| --- | --- |
| `/` | Root |
| `/etc` | Configuration |
| `/var` | Variable data and logs |
| `/home` | User home directories |
| `/usr` | Installed programs and libraries |
| `/tmp` | Temporary files |
| `/proc` | Kernel and process information |

Two more paths matter in production: `/srv` for application code and `/run` for runtime state such as sockets and pid files. `/tmp` may be `tmpfs` (RAM) or cleaned on boot, so never put durable state there.

### Permissions and ownership

The kernel checks the owner bits first, then the group bits, then the other bits — it never combines them.

```mermaid title="Permission check"
flowchart TD
  Request[File access] --> User{Owner?}
  User -->|yes| OwnerBits[Use owner bits]
  User -->|no| Group{In group?}
  Group -->|yes| GroupBits[Use group bits]
  Group -->|no| OtherBits[Use other bits]
  OwnerBits --> Decision[Allow or deny]
  GroupBits --> Decision
  OtherBits --> Decision
```

`rwx` maps to read (4), write (2), execute (1). `chmod 755 file` gives the owner `rwx` and everyone else `r-x`. `chown user:group file` changes ownership.

```bash title="Permissions"
chmod 640 app.log
chmod +x deploy.sh
chown app:app app.log
```

Directory execute permission means "can traverse"; without it, you cannot access files inside even if the file bits allow it.

Three details that catch experienced engineers:

- **`chmod` masks with umask on create, not after.** A `umask 027` in the service environment means new files are `640` and new directories `750` even when the process asks for more.
- **`chmod 777` fixes the symptom and removes the security model.** If a process cannot write its own directory, fix ownership — not the mode.
- **ACLs are additive.** `setfacl -m u:deploy:rx /srv/app` grants access the mode bits do not describe; `getfacl` is how you discover why access works when the bits say it should not.

### Processes, signals, and resources

A process has a PID, a parent, an owner, a state (`R`, `S`, `D`, `Z`), a nice value, and a set of resource limits. The `D` state — uninterruptible sleep, usually disk I/O — is the one that ignores `SIGKILL` until the I/O completes.

| Signal | Number | Behaviour |
| --- | --- | --- |
| `SIGTERM` | 15 | Asks the process to shut down cleanly |
| `SIGINT` | 2 | Ctrl-C; same intent, interactive |
| `SIGHUP` | 1 | Often reload configuration |
| `SIGKILL` | 9 | Cannot be caught or ignored |
| `SIGQUIT` | 3 | Core dump and terminate |

Use `SIGTERM` first and give the process time to finish in-flight work; `SIGKILL` loses data and leaves sockets and lock files behind. A graceful shutdown for an HTTP service means: stop accepting new connections, finish in-flight requests, close the pool, exit `0` — which is why the unit needs `TimeoutStopSec` longer than the slowest request.

### systemd unit lifecycle

```mermaid title="systemd unit lifecycle"
flowchart LR
  Inactive[inactive] -->|start| Activating[activating]
  Activating -->|started| Active[active]
  Activating -->|failure| Failed[failed]
  Active -->|stop| Deactivating[deactivating]
  Deactivating --> Inactive
  Failed -->|restart policy| Activating
  Active -->|crash| Failed
```

`systemctl enable` sets the service to start at boot; `status` shows the last exit and recent logs. `journalctl -u` reads the service journal.

The restart policy is where most crash loops come from. `Restart=on-failure` with `RestartSec=5` is sane; without `StartLimitBurst`, a fast crash loops forever and floods the journal. With it, the unit lands in `failed` and stays there, which is the honest signal.

> [!WARNING]
> `ProtectSystem=strict` mounts `/usr`, `/boot`, and `/etc` read-only, and `ProtectHome=true` hides `/home`, `/root`, and `/run/user`. A service that writes anywhere outside its `ReadWritePaths` starts failing with `EACCES` or `EROFS` only after hardening is enabled, and the journal usually shows it as a generic permission error. Add the write paths before the hardening flags, then verify with `systemd-analyze security shop-api`.

### Logs, journald, and disk pressure

systemd captures stdout and stderr into the journal by default. The journal is persistent only if `/var/log/journal` exists; otherwise it lives in `/run` and disappears on reboot — a common reason "the logs from last night" are gone.

Logs fill disks in two ways: a log file that grows without rotation, and a journal with no `SystemMaxUse` cap. Both are configuration problems, and both are invisible until `df` says 100 %, at which point writes fail and services crash for reasons unrelated to their own code.

### Pipes and redirection

```bash title="Search and pipelines"
grep -R "ERROR" /var/log/app
find . -name "*.log" -mtime -1
ps aux | grep node
cat access.log | awk '{print $1}' | sort | uniq -c | sort -nr | head
```

`>` overwrites, `>>` appends, `2>` redirects stderr, and `|` sends stdout to the next command. `grep -v` excludes, `grep -i` ignores case, and `-n` prints line numbers.

The pipeline above is the single most useful operational one-liner: top talkers from an access log. `awk '{print $1}'` takes the client IP, `sort | uniq -c` counts occurrences, and `sort -nr | head` shows the top ten.

## Implementation

Each group below pairs the command you run during an incident with the configuration that makes the fix survive a reboot.

```bash tab="CLI" group="service" groupTitle="Running and supervising a service"
# What is the unit doing, and why did it last exit?
systemctl status shop-api --no-pager
systemctl show shop-api -p ActiveState -p SubState -p ExecMainStatus -p NRestarts

# Recent logs, newest last, without a pager.
journalctl -u shop-api -n 100 --no-pager
journalctl -u shop-api --since '03:00' --until '03:10' -o short-precise
journalctl -u shop-api -p err -b

# Restart and confirm it stayed up.
systemctl restart shop-api
sleep 1; systemctl is-active shop-api

# Enable at boot, and re-read unit files after editing them.
systemctl enable shop-api
systemctl daemon-reload
systemctl list-units --failed
```

```ini tab="Config" group="service"
# /etc/systemd/system/shop-api.service
[Unit]
Description=Shop API
After=network-online.target postgresql.service
Wants=network-online.target
StartLimitIntervalSec=60
StartLimitBurst=5

[Service]
Type=simple
User=app
Group=app
WorkingDirectory=/srv/app
EnvironmentFile=/etc/shop/api.env
ExecStart=/usr/bin/node /srv/app/dist/main.js

# Restart floods are worse than downtime: bound them.
Restart=on-failure
RestartSec=5

# Graceful shutdown: SIGTERM, then wait, then SIGKILL.
KillSignal=SIGTERM
TimeoutStopSec=20

LimitNOFILE=65535
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true
ReadWritePaths=/var/lib/shop /var/log/shop

StandardOutput=journal
StandardError=journal
SyslogIdentifier=shop-api

[Install]
WantedBy=multi-user.target
```

```bash tab="CLI" group="ownership" groupTitle="Fixing ownership without opening the world"
# Why is access denied? Look at the effective mode and owner.
namei -l /var/log/shop/app.log
stat -c '%A %U:%G %n' /var/log/shop/app.log
getfacl /var/log/shop/app.log 2>/dev/null

# The fix: the service user owns its own state directory.
chown -R app:app /var/log/shop /var/lib/shop
chmod 750 /var/log/shop /var/lib/shop
find /srv/app -type f -name '*.sh' -exec chmod 750 {} +

# Grant a deploy user read access without changing the directory mode.
setfacl -R -m u:deploy:r-x /srv/app
umask 027
```

```conf tab="Config" group="ownership"
# /etc/tmpfiles.d/shop.conf
# Recreates directories with the right owner and mode on every boot,
# so a hand-run chown is not lost at the next restart.
d /var/lib/shop 0750 app app -
d /var/log/shop 0750 app app -

# /etc/sudoers.d/deploy  (always edit with: visudo -f /etc/sudoers.d/deploy)
deploy ALL=(root) NOPASSWD: /bin/systemctl restart shop-api, \
                            /bin/systemctl status shop-api
```

```bash tab="CLI" group="logs" groupTitle="Disk pressure and log retention"
# Where did the disk go? Directory first, then files.
df -h
du -xh --max-depth=1 /var | sort -h | tail
du -ah /var/log | sort -h | tail -n 20

# What is holding a deleted file open and preventing space from being freed?
lsof +L1 2>/dev/null | head

# Trim the journal to a bounded size instead of deleting files by hand.
journalctl --disk-usage
journalctl --vacuum-size=1G
journalctl --vacuum-time=14d

# Follow a log without starving the shell.
tail -n 200 -f /var/log/shop/app.log
```

```conf tab="Config" group="logs"
# /etc/logrotate.d/shop
/var/log/shop/*.log {
    daily
    rotate 14
    compress
    delaycompress
    missingok
    notifempty
    copytruncate
    create 0640 app app
    sharedscripts
    postrotate
        systemctl kill -s HUP shop-api >/dev/null 2>&1 || true
    endscript
}

# /etc/systemd/journald.conf
[Journal]
Storage=persistent
SystemMaxUse=2G
SystemKeepFree=1G
MaxRetentionSec=30day
```

`copytruncate` avoids a reopen but can lose lines written during the copy; if the app reopens its log on `SIGHUP`, drop `copytruncate` and let the `postrotate` script signal it instead.

## Production notes

- **One unit per process.** Do not run a shell script that forks three daemons; systemd supervises one main process unless you tell it otherwise.
- **Put configuration in the unit or an env file**, not in a shell profile. `EnvironmentFile` is the supported path, and it can be mode `0600` owned by the service user.
- **Harden by default.** `NoNewPrivileges`, `ProtectSystem=strict`, `ProtectHome`, `PrivateTmp`, and an explicit `ReadWritePaths` turn a compromised app into a much smaller incident.
- **Bound every restart and every log.** `StartLimitBurst`, `SystemMaxUse`, and logrotate retention are not optional on a host that must stay up.
- **Keep `/var` on its own volume** where possible, so a log flood does not take out the OS.
- **Use SSH keys, not passwords**, disable password auth on public hosts, and keep private keys out of repositories.
- **Test the recovery path**: stop the service, corrupt a file, fill a disk in staging, and confirm the runbook works before you need it at 03:00.
- **Record the fix in configuration.** If a `chown` made the page stop, a `tmpfiles.d` entry keeps it stopped.

## Bottlenecks

- **Disk inodes and space.** `df -i` can be full while `df -h` looks fine — millions of tiny files.
- **File descriptor limits.** `LimitNOFILE` and `ulimit -n` cap connections; the symptom is `EMFILE`.
- **Process and thread limits.** `TasksMax` and `nproc` limits turn into fork failures under load.
- **Memory pressure and the OOM killer.** `dmesg -T | grep -i 'killed process'` names the victim.
- **I/O wait.** High `%wa` in `top` means the disk is the bottleneck even when CPU looks idle.
- **Single-threaded scripts.** A `for` loop over 100,000 files spawning a process each is minutes of syscall overhead.
- **Journal size.** An unbounded journal fills `/var` and takes down unrelated services.
- **Blocking on a `D` state.** NFS or a failing disk makes processes unkillable until the I/O completes.
- **Log volume.** Debug logging left on in production can outgrow the disk in hours.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| Permission bits | Simple and fast | No per-user granularity |
| ACLs | Fine-grained access | Harder to audit, easy to forget |
| `chmod 777` | Fixes access immediately | Removes the security model |
| `SIGKILL` | Guaranteed termination | Data loss and orphaned resources |
| `SIGTERM` with a timeout | Clean shutdown | Slower restarts |
| systemd hardening | Smaller blast radius | More debugging for legitimate paths |
| Persistent journal | Logs survive reboot | Disk usage |
| `copytruncate` in logrotate | No app support needed | Can drop lines during rotation |
| SSH access for deploys | Fast and direct | Unreproducible state |
| Configuration-managed hosts | Reproducible | Up-front tooling cost |

## Common mistakes

- Running `rm -rf` without checking the path.
- Using `chmod 777` instead of fixing ownership.
- Killing with `-9` before trying a graceful stop.
- Putting secrets in shell history or environment files committed to Git.
- Forgetting that `cron` has a minimal environment.
- Editing a unit file and forgetting `systemctl daemon-reload`.
- Assuming `systemctl restart` succeeded without checking `is-active`.
- Leaving `Restart=always` with no `StartLimitBurst`, so a crash loop runs forever.
- Deleting journal files with `rm` instead of `journalctl --vacuum-*`.
- Running a production process as `root` because permissions were annoying.
- Trusting `df -h` while inodes are exhausted.

## Metrics to watch

- Disk usage and inode usage per mount, with alerts at 80 % and 90 %.
- Memory available, swap in/out, and OOM kills per host.
- Load average normalized by CPU count, and `%iowait`.
- Service state, restart count, and `NRestarts` per unit.
- File descriptor and thread usage against their limits.
- Journal and log directory size against the configured cap.
- Certificate and key expiry for anything served from the host.
- Failed units (`systemctl list-units --failed`) and their last exit codes.

## Key takeaways

- Know the filesystem layout and the daily file commands.
- Permissions are owner/group/other plus read/write/execute.
- Use pipes and redirection to compose small tools.
- `systemctl` and `journalctl` are the first stop for a failing service.
- Exit codes and `128 + signal` narrow a failure faster than a stack trace.
- Put the fix in configuration — a unit file, `tmpfiles.d`, or logrotate — or it will not survive the next reboot.

## Next

Read [Git workflow](/topics/git-workflow) for version control, then [Linux commands for full-stack developers](/topics/linux-command-line) for a command reference.
