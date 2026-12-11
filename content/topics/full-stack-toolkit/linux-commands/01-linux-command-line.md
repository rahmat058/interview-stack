---
title: Linux command-line toolkit for full-stack developers
summary: A practical command reference for files, search, processes, ports, disk, permissions, packages, services, and logs.
difficulty: beginner
catalogTracks: [full-stack-toolkit]
tags: [linux, bash, commands, processes, logs, systemd, ssh]
objectives:
  - Navigate and inspect a server without a GUI
  - Find files, text, processes, and open ports
  - Read logs and manage services
  - Avoid destructive or insecure commands
---

## Overview

This is the command-line toolkit you reach for during development and incident response: locate a file, search a log, check a process, free disk space, and restart a service.

## Command selection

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

## Files and directories

```bash title="Files"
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
```

`ls -la` shows hidden files and permissions. `less` is safer than `cat` for large files. `tail -f` follows a live log.

## Search

```bash title="Search"
grep -R "ECONNREFUSED" /var/log/app
grep -n "timeout" app.log
grep -vi "healthcheck" app.log
find . -name "*.ts" -not -path "*/node_modules/*"
find /var/log -type f -mtime -1
```

`grep -R` searches recursively, `-n` prints line numbers, `-v` inverts, and `-i` ignores case. `rg` is a faster grep when installed.

## Processes and ports

```bash title="Processes and ports"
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

Try `SIGTERM` (`-15`) before `SIGKILL` (`-9`). `ss -tulpn` shows listening TCP/UDP ports. `df -h` shows filesystem usage; `du -sh` shows directory size.

## Permissions

```bash title="Permissions"
chmod 644 config.json
chmod 755 deploy.sh
chown app:app config.json
ls -l config.json
```

`644` is `rw-r--r--`; `755` is `rwxr-xr-x`. Avoid `777`. Directory execute permission is required to enter a directory.

## Packages and services

```bash title="Packages and services"
sudo apt update
sudo apt install postgresql
sudo apt remove postgresql
systemctl status app
systemctl restart app
systemctl enable app
journalctl -u app -n 200 --no-pager
journalctl -u app -f
```

`systemctl enable` starts the service at boot. `journalctl -u` reads its logs; `-f` follows them.

## SSH and transfers

```bash title="Remote work"
ssh user@host
ssh -i ~/.ssh/id_ed25519 user@host
scp ./dist.tar.gz user@host:/tmp/
ssh user@host "systemctl status app"
```

Use key-based authentication. Do not copy private keys to servers; generate a new key pair when needed.

## Safe usage

- Quote variables and paths with spaces.
- Use `set -euo pipefail` in scripts.
- Check the path before `rm -r`.
- Never paste secrets into shell history; use a secret manager.
- Prefer `sudo` for a single command, not an entire interactive session.

## Trade-offs

| Decision | Strength | Cost |
| --- | --- | --- |
| `grep` | Universal | Slower on large trees |
| `rg` | Fast and respects ignores | Extra install |
| `kill -9` | Guaranteed termination | Data loss |
| `chmod 777` | Never fails | Insecure |
| `journalctl` | Structured service logs | Learning the filters |

## Common mistakes

- Running `rm -rf` with an unset variable.
- Using `kill -9` first.
- Editing files with `>` and truncating them by accident.
- Leaving a service disabled after a reboot.
- Opening a debug port to the public internet.

## Key takeaways

- Use `ls`, `grep`, `find`, `ps`, `ss`, `df`, and `du` daily.
- Read logs with `tail -f` and `journalctl -u`.
- Prefer graceful termination and least privilege.
- Automate repeated command sequences into scripts.

## Next

Continue with [Full-stack backend concepts](/topics/fullstack-backend-concepts) or return to the [guided lesson hub](/topics).
