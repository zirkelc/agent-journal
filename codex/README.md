# Agent Journal for Codex

[Agent Journal](https://github.com/zirkelc/agent-journal) is a journal that your agent writes itself: one small markdown file for each milestone, in a format that is easy to read and to search with `grep`. This folder is the plugin for [Codex](https://developers.openai.com/codex). It gives each session the rules for the journal and the tools to read and write it, a `recap` skill that saves recaps of a period, and syncs the journal with git when you turn sync on. It works in the Codex CLI, in the Codex desktop app and in the IDE extension, which all read the same plugins.

> [!NOTE]
> This page describes only the Codex plugin. For the entry format, the configuration, git sync and the CLI, see the [main README](../README.md).

## Requirements

- Node 22.18 or later, for the tools. The plugin finds Node on your `PATH`, and also in the usual install folders, because an app that the desktop starts often has a short `PATH`. Without such a Node, the tools are off, and the model writes and reads the entries as files (see [Without Node](#without-node)).

## Install

```sh
codex plugin marketplace add zirkelc/agent-journal
codex plugin add agent-journal@zirkelc
```

The desktop app reads the same config as the CLI (`~/.codex/config.toml`), so the plugin is then installed there too.

Then trust the hooks of the plugin. Start Codex, run `/hooks`, and trust the two hooks of `agent-journal`. Until you do, Codex does not run them and shows no message: the tools work, but the model does not get the rules, so it does not write entries on its own.

Then open a new session and ask Codex to write a journal entry. By default, it writes to the directory `~/agent-journal/`. To use a different directory, see [Configuration](../README.md#configuration).

## Update

```sh
codex plugin marketplace upgrade zirkelc
```

Codex trusts a hook only for the exact files of the plugin. Each update changes the files, so after an update, run `/hooks` and trust the hooks of `agent-journal` again.

## Tools

The model reads and writes the journal with the tools of the plugin's MCP server. Codex shows them to the model with the prefix `mcp__agent_journal__`, for example `mcp__agent_journal__write`. They are the same tools that the Claude Code plugin and the Pi extension give:

- `list` lists entries by project, branch, commit, date or period, directory, host, user or agent, searches the summaries and bodies with regex terms, and counts the matches per project, branch, day, host, user or agent.
- `read` returns entries in full: the latest, one or more by ID, or all the entries of a day, an ISO week, a month or a year.
- `write` adds one entry. The model gives only the summary and the body. The tool sets the date, the project, the directory, the host, the user, the agent and the session from what Codex sends with each call.

- `recap_list`, `recap_read` and `recap_write` show the state of the recaps of a period, read one, and save one. The `recap` skill uses them.

Codex gives the tools to every thread, also to subagents. The server refuses a `write` from a subagent, so only the main conversation writes entries.

## Permissions

Codex does not run an MCP server in its sandbox, so the plugin writes to the journal folder without a writable root for it, in every sandbox mode.

Codex asks for no approval before a call of these tools, because of their annotations: `list`, `read`, `recap_list` and `recap_read` are read-only, `write` only adds a file, and `recap_write` replaces only the recap of its period, which is made from the entries and can be made again. No tool reaches the network. A stricter approval setting of your own, for example `default_tools_approval_mode = "prompt"` for the plugin's server, makes Codex ask.

## Rules

A `SessionStart` hook gives the rules for the journal to the main conversation as a developer message. Codex runs it at the start of a session, after `/clear`, and after a compaction, which removes the earlier message. A resumed or forked session keeps the message that it got. Subagents do not get the rules.

The rules name the journal directory from the config at the start of the session. A change to the config takes effect in the next session.

## Git sync

When sync is on (see [Git sync](../README.md#git-sync) for the setup), the plugin runs a sync when the session starts, after each entry that `write` makes, and when the session ends. The sync at the start pulls the entries of your other machines. Each sync runs in the background, so the session and the turn do not wait for the network. Codex gives the end of a session only a few seconds, so the sync at the end runs detached and finishes after Codex has exited.

## Without Node

On a machine without Node 22.18 or later, the tools cannot start, and Codex shows at the start of each session that the MCP server of `agent-journal` failed to start. Then the rules tell the model to write each entry as a file with its own file tools, and to read the journal with the shell. Codex runs those tools in its sandbox, so the journal folder must then be a writable root. Add to `~/.codex/config.toml`:

```toml
sandbox_mode = "workspace-write"

[sandbox_workspace_write]
writable_roots = ["/Users/you/agent-journal"]
```

Use the full path, not `~`. `writable_roots` applies only in `workspace-write` mode. In `read-only` mode, each entry stops to ask, and in `danger-full-access` mode, nothing is restricted.

## What the plugin runs, reads and sends

- **Programs.** The plugin runs its own [`scripts/agent-journal`](scripts/agent-journal), a readable POSIX shell script, and never an `agent-journal` from your `PATH`. Its MCP server ([`mcp/server.ts`](mcp/server.ts)) is TypeScript with no dependencies, which Node runs as it is. The script uses standard shell tools (such as `awk`, `grep` and `ls`) and `git`. For git sync, it runs `git add`, `git commit`, `git pull --rebase` and `git push` with your own git setup (your SSH key or your credential helper), and never asks for a password.
- **Reads.** The server does not read the conversation. From each tool call, it reads the thread ID, the model and the working directory that Codex sends. The hooks read the session ID, the working directory and the model from their input. Through the script, the plugin reads `~/.config/agent-journal/config` and the journal folder.
- **Sends.** The plugin sends no text from the conversation anywhere. The rules go into your own session.
- **Hooks.** `SessionStart` gives the rules and starts the sync at the start. `SessionEnd` starts the sync at the end. Neither watches a tool call or changes a tool result.
- **Environment.** Codex gives the server only a small set of environment variables. The plugin adds `HOME`, `PATH`, `XDG_CONFIG_HOME` and `SSH_AUTH_SOCK` (for a git push over SSH).
