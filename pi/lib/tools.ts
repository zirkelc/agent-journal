/**
 * What the journal tools of Claude Code, Codex and Pi share: the limits of a
 * call, the switch that turns the tools off, the schemas of the tools, the CLI
 * arguments of a call, and how a CLI answer becomes a tool's answer. This file
 * in `shared/lib/` is the one to edit. Each plugin folder carries a copy,
 * because an install copies only the plugin folder and a hooks module may
 * import only files inside it. It has no import, so every runtime loads it as
 * it is: Claude Code's, Pi's, and Node, which strips the types.
 */

/**
 * The journal tools, by the name that each harness puts its prefix before. A
 * template names a tool as `{{TOOL_<key>}}`, such as `{{TOOL_RECAP_LIST}}`,
 * and the sync fills in the full name of each plugin.
 */
export const TOOLS = {
  LIST: 'list',
  READ: 'read',
  WRITE: 'write',
  RECAP_LIST: 'recap_list',
  RECAP_READ: 'recap_read',
  RECAP_WRITE: 'recap_write',
} as const;
export type ToolKey = keyof typeof TOOLS;
export type Tool = (typeof TOOLS)[ToolKey];

/**
 * What each harness puts before the name of a journal tool, as its model calls
 * it. Claude Code names a tool of a mod after the plugin. Codex names an MCP
 * tool after its server, with each `-` as `_`. Pi takes the names that the
 * extension gives.
 */
export const TOOL_PREFIXES = {
  'claude-code': 'mcp__agent-journal__',
  codex: 'mcp__agent_journal__',
  pi: 'agent_journal_',
} as const;
export type Harness = keyof typeof TOOL_PREFIXES;

/** The full name of each journal tool for one prefix, by the same keys as TOOLS. */
export const toolNamesOf = <PREFIX extends string>(
  prefix: PREFIX,
): { readonly [KEY in ToolKey]: `${PREFIX}${(typeof TOOLS)[KEY]}` } =>
  Object.fromEntries(Object.entries(TOOLS).map(([key, tool]) => [key, `${prefix}${tool}`])) as {
    [KEY in ToolKey]: `${PREFIX}${(typeof TOOLS)[KEY]}`;
  };

/** How many lines a query asks for when the caller does not say. */
export const DEFAULT_LIMIT = 50;

/** The most lines a query asks for, so one call cannot fill the agent's context. */
export const MAX_LIMIT = 200;

/** The most characters of one CLI answer handed on, for the same reason. */
export const MAX_OUTPUT = 40_000;

/**
 * The most characters of the entries that one read asks the CLI for. It
 * leaves room under MAX_OUTPUT for the note that names what is left, so the
 * answer is never cut in the middle of an entry.
 */
export const MAX_READ_CHARS = MAX_OUTPUT - 2_000;

/** How `read` gives each entry: in full, or as its line of `list` and its body. */
export const READ_FORMATS = ['full', 'compact'] as const;
export type ReadFormat = (typeof READ_FORMATS)[number];

/**
 * The environment variable that turns the tools off: `off`, `0` or `false`.
 * Without the tools, the model writes and reads the entries as files.
 */
export const TOOLS_ENV = 'AGENT_JOURNAL_TOOLS';

/** Whether the journal tools are on for this value of TOOLS_ENV. They are on unless it turns them off. */
export const isToolsOn = (value: string | undefined): boolean =>
  !['off', '0', 'false'].includes(value?.trim().toLowerCase() ?? '');

/** A period that `read` takes: one local year, month, ISO week or day, a range of days, or a word for one around today. */
const PERIOD =
  /^(today|yesterday|(this|last)-(week|month|year)|\d{4}(-W\d{2}|-\d{2}(-\d{2})?)?|\d{4}-\d{2}-\d{2}\.\.\d{4}-\d{2}-\d{2})$/;

/** Whether a value is a period that `read` takes, rather than an entry id. */
export const isPeriod = (value: string): boolean => PERIOD.test(value.trim());

/**
 * Why the CLI would refuse a summary, or undefined when it takes it. The
 * length is left to the CLI, since its limit is a setting.
 */
