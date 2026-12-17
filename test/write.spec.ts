import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { parse } from 'yaml';
import {
  configure,
  FAKE_LOCAL_HOST_NAME,
  FAKE_LOGIN,
  type Fixture,
  fails,
  fixture,
  frontmatter,
  GIT_IDENTITY,
  rows,
  run,
  seed,
  tilde,
  worktree,
} from './helpers.js';

/**
 * A stand-in for `$EDITOR`: it fills the summary in and appends a body, the way
 * a person would, without needing a terminal to do it on.
 */
function editor(store: Fixture, summary: string, body = 'What was decided, and why.'): string {
  const path = join(store.home, 'fake-editor');

  writeFileSync(
    path,
    [
      '#!/bin/sh',
      `awk '{ sub(/^summary: ""$/, "summary: \\"${summary}\\""); print }' "$1" > "$1.new"`,
      'mv "$1.new" "$1"',
      `printf '%s\\n' '${body}' >> "$1"`,
      '',
    ].join('\n'),
  );
  chmodSync(path, 0o755);

  return path;
}

/** The one entry a case has written. */
function written(store: Fixture): { name: string; text: string } {
  const names = readdirSync(store.journalDir);
  expect(names.length).toBe(1);
  return { name: names[0], text: readFileSync(join(store.journalDir, names[0]), 'utf8') };
}

