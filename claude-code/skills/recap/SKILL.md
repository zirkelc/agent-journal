---
name: recap
description: Writes and saves a recap of the journal, a summary of one past day, week, month or year, for all projects or for one project. Use it only when the user asks for a recap, for example "recap yesterday", "recap last week", "a weekly recap of this project" or "monthly recap". A question about past work, such as "what did we do yesterday" or "why did we drop the cache", asks for facts, so answer it from the entries and not with a recap.
context: fork
model: sonnet
argument-hint: '[period] [project]'
---

# Recap

A recap is a summary of the journal entries of one period, saved in the journal. The global recap covers all entries of the period. A project recap covers only the entries of that project. The journal tools resolve the period and fill in the bounds, the range of the entries and their count, so you never compute a date.

## The request

The period and the scope are in the request, as free text.

- **Period:** a day, a week, a month or a year, as an id (`2026-12-11`, `2026-12-07..2026-12-13`, `2026-12`, `2026`) or as a word: `today`, `yesterday`, `this-week`, `last-week`, `this-month`, `last-month`, `this-year` or `last-year`. Change the words of the request to these forms, for example "last week" to `last-week`. The id of a week names its first and its last day. `this-week` and `last-week` start on the first day of the user's week, so use the words for a week that the user names, not a date that you compute. When the request names no period, do not choose one. Call no tool, and answer only with the question which period to recap, for example yesterday, last week or a month. When this skill runs apart from the conversation, its answer goes to the main conversation, which asks the user.
- **Scope:** when the request names no project, write the global recap. When it names a project, use that name. When it says "here", "this project" or "the current project", use the project `.`, and the tool resolves it from the directory of the session.
- When the request asks for a recap of each project, do the steps below for each project row that `mcp__agent-journal__recap_list` gives.

## Steps

The steps use the journal tools. Load them by these names first if they are not loaded yet. If you cannot load them, call nothing else, and answer that a recap needs the journal tools, which are off in this session.

1. Call `mcp__agent-journal__recap_list` with the period and the project. The first lines give the resolved period id (`period=`), its bounds and `open=yes` when the period has not ended. Use this id in all the next calls. The rows give the state of each scope: `missing`, `fresh` or `stale`, and the count of entries.
2. If the count of your scope is 0, say that the period has no entries, and stop.
3. If the state is `fresh`, read the recap with `mcp__agent-journal__recap_read` and give it as it is.
4. If the state is `missing`, write the recap from the entries:
   - List the entries with `mcp__agent-journal__list`, with `date` set to the period id, and with the project for a project recap. Each line gives the id, the project and the summary. Take the ids for the `Entries:` lines from these lines, as they are: an id is a UTC time, so it can be on another day than the local day of the entry. If the list names an offset for older entries, list them too.
   - Read the entries with `mcp__agent-journal__read`, with `which` set to the period id, and with the project for a project recap. When the period is too long for one result, the tool gives the summaries instead. Then read the entries that you need with `mcp__agent-journal__read` by id.
   - Write the recap in the format below, and save it with `mcp__agent-journal__recap_write`.
5. If the state is `stale`, read the old recap with `mcp__agent-journal__recap_read`. Its `entries` field gives the first and the last id that it covers, and `count` gives their number.
   - List the entries of the period with `mcp__agent-journal__list`, with `date` set to the period id. Take the entries with an id after the last id, and read them by id.
   - If the old `count` plus these entries is equal to the count of the list, add them to the old recap: change the threads they continue, and add new threads. Then save the recap.
   - If the counts are not equal, an entry before the last id changed or was added late. Then write the recap again from all the entries, as for a missing one.
6. For a year, do not read the entries. Use the recaps of its months: for each month of the year with entries, do steps 1 to 5 for that month first. Then read the month recaps, and write the year recap from them.
7. Give the recap as your answer: the path that the write gave, then the body. If the period is open, say that entries after now are not in it, and that a recap later updates it. Say that the recap is saved and complete, so that nobody needs to read it again to check it.

Do not write a journal entry about the recap.

## The format

`mcp__agent-journal__recap_write` takes the period, the project, a summary and a body.

- **Summary:** one line, at most 200 characters, without double quotes or tabs: the main result of the period.
- **Body:** one section for each thread of work. A thread is one line of work, often over several days and entries. Put the most important thread first, not the oldest one.
  - The heading is `### Title (status)`, and the status is one of `done`, `in progress`, `blocked` or `dropped`. In the global recap, the heading starts with the project: `### project: Title (status)`. A thread with no project has no prefix.
  - Then a short text: what happened and where it stands.
  - Then the lines `Decided:`, `Rejected:`, `Learned:`, `Open:` and `Next:`, only where the thread has them. `Decided` and `Rejected` give the reason. `Learned` is a fact that the work found out, such as a cause or a limit of a tool. `Open` is a question that has no answer yet. `Next` is a next step that the entries name.
  - When a decision changed in the period, give only the last decision under `Decided:`. Put the earlier one under `Rejected:`, with the reason why it changed.
  - The last line is `Entries:` with the ids of the entries of the thread, as the list gives them, separated by commas. Each entry of the period is in one thread. The write refuses an id that is not an entry of the period and names it, so fix that id and save again.
  - Write only what the entries say. Do not add facts, and do not record secrets.

<!-- prettier-ignore -->
```markdown
### agent-journal: Recap skill (in progress)

Added a recap skill that saves one recap for each period and project. The CLI resolves the periods, so the model computes no dates.

- Decided: the save checks the ids of the Entries line, because a model copied one id wrong.
- Rejected: yesterday as the period when the request names none, because only the user knows which period they mean.
- Learned: Codex cancels a call of a tool that is marked as destructive when the session has no UI.
- Open: whether a recall can start from a saved recap.
- Next: run the evals in all three agents.

Entries: 2026-12-11T095656Z, 2026-12-11T114347Z

### docs-site: Search page (done)

Moved the search to a worker, so a long query does not block the page.

Entries: 2026-12-10T081500Z
```
