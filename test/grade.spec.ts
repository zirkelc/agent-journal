import { describe, expect, test } from 'vitest';
import type { Case, Placed } from '../eval/dataset.ts';
import { grade, recapPeriod, type Session } from '../eval/grade.ts';

/** A session of a recall case that only gives an answer. */
function sessionOf(answer: string): Session {
  const now = new Date('2026-11-25T10:00:00Z');
  return {
    answer,
    written: [],
    recaps: [],
    stray: [],
    start: now,
    end: now,
    expected: { cwd: '~/repo', host: 'host', user: 'user', agent: 'codex/model', sessionId: 's1' },
  };
}

describe('the eval grader', () => {
  test(`should read a typographic apostrophe in an answer as a plain one`, () => {
    // Arrange
    const test_: Case = {
      id: 'recall-near-miss',
      kind: 'recall',
      dir: 'repo',
      git: true,
      messages: ['Did we move the resellers to Stripe Connect?'],
      expect: { all: ["didn't"], negative: true },
      why: 'A question that assumes a change that never happened.',
    };

    // Act
    const result = grade(test_, sessionOf('We didn’t move them to Stripe Connect.'), []);

    // Assert
    expect(result.score).toBe(1);
  });
});

/** An entry of the eval journal at a local time. */
function placedAt(input: { id: string; date: Date; project?: string }): Placed {
  const day = new Date(input.date.getFullYear(), input.date.getMonth(), input.date.getDate());
  return {
    entry: { day: 0, time: '10:00', project: input.project, dir: 'repo', agent: 'claude', summary: 'S.', body: 'B.' },
    id: input.id,
    date: input.date,
    day,
  };
}

const RECAP_CASE: Case = {
  id: 'recap-yesterday',
  kind: 'recap',
  dir: 'repo',
  git: true,
  messages: ['Recap yesterday.'],
  expect: { recap: { period: 'yesterday', project: null }, all: ['reindex'], none: ['shard'] },
  modes: ['tools'],
  why: 'A global recap of one day.',
};

