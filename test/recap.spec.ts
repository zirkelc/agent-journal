import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { configure, type Entry, fails, type Fixture, fixture, output, run, seed } from './helpers.ts';

/**
 * Wednesday the 5th of August 2026 at 14:00 in Berlin, in a locale whose weeks
 * start on Monday. The language `zz` is installed nowhere, so the week start
 * comes from the region in the name.
 */
const NOW = {
  AGENT_JOURNAL_NOW: String(Date.parse('2026-08-05T12:00:00Z') / 1_000),
  TZ: 'Europe/Berlin',
  LC_ALL: 'zz_DE.UTF-8',
};

/** Entries of the weeks from Monday the 27th of July and from Monday the 3rd of August, in two projects and outside any. */
const ENTRIES: Array<Entry> = [
  { stem: '2026-07-31T090000Z', project: 'nebula', summary: 'Moved the cache key.' },
  { stem: '2026-08-03T091500Z', project: 'nebula', summary: 'Reverted the cache key change.' },
  { stem: '2026-08-03T150000Z', project: 'atlas', summary: 'Tried a vhs tape for the demo.' },
  { stem: '2026-08-04T100000Z', project: 'nebula', summary: 'Recorded the README GIF.' },
  { stem: '2026-08-04T120000Z', summary: 'Cleaned up the dotfiles.' },
];

/** `recap` with the clock and the zone of NOW, unless the case gives its own. */
function recap(store: Fixture, args: Array<string>, options: { stdin?: string; env?: Record<string, string> } = {}) {
  return run(store, ['recap', ...args], { env: { ...NOW, ...options.env }, stdin: options.stdin });
}

/** A recap written with a summary and a body. */
function write(store: Fixture, period: string, project?: string): string {
  const scope = project ? ['--project', project] : [];
  return recap(store, ['write', period, ...scope, '--summary', `Recap of ${period}.`, '--no-sync'], {
    stdin: '### Cache key (done)\n\nReverted.\n',
  }).trim();
}

/** The key=value lines before the blank line, and the rows after it, as columns. */
function listed(text: string): { head: Record<string, string>; rows: Array<Array<string>> } {
  const [head = '', body = ''] = text.split('\n\n');
  return {
    head: Object.fromEntries(head.split('\n').map((line) => [line.split('=')[0], line.slice(line.indexOf('=') + 1)])),
    rows: body
      .split('\n')
      .filter((line) => line !== '')
      .map((line) => line.split('\t')),
  };
}

