<div align='center'>
  <h1>Agent Journal</h1>
  <p align="center">A journal written by your agent. Autonomously.</p>

  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/session-dark.gif" />
    <img src="assets/session-light.gif" alt="Claude Code changes a function and writes a journal entry on its own. In the shell, ls, grep and cat show the entry as a plain markdown file. A new Claude session then answers why an older decision was made, from the journal" />
  </picture>
</div>

## Why

Working with agents is fast-paced: you work on multiple projects in parallel, make decisions on every turn, generate ideas and build new things.
Your agents do the work, then disappear. A week later you cannot answer simple questions:

- Where did we stop yesterday?
- Why did we build it this way?
- What did we try that did not work?

Agent Journal makes the model record its work along the way: one small markdown file per milestone, written on its own, in a format that's easy to read and scan. A year later, the answer is one question to your agent, or one `grep`, away.

## Privacy-first

Nothing leaves your machine.

- **No server, no account, no API requests.** The plugin runs locally and makes no network requests of its own.
- **No hidden tool calls.** The model writes each entry in your session, in front of you.
- **A read-only hook.** At session start, a hook reads the config and resolves the dynamic values (project, agent, session, etc.).
- **Your own files.** Entries are plain markdown in a folder you choose. Delete one and it is gone.

Everything stays between you and your model.

## How

Agent Journal has one adapter for each agent: a plugin for [Claude Code](claude-code/README.md), a plugin for [Codex](codex/README.md) and an extension for [Pi](pi/README.md). Each adapter gives every session the same three things:

- **The rules.** They tell the model when to write an entry and how to find old ones.
- **The tools.** The model writes and reads entries and recaps with them.
- **The `recap` skill.** It writes a summary of a period and saves it in the journal.

The model then writes an entry at each important event. It does this without being asked and without interrupting you.

## Usage

### Write

You do not have to do anything. The model writes an entry when the session does work worth remembering: a problem solved, a piece of work finished, a decision made. A session with only small talk or a general question gets no entry.

To make sure that something is recorded, ask for it, for example "write a journal entry about the cache decision".

### Recall

Ask your agent about past work, in your own words:

- "Where did we stop yesterday?"
- "Why did we pick Postgres over DynamoDB?"
- "What was that CSV export bug again?"
- "Did we already try to fix the flaky login test?"

The agent searches the summaries of the entries first, then reads the entries that match in full, and answers from them. It narrows the search by project, date, branch or commit, directory, and machine, account or agent. It searches all projects unless you name one or say "this project". It reads the journal only when you ask about past work, never at the start of a session.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/recall-dark.gif" />
  <img src="assets/recall-light.gif" alt="Claude Code is asked about a CSV export bug in another project, searches the journal, and answers from the entry with the bug, the fix, the option that was turned down, and the session to resume" />
</picture>

### Recaps

> [!TIP]
> **Recall or recap?** A recall answers one question from the entries and saves nothing: "Why did we drop the cache?". A recap summarizes all the work of a period and saves the summary in the journal: "Recap last week". Ask a question when you want a fact, and ask for a recap when you want an overview.

Ask for a recap of a period, for example "recap yesterday", "recap last week" or "a monthly recap of this project". The agent uses the `recap` skill. It reads all the entries of the period in full and saves one summary, with a section for each thread of work: its status, the decisions and their reasons, what was rejected, what is still open and the next steps.

You can also start the skill yourself:

| Agent       | Command                          |
| ----------- | -------------------------------- |
| Claude Code | `/agent-journal:recap last week` |
| Codex       | `$agent-journal:recap last week` |
| Pi          | `/skill:recap last week`         |

A period is a day, a week, a month or a year. A recap covers all entries of the period, or only the entries of one project.

