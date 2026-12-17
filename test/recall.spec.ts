import { chmodSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import {
  configure,
  type Entry,
  type Fixture,
  fails,
  fixture,
  merged,
  output,
  rows,
  run,
  seed,
  terminal,
  worktree,
} from './helpers.js';

/**
 * A week of entries across three projects, with one written outside a
 * repository so the empty-project case is covered everywhere.
 */
const ENTRIES: Array<Entry> = [
  {
    stem: '2026-08-03T091500Z',
    project: 'nebula',
    summary: 'Moved per-turn context into a data part, which took cache reuse from 62% to 95%.',
    cwd: '~/Developer/nebula',
    body: 'The system prompt changed every turn, so the prefix never matched.',
  },
  {
    stem: '2026-08-05T140000Z',
    project: 'checkout-api',
    summary: 'Made full jitter the default on the retry backoff.',
    cwd: '~/Developer/checkout-api',
    body: 'Equal jitter keeps a floor under the delay, and the floor is what synchronises the wave.',
  },
  {
    stem: '2026-08-07T081000Z',
    summary: 'Summarised an episode into the required JSON shape.',
    cwd: '~/Downloads',
    body: 'No repository, so no project.',
  },
  {
    stem: '2026-08-09T173000Z',
    project: 'checkout-api',
    summary: 'Split the checkout form into two steps.',
    cwd: '~/Developer/checkout-api.worktrees/two-step',
    body: 'The one-page version lost people at the address field.',
  },
];

describe('list', () => {
  test(`should print one line per entry, oldest first`, () => {
    // Arrange
    const store = fixture();
    seed(store, ENTRIES);

    // Act
    const listed = rows(run(store, ['list']));

    // Assert
    expect(listed.length).toBe(4);
    expect(listed[0].id).toBe('2026-08-03T091500Z');
    expect(listed[3].id).toBe('2026-08-09T173000Z');
  });

  test(`should list when given no command at all`, () => {
    // Arrange
    const store = fixture();
    seed(store, ENTRIES);

    // Act
    const listed = rows(run(store, []));

    // Assert
    expect(listed.length).toBe(4);
  });

  test(`should keep the most recent when limited`, () => {
    // Arrange
    const store = fixture();
    seed(store, ENTRIES);

    // Act
    const listed = rows(run(store, ['list', '--limit', '2']));

    // Assert
    expect(listed.length).toBe(2);
    expect(listed[0].id).toBe('2026-08-07T081000Z');
    expect(listed[1].id).toBe('2026-08-09T173000Z');
  });

  test(`should leave the project column empty for an entry written outside a repository`, () => {
    // Arrange
    const store = fixture();
    seed(store, ENTRIES);

    // Act
    const listed = run(store, ['list']).split('\n');

    // Assert
    expect(listed[2]).toBe('2026-08-07T081000Z\t\tSummarised an episode into the required JSON shape.');
  });

  test(`should separate the columns with single tabs down a pipe`, () => {
    // Arrange
    const store = fixture();
    seed(store, ENTRIES);

    // Act
    const listed = run(store, ['list']).split('\n');

    // Assert
    expect(listed[0]).toBe(
      '2026-08-03T091500Z\tnebula\tMoved per-turn context into a data part, which took cache reuse from 62% to 95%.',
    );
  });

  test(`should turn a tab inside a summary into a space so the columns hold`, () => {
    // Arrange
    const store = fixture();
    seed(store, [{ stem: '2026-08-03T091500Z', project: 'nebula', summary: 'Before\tafter.' }]);

    // Act
    const listed = rows(run(store, ['list']));

    // Assert
    expect(listed.length).toBe(1);
    expect(listed[0].summary).toBe('Before after.');
  });

  test(`should turn a tab inside a project into a space so the columns hold`, () => {
    // Arrange
    const store = fixture();
    seed(store, [{ stem: '2026-08-03T091500Z', project: 'a\tb', summary: 'Written by hand.' }]);

    // Act
    const listed = rows(run(store, ['list']));

    // Assert
    expect(listed.length).toBe(1);
    expect(listed[0].project).toBe('a b');
  });

  test(`should list an entry saved with CRLF line endings`, () => {
    // Arrange
    const store = fixture();
    seed(store, ENTRIES);
    writeFileSync(
      join(store.journalDir, '2026-08-10T120000Z.md'),
      [
        '---',
        'date: 2026-08-10T12:00:00Z',
        'project: nebula',
        'summary: "Saved on Windows."',
        '---',
        '',
        'A CRLF body.',
        '',
      ].join('\r\n'),
    );

    // Act
    const listed = rows(run(store, ['list', '--project', 'nebula']));
    const found = rows(run(store, ['list', 'crlf body']));

    // Assert
    expect(listed.map((row) => row.summary)).toEqual([
      'Moved per-turn context into a data part, which took cache reuse from 62% to 95%.',
      'Saved on Windows.',
    ]);
    expect(found.map((row) => row.id)).toEqual(['2026-08-10T120000Z']);
  });

  test(`should filter by project`, () => {
    // Arrange
    const store = fixture();
    seed(store, ENTRIES);

    // Act
    const listed = rows(run(store, ['list', '--project', 'checkout-api']));

    // Assert
    expect(listed.length).toBe(2);
    expect(listed.every((row) => row.project === 'checkout-api')).toBe(true);
  });

  test(`should treat a date as a prefix of the timestamp`, () => {
    // Arrange
    const store = fixture();
    seed(store, ENTRIES);

    // Act
    const day = rows(run(store, ['list', '--date', '2026-08-05']));
    const month = rows(run(store, ['list', '--date', '2026-08']));

    // Assert
    expect(day.length).toBe(1);
    expect(day[0].summary).toBe('Made full jitter the default on the retry backoff.');
    expect(month.length).toBe(4);
  });

  test(`should filter a range by day`, () => {
    // Arrange
    const store = fixture();
    seed(store, ENTRIES);

    // Act
    const listed = rows(run(store, ['list', '--since', '2026-08-05', '--until', '2026-08-07']));

    // Assert
    expect(listed.length).toBe(2);
    expect(listed[0].id).toBe('2026-08-05T140000Z');
    expect(listed[1].id).toBe('2026-08-07T081000Z');
  });

  test(`should match a directory and everything under it`, () => {
    // Arrange
    const store = fixture();
    seed(store, ENTRIES);

    // Act
    const listed = rows(run(store, ['list', '--cwd', '~/Developer/checkout-api']));
    const worktrees = rows(run(store, ['list', '--cwd', '~/Developer/checkout-api*']));

    // Assert
    expect(listed.length).toBe(1);
    expect(worktrees.length).toBe(2);
    expect(worktrees[1].summary).toBe('Split the checkout form into two steps.');
  });

  test(`should read a relative day, on whichever date implementation is here`, () => {
    // Arrange
    const store = fixture();
    const stamp = (daysAgo: number) =>
      new Date(Date.now() - daysAgo * 86_400_000).toISOString().replace(/[:.]/g, '').slice(0, 17);

    seed(store, [
      { stem: `${stamp(30)}Z`, summary: 'A month ago.' },
      { stem: `${stamp(0)}Z`, summary: 'Today.' },
    ]);

    // Act
    const listed = rows(run(store, ['list', '--since', '7d']));

    // Assert
    /**
     * `date` cannot subtract days portably, so this is the case that fails on
     * whichever of BSD and GNU was not the one it was written on.
     */
    expect(listed.length).toBe(1);
    expect(listed[0].summary).toBe('Today.');
  });

  test(`should refuse a date prefix together with a range`, () => {
    // Arrange
    const store = fixture();
    seed(store, ENTRIES);

    // Act
    const result = fails(store, ['list', '--date', '2026-08', '--since', '2026-08-05']);

    // Assert
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('not both');
  });

  test(`should refuse a day it cannot read`, () => {
    // Arrange
    const store = fixture();
    seed(store, ENTRIES);

    // Act
    const result = fails(store, ['list', '--since', 'last tuesday']);

    // Assert
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('not a day');
  });

  test(`should say so when the journal is empty, rather than printing nothing`, () => {
    // Arrange
    const store = fixture();
    seed(store, []);

    // Act
    const result = output(store, ['list']);

    // Assert
    /** Advice, not a failure, so it goes to stderr and the exit code stays 0. */
    expect(result.status).toBe(0);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain('no entries yet');
  });

  test(`should say so when a search finds nothing because the journal is empty`, () => {
    // Arrange
    const store = fixture();
    seed(store, []);

    // Act
    const result = output(store, ['list', 'deploy']);

    // Assert
    expect(result.status).toBe(0);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain('no entries yet');
  });

  test(`should stay silent when a filter matched nothing but the journal has entries`, () => {
    // Arrange
    const store = fixture();
    seed(store, ENTRIES);

    // Act
    const listed = run(store, ['list', '--date', '2019']);

    // Assert
    expect(listed).toBe('');
  });

  test(`should ignore files that are not entries`, () => {
    // Arrange
    const store = fixture();
    seed(store, ENTRIES);
    writeFileSync(join(store.journalDir, 'README.md'), '# Journal\n\nNotes about this directory.\n');

    // Act
    const listed = rows(run(store, ['list']));

    // Assert
    expect(listed.length).toBe(4);
  });
});

describe('list with terms', () => {
  test(`should match a summary`, () => {
    // Arrange
    const store = fixture();
    seed(store, ENTRIES);

    // Act
    const listed = rows(run(store, ['list', 'jitter']));

    // Assert
    expect(listed.length).toBe(1);
    expect(listed[0].summary).toBe('Made full jitter the default on the retry backoff.');
  });

  test(`should match a body`, () => {
    // Arrange
    const store = fixture();
    seed(store, ENTRIES);

    // Act
    const listed = rows(run(store, ['list', 'address field']));

    // Assert
    expect(listed.length).toBe(1);
    expect(listed[0].summary).toBe('Split the checkout form into two steps.');
  });

  test(`should ignore case`, () => {
    // Arrange
    const store = fixture();
    seed(store, ENTRIES);

    // Act
    const listed = rows(run(store, ['list', 'JITTER']));

    // Assert
    expect(listed.length).toBe(1);
  });

  test(`should combine a query with a filter`, () => {
    // Arrange
    const store = fixture();
    seed(store, ENTRIES);

    // Act
    const listed = rows(run(store, ['list', 'the', '--project', 'checkout-api']));

    // Assert
    expect(listed.length).toBe(2);
  });
});

describe('read', () => {
  test(`should print the newest entry for latest`, () => {
    // Arrange
    const store = fixture();
    seed(store, ENTRIES);

    // Act
    const entry = run(store, ['read', 'latest']);

    // Assert
    expect(entry).toContain('date: 2026-08-09T17:30:00Z');
    expect(entry).toContain('The one-page version lost people at the address field.');
  });

  test(`should print one entry by its full name`, () => {
    // Arrange
    const store = fixture();
    seed(store, ENTRIES);

    // Act
    const entry = run(store, ['read', '2026-08-03T091500Z']);

    // Assert
    expect(entry).toContain('project: nebula');
  });

  test(`should list the matches rather than guess when a prefix is ambiguous`, () => {
    // Arrange
    const store = fixture();
    seed(store, ENTRIES);

    // Act
    const result = fails(store, ['read', '2026-08-0']);

    // Assert
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('matches 4 entries');
  });

  test(`should show ids that tell apart two matches from the same minute`, () => {
    // Arrange
    const store = fixture();
    seed(store, [
      { stem: '2026-08-03T091512Z', project: 'nebula', summary: 'First.', cwd: '~/Developer/nebula', body: '' },
      { stem: '2026-08-03T091547Z', project: 'nebula', summary: 'Second.', cwd: '~/Developer/nebula', body: '' },
    ]);

    // Act
    const result = fails(store, ['read', '2026-08-03T0915']);

    // Assert
    const listed = rows(result.stderr);
    expect(listed.map((row) => row.id)).toEqual(['2026-08-03T091512Z', '2026-08-03T091547Z']);
  });

  test(`should keep stdout empty when a prefix is ambiguous`, () => {
    // Arrange
    const store = fixture();
    seed(store, ENTRIES);

    // Act
    const result = output(store, ['read', '2026-08-0']);

    // Assert
    expect(result.status).toBe(1);
    expect(result.stdout).toBe('');
  });

  test(`should lay the matches out for a terminal on stderr when stdout is redirected`, () => {
    // Arrange
    const store = fixture();
    seed(store, ENTRIES);

    // Act
    const shown = terminal(store, ['read', '2026-08-0'], { stdoutTo: '/dev/null', env: { NO_COLOR: '1' } });

    // Assert
    expect(shown.split('\n')[1]).toBe(
      '2026-08-03T091500Z  nebula        Moved per-turn context into a data part, which took cache reuse from 62% to 95%.',
    );
  });

  test(`should count only the matches it can list`, () => {
    // Arrange
    const store = fixture();
    seed(store, ENTRIES);
    writeFileSync(join(store.journalDir, '2026-08-03T120000Z.md'), 'No frontmatter here.\n');
    writeFileSync(join(store.journalDir, '2026-08-03T130000Z.md'), '---\nproject: nebula\nsummary: "Later."\n---\n');

    // Act
    const result = fails(store, ['read', '2026-08-03T']);

    // Assert
    expect(result.stderr).toContain('matches 2 entries');
    expect(rows(result.stderr).map((row) => row.id)).toEqual(['2026-08-03T091500Z', '2026-08-03T130000Z']);
  });

  test(`should not print a file that is not an entry`, () => {
    // Arrange
    const store = fixture();
    seed(store, ENTRIES);
    writeFileSync(join(store.journalDir, 'README.md'), '# Journal\n');
    writeFileSync(join(store.journalDir, '2026-08-11T120000Z.md'), 'No frontmatter here.\n');

    // Act
    const readme = fails(store, ['read', 'README']);
    const bare = fails(store, ['read', '2026-08-11']);

    // Assert
    /** README is not the form of an id, so it is refused before any file is looked at. */
    expect(readme.stderr).toContain('not an entry id: README');
    expect(bare.stderr).toContain('no entry matches');
  });

  test(`should skip a newer file that is not an entry for latest`, () => {
    // Arrange
    const store = fixture();
    seed(store, ENTRIES);
    writeFileSync(join(store.journalDir, '2026-08-11T120000Z.md'), 'No frontmatter here.\n');

    // Act
    const entry = run(store, ['read', 'latest']);

    // Assert
    expect(entry).toContain('date: 2026-08-09T17:30:00Z');
  });

  test(`should read an entry saved with CRLF line endings`, () => {
    // Arrange
    const store = fixture();
    seed(store, []);
    writeFileSync(
      join(store.journalDir, '2026-08-10T120000Z.md'),
      ['---', 'summary: "Saved on Windows."', '---', ''].join('\r\n'),
    );

    // Act
    const entry = run(store, ['read', '2026-08-10']);

    // Assert
    expect(entry).toContain('Saved on Windows.');
  });

  test.each([
    [['read', '2026-08-05T140000Z', '--date', '2025']],
    [['read', '2026-08-0', '--project', 'nope']],
    [['read', 'latest', '--limit', '1']],
    [['read', 'latest', '--host', 'macbook']],
  ])(`should refuse filters with ids: %j`, (args) => {
    // Arrange
    const store = fixture();
    seed(store, ENTRIES);

    // Act
    const result = fails(store, args);

    // Assert
    expect(result.status).toBe(2);
  });

  test(`should refuse to guess an entry when none is named`, () => {
    // Arrange
    const store = fixture();
    seed(store, ENTRIES);

    // Act
    const result = fails(store, ['read']);

    // Assert
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('usage: agent-journal');
  });

  test(`should fail when nothing matches`, () => {
    // Arrange
    const store = fixture();
    seed(store, ENTRIES);

    // Act
    const result = fails(store, ['read', '2019-01-01']);

    // Assert
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('no entry matches');
  });
});

describe('the bare form', () => {
  test(`should take a filter with no command in front of it`, () => {
    // Arrange
    const store = fixture();
    seed(store, ENTRIES);

    // Act
    const listed = rows(run(store, ['--project', 'checkout-api']));

    // Assert
    expect(listed.length).toBe(2);
  });

  test(`should explain itself on stdout when asked`, () => {
    // Arrange
    const store = fixture();

    // Act
    const asked = run(store, ['help']);
    const flag = run(store, ['--help']);

    // Assert
    expect(asked).toContain('usage: agent-journal');
    expect(flag).toBe(asked);
  });

  test(`should keep context out of the help, since only the agent hooks call it`, () => {
    // Arrange
    const store = fixture();

    // Act
    const asked = run(store, ['help']);
    const listed = run(store, ['context', '--cwd', store.repo]);

    // Assert
    expect(asked).not.toContain('context');
    expect(listed).toContain('agent-journal');
  });

  test(`should explain itself on stderr and fail when it was a mistake`, () => {
    // Arrange
    const store = fixture();

    // Act
    const result = fails(store, ['nonsense']);

    // Assert
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('usage: agent-journal');
  });
});

describe('the current project', () => {
  /**
   * The fixture repository is named `repo`, so that is what the session-start
   * hook files its entries under, from the main checkout and every worktree.
   */
  const REPO_ENTRIES: Array<Entry> = [
    { stem: '2026-08-03T091500Z', project: 'repo', summary: 'From the main checkout.', cwd: '~/repo' },
    { stem: '2026-08-05T140000Z', project: 'nebula', summary: 'Another project.', cwd: '~/nebula' },
    { stem: '2026-08-07T081000Z', project: 'repo', summary: 'From a worktree.', cwd: '~/wt-feature' },
  ];

  test(`should list every entry of the repository from inside a worktree`, () => {
    // Arrange
    const store = fixture();
    const tree = worktree(store, 'wt-feature');
    seed(store, REPO_ENTRIES);

    // Act
    const listed = rows(run(store, ['list', '--project', '.'], { at: tree }));

    // Assert
    expect(listed.map((row) => row.summary)).toEqual(['From the main checkout.', 'From a worktree.']);
  });

  test(`should resolve the same project for a search`, () => {
    // Arrange
    const store = fixture();
    const tree = worktree(store, 'wt-feature');
    seed(store, REPO_ENTRIES);

    // Act
    const listed = rows(run(store, ['list', 'from', '--project', '.'], { at: tree }));

    // Assert
    expect(listed.map((row) => row.summary)).toEqual(['From the main checkout.', 'From a worktree.']);
  });

  test(`should still narrow by directory when given a cwd as well`, () => {
    // Arrange
    const store = fixture();
    seed(store, REPO_ENTRIES);

    // Act
    const listed = rows(run(store, ['list', '--project', '.', '--cwd', '~/wt-feature'], { at: store.repo }));

    // Assert
    expect(listed.map((row) => row.summary)).toEqual(['From a worktree.']);
  });

  test(`should resolve the same project for read with a period`, () => {
    // Arrange
    const store = fixture();
    const tree = worktree(store, 'wt-feature');
    seed(store, REPO_ENTRIES);

    // Act
    const shown = run(store, ['read', '2026-08', '--project', '.'], { at: tree });

    // Assert
    expect(shown.match(/^summary: .*$/gm)).toEqual([
      'summary: "From the main checkout."',
      'summary: "From a worktree."',
    ]);
  });

  test(`should fail outside a repository rather than list everything`, () => {
    // Arrange
    const store = fixture();
    seed(store, REPO_ENTRIES);

    // Act
    const result = fails(store, ['list', '--project', '.'], { at: store.home });

    // Assert
    /** A refusal of the input, as other refusals are: 1 from read means only that nothing matches. */
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('not in a repository');
  });

  test(`should refuse a period with the current project outside a repository, and not read it as no match`, () => {
    // Arrange
    const store = fixture();
    seed(store, REPO_ENTRIES);

    // Act
    const result = fails(store, ['read', '2026', '--project', '.'], { at: store.home });

    // Assert
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('not in a repository');
  });

  test(`should leave a command that takes no project alone`, () => {
    // Arrange
    const store = fixture();

    // Act
    const result = output(store, ['config', '--project', '.'], { at: store.home });

    // Assert
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('journal_dir=');
  });
});

describe('in a terminal', () => {
  test(`should align the columns with the project padded to the widest name`, () => {
    // Arrange
    const store = fixture();
    seed(store, ENTRIES);

    // Act
    const shown = terminal(store, ['list'], { env: { NO_COLOR: '1' } }).split('\n');

    // Assert
    expect(shown[0]).toBe(
      '2026-08-03T091500Z  nebula        Moved per-turn context into a data part, which took cache reuse from 62% to 95%.',
    );
    expect(shown[2]).toBe('2026-08-07T081000Z                Summarised an episode into the required JSON shape.');
  });

  test(`should cut a summary to the width of the terminal`, () => {
    // Arrange
    const store = fixture();
    seed(store, ENTRIES);

    // Act
    const shown = terminal(store, ['list'], { cols: 60, env: { NO_COLOR: '1' } }).split('\n');

    // Assert
    expect(shown[0]).toBe('2026-08-03T091500Z  nebula        Moved per-turn context …');
  });

  test(`should prefer an exported COLUMNS to the size of the terminal`, () => {
    // Arrange
    const store = fixture();
    seed(store, ENTRIES);

    // Act
    const shown = terminal(store, ['list'], { cols: 200, env: { NO_COLOR: '1', COLUMNS: '60' } }).split('\n');

    // Assert
    expect(shown[0]).toBe('2026-08-03T091500Z  nebula        Moved per-turn context …');
  });

  test(`should colour the id and the project unless NO_COLOR is set`, () => {
    // Arrange
    const store = fixture();
    seed(store, ENTRIES);

    // Act
    const shown = terminal(store, ['list']).split('\n');

    // Assert
    expect(shown[0]).toBe(
      '\x1b[2m2026-08-03T091500Z\x1b[0m  \x1b[36mnebula      \x1b[0m  Moved per-turn context into a data part, which took cache reuse from 62% to 95%.',
    );
  });
});

/**
 * The complete output, byte for byte, so a change to how entries are found and
 * read cannot change what is printed. Each case combines a filter with a limit,
 * because the limit has to apply to the matches, not to the files.
 */
describe('the exact output', () => {
  test(`should print every entry down a pipe`, () => {
    // Arrange
    const store = fixture();
    seed(store, ENTRIES);

    // Act
    const listed = run(store, ['list']);

    // Assert
    expect(listed).toBe(
      [
        '2026-08-03T091500Z\tnebula\tMoved per-turn context into a data part, which took cache reuse from 62% to 95%.',
        '2026-08-05T140000Z\tcheckout-api\tMade full jitter the default on the retry backoff.',
        '2026-08-07T081000Z\t\tSummarised an episode into the required JSON shape.',
        '2026-08-09T173000Z\tcheckout-api\tSplit the checkout form into two steps.',
        '',
      ].join('\n'),
    );
  });

  test(`should keep the most recent matches of a filter, not of all entries`, () => {
    // Arrange
    const store = fixture();
    seed(store, ENTRIES);

    // Act
    const listed = run(store, ['list', '--project', 'nebula', '--limit', '1']);

    // Assert
    expect(listed).toBe(
      '2026-08-03T091500Z\tnebula\tMoved per-turn context into a data part, which took cache reuse from 62% to 95%.\n',
    );
  });

  test(`should keep the most recent matches of a search, in order`, () => {
    // Arrange
    const store = fixture();
    seed(store, ENTRIES);

    // Act
    const listed = run(store, ['list', 'the', '--limit', '2']);

    // Assert
    expect(listed).toBe(
      [
        '2026-08-07T081000Z\t\tSummarised an episode into the required JSON shape.\t',
        '2026-08-09T173000Z\tcheckout-api\tSplit the checkout form into two steps.\t',
        '',
      ].join('\n'),
    );
  });

  test(`should skip the most recent matches of a filter by the offset, then apply the limit`, () => {
    // Arrange
    const store = fixture();
    seed(store, ENTRIES);

    // Act
    const all = rows(run(store, ['list', '--all']));
    const page = rows(run(store, ['list', '--offset', '1', '--limit', '2']));

    // Assert
    expect(page.map((row) => row.id)).toEqual(all.slice(-3, -1).map((row) => row.id));
  });

  test(`should print nothing when the offset is past every match`, () => {
    // Arrange
    const store = fixture();
    seed(store, ENTRIES);

    // Act
    const listed = run(store, ['list', '--offset', '99']);

    // Assert
    expect(listed).toBe('');
  });

  test(`should refuse an offset that is not a number`, () => {
    // Arrange
    const store = fixture();
    seed(store, ENTRIES);

    // Act
    const result = fails(store, ['list', '--offset', 'x']);

    // Assert
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('--offset takes a number');
  });

  test(`should apply a range before the limit`, () => {
    // Arrange
    const store = fixture();
    seed(store, ENTRIES);

    // Act
    const listed = run(store, ['list', '--until', '2026-08-06', '--limit', '1']);

    // Assert
    expect(listed).toBe('2026-08-05T140000Z\tcheckout-api\tMade full jitter the default on the retry backoff.\n');
  });

  test(`should align the printed entries to the widest project among them`, () => {
    // Arrange
    const store = fixture();
    /** Older than the limit reaches, so its long name must not widen the column. */
    seed(store, [
      { stem: '2026-08-01T080000Z', project: 'a-much-longer-project-name', summary: 'Out of reach.' },
      ...ENTRIES,
    ]);

    // Act
    const shown = terminal(store, ['list', '--limit', '3'], { env: { NO_COLOR: '1' } });

    // Assert
    expect(shown).toBe(
      [
        '2026-08-05T140000Z  checkout-api  Made full jitter the default on the retry backoff.',
        '2026-08-07T081000Z                Summarised an episode into the required JSON shape.',
        '2026-08-09T173000Z  checkout-api  Split the checkout form into two steps.',
        'matches 1 to 3, counted from the newest; --offset 3 for older ones',
        '',
      ].join('\n'),
    );
  });
});

describe('files that are not entries it can read', () => {
  /**
   * BSD awk and mawk stop on a directory, and the list is read again without
   * it; gawk reports it as a file it cannot read. Either way it is named.
   */
  test(`should name a directory that is named like an entry and list the rest`, () => {
    // Arrange
    const store = fixture();
    seed(store, ENTRIES);
    const folder = join(store.journalDir, '2026-08-04T000000Z.md');
    mkdirSync(folder);

    // Act
    const result = output(store, ['list']);

    // Assert
    expect(result.status).toBe(0);
    expect(rows(result.stdout).length).toBe(4);
    expect(result.stderr).toContain(folder);
  });

  test(`should list the rest when the oldest name is a directory`, () => {
    // Arrange
    const store = fixture();
    seed(store, ENTRIES);
    const folder = join(store.journalDir, '2026-08-01T000000Z.md');
    mkdirSync(folder);

    // Act
    const listed = output(store, ['list']);
    const period = output(store, ['read', '2026-08', '--limit', '1']);

    // Assert
    expect(rows(listed.stdout).length).toBe(4);
    expect(listed.stderr).toContain(folder);
    expect(period.status).toBe(0);
    expect(summariesOf(period.stdout)).toEqual(['summary: "Split the checkout form into two steps."']);
  });

  /** Root reads any file whatever its mode, so the case cannot be made there. */
  test.skipIf(process.getuid?.() === 0)(`should warn about an entry it cannot read and list the rest`, () => {
    // Arrange
    const store = fixture();
    seed(store, ENTRIES);
    const locked = join(store.journalDir, '2026-08-04T000000Z.md');
    writeFileSync(locked, '---\nsummary: "Locked."\n---\n');
    chmodSync(locked, 0o000);

    // Act
    const result = output(store, ['list']);

    // Assert
    expect(result.status).toBe(0);
    expect(rows(result.stdout).length).toBe(4);
    expect(result.stderr).toContain('cannot read');
    expect(result.stderr).toContain('2026-08-04T000000Z.md');
  });

  test(`should match plain text across line breaks in the body with --fixed`, () => {
    // Arrange
    const store = fixture();
    seed(store, [
      { stem: '2026-08-03T091500Z', project: 'nebula', summary: 'Short lines.', body: 'one\ntwo\nthree\nfour' },
      { stem: '2026-08-04T091500Z', project: 'nebula', summary: 'Other.', body: 'one two four' },
    ]);

    // Act
    const listed = rows(run(store, ['list', '--fixed', 'one two three four']));

    // Assert
    expect(listed.map((row) => row.summary)).toEqual(['Short lines.']);
  });
});

/**
 * Days are the user's local days. In Berlin in August a day starts at 22:00
 * UTC the evening before, so each entry sits one second either side of a local
 * midnight.
 */
describe('local days', () => {
  const BERLIN: Array<Entry> = [
    { stem: '2026-07-31T215959Z', summary: 'July, last second.' },
    { stem: '2026-07-31T220000Z', summary: 'August, first second.' },
    { stem: '2026-08-04T215959Z', summary: 'The 4th, last second.' },
    { stem: '2026-08-04T220000Z', summary: 'The 5th, first second.' },
    { stem: '2026-08-05T215959Z', summary: 'The 5th, last second.' },
    { stem: '2026-08-05T220000Z', summary: 'The 6th, first second.' },
  ];

  function summaries(store: Fixture, args: Array<string>, env: Record<string, string> = {}): Array<string> {
    return rows(run(store, ['list', '--all', ...args], { env: { TZ: 'Europe/Berlin', ...env } })).map(
      (row) => row.summary,
    );
  }

  test(`should start --since at local midnight`, () => {
    // Arrange
    const store = fixture();
    seed(store, BERLIN);

    // Act
    const listed = summaries(store, ['--since', '2026-08-05']);

    // Assert
    expect(listed).toEqual(['The 5th, first second.', 'The 5th, last second.', 'The 6th, first second.']);
  });

  test(`should end --until at the last second of the local day`, () => {
    // Arrange
    const store = fixture();
    seed(store, BERLIN);

    // Act
    const listed = summaries(store, ['--until', '2026-08-04']);

    // Assert
    expect(listed).toEqual(['July, last second.', 'August, first second.', 'The 4th, last second.']);
  });

  test(`should take a local day for --date`, () => {
    // Arrange
    const store = fixture();
    seed(store, BERLIN);

    // Act
    const listed = summaries(store, ['--date', '2026-08-05']);

    // Assert
    expect(listed).toEqual(['The 5th, first second.', 'The 5th, last second.']);
  });

  test(`should take a local month and a local year for --date`, () => {
    // Arrange
    const store = fixture();
    seed(store, BERLIN);

    // Act
    const month = summaries(store, ['--date', '2026-08']);
    const july = summaries(store, ['--date', '2026-07']);
    const year = summaries(store, ['--date', '2026']);

    // Assert
    expect(month.length).toBe(5);
    expect(july).toEqual(['July, last second.']);
    expect(year.length).toBe(6);
  });

  test(`should read today from the local clock`, () => {
    // Arrange
    const store = fixture();
    seed(store, BERLIN);
    /** 01:30 on the 6th in Berlin, still the 5th in UTC. */
    const now = { AGENT_JOURNAL_NOW: String(Date.parse('2026-08-05T23:30:00Z') / 1_000) };

    // Act
    const today = summaries(store, ['--since', 'today'], now);
    const yesterday = summaries(store, ['--since', '1d', '--until', '1d'], now);

    // Assert
    expect(today).toEqual(['The 6th, first second.']);
    expect(yesterday).toEqual(['The 5th, first second.', 'The 5th, last second.']);
  });

  test(`should take the local days of the zone in the config over the system's`, () => {
    // Arrange
    const store = fixture();
    seed(store, BERLIN);
    configure(store, ['set', 'timezone', 'Europe/Berlin']);

    // Act
    const listed = summaries(store, ['--date', '2026-08-05'], { TZ: 'UTC' });

    // Assert
    expect(listed).toEqual(['The 5th, first second.', 'The 5th, last second.']);
  });

  /** The ISO week 32 of 2026 runs from Monday the 3rd of August to Sunday the 9th, and week 31 ends on the 2nd. */
  test(`should take an ISO week for --date`, () => {
    // Arrange
    const store = fixture();
    seed(store, BERLIN);

    // Act
    const week = summaries(store, ['--date', '2026-W32']);
    const before = summaries(store, ['--date', '2026-W31']);

    // Assert
    expect(week).toEqual([
      'The 4th, last second.',
      'The 5th, first second.',
      'The 5th, last second.',
      'The 6th, first second.',
    ]);
    expect(before).toEqual(['July, last second.', 'August, first second.']);
  });

  test(`should refuse a week that the year does not have`, () => {
    // Arrange
    const store = fixture();
    seed(store, BERLIN);

    // Act
    const last = summaries(store, ['--date', '2026-W53']);
    const after = fails(store, ['list', '--date', '2026-W54']);
    const none = fails(store, ['list', '--date', '2026-W00']);
    const short = fails(store, ['list', '--date', '2027-W53']);

    // Assert
    expect(last).toEqual([]);
    expect(after.status).toBe(2);
    expect(none.status).toBe(2);
    expect(short.status).toBe(2);
  });

  test(`should take this and last week, month and year from the local clock`, () => {
    // Arrange
    const store = fixture();
    seed(store, BERLIN);
    /** Wednesday the 5th of August, in a locale whose weeks start on Monday. */
    const now = { AGENT_JOURNAL_NOW: String(Date.parse('2026-08-05T12:00:00Z') / 1_000), LANG: 'de_DE.UTF-8' };

    // Act
    const thisWeek = summaries(store, ['--date', 'this-week'], now);
    const lastWeek = summaries(store, ['--date', 'last-week'], now);
    const thisMonth = summaries(store, ['--date', 'this-month'], now);
    const lastMonth = summaries(store, ['--date', 'last-month'], now);
    const thisYear = summaries(store, ['--date', 'this-year'], now);
    const lastYear = summaries(store, ['--date', 'last-year'], now);

    // Assert
    expect(thisWeek.length).toBe(4);
    expect(lastWeek).toEqual(['July, last second.', 'August, first second.']);
    expect(thisMonth.length).toBe(5);
    expect(lastMonth).toEqual(['July, last second.']);
    expect(thisYear.length).toBe(6);
    expect(lastYear).toEqual([]);
  });

  test(`should refuse a --date with a time and point to read`, () => {
    // Arrange
    const store = fixture();
    seed(store, BERLIN);

    // Act
    const result = fails(store, ['list', '--date', '2026-08-05T22']);

    // Assert
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('agent-journal read');
  });

  test(`should refuse a day that is not a date`, () => {
    // Arrange
    const store = fixture();
    seed(store, BERLIN);

    // Act
    const month = fails(store, ['list', '--since', '2026-13-01']);
    const february = fails(store, ['list', '--date', '2026-02-29']);
    const april = fails(store, ['list', '--until', '2026-04-31']);

    // Assert
    expect(month.status).toBe(2);
    expect(february.status).toBe(2);
    expect(april.status).toBe(2);
  });

  test(`should take the 29th of February in a leap year`, () => {
    // Arrange
    const store = fixture();
    seed(store, [{ stem: '2028-02-29T120000Z', summary: 'Leap day.' }]);

    // Act
    const listed = summaries(store, ['--date', '2028-02-29']);

    // Assert
    expect(listed).toEqual(['Leap day.']);
  });

  /** A leading zero would read as octal in shell arithmetic, where 08 and 09 do not exist. */
  test(`should take the 8th and the 9th of a month`, () => {
    // Arrange
    const store = fixture();
    seed(store, [
      { stem: '2026-08-08T120000Z', summary: 'The 8th.' },
      { stem: '2026-09-09T120000Z', summary: 'The 9th.' },
    ]);

    // Act
    const since = summaries(store, ['--since', '2026-08-08', '--until', '2026-09-09']);
    const day = summaries(store, ['--date', '2026-09-09']);
    const month = summaries(store, ['--date', '2026-09']);

    // Assert
    expect(since).toEqual(['The 8th.', 'The 9th.']);
    expect(day).toEqual(['The 9th.']);
    expect(month).toEqual(['The 9th.']);
  });

  test(`should count days with a leading zero in decimal`, () => {
    // Arrange
    const store = fixture();
    seed(store, BERLIN);
    const now = { AGENT_JOURNAL_NOW: String(Date.parse('2026-08-13T12:00:00Z') / 1_000) };

    // Act
    const eight = summaries(store, ['--since', '08d'], now);
    const ten = summaries(store, ['--since', '010d'], now);

    // Assert
    expect(eight).toEqual(['The 5th, first second.', 'The 5th, last second.', 'The 6th, first second.']);
    expect(ten).toEqual(summaries(store, ['--since', '10d'], now));
  });

  test(`should take a day before any entry as no limit`, () => {
    // Arrange
    const store = fixture();
    seed(store, BERLIN);

    // Act
    const far = summaries(store, ['--since', '30000d']);
    const before = summaries(store, ['--since', '1969-12-31']);

    // Assert
    expect(far.length).toBe(6);
    expect(before.length).toBe(6);
  });

  test(`should take both forms of a range as instants`, () => {
    // Arrange
    const store = fixture();
    seed(store, BERLIN);

    // Act
    const local = summaries(store, ['--since', '2026-08-05T00:00:00+02:00', '--until', '2026-08-05T23:59:59+02:00']);
    const utc = summaries(store, ['--since', '2026-08-04T22:00:00Z', '--until', '2026-08-05T21:59:59Z']);

    // Assert
    expect(local).toEqual(['The 5th, first second.', 'The 5th, last second.']);
    expect(utc).toEqual(local);
  });

  test(`should take an offset that is not the zone's own`, () => {
    // Arrange
    const store = fixture();
    seed(store, BERLIN);

    // Act
    const listed = summaries(store, ['--since', '2026-08-04T17:00:00-05:00', '--until', '2026-08-05T16:59:58-0500']);

    // Assert
    expect(listed).toEqual(['The 5th, first second.']);
  });

  test(`should include an entry exactly at either instant and nothing past it`, () => {
    // Arrange
    const store = fixture();
    seed(store, BERLIN);

    // Act
    const atUntil = summaries(store, ['--since', '2026-08-04T21:59:59Z', '--until', '2026-08-04T22:00:00Z']);
    const beforeUntil = summaries(store, ['--since', '2026-08-04T21:59:59Z', '--until', '2026-08-04T21:59:59Z']);
    const atSince = summaries(store, ['--since', '2026-08-05T22:00:00Z']);

    // Assert
    expect(atUntil).toEqual(['The 4th, last second.', 'The 5th, first second.']);
    expect(beforeUntil).toEqual(['The 4th, last second.']);
    expect(atSince).toEqual(['The 6th, first second.']);
  });

  test(`should read an instant without an offset as local time, with or without seconds`, () => {
    // Arrange
    const store = fixture();
    seed(store, BERLIN);

    // Act
    const since = summaries(store, ['--since', '2026-08-05T00:00']);
    const until = summaries(store, ['--until', '2026-08-04T23:59:59']);

    // Assert
    expect(since).toEqual(['The 5th, first second.', 'The 5th, last second.', 'The 6th, first second.']);
    expect(until).toEqual(['July, last second.', 'August, first second.', 'The 4th, last second.']);
  });

  test(`should take a range across a change of the clocks`, () => {
    // Arrange
    const store = fixture();
    /** Berlin changes from +02:00 to +01:00 on 25 October 2026, so that day ends at 23:00 UTC. */
    seed(store, [
      { stem: '2026-10-23T215959Z', summary: 'Before.' },
      { stem: '2026-10-23T220000Z', summary: 'Start.' },
      { stem: '2026-10-25T225959Z', summary: 'End.' },
      { stem: '2026-10-25T230000Z', summary: 'After.' },
    ]);

    // Act
    const listed = summaries(store, ['--since', '2026-10-24T00:00:00+02:00', '--until', '2026-10-25T23:59:59+01:00']);
    const local = summaries(store, ['--since', '2026-10-24T00:00:00', '--until', '2026-10-25T23:59:59']);

    // Assert
    expect(listed).toEqual(['Start.', 'End.']);
    expect(local).toEqual(listed);
  });

  test(`should refuse a local time that the clocks skip`, () => {
    // Arrange
    const store = fixture();
    seed(store, BERLIN);

    // Act
    /** Berlin moves from 02:00 to 03:00 on 29 March 2026. */
    const result = fails(store, ['list', '--since', '2026-03-29T02:30:00'], { env: { TZ: 'Europe/Berlin' } });

    // Assert
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('offset');
  });

  test(`should refuse a time that is not a time`, () => {
    // Arrange
    const store = fixture();
    seed(store, BERLIN);

    // Act
    const hour = fails(store, ['list', '--since', '2026-08-05T25:00']);
    const minute = fails(store, ['list', '--until', '2026-08-05T12:60']);
    const fraction = fails(store, ['list', '--until', '2026-08-05T12:00:00.5Z']);
    const offset = fails(store, ['list', '--until', '2026-08-05T12:00:00+2']);

    // Assert
    expect(hour.status).toBe(2);
    expect(minute.status).toBe(2);
    expect(fraction.status).toBe(2);
    expect(offset.status).toBe(2);
  });

  /**
   * Havana moves its clocks from 00:00 to 01:00 on 8 March 2026, so that day
   * has no midnight and starts at 01:00. GNU date refuses the missing time,
   * BSD date moves it forward.
   */
  test(`should start a day that has no midnight at its first local time`, () => {
    // Arrange
    const store = fixture();
    seed(store, [
      { stem: '2026-03-08T045959Z', summary: 'The 7th, last second.' },
      { stem: '2026-03-08T050000Z', summary: 'The 8th, first second.' },
    ]);

    // Act
    const listed = summaries(store, ['--date', '2026-03-08'], { TZ: 'America/Havana' });

    // Assert
    expect(listed).toEqual(['The 8th, first second.']);
  });
});

/**
 * Entries with every field a session records, for the filters on them and for
 * the searches that need more than one term.
 */
const TAGGED: Array<Entry> = [
  {
    stem: '2026-08-03T091500Z',
    project: 'nebula',
    summary: 'Reverted the cache key change.',
    cwd: '~/Developer/nebula',
    host: 'chris-macbook',
    user: 'chris',
    agent: 'claude/opus-5-5',
    sessionId: 'aaaa-1111',
    body: 'The key included the turn number, so codex never hit the cache.',
  },
  {
    stem: '2026-08-03T150000Z',
    project: 'nebula',
    summary: 'Tried a vhs tape for the demo.',
    cwd: '~/Developer/nebula',
    host: 'cookiebox',
    user: 'agent',
    agent: 'codex/gpt-5',
    sessionId: 'bbbb-2222',
    body: 'Trust prompts broke the recording.',
  },
  {
    stem: '2026-08-04T100000Z',
    project: 'checkout-api',
    summary: 'Recorded the README GIF.',
    cwd: '~/Developer/checkout-api',
    host: 'chris-macbook',
    user: 'chris',
    agent: 'claude/sonnet-5-5',
    sessionId: 'cccc-3333',
    body: 'Codex asked for hook trust first.',
  },
  {
    stem: '2026-08-05T120000Z',
    summary: 'Answered a question outside any repository.',
    cwd: '~/Downloads',
    body: 'No project here.',
  },
];

/** Whether the awk here reads an escape in a regex, which POSIX leaves open. */
function awkKnows(escape: string): boolean {
  const probe = spawnSync('awk', ['BEGIN { exit !match("a", ENVIRON["RE"]) }'], {
    env: { ...process.env, RE: escape },
  });
  return probe.status === 0;
}

/** The text of an entry on disk, as `read` prints it. */
function entryText(store: Fixture, stem: string): string {
  return readFileSync(join(store.journalDir, `${stem}.md`), 'utf8');
}

/** The summary lines of the entries `read` printed, in the order printed. */
function summariesOf(shown: string): Array<string> {
  return shown.match(/^summary: .*$/gm) ?? [];
}

describe('read with a period', () => {
  test(`should print every entry of a day in full, oldest first, with one blank line between`, () => {
    // Arrange
    const store = fixture();
    seed(store, TAGGED);

    // Act
    const shown = run(store, ['read', '2026-08-03']);

    // Assert
    expect(shown).toBe(`${entryText(store, '2026-08-03T091500Z')}\n${entryText(store, '2026-08-03T150000Z')}`);
  });

  test(`should print every entry of a month and of a year`, () => {
    // Arrange
    const store = fixture();
    seed(store, TAGGED);

    // Act
    const month = run(store, ['read', '2026-08']);
    const year = run(store, ['read', '2026']);

    // Assert
    expect(summariesOf(month).length).toBe(4);
    expect(summariesOf(year).length).toBe(4);
  });

  test(`should read today and yesterday from the local clock`, () => {
    // Arrange
    const store = fixture();
    seed(store, TAGGED);
    const now = { AGENT_JOURNAL_NOW: String(Date.parse('2026-08-04T12:00:00Z') / 1_000) };

    // Act
    const today = run(store, ['read', 'today'], { env: now });
    const yesterday = run(store, ['read', 'yesterday'], { env: now });

    // Assert
    expect(summariesOf(today)).toEqual(['summary: "Recorded the README GIF."']);
    expect(summariesOf(yesterday)).toEqual([
      'summary: "Reverted the cache key change."',
      'summary: "Tried a vhs tape for the demo."',
    ]);
  });

  test(`should take a week and the words for a period`, () => {
    // Arrange
    const store = fixture();
    seed(store, TAGGED);
    const now = { AGENT_JOURNAL_NOW: String(Date.parse('2026-08-04T12:00:00Z') / 1_000) };

    // Act
    const week = run(store, ['read', '2026-W32']);
    const month = run(store, ['read', 'this-month'], { env: now });

    // Assert
    expect(summariesOf(week).length).toBe(4);
    expect(summariesOf(month).length).toBe(4);
  });

  test(`should take the period as a local day`, () => {
    // Arrange
    const store = fixture();
    seed(store, [
      { stem: '2026-08-04T215959Z', summary: 'The 4th, last second.' },
      { stem: '2026-08-04T220000Z', summary: 'The 5th, first second.' },
      { stem: '2026-08-05T215959Z', summary: 'The 5th, last second.' },
      { stem: '2026-08-05T220000Z', summary: 'The 6th, first second.' },
    ]);

    // Act
    const shown = run(store, ['read', '2026-08-05'], { env: { TZ: 'Europe/Berlin' } });

    // Assert
    expect(summariesOf(shown)).toEqual(['summary: "The 5th, first second."', 'summary: "The 5th, last second."']);
  });

  test(`should print every entry of the period without a limit`, () => {
    // Arrange
    const store = fixture();
    seed(
      store,
      Array.from({ length: 24 }, (_, i) => ({
        stem: `2026-08-03T${String(i).padStart(2, '0')}0000Z`,
        summary: `Entry ${i}.`,
      })),
    );

    // Act
    const shown = run(store, ['read', '2026-08-03']);

    // Assert
    expect(summariesOf(shown).length).toBe(24);
  });

  test(`should keep the most recent with a limit, and skip the most recent with an offset`, () => {
    // Arrange
    const store = fixture();
    seed(store, TAGGED);

    // Act
    const limited = run(store, ['read', '2026-08', '--limit', '1']);
    const paged = run(store, ['read', '2026-08', '--limit', '1', '--offset', '1']);

    // Assert
    expect(summariesOf(limited)).toEqual(['summary: "Answered a question outside any repository."']);
    expect(summariesOf(paged)).toEqual(['summary: "Recorded the README GIF."']);
  });

  test(`should apply the filters of list`, () => {
    // Arrange
    const store = fixture();
    seed(store, TAGGED);

    // Act
    const project = run(store, ['read', '2026-08', '--project', 'checkout-api']);
    const host = run(store, ['read', '2026-08-03', '--host', 'cookiebox']);

    // Assert
    expect(summariesOf(project)).toEqual(['summary: "Recorded the README GIF."']);
    expect(summariesOf(host)).toEqual(['summary: "Tried a vhs tape for the demo."']);
  });

  test(`should fail when no entry is in the period`, () => {
    // Arrange
    const store = fixture();
    seed(store, TAGGED);

    // Act
    const result = output(store, ['read', '2026-08-06']);

    // Assert
    expect(result.status).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain('no entry matches');
  });

  test(`should refuse a period given twice`, () => {
    // Arrange
    const store = fixture();
    seed(store, TAGGED);

    // Act
    const result = fails(store, ['read', '2026-08', '--date', '2026-08-03']);

    // Assert
    expect(result.status).toBe(2);
  });

  test(`should still list the matches of a prefix that is not a period`, () => {
    // Arrange
    const store = fixture();
    seed(store, TAGGED);

    // Act
    const result = fails(store, ['read', '2026-08-03T']);

    // Assert
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('2026-08-03T matches 2 entries:');
  });

  test(`should print each entry as its list line and its body with --compact`, () => {
    // Arrange
    const store = fixture();
    seed(store, TAGGED);

    // Act
    const shown = run(store, ['read', '2026-08-03', '--compact']);
    const outside = run(store, ['read', '2026-08-05', '--compact']);

    // Assert
    expect(shown).toBe(
      [
        '2026-08-03T091500Z\tnebula\tReverted the cache key change.',
        'The key included the turn number, so codex never hit the cache.',
        '',
        '2026-08-03T150000Z\tnebula\tTried a vhs tape for the demo.',
        'Trust prompts broke the recording.',
        '',
      ].join('\n'),
    );
    expect(outside).toBe('2026-08-05T120000Z\t\tAnswered a question outside any repository.\nNo project here.\n');
  });

  test(`should keep the newest whole entries that fit --max-chars, and name the offset of the older ones`, () => {
    // Arrange
    const store = fixture();
    seed(store, TAGGED);
    const all = run(store, ['read', '2026-08', '--compact']).trimEnd().split('\n\n');
    const newest = `${all.slice(2).join('\n\n')}\n`;
    const oldest = `${all.slice(0, 2).join('\n\n')}\n`;
    const room = String(Math.max(newest.length, oldest.length) + 1);

    // Act
    const first = output(store, ['read', '2026-08', '--compact', '--max-chars', room]);
    const second = output(store, ['read', '2026-08', '--compact', '--max-chars', room, '--offset', '2']);

    // Assert
    expect(first.stdout).toBe(newest);
    expect(first.stderr).toBe('matches 1 to 2, counted from the newest; --offset 2 for older ones\n');
    expect(second.stdout).toBe(oldest);
    expect(second.stderr).toBe('');
  });

  test(`should print the newest entry alone when it is longer than --max-chars`, () => {
    // Arrange
    const store = fixture();
    seed(store, TAGGED);

    // Act
    const result = output(store, ['read', '2026-08-03', '--max-chars', '10']);

    // Assert
    expect(result.stdout).toBe(entryText(store, '2026-08-03T150000Z'));
    expect(result.stderr).toBe('matches 1 to 1, counted from the newest; --offset 1 for older ones\n');
  });

  test(`should refuse a --max-chars that is not a number`, () => {
    // Arrange
    const store = fixture();
    seed(store, TAGGED);

    // Act
    const result = fails(store, ['read', '2026-08-03', '--max-chars', 'lots']);

    // Assert
    expect(result.status).toBe(2);
    expect(result.stderr).toBe('lots: --max-chars takes a number\n');
  });
});

describe('list with several terms', () => {
  test(`should keep an entry that has every term, anywhere in it`, () => {
    // Arrange
    const store = fixture();
    seed(store, TAGGED);

    // Act
    const listed = rows(run(store, ['list', 'codex', 'trust']));

    // Assert
    expect(listed.map((row) => row.id)).toEqual(['2026-08-04T100000Z']);
  });

  test(`should read each term as an extended regex, ignoring case`, () => {
    // Arrange
    const store = fixture();
    seed(store, TAGGED);

    // Act
    const listed = rows(run(store, ['list', 'GIF|vhs']));

    // Assert
    expect(listed.map((row) => row.id)).toEqual(['2026-08-03T150000Z', '2026-08-04T100000Z']);
  });

  test(`should keep a backslash in a regex`, () => {
    // Arrange
    const store = fixture();
    seed(store, TAGGED);

    // Act
    const escaped = rows(run(store, ['list', 'readme\\.']));
    const plain = rows(run(store, ['list', 'readme.']));

    // Assert
    expect(escaped.length).toBe(0);
    expect(plain.map((row) => row.id)).toEqual(['2026-08-04T100000Z']);
  });

  test(`should take the characters of a term literally with --fixed`, () => {
    // Arrange
    const store = fixture();
    seed(store, [
      { stem: '2026-08-03T091500Z', summary: 'Built the c++ addon.' },
      { stem: '2026-08-04T091500Z', summary: 'Built the c addon.' },
    ]);

    // Act
    const listed = rows(run(store, ['list', '--fixed', 'c++']));
    const regex = rows(run(store, ['list', '--fixed', 'gif|vhs']));

    // Assert
    expect(listed.map((row) => row.id)).toEqual(['2026-08-03T091500Z']);
    expect(regex.length).toBe(0);
  });

  test(`should refuse a regex it cannot read and point to --fixed`, () => {
    // Arrange
    const store = fixture();
    seed(store, TAGGED);

    // Act
    const result = output(store, ['list', 'c++(']);

    // Assert
    expect(result.status).toBe(2);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain('--fixed');
  });

  /** An escape such as `\\S` is an extension of some awks, and only there can it be lowered by mistake. */
  test.skipIf(!awkKnows('\\S'))(`should keep the case of an escape in a regex`, () => {
    // Arrange
    const store = fixture();
    seed(store, [{ stem: '2026-08-03T091500Z', summary: 'Done.', body: 'ok' }]);

    // Act
    const listed = rows(run(store, ['list', '\\S']));

    // Assert
    expect(listed.map((row) => row.id)).toEqual(['2026-08-03T091500Z']);
  });

  test(`should be the usage error for search, which list replaces`, () => {
    // Arrange
    const store = fixture();
    seed(store, TAGGED);

    // Act
    const result = fails(store, ['search', 'codex']);

    // Assert
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('usage: agent-journal');
  });
});

describe('list with the matching line', () => {
  test(`should add the first matching line as a fourth column when there are terms`, () => {
    // Arrange
    const store = fixture();
    seed(store, TAGGED);

    // Act
    const out = run(store, ['list', 'trust']);

    // Assert
    expect(out).toBe(
      [
        '2026-08-03T150000Z\tnebula\tTried a vhs tape for the demo.\tTrust prompts broke the recording.',
        '2026-08-04T100000Z\tcheckout-api\tRecorded the README GIF.\tCodex asked for hook trust first.',
        '',
      ].join('\n'),
    );
  });

  test(`should leave the line empty when the summary matched, since the summary is shown`, () => {
    // Arrange
    const store = fixture();
    seed(store, TAGGED);

    // Act
    const out = run(store, ['list', 'reverted']);

    // Assert
    expect(out).toBe('2026-08-03T091500Z\tnebula\tReverted the cache key change.\t\n');
  });

  test(`should give the body line of a term that matched only there`, () => {
    // Arrange
    const store = fixture();
    seed(store, TAGGED);

    // Act
    const out = run(store, ['list', 'reverted', 'turn number']);

    // Assert
    expect(out).toBe(
      '2026-08-03T091500Z\tnebula\tReverted the cache key change.\tThe key included the turn number, so codex never hit the cache.\n',
    );
  });

  test(`should cut a long line to the part around the match`, () => {
    // Arrange
    const store = fixture();
    seed(store, [
      { stem: '2026-08-03T091500Z', summary: 'Long.', body: `${'a '.repeat(150)}needle ${'b '.repeat(150)}` },
    ]);

    // Act
    const line = run(store, ['list', 'needle']).trimEnd().split('\t')[3];

    // Assert
    expect(line).toBe(`…${'a '.repeat(30)}needle ${'b '.repeat(46)}b…`);
  });

  test(`should print the line under the entry in a terminal`, () => {
    // Arrange
    const store = fixture();
    seed(store, TAGGED);

    // Act
    const shown = terminal(store, ['list', 'trust'], { env: { NO_COLOR: '1' } }).split('\n');

    // Assert
    expect(shown.slice(0, 4)).toEqual([
      '2026-08-03T150000Z  nebula        Tried a vhs tape for the demo.',
      '    Trust prompts broke the recording.',
      '2026-08-04T100000Z  checkout-api  Recorded the README GIF.',
      '    Codex asked for hook trust first.',
    ]);
  });

  test(`should keep three columns without terms`, () => {
    // Arrange
    const store = fixture();
    seed(store, TAGGED);

    // Act
    const out = run(store, ['list', '--project', 'nebula']);

    // Assert
    expect(out).toBe(
      [
        '2026-08-03T091500Z\tnebula\tReverted the cache key change.',
        '2026-08-03T150000Z\tnebula\tTried a vhs tape for the demo.',
        '',
      ].join('\n'),
    );
  });
});

describe('filters on the recorded fields', () => {
  test(`should filter by host`, () => {
    // Arrange
    const store = fixture();
    seed(store, TAGGED);

    // Act
    const listed = rows(run(store, ['list', '--host', 'chris-macbook']));

    // Assert
    expect(listed.map((row) => row.id)).toEqual(['2026-08-03T091500Z', '2026-08-04T100000Z']);
  });

  test(`should filter by user`, () => {
    // Arrange
    const store = fixture();
    seed(store, TAGGED);

    // Act
    const listed = rows(run(store, ['list', '--user', 'agent']));

    // Assert
    expect(listed.map((row) => row.id)).toEqual(['2026-08-03T150000Z']);
  });

  test(`should filter by the agent name, by the model, or by both`, () => {
    // Arrange
    const store = fixture();
    seed(store, TAGGED);

    // Act
    const name = rows(run(store, ['list', '--agent', 'claude']));
    const model = rows(run(store, ['list', '--agent', 'opus-*']));
    const both = rows(run(store, ['list', '--agent', 'claude/sonnet-5-5']));
    const neither = rows(run(store, ['list', '--agent', 'claude/gpt-*']));

    // Assert
    expect(name.map((row) => row.id)).toEqual(['2026-08-03T091500Z', '2026-08-04T100000Z']);
    expect(model.map((row) => row.id)).toEqual(['2026-08-03T091500Z']);
    expect(both.map((row) => row.id)).toEqual(['2026-08-04T100000Z']);
    expect(neither.length).toBe(0);
  });

  test(`should take a star and a question mark in the project, the host and the user`, () => {
    // Arrange
    const store = fixture();
    seed(store, TAGGED);

    // Act
    const project = rows(run(store, ['list', '--project', 'neb*']));
    const host = rows(run(store, ['list', '--host', '*box']));
    const user = rows(run(store, ['list', '--user', 'ch?is']));

    // Assert
    expect(project.map((row) => row.id)).toEqual(['2026-08-03T091500Z', '2026-08-03T150000Z']);
    expect(host.map((row) => row.id)).toEqual(['2026-08-03T150000Z']);
    expect(user.map((row) => row.id)).toEqual(['2026-08-03T091500Z', '2026-08-04T100000Z']);
  });

  test(`should match the whole value, with the other characters as they are`, () => {
    // Arrange
    const store = fixture();
    seed(store, [
      { stem: '2026-08-03T090000Z', project: 'a.b', summary: 'A dot.' },
      { stem: '2026-08-03T100000Z', project: 'axb', summary: 'Any character.' },
      { stem: '2026-08-03T110000Z', project: 'a.b-docs', summary: 'A longer name.' },
    ]);

    // Act
    const listed = rows(run(store, ['list', '--project', 'a.b']));

    // Assert
    expect(listed.map((row) => row.summary)).toEqual(['A dot.']);
  });

  test(`should keep a backslash in a filter value`, () => {
    // Arrange
    const store = fixture();
    seed(store, [
      { stem: '2026-08-03T091500Z', summary: 'From the domain.', user: 'CORP\\nina' },
      { stem: '2026-08-04T091500Z', summary: 'From another.', user: 'nina' },
    ]);

    // Act
    const listed = rows(run(store, ['list', '--user', 'CORP\\nina']));

    // Assert
    expect(listed.map((row) => row.summary)).toEqual(['From the domain.']);
  });

  test(`should combine a filter with a search`, () => {
    // Arrange
    const store = fixture();
    seed(store, TAGGED);

    // Act
    const listed = rows(run(store, ['list', 'codex', '--host', 'cookiebox']));

    // Assert
    expect(listed.length).toBe(0);
  });

  test(`should apply the same filters to read with a period`, () => {
    // Arrange
    const store = fixture();
    seed(store, TAGGED);

    // Act
    const shown = run(store, ['read', '2026-08', '--host', 'cookiebox', '--user', 'agent']);

    // Assert
    expect(summariesOf(shown)).toEqual(['summary: "Tried a vhs tape for the demo."']);
  });
});

describe('filters on the branch and the commit', () => {
  const FIRST = '3f2a9c1d0b8e7f6a5c4d3e2f1a0b9c8d7e6f5a4b';
  const SECOND = '9e8d7c6b5a4f3e2d1c0b9a8f7e6d5c4b3a2f1e0d';

  /** Two branches of one project, and one entry written outside a repository. */
  const ON_BRANCHES: Array<Entry> = [
    { stem: '2026-08-03T091500Z', project: 'repo', branch: 'main', commit: FIRST, summary: 'On main.' },
    { stem: '2026-08-04T091500Z', project: 'repo', branch: 'fix-retry', commit: SECOND, summary: 'On the fix.' },
    { stem: '2026-08-05T091500Z', project: 'repo', branch: 'fix-cache', commit: SECOND, summary: 'On the cache fix.' },
    { stem: '2026-08-06T091500Z', summary: 'Outside a repository.' },
  ];

  test(`should filter by the branch, with a star and a question mark`, () => {
    // Arrange
    const store = fixture();
    seed(store, ON_BRANCHES);

    // Act
    const exact = rows(run(store, ['list', '--branch', 'main']));
    const pattern = rows(run(store, ['list', '--branch', 'fix-*']));

    // Assert
    expect(exact.map((row) => row.summary)).toEqual(['On main.']);
    expect(pattern.map((row) => row.summary)).toEqual(['On the fix.', 'On the cache fix.']);
  });

  test(`should filter by the whole hash of the commit, or by its start in any case`, () => {
    // Arrange
    const store = fixture();
    seed(store, ON_BRANCHES);

    // Act
    const whole = rows(run(store, ['list', '--commit', FIRST]));
    const start = rows(run(store, ['list', '--commit', SECOND.slice(0, 7).toUpperCase()]));

    // Assert
    expect(whole.map((row) => row.summary)).toEqual(['On main.']);
    expect(start.map((row) => row.summary)).toEqual(['On the fix.', 'On the cache fix.']);
  });

  test(`should combine the branch and the commit with a search and with read for a period`, () => {
    // Arrange
    const store = fixture();
    seed(store, ON_BRANCHES);

    // Act
    const listed = rows(run(store, ['list', 'fix', '--commit', SECOND.slice(0, 7), '--branch', 'fix-cache']));
    const shown = run(store, ['read', '2026-08', '--branch', 'main']);

    // Assert
    expect(listed.map((row) => row.summary)).toEqual(['On the cache fix.']);
    expect(shown.match(/^summary: .*$/gm)).toEqual(['summary: "On main."']);
  });

  test(`should take . as the branch and the commit checked out where it runs`, () => {
    // Arrange
    const store = fixture();
    const tree = worktree(store, 'fix-retry');
    const head = execFileSync('git', ['-C', store.repo, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    seed(store, [
      ...ON_BRANCHES,
      { stem: '2026-08-07T091500Z', project: 'repo', branch: 'main', commit: head, summary: 'At the head.' },
    ]);

    // Act
    const branch = rows(run(store, ['list', '--branch', '.'], { at: tree }));
    const commit = rows(run(store, ['list', '--commit', '.'], { at: store.repo }));

    // Assert
    expect(branch.map((row) => row.summary)).toEqual(['On the fix.']);
    expect(commit.map((row) => row.summary)).toEqual(['At the head.']);
  });

  test(`should count the entries per branch`, () => {
    // Arrange
    const store = fixture();
    seed(store, ON_BRANCHES);

    // Act
    const result = run(store, ['list', '--by', 'branch']);

    // Assert
    expect(result).toBe('1\t(none)\n1\tfix-cache\n1\tfix-retry\n1\tmain\ntotal\t4\n');
  });

  test(`should refuse a commit that is not a hash, rather than list nothing`, () => {
    // Arrange
    const store = fixture();
    seed(store, ON_BRANCHES);

    // Act
    const result = fails(store, ['list', '--commit', 'HEAD~1']);

    // Assert
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('not a commit');
  });

  test(`should refuse . before the first commit`, () => {
    // Arrange
    const store = fixture();
    seed(store, ON_BRANCHES);

    // Act
    const result = fails(store, ['list', '--commit', '.'], { at: store.repo });

    // Assert
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('has no commit checked out');
  });

  test(`should refuse . on a detached HEAD and outside a repository`, () => {
    // Arrange
    const store = fixture();
    seed(store, ON_BRANCHES);
    worktree(store, 'other');
    execFileSync('git', ['-C', store.repo, 'checkout', '-q', '--detach']);

    // Act
    const detached = fails(store, ['list', '--branch', '.'], { at: store.repo });
    const outside = fails(store, ['read', '2026', '--branch', '.'], { at: store.home });

    // Assert
    expect([detached.status, outside.status]).toEqual([2, 2]);
    expect(detached.stderr).toContain('has no branch checked out');
    expect(outside.stderr).toContain('not in a repository');
  });

  test(`should refuse the branch and the commit with read by id`, () => {
    // Arrange
    const store = fixture();
    seed(store, ON_BRANCHES);

    // Act
    const branch = fails(store, ['read', '2026-08-03T091500Z', '--branch', 'main']);
    const commit = fails(store, ['read', '2026-08-03T091500Z', '--commit', FIRST]);

    // Assert
    expect([branch.status, commit.status]).toEqual([2, 2]);
  });
});

describe('--cwd with wildcards', () => {
  const PLACES: Array<Entry> = [
    { stem: '2026-08-03T090000Z', summary: 'In the checkout.', cwd: '~/Developer/nebula' },
    { stem: '2026-08-03T100000Z', summary: 'In a package.', cwd: '~/Developer/nebula/packages/core' },
    { stem: '2026-08-03T110000Z', summary: 'In a worktree.', cwd: '~/Developer/worktrees/nebula/fix-cache' },
    { stem: '2026-08-03T120000Z', summary: 'In another worktree.', cwd: '~/Developer/worktrees/checkout-api/gif' },
    { stem: '2026-08-03T130000Z', summary: 'In a longer name.', cwd: '~/Developer/nebula-docs' },
  ];

  function summaries(store: Fixture, cwd: string): Array<string> {
    return rows(run(store, ['list', '--cwd', cwd])).map((row) => row.summary);
  }

  test(`should match a directory and the directories under it, not a longer name`, () => {
    // Arrange
    const store = fixture();
    seed(store, PLACES);

    // Act
    const listed = summaries(store, '~/Developer/nebula');

    // Assert
    expect(listed).toEqual(['In the checkout.', 'In a package.']);
  });

  test(`should match one part of a path for a star`, () => {
    // Arrange
    const store = fixture();
    seed(store, PLACES);

    // Act
    const worktrees = summaries(store, '~/Developer/worktrees/*/fix-*');
    const named = summaries(store, '~/Developer/nebula*');

    // Assert
    expect(worktrees).toEqual(['In a worktree.']);
    expect(named).toEqual(['In the checkout.', 'In a package.', 'In a longer name.']);
  });

  test(`should match one character for a question mark`, () => {
    // Arrange
    const store = fixture();
    seed(store, PLACES);

    // Act
    const listed = summaries(store, '~/Developer/worktrees/checkout-ap?');

    // Assert
    expect(listed).toEqual(['In another worktree.']);
  });

  test(`should take the other characters of a pattern as they are`, () => {
    // Arrange
    const store = fixture();
    seed(store, [
      { stem: '2026-08-03T090000Z', summary: 'A dot.', cwd: '~/Developer/a.b' },
      { stem: '2026-08-03T100000Z', summary: 'Any character.', cwd: '~/Developer/axb' },
    ]);

    // Act
    const listed = summaries(store, '~/Developer/a.b');

    // Assert
    expect(listed).toEqual(['A dot.']);
  });
});

describe('options that list no longer takes', () => {
  test.each([[['list', 'cache', '--summary-only']], [['list', '--count', 'project']], [['list', '--session', 'aaaa']]])(
    `should refuse %j`,
    (args) => {
      // Arrange
      const store = fixture();
      seed(store, TAGGED);

      // Act
      const result = fails(store, args);

      // Assert
      expect(result.status).toBe(2);
    },
  );
});

describe('--date with a relative day', () => {
  test(`should take today and yesterday`, () => {
    // Arrange
    const store = fixture();
    seed(store, TAGGED);
    const now = { AGENT_JOURNAL_NOW: String(Date.parse('2026-08-04T12:00:00Z') / 1_000) };

    // Act
    const today = rows(run(store, ['list', '--date', 'today'], { env: now }));
    const yesterday = rows(run(store, ['list', '--date', 'yesterday'], { env: now }));

    // Assert
    expect(today.map((row) => row.id)).toEqual(['2026-08-04T100000Z']);
    expect(yesterday.map((row) => row.id)).toEqual(['2026-08-03T091500Z', '2026-08-03T150000Z']);
  });
});

describe('a list that is cut', () => {
  test(`should say on stderr how many matched and how to get the older ones`, () => {
    // Arrange
    const store = fixture();
    seed(store, TAGGED);

    // Act
    const first = output(store, ['list', '--limit', '2']);
    const second = output(store, ['list', '--limit', '1', '--offset', '2']);

    // Assert
    expect(rows(first.stdout).length).toBe(2);
    expect(first.stderr).toBe('matches 1 to 2, counted from the newest; --offset 2 for older ones\n');
    expect(second.stderr).toBe('matches 3 to 3, counted from the newest; --offset 3 for older ones\n');
  });

  test(`should come after the entries when both streams go to one place`, () => {
    // Arrange
    const store = fixture();
    seed(store, TAGGED);

    // Act
    const both = merged(store, ['list', '--limit', '1']).trim();

    // Assert
    expect(both.split('\n').at(-1)).toBe('matches 1 to 1, counted from the newest; --offset 1 for older ones');
  });

  test(`should say nothing when no older match is left`, () => {
    // Arrange
    const store = fixture();
    seed(store, TAGGED);

    // Act
    const all = output(store, ['list']);
    const last = output(store, ['list', '--limit', '2', '--offset', '2']);

    // Assert
    expect(all.stderr).toBe('');
    expect(last.stderr).toBe('');
  });

  test(`should count the matches of a search, not the entries`, () => {
    // Arrange
    const store = fixture();
    seed(store, TAGGED);

    // Act
    const result = output(store, ['list', 'gif|vhs', '--limit', '1']);

    // Assert
    expect(result.stderr).toBe('matches 1 to 1, counted from the newest; --offset 1 for older ones\n');
  });

  test(`should come after the entries for read with a period`, () => {
    // Arrange
    const store = fixture();
    seed(store, TAGGED);

    // Act
    const both = merged(store, ['read', '2026-08', '--limit', '1']).trim();

    // Assert
    expect(both.split('\n').at(0)).toBe('---');
    expect(both.split('\n').at(-1)).toBe('matches 1 to 1, counted from the newest; --offset 1 for older ones');
  });

  test(`should stop reading once it has one match more than it shows`, () => {
    // Arrange
    const store = fixture();
    seed(store, TAGGED);
    const broken = join(store.journalDir, '2026-08-01T000000Z.md');
    writeFileSync(broken, '---\nsummary: "Locked."\n---\n');
    chmodSync(broken, 0o000);

    // Act
    const result = output(store, ['list', '--limit', '2']);

    // Assert
    expect(result.stderr).toBe('matches 1 to 2, counted from the newest; --offset 2 for older ones\n');
  });

  test(`should say so for read with a period and a limit`, () => {
    // Arrange
    const store = fixture();
    seed(store, TAGGED);

    // Act
    const result = output(store, ['read', '2026-08', '--limit', '1']);

    // Assert
    expect(result.stderr).toBe('matches 1 to 1, counted from the newest; --offset 1 for older ones\n');
  });
});

describe('read with several ids', () => {
  /** The tools run without a permission check, so an id must never reach a file outside the journal folder. */
  test.each([['../other/2026'], ['2026/../../other'], ['*'], ['notes']])(
    `should refuse %s, which is not an entry id, and read nothing`,
    (id) => {
      // Arrange
      const store = fixture();
      seed(store, TAGGED);
      const other = join(store.home, 'other');
      mkdirSync(other, { recursive: true });
      writeFileSync(join(other, '2026-01-01T000000Z.md'), '---\nsummary: "Outside the journal."\n---\n\nSecret.\n');

      // Act
      const result = fails(store, ['read', id]);

      // Assert
      expect(result.status).toBe(2);
      expect(result.stderr).toBe(`not an entry id: ${id}. An id is a time such as 2026-10-07T142000Z, or a prefix of one\n`);
    },
  );

  test(`should print each entry in full, in the order given, with one blank line between`, () => {
    // Arrange
    const store = fixture();
    seed(store, TAGGED);

    // Act
    const shown = run(store, ['read', '2026-08-04T100000Z', '2026-08-03T091500Z']);

    // Assert
    expect(shown).toBe(`${entryText(store, '2026-08-04T100000Z')}\n${entryText(store, '2026-08-03T091500Z')}`);
  });

  test(`should take latest and a unique prefix among them`, () => {
    // Arrange
    const store = fixture();
    seed(store, TAGGED);

    // Act
    const shown = run(store, ['read', 'latest', '2026-08-04T10']);

    // Assert
    expect(summariesOf(shown)).toEqual([
      'summary: "Answered a question outside any repository."',
      'summary: "Recorded the README GIF."',
    ]);
  });

  test(`should print nothing and name each id that failed`, () => {
    // Arrange
    const store = fixture();
    seed(store, TAGGED);

    // Act
    const result = output(store, ['read', '2026-08-04T100000Z', '2019-01-01T000000Z', '2026-08-03T']);

    // Assert
    expect(result.status).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain('no entry matches 2019-01-01T000000Z');
    expect(result.stderr).toContain('2026-08-03T matches 2 entries:');
  });

  test(`should refuse a period among several ids`, () => {
    // Arrange
    const store = fixture();
    seed(store, TAGGED);

    // Act
    const result = fails(store, ['read', '2026-08-04T100000Z', 'today']);

    // Assert
    expect(result.status).toBe(2);
  });

  test(`should print the ids in compact form, and stop before an entry that does not fit --max-chars`, () => {
    // Arrange
    const store = fixture();
    seed(store, TAGGED);
    const first = '2026-08-04T100000Z\tcheckout-api\tRecorded the README GIF.\nCodex asked for hook trust first.\n';

    // Act
    const result = output(store, [
      'read',
      '2026-08-04T100000Z',
      '2026-08-03T091500Z',
      '2026-08-03T150000Z',
      '--compact',
      '--max-chars',
      String(first.length + 1),
    ]);

    // Assert
    expect(result.stdout).toBe(first);
    expect(result.stderr).toBe(
      'not shown, as they do not fit in one answer: 2026-08-03T091500Z 2026-08-03T150000Z. Read them in another call\n',
    );
  });
});

describe('a journal with more names than one command line holds', () => {
  /**
   * The names of all entries together are longer than the arguments that one
   * program can get (1 MB on macOS, 2 MB on most Linux systems), as they are in
   * a journal of a few years in a deep directory.
   */
  function large(): { store: Fixture; newest: string; oldest: string } {
    const store = fixture();
    /** A path of about 800 characters, near the limit of a path on macOS, so that fewer files are enough. */
    const dir = join(store.home, ...Array.from({ length: 3 }, () => 'a'.repeat(240)), 'journal');
    mkdirSync(dir, { recursive: true });
    const stems = Array.from({ length: 3_000 }, (_, index) => {
      const date = new Date(Date.UTC(2020, 0, 1) + index * 3_600_000);
      return date
        .toISOString()
        .replace(/\.\d{3}Z$/, 'Z')
        .replaceAll(':', '');
    });
    for (const stem of stems) {
      writeFileSync(
        join(dir, `${stem}.md`),
        `---\ndate: ${stem}\nproject: big\nsummary: "Entry ${stem}"\n---\n\nBody.\n`,
      );
    }
    run(store, ['config', 'set', 'journal_dir', dir]);
    return { store, newest: stems.at(-1)!, oldest: stems[0]! };
  }

  test(`should list and read its entries`, { timeout: 30_000 }, () => {
    // Arrange
    const { store, newest, oldest } = large();

    // Act
    const listed = output(store, ['list', '--limit', '1']);
    const searched = output(store, ['list', `Entry ${oldest}`, '--fixed']);
    const read = output(store, ['read', newest.slice(0, 10)]);

    // Assert
    expect(rows(listed.stdout).map((row) => row.id)).toEqual([newest]);
    expect(rows(searched.stdout).map((row) => row.id)).toEqual([oldest]);
    expect(read.status).toBe(0);
    expect(read.stdout).toContain(`summary: "Entry ${newest}"`);
  });
});

describe('list --by', () => {
  /** A caller that reads only the counts must still see that there are none, not an empty answer. */
  test(`should count a total of 0 in an empty journal, and still say that it is empty`, () => {
    // Arrange
    const store = fixture();
    seed(store, []);

    // Act
    const result = output(store, ['list', '--by', 'project']);

    // Assert
    expect(result.status).toBe(0);
    expect(result.stdout).toBe('total\t0\n');
    expect(result.stderr).toContain('no entries yet');
  });

  test(`should count the entries per project, the largest count first`, () => {
    // Arrange
    const store = fixture();
    seed(store, ENTRIES);

    // Act
    const counted = run(store, ['list', '--by', 'project']);

    // Assert
    expect(counted).toBe('2\tcheckout-api\n1\t(none)\n1\tnebula\ntotal\t4\n');
  });

  test(`should count every match, also past the default limit, with no note`, () => {
    // Arrange
    const store = fixture();
    const many: Array<Entry> = Array.from({ length: 25 }, (_, i) => ({
      stem: `2026-08-${String(i + 1).padStart(2, '0')}T120000Z`,
      project: 'nebula',
      summary: `Entry ${i + 1}.`,
      cwd: '~/Developer/nebula',
      body: 'Body.',
    }));
    seed(store, many);

    // Act
    const result = output(store, ['list', '--by', 'project']);

    // Assert
    expect(result.status).toBe(0);
    expect(result.stdout).toBe('25\tnebula\ntotal\t25\n');
    expect(result.stderr).toBe('');
  });

  test(`should count only the entries that the filters and the terms keep`, () => {
    // Arrange
    const store = fixture();
    seed(store, ENTRIES);

    // Act
    const since = run(store, ['list', '--by', 'project', '--since', '2026-08-05']);
    const term = run(store, ['list', 'jitter', '--by', 'project']);

    // Assert
    expect(since).toBe('2\tcheckout-api\n1\t(none)\ntotal\t3\n');
    expect(term).toBe('1\tcheckout-api\ntotal\t1\n');
  });

  test(`should count per local day, the oldest day first`, () => {
    // Arrange
    const store = fixture();
    seed(store, [
      { stem: '2026-08-03T091500Z', project: 'nebula', summary: 'Morning.', cwd: '~/Developer/nebula', body: 'B.' },
      /** A quarter past midnight in Berlin, so the next local day. */
      { stem: '2026-08-03T221500Z', project: 'nebula', summary: 'Late.', cwd: '~/Developer/nebula', body: 'B.' },
      { stem: '2026-08-04T100000Z', project: 'nebula', summary: 'Next.', cwd: '~/Developer/nebula', body: 'B.' },
      { stem: '2026-08-04T110000Z', project: 'nebula', summary: 'Again.', cwd: '~/Developer/nebula', body: 'B.' },
      { stem: '2026-08-09T110000Z', project: 'nebula', summary: 'Later.', cwd: '~/Developer/nebula', body: 'B.' },
    ]);

    // Act
    const berlin = run(store, ['list', '--by', 'date'], { env: { TZ: 'Europe/Berlin' } });
    const utc = run(store, ['list', '--by', 'date']);

    // Assert
    expect(berlin).toBe('1\t2026-08-03\n3\t2026-08-04\n1\t2026-08-09\ntotal\t5\n');
    expect(utc).toBe('2\t2026-08-03\n2\t2026-08-04\n1\t2026-08-09\ntotal\t5\n');
  });

  test(`should keep the whole of a local day on which the clocks change`, () => {
    // Arrange
    const store = fixture();
    seed(store, [
      /** Twenty past midnight in Berlin, still in summer time. */
      { stem: '2026-10-24T222000Z', project: 'nebula', summary: 'First.', cwd: '~/Developer/nebula', body: 'B.' },
      /** A minute before midnight in Berlin, in winter time. */
      { stem: '2026-10-25T225900Z', project: 'nebula', summary: 'Last.', cwd: '~/Developer/nebula', body: 'B.' },
      { stem: '2026-10-25T230000Z', project: 'nebula', summary: 'Next.', cwd: '~/Developer/nebula', body: 'B.' },
    ]);

    // Act
    const counted = run(store, ['list', '--by', 'date'], { env: { TZ: 'Europe/Berlin' } });

    // Assert
    expect(counted).toBe('2\t2026-10-25\n1\t2026-10-26\ntotal\t3\n');
  });

  test(`should count per host, per user and per agent`, () => {
    // Arrange
    const store = fixture();
    seed(store, TAGGED);

    // Act
    const host = run(store, ['list', '--by', 'host']);
    const user = run(store, ['list', '--by', 'user']);
    const agent = run(store, ['list', '--by', 'agent']);

    // Assert
    expect(host).toBe('2\tchris-macbook\n1\t(none)\n1\tcookiebox\ntotal\t4\n');
    expect(user).toBe('2\tchris\n1\t(none)\n1\tagent\ntotal\t4\n');
    expect(agent).toBe('1\t(none)\n1\tclaude/opus-5-5\n1\tclaude/sonnet-5-5\n1\tcodex/gpt-5\ntotal\t4\n');
  });

  test(`should give a total of 0 when nothing matches`, () => {
    // Arrange
    const store = fixture();
    seed(store, ENTRIES);

    // Act
    const result = output(store, ['list', '--by', 'project', '--date', '2019']);

    // Assert
    expect(result.status).toBe(0);
    expect(result.stdout).toBe('total\t0\n');
  });

  test.each([
    [['list', '--by', 'project', '--limit', '5']],
    [['list', '--by', 'project', '--offset', '5']],
    [['list', '--by', 'summary']],
    [['list', '--by']],
    [['read', '2026-08', '--by', 'project']],
  ])(`should refuse %j`, (args) => {
    // Arrange
    const store = fixture();
    seed(store, ENTRIES);

    // Act
    const result = fails(store, args);

    // Assert
    expect(result.status).toBe(2);
  });
});

describe('a journal with no entries, or no folder', () => {
  test(`should fail to read the latest entry of an empty journal, and say that it is empty`, () => {
    // Arrange
    const store = fixture();
    seed(store, []);

    // Act
    const result = fails(store, ['read', 'latest']);

    // Assert
    expect(result.status).toBe(1);
    expect(result.stderr).toBe(`no entries in ${store.journalDir}\n`);
  });

  test(`should fail to read a period of an empty journal, and name the period`, () => {
    // Arrange
    const store = fixture();
    seed(store, []);

    // Act
    const result = fails(store, ['read', 'today']);

    // Assert
    expect(result.status).toBe(1);
    expect(result.stderr).toBe('no entry matches today\n');
  });

  /** A folder that is not there is a wrong setting, not an empty journal, so each command fails and names it. */
  test.each([
    [['list']],
    [['list', 'deploy']],
    [['list', '--by', 'project']],
    [['read', 'latest']],
    [['read', 'today']],
  ])(`should fail and name the folder when the journal folder does not exist: %j`, (args) => {
    // Arrange
    const store = fixture();
    const missing = join(store.home, 'nowhere');
    configure(store, ['set', 'journal_dir', missing]);
    /** Setting the folder creates it, so it goes again: a folder deleted or unmounted later. */
    rmSync(missing, { recursive: true });

    // Act
    const result = fails(store, args);

    // Assert
    expect(result.status).toBe(3);
    expect(result.stderr).toBe(`no journal at ${missing}\n`);
  });
});