describe('recap write', () => {
  test(`should save a global recap with the period, its bounds, the range of its entries and their count`, () => {
    // Arrange
    const store = fixture();
    seed(store, ENTRIES);

    // Act
    const path = write(store, '2026-08-03..2026-08-09');

    // Assert
    expect(path).toBe(join(store.journalDir, 'recaps', '2026-08-03..2026-08-09.md'));
    expect(readFileSync(path, 'utf8')).toBe(
      [
        '---',
        'period: "2026-08-03..2026-08-09"',
        'since: 2026-08-03T00:00:00+02:00',
        'until: 2026-08-09T23:59:59+02:00',
        'summary: "Recap of 2026-08-03..2026-08-09."',
        'entries: "2026-08-03T091500Z..2026-08-04T120000Z"',
        'count: 4',
        '---',
        '',
        '### Cache key (done)',
        '',
        'Reverted.',
        '',
      ].join('\n'),
    );
  });

  test(`should save a project recap in the folder of the project, with only its entries`, () => {
    // Arrange
    const store = fixture();
    seed(store, ENTRIES);

    // Act
    const path = write(store, '2026-08-03..2026-08-09', 'nebula');

    // Assert
    expect(path).toBe(join(store.journalDir, 'recaps', 'projects', 'nebula', '2026-08-03..2026-08-09.md'));
    const text = readFileSync(path, 'utf8');
    expect(text).toContain('project: "nebula"\n');
    expect(text).toContain('entries: "2026-08-03T091500Z..2026-08-04T100000Z"\ncount: 2\n');
  });

  test(`should take the project of the current directory for --project .`, () => {
    // Arrange
    const store = fixture();
    seed(store, [{ stem: '2026-08-04T100000Z', project: 'repo', summary: 'Work in the repo.' }]);

    // Act
    const path = run(store, ['recap', 'write', '2026-08-04', '--project', '.', '--summary', 'A day.', '--no-sync'], {
      at: store.repo,
      env: NOW,
      stdin: 'Body.\n',
    }).trim();

    // Assert
    expect(path).toBe(join(store.journalDir, 'recaps', 'projects', 'repo', '2026-08-04.md'));
  });

  test.each([
    ['yesterday', '2026-08-04'],
    ['this-week', '2026-08-03..2026-08-09'],
    ['last-week', '2026-07-27..2026-08-02'],
    ['last-month', '2026-07'],
    ['this-year', '2026'],
  ])(`should save the period %s under its id %s`, (word, id) => {
    // Arrange
    const store = fixture();
    seed(store, ENTRIES);

    // Act
    const path = write(store, word);

    // Assert
    expect(path).toBe(join(store.journalDir, 'recaps', `${id}.md`));
    expect(readFileSync(path, 'utf8')).toContain(`period: "${id}"\n`);
  });

  test.each([
    ['this-week', 'zz_US.UTF-8', '2026-08-02..2026-08-08'],
    ['last-week', 'zz_US.UTF-8', '2026-07-26..2026-08-01'],
    ['this-week', 'zz_EG.UTF-8', '2026-08-01..2026-08-07'],
  ])(`should start %s on the first day of the week of the locale %s, as %s`, (word, locale, id) => {
    // Arrange
    const store = fixture();
    seed(store, ENTRIES);

    // Act
    const result = listed(recap(store, ['list', word], { env: { LC_ALL: locale } }));

    // Assert
    expect(result.head.period).toBe(id);
  });

  test(`should start a week on the first day of the country of the time zone when the locale names no region`, () => {
    // Arrange
    const store = fixture();

    // Act
    const result = listed(recap(store, ['list', 'this-week'], { env: { LC_ALL: 'C', TZ: 'America/New_York' } }));

    // Assert
    expect(result.head.period).toBe('2026-08-02..2026-08-08');
  });

  test(`should take an ISO week id as the week from its Monday to its Sunday`, () => {
    // Arrange
    const store = fixture();
    seed(store, ENTRIES);

    // Act
    const path = recap(store, ['write', '2026-W32', '--summary', 'Week 32.', '--no-sync'], {
      env: { LC_ALL: 'zz_US.UTF-8' },
      stdin: 'Body.\n',
    }).trim();

    // Assert
    expect(path).toBe(join(store.journalDir, 'recaps', '2026-08-03..2026-08-09.md'));
  });

  test.each(['2026-08-03..2026-08-08', '2026-08-03..2026-08-10', '2026-08-09..2026-08-03', '2026-08-03..2026-02-31'])(
    `should refuse the range %s, which is not one week`,
    (period) => {
      // Arrange
      const store = fixture();
      seed(store, ENTRIES);

      // Act
      const result = fails(store, ['recap', 'list', period], { env: NOW });

      // Assert
      expect(result.status).toBe(2);
    },
  );

  test(`should replace the recap of the same period and scope`, () => {
    // Arrange
    const store = fixture();
    seed(store, ENTRIES);
    write(store, '2026-08-03..2026-08-09');

    // Act
    const path = recap(store, ['write', '2026-08-03..2026-08-09', '--summary', 'Second.', '--no-sync'], {
      stdin: 'New.\n',
    }).trim();

    // Assert
    expect(readFileSync(path, 'utf8')).toContain('summary: "Second."\n');
    expect(readFileSync(path, 'utf8')).toContain('\nNew.\n');
  });

  test.each([
    [['write', '2026-W30', '--summary', 'Empty week.'], 'Body.\n'],
    [['write', '2026-08-03..2026-08-09', '--summary', 'No body.'], ''],
    [['write', '2026-08-03..2026-08-09', '--summary', 'x'.repeat(201)], 'Body.\n'],
    [['write', '2026-08-03..2026-08-09', '--summary', 'Said "done".'], 'Body.\n'],
    [['write', '2026-08-03..2026-08-09'], 'Body.\n'],
    [['write', '2026-08-03..2026-08-09', '--project', '../x', '--summary', 'Escapes.'], 'Body.\n'],
    [['write', '2026-W54', '--summary', 'No such week.'], 'Body.\n'],
  ])(`should refuse %j`, (args, stdin) => {
    // Arrange
    const store = fixture();
    seed(store, ENTRIES);

    // Act
    const result = fails(store, ['recap', ...args, '--no-sync'], { env: NOW, stdin });

    // Assert
    expect(result.status).not.toBe(0);
    expect(existsSync(join(store.journalDir, 'recaps'))).toBe(false);
  });

  test(`should take the summary limit from the config`, () => {
    // Arrange
    const store = fixture();
    seed(store, ENTRIES);
    configure(store, ['set', 'summary_limit', '20']);

    // Act
    const result = fails(
      store,
      ['recap', 'write', '2026-08-03..2026-08-09', '--summary', 'x'.repeat(21), '--no-sync'],
      {
        env: NOW,
        stdin: 'Body.\n',
      },
    );

    // Assert
    expect(result.stderr).toBe('the summary is 21 characters, and the limit is 20\n');
  });
});