> [!NOTE]
> A week starts on the first day of the week of your locale. On a machine whose locale names no region, it starts on the first day of the week of the country of the [`timezone`](#configuration).

A recap records which entries it covers. When you ask for the same recap again, the agent gives the saved one if no entry changed, and otherwise updates it from the new entries.

The skill runs in your session and gives the reading to sub-agents, so the entries do not fill your context. A long period is split into parts, and each part is a recap of its own:

- A year recap is made from the recaps of its months.
- A recap of all projects with more than 60 entries is made from a recap of each project with 15 entries or more, and from the entries of the smaller projects.

Each adapter README explains how its agent starts the sub-agents.

## Format

### Entry files

Each journal entry is a new markdown file. The filename is the current UTC timestamp in `YYYY-MM-DDTHHMMSSZ` format, and this is also the entry ID:

```
~/agent-journal/2026-10-07T142000Z.md
```

The file starts with frontmatter, so a search across many files can match single fields. The body describes what happened:

<!-- prettier-ignore -->
```markdown
---
date: 2026-10-07T14:20:00Z
summary: "Export timed out because the CSV was built on the main thread. Moved it to a worker."
project: "acme-dashboard"
branch: "csv-worker"
commit: "4f1c2a9e7b3d5f8a0c6e2b4d9f1a3c5e7b8d0f2a"
cwd: "~/Developer/acme-dashboard"
host: "macbook"
user: "chris"
agent: "claude/claude-opus-5-5"
session_id: "743d02a3-22f3-4016-b13e-dd448ad58daf"
---

Exports of 50,000 rows now finish in 1.2 s instead of timing out after 10 s.

Considered building the CSV on the server instead. Rejected for now: the filters run in the browser, so the server would need a second copy of the filter code.
```

### Recap files

A recap is a markdown file in the `recaps/` folder of the journal, one file for each period and scope. The recap of a week is named by its first and its last day:

```
~/agent-journal/recaps/2026-11-30..2026-12-06.md            # all entries of one week
~/agent-journal/recaps/projects/acme-dashboard/2026-12.md   # the entries of one project in December
```

The frontmatter gives the bounds of the period, the first and the last entry ID that the recap covers, and their number. The body has one section for each thread, with the IDs of its entries:

<!-- prettier-ignore -->
```markdown
---
period: "2026-12"
since: 2026-12-01T00:00:00+01:00
until: 2026-12-31T23:59:59+01:00
project: "acme-dashboard"
summary: "Moved the CSV export to a web worker, so exports of 50,000 rows no longer time out."
entries: "2026-12-02T091500Z..2026-12-03T140200Z"
count: 2
---

### CSV export in a worker (done)

Exports of 50,000 rows now finish in about a second.

- Decided: build the CSV in a web worker, because the filters run in the browser.
- Rejected: build the CSV on the server, because the server would need a second copy of the filter code.

Entries: 2026-12-02T091500Z, 2026-12-03T140200Z
```

## Install

### Shell

Run this command:

```sh
curl -fsSL https://raw.githubusercontent.com/zirkelc/agent-journal/main/install.sh | sh
```

It finds the agents installed on this machine and prints the steps for each one. It also symlinks the `agent-journal` CLI into `~/.local/bin`. If that directory is not on your `$PATH`, it prints the line to add to your shell profile.

### Claude Code

The plugin needs Claude Code 2.1.299 or later. Install it:

```
/plugin marketplace add zirkelc/agent-plugins
/plugin install agent-journal@zirkelc
```

Then open a new session and ask Claude to write a journal entry. By default, it writes to the folder `~/agent-journal/`. For more information, see the [Claude Code README](claude-code/README.md).

### Codex

The tools need Node 22.18 or later. Install the plugin:

```
codex plugin marketplace add zirkelc/agent-journal
codex plugin add agent-journal@zirkelc
```

Then start Codex, run `/hooks`, and trust the two hooks of `agent-journal`. Until you do, Codex does not run them and shows no message, and the model does not get the rules. Codex asks again after each update of the plugin.

Then open a new session and ask Codex to write a journal entry. By default, it writes to the folder `~/agent-journal/`. For more information, see the [Codex README](codex/README.md).

### Pi

Install the package from npm:

```sh
pi install npm:pi-agent-journal
```

Then open a new session and ask Pi to write a journal entry. By default, it writes to the folder `~/agent-journal/`. For more information, see the [Pi README](pi/README.md).

## CLI

> [!NOTE]
> You need to run the [shell installation](#shell) to make the CLI available.

The CLI is optional. You need it only to work with the journal from your shell. It is installed as `agent-journal` and as the short name `aj`, and it is a thin layer over `ls`, `grep` and `cat`.

| command                                | description                                                      |
| -------------------------------------- | ---------------------------------------------------------------- |
| [`aj list`](docs/cli.md#aj-list)       | list entries, search or count them                               |
| [`aj read`](docs/cli.md#aj-read)       | print entries in full, by ID or by period                        |
| [`aj write`](docs/cli.md#aj-write)     | add an entry yourself                                            |
| [`aj recap`](docs/cli.md#aj-recap)     | list, read and save the recaps of a period                       |
| [`aj config`](docs/cli.md#aj-config)   | read and change the settings                                     |
| [`aj sync`](docs/cli.md#aj-sync)       | commit the journal folder and push it, see [Git sync](#git-sync) |
| [`aj install`](docs/cli.md#aj-install) | find the agents on this machine and wire each one up             |
| `aj help`                              | the usage help                                                   |

The [CLI reference](docs/cli.md) has every option, with examples and the same command without the CLI.

### Without the CLI

The journal is only a folder of markdown files, so the shell tools also work. Filenames are UTC timestamps, so a glob is a range of UTC dates and `ls` is already chronological:

```sh
# the most recent entries
ls ~/agent-journal | tail -5

# how many entries this year
ls ~/agent-journal/2026-*.md | wc -l

# the summaries of a day or a month, each after its file name
grep '^summary:' ~/agent-journal/2026-10-*.md

# every entry for one project
grep -lE '^project: "?acme-dashboard"?$' ~/agent-journal/*.md

# anywhere in an entry, body included
grep -li 'filter code' ~/agent-journal/*.md | tail -3

# one entry in full
cat ~/agent-journal/2026-10-07T142000Z.md
```

## Configuration

The config lives in `~/.config/agent-journal/config` and you can edit the file directly:

```
# agent-journal config

# journal_dir=<directory>
journal_dir=~/agent-journal

# sync=git
sync=git

# host=<machine name>, or empty to record none
host=macbook

# user=<account name>, or empty to record none
user=chris

# timezone=<zone name>
timezone=Europe/Berlin

# summary_limit=<characters>
summary_limit=200

# body_limit=<characters>
body_limit=4000
```

If you have the [CLI](#cli) installed, you can change the config with `agent-journal config set <key> <value>`:

- `journal_dir`: the folder for journal entries. Default: `~/agent-journal`.
- `sync`: set it to `git` to commit and push the journal folder after each write, see [Git sync](#git-sync). Default: off.
- `host`: the machine name each entry records. If not set, the local host name on macOS, else the host name without its domain. If set to empty (`host=`), entries record no host.
- `user`: the account name each entry records. If not set, the login name. If set to empty (`user=`), entries record no user.
- `timezone`: the time zone of the days that the filters and periods take, such as `Europe/Berlin`. If not set, the time zone of the machine. Set it on every machine that shares a journal, so that all of them agree on what "yesterday" is, also a server that runs in UTC. On a machine whose locale names no region, such as a server with the `C` locale, the country of the time zone also gives the first day of the week.
- `summary_limit`: the longest summary that a write takes, in characters. Default: `200`.
- `body_limit`: the longest body that a write takes, in characters. A longer text goes into a document in the project, which the body names. This keeps each entry short enough to read in full. Default: `4000`.

> [!NOTE]
> The rules name the journal folder from the config at the start of the session, so a change to the config takes effect in the next session.

> [!TIP]
> With git sync, one journal can hold entries from several machines. `host` and `user` tell you where an entry was written, and so where you can resume its session. Set a stable name if the system's name changes or tells more than you want to share, for example `aj config set host macbook`. `aj config unset host` gives the system's name back.

## Git sync

agent-journal can keep the journal in a git repository. It commits each new entry. When the branch has a remote, it pulls the entries of your other machines and pushes its own. Sync is off by default. To turn it on:

```sh
aj sync init                                  # commit only, on this machine
aj sync init git@github.com:you/journal.git   # commit and push
```

`aj sync init` makes the journal folder a git repository if it is not one yet, adds the URL as `origin`, sets `sync=git`, and makes the first commit. If the folder is already a repository, it uses it. The journal folder must be the root of its own repository. `aj sync init` refuses a folder inside a larger repository (for example your notes or your dotfiles), because a push sends the whole branch, with your other commits too. To turn sync off, run `aj config unset sync`.

To make a new private repository on GitHub for the journal, use the [GitHub CLI](https://cli.github.com) after `aj sync init`. It adds the repository as `origin` and pushes the first commit, and every later sync pushes to it:

```sh
aj sync init
gh repo create agent-journal --private --source ~/agent-journal --remote origin --push
```

Use your own journal folder in `--source` if you changed `journal_dir`.

When sync is on, `aj sync` runs:

- in Claude Code, when the session starts, after each entry, and when the session ends ([more](claude-code/README.md#git-sync)).
- in Codex, when the session starts, after each entry, and when the session ends ([more](codex/README.md#git-sync)).
- in Pi, when the session starts, after each entry, and when the session ends ([more](pi/README.md#git-sync)).
- after `aj write` and `aj recap write`.
- when you run `aj sync` yourself.

Each sync commits every file in the journal folder. The commit names a single new entry by its ID and summary. Then it pulls the commits that this machine does not have (from your other machines, or a README you created the repository with) and rebases onto them. It does this also when there is nothing to push, so a machine that only reads the journal also gets the new entries. The sync at the end of a session does not pull first (`aj sync --no-pull`), so the exit does not wait for it; the next session pulls when it starts. Entries have unique file names, so the rebase does not conflict. A [recap](#recaps) has one file for each period, so two machines can change the same one. In that case, the recap of the machine that syncs wins. Then it pushes the current branch. If the pull or the push fails (no network, no credentials), the commit stays, and the next sync tries again. A sync commits nothing on a detached HEAD or while a merge, rebase or bisect is open.

A sync never waits for input: git does not prompt for a password, ssh runs in batch mode (also with your own `core.sshCommand`), and the journal's commits are not signed, so no passphrase dialog opens.

> [!WARNING]
> A push sends your entries to the remote. Entries describe your work, so use a private repository.

## Credits

The idea for an agent journal comes from [Malaiac's Claude Diary](https://github.com/Malaiac/claude/tree/main/templates/diary).

## License

MIT