describe('write', () => {
  test(`should write an entry from a summary given on the command line`, () => {
    // Arrange
    const store = fixture();

    // Act
    run(store, ['write', '--summary', 'Added the write command.'], { at: store.repo });

    // Assert
    const entry = written(store);
    expect(frontmatter(entry.text).summary).toBe('Added the write command.');
  });

  test(`should leave no draft folder behind in the temp folder`, () => {
    // Arrange
    const store = fixture();

    // Act
    run(store, ['write', '--summary', 'Added the write command.'], { at: store.repo });

    // Assert
    expect(readdirSync(join(store.home, 'tmp'))).toEqual([]);
  });

  test(`should take the body from stdin`, () => {
    // Arrange
    const store = fixture();

    // Act
    run(store, ['write', '--summary', 'Added the write command.'], {
      at: store.repo,
      stdin: 'The detail the summary had to leave out.\n',
    });

    // Assert
    expect(written(store).text).toContain('The detail the summary had to leave out.');
  });

  test(`should take the body from its own flag`, () => {
    // Arrange
    const store = fixture();

    // Act
    run(store, ['write', '--summary', 'Both given.', '--body', 'The body, from a flag.'], { at: store.repo });

    // Assert
    const entry = written(store).text;
    expect(frontmatter(entry).summary).toBe('Both given.');
    expect(entry).toContain('---\n\nThe body, from a flag.\n');
  });

  test(`should let the body flag win over a pipe, rather than reading both`, () => {
    // Arrange
    const store = fixture();

    // Act
    run(store, ['write', '--summary', 'Both offered.', '--body', 'The body, from a flag.'], {
      at: store.repo,
      stdin: 'Ignored, because --body already said.\n',
    });

    // Assert
    const entry = written(store).text;
    expect(entry).toContain('The body, from a flag.');
    expect(entry).not.toContain('Ignored');
  });

  test(`should use one instant for both the filename and the date field`, () => {
    // Arrange
    const store = fixture();

    // Act
    run(store, ['write', '--summary', 'One clock read.'], { at: store.repo });

    // Assert
    const entry = written(store);
    const stem = entry.name.replace(/\.md$/, '');
    expect(frontmatter(entry.text).date.replace(/:/g, '')).toBe(stem);
  });

  test(`should record the project and directory the session is in`, () => {
    // Arrange
    const store = fixture();

    // Act
    run(store, ['write', '--summary', 'Filed under the repository it was written in.'], { at: store.repo });

    // Assert
    const fields = frontmatter(written(store).text);
    expect(fields.project).toBe('repo');
    expect(fields.cwd).toBe(tilde(store, store.repo));
  });

  test(`should file under the repository when the project is given as a dot`, () => {
    // Arrange
    const store = fixture();
    const tree = worktree(store, 'wt-feature');

    // Act
    run(store, ['write', '--summary', 'Named by a dot.', '--project', '.'], { at: tree });

    // Assert
    expect(frontmatter(written(store).text).project).toBe('repo');
  });

  test(`should take the project of --cwd for a dot, not of where it runs`, () => {
    // Arrange
    const store = fixture();
    const other = join(store.home, 'other');
    execFileSync('git', ['init', '-q', other]);

    // Act
    run(store, ['write', '--summary', 'Run from elsewhere.', '--project', '.', '--cwd', store.repo], { at: other });

    // Assert
    const entry = frontmatter(written(store).text);
    expect(entry.project).toBe('repo');
    expect(entry.cwd).toBe(tilde(store, store.repo));
  });

  test(`should refuse a project that contains a tab`, () => {
    // Arrange
    const store = fixture();

    // Act
    const result = fails(store, ['write', '--summary', 'Fine.', '--project', 'a\tb'], { at: store.repo });

    // Assert
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('cannot contain a tab');
  });

  test(`should fail for a dot when --cwd is outside a repository`, () => {
    // Arrange
    const store = fixture();

    // Act
    const result = fails(store, ['write', '--summary', 'Nowhere.', '--project', '.', '--cwd', store.home], {
      at: store.repo,
    });

    // Assert
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('not in a repository');
  });

  test(`should leave the project out when the work is outside a repository`, () => {
    // Arrange
    const store = fixture();

    // Act
    run(store, ['write', '--summary', 'No repository here.'], { at: store.home });

    // Assert
    expect(frontmatter(written(store).text).project).toBeUndefined();
  });

  test(`should be listed once written`, () => {
    // Arrange
    const store = fixture();

    // Act
    run(store, ['write', '--summary', 'Round trips through list.'], { at: store.repo });
    const listed = rows(run(store, ['list']));

    // Assert
    expect(listed.length).toBe(1);
    expect(listed[0].summary).toBe('Round trips through list.');
  });

  test(`should refuse a piped body with no summary and no editor to ask in`, () => {
    // Arrange
    const store = fixture();

    // Act
    const result = fails(store, ['write'], {
      at: store.repo,
      stdin: 'A body with nothing to head it.\n',
      env: { EDITOR: '', VISUAL: '' },
    });

    // Assert
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('no summary');
    expect(readdirSync(store.journalDir).length).toBe(0);
  });

  test(`should carry a piped body into the editor when the summary is missing`, () => {
    // Arrange
    const store = fixture();

    // Act
    run(store, ['write'], {
      at: store.repo,
      stdin: 'A body that arrived on a pipe.\n',
      env: { EDITOR: editor(store, 'The editor supplied this.', '') },
    });

    // Assert
    const entry = written(store).text;
    expect(frontmatter(entry).summary).toBe('The editor supplied this.');
    expect(entry).toContain('A body that arrived on a pipe.');
  });

  test(`should file the entry under a named project rather than the resolved one`, () => {
    // Arrange
    const store = fixture();

    // Act
    run(store, ['write', '--summary', 'Filed elsewhere.', '--project', 'nebula'], { at: store.repo });

    // Assert
    expect(frontmatter(written(store).text).project).toBe('nebula');
  });

  test(`should record a session id when given one`, () => {
    // Arrange
    const store = fixture();

    // Act
    run(store, ['write', '--summary', 'From a session.', '--session-id', 'abc-123'], { at: store.repo });

    // Assert
    expect(frontmatter(written(store).text).session_id).toBe('abc-123');
  });

  test(`should write a whole entry from flags alone, as an agent's tool does, without an editor`, () => {
    // Arrange
    const store = fixture();
    const elsewhere = join(store.home, 'elsewhere');
    mkdirSync(elsewhere);

    // Act
    const out = run(
      store,
      [
        'write',
        '--summary',
        'Written through a tool.',
        '--body',
        'The body.',
        '--cwd',
        store.repo,
        '--agent',
        'pi/test-model',
        '--session-id',
        'abc-123',
      ],
      { at: elsewhere, env: { EDITOR: 'false', VISUAL: 'false' } },
    );

    // Assert
    const entry = written(store);
    expect(out).toBe(`${join(store.journalDir, entry.name)}\n`);
    const fields = frontmatter(entry.text);
    expect(`${fields.date.replaceAll(':', '')}.md`).toBe(entry.name);
    expect(fields.project).toBe('repo');
    expect(fields.summary).toBe('Written through a tool.');
    expect(fields.cwd).toBe(tilde(store, store.repo));
    expect(fields.agent).toBe('pi/test-model');
    expect(fields.session_id).toBe('abc-123');
    expect(entry.text.endsWith('---\n\nThe body.\n')).toBe(true);
  });

  test(`should leave the session id out when there is none`, () => {
    // Arrange
    const store = fixture();

    // Act
    run(store, ['write', '--summary', 'Written by a person.'], { at: store.repo });

    // Assert
    expect(frontmatter(written(store).text).session_id).toBeUndefined();
  });

  test(`should wait for a free second rather than overwrite an entry`, () => {
    // Arrange
    const store = fixture();

    // Act
    run(store, ['write', '--summary', 'First in this second.'], { at: store.repo });
    run(store, ['write', '--summary', 'Second in this second.'], { at: store.repo });

    // Assert
    const names = readdirSync(store.journalDir);
    expect(names.length).toBe(2);
    expect(new Set(names).size).toBe(2);
  });

  test(`should refuse a project that would break the frontmatter`, () => {
    // Arrange
    const store = fixture();

    // Act
    const result = fails(store, ['write', '--summary', 'Fine.', '--project', 'a: b'], { at: store.repo });

    // Assert
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('colon');
  });

  /** dash, /bin/sh on Debian and Ubuntu, and any shell in the C locale count bytes, and the tools count characters. */
  test(`should count the characters of a summary, not its bytes, in any locale`, () => {
    // Arrange
    const store = fixture();
    const arrows = '\u2192'.repeat(150);
    const env = { LC_ALL: 'C', LANG: 'C' };

    // Act
    const written = run(store, ['write', '--summary', arrows, '--body', 'The body.', '--no-sync'], {
      at: store.repo,
      env,
    });
    const refused = fails(store, ['write', '--summary', '\u2192'.repeat(201)], { at: store.repo, env });

    // Assert
    expect(written).toMatch(/\.md$/m);
    expect(refused.stderr).toContain('the summary is 201 characters, and the limit is 200');
  });

  test(`should refuse a summary longer than 200 characters`, () => {
    // Arrange
    const store = fixture();

    // Act
    const result = fails(store, ['write', '--summary', 'x'.repeat(201)], { at: store.repo });

    // Assert
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('201 characters');
    expect(readdirSync(store.journalDir).length).toBe(0);
  });

  test(`should refuse a summary given as a flag before it keeps a draft`, () => {
    // Arrange
    const store = fixture();

    // Act
    const result = fails(store, ['write', '--summary', 'x'.repeat(201), '--body', 'The body.'], { at: store.repo });

    // Assert
    expect(result.status).toBe(1);
    expect(result.stderr).toBe('the summary is 201 characters, and the limit is 200\n');
  });

  test(`should take the summary limit from the config`, () => {
    // Arrange
    const store = fixture();
    configure(store, ['set', 'summary_limit', '50']);

    // Act
    const refused = fails(store, ['write', '--summary', 'x'.repeat(51), '--body', 'The body.'], { at: store.repo });
    const written = run(store, ['write', '--summary', 'x'.repeat(50), '--body', 'The body.', '--no-sync'], {
      at: store.repo,
    });

    // Assert
    expect(refused.stderr).toBe('the summary is 51 characters, and the limit is 50\n');
    expect(written).toMatch(/\.md$/m);
  });

  test(`should refuse a body longer than 4000 characters`, () => {
    // Arrange
    const store = fixture();

    // Act
    const refused = fails(store, ['write', '--summary', 'Too long.', '--body', 'x'.repeat(4_001)], { at: store.repo });
    const written = run(store, ['write', '--summary', 'Long enough.', '--body', 'x'.repeat(4_000), '--no-sync'], {
      at: store.repo,
    });

    // Assert
    expect(refused.status).toBe(1);
    expect(refused.stderr).toBe(
      'the body is 4001 characters, and the limit is 4000. Put the details into a document in the project, and name it in the body\n',
    );
    expect(written).toMatch(/\.md$/m);
  });

  test(`should take the body limit from the config`, () => {
    // Arrange
    const store = fixture();
    configure(store, ['set', 'body_limit', '100']);

    // Act
    const refused = fails(store, ['write', '--summary', 'Too long.', '--body', 'x'.repeat(101)], { at: store.repo });

    // Assert
    expect(refused.stderr).toContain('the body is 101 characters, and the limit is 100.');
    expect(readdirSync(store.journalDir).length).toBe(0);
  });

  test(`should refuse a body from the editor that is too long, and keep the draft`, () => {
    // Arrange
    const store = fixture();
    configure(store, ['set', 'body_limit', '10']);

    // Act
    const result = fails(store, ['write'], {
      at: store.repo,
      env: { EDITOR: editor(store, 'Written through the editor.') },
    });

    // Assert
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('the body is 26 characters, and the limit is 10.');
    expect(result.stderr).toContain('draft kept at');
  });

  test(`should name the limits of the summary and the body in the guidance of the draft`, () => {
    // Arrange
    const store = fixture();
    configure(store, ['set', 'body_limit', '10']);

    // Act
    const result = fails(store, ['write'], { at: store.repo, env: { EDITOR: 'false', VISUAL: 'false' } });

    // Assert
    const draft = /draft kept at (\S+)/.exec(result.stderr)?.[1] ?? '';
    const text = readFileSync(draft, 'utf8');
    expect(text).toContain('one line, at most 200 characters');
    expect(text).toContain('the body, at most 10 characters');
  });

  test(`should refuse a summary containing a double quote`, () => {
    // Arrange
    const store = fixture();

    // Act
    const result = fails(store, ['write', '--summary', 'he said "no"'], { at: store.repo });

    // Assert
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('quote');
  });

  test(`should open the editor when no summary is given`, () => {
    // Arrange
    const store = fixture();

    // Act
    run(store, ['write'], {
      at: store.repo,
      env: { EDITOR: editor(store, 'Written through the editor.') },
    });

    // Assert
    const fields = frontmatter(written(store).text);
    expect(fields.summary).toBe('Written through the editor.');
  });

  test(`should strip the guidance comment the template carried`, () => {
    // Arrange
    const store = fixture();

    // Act
    run(store, ['write'], {
      at: store.repo,
      env: { EDITOR: editor(store, 'Written through the editor.') },
    });

    // Assert
    const text = written(store).text;
    expect(text).not.toContain('<!--');
    expect(text).toContain('---\n\nWhat was decided, and why.');
  });

  test(`should refuse an entry the editor left without a summary`, () => {
    // Arrange
    const store = fixture();

    // Act
    const result = fails(store, ['write'], { at: store.repo, env: { EDITOR: 'true' } });

    // Assert
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('summary is empty');
    expect(readdirSync(store.journalDir).length).toBe(0);
  });
});

