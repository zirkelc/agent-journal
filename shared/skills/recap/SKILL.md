---
name: recap
description: Writes and saves a recap of the journal, a summary of one past day, week, month or year, for all projects or for one project. Use it only when the user asks for a recap, for example "recap yesterday", "recap last week", "a weekly recap of this project" or "monthly recap". A question about past work, such as "what did we do yesterday" or "why did we drop the cache", asks for facts, so answer it from the entries and not with a recap.
{{#if claude-code}}
argument-hint: '[period] [project]'
{{/if}}
---

# Recap

A recap is a summary of the journal entries of one period, saved in the journal. The global recap covers all entries of the period. A project recap covers only the entries of that project. The journal tools resolve the period and fill in the bounds, the range of the entries and their count, so you never compute a date.

You coordinate the recap in the main conversation, and sub-agents read the entries and write the recaps. Then the main conversation keeps only the result, a long period is read in parallel parts, and a part can run on a faster model.

## The request

The period and the scope are in the request, as free text.

- **Period:** a day, a week, a month or a year, as an id (`2026-12-11`, `2026-12-07..2026-12-13`, `2026-12`, `2026`) or as a word: `today`, `yesterday`, `this-week`, `last-week`, `this-month`, `last-month`, `this-year` or `last-year`. Change the words of the request to these forms, for example "last week" to `last-week`. The id of a week names its first and its last day. `this-week` and `last-week` start on the first day of the user's week, so use the words for a week that the user names, not a date that you compute. When the request names no period, do not choose one. Call no tool, and ask the user which period to recap, for example yesterday, last week or a month.
- **Scope:** when the request names no project, write the global recap. When it names a project, use that name. When it says "here", "this project" or "the current project", use the project `.`, and the tool resolves it from the directory of the session.
- When the request asks for a recap of each project, do the steps below for each project row that `{{TOOL_RECAP_LIST}}` gives.

The steps use the journal tools. Load them by these names first if they are not loaded yet. If you cannot load them, call nothing else, and answer that a recap needs the journal tools, which are off in this session.

## Sub-agents

{{#if claude-code}}
Start a sub-agent with the Agent tool, the agent type `general-purpose` and the model `sonnet`.
{{/if}}
{{#if codex}}
Start a sub-agent with `spawn_agent`. The user asked for this recap, so the request allows the sub-agents.
{{/if}}
{{#if pi}}
If you have a tool that starts a sub-agent, use it. If you have none, write each part yourself as the section 'Write a recap' says, one after the other, and then do the merge yourself as the section 'Merge recaps' says.
{{/if}}

## Coordinate

1. Call `{{TOOL_RECAP_LIST}}` with the period and the project. The first lines give the resolved period id (`period=`), its bounds and `open=yes` when the period has not ended. Use this id in all the next calls. The rows give the state of each scope: `missing`, `fresh` or `stale`, and the count of entries.
2. If the count of your scope is 0, say that the period has no entries, and stop.
3. If the state is `fresh`, read the recap with `{{TOOL_RECAP_READ}}` and give it as it is.
4. If the state is `missing` or `stale`, choose the parts:
   - **A year:** one part for each month of the year. Call `{{TOOL_RECAP_LIST}}` for each month (`2026-01` to `2026-12`, or up to the current month when the year is open), and start a part for each month with entries whose recap is not `fresh`. When all month recaps are fresh, write the year recap from them.
   - **A global recap with more than 60 entries:** one part for each project with 15 entries or more, as a project recap of the same period. A project recap that is `fresh` needs no part. The merge reads the entries of the smaller projects itself, so they need no part. When no project has 15 entries, use one part, the recap itself.
   - **Any other recap:** one part, the recap itself.
5. Start one sub-agent for each part, all at the same time, and wait for all of them. Give each sub-agent this task, with the period id and the project filled in: "Use the recap skill of the journal to write the recap of the period PERIOD (for the project PROJECT, or for all projects). This is one part of a recap: write it yourself as the skill says under 'Write a recap', do not start sub-agents, and answer only with the path and the summary of the saved recap."
6. For a year or a split global recap, start one more sub-agent that writes the year recap or the global recap, as the section 'Merge recaps' says. Give it the period id and all the months with entries, or all the projects with 15 entries or more, also the ones whose recap was already `fresh`, because the merge reads the saved recaps of all of them. When all of them were already `fresh`, start only this sub-agent.
7. Read the saved recap with `{{TOOL_RECAP_READ}}`, and give it as your answer: the path that the write gave, then the body. If the period is open, say that entries after now are not in it, and that a recap later updates it. Say that the recap is saved and complete, so that nobody needs to read it again to check it.

Do not write a journal entry about the recap.

## Write a recap

A sub-agent does these steps for one period and one scope. When the state is `fresh`, there is nothing to do: answer with the path and the summary of the recap.

- **Missing:** read all entries of the period, and write the recap from them.
  - Call `{{TOOL_READ}}` with `which` set to the period id, `format` set to `compact`, and the project for a project recap. Each entry starts with a line of its id, its project and its summary, separated by tabs, and then its body. Take the ids for the `Entries:` lines from these lines, as they are: an id is a UTC time, so it can be on another day than the local day of the entry.
  - One result holds only the entries that fit. When its last line names an offset for older entries, call `{{TOOL_READ}}` again with that offset, until no older entries are left.
  - Read every entry in full before you write. Do not write a thread from a summary alone.
  - Write the recap in the format below, and save it with `{{TOOL_RECAP_WRITE}}`.
- **Stale:** read the old recap with `{{TOOL_RECAP_READ}}`. Its `entries` field gives the first and the last id that it covers, and `count` gives their number.
  - List the entries of the period with `{{TOOL_LIST}}`, with `date` set to the period id and the project for a project recap. If the list names an offset for older entries, list them too. Take the entries with an id after the last id, and read them by id with `format` set to `compact`.
  - If the old `count` plus these entries is equal to the count of the list, add them to the old recap: change the threads they continue, and add new threads. Then save the recap.
  - If the counts are not equal, an entry before the last id changed or was added late. Then write the recap again from all the entries, as for a missing one.

## Merge recaps

The year recap is made from the recaps of its months. A global recap is made from the recaps of the projects with 15 entries or more and from the entries of the other projects. These months and projects are the parts that the task names. Read the recap of each part with `{{TOOL_RECAP_READ}}`, and do not read the entries of a part again.

- A global recap covers all entries of the period. Call `{{TOOL_RECAP_LIST}}` with the period for the project rows. For each project without a part, read its entries with `{{TOOL_READ}}`, with `which` set to the period id, the project, and `format` set to `compact`, and follow the offset as for a recap. If the count of `(all)` is more than the sum of the project counts, some entries have no project: list the entries of the period with `{{TOOL_LIST}}`, and read the ones without a project by id.
- A merged recap is a short overview: one thread for each main line of work. The recaps of the parts keep the details, so give only the result, the decisions that matter and what is still open. Join the small threads of one project into one thread, such as `### project: Smaller work (done)`, but never threads of different projects. Join a thread that continues over several months into one thread. A joined thread is `done` only when all its parts are done.
- A joined thread names the ids of all the threads it joins in its `Entries:` line. Each entry is in one thread, and each project of the period has at least one thread.
- In a global recap, start each heading with the project, as the format says.
- Save the recap with `{{TOOL_RECAP_WRITE}}`, and answer with the path and the summary.

## The format

`{{TOOL_RECAP_WRITE}}` takes the period, the project, a summary and a body.

- **Summary:** one line of about 150 characters, never more than 200 unless the user set another limit, without double quotes or tabs: the main result of the period.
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