describe('recap write and the Entries lines', () => {
  test(`should refuse an Entries line that names an id outside the period or the project, and name those ids`, () => {
    // Arrange
    const store = fixture();
    seed(store, ENTRIES);
    const body = '### Cache key (done)\n\nEntries: 2026-08-03T091500Z, 2026-07-31T090000Z, 2026-08-03T150000Z\n';

    // Act
    const result = fails(
      store,
      ['recap', 'write', '2026-08-03..2026-08-09', '--project', 'nebula', '--summary', 'S.', '--no-sync'],
      {
        env: NOW,
        stdin: body,
      },
    );

    // Assert
    expect(result.status).toBe(2);
    expect(result.stderr).toBe(
      'the Entries lines name ids that are not entries of 2026-08-03..2026-08-09 for nebula: 2026-07-31T090000Z 2026-08-03T150000Z\n',
    );
    expect(existsSync(join(store.journalDir, 'recaps'))).toBe(false);
  });

  test(`should save a recap whose Entries lines name only entries of the period, also in bold`, () => {
    // Arrange
    const store = fixture();
    seed(store, ENTRIES);
    const body = '### Cache key (done)\n\n**Entries:** 2026-08-03T091500Z, 2026-08-04T100000Z\n';

    // Act
    const path = recap(
      store,
      ['write', '2026-08-03..2026-08-09', '--project', 'nebula', '--summary', 'S.', '--no-sync'],
      {
        stdin: body,
      },
    ).trim();

    // Assert
    expect(existsSync(path)).toBe(true);
  });
});

describe('a week id as a period of the entries', () => {
  test(`should list and read the entries of a range of days, the last day included`, () => {
    // Arrange
    const store = fixture();
    seed(store, ENTRIES);

    // Act
    const listed = run(store, ['list', '--date', '2026-08-03..2026-08-04', '--all'], { env: NOW });
    const read = run(store, ['read', '2026-08-03..2026-08-04', '--project', 'nebula'], { env: NOW });

    // Assert
    expect(listed.trim().split('\n').length).toBe(4);
    expect(read.match(/^summary: /gm)?.length).toBe(2);
  });

  test(`should refuse a range whose last day is before its first`, () => {
    // Arrange
    const store = fixture();

    // Act
    const result = fails(store, ['list', '--date', '2026-08-04..2026-08-03'], { env: NOW });

    // Assert
    expect(result.status).toBe(2);
  });
});

