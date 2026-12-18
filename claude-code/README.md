# Agent Journal for Claude Code

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../assets/claude-code-session-dark.gif" />
  <img src="../assets/claude-code-session-light.gif" alt="Claude Code writes a journal entry while the journal pane is open, and the entry appears at the top of the pane and is opened there. Then a new session opens the pane again and answers why an older decision was made, from the journal" />
</picture>

[Agent Journal](../README.md) is a journal that your agent writes itself: one small markdown file for each milestone, in a format that is easy to read and to search with `grep`. This folder is the plugin for [Claude Code](https://code.claude.com). It is a [mod](https://code.claude.com/docs/en/plugins/mods/overview) that Claude Code loads itself, and it gives each session:

- the rules for the journal,
- the journal tools to write, list and read entries and recaps,
- the `recap` skill,
- the journal pane, which `/agent-journal` opens,
- git sync, when you turn it on.

> [!NOTE]
> This page describes only the Claude Code plugin. For the entry format, the configuration, git sync and the CLI, see the [main README](../README.md).

## Requirements

- Claude Code 2.1.299 or later, because the plugin is a mod.

## Install

```
/plugin marketplace add zirkelc/agent-plugins
/plugin install agent-journal@zirkelc
```

Then open a new session and ask Claude to write a journal entry. By default, it writes to the folder `~/agent-journal/`. To use a different folder, see [Configuration](../README.md#configuration).

## Update

Get the latest marketplace catalog, then update the plugin:

```sh
claude plugin marketplace update zirkelc
claude plugin update agent-journal@zirkelc
```

Then restart Claude Code or run `/reload-plugins` to load the new version.

## Usage

### Write

Claude writes an entry on its own at each milestone, with the `write` tool. To make sure that something is recorded, ask for it, for example "write a journal entry about the cache decision". The pane shows the new entry at the top of its list.

### Recall

Ask Claude about past work, for example "Why did we drop the Redis cache?" or "Where did we stop yesterday?". Claude searches the summaries with the `list` tool, reads the entries that match with the `read` tool, and answers from them. To look through the entries yourself, open the [journal pane](#journal-pane).

### Recaps

Ask for a recap, for example "recap last week" or "a monthly recap of this project", or start the skill yourself:

```
/agent-journal:recap last week
/agent-journal:recap 2026-12 acme-dashboard
```

The skill runs in your session and starts sub-agents with the Agent tool, as the agent type `general-purpose` on the model Sonnet. Each sub-agent reads the entries of one part in full and saves its recap. Your session then reads the saved recap and gives it as the answer. A long period has several parts, which run at the same time, see [Recaps](../README.md#recaps).

## Tools

The model reads and writes the journal with the tools of the plugin. Claude Code shows them to the model with the prefix `mcp__agent-journal__`, for example `mcp__agent-journal__write`. They are the same tools that the Codex plugin and the Pi extension give:

| Tool          | What it does                                                                                                                                                                                                       |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `list`        | lists entries by project, branch, commit, date or period, directory, host, user or agent, searches the summaries and bodies with regex terms, and counts the matches per project, branch, day, host, user or agent |
| `read`        | returns entries in full: the latest, one or more by ID, or all the entries of a day, a week, a month or a year                                                                                                     |
| `write`       | adds one entry. The model gives only the summary and the body. The tool sets the date, the project, the branch, the commit, the directory, the host, the user, the agent and the session                           |
| `recap_list`  | shows the state of the recaps of a period: missing, fresh or stale, with the number of entries of each project                                                                                                     |
| `recap_read`  | returns a saved recap                                                                                                                                                                                              |
| `recap_write` | saves a recap. The tool sets the bounds of the period, the range of its entries and their number                                                                                                                   |

Sub-agents get the tools too, so the sub-agents of the `recap` skill can read entries and save recaps. Only the main conversation can use `write`: the plugin refuses a `write` from a sub-agent. The rules name the tools, so the model loads `list` and `read` only when you ask about past work.

## Permissions

Claude Code does not ask for permission before a call of these tools, in any permission mode, also without an allow rule. The plugin answers the calls of its own tools, and then Claude Code does no permission check. This is by design: with a permission check, a headless session (`claude -p`) or an app that runs Claude Code through the Agent SDK would write no entries unless an allow rule exists, and nothing would show why.

Only a deny rule has an effect: it removes the tool from the model's list. For example, this rule in `~/.claude/settings.json` keeps the model from saving recaps:

```json
{
  "permissions": {
    "deny": ["mcp__agent-journal__recap_write"]
  }
}
```

## Rules

The plugin gives the rules for the journal to the main conversation as a hidden message. It does this when the session starts, and again after `/clear` or a compaction. Sub-agents do not get them, so only the main conversation writes entries on its own.

On a Team or Enterprise plan, or on a machine with managed settings, Claude Code loads a [built-in guard](https://code.claude.com/docs/en/plugins/mods/admin#know-what-happens-by-default) that keeps plugins out of the session's start-up context. There, the plugin adds the rules to your first prompt instead, and to the first prompt after `/clear` or a compaction. A prompt that you send while a compaction runs can miss them. Then the plugin adds them to the next prompt.

The rules name the journal folder from the config at the start of the session. A change to the config takes effect in the next session.

## Journal pane

`/agent-journal` opens a pane beside the conversation. In a narrow terminal, the pane opens when you make the terminal wider.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../assets/claude-code-pane-dark.png" />
  <img src="../assets/claude-code-pane-light.png" alt="The journal pane beside the conversation, with the entries of the current project grouped by day" />
</picture>

- **Project.** `All` lists the entries of all projects. `Current` lists only the entries of the current repository. The pane keeps this choice for the next session.
- **Date.** `All` shows all dates. `Year`, `Month` and `Day` narrow the list to one period, and `‹` and `›` step to the period before or after it.
- **List.** It groups the entries by day, newest first. Older entries load when you scroll near the end.
- **Entry.** Press an entry to read it. The pane shows its fields (date, project, directory, host, user, agent and session) and its body. `↳ Send to prompt` puts the whole entry into the prompt.
- **Back.** `← Back` or Esc goes from an entry back to the list. Esc in the list closes the pane.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../assets/claude-code-pane-entry-dark.png" />
  <img src="../assets/claude-code-pane-entry-light.png" alt="An opened entry in the journal pane, with its summary, fields and body" />
</picture>

The last row of the list shows the journal folder. When git sync is on, it also shows `⇅` with the result of the last sync: green after a push, red with the reason after a failure.

## Git sync

When sync is on (see [Git sync](../README.md#git-sync) for the setup), the plugin runs a sync when the session starts, after the model writes an entry with the `write` tool or with the Write tool, and when the session ends, if the exit leaves time for it. The sync at the start pulls the entries of your other machines, and the pane shows them when it is done. Each sync runs in the background, so the session and the turn do not wait for the network.

## What the plugin runs, reads and sends

- **Programs.** The plugin runs one program, its own [`scripts/agent-journal`](scripts/agent-journal). This is a readable POSIX shell script, not a compiled program. The plugin finds it in its own folder and never runs an `agent-journal` from your `PATH`. The script uses standard shell tools (such as `awk`, `grep` and `ls`) and `git`. It runs `git rev-parse` to find the project of a directory. The plugin runs the script with one of these subcommands:
  - `context` makes the journal rules for the session.
  - `config` reads the settings.
  - `write` writes the entry that the model gives to the `write` tool.
  - `list` and `read` get the entries for the pane and for the `list` and `read` tools.
  - `recap` lists, reads and saves the recaps for the recap tools.
  - `sync` runs git sync: `git add`, `git commit`, `git pull --rebase` and `git push`. A push to an SSH remote makes git start `ssh` in batch mode, so it never asks for a password. Git uses your own git setup to reach the remote (your SSH key or your credential helper). The plugin itself reads no credential and sends none anywhere.
- **Reads.** The plugin reads the conversation only to find out whether the journal rules are already in it. It looks for the mark that starts the rules and reads nothing else from the messages. Through the script, it reads `~/.config/agent-journal/config` and the journal folder. It also looks up the plugin's own folder to find the script.
- **Sends.** The plugin sends no text from the conversation anywhere. The rules go into your own session, as a hidden message or as context of your prompt.
- **Hooks.** The plugin adds the rules to a prompt's context when the conversation does not have them. It watches calls of the Write tool that write into the journal folder, to refresh the pane and to start a sync. It does not change those calls.
- **Tools.** The plugin gives the model the tools in [Tools](#tools), and it answers their calls itself: it runs `scripts/agent-journal` with `write`, `list`, `read` or `recap` and gives back the output. It answers no other tool.
- **Skill and sub-agents.** The plugin gives the `recap` skill. The skill tells the model to start sub-agents with the Agent tool, so Claude Code starts them as for any other request, with your permission settings. The plugin itself starts no agent. It has the code for a search agent, but that agent is off. If it were on, the agent would get only your question and the `list` and `read` tools. It could not write, edit or run commands.
