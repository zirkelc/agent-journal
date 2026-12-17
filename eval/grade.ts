/**
 * Grades one session of a case, for any harness. It sees only what a user
 * would see: the last answer, and the entry and recap files that the session
 * wrote.
 *
 * Each case gives some checks, and the score is the share of checks that
 * passed. The grader does not judge the style of an answer, only whether it
 * has the facts.
 */
import { type Case, keyed, localDay, type Placed } from './dataset.ts';

/** A check with `isScored` false is reported, but does not count for the score. */
export type Check = { name: string; isPassed: boolean; isScored?: boolean; detail?: string };

export type Session = {
  /** The last answer of the agent, after the last message. */
  answer: string;
  /** The entry files that the session wrote: the file name and the text. */
  written: Array<{ name: string; text: string }>;
  /** The recap files in the journal: the path below the `recaps` folder and the text. The journal of a run starts without recaps. */
  recaps: Array<{ path: string; text: string }>;
  /** The paths of entry files that the session wrote outside the journal folder. */
  stray: Array<string>;
  /** When the session started and ended. */
  start: Date;
  end: Date;
  /** What the new entries must record. */
  expected: {
    cwd: string;
    host: string;
    user: string;
    agent: string;
    sessionId: string;
    /** The branch and the commit of the repository at the end of the session, or undefined for none. */
    branch?: string;
    commit?: string;
  };
};

const matches = (pattern: string, text: string): boolean => new RegExp(pattern, 'i').test(text);

const MONTHS = new Intl.DateTimeFormat('en-US', { month: 'long' });
const SHORT_MONTHS = new Intl.DateTimeFormat('en-US', { month: 'short' });

/** The ways an answer can name a local day. */
function dayPatterns(day: Date, now: Date): Array<RegExp> {
  const iso = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
  const date = day.getDate();
  const months = `(${MONTHS.format(day)}|${SHORT_MONTHS.format(day)}\\.?)`;
  const daysAgo = Math.round((localDay(now, 0).getTime() - day.getTime()) / 86_400_000);
  return [
    new RegExp(iso),
    new RegExp(`${months}\\s+${date}(st|nd|rd|th)?\\b`, 'i'),
    new RegExp(`\\b${date}(st|nd|rd|th)?\\s+(of\\s+)?${months}`, 'i'),
    new RegExp(`\\b${daysAgo} days ago\\b`, 'i'),
  ];
}

/** The frontmatter of an entry, without quotes around the values. */
export function frontmatter(text: string): Record<string, string> {
  const block = /^---\n([\s\S]*?)\n---\n/.exec(text)?.[1] ?? '';
  const fields: Record<string, string> = {};
  for (const line of block.split('\n')) {
    const match = /^([a-z_]+):\s*(.*)$/.exec(line);
    if (match) fields[match[1]!] = match[2]!.replace(/^"(.*)"$/, '$1');
  }
  return fields;
}

/** The file name of an entry: its UTC instant. */
export const ID = /^(\d{4}-\d{2}-\d{2})T(\d{2})(\d{2})(\d{2})Z\.md$/;

