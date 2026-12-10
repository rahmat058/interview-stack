export const COMMAND_HINTS: Record<string, string> = {
  "git --version": "Print the installed Git version.",
  "git init": "Create a new Git repository in the current directory.",
  "git status": "Show staged, unstaged, and untracked changes.",
  "git add <file>": "Stage a specific file for the next commit.",
  "git add .": "Stage every change in the current directory tree.",
  'git commit -m "message"': "Record staged changes with a commit message.",
  "git log": "Show commit history.",
  "git log --oneline": "Show a compact one-line commit history.",
  "git diff": "Show unstaged changes.",
  "git diff --staged": "Show changes staged for the next commit.",
  "git branch <branch-name>": "Create a branch without switching to it.",
  "git checkout <branch-name>": "Switch to an existing branch.",
  "git checkout -b <branch-name>": "Create and switch to a new branch.",
  "git branch -a": "List local and remote branches.",
  "git merge <branch-name>": "Merge another branch into the current branch.",
  "git branch -d <branch-name>": "Delete a merged local branch.",
  "git remote add origin <url>": "Connect the local repo to a remote named origin.",
  "git remote -v": "List configured remotes and their URLs.",
  "git push origin <branch-name>": "Push a branch to the origin remote.",
  pwd: "Print the current working directory.",
  ls: "List directory contents.",
  "ls -l": "List with permissions, owner, size, and date.",
  "ls -la": "List all entries, including hidden files.",
  "cd /path": "Change to an absolute path.",
  "cd ..": "Move up one directory.",
  "mkdir folder": "Create a directory.",
  rmdir: "Remove an empty directory.",
  "rmdir folder": "Remove an empty directory.",
  "touch file": "Create an empty file or update its timestamp.",
  "rm file": "Delete a file.",
  "rm -r folder": "Recursively delete a directory and its contents.",
  "cp source destination": "Copy a file or directory.",
  "mv source destination": "Move or rename a file or directory.",
  "cat file": "Print a file's contents.",
  "less file": "Page through a file interactively.",
  "head file": "Show the first lines of a file.",
  "tail file": "Show the last lines of a file.",
  "nano file": "Edit a file in the Nano editor.",
  "vim file": "Edit a file in Vim.",
  "grep pattern file": "Search a file for a pattern.",
  'find /path -name "file"': "Find files by name under a path.",
  "chmod 755 file": "Set file permissions to rwxr-xr-x.",
  "chown user:group file": "Change a file's owner and group.",
  "ps aux": "List running processes.",
  top: "Show live process and resource usage.",
  "kill pid": "Send SIGTERM to a process.",
  "kill -9 pid": "Force-kill a process with SIGKILL.",
  "df -h": "Show filesystem disk usage in human units.",
  "du -sh /path": "Show the total size of a directory.",
  "free -h": "Show memory usage in human units.",
  "uname -a": "Print kernel and system information.",
  whoami: "Print the current user.",
  "sudo command": "Run a command with elevated privileges.",
  "apt update": "Refresh the package index.",
  "apt install package": "Install a package.",
  "apt remove package": "Remove a package.",
  "systemctl status service": "Show a systemd service's status.",
  "systemctl start service": "Start a systemd service.",
  "systemctl stop service": "Stop a systemd service.",
  "journalctl -u service": "Read logs for a systemd unit.",
};

const DANGEROUS = new Set(["rm -r folder", "kill -9 pid", "sudo command"]);

const WARNING = new Set([
  "rm file",
  "chmod 755 file",
  "chown user:group file",
  "apt remove package",
  "systemctl stop service",
  "git push origin <branch-name>",
  "git branch -d <branch-name>",
  "kill pid",
]);

export function getCommandHint(command?: string): string | undefined {
  if (!command) return undefined;
  return COMMAND_HINTS[command];
}

export function getCommandRisk(command?: string): "danger" | "warning" | null {
  if (!command) return null;
  if (DANGEROUS.has(command)) return "danger";
  if (WARNING.has(command)) return "warning";
  return null;
}