describe('the agent it records', () => {
  test(`should record the agent it was told about`, () => {
    // Arrange
    const store = fixture();

    // Act
    run(store, ['write', '--summary', 'From an agent.', '--agent', 'codex/gpt-5.1'], { at: store.repo });

    // Assert
    expect(frontmatter(written(store).text).agent).toBe('codex/gpt-5.1');
  });

  test(`should record the same model id from each harness, as the model's API id`, () => {
    // Arrange
    const store = fixture();
    const given = [
      'claude/claude-opus-5-5[1m]',
      'pi/anthropic/claude-opus-5-5',
      'pi/Claude-Haiku-4-5-20251001',
      'claude/',
    ];

    // Act
    for (const agent of given) {
      run(store, ['write', '--summary', `From ${agent}.`, '--agent', agent], { at: store.repo });
    }

    // Assert
    const counted = run(store, ['list', '--by', 'agent']);
    expect(counted).toBe(
      '1\tclaude\n1\tclaude/claude-opus-5-5\n1\tpi/claude-haiku-4-5\n1\tpi/claude-opus-5-5\ntotal\t4\n',
    );
  });

  test(`should leave the agent out when a person wrote the entry`, () => {
    // Arrange
    const store = fixture();

    // Act
    run(store, ['write', '--summary', 'By hand.'], { at: store.repo });

    // Assert
    expect(frontmatter(written(store).text).agent).toBeUndefined();
  });

  test(`should record a model id with a colon in quotes, as the provider writes it`, () => {
    // Arrange
    const store = fixture();

    // Act
    run(store, ['write', '--summary', 'From a local model.', '--agent', 'pi/llama3:8b'], { at: store.repo });

    // Assert
    const { text } = written(store);
    expect(text).toContain('\nagent: "pi/llama3:8b"\n');
    expect(frontmatter(text).agent).toBe('pi/llama3:8b');
  });

  test(`should count and filter an agent with a colon by its whole value`, () => {
    // Arrange
    const store = fixture();
    run(store, ['write', '--summary', 'From a local model.', '--agent', 'pi/llama3:8b'], { at: store.repo });

    // Act
    const counted = run(store, ['list', '--by', 'agent']);
    const filtered = run(store, ['list', '--agent', 'pi/llama3:8b']);

    // Assert
    expect(counted).toBe('1\tpi/llama3:8b\ntotal\t1\n');
    expect(rows(filtered).map((row) => row.summary)).toEqual(['From a local model.']);
  });

  test(`should refuse an agent that would break the frontmatter`, () => {
    // Arrange
    const store = fixture();

    // Act
    const result = fails(store, ['write', '--summary', 'Fine.', '--agent', 'a"b'], { at: store.repo });

    // Assert
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('quote');
  });

  test(`should refuse an agent with a tab, which would add a column to a count`, () => {
    // Arrange
    const store = fixture();

    // Act
    const result = fails(store, ['write', '--summary', 'Fine.', '--agent', 'pi/a:\tb'], { at: store.repo });

    // Assert
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('tab');
  });
});

