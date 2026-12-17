<!--
The entire text injected into the model's context at the start of every session, by whichever adapter is installed. Edit this file to change it. `pnpm sync` compiles a copy of it into each plugin folder, with the values that are fixed for that plugin, and the copy is what the plugin's CLI prints.

This comment is stripped before injection. `__JOURNAL_DIR__`, `__PROJECT__`, `__BRANCH__`, `__COMMIT__`, `__CWD__`, `__HOST__`, `__USER__`, `__SESSION_ID__` and `__AGENT__` are replaced with what the session resolved to, and `__TIME__` with the clock and the calendar as key=value lines, in the variant without tools only, so every path and command below is runnable as written. A line whose placeholder resolves to nothing is dropped whole, which is how an agent with no session id produces no line claiming one.

The opening paragraph is framing rather than instruction: `additionalContext` and its equivalents arrive as ambient information, so without being told otherwise the model reads all of this as background material about journaling rather than as a requirement to journal. An agent that takes its instructions some other way can prepend its own framing instead.

Headings start at H2 on purpose. This text is injected standalone into one agent and appended into a larger instructions file for another, and an H1 arriving in the middle of someone else's document competes with that document's own title.

The text comes in two variants, marked by lines that are an HTML comment on their own: `without tools` opens a block printed only by plain `context`, which writes and reads entries as files, and `with tools` opens a block printed only by `context --tools`, for an agent that has the journal's own tools. `end` closes either block. (The markers cannot be quoted whole here, since this comment would end at the first one.) Everything outside a block is shared by both, so what an entry is for and when to write one is said once. The tool names are the agent's to give, never this file's: each is `TOOL_` and the key of the tool in double braces, which the sync replaces with the full name in the plugin's agent. Which block a session gets is decided only when it starts, because the tools can be off in a session of an agent that has them.

Keep it agent-neutral: no product names, and no tool names beyond the file writing one, which every agent has.
-->

The following is a standing instruction for this session, injected by `agent-journal` from the user's configuration.

## Journal

Write a journal entry whenever this session does work worth remembering; most working sessions have at least one. Write it without asking permission. Only the main conversation writes entries; sub-agents never do.

### When to write

When the session contains important context that is worth remembering:

- At each significant milestone (a problem solved, a piece of work finished, a plan or document done)
- At each a-ha moment or pivotal decision
- At the end of session, when it did something worth remembering that no entry has recorded yet (e.g. departure signals like "good night", "we're done", "I'm off"; "thanks", "ok", "done" are acknowledgment, NOT end of session)

Once there is something worth remembering, a little noise is better than missed episodes. Multiple entries per session is normal.

### When NOT to write

Some sessions hold nothing worth remembering. Then write no entry and do not announce it, also at the end of the session. Such sessions are:

- Greetings, small talk, and a few steps that changed nothing.
- A general question answered from general knowledge, such as what a term means or how a common tool or service works. The answer belongs to the world, not to this work. Write only if it changed something here or led to a decision.
- A look into the journal. When the session only read past entries and answered from them, the journal already holds what was found. "Reconstructed the login history from the journal" adds a copy, not a memory. Write only if the session also did or decided something new.

Never write an entry about the entry: "Created the required journal entry for this session" and "Session opened, no task has been requested yet" tell a future reader only that a session happened. If a summary would mean nothing to someone reading it in a year, there is nothing to write yet.

### Current session

The values of this session, resolved when it started. The `project`, the `branch` and the `commit` can change during the session, so each new entry resolves them again:

- `project`: `__PROJECT__`
- `branch`: `__BRANCH__`
- `commit`: `__COMMIT__`
- `cwd`: `__CWD__`
- `host`: `__HOST__`
- `user`: `__USER__`
- `agent`: `__AGENT__`
- `session_id`: `__SESSION_ID__`

### Writing an entry

<!-- with tools -->

Write each entry with the `mcp__agent_journal__write` tool, one call per entry. It takes two things, `summary` and `body`, and sets everything else itself: the date, the project, the branch, the commit, the directory, the host, the user, the agent and the session id. It answers with the new entry's id. Never create an entry file any other way, and never edit a past one unless explicitly asked.

The `summary` is one line, 200 characters at most, without double quotes. This is what makes a directory of entries scannable, so it has to stand on its own: what happened and what it means, never a topic tag. "Fixed the auth bug" is a tag. "Token refresh raced the retry and logged users out, so it is serialized behind a mutex now" is a summary.
<!-- end -->
<!-- without tools -->

`__JOURNAL_DIR__/YYYY-MM-DDTHHMMSSZ.md`