export function summaryProblem(summary: string): string | undefined {
  if (summary === '') return 'summary is empty';
  if (/["\n\r]/.test(summary)) return 'summary cannot contain a double quote or a newline';
  return undefined;
}

/** CLI output as a tool hands it on: whole when it fits, cut with a note when not. */
export function capped(text: string): string {
  if (text.length <= MAX_OUTPUT) return text;
  return `${text.slice(0, MAX_OUTPUT)}\n… cut at ${MAX_OUTPUT} characters; narrow the filters to see the rest.`;
}

/**
 * The output of a CLI run, with the note on stderr that says which older
 * matches the limit left out. The note names the flag of the CLI, and the
 * model calls a tool, so it names the parameter instead.
 */
export function withNote(stdout: string, stderr: string): string {
  const note = stderr.trim().replace(/--offset (\d+) for older ones/, 'call again with offset $1 for older ones');
  return [stdout.trim(), note].filter((part) => part !== '').join('\n');
}

/** The last line of a list that the limit cut, as the tool gives it. */
const CUT_NOTE = /^matches (\d+) to (\d+), counted from the newest; call again with offset (\d+) for older ones$/;

/** Whether a list, as the tool gives it, left older matches out. */
export const isCut = (text: string): boolean => CUT_NOTE.test(text.split('\n').at(-1) ?? '');

/**
 * A cut list whose last line also says how many older matches it left out and
 * the day of the oldest, from the counts of the same list by date. A model that
 * sees only "for older ones" often answers from the newest page alone. The
 * longer note can push the list past MAX_OUTPUT, so the oldest lines go until
 * it fits. The text stays as it is when the counts do not give both.
 */
export function withOlder(text: string, counts: string): string {
  const lines = text.split('\n');
  const found = CUT_NOTE.exec(lines.at(-1) ?? '');
  if (!found) return text;
  const from = Number(found[1]);
  const noteOf = (shown: number) => olderNote({ from, next: from - 1 + shown, counts });
  const rows = lines.slice(0, -1);
  if (noteOf(rows.length) === undefined) return text;
  while (rows.length > 0 && [...rows, noteOf(rows.length)].join('\n').length > MAX_OUTPUT) rows.shift();
  return [...rows, noteOf(rows.length)].join('\n');
}

/**
 * The note on the older matches that a cut list or read left out: from match
 * `from` to `next`, of the total that the counts by date give, back to their
 * oldest day. Undefined when the counts do not give both, or nothing is left.
 */
function olderNote(input: { from: number; next: number; counts: string }): string | undefined {
  const { from, next, counts } = input;
  const total = Number(/^total\t(\d+)$/m.exec(counts)?.[1]);
  const oldest = counts
    .split('\n')
    .map((row) => /^\d+\t(\d{4}-\d{2}-\d{2})$/.exec(row)?.[1])
    .filter((day) => day !== undefined)
    .sort()[0];
  if (!Number.isFinite(total) || !oldest) return undefined;
  const older = total - next;
  if (older <= 0) return undefined;
  const left =
    older === 1
      ? `1 older match, back to ${oldest}, is not in this result: call again with offset ${next} before you answer about it.`
      : `${older} older matches, back to ${oldest}, are not in this result: call again with offset ${next} before you answer about them.`;
  return `matches ${from} to ${next} of ${total}, counted from the newest. ${left}`;
}

/**
 * A read of a period whose last line names the offset of older entries, with
 * that line replaced by the note of the list: how many older entries are left
 * and back to which day. The counts come from a list of the same period and
 * filters by date. Any other read stays as it is.
 */
export async function withOlderEntries(input: {
  which: ReadonlyArray<string>;
  filters: ReadQuery;
  text: string;
  run: RunCli;
}): Promise<string> {
  const { which, filters, text, run } = input;
  const lines = text.split('\n');
  const found = CUT_NOTE.exec(lines.at(-1) ?? '');
  if (!found || which.length !== 1) return text;
  const { format: _format, limit: _limit, offset: _offset, ...rest } = filters;
  const counted = await run(listArgs({ ...rest, date: which[0], by: 'date' }));
  if (counted.exitCode !== 0) return text;
  const note = olderNote({ from: Number(found[1]), next: Number(found[3]), counts: counted.stdout });
  return note === undefined ? text : [...lines.slice(0, -1), note].join('\n');
}

/**
 * A list that is longer than MAX_OUTPUT, cut at whole lines. The list is
 * oldest first, so the oldest lines go, and the note says which offset gives
 * them, as the note of the CLI does for the limit. Undefined when the list fits.
 */
export function fitList(stdout: string, stderr: string, offset = 0): string | undefined {
  if (withNote(stdout, stderr).length <= MAX_OUTPUT) return undefined;
  const lines = stdout.trim().split('\n');
  const note = (shown: number) =>
    `matches ${offset + 1} to ${offset + shown}, counted from the newest; call again with offset ${offset + shown} for older ones`;
  let size = note(lines.length).length;
  let kept = 0;
  while (kept < lines.length && size + lines[lines.length - 1 - kept]!.length + 1 <= MAX_OUTPUT) {
    size += lines[lines.length - 1 - kept]!.length + 1;
    kept++;
  }
  return [...lines.slice(lines.length - kept), note(kept)].join('\n');
}

/** The fields that `list` can count its matches by. */
export const BY_FIELDS = ['project', 'branch', 'date', 'host', 'user', 'agent'] as const;
export type ByField = (typeof BY_FIELDS)[number];

/** The filters the CLI's query commands take, as the tools and the pane give them. */
export type Filters = {
  /** One local year, month, ISO week or day, such as `2026`, `2026-10`, `2026-W41`, `2026-10-07`, `yesterday` or `last-week`. */
  date?: string;
  since?: string;
  until?: string;
  project?: string;
  /** The branch, a glob, and the commit, the start of its hash. `.` is the one checked out where the CLI runs. */
  branch?: string;
  commit?: string;
  /** The directory of the entries and the directories under it. `*` and `?` match within one name of the path. */
  cwd?: string;
  /** The machine, the account and the agent or model that wrote the entries, each a glob. */
  host?: string;
  user?: string;
  agent?: string;
  limit?: number;
  /** How many of the most recent matches to skip, for the next page. */
  offset?: number;
};

/** What `read` takes besides the entries: the filters of a period, and the format of each entry. */
export type ReadQuery = Filters & { format?: ReadFormat };

/** What `list` looks for: the filters, the search terms, and the field to count the matches by. */
export type Query = ReadQuery & {
  /** Each term is a regex that must match one line of the entry. */
  terms?: ReadonlyArray<string>;
  /** Whether the terms are plain text rather than regexes. */
  isFixed?: boolean;
  by?: ByField;
};

/** Why a value cannot go to the CLI, as the model or the person reads it. */
export class InputError extends Error {}

const ID = /^\d{4}-\d{2}-\d{2}T\d{6}Z$/;

/** Whether a string is an entry id, the file name without `.md`. */
export const isEntryId = (value: string): boolean => ID.test(value);

/**
 * The CLI parses its own arguments, and a value that starts with `-` would read
 * as a flag. Nothing a filter or a search needs starts with one.
 */
function plain(name: string, value: string): string {
  const trimmed = value.trim();
  if (trimmed === '') throw new InputError(`${name} is empty`);
  if (trimmed.startsWith('-')) throw new InputError(`${name} must not start with "-": ${trimmed}`);
  return trimmed;
}

/** The filters that name who and where, which `read` takes for a period as `list` does, in the order the help lists them. */
const SCOPE_FILTERS = ['project', 'branch', 'commit', 'cwd', 'host', 'user', 'agent'] as const;

/** The flags of the filters that name who and where. */
function scopeArgs(filters: Filters): Array<string> {
  return SCOPE_FILTERS.flatMap((name) => {
    const value = filters[name];
    return value === undefined ? [] : [`--${name}`, plain(name, value)];
  });
}

/**
 * The filter flags, in the order the help lists them. `project` `.` is the
 * project of the directory the CLI runs in, so the caller runs it where the
 * session is.
 */
function queryFilterArgs(filters: Filters): Array<string> {
  const args: Array<string> = [];
  if (filters.date !== undefined) args.push('--date', plain('date', filters.date));
  if (filters.since !== undefined) args.push('--since', plain('since', filters.since));
  if (filters.until !== undefined) args.push('--until', plain('until', filters.until));
  return [...args, ...scopeArgs(filters)];
}

/** The offset as the CLI gets it: a whole number, never below 0. A note that names the next offset counts from this one too. */
export const offsetOf = (filters: Filters): number => Math.max(Math.trunc(filters.offset ?? 0), 0);

/** The page flags: the limit, within the cap, and the offset when there is one. */
function pageArgs(filters: Filters, maxLimit: number): Array<string> {
  const args = ['--limit', String(Math.min(Math.max(Math.trunc(filters.limit ?? DEFAULT_LIMIT), 1), maxLimit))];
  const offset = offsetOf(filters);
  if (offset > 0) args.push('--offset', String(offset));
  return args;
}

/**
 * `list` with the terms and the filters. The agent's lists stay within the
 * cap; a pane, which draws only the rows in view, passes a higher one. A
 * count reads every match, so it takes no page: the CLI refuses a limit or an
 * offset with `by`.
 */
export function listArgs(query: Query, maxLimit = MAX_LIMIT): Array<string> {
  const terms = (query.terms ?? []).map((term) => plain('term', term));
  const args = ['list', ...terms, ...(query.isFixed ? ['--fixed'] : []), ...queryFilterArgs(query)];
  if (query.by === undefined) return [...args, ...pageArgs(query, maxLimit)];
  if (!BY_FIELDS.includes(query.by)) throw new InputError(`by must be one of ${BY_FIELDS.join(', ')}: ${query.by}`);
  /** The default offset 0 pages nothing, so a count takes it. */
  if (query.limit !== undefined || (query.offset !== undefined && query.offset !== 0)) {
    throw new InputError('by counts every match, so leave out limit and offset');
  }
  return [...args, '--by', query.by];
}

/**
 * `read` for `latest`, one or more entry ids (each whole or a prefix that
 * matches one entry), or one period. Only a period takes the filters and a
 * page: the CLI refuses them with anything else, so they are left out there.
 */
export function readArgs(which: ReadonlyArray<string>, filters: ReadQuery = {}): Array<string> {
  if (which.length === 0) {
    throw new InputError(
      'which is missing. The read tool takes which, a list: ["latest"], one or more entry ids, or one period such as ["2026-10"]. A period also takes project, branch, commit, cwd, host, user, agent, limit and offset.',
    );
  }
  if (filters.format !== undefined && !READ_FORMATS.includes(filters.format)) {
    throw new InputError(`not a format: ${filters.format}. Use ${READ_FORMATS.join(' or ')}`);
  }
  const args = ['read', ...which.map((item) => plain('which', item))];
  if (filters.format === 'compact') args.push('--compact');
  // Whole entries only, so that the cap never cuts one in the middle.
  args.push('--max-chars', String(MAX_READ_CHARS));
  if (which.length !== 1 || !isPeriod(which[0]!)) return args;
  args.push(...scopeArgs(filters));
  if (filters.limit !== undefined) args.push('--limit', String(Math.max(Math.trunc(filters.limit), 1)));
  const offset = offsetOf(filters);
  if (offset > 0) args.push('--offset', String(offset));
  return args;
}

/** The session that a call of `context` or `write` is for. */
export type Session = {
  /** Where the session works, which gives the project, the branch and the commit. */
  cwd: string;
  sessionId?: string;
  /** The agent and its model, as `name/model`. */
  agent?: string;
};

/** The flags that name a session to `context` and `write`: where it works, its id, and the agent and model in it. */
export function sessionArgs(session: Session): Array<string> {
  const args = ['--cwd', session.cwd];
  if (session.sessionId) args.push('--session-id', session.sessionId);
  if (session.agent) args.push('--agent', session.agent);
  return args;
}

/**
 * `write` of one entry from its summary and body, for the session that writes
 * it. The CLI sets the date, the id and the project of the directory itself.
 * It does not sync: the caller does that on its own, so a push never holds up
 * the write.
 */
export function writeArgs(input: { summary: string; body: string; session: Session }): Array<string> {
  const line = input.summary.trim();
  const problem = summaryProblem(line);
  if (problem) throw new InputError(problem);
  return ['write', `--summary=${line}`, `--body=${input.body.trim()}`, ...sessionArgs(input.session), '--no-sync'];
}

/** The id of the entry `write` made, from the path it prints. */
export function writtenIdOf(stdout: string): string | undefined {
  const name = stdout.trim().split('\n').at(-1)?.split('/').pop() ?? '';
  const id = name.replace(/\.md$/, '');
  return ID.test(id) ? id : undefined;
}

/**
 * A list of strings from a tool's input. A model sometimes gives a list as one
 * string, or as the JSON text of a list, so both count as the list.
 */
export function stringsOf(value: unknown): Array<string> {
  let items: unknown = value;
  if (typeof value === 'string' && value.trim().startsWith('[')) {
    try {
      items = JSON.parse(value);
    } catch {
      items = [value];
    }
  }
  const list = Array.isArray(items) ? items : typeof items === 'string' ? [items] : [];
  return list
    .filter((item) => typeof item === 'string')
    .map((item) => item.trim())
    .filter((item) => item !== '');
}

/**
 * The input of a tool as the model sends it: each key of the tool's schema,
 * with a value of any type. A function that reads a key that the schema does
 * not have does not compile.
 */
export type InputOf<TOOL extends { inputSchema: { properties: object } }> = {
  readonly [KEY in keyof TOOL['inputSchema']['properties']]?: unknown;
};

/** A tool's input as the query of `list` or the filters of `read`: only the values of the right type count. */
export function queryOf(input: InputOf<typeof LIST_TOOL> & InputOf<typeof READ_TOOL>): Query {
  const text = (value: unknown) => (typeof value === 'string' ? value : undefined);
  const number = (value: unknown) => (typeof value === 'number' ? value : undefined);
  return {
    terms: stringsOf(input.terms),
    isFixed: input.fixed === true,
    date: text(input.date),
    since: text(input.since),
    until: text(input.until),
    project: text(input.project),
    branch: text(input.branch),
    commit: text(input.commit),
    cwd: text(input.cwd),
    host: text(input.host),
    user: text(input.user),
    agent: text(input.agent),
    limit: number(input.limit),
    offset: number(input.offset),
    // Checked against the formats where the arguments are made.
    format: input.format === undefined || input.format === null ? undefined : (String(input.format) as ReadFormat),
    /** Checked against the fields where the arguments are made. */
    by: input.by === undefined || input.by === null ? undefined : (String(input.by) as ByField),
  };
}

/** One run of the CLI, as a tool sees it. */
export type CliRun = { exitCode: number; stdout: string; stderr: string };

/** Runs the CLI with these arguments where the session works. */
export type RunCli = (args: Array<string>) => Promise<CliRun>;

/** Why a CLI run failed, as the model reads it: the first line of its error, or its exit code. */
export const failureOf = (run: CliRun): string =>
  run.stderr.trim().split('\n')[0] || `agent-journal exited with ${run.exitCode}`;

/** A CLI run that failed, which a tool gives back as an error. */
export class CliError extends Error {}

/**
 * The answer of the list tool. A cut list also gets the counts of the same
 * filters by day, for the note on what the cut left out. Throws an InputError
 * for an input the CLI cannot take, and a CliError for a run that failed.
 */
export async function listAnswer(input: { query: Query; run: RunCli }): Promise<string> {
  const { query, run } = input;
  const ran = await run(listArgs(query));
  if (ran.exitCode !== 0) throw new CliError(failureOf(ran));
  if (query.by) return capped(withNote(ran.stdout, ran.stderr));
  const text = fitList(ran.stdout, ran.stderr, offsetOf(query)) ?? withNote(ran.stdout, ran.stderr);
  if (!isCut(text)) return capped(text || 'No entries match.');
  const counted = await run(listArgs({ ...query, limit: undefined, offset: undefined, by: 'date' }));
  return capped(counted.exitCode === 0 ? withOlder(text, counted.stdout) : text);
}

/**
 * The answer of the read tool. Exit 1 is an answer, not a failure: nothing
 * matches, or an id prefix matches several entries, whose ids the model needs
 * to read the one it means. The CLI gives only whole entries that fit, and a
 * note names the offset or the ids of the rest. A cut period also gets the
 * counts of the older entries, as a cut list does.
 */
export async function readAnswer(input: {
  which: ReadonlyArray<string>;
  filters: ReadQuery;
  run: RunCli;
}): Promise<string> {
  const { which, filters, run } = input;
  const ran = await run(readArgs(which, filters));
  if (ran.exitCode === 1) return capped(ran.stderr.trim() || 'No entries match.');
  if (ran.exitCode !== 0) throw new CliError(failureOf(ran));
  return capped(await withOlderEntries({ which, filters, text: withNote(ran.stdout, ran.stderr), run }));
}

/** The schemas of the filters, as the tools give them to the model. */
const FILTER_SCHEMAS = {
  date: {
    type: 'string',
    description:
      'One local year, month, ISO week or day: 2026, 2026-01, 2026-W02, 2026-01-11, a range of days with both ends included (2026-01-05..2026-01-11, as a week recap names its week), or today, yesterday, this-week, last-week, this-month, last-month, this-year or last-year.',
  },
  since: {
    type: 'string',
    description:
      'From this local day or time on: a day (2026-01-11), today, a number of days back (7d), or a time with an offset.',
  },
  until: {
    type: 'string',
    description: 'Up to and including this local day or time, in the same forms as since.',
  },
  project: {
    type: 'string',
    description: 'Only entries filed under this project. "." is the current project.',
  },
  branch: {
    type: 'string',
    description:
      'Only entries written on this branch (fix-retry). "." is the current branch. * and ? work as in a shell glob.',
  },
  commit: {
    type: 'string',
    description:
      'Only entries written at this commit: its hash, or the start of one (3f2a9c1). "." is the current commit.',
  },
  cwd: {
    type: 'string',
    description:
      'Only entries from this directory (~/Developer/my-lib) and the directories under it. * and ? match within one name of the path.',
  },
  host: {
    type: 'string',
    description: 'Only entries written on this machine (my-laptop). * and ? work as in a shell glob.',
  },
  user: {
    type: 'string',
    description: 'Only entries written by this account (me). * and ? work as in a shell glob.',
  },
  agent: {
    type: 'string',
    description:
      'Only entries of one agent (claude), of one model (claude-opus-5-5), or of both (claude/claude-opus-5-5). * and ? work as in a shell glob.',
  },
  limit: {
    type: 'integer',
    minimum: 1,
    maximum: MAX_LIMIT,
    description: `How many of the most recent matches to give. Default ${DEFAULT_LIMIT}, at most ${MAX_LIMIT}.`,
  },
  offset: {
    type: 'integer',
    minimum: 0,
    description: 'Skip this many of the most recent matches first, for the next page.',
  },
} as const;

/** The list tool, without its name, which each harness gives. */
export const LIST_TOOL = {
  description:
    'Lists journal entries, oldest first: one line each with id, project and summary, separated by tabs. With terms, it searches the summaries and the bodies, and each line ends with the body line that matched (empty when the summary matched). A last line says which offset gives the older matches that the limit left out. With by, it lists no entries but counts every match for each value of that field, one line each with the count and the value, and a last line with the total: use it for any count, and never count the lines of a list yourself.',
  inputSchema: {
    type: 'object',
    properties: {
      terms: {
        type: 'array',
        items: { type: 'string' },
        description:
          'Search terms. Each is an extended regex, as grep -E reads it, matched within one line and ignoring case. An entry must match every term: ["gif|vhs"] finds either word, ["codex", "trust"] finds both.',
      },
      fixed: { type: 'boolean', description: 'Read the terms as plain text, not as a regex.' },
      ...FILTER_SCHEMAS,
      by: {
        type: 'string',
        enum: [...BY_FIELDS],
        description:
          'Count the matches for each value of this field instead of listing them: project, branch, date (the local day), host, user or agent. Every match counts, so it takes no limit or offset.',
      },
    },
  },
} as const;

/** The read tool, without its name. */
export const READ_TOOL = {
  description:
    'Returns journal entries, separated by a blank line: the latest entry, entries by id, or every entry of a period, oldest first. Each entry is in full, frontmatter and body, or in the compact format: its list line (id, project and summary, separated by tabs) and then its body. One result holds only whole entries: for a period it keeps the newest and a last line names the offset of the older ones, and for ids a last line names the ids that did not fit.',
  inputSchema: {
    type: 'object',
    properties: {
      which: {
        type: 'array',
        items: { type: 'string' },
        minItems: 1,
        description:
          'One of: ["latest"]; one or more entry ids, each whole or a prefix that matches one entry; or one local period: ["today"], ["yesterday"], ["last-week"], ["last-month"], ["2026"], ["2026-10"], ["2026-W43"], ["2026-10-22"] or a range of days such as ["2026-10-19..2026-10-25"].',
      },
      project: FILTER_SCHEMAS.project,
      branch: FILTER_SCHEMAS.branch,
      commit: FILTER_SCHEMAS.commit,
      cwd: FILTER_SCHEMAS.cwd,
      host: FILTER_SCHEMAS.host,
      user: FILTER_SCHEMAS.user,
      agent: FILTER_SCHEMAS.agent,
      limit: {
        type: 'integer',
        minimum: 1,
        description:
          'For a period: only the most recent entries, this many. Without it, a period gives all its entries.',
      },
      offset: {
        type: 'integer',
        minimum: 0,
        description: 'For a period: skip this many of the most recent entries first, for the next page.',
      },
      format: {
        type: 'string',
        enum: READ_FORMATS,
        description:
          'full (the default) gives each entry with all of its frontmatter. compact gives its list line and its body, without the directory, host, user, agent, commit and session.',
      },
    },
    required: ['which'],
  },
} as const;

/**
 * The write tool, without its name. It takes only what the model knows: the
 * date, the project, the directory, the host, the user and the session come
 * from the CLI and the session.
 */
export const WRITE_TOOL = {
  description:
    'Writes one new journal entry for this session and answers with its id. The date, project, directory, host, user, agent and session are filled in.',
  inputSchema: {
    type: 'object',
    properties: {
      summary: {
        type: 'string',
        description:
          'One line, at most 200 characters unless the user set another limit, without double quotes: what happened and what it means, never a topic tag.',
      },
      body: {
        type: 'string',
        description:
          'Markdown, at most 4000 characters unless the user set another limit: what was decided, what was rejected and why, what is still open.',
      },
    },
    required: ['summary', 'body'],
  },
} as const;

/** What the recap tools take: a period, a project, and for a write the summary and the body. */
export type RecapInput = { [KEY in keyof typeof RECAP_WRITE_TOOL.inputSchema.properties]?: string };

/** A recap tool's input: only the values of the right type count. */
export function recapOf(input: InputOf<typeof RECAP_WRITE_TOOL>): RecapInput {
  const text = (value: unknown) => (typeof value === 'string' ? value : undefined);
  return {
    period: text(input.period),
    project: text(input.project),
    summary: text(input.summary),
    body: text(input.body),
  };
}

/** The period and the project flags of a recap command. The CLI resolves the period words and a project `.`, where the session works. */
function recapScopeArgs({ input, isPeriodRequired }: { input: RecapInput; isPeriodRequired: boolean }): Array<string> {
  const args: Array<string> = [];
  if (input.period !== undefined && input.period.trim() !== '') args.push(plain('period', input.period));
  else if (isPeriodRequired)
    throw new InputError('period is missing: a day, a week, a month or a year, or a word such as last-week');
  if (input.project !== undefined && input.project.trim() !== '')
    args.push('--project', plain('project', input.project));
  return args;
}

/** `recap list`: the state of each recap of one period, or without a period the recaps there are. */
export const recapListArgs = (input: RecapInput): Array<string> => [
  'recap',
  'list',
  ...recapScopeArgs({ input, isPeriodRequired: false }),
];

/** `recap read` of the recap of one period, for everything or for one project. */
export const recapReadArgs = (input: RecapInput): Array<string> => [
  'recap',
  'read',
  ...recapScopeArgs({ input, isPeriodRequired: true }),
];

/**
 * `recap write` of the recap of one period from its summary and body. The CLI
 * adds the bounds, the range of the entries and their count. It does not
 * sync: the caller does that on its own, as for an entry.
 */
export function recapWriteArgs(input: RecapInput): Array<string> {
  const scope = recapScopeArgs({ input, isPeriodRequired: true });
  const line = (input.summary ?? '').trim();
  const problem = summaryProblem(line) ?? (line.includes('\t') ? 'summary cannot contain a tab' : undefined);
  if (problem) throw new InputError(problem);
  const body = (input.body ?? '').trim();
  if (body === '') throw new InputError('body is empty');
  return ['recap', 'write', ...scope, `--summary=${line}`, `--body=${body}`, '--no-sync'];
}

/** The answer of the recap list tool. */
export async function recapListAnswer(input: { recap: RecapInput; run: RunCli }): Promise<string> {
  const ran = await input.run(recapListArgs(input.recap));
  if (ran.exitCode !== 0) throw new CliError(failureOf(ran));
  // Only the newlines go: the last column of a row is empty for a missing recap.
  return capped(ran.stdout.replace(/\n+$/, '') || 'There are no recaps yet.');
}

/** The answer of the recap read tool. Exit 1 is an answer: there is no recap of that period. */
export async function recapReadAnswer(input: { recap: RecapInput; run: RunCli }): Promise<string> {
  const ran = await input.run(recapReadArgs(input.recap));
  if (ran.exitCode === 1) return ran.stderr.trim() || 'There is no recap of that period.';
  if (ran.exitCode !== 0) throw new CliError(failureOf(ran));
  return capped(ran.stdout.trim());
}

/** The answer of the recap write tool: the file it saved. The caller syncs after it. */
export async function recapWriteAnswer(input: { recap: RecapInput; run: RunCli }): Promise<string> {
  const ran = await input.run(recapWriteArgs(input.recap));
  const path = ran.stdout.trim().split('\n').at(-1) ?? '';
  if (ran.exitCode !== 0 || !path.endsWith('.md')) throw new CliError(failureOf(ran));
  return `Saved the recap to ${path}.`;
}

/** The period of a recap, as the recap tools give it to the model. */
const RECAP_PERIOD = {
  type: 'string',
  description:
    'One local day, week, month or year: 2026-01-11, 2026-01-05..2026-01-11 (a week, by its first and last day), 2026-01, 2026, or today, yesterday, this-week, last-week, this-month, last-month, this-year or last-year. this-week and last-week start on the first day of the week of the user. 2026-W02 is the ISO week, from its Monday. The CLI resolves a word to the period it names.',
} as const;

/** The project of a recap, as the recap tools give it to the model. */
const RECAP_PROJECT = {
  type: 'string',
  description:
    'The recap of this one project. "." is the current project. Without it, the recap covers all entries of the period.',
} as const;

/** The recap list tool, without its name. */
export const RECAP_LIST_TOOL = {
  description:
    'Shows which recaps of a period exist and whether they are up to date. With a period, it gives key=value lines (period, since, until, timezone, and open=yes while the period has not ended), a blank line, and one line for each scope, separated by tabs: the scope ((all) or a project), the count of entries, the state (missing, fresh, or stale when entries changed after the recap) and the summary of the recap. Without a period, it lists the saved recaps, newest period first: period, scope and summary.',
  inputSchema: {
    type: 'object',
    properties: { period: RECAP_PERIOD, project: RECAP_PROJECT },
  },
} as const;

/** The recap read tool, without its name. */
export const RECAP_READ_TOOL = {
  description:
    'Returns the saved recap of one period in full: frontmatter (period, since, until, project, summary, the range of its entries and their count) and body.',
  inputSchema: {
    type: 'object',
    properties: { period: RECAP_PERIOD, project: RECAP_PROJECT },
    required: ['period'],
  },
} as const;

/** The recap write tool, without its name. The bounds, the entries and their count come from the CLI. */
export const RECAP_WRITE_TOOL = {
  description:
    'Saves the recap of one period, for all entries or for one project, and replaces the recap that was there. The bounds of the period, the range of its entries and their count are filled in. Answers with the path of the file.',
  inputSchema: {
    type: 'object',
    properties: {
      period: RECAP_PERIOD,
      project: RECAP_PROJECT,
      summary: {
        type: 'string',
        description:
          'One line, at most 200 characters unless the user set another limit, without double quotes or tabs: the main result of the period.',
      },
      body: {
        type: 'string',
        description: 'Markdown: one section for each thread of work, as the recap skill describes.',
      },
    },
    required: ['period', 'summary', 'body'],
  },
} as const;