describe('the machine and the account it records', () => {
  test(`should record the host and the user after the directory`, () => {
    // Arrange
    const store = fixture();
    configure(store, ['set', 'host', 'macbook']);
    configure(store, ['set', 'user', 'chris']);

    // Act
    run(store, ['write', '--summary', 'On the laptop.', '--agent', 'claude/opus'], { at: store.repo });

    // Assert
    const keys = Object.keys(frontmatter(written(store).text));
    expect(keys).toEqual(['date', 'summary', 'project', 'branch', 'cwd', 'host', 'user', 'agent']);
    expect(frontmatter(written(store).text).host).toBe('macbook');
    expect(frontmatter(written(store).text).user).toBe('chris');
  });

  // A YAML reader takes a bare `null` or `12345` as another type, not as a name.
  test(`should quote the host and the user`, () => {
    // Arrange
    const store = fixture();
    configure(store, ['set', 'host', '12345']);
    configure(store, ['set', 'user', 'null']);

    // Act
    run(store, ['write', '--summary', 'Quoted.'], { at: store.repo });

    // Assert
    const text = written(store).text;
    expect(text).toContain('\nhost: "12345"\n');
    expect(text).toContain('\nuser: "null"\n');
  });

  test(`should leave the host and the user out when they are set to none`, () => {
    // Arrange
    const store = fixture();
    configure(store, ['set', 'host', '']);
    configure(store, ['set', 'user', '']);

    // Act
    run(store, ['write', '--summary', 'Anonymous.'], { at: store.repo });

    // Assert
    const result = frontmatter(written(store).text);
    expect(result.host).toBeUndefined();
    expect(result.user).toBeUndefined();
  });
});

