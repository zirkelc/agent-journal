# Agent Journal for Pi

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/zirkelc/agent-journal/main/assets/pi-session-dark.gif" />
  <img src="https://raw.githubusercontent.com/zirkelc/agent-journal/main/assets/pi-session-light.gif" alt="Pi changes a function and writes a journal entry with its write tool. Then a new Pi session finds an older entry with its list and read tools, and answers why an older decision was made" />
</picture>

[Agent Journal](https://github.com/zirkelc/agent-journal) is a journal that your agent writes itself: one small markdown file for each milestone, in a format that is easy to read and to search with `grep`. This package is the extension for [Pi](https://pi.dev), and it gives each session:

- the rules for the journal,
- the journal tools to write, list and read entries and recaps,
- the `recap` skill,
- git sync, when you turn it on.

> **Note:** this page describes only the Pi extension. For the entry format, the configuration, git sync and the CLI, see the [main README](https://github.com/zirkelc/agent-journal#readme).

## Requirements

- None. The extension runs in Pi itself, and its script needs only a POSIX shell and `git`.

## Install

```sh
pi install npm:pi-agent-journal
```

Then open a new session and ask Pi to write a journal entry. By default, it writes to the folder `~/agent-journal/`. To use a different folder, see [Configuration](https://github.com/zirkelc/agent-journal#configuration).

## Update

```sh
pi update npm:pi-agent-journal
```

Then restart Pi or run `/reload` to load the new version.

## Usage

### Write

Pi writes an entry on its own at each milestone, with the `agent_journal_write` tool. To make sure that something is recorded, ask for it, for example "write a journal entry about the cache decision".

### Recall

Ask Pi about past work, for example "Why did we drop the Redis cache?" or "Where did we stop yesterday?". Pi searches the summaries with the `agent_journal_list` tool, reads the entries that match with the `agent_journal_read` tool, and answers from them.

### Recaps

Ask for a recap, for example "recap last week" or "a monthly recap of this project", or start the skill yourself:

```
/skill:recap last week
/skill:recap 2026-12 acme-dashboard
```

Pi has no built-in sub-agents. The skill tells the model to use a tool that starts a sub-agent if it has one, and otherwise to write each part itself, one after the other, and then the merge. A long period has several parts, see [Recaps](https://github.com/zirkelc/agent-journal#recaps). The entries of each part then go into your session's context.

A sub-agent needs the journal tools to write a part. A sub-agent that runs as a `pi` process in print or JSON mode does not get them (see [Tools](#tools)). Such a sub-agent answers that it has no journal tools. Then the model writes the parts itself.

## Tools

The model reads and writes the journal with the tools of the extension. They are the same tools that the Claude Code plugin and the Codex plugin give, with the prefix `agent_journal_`:

| Tool                        | What it does                                                                                                                                                                                                       |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `agent_journal_list`        | lists entries by project, branch, commit, date or period, directory, host, user or agent, searches the summaries and bodies with regex terms, and counts the matches per project, branch, day, host, user or agent |
| `agent_journal_read`        | returns entries in full: the latest, one or more by ID, or all the entries of a day, a week, a month or a year                                                                                                     |
| `agent_journal_write`       | adds one entry. The model gives only the summary and the body. The tool sets the date, the project, the branch, the commit, the directory, the host, the user, the agent and the session                           |
| `agent_journal_recap_list`  | shows the state of the recaps of a period: missing, fresh or stale, with the number of entries of each project                                                                                                     |
| `agent_journal_recap_read`  | returns a saved recap                                                                                                                                                                                              |
| `agent_journal_recap_write` | saves a recap. The tool sets the bounds of the period, the range of its entries and their number                                                                                                                   |

Only a session with a UI (the terminal UI or RPC mode) gets the tools and the rules. A session in print mode (`pi -p`) or JSON mode gets neither, so a sub-agent that runs as a `pi` process does not write entries.

## Permissions

Pi does not ask for approval before a tool call, so there is no permission step. A permission extension can decide from the tools' annotations: `agent_journal_list`, `agent_journal_read`, `agent_journal_recap_list` and `agent_journal_recap_read` are read-only, `agent_journal_write` only adds a file, and `agent_journal_recap_write` replaces only the recap of its period, which is made from the entries and can be made again. No tool reaches the network.

## Rules

The extension adds the rules for the journal to the system prompt of each run. Pi builds the system prompt again for each run, so the rules stay after a compaction, `/new`, `/resume` and `/fork`.

The rules name the journal folder from the config at the start of the session. A change to the config takes effect in the next session.

## Git sync

When sync is on (see [Git sync](https://github.com/zirkelc/agent-journal#git-sync) for the setup), the extension runs a sync when the session starts, after each entry that `agent_journal_write` makes, and when the session ends. The sync at the start pulls the entries of your other machines. Each sync runs in the background, so the session and the turn do not wait for the network. When a sync fails, the footer shows the reason.

## What the extension runs, reads and sends

- **Programs.** The extension runs one program, its own [`scripts/agent-journal`](https://github.com/zirkelc/agent-journal/blob/main/pi/scripts/agent-journal). This is a readable POSIX shell script, not a compiled program. The extension finds it in its own package and never runs an `agent-journal` from your `PATH`. The script uses standard shell tools (such as `awk`, `grep` and `ls`) and `git`. The extension runs the script with one of these subcommands:
  - `context` makes the journal rules for the session.
  - `config` reads the settings.
  - `write` writes the entry that the model gives to the `agent_journal_write` tool.
  - `list` and `read` get the entries for the `agent_journal_list` and `agent_journal_read` tools.
  - `recap` lists, reads and saves the recaps for the recap tools.
  - `sync` runs git sync: `git add`, `git commit`, `git pull --rebase` and `git push`, with your own git setup (your SSH key or your credential helper). It never asks for a password.
- **Reads.** The extension does not read the conversation. It reads the session ID, the working directory and the model ID from Pi. Through the script, it reads `~/.config/agent-journal/config` and the journal folder.
- **Sends.** The extension sends no text from the conversation anywhere. The rules go into your own session's system prompt.
- **Hooks.** The extension watches no tool call and changes no tool result.
- **Tools.** The extension registers the six tools in [Tools](#tools) and no command. A tool gets only the parameters that the model gives it.
- **Skill and sub-agents.** The package gives the `recap` skill. The extension starts no agent.
