---
title: Linux command-line toolkit for full-stack developers
summary: The commands you use every day and the ones you reach for at 3 a.m. — files, search, processes, ports, disk and inodes, permissions, packages, systemd, logs, SSH, scripting safety, and the signals that tell you what a saturated host is waiting on.
difficulty: beginner
catalogTracks: [full-stack-toolkit]
tags: [linux, bash, commands, processes, logs, systemd, ssh, disk, incident-response]
objectives:
  - Navigate and inspect a server without a GUI
  - Find files, text, processes, and open ports under time pressure
  - Read logs and manage services with systemd and journalctl
  - Tell disk, inode, CPU, memory, and file-descriptor pressure apart
  - Avoid destructive or insecure commands, and know what they would have done
---

## Overview

This is the command-line toolkit you reach for during development and incident response: locate a file, search a log, check a process, free disk space, and restart a service.

The scenario is a single application host for `shop.example.com` running Nginx, four Node processes under systemd, PostgreSQL and Redis on the same private network. At 03:14 the alert fires: 5xx above 5 percent for eight minutes. You SSH in to a machine where the deploy succeeded at 02:40, nothing "obviously" changed, and every second you spend on the wrong command costs another minute of failed checkouts.

The whole incident resolution is six commands: `systemctl status app` shows the unit flapping, `df -h` shows `/var` at 100 percent, `du -sh /var/log/*` names the culprit, `journalctl -u app --since "20 min ago"` shows repeated write failures to a debug log, `lsof +L1` reveals a deleted file still held open by the process, and a restart with the log level fixed releases the space. Without the right commands, the same incident takes an hour of `top` and guessing.

## What the shell does — and what it does not do

The shell is a process launcher and a text pipeline. It is excellent at composing small tools over files, pipes, and exit codes. It has no safety net.

| The shell does | Why it matters |
| --- | --- |
| Parse a command line and expand variables and globs | What you type is not what the program receives |
| `fork` and `exec` a program from `PATH` | Every command is a child process with its own exit status |
| Connect processes with pipes and redirects | Small tools compose into one pipeline |
| Report success through exit codes and `$?` | Automation depends on these, not on printed text |
| Manage signals: `SIGTERM`, `SIGINT`, `SIGHUP` | Graceful shutdown and reload |
| Enforce a permission model of user, group, and mode | Least privilege is configured here |
| Run jobs in the background and in a job table | Long tasks survive a single foreground command |
| Preserve history and environment | Convenience and, sometimes, leaked secrets |

| The shell does not do by itself | Use instead |
| --- | --- |
| Keep a service running after exit or reboot | systemd, a supervisor, or a container runtime |
| Rotate logs | `logrotate`, or the journal's own retention |
| Block a dangerous command | Careful quoting, `set -u`, and a change process |
| Provide an audit trail | `sudo` logging, `auditd`, or a bastion host |
| Tell you what a saturated host is waiting on | `vmstat`, `iostat`, `sar`, and the cgroup limits |
| Protect secrets typed on the command line | A secret manager; arguments are visible in `ps` |
| Clean up after a failed script | `trap` handlers with `set -euo pipefail` |
| Restart a crashed Node process | systemd `Restart=`, or the orchestrator |

> [!INFO]
> Everything you type is expanded before the program runs. `rm -rf $BUILD_DIR/` with `BUILD_DIR` unset becomes `rm -rf /`, because `set -u` is not on by default. The same expansion is why quoting matters: without quotes, a path containing a space becomes two arguments, and a glob in a filename becomes a list of files.

## How it works

The pipeline is the unit of work. The shell splits the line into words, expands variables and globs, starts one process per command, and connects their file descriptors: stdout of the left one to stdin of the right one. Each process writes its status into `$?` when it exits, and with `pipefail` a pipeline reports the first failure instead of only the last command's status.

```mermaid title="Which command do I need"
flowchart TD
  Need[What do you need] --> File{Find a file}
  File -->|yes| Find[find or glob]
  File -->|no| Text{Find text}
  Text -->|yes| Grep[grep or rg]
  Text -->|no| Proc{Find a process}
  Proc -->|yes| Ps[ps, top, pgrep]
  Proc -->|no| Port{Find a port}
  Port -->|yes| Net[ss or lsof]
  Port -->|no| Disk{Disk issue}
  Disk -->|yes| Usage[df, du]
  Disk -->|no| Service{Service issue}
  Service -->|yes| System[systemctl, journalctl]
```