describe('the branch and the commit it records', () => {
  // A git command in a directory of the fixture, with a name for commits.
  function git(dir: string, ...args: Array<string>): string {
    return execFileSync('git', ['-C', dir, ...args], {
      encoding: 'utf8',
      env: { ...process.env, ...GIT_IDENTITY },
    }).trim();
  }

  test(`should record the branch and the full commit after the project`, () => {
    // Arrange
    const store = fixture();
    const tree = worktree(store, 'fix-auth');
    const head = git(tree, 'rev-parse', 'HEAD');

    // Act
    run(store, ['write', '--summary', 'On a branch.', '--cwd', tree]);

    // Assert
    const fields = frontmatter(written(store).text);
    expect(Object.keys(fields).slice(0, 6)).toEqual(['date', 'summary', 'project', 'branch', 'commit', 'cwd']);
    expect(fields.branch).toBe('fix-auth');
    expect(fields.commit).toBe(head);
  });

  test(`should record the commit at the time of the write, not an earlier one`, () => {
    // Arrange
    const store = fixture();
    const tree = worktree(store, 'fix-auth');
    git(tree, 'commit', '-q', '--allow-empty', '-m', 'later');
    const head = git(tree, 'rev-parse', 'HEAD');

    // Act
    run(store, ['write', '--summary', 'After a commit.', '--cwd', tree]);

    // Assert
    expect(frontmatter(written(store).text).commit).toBe(head);
  });

  test(`should leave the branch out on a detached HEAD, and keep the commit`, () => {
    // Arrange
    const store = fixture();
    const tree = worktree(store, 'fix-auth');
    git(tree, 'checkout', '-q', '--detach');
    const head = git(tree, 'rev-parse', 'HEAD');

    // Act
    run(store, ['write', '--summary', 'Detached.', '--cwd', tree]);

    // Assert
    const fields = frontmatter(written(store).text);
    expect(fields.branch).toBeUndefined();
    expect(fields.commit).toBe(head);
  });

  test(`should leave the commit out before the first commit, and keep the branch`, () => {
    // Arrange
    const store = fixture();
    const branch = git(store.repo, 'symbolic-ref', '--short', 'HEAD');

    // Act
    run(store, ['write', '--summary', 'Nothing committed yet.'], { at: store.repo });

    // Assert
    const fields = frontmatter(written(store).text);
    expect(fields.branch).toBe(branch);
    expect(fields.commit).toBeUndefined();
  });

  test(`should record the name of a branch that a tag of the same name shares`, () => {
    // Arrange
    const store = fixture();
    const tree = worktree(store, 'v1');
    git(tree, 'tag', 'v1');

    // Act
    run(store, ['write', '--summary', 'On a release branch.', '--cwd', tree]);

    // Assert
    expect(frontmatter(written(store).text).branch).toBe('v1');
  });

  test(`should leave both out outside a repository`, () => {
    // Arrange
    const store = fixture();

    // Act
    run(store, ['write', '--summary', 'Not in a repository.'], { at: store.home });

    // Assert
    const fields = frontmatter(written(store).text);
    expect(fields.branch).toBeUndefined();
    expect(fields.commit).toBeUndefined();
  });

  test(`should leave both out for an entry filed under another project`, () => {
    // Arrange
    const store = fixture();
    const tree = worktree(store, 'fix-auth');

    // Act
    run(store, ['write', '--summary', 'Filed elsewhere.', '--project', 'nebula', '--cwd', tree]);

    // Assert
    const fields = frontmatter(written(store).text);
    expect(fields.project).toBe('nebula');
    expect(fields.branch).toBeUndefined();
    expect(fields.commit).toBeUndefined();
  });

  test(`should keep both for a project named as the repository of the directory`, () => {
    // Arrange
    const store = fixture();
    const tree = worktree(store, 'fix-auth');

    // Act
    run(store, ['write', '--summary', 'Named the same.', '--project', 'repo', '--cwd', tree]);

    // Assert
    const fields = frontmatter(written(store).text);
    expect(fields.branch).toBe('fix-auth');
    expect(fields.commit).toBe(git(tree, 'rev-parse', 'HEAD'));
  });
});