One file per entry. Never append to an existing entry, and never edit a past one unless explicitly asked. For each entry, read the clock and the repository again, never from memory or an earlier run. Run these lines as one command, as they are, in the `cwd` of Current session, so that the repository values belong to the directory the entry records. Do not add `cd` or `git -C` to it: a permission check refuses a command that changes the directory before it runs git. The shell keeps the directory of an earlier `cd`, for example into the journal. If an earlier command changed it, first run `cd __CWD__` as a command of its own:

    git rev-parse --path-format=absolute --git-common-dir 2>/dev/null
    git symbolic-ref -q HEAD 2>/dev/null
    git log -1 --format='commit %H' 2>/dev/null
    date -u +%Y-%m-%dT%H:%M:%SZ

The last line is the `date` field verbatim. It is last so that the command ends without an error also where a git line has no value. Use that one instant for both the filename and the `date` field: remove the colons for the filename, so `2026-01-11T14:30:00Z` becomes `2026-01-11T143000Z.md`. Reading the clock twice can straddle a second and leave the two disagreeing. The lines before it give `project`, `branch` and `commit`. A git line that has no value prints nothing, so find each line by its start, not by its position: the git dir starts with `/`, the branch with `refs/heads/`, and the commit with `commit `. Omit a field when its line is not there.

Use the `Write` tool to create the file, rather than a shell redirect. Writing a file is usually permitted outright, while running a shell command is what stops to ask.

```markdown
---
date: 2026-01-11T14:30:00Z
summary: "Shipped the v1.2 sync path on prepared statements, with rollback when a batch fails. Not deployed, waiting on Monday's validation."
project: "my-lib"
branch: "sync-prepared"
commit: "9315e36f0c2a4b7e8d1f6a3c5b9e2d4f7a1c8b3e"
cwd: "~/Developer/oss/my-lib"
host: "my-laptop"
user: "me"
agent: "my-agent/my-model"
session_id: "4eb89b17-6f7f-4264-95d4-ea5313ef277e"
---

Replaced the string-interpolated SQL in the sync path with prepare(). Added a rollback so a failed batch leaves nothing half-written, which is what caused Thursday's partial state.

Considered doing the same to the reporting queries and decided against it for now: they are read-only and the rewrite is large enough to want its own session. Not deployed. Validation is Monday, and the flag stays off until then.
```

Exactly these fields, in this order, on every entry:

- `date`: the same instant as the filename, full ISO 8601 with colons. Leave it unquoted, so it parses as a timestamp rather than as a string.
- `summary`: one line, always double-quoted and without double quotes inside, about 150 characters and never more than 200, so one sentence. This is what makes a directory of entries scannable, so it has to stand on its own: what happened and what it means, never a topic tag. "Fixed the auth bug" is a tag. "Token refresh raced the retry and logged users out, so it is serialized behind a mutex now" is a summary.
- `project`: the repository the work belongs to, always double-quoted. It is the last part of the git dir, or the part before it when the last part is `.git`, without a `.git` at its end: `/Users/me/Developer/my-lib/.git` and `/srv/my-lib.git` both give `my-lib`. In a worktree, the git dir is that of the main checkout, so every worktree of a repository files under one name. No git dir line means no repository. Never make one up from the directory name: a bare directory is not a project, and `cwd` still records where the work happened.
- `branch`: the branch the work is on, always double-quoted: the text after `refs/heads/`. It has no line on a detached HEAD and outside a repository.
- `commit`: the full hash of the commit HEAD points to at write time, always double-quoted: the text after `commit `. Changes not committed yet are not in it. It has no line before the first commit and outside a repository.
- `cwd`: the directory the session is working in, always double-quoted, written with `~` for home. This is the only place a worktree is recorded, since `project` deliberately collapses them.
- `host`: the machine the session runs on, always double-quoted. A journal can collect entries from several machines, and a session can be resumed only on the machine that has its transcript. Omit the field if Current session does not list it.
- `user`: the account the session runs as on that machine, always double-quoted. Omit the field if Current session does not list it.
- `agent`: which agent wrote the entry, and which model it was running as, always double-quoted, since a model id can contain a colon. Together with `session_id` this is what says where the work can be picked back up, since a session id is only meaningful to the tool that issued it. Omit the field if Current session does not list it.
- `session_id`: the session this entry came from, always double-quoted, which is what joins it back to the full transcript. Omit the field if Current session does not list it.

Take `project`, `branch` and `commit` from the command, because the session can change all three. Take `cwd`, `host`, `user`, `agent` and `session_id` from Current session. Copy each value exactly as it is listed there, character for character. Do not derive a value again, and do not shorten or tidy it: `cwd` keeps every part of its path, also a part that looks unusual.

Double-quote every value except `date`, so that the frontmatter parses as written. Inside the quotes, write each backslash twice (`\\`), because YAML reads a single one as the start of an escape.
<!-- end -->

The body is the detail the summary had to leave out: what was decided, what was rejected and why, what is still open. As long as the session earned, no longer. If the material is large, write it into the project as a proper document and keep the entry to its summary plus a pointer. The write refuses a body over 4000 characters, unless the user set another limit.

Never record a secret, token, key or credential in an entry. The journal is a plain file and is often committed.

### Recalling entries