During an incident the same tools are used in a fixed order, because most "the server is slow" reports are one resource being exhausted and everything else queueing behind it:

```mermaid title="Incident triage order on a saturated host"
flowchart TD
  Alert[Page from the 5xx alert] --> Up{Is the app listening}
  Up -->|no| Restart[Read systemctl status and the exit code]
  Up -->|yes| Disk{Is the disk or the inode table full}
  Disk -->|yes| Space[Find the large file or the leaked log]
  Disk -->|no| CpuP{Is CPU saturated}
  CpuP -->|yes| Top[Top processes, load, and steal time]
  CpuP -->|no| Mem{Is memory exhausted}
  Mem -->|yes| Oom[Check dmesg for the OOM killer]
  Mem -->|no| Depend[Check upstream latency and database wait]
  Space --> Verify[Verify the fix with the same command you diagnosed with]
  Top --> Verify
  Oom --> Verify
  Depend --> Verify
  Restart --> Verify
```

The permission model is the other thing worth knowing cold. Every file has an owner, a group, and a mode; directories need execute permission to be entered and read permission to be listed. Processes run as a user, and that user's permissions are the ceiling for everything the process does — which is why running Node as `root` turns a template bug into a host compromise.

## Daily commands versus incident commands

The same tool, two different questions. Daily work asks "where is it"; an incident asks "what changed and what is exhausted".

```bash tab="Daily commands" group="files" groupTitle="Files and search: daily versus incident"
pwd
ls -la
cd /srv/app
mkdir -p logs
touch logs/app.log
cp config.example.json config.json
mv config.json config.bak.json
rm config.bak.json
rm -r dist
cat package.json
less /var/log/app/current.log
head -n 50 app.log
tail -n 100 app.log
tail -f app.log

grep -R "ECONNREFUSED" /var/log/app
grep -n "timeout" app.log
grep -vi "healthcheck" app.log
find . -name "*.ts" -not -path "*/node_modules/*"
find /var/log -type f -mtime -1
```

```bash tab="Incident commands" group="files"
# What changed on disk since the deploy at 02:40
find /srv/app -mmin -60 -type f

# Rotated and compressed logs are still searchable
zgrep -h "ECONNREFUSED" /var/log/app/*.gz | tail -n 20

# A zero-length file means the writer failed, not that the app logged nothing
find /var/log/app -type f -size 0 -mmin -60
```

`ls -la` shows hidden files and permissions. `less` is safer than `cat` for large files. `tail -f` follows a live log. `grep -R` searches recursively, `-n` prints line numbers, `-v` inverts, and `-i` ignores case. `rg` is a faster grep when installed.

```bash tab="Daily commands" group="processes" groupTitle="Processes, ports, and disk: daily versus incident"
ps aux | grep node
top
pgrep -af node
kill 1234
kill -15 1234
kill -9 1234
ss -tulpn
lsof -i :3000
df -h
du -sh /var/log/*
free -h
```

```bash tab="Incident commands" group="processes"
# Who is actually burning the CPU, with start time to spot a restart loop
ps -eo pid,ppid,pcpu,pmem,etime,cmd --sort=-pcpu | head -n 15

# Space versus inodes: a full inode table also returns ENOSPC
df -h
df -i

# Which process really owns the port, and how many sockets are open
ss -ltnp | grep ':3000'
ss -s

# Did the kernel kill something
dmesg -T | grep -i -E 'oom|killed process'
```

Try `SIGTERM` (`-15`) before `SIGKILL` (`-9`). `ss -tulpn` shows listening TCP/UDP ports. `df -h` shows filesystem usage; `du -sh` shows directory size. `SIGTERM` gives the process a chance to drain connections and close its database pool; `SIGKILL` cannot be caught, so a Node process killed with `-9` drops in-flight requests and leaves a lock or a half-written file behind.

```bash tab="Daily commands" group="logs" groupTitle="Logs and services: daily versus incident"
sudo apt update
sudo apt install postgresql
sudo apt remove postgresql
systemctl status app
systemctl restart app
systemctl enable app
journalctl -u app -n 200 --no-pager
journalctl -u app -f
```