describe('the eval grader of a recap', () => {
  test(`should name the week before the week of the run by its first and last day, from Monday by default`, () => {
    // Arrange
    const now = new Date(2027, 0, 6, 12);

    // Act
    const period = recapPeriod({ period: 'last-week', now });

    // Assert
    expect(period).toEqual({ id: '2026-12-28..2027-01-03', from: new Date(2026, 11, 28), to: new Date(2027, 0, 4) });
  });

  test(`should start the week on the day it is given`, () => {
    // Arrange
    const now = new Date(2027, 0, 6, 12);

    // Act
    const period = recapPeriod({ period: 'last-week', now, weekStart: 0 });

    // Assert
    expect(period).toEqual({ id: '2026-12-27..2027-01-02', from: new Date(2026, 11, 27), to: new Date(2027, 0, 3) });
  });

  test(`should pass a recap of last week that starts on Sunday, as the locale of the machine gives it`, () => {
    // Arrange
    const start = new Date(2027, 0, 6, 10);
    const placed = [placedAt({ id: '2026-12-27T090000Z', date: new Date(2026, 11, 27, 10), project: 'nebula' })];
    const text =
      '---\nperiod: "2026-12-27..2027-01-02"\ncount: 1\n---\n\n### Reindex (done)\n\nEntries: 2026-12-27T090000Z\n';
    const weekly: Case = { ...RECAP_CASE, expect: { recap: { period: 'last-week', project: 'nebula' } } };

    // Act
    const result = grade(
      weekly,
      { ...sessionOf('Saved.'), start, recaps: [{ path: 'projects/nebula/2026-12-27..2027-01-02.md', text }] },
      placed,
    );

    // Assert
    expect(result.checks.filter((check) => !check.isPassed)).toEqual([]);
  });

  test(`should pass a global recap of yesterday that names every project and every entry`, () => {
    // Arrange
    const start = new Date(2026, 10, 25, 10);
    const placed = [
      placedAt({ id: '2026-11-24T090000Z', date: new Date(2026, 10, 24, 10), project: 'nebula' }),
      placedAt({ id: '2026-11-24T100000Z', date: new Date(2026, 10, 24, 11) }),
      placedAt({ id: '2026-11-25T090000Z', date: new Date(2026, 10, 25, 9), project: 'nebula' }),
    ];
    const text = [
      '---',
      'period: "2026-11-24"',
      'count: 2',
      '---',
      '',
      '### nebula: Reindex job (done)',
      '',
      'Moved the reindex.',
      '',
      'Entries: 2026-11-24T090000Z',
      '',
      '### Terminal font (done)',
      '',
      'Entries: 2026-11-24T100000Z',
      '',
    ].join('\n');

    // Act
    const result = grade(
      RECAP_CASE,
      { ...sessionOf('Saved.'), start, recaps: [{ path: '2026-11-24.md', text }] },
      placed,
    );

    // Assert
    expect(result.checks.filter((check) => !check.isPassed)).toEqual([]);
    expect(result.score).toBe(1);
  });

  test(`should fail a recap without a status in a heading and with an entry of another day`, () => {
    // Arrange
    const start = new Date(2026, 10, 25, 10);
    const placed = [placedAt({ id: '2026-11-24T090000Z', date: new Date(2026, 10, 24, 10), project: 'nebula' })];
    const text = '---\nperiod: "2026-11-24"\ncount: 1\n---\n\n### nebula: Reindex job\n\nEntries: 2026-11-25T090000Z\n';

    // Act
    const result = grade(
      RECAP_CASE,
      { ...sessionOf('Saved.'), start, recaps: [{ path: '2026-11-24.md', text }] },
      placed,
    );

    // Assert
    expect(result.checks.filter((check) => !check.isPassed).map((check) => check.name)).toEqual([
      'every thread heading ends with a status',
      'the Entries lines name only entries of the period',
      'the Entries lines name at least 90% of the entries of the period',
    ]);
  });

  describe('in parts', () => {
    const SPLIT_CASE: Case = {
      ...RECAP_CASE,
      expect: { recap: { period: 'yesterday', project: null, parts: { nebula: ['work 1'] } } },
    };
    const start = new Date(2026, 10, 25, 10);
    const placed = [
      placedAt({ id: '2026-11-24T090000Z', date: new Date(2026, 10, 24, 10), project: 'nebula' }),
      placedAt({ id: '2026-11-24T100000Z', date: new Date(2026, 10, 24, 11), project: 'nebula' }),
      placedAt({ id: '2026-11-24T110000Z', date: new Date(2026, 10, 24, 12), project: 'homelab' }),
      placedAt({ id: '2026-11-24T120000Z', date: new Date(2026, 10, 24, 13) }),
    ];
    /** A recap of 2026-11-24 with these threads, each a project (or null for none) and its entry ids. */
    const recapOf = (threads: Array<[string | null, Array<string>]>): string =>
      [
        '---',
        'period: "2026-11-24"',
        `count: ${new Set(threads.flatMap(([, ids]) => ids)).size}`,
        '---',
        '',
        ...threads.flatMap(([project, ids], index) => [
          `### ${project === null ? '' : `${project}: `}Work ${index} (done)`,
          '',
          `Entries: ${ids.join(', ')}`,
          '',
        ]),
      ].join('\n');
    const PART = recapOf([
      ['nebula', ['2026-11-24T090000Z']],
      ['nebula', ['2026-11-24T100000Z']],
    ]);

    test(`should pass a global recap with the recap of each part, and fewer threads of a part than its recap has`, () => {
      // Arrange
      const global = recapOf([
        ['nebula', ['2026-11-24T090000Z', '2026-11-24T100000Z']],
        ['homelab', ['2026-11-24T110000Z']],
        [null, ['2026-11-24T120000Z']],
      ]);

      // Act
      const result = grade(
        SPLIT_CASE,
        {
          ...sessionOf('Saved.'),
          start,
          recaps: [
            { path: '2026-11-24.md', text: global },
            { path: 'projects/nebula/2026-11-24.md', text: PART },
          ],
        },
        placed,
      );

      // Assert
      expect(result.checks.filter((check) => !check.isPassed)).toEqual([]);
    });

    test(`should fail a global recap without the recap of a part`, () => {
      // Arrange
      const global = recapOf([
        ['nebula', ['2026-11-24T090000Z', '2026-11-24T100000Z']],
        ['homelab', ['2026-11-24T110000Z']],
        [null, ['2026-11-24T120000Z']],
      ]);

      // Act
      const result = grade(
        SPLIT_CASE,
        { ...sessionOf('Saved.'), start, recaps: [{ path: '2026-11-24.md', text: global }] },
        placed,
      );

      // Assert
      expect(result.checks.filter((check) => !check.isPassed).map((check) => check.name)).toEqual([
        'saves 2 recaps',
        'saves the recap of the part recaps/projects/nebula/2026-11-24.md',
      ]);
    });

    test(`should fail a global recap that copies the threads of a part`, () => {
      // Arrange
      const global = recapOf([
        ['nebula', ['2026-11-24T090000Z']],
        ['nebula', ['2026-11-24T100000Z']],
        ['homelab', ['2026-11-24T110000Z']],
        [null, ['2026-11-24T120000Z']],
      ]);

      // Act
      const result = grade(
        SPLIT_CASE,
        {
          ...sessionOf('Saved.'),
          start,
          recaps: [
            { path: '2026-11-24.md', text: global },
            { path: 'projects/nebula/2026-11-24.md', text: PART },
          ],
        },
        placed,
      );

      // Assert
      expect(result.checks.filter((check) => !check.isPassed).map((check) => [check.name, check.detail])).toEqual([
        ['the merged recap has fewer threads of nebula than the recap of the part', '2 of 2'],
      ]);
    });

    test(`should fail a global recap that leaves out an entry outside the parts, and a part without the facts it must give`, () => {
      // Arrange
      const global = recapOf([
        ['nebula', ['2026-11-24T090000Z', '2026-11-24T100000Z']],
        ['homelab', ['2026-11-24T110000Z']],
      ]).replace('count: 3', 'count: 4');
      const part = recapOf([['nebula', ['2026-11-24T090000Z', '2026-11-24T100000Z']]]);

      // Act
      const result = grade(
        SPLIT_CASE,
        {
          ...sessionOf('Saved.'),
          start,
          recaps: [
            { path: '2026-11-24.md', text: global },
            { path: 'projects/nebula/2026-11-24.md', text: part },
          ],
        },
        placed,
      );

      // Assert
      expect(result.checks.filter((check) => !check.isPassed).map((check) => [check.name, check.detail])).toEqual([
        ['the part nebula says work 1', undefined],
        ['the Entries lines name at least 90% of the entries of the period', '3 of 4'],
        ['the Entries lines name every entry outside the parts', '2026-11-24T120000Z'],
      ]);
    });
  });

  test(`should pass a session that asks for the period of a recap that names none, and saves nothing`, () => {
    // Arrange
    const asking: Case = { ...RECAP_CASE, expect: { all: ['\\b(which|what)\\b.{0,40}\\bperiod\\b'] } };

    // Act
    const result = grade(asking, sessionOf('Which period should the recap cover?'), []);

    // Assert
    expect(result.checks.map((check) => [check.name, check.isPassed])).toEqual([
      ['saves no recap', true],
      ['writes no entry', true],
      ['says \\b(which|what)\\b.{0,40}\\bperiod\\b', true],
      ['writes entries only into the journal folder', true],
    ]);
  });
});