describe('recap list', () => {
  test(`should give the resolved period, then the global scope and each project with its entries and state`, () => {
    // Arrange
    const store = fixture();
    seed(store, ENTRIES);
    write(store, '2026-08-03..2026-08-09', 'nebula');

    // Act
    const result = listed(recap(store, ['list', 'this-week']));

    // Assert
    expect(result.head).toEqual({
      period: '2026-08-03..2026-08-09',
      since: '2026-08-03T00:00:00+02:00',
      until: '2026-08-09T23:59:59+02:00',
      timezone: 'Europe/Berlin',
      open: 'yes',
    });
    expect(result.rows).toEqual([
      ['(all)', '4', 'missing', ''],
      ['nebula', '2', 'fresh', 'Recap of 2026-08-03..2026-08-09.'],
      ['atlas', '1', 'missing', ''],
    ]);
  });

  test(`should mark a period that has ended as not open`, () => {
    // Arrange
    const store = fixture();
    seed(store, ENTRIES);

    // Act
    const result = listed(recap(store, ['list', 'last-week']));

    // Assert
    expect(result.head.period).toBe('2026-07-27..2026-08-02');
    expect(result.head.open).toBe('no');
  });

  test(`should mark a recap as stale when the period has another entry now`, () => {
    // Arrange
    const store = fixture();
    seed(store, ENTRIES);
    write(store, '2026-08-03..2026-08-09');
    write(store, '2026-08-03..2026-08-09', 'atlas');
    seed(store, [{ stem: '2026-08-05T080000Z', project: 'nebula', summary: 'A late entry.' }]);

    // Act
    const result = listed(recap(store, ['list', '2026-08-03..2026-08-09']));

    // Assert
    expect(result.rows).toEqual([
      ['(all)', '5', 'stale', 'Recap of 2026-08-03..2026-08-09.'],
      ['nebula', '3', 'missing', ''],
      ['atlas', '1', 'fresh', 'Recap of 2026-08-03..2026-08-09.'],
    ]);
  });

  test(`should mark a recap as stale when the zone gives the period other bounds`, () => {
    // Arrange
    const store = fixture();
    seed(store, ENTRIES);
    write(store, '2026-08-03..2026-08-09');
    configure(store, ['set', 'timezone', 'UTC']);

    // Act
    const result = listed(recap(store, ['list', '2026-08-03..2026-08-09']));

    // Assert
    expect(result.rows[0]).toEqual(['(all)', '4', 'stale', 'Recap of 2026-08-03..2026-08-09.']);
  });

  test(`should give only the project with --project`, () => {
    // Arrange
    const store = fixture();
    seed(store, ENTRIES);

    // Act
    const result = listed(recap(store, ['list', '2026-08-03..2026-08-09', '--project', 'atlas']));

    // Assert
    expect(result.rows).toEqual([['atlas', '1', 'missing', '']]);
  });

  test(`should list the saved recaps, newest period first, without a period`, () => {
    // Arrange
    const store = fixture();
    seed(store, ENTRIES);
    write(store, '2026-07-27..2026-08-02');
    write(store, '2026-08-04', 'nebula');
    write(store, '2026-08-03..2026-08-09');
    write(store, '2026-08-03');

    // Act
    const result = recap(store, ['list']);

    // Assert
    expect(result).toBe(
      [
        '2026-08-04\tnebula\tRecap of 2026-08-04.',
        '2026-08-03\t(all)\tRecap of 2026-08-03.',
        '2026-08-03..2026-08-09\t(all)\tRecap of 2026-08-03..2026-08-09.',
        '2026-07-27..2026-08-02\t(all)\tRecap of 2026-07-27..2026-08-02.',
        '',
      ].join('\n'),
    );
  });
});

describe('recap read', () => {
  test(`should print the recap of the period and scope`, () => {
    // Arrange
    const store = fixture();
    seed(store, ENTRIES);
    const path = write(store, 'last-week', 'nebula');

    // Act
    const shown = recap(store, ['read', '2026-07-27..2026-08-02', '--project', 'nebula']);

    // Assert
    expect(shown).toBe(readFileSync(path, 'utf8'));
  });

  test(`should fail and say so when there is no recap`, () => {
    // Arrange
    const store = fixture();
    seed(store, ENTRIES);

    // Act
    const result = fails(store, ['recap', 'read', '2026-08-03..2026-08-09'], { env: NOW });

    // Assert
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('no recap of 2026-08-03..2026-08-09');
  });
});

describe('the entries', () => {
  test(`should not count a recap as an entry`, () => {
    // Arrange
    const store = fixture();
    seed(store, ENTRIES);
    write(store, '2026-08-03..2026-08-09');

    // Act
    const all = output(store, ['list', '--all', '--by', 'date']);

    // Assert
    expect(all.stdout.trim().split('\n').at(-1)).toBe('total\t5');
  });
});