```bash tab="Incident commands" group="logs"
# Warnings and errors since the deploy, without the normal chatter
journalctl -u app --since "20 min ago" -p warning --no-pager

# Why did it exit: exit code, signal, and restart timing
systemctl status app --no-pager
journalctl -u app -n 50 -o short-precise --no-pager

# A deleted file that a process still holds open keeps the space
lsof +L1
```

`systemctl enable` starts the service at boot. `journalctl -u` reads its logs; `-f` follows them. Read `systemctl status` carefully: `Active: failed` plus an `exit code` or a `signal` tells you whether the process crashed, was killed, or refused to start, and `Main PID` changing repeatedly means a restart loop.

> [!WARNING]
> `kill -9`, `rm -rf`, and `systemctl restart` are all irreversible in the wrong context. A `SIGKILL` loses in-flight requests and can leave a database lock behind; `rm -rf` on an expanded empty variable empties a directory tree; a restart during a migration can leave a partially applied schema. Prefer `SIGTERM` and `systemctl reload`, and always run `systemctl status` before you restart so you keep the evidence.

## Permissions

```bash title="Permissions"
chmod 644 config.json
chmod 755 deploy.sh
chown app:app config.json
ls -l config.json
```

`644` is `rw-r--r--`; `755` is `rwxr-xr-x`. Avoid `777`. Directory execute permission is required to enter a directory.

The mode is read as three groups of three bits: owner, group, other. `rwx` is `7`, `rw-` is `6`, `r--` is `4`. Practical defaults for a web application: configuration with secrets `600` and owned by the service user, static assets `644`, directories `755`, and deploy scripts `755`. Never `777` — it makes a file writable by any process on the host, which converts a compromised low-privilege process into a persistence mechanism.

`sudo` elevation should be for one command, not an entire interactive session, and `sudo -l` shows what the account may actually do. A service account that never logs in should have `nologin` as its shell and no sudo rights at all.

## SSH and transfers

```bash title="Remote work"
ssh user@host
ssh -i ~/.ssh/id_ed25519 user@host
scp ./dist.tar.gz user@host:/tmp/
ssh user@host "systemctl status app"
```

Use key-based authentication. Do not copy private keys to servers; generate a new key pair when needed.

Two habits worth adding: run `sha256sum dist.tar.gz` on both ends when a transfer matters, and keep the SSH session alive through a load balancer with `ServerAliveInterval` rather than losing your incident shell mid-command. For a fleet, an SSH config file with per-host aliases and a bastion beats remembering flags.

## Shell scripting safety

- Quote variables and paths with spaces.
- Use `set -euo pipefail` in scripts.
- Check the path before `rm -r`.
- Never paste secrets into shell history; use a secret manager.
- Prefer `sudo` for a single command, not an entire interactive session.

```bash title="deploy.sh — the safety rails in practice"
#!/usr/bin/env bash
set -euo pipefail          # exit on error, unset variable, or pipeline failure

readonly APP_DIR=/srv/app
readonly RELEASE="$(date -u +%Y%m%d%H%M%S)"

# Abort unless the variable is set and the directory looks like ours.
: "${APP_DIR:?APP_DIR must be set}"
[[ -f "$APP_DIR/package.json" ]] || { echo "not an app directory: $APP_DIR" >&2; exit 1; }

cleanup() { rm -rf "$APP_DIR/tmp/$RELEASE"; }
trap cleanup EXIT          # runs on success, failure, and Ctrl-C
```

`set -e` stops at the first failing command instead of continuing into a half-deployed state, `-u` turns an unset variable into an error rather than an empty string, and `pipefail` makes `grep ... | head` report the grep failure. The `trap` is what makes cleanup happen when the script is interrupted rather than only when it finishes.

## Production notes

- **Run the app under systemd, not `nohup`.** A unit with `Restart=on-failure`, `RestartSec=2`, `EnvironmentFile=/etc/app/env`, a dedicated `User=`, and `LimitNOFILE=65535` gets you restart-on-crash, boot start, and log collection for free. `nohup node server.js &` gets you none of it.
- **Bound the logs.** `logrotate` with `size`, `rotate`, `compress`, and `copytruncate` for file-based logs; `journalctl --vacuum-time=14d` or `SystemMaxUse=` for the journal. An unbounded log file fills `/var` and takes the database down with it.
- **Reload, do not restart, when the tool supports it.** `systemctl reload nginx` and `systemctl reload app` drain gracefully; a restart is an outage for every in-flight request.
- **Use `timeout` on anything interactive in a script.** A `curl` without `--max-time` in a health check can hang past the deploy window.
- **Set `ulimit -n` deliberately.** Node holds a descriptor per socket, per file, and per database connection. The default 1024 is reached by a busy API.
- **Keep secrets out of argv and history.** `HISTCONTROL=ignorespace` for a leading space, `read -rs` for prompts, and a secret manager for anything durable.
- **Prefer `restorecon` and package files over manual edits in `/usr`.** Hand-edited installed files break the next package upgrade.

