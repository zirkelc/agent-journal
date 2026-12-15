/**
 * Copies the shared core into each plugin folder and stages the copies.
 *
 * Claude Code, Codex and Pi install only the plugin folder, never the rest of
 * the repository, so each plugin folder has to carry its own copy of the CLI,
 * the templates and the skills. The files in `shared/` are the ones to edit.
 * The copies are generated from them and committed, because an install takes
 * them from git.
 *
 * `shared/lib/` holds the TypeScript that the journal tools of every plugin
 * share. A Claude Code hooks module may import only files inside its plugin
 * folder, and a symlink out of it does not count, so these are real copies too.
 *
 * The copies come from the index, not from the working tree, so a commit holds
 * the copies of exactly the files it commits. A shared file that is changed but
 * not staged keeps its old copy until it is staged. The pre-commit hook runs
 * this before every commit, and `pnpm sync` runs it by hand.
 *
 * A template or a skill is compiled rather than copied: the renderer fills in
 * the values that are fixed for each plugin, such as the names of its tools.
 * The values of a session stay in the copy, for the CLI to fill in.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { Harness } from '../shared/lib/tools.ts';
import { renderTemplate } from './render-template.ts';

const PLUGINS: ReadonlyArray<Harness> = ['claude-code', 'codex', 'pi'];

/** The shared items that each plugin folder carries. */
const ITEMS = ['shared/bin', 'shared/templates', 'shared/lib', 'shared/skills', 'LICENSE'];

/** Where the copies of the shared items are in a plugin folder, and `bin/`, which must stay empty. */
const COPIES = ['scripts', 'templates', 'lib', 'skills', 'LICENSE', 'bin'];

const git = (args: Array<string>, input?: { cwd: string }): Buffer =>
  execFileSync('git', args, { cwd: input?.cwd, maxBuffer: 64 * 1_024 * 1_024 });

const root = git(['rev-parse', '--show-toplevel']).toString().trim();
const run = (args: Array<string>): Buffer => git(args, { cwd: root });

/** The NUL-separated lines of a git command. */
const linesOf = (output: Buffer): Array<string> => output.toString().split('\0').filter(Boolean);

/**
 * Where a shared file goes in a plugin folder. The CLI goes to `scripts/`,
 * because Claude Code puts a plugin's `bin/` on the Bash tool's PATH, and
 * claude.ai and Cowork refuse to install a plugin that has one.
 */
function copyOf(path: string): string {
  if (path === 'shared/bin' || path.startsWith('shared/bin/')) return `scripts${path.slice('shared/bin'.length)}`;
  if (path.startsWith('shared/')) return path.slice('shared/'.length);
  return path;
}

/** The other way: the shared file that a path in a plugin folder is a copy of, or undefined for none. */
function sourceOf(path: string): string | undefined {
  if (path === 'scripts' || path.startsWith('scripts/')) return `shared/bin${path.slice('scripts'.length)}`;
  if (/^(templates|lib|skills)(\/|$)/.test(path)) return `shared/${path}`;
  if (path === 'bin' || path.startsWith('bin/')) return undefined;
  return path;
}

const isTemplate = (path: string): boolean => path.startsWith('shared/templates/') || path.startsWith('shared/skills/');

/** The staged shared files: mode, blob and path. */
const staged = linesOf(run(['ls-files', '--stage', '-z', '--', ...ITEMS])).map((line) => {
  const [info, path] = line.split('\t') as [string, string];
  const [mode, blob] = info.split(' ') as [string, string];
  return { mode, blob, path };
});
const sources = new Set(staged.map((file) => file.path));

for (const plugin of PLUGINS) {
  for (const file of staged) {
    const copy = `${plugin}/${copyOf(file.path)}`;
    if (isTemplate(file.path)) {
      const template = run(['cat-file', 'blob', file.blob]).toString();
      mkdirSync(dirname(join(root, copy)), { recursive: true });
      writeFileSync(join(root, copy), renderTemplate({ plugin, template }));
      run(['add', '--', copy]);
    } else {
      run(['update-index', '--add', '--cacheinfo', `${file.mode},${file.blob},${copy}`]);
      run(['checkout-index', '--force', '--', copy]);
    }
  }
}

/**
 * A shared file that was deleted or renamed leaves a copy behind, which would
 * still ship. Every staged copy must have a source, and nothing may be left in
 * a plugin's `bin/`.
 */
for (const plugin of PLUGINS) {
  const copies = linesOf(run(['ls-files', '-z', '--', ...COPIES.map((copy) => `${plugin}/${copy}`)]));
  for (const copy of copies) {
    const source = sourceOf(copy.slice(plugin.length + 1));
    if (source === undefined || !sources.has(source)) run(['rm', '--force', '--quiet', '--', copy]);
  }
}