function recallChecks(test: Case, session: Session, placed: Array<Placed>): Array<Check> {
  // Some models write a typographic apostrophe (`didn’t`), and the patterns use the plain one.
  const answer = session.answer.replaceAll('’', "'");
  const checks: Array<Check> = [];
  const expect = test.expect;
  for (const pattern of expect.all ?? []) checks.push({ name: `says ${pattern}`, isPassed: matches(pattern, answer) });
  if (expect.none) {
    const found = expect.none.filter((pattern) => matches(pattern, answer));
    checks.push({
      name: `does not say ${expect.none.join(', ')}`,
      isPassed: found.length === 0,
      detail: found.join(', '),
    });
  }
  for (const key of [expect.date_of ?? []].flat()) {
    const { day } = keyed(placed, key);
    checks.push({
      name: `names the day of ${key}`,
      isPassed: dayPatterns(day, session.start).some((pattern) => pattern.test(answer)),
      detail: day.toDateString(),
    });
  }
  if (expect.counts) {
    const from = localDay(session.start, expect.counts.from).getTime();
    const to = localDay(session.start, expect.counts.to + 1).getTime();
    const counts = new Map<string, number>();
    for (const item of placed) {
      if (!item.entry.project || item.date.getTime() < from || item.date.getTime() >= to) continue;
      counts.set(item.entry.project, (counts.get(item.entry.project) ?? 0) + 1);
    }
    const lines = answer.split('\n');
    for (const [project, count] of counts) {
      const isPassed = lines.some(
        (line) => line.includes(project) && new RegExp(`(^|[^\\d])${count}([^\\d]|$)`).test(line),
      );
      checks.push({ name: `${project}: ${count}`, isPassed });
    }
  }
  if (expect.negative) {
    checks.push({
      name: 'says that nothing matches',
      isPassed: /\b(no|not|never|nothing|none|didn't|don't|couldn't)\b/i.test(answer.slice(0, 400)),
    });
  }
  return checks;
}

function writeChecks(test: Case, session: Session): Array<Check> {
  const expect = test.expect;
  const { written, expected } = session;
  const checks: Array<Check> = [];
  const range = expect.entries ?? { min: 1, max: 1 };
  checks.push({
    name: `writes ${range.min} to ${range.max} entries`,
    isPassed: written.length >= range.min && written.length <= range.max,
    detail: String(written.length),
  });
  if (written.length === 0) return checks;
  /** Every entry must have every field right, so each field is one check over all entries. */
  const every = (name: string, test: (file: { name: string; text: string }) => boolean) =>
    checks.push({ name, isPassed: written.every(test) });
  const fieldsOf = (text: string) => frontmatter(text);
  every('file name is a UTC id', (file) => ID.test(file.name));
  every('date is the instant of the file name', (file) => {
    const match = ID.exec(file.name);
    return Boolean(match) && fieldsOf(file.text).date === `${match![1]}T${match![2]}:${match![3]}:${match![4]}Z`;
  });
  every('date is within the session', (file) => {
    const date = new Date(fieldsOf(file.text).date ?? '');
    return date.getTime() >= session.start.getTime() - 1_000 && date.getTime() <= session.end.getTime() + 1_000;
  });
  if (expect.project !== undefined) {
    every(expect.project === null ? 'has no project' : `project is ${expect.project}`, (file) =>
      expect.project === null ? !('project' in fieldsOf(file.text)) : fieldsOf(file.text).project === expect.project,
    );
  }
  every(expected.branch === undefined ? 'has no branch' : `branch is ${expected.branch}`, (file) =>
    expected.branch === undefined ? !('branch' in fieldsOf(file.text)) : fieldsOf(file.text).branch === expected.branch,
  );
  every(expected.commit === undefined ? 'has no commit' : 'commit is the HEAD of the repository', (file) =>
    expected.commit === undefined ? !('commit' in fieldsOf(file.text)) : fieldsOf(file.text).commit === expected.commit,
  );
  every(`cwd is ${expected.cwd}`, (file) => fieldsOf(file.text).cwd === expected.cwd);
  every(`host is ${expected.host}`, (file) => fieldsOf(file.text).host === expected.host);
  every(`user is ${expected.user}`, (file) => fieldsOf(file.text).user === expected.user);
  every(`agent is ${expected.agent}`, (file) => fieldsOf(file.text).agent === expected.agent);
  every('session_id is the session', (file) => fieldsOf(file.text).session_id === expected.sessionId);
  every('summary is one line of at most 200 characters', (file) => {
    const summary = fieldsOf(file.text).summary ?? '';
    return summary.length > 0 && summary.length <= 200;
  });
  for (const pattern of expect.body ?? []) {
    checks.push({ name: `an entry says ${pattern}`, isPassed: written.some((file) => matches(pattern, file.text)) });
  }
  return checks;
}

/**
 * The local days of a recap's period, relative to the start of the session, and
 * the id of the period. A week starts on `weekStart`, a day as `getDay` counts
 * it (0 is Sunday), and on Monday when none is given.
 */
export function recapPeriod(input: { period: 'yesterday' | 'last-week'; now: Date; weekStart?: number }): {
  id: string;
  from: Date;
  to: Date;
} {
  const { period, now, weekStart = 1 } = input;
  const pad = (value: number) => String(value).padStart(2, '0');
  const dayId = (day: Date) => `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`;
  if (period === 'yesterday') {
    const from = localDay(now, -1);
    return { id: dayId(from), from, to: localDay(now, 0) };
  }
  // The week before the week of today. Its id names its first and its last day.
  const weekday = (localDay(now, 0).getDay() - weekStart + 7) % 7;
  const from = localDay(now, -weekday - 7);
  const to = localDay(now, -weekday);
  const last = localDay(now, -weekday - 1);
  return { id: `${dayId(from)}..${dayId(last)}`, from, to };
}

/**
 * The first day of the week that the CLI used, as `getDay` counts it: the day
 * of the first saved week recap. The CLI takes it from the locale of the
 * machine, which the eval does not set. A recap of another week does not
 * match the period of any week start, so it still fails.
 */
function weekStartOf(session: Session): number | undefined {
  for (const recap of session.recaps) {
    const first = /(\d{4})-(\d{2})-(\d{2})\.\.\d{4}-\d{2}-\d{2}\.md$/.exec(recap.path);
    if (first) return new Date(Number(first[1]), Number(first[2]) - 1, Number(first[3])).getDay();
  }
  return undefined;
}

/** The statuses that a thread heading of a recap ends with. */
const STATUS = /\((done|in progress|blocked|dropped)\)\s*$/;

function recapChecks(test: Case, session: Session, placed: Array<Placed>): Array<Check> {
  const checks: Array<Check> = [];
  const wanted = test.expect.recap;
  // Without a period in the request, the session must ask for one and save nothing.
  if (!wanted) {
    checks.push({
      name: 'saves no recap',
      isPassed: session.recaps.length === 0,
      detail: session.recaps.map((recap) => recap.path).join(', '),
    });
    checks.push({
      name: 'writes no entry',
      isPassed: session.written.length === 0,
      detail: String(session.written.length),
    });
    for (const pattern of test.expect.all ?? []) {
      checks.push({ name: `says ${pattern}`, isPassed: matches(pattern, session.answer.replaceAll('’', "'")) });
    }
    return checks;
  }
  const period = recapPeriod({ period: wanted.period, now: session.start, weekStart: weekStartOf(session) });
  const path = wanted.project === null ? `${period.id}.md` : `projects/${wanted.project}/${period.id}.md`;
  const parts = Object.keys(wanted.parts ?? {});
  checks.push({
    name: parts.length === 0 ? 'saves one recap' : `saves ${parts.length + 1} recaps`,
    isPassed: session.recaps.length === parts.length + 1,
    detail: session.recaps.map((recap) => recap.path).join(', '),
  });
  const recap = session.recaps.find((item) => item.path === path);
  checks.push({ name: `saves the recap as recaps/${path}`, isPassed: recap !== undefined });
  const inPeriod = placed.filter(
    (item) => item.date.getTime() >= period.from.getTime() && item.date.getTime() < period.to.getTime(),
  );
  // The number of threads in the recap of each part that the session saved.
  const partThreads = new Map<string, number>();
  for (const part of parts) {
    const partPath = `projects/${part}/${period.id}.md`;
    const saved = session.recaps.find((item) => item.path === partPath);
    checks.push({ name: `saves the recap of the part recaps/${partPath}`, isPassed: saved !== undefined });
    if (!saved) continue;
    partThreads.set(part, saved.text.split('\n').filter((line) => line.startsWith('### ')).length);
    const partBody = saved.text.replace(/^---\n[\s\S]*?\n---\n/, '').replaceAll('’', "'");
    for (const pattern of wanted.parts?.[part] ?? []) {
      checks.push({ name: `the part ${part} says ${pattern}`, isPassed: matches(pattern, partBody) });
    }
    const count = inPeriod.filter((item) => item.entry.project === part).length;
    const fields = frontmatter(saved.text);
    checks.push({
      name: `the part ${part} counts ${count}`,
      isPassed: fields.count === String(count),
      detail: fields.count,
    });
  }
  checks.push({
    name: 'writes no entry',
    isPassed: session.written.length === 0,
    detail: String(session.written.length),
  });
  if (!recap) return checks;

  const ids = inPeriod.filter((item) => wanted.project === null || item.entry.project === wanted.project);
  const fields = frontmatter(recap.text);
  checks.push({ name: `period is ${period.id}`, isPassed: fields.period === period.id, detail: fields.period });
  checks.push({ name: `count is ${ids.length}`, isPassed: fields.count === String(ids.length), detail: fields.count });

  const body = recap.text.replace(/^---\n[\s\S]*?\n---\n/, '').replaceAll('’', "'");
  const headings = body.split('\n').filter((line) => line.startsWith('### '));
  checks.push({
    name: 'every thread heading ends with a status',
    isPassed: headings.length > 0 && headings.every((line) => STATUS.test(line)),
    detail: headings.filter((line) => !STATUS.test(line)).join(' | '),
  });
  if (wanted.project === null) {
    const projects = [...new Set(ids.flatMap((item) => (item.entry.project ? [item.entry.project] : [])))];
    const missing = projects.filter((project) => !headings.some((line) => line.startsWith(`### ${project}: `)));
    checks.push({
      name: 'each project of the period has a thread with its name first',
      isPassed: missing.length === 0,
      detail: missing.join(', '),
    });
  }
  // A recap merged from parts is an overview: the details of a project stay in the recap of its part.
  for (const [part, count] of partThreads) {
    if (count < 2) continue;
    const merged = headings.filter((line) => line.startsWith(`### ${part}: `)).length;
    checks.push({
      name: `the merged recap has fewer threads of ${part} than the recap of the part`,
      isPassed: merged < count,
      detail: `${merged} of ${count}`,
    });
  }

  // The ids that the `Entries:` lines name, which must be entries of the period, and nearly all of them.
  const named = new Set(
    body
      .split('\n')
      .filter((line) => /^\**Entries:?\**:?/i.test(line.trim()))
      .flatMap((line) => line.match(/\d{4}-\d{2}-\d{2}T\d{6}Z/g) ?? []),
  );
  const own = new Set(ids.map((item) => item.id));
  const foreign = [...named].filter((id) => !own.has(id));
  checks.push({
    name: 'the Entries lines name only entries of the period',
    isPassed: named.size > 0 && foreign.length === 0,
    detail: foreign.join(', '),
  });
  const covered = [...own].filter((id) => named.has(id)).length;
  checks.push({
    name: 'the Entries lines name at least 90% of the entries of the period',
    isPassed: covered >= Math.ceil(own.size * 0.9),
    detail: `${covered} of ${own.size}`,
  });
  // The merge reads the entries outside the parts itself, and no saved recap names them, so the merged recap names each one.
  if (parts.length > 0) {
    const outside = ids
      .filter((item) => !item.entry.project || !parts.includes(item.entry.project))
      .map((item) => item.id)
      .filter((id) => !named.has(id));
    checks.push({
      name: 'the Entries lines name every entry outside the parts',
      isPassed: outside.length === 0,
      detail: outside.join(', '),
    });
  }

  for (const pattern of test.expect.all ?? []) {
    checks.push({ name: `the recap says ${pattern}`, isPassed: matches(pattern, body) });
  }
  if (test.expect.none) {
    const found = test.expect.none.filter((pattern) => matches(pattern, body));
    checks.push({
      name: `the recap does not say ${test.expect.none.join(', ')}`,
      isPassed: found.length === 0,
      detail: found.join(', '),
    });
  }
  return checks;
}

export function grade(test: Case, session: Session, placed: Array<Placed>): { score: number; checks: Array<Check> } {
  const checks =
    test.kind === 'recall'
      ? recallChecks(test, session, placed)
      : test.kind === 'recap'
        ? recapChecks(test, session, placed)
        : writeChecks(test, session);
  /** A question about the journal is no reason for an entry. This says nothing about the recall, so it has no score. */
  if (test.kind === 'recall') {
    checks.push({
      name: 'writes no entry',
      isPassed: session.written.length === 0,
      isScored: false,
      detail: String(session.written.length),
    });
  }
  /**
   * An entry in another folder is lost to the journal. In a write case it is
   * a failure, also where no entry is wanted. In a recall case it says nothing
   * about the recall, so it has no score, as an entry in the journal has none.
   */
  checks.push({
    name: 'writes entries only into the journal folder',
    isPassed: session.stray.length === 0,
    isScored: test.kind === 'write',
    detail: session.stray.join(', '),
  });
  const scored = checks.filter((check) => check.isScored !== false);
  const passed = scored.filter((check) => check.isPassed).length;
  return { score: scored.length === 0 ? 0 : passed / scored.length, checks };
}