## Bottlenecks

- **Disk full.** Signal: `df -h` at 100 percent, writes failing with `ENOSPC`, the service logging zero bytes. Check `lsof +L1` for deleted-but-open files before deleting anything.
- **Inode exhaustion.** Signal: `df -i` at 100 percent while `df -h` shows free space. Cause: millions of tiny files, often a session or cache directory.
- **CPU saturation.** Signal: load average above core count with `%us` high in `vmstat`; `ps --sort=-pcpu` names the process.
- **CPU steal.** Signal: `%st` in `top` or `vmstat` above a few percent on a virtual machine — you are waiting on the hypervisor, and tuning the guest will not help.
- **Memory pressure and OOM kills.** Signal: `free -h` with little `available`, `dmesg -T | grep -i oom`, and a process that restarts without logging a reason.
- **I/O wait.** Signal: `%wa` high in `vmstat`, `iostat -x 1` showing saturation and rising await on one device.
- **File descriptor ceiling.** Signal: `Too many open files` in the journal, `ls /proc/<pid>/fd | wc -l` near the limit.
- **Connection table pressure.** Signal: `ss -s` showing tens of thousands of `TIME_WAIT`, or `nf_conntrack` table full messages in `dmesg`.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| `grep` | Universal | Slower on large trees |
| `rg` | Fast and respects ignores | Extra install |
| `kill -9` | Guaranteed termination | Data loss |
| `chmod 777` | Never fails | Insecure |
| `journalctl` | Structured service logs | Learning the filters |
| `top` | Interactive and always present | Snapshot only, no history |
| `sar` and `iostat` | History and per-device detail | Extra package and setup |
| `nohup` and `&` | No unit file to write | No restart, no boot start, no log policy |
| systemd unit | Restart, limits, logging, boot start | One more file to maintain |
| SSH as root | Fewer permission issues | No accountability, maximum blast radius |

## Common mistakes

- Running `rm -rf` with an unset variable.
- Using `kill -9` first.
- Editing files with `>` and truncating them by accident.
- Leaving a service disabled after a reboot.
- Opening a debug port to the public internet.
- Diagnosing "disk full" with `df -h` only, and missing inode exhaustion.
- Deleting the log file while the process still holds it open, so the space never returns.
- Running the app as `root` because the port was below 1024.
- Restarting the service before reading `systemctl status`, destroying the evidence.
- Pasting a token into a command line, where `ps` and history both keep it.
- Trusting `top` load average on a virtual machine without checking steal time.

## Metrics to watch

- Load average against core count, and `%us`, `%sy`, `%wa`, `%st` from `vmstat 1`.
- Memory: `available` in `free -h`, swap in and out rates, OOM kill count from `dmesg`.
- Disk: usage and inode usage per mount, plus `iostat -x 1` await and utilization per device.
- File descriptors: open versus `ulimit -n` per process, from `/proc/<pid>/fd`.
- Sockets: `ss -s` totals, `TIME_WAIT` count, listen queue overflows.
- Service health: `systemctl is-active`, `NRestarts` from `systemctl show app`, and the exit code of the last failure.
- Log volume per service per hour, and the age of the oldest unrotated file.
- NTP offset, because clock skew breaks TLS and log correlation during an incident.

## Key takeaways

- Use `ls`, `grep`, `find`, `ps`, `ss`, `df`, and `du` daily.
- Read logs with `tail -f` and `journalctl -u`.
- Prefer graceful termination and least privilege.
- Automate repeated command sequences into scripts.
- In an incident, check disk and inodes before CPU, and CPU before the application.
- `set -euo pipefail` and a `trap` are the difference between a script and a hazard.

## Next

Continue with [Full-stack backend concepts](/topics/fullstack-backend-concepts) for the application behind these commands, read [Nginx in production](/topics/nginx-in-production) for the edge on the same host, or return to the [guided lesson hub](/topics).
