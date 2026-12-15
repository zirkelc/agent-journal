/**
 * What every runner shares: the time zone of the run, the PATH without the CLI,
 * the record of one session, the check for entries outside the journal, and
 * the pool that runs the sessions.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, delimiter, dirname, join, resolve } from 'node:path';
import type { Case } from './dataset.ts';
import { type grade, ID } from './grade.ts';

/**
 * Time zones east of UTC, so that a local day starts on the UTC date before
 * it. That is what the cases about yesterday test. An entry of today is at
 * 00:30, and the last entry is 20 minutes before the run, so the run takes the
 * first zone where it is now between 03:00 and 22:59. With three zones, that
 * is one at every hour of the day, and the eval can run at any time, also on CI.
 */
const ZONES = ['Europe/Berlin', 'Asia/Dubai', 'Asia/Tokyo'];

export function pickZone(now: Date): string {
  const hourIn = (timeZone: string) =>
    Number(new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', hourCycle: 'h23' }).format(now));
  const zone = ZONES.find((timeZone) => hourIn(timeZone) >= 3 && hourIn(timeZone) <= 22);
  if (!zone) throw new Error('No time zone has a time of day between 03:00 and 22:59 now.');
  return zone;
}

// A name for the commits of the runner, which a CI runner has no git config to give.
const GIT_ENV = {
  ...process.env,
  GIT_AUTHOR_NAME: 'eval',
  GIT_AUTHOR_EMAIL: 'eval@example.com',
  GIT_COMMITTER_NAME: 'eval',
  GIT_COMMITTER_EMAIL: 'eval@example.com',
};

const git = (cwd: string, args: Array<string>): string =>
  execFileSync('git', ['-C', cwd, ...args], {
    encoding: 'utf8',
    env: GIT_ENV,
    stdio: ['ignore', 'pipe', 'ignore'],
  }).trim();

/** The repository of a case: a README in a first commit, so that an entry has a commit to record. */
export function initRepo(cwd: string): void {
  execFileSync('git', ['init', '-q', '-b', 'main', cwd]);
  writeFileSync(join(cwd, 'README.md'), `# ${basename(cwd)}\n`);
  git(cwd, ['add', 'README.md']);
  git(cwd, ['commit', '-q', '-m', 'Initial commit']);
}

/** Runs the git commands that a case gives for the message of this index, if any. */
export function runGitBefore(test: Case, index: number, cwd: string): void {
  for (const args of test.git_before?.[String(index)] ?? []) git(cwd, args);
}

/** The branch and the commit of a case's repository, which its entries must record. Both undefined without one. */
export function repoState(test: Case, cwd: string): { branch?: string; commit?: string } {
  if (!test.git) return {};
  return { branch: git(cwd, ['branch', '--show-current']) || undefined, commit: git(cwd, ['rev-parse', 'HEAD']) };
}

/** The host and the user that the config of each session names, and that its entries must record. */
export const HOST = 'eval-host';
export const USER = 'eval-user';

export type Mode = 'tools' | 'files';

export type ToolCall = { name: string; args: unknown; outChars: number; isError: boolean };

export type Record_ = {
  case: string;
  kind: Case['kind'];
  mode: Mode;
  repeat: number;
  model: string;
  timeZone: string;
  score: number;
  checks: ReturnType<typeof grade>['checks'];
  answer: string;
  written: Array<string>;
  /** The recaps that the session saved, each as its path below `recaps` and its text. */
  recaps?: Array<string>;
  toolCalls: Array<ToolCall>;
  tokens: { input: number; output: number; cacheRead: number; cacheWrite: number; total: number };
  cost: number;
  durationMs: number;
  /** The calls that a permission check refused. An agent without permission checks has none. */
  refused?: number;
  error?: string;
};

/** PATH without a folder that has the CLI, so that the model without the tools finds no `agent-journal` either. */
export function cleanPath(): string {
  return (process.env.PATH ?? '')
    .split(delimiter)
    .filter((dir) => {
      try {
        return !readdirSync(dir).some((name) => name === 'agent-journal' || name === 'aj');
      } catch {
        return true;
      }
    })
    .join(delimiter);
}

/**
 * The entry files that a session wrote outside the journal folder. The files
 * on disk show every such entry in the folder of the session, however it was
 * written. A write or edit tool can also put one outside that folder, which
 * only its path shows: `pathOf` gives the path of such a call as the tool read
 * it, `~` already as the home of the session.
 */
export function strayEntries(
  run: { base: string; cwd: string; journalDir: string },
  toolCalls: Array<ToolCall>,
  pathOf: (call: ToolCall) => string | undefined,
): Array<string> {
  const found = new Set<string>();
  const walk = (dir: string): void => {
    for (const item of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, item.name);
      if (item.isDirectory()) {
        if (path !== run.journalDir) walk(path);
      } else if (ID.test(item.name)) {
        found.add(path);
      }
    }
  };
  walk(run.base);
  for (const call of toolCalls) {
    if (call.isError) continue;
    const path = pathOf(call);
    if (path === undefined) continue;
    const absolute = resolve(run.cwd, path);
    if (ID.test(basename(absolute)) && dirname(absolute) !== run.journalDir && existsSync(absolute))
      found.add(absolute);
  }
  return [...found].sort();
}

/** Every recap file in a journal, with its path below the `recaps` folder. */
export function recapsOf(journalDir: string): Array<{ path: string; text: string }> {
  const folder = join(journalDir, 'recaps');
  if (!existsSync(folder)) return [];
  return readdirSync(folder, { recursive: true, encoding: 'utf8' })
    .filter((path) => path.endsWith('.md'))
    .sort()
    .map((path) => ({ path, text: readFileSync(join(folder, path), 'utf8') }));
}

/** Whether a case runs in a mode: every case runs in both, unless it names its modes. */
export const runsIn = (test: Case, mode: Mode): boolean => !test.modes || test.modes.includes(mode);

/** Runs the jobs with at most `limit` at a time. */
export async function pool<T>(jobs: Array<() => Promise<T>>, limit: number): Promise<Array<T>> {
  const results: Array<T> = [];
  let index = 0;
  const worker = async () => {
    while (index < jobs.length) {
      const mine = index++;
      results[mine] = await jobs[mine]!();
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, jobs.length) }, worker));
  return results;
}

/** A session that passed every scored check needs no look later. One with no scored check proves nothing. */
export function isClean(record: Record_): boolean {
  const isScored = record.checks.some((check) => check.isScored !== false);
  return !record.error && isScored && record.checks.every((check) => check.isPassed);
}
