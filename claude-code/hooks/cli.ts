/**
 * Everything the mod knows about the CLI's arguments and output. Pure: the calls
 * themselves are made where the engine is, and only the argv and the text pass
 * through here.
 */

import { isEntryId, sessionArgs } from '../lib/tools.js';

/** The limits, the arguments and the output of the journal tools, which the Codex server and the Pi extension share. */
export {
  BY_FIELDS,
  type ByField,
  capped,
  CliError,
  DEFAULT_LIMIT,
  type Filters,
  fitList,
  InputError,
  isCut,
  isEntryId,
  isPeriod,
  listArgs,
  MAX_LIMIT,
  MAX_OUTPUT,
  offsetOf,
  type Query,
  queryOf,
  readArgs,
  recapListAnswer,
  recapOf,
  recapReadAnswer,
  recapWriteAnswer,
  stringsOf,
  withNote,
  withOlder,
  withOlderEntries,
  writeArgs,
  writtenIdOf,
} from '../lib/tools.js';

/** One line of `list` down a pipe. */
export type Entry = {
  id: string;
  project: string;
  summary: string;
  /** The part of the body line a search matched on, only when there was a text to look for, and empty when the summary matched. */
  line?: string;
};

/**
 * `context`, the rules for writing the journal, for the session they are given
 * to. With tools, the variant that writes and reads through the plugin's tools
 * instead of files.
 */
export const contextArgs = (input: {
  cwd: string;
  sessionId: string | undefined;
  agent: string | undefined;
  hasTools?: boolean;
}): Array<string> => [
  'context',
  ...sessionArgs({ cwd: input.cwd, sessionId: input.sessionId, agent: input.agent }),
  ...(input.hasTools ? ['--tools'] : []),
];

/** `context --recall`, the text a reader of the journal is given, for the session the question comes from. */
export const recallArgs = (cwd: string, sessionId: string | undefined, agent: string | undefined): Array<string> => [
  'context',
  '--recall',
  ...sessionArgs({ cwd, sessionId, agent }),
];

/** `config`, for the journal directory. */
export const configArgs = (): Array<string> => ['config'];

/**
 * `sync`, which commits the journal folder, pulls and pushes it when the config
 * turns it on. Without `isPull`, it pulls only when the push is rejected.
 */
export const syncArgs = (isPull = true): Array<string> => (isPull ? ['sync'] : ['sync', '--no-pull']);

/** What `sync` prints when the config leaves it off. */
export const SYNC_OFF = 'sync is off';

/** The exit code of a `sync` that committed but could not pull or push. */
export const SYNC_REMOTE_FAILED = 3;

/** The journal directory from `config`'s `key=value` lines. */
export function journalDirOf(stdout: string): string | undefined {
  const match = /^journal_dir=(.+)$/m.exec(stdout);
  return match?.[1];
}

/**
 * The zone whose days the CLI uses, from `config`'s lines, so that the pane
 * groups entries by the same days. None when the line is missing or names a
 * zone that this runtime does not know.
 */
export function timeZoneOf(stdout: string): string | undefined {
  const zone = /^timezone=(.+)$/m.exec(stdout)?.[1];
  if (!zone) return undefined;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone });
    return zone;
  } catch {
    return undefined;
  }
}

/** Whether `config`'s lines turn sync on. */
export const isSyncOnOf = (stdout: string): boolean => /^sync=git$/m.test(stdout);

/**
 * The entries of `list` down a pipe: id, project and summary, one tab apart,
 * and the matching line as a fourth column when there was a text to look for.
 */
export function entriesOf(stdout: string): Array<Entry> {
  const entries: Array<Entry> = [];
  for (const text of stdout.split('\n')) {
    const [id = '', project = '', summary = '', line] = text.split('\t');
    if (!isEntryId(id)) continue;
    entries.push({ id, project, summary, ...(line !== undefined ? { line } : {}) });
  }
  return entries;
}

/**
 * Text from outside as the drawing takes it: control and format characters
 * removed, since the render tree refuses them, and tabs as spaces.
 */
export const sanitize = (text: string): string =>
  text
    .split('\n')
    .map((line) => line.replaceAll('\t', '  ').replace(/[\p{Cc}\p{Cf}]/gu, ''))
    .join('\n');