describe('the frontmatter as YAML', () => {
  /** A summary with backslashes, which a double-quoted YAML string reads as escapes. */
  const SUMMARY = 'Fixed the C:\\temp\\new path and the \\d+ regex.';

  /** A folder name that a bare YAML value cannot hold: a colon, quotes and a comment. */
  function oddFolder(store: Fixture): string {
    const path = join(store.home, 'a: "b" #c');
    mkdirSync(path);
    return path;
  }

  test(`should write every value so that a YAML reader gets it back as the same string`, () => {
    // Arrange
    const store = fixture();
    const folder = oddFolder(store);

    // Act
    run(store, [
      'write',
      '--summary',
      SUMMARY,
      '--project',
      'yes',
      '--cwd',
      folder,
      '--agent',
      'pi/test-model',
      '--session-id',
      '12345',
    ]);

    // Assert
    const text = written(store).text;
    const fields = parse(text.split('---\n')[1]!);
    expect({ ...fields, date: undefined }).toEqual({
      date: undefined,
      project: 'yes',
      summary: SUMMARY,
      cwd: tilde(store, folder),
      host: FAKE_LOCAL_HOST_NAME,
      user: FAKE_LOGIN,
      agent: 'pi/test-model',
      session_id: '12345',
    });
  });

  test(`should list and filter the entry by the values it wrote`, () => {
    // Arrange
    const store = fixture();
    const folder = oddFolder(store);
    run(store, ['write', '--summary', SUMMARY, '--project', 'yes', '--cwd', folder]);

    // Act
    const byProject = rows(run(store, ['list', '--project', 'yes']));
    const byFolder = rows(run(store, ['list', '--cwd', folder]));

    // Assert
    expect(byProject.map((row) => [row.project, row.summary])).toEqual([['yes', SUMMARY]]);
    expect(byFolder.length).toBe(1);
  });

  test(`should count the backslashes of a summary once toward its limit`, () => {
    // Arrange
    const store = fixture();
    const summary = 'a\\'.repeat(100);

    // Act
    run(store, ['write', '--summary', summary], { at: store.repo });

    // Assert
    expect(rows(run(store, ['list']))[0]!.summary).toBe(summary);
  });

  test(`should still list an older entry whose summary has a single backslash`, () => {
    // Arrange
    const store = fixture();
    seed(store, [{ stem: '2026-10-11T090000Z', project: 'demo', summary: 'Moved C:\\temp away.' }]);

    // Act
    const listed = rows(run(store, ['list']));

    // Assert
    expect(listed[0]!.summary).toBe('Moved C:\\temp away.');
  });
});