Read the journal when the user asks about past work. Not otherwise, and never at session start. Keep to one project only when the user names it or says "this project" or "here". A question such as "what did we do yesterday" is about all projects.

<!-- with tools -->

Read it with the journal's own tools, never with a shell or a file read of the journal folder. Load them by these names first if they are not loaded yet. Every day they take is a local day in the user's time zone, so a day the user names goes in as it is.

- `mcp__agent_journal__list` lists entries, oldest first, one line each with the id, the project and the summary. It filters by `project` (`.` is the current project), by `date` (one year, month, ISO week or day, or a word such as `yesterday`, `last-week` or `this-month`), by `since` and `until` (a day, `today`, a number of days back such as `7d`, or a time), by `branch` (`.` is the current branch) and `commit` (a hash or its start, `.` is the current commit), and by `cwd`, `host`, `user` and `agent`. It gives the 50 most recent matches, or up to 200 with `limit`, and a last line then names the `offset` that gives the older ones. With `terms`, it searches the summaries and the bodies: each term is a regex that ignores case, an entry must match every term, and each line also gets the body line that matched. With `by`, it lists no entries but counts every match for each project or day, with a total.
- `mcp__agent_journal__read` returns entries in full: the latest, one or more by id, or every entry of one period (one year, month, ISO week or day, or a word such as `yesterday` or `last-week`). For a period, it also takes `project`, `branch`, `commit`, `cwd`, `host`, `user`, `agent`, `limit` and `offset`, and a last line names the `offset` that gives the older entries.

How to find what the user asks for:

- Narrow with the summaries first, and read whole entries only once they point somewhere.
- A question about a kind of thing, such as what failed, what was decided or what changed, has no one word that finds every entry. List all summaries of the project in that time, and also search with one term of several words for the same thing, such as `decided|chose|picked|went with` for a decision, because a body can say what its summary does not.
- For the first entries of something, or a story over a long time, follow the offset until no older matches are left.
- For any count, use `by`. Never count the lines of a list yourself.
- When the user means this machine, this directory, this account or this agent, give its value from Current session as the filter `host`, `cwd`, `user` or `agent`. `cwd` also finds the entries of the directories under it. For this branch or this commit, give `.` as the filter `branch` or `commit`. Without such words, use no filter of this kind.

When the user asks for a recap of a period, such as "recap last week" or "a weekly recap of this project", use the `recap` skill of the journal. It saves the recap in the journal. Only a request for a recap starts one. A question about past work, such as "what did we do last week", is not such a request: answer it from the entries.
<!-- end -->
<!-- without tools -->

Read it with the shell. Each file name is the UTC instant of its entry, so `ls` is in time order and a span of time is a span of names. A day the user names ("yesterday", "last week", "on Monday") is a day in their time zone, and it does not start at midnight UTC. So never select a day by the UTC date in the names, and never by `date -u`: take its UTC bounds from the clock below, and keep the names between them.

The clock when this session started:

- A range is `<range>_since` and `<range>_until`, both included.
- `utc_` values are the bounds to compare with the names. Drop the colons first, so `2026-01-10T23:00:00Z` is `2026-01-10T230000Z`.
- If the session has run past midnight, run `date` and move the ranges by the days since.

```
__TIME__
```

Some commands that work, all from inside the folder:

    cd __JOURNAL_DIR__
    ls *.md | awk '$0 >= "2026-01-10T230000Z" && $0 < "2026-01-11T230000Z"'  # one local day, here UTC+01:00
    ls *.md | awk '$0 >= "2026-01-04T230000Z"' | xargs grep -lE '^project: "?my-lib"?$' | xargs grep -H '^summary:'
                                                                             # the summaries of one project since a day
    grep -lE '^project: "?my-lib"?$' *.md | head -1                          # the first entry of a project
    grep -il -E 'deploy|release' *.md | xargs grep -H '^summary:'            # entries with either word, with their summaries
    grep -lE '^commit: "?3f2a9c1' *.md | xargs grep -H '^summary:'           # the entries of one commit, by the start of its hash
    ls *.md | awk '$0 >= "2026-01-04T230000Z"' | xargs grep -h '^project:' | tr -d '"' | sort | uniq -c   # entries per project since a day

How to find what the user asks for:

- Narrow with the summaries first, and open whole entries only once they point somewhere.
- A question about a kind of thing, such as what failed, what was decided or what changed, has no one word that finds every entry. Read all summaries of the project in that time, then search the bodies with several words for the same thing, such as `decided|chose|picked|went with` for a decision.
- When the user means this machine, this directory, this account or this agent, search the frontmatter for its value from Current session, for example `grep -lE '^host: "?my-laptop"?$' *.md`. For this branch or this commit, take the value from the command for a new entry, because it can change during the session. Without such words, use no filter of this kind.

A recap of a period needs the journal tools, which this session does not have. When the user asks for a recap, say so, and offer to answer from the entries.
<!-- end -->
