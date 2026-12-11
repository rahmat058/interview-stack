---
title: Linux fundamentals and command-line operations
summary: Filesystem navigation, permissions, processes, pipes, package managers, environment variables, shell scripting, cron, SSH, and systemd.
difficulty: intermediate
catalogTracks: [software-engineering-core]
tags: [linux, bash, shell, permissions, processes, systemd, ssh]
objectives:
  - Navigate and manipulate the filesystem confidently
  - Read and change permissions and ownership
  - Inspect and manage processes and services
  - Automate routine work with scripts and cron
---

## Overview

Linux interviews test fluency more than trivia. You should be able to find a file, inspect a log, check a port, kill a process, and explain why a permission was denied.

## Filesystem layout

| Path | Purpose |
| --- | --- |
| `/` | Root |
| `/etc` | Configuration |
| `/var` | Variable data and logs |
| `/home` | User home directories |
| `/usr` | Installed programs and libraries |
| `/tmp` | Temporary files |
| `/proc` | Kernel and process information |

## Navigation and file operations

```bash title="Daily file commands"
pwd
ls -la
cd /var/log
mkdir -p app/logs
touch app/logs/app.log
cp app/logs/app.log app/logs/app.log.bak
mv app/logs/app.log app/logs/current.log
rm app/logs/app.log.bak
rm -r old-folder
cat app/logs/current.log
less app/logs/current.log
head -n 20 app/logs/current.log
tail -f app/logs/current.log
```

`tail -f` is the first tool for watching a live log. `less` supports search and pagination. Be careful with `rm -r`; there is no recycle bin.

## Permissions and ownership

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

## Search, pipes, and redirection

```bash title="Search and pipelines"
grep -R "ERROR" /var/log/app
find . -name "*.log" -mtime -1
ps aux | grep node
cat access.log | awk '{print $1}' | sort | uniq -c | sort -nr | head
```

`>` overwrites, `>>` appends, `2>` redirects stderr, and `|` sends stdout to the next command. `grep -v` excludes, `grep -i` ignores case, and `-n` prints line numbers.

## Processes and resources

```bash title="Processes"
ps aux
top
kill 1234
kill -9 1234
df -h
du -sh /var/log
free -h
uname -a
whoami
```

`SIGTERM` asks a process to stop gracefully; `SIGKILL` cannot be caught and may lose data. Check disk usage before assuming a service is slow because of CPU.

## Package managers, environment, and cron

```bash title="Packages and automation"
sudo apt update
sudo apt install nginx
sudo apt remove nginx
export NODE_ENV=production
printenv | sort
crontab -e
# 0 3 * * * /usr/local/bin/backup.sh
```

Environment variables set in a shell do not automatically reach a service manager. Put production configuration in the service definition or a secret manager, not in a shell profile.

## SSH and remote operations

```bash title="SSH"
ssh user@host
ssh -i ~/.ssh/id_ed25519 user@host
scp file user@host:/tmp/
ssh user@host "tail -n 50 /var/log/app/current.log"
```

Use key-based auth, disable password login on public hosts, and keep private keys out of repositories.

## systemd and services

```bash title="systemd"
systemctl status app
systemctl start app
systemctl restart app
systemctl enable app
journalctl -u app -n 100 --no-pager
```

`systemctl enable` sets the service to start at boot; `status` shows the last exit and recent logs. `journalctl -u` reads the service journal.

## Scripting

```bash title="scripts/deploy.sh"
#!/usr/bin/env bash
set -euo pipefail

APP_DIR=/srv/app
cd "$APP_DIR"
git pull --ff-only
npm ci
npm run build
systemctl restart app
```

`set -euo pipefail` makes the script fail on errors, unset variables, and failed pipelines. Quote variables, check arguments, and log what you changed.

## Common mistakes

- Running `rm -rf` without checking the path.
- Using `chmod 777` instead of fixing ownership.
- Killing with `-9` before trying a graceful stop.
- Putting secrets in shell history or environment files committed to Git.
- Forgetting that `cron` has a minimal environment.

## Key takeaways

- Know the filesystem layout and the daily file commands.
- Permissions are owner/group/other plus read/write/execute.
- Use pipes and redirection to compose small tools.
- `systemctl` and `journalctl` are the first stop for a failing service.

## Next

Read [Git workflow](/topics/git-workflow) for version control, then [Linux commands for full-stack developers](/topics/linux-command-line) for a command reference.
