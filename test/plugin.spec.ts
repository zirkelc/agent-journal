import { execFileSync } from 'node:child_process';
import {
  accessSync,
  constants,
  existsSync,
  readdirSync,
  readFileSync,
  realpathSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { parse as parseYaml } from 'yaml';
import { MAX_OUTPUT, TOOL_PREFIXES, TOOLS, toolNamesOf } from '../shared/lib/tools.ts';
import { TOOL_NAMES as PI_TOOL_NAMES } from '../pi/extensions/agent-journal.ts';
import { renderTemplate } from '../scripts/render-template.ts';
import { baseEnv, fixture, type Plugin, ROOT } from './helpers.js';

/**
 * From the shared prefixes, not from the mod: a module under `claude-code/`
 * makes Vite read its tsconfig, which extends types that Claude Code writes
 * only when it loads the plugin, so they are missing in a fresh checkout.
 */
const TOOL_NAMES = toolNamesOf(TOOL_PREFIXES['claude-code']);

/**
 * A manifest is only read by its agent, at install time, on someone else's
 * machine. Nothing here runs it, so a path that has moved or a mode that was
 * lost in a commit is invisible until an install fails. These cases are that
 * missing feedback.
 */
type Agent = {
  name: string;
  /** The plugin folder. An install copies this folder alone, so every path in the manifest is relative to it. */
  dir: string;
  manifest: string;
} & (
  | {
      /** The agent runs a shell command at session start. */
      kind: 'command';
      /** The only variable that agent substitutes, and so the only one a path may use. */
      rootVar: string;
      /**
       * Whether the hook command wraps the path in double quotes, so a plugin root
       * with a space in it stays one word when the shell runs it.
       */
      quoted: boolean;
    }
  | {
      /** The agent loads a hooks module, which runs inside it and needs no command. */
      kind: 'module';
    }
);

const AGENTS: Array<Agent> = [
  {
    name: 'Claude Code',
    dir: 'claude-code',
    manifest: join('claude-code', '.claude-plugin', 'plugin.json'),
    kind: 'module',
  },
  {
    name: 'Codex',
    dir: 'codex',
    manifest: join('codex', '.codex-plugin', 'plugin.json'),
    kind: 'command',
    rootVar: 'PLUGIN_ROOT',
    quoted: false,
  },
];

function read(path: string): Record<string, any> {
  return JSON.parse(readFileSync(join(ROOT, path), 'utf8'));
}

function isExecutable(path: string): boolean {
  try {
    accessSync(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/** The Pi package. Pi installs it from npm, and its manifest is its package.json. */
const PI = { name: 'Pi', dir: 'pi', manifest: join('pi', 'package.json') };

/** Every plugin folder, each of which carries a copy of the shared core. */
const PLUGINS: Array<{ name: string; dir: string }> = [...AGENTS, PI];

/**
 * Claude Code takes an update only when the version string changes, so the
 * manifests and the package must name the same one, or a release reaches one
 * agent and not the other.
 */
test(`should give every manifest and the package the same version`, () => {
  // Arrange
  const versions = [
    ...AGENTS.map((agent) => read(agent.manifest).version),
    read(PI.manifest).version,
    read('package.json').version,
  ];

  // Act
  const distinct = new Set(versions);

  // Assert
  expect(distinct.size).toBe(1);
});

/**
 * The release PR raises the version of package.json, and of each file that the
 * release config lists. A manifest left out of that list keeps its old version,
 * and its agent never takes the update.
 */
test(`should raise the version of every manifest in a release`, () => {
  // Arrange
  const config = read('release-please-config.json');

  // Act
  const raised = config.packages['.']['extra-files'].map((file: { path: string }) => file.path);

  // Assert
  expect([...raised].sort()).toEqual([...AGENTS.map((agent) => agent.manifest), PI.manifest].sort());
});

describe.each(AGENTS)('the $name plugin', (agent) => {
  test(`should be valid JSON with the fields a marketplace lists it by`, () => {
    // Arrange, Act
    const plugin = read(agent.manifest);

    // Assert
    expect(plugin.name).toBe('agent-journal');
    expect(typeof plugin.version).toBe('string');
    expect(typeof plugin.description).toBe('string');
    expect(plugin.license).toBe('MIT');
  });

  test(`should ship a hook, and its skills in the default folder`, () => {
    // Arrange
    const plugin = read(agent.manifest);

    // Assert
    expect(statSync(join(ROOT, agent.dir, plugin.hooks)).isFile()).toBe(true);
    /**
     * The settings are one `config set` away and every agent has a shell, so
     * neither plugin carries a command for it. Both agents load the `skills/`
     * folder of a plugin without a key in the manifest.
     */
    expect(plugin.commands).toBeUndefined();
    expect(plugin.skills).toBeUndefined();
    expect(statSync(join(ROOT, agent.dir, 'skills', 'recap', 'SKILL.md')).isFile()).toBe(true);
  });
});

const COMMAND_AGENTS = AGENTS.flatMap((agent) => (agent.kind === 'command' ? [agent] : []));

describe.each(COMMAND_AGENTS)('the $name hook command', (agent) => {
  test(`should name a hook script that exists and can be run`, () => {
    // Arrange
    const hooks = read(join(agent.dir, read(agent.manifest).hooks));

    // Act
    const commands = Object.values<Array<any>>(hooks.hooks)
      .flat()
      .flatMap((matcher) => matcher.hooks)
      .map((hook) => hook.command);

    // Assert
    expect(commands.length).toBe(2);
    const quote = agent.quoted ? '"' : '';
    const prefix = `${quote}\${${agent.rootVar}}/`;
    for (const command of commands) {
      expect(command.startsWith(prefix)).toBe(true);
      expect(command.endsWith(quote)).toBe(true);

      const script = join(ROOT, agent.dir, command.slice(prefix.length, command.length - quote.length));
      expect(statSync(script).isFile()).toBe(true);
      expect(isExecutable(script)).toBe(true);
    }
  });

  test(`should fire on the events that begin a context, and at the end of the session`, () => {
    // Arrange
    const hooks = read(join(agent.dir, read(agent.manifest).hooks));

    // Act
    const sessionStart = hooks.hooks.SessionStart;

    // Assert
    expect(Object.keys(hooks.hooks)).toEqual(['SessionStart', 'SessionEnd']);
    expect(sessionStart.length).toBe(1);
    /**
     * `resume` is deliberately absent: a resumed session still carries the
     * instruction it was given, so injecting it again would only spend context.
     */
    expect(sessionStart[0].matcher).toBe('startup|clear|compact');
  });
});

/**
 * The shared files that each plugin folder carries a copy of, and where the
 * copy goes. The CLI goes to `scripts/`, because Claude Code puts a plugin's
 * `bin/` on the Bash tool's `PATH`, and claude.ai and Cowork refuse to install a
 * plugin that has one.
 */
const SHARED: Array<{ source: string; copy: string }> = [
  { source: 'shared/bin', copy: 'scripts' },
  { source: 'shared/templates', copy: 'templates' },
  { source: 'LICENSE', copy: 'LICENSE' },
  /** The TypeScript of the journal tools. */
  { source: 'shared/lib', copy: 'lib' },
  { source: 'shared/skills', copy: 'skills' },
];

/** Every file under `item` in `dir`, relative to `item`, or `''` when `item` is a file. */
function filesUnder(dir: string, item: string): Array<string> {
  const path = join(ROOT, dir, item);
  if (!statSync(path, { throwIfNoEntry: false })) return [];
  if (statSync(path).isFile()) return [''];
  return readdirSync(path, { recursive: true, encoding: 'utf8' }).filter((entry) =>
    statSync(join(path, entry)).isFile(),
  );
}

/** Whether a shared file is a template, which sync compiles for each plugin rather than copying it as it is. */
const isTemplate = (source: string): boolean =>
  [join('shared', 'templates'), join('shared', 'skills')].some((folder) => source.startsWith(folder + '/'));

/** Each shared file at the root, with the path of its copy in `dir`. */
function sharedPairs(dir: string): Array<{ source: string; copy: string }> {
  return SHARED.flatMap((item) =>
    filesUnder('.', item.source).map((rest) => ({
      source: join(item.source, rest),
      copy: join(dir, item.copy, rest),
    })),
  );
}

/**
 * An install copies only the plugin folder, so each one carries the shared core.
 * The pre-commit hook makes the copies, and these cases catch a commit made
 * without it.
 */
describe.each(PLUGINS)('the shared core in the $name plugin', (agent) => {
  test(`should hold a copy of each shared file and nothing else`, () => {
    // Arrange
    const expected = sharedPairs(agent.dir)
      .map((pair) => pair.copy)
      .sort();

    // Act
    const copied = SHARED.flatMap((item) =>
      filesUnder(agent.dir, item.copy).map((rest) => join(agent.dir, item.copy, rest)),
    ).sort();

    // Assert
    expect(copied).toEqual(expected);
  });

  test(`should hold the same content and modes as the root, with each template compiled for the plugin`, () => {
    // Arrange
    const pairs = sharedPairs(agent.dir);

    // Act
    const differ = pairs.filter((pair) => {
      const source = join(ROOT, pair.source);
      const copy = join(ROOT, pair.copy);
      const expected = isTemplate(pair.source)
        ? Buffer.from(renderTemplate({ plugin: agent.dir as Plugin, template: readFileSync(source, 'utf8') }))
        : readFileSync(source);
      return !readFileSync(copy).equals(expected) || isExecutable(copy) !== isExecutable(source);
    });

    // Assert
    expect(differ).toEqual([]);
  });

  test(`should have no bin folder`, () => {
    // Act
    const bin = statSync(join(ROOT, agent.dir, 'bin'), { throwIfNoEntry: false });

    // Assert
    expect(bin).toBeUndefined();
  });
});

describe('the templates', () => {
  const PLUGIN_DIRS = ['claude-code', 'codex', 'pi'] as const;

  test(`should keep a block for the plugin it names and drop it for the others`, () => {
    // Arrange
    const template = 'a\n{{#if claude-code codex}}\nb\n{{/if}}\n{{#if pi}}\nc\n{{/if}}\nd\n';

    // Act
    const rendered = PLUGIN_DIRS.map((plugin) => renderTemplate({ plugin, template }));

    // Assert
    expect(rendered).toEqual(['a\nb\nd\n', 'a\nb\nd\n', 'a\nc\nd\n']);
  });

  test(`should name each tool as the agent of the plugin calls it`, () => {
    // Arrange
    const template = 'Call `{{TOOL_WRITE}}`, then `{{TOOL_RECAP_LIST}}`.\n';

    // Act
    const rendered = PLUGIN_DIRS.map((plugin) => renderTemplate({ plugin, template }));

    // Assert
    expect(rendered).toEqual([
      'Call `mcp__agent-journal__write`, then `mcp__agent-journal__recap_list`.\n',
      'Call `mcp__agent_journal__write`, then `mcp__agent_journal__recap_list`.\n',
      'Call `agent_journal_write`, then `agent_journal_recap_list`.\n',
    ]);
  });

  test(`should refuse a value that it does not know`, () => {
    // Arrange
    const template = 'Call `{{TOOL_DELETE}}`.\n';

    // Act
    const render = () => renderTemplate({ plugin: 'pi', template });

    // Assert
    expect(render).toThrow('{{TOOL_DELETE}}');
  });
});

describe.each(PLUGINS)('the recap skill of the $name plugin', (agent) => {
  const skill = () => readFileSync(join(ROOT, agent.dir, 'skills', 'recap', 'SKILL.md'), 'utf8');

  test(`should name the recap tools as its agent calls them, with no value left to fill on sync`, () => {
    // Arrange, Act
    const text = skill();

    // Assert
    const prefix = TOOL_PREFIXES[agent.dir as Plugin];
    for (const tool of [TOOLS.RECAP_LIST, TOOLS.RECAP_READ, TOOLS.RECAP_WRITE, TOOLS.LIST, TOOLS.READ]) {
      expect(text).toContain(`\`${prefix}${tool}\``);
    }
    expect(text).not.toContain('{{');
  });

  test(`should have frontmatter that a strict YAML parser reads`, () => {
    // Arrange
    const head = skill()
      .split('\n---\n')[0]!
      .replace(/^---\n/, '');

    // Act
    const parsed = () => parseYaml(head, { strict: true, uniqueKeys: true });

    // Assert
    expect(parsed).not.toThrow();
  });

  /** The skill starts the sub-agents itself, so it runs in the main session, which chooses their model and number. */
  test(`should have the name recap, and run in the main session`, () => {
    // Arrange, Act
    const head = skill().split('\n---\n')[0]!;

    // Assert
    expect(head).toMatch(/^---\nname: recap\ndescription: .+/);
    expect(head.includes('\ncontext:')).toBe(false);
  });
});

describe('the Claude Code hooks module', () => {
  /**
   * Claude Code runs the plugin as one hooks module: it puts the rules into each
   * conversation's context itself, so there is no shell command to run at
   * session start, and the journal pane lives in the same module.
   */
  test(`should load one module and no command hook`, () => {
    // Arrange
    const plugin = read(join('claude-code', '.claude-plugin', 'plugin.json'));
    const hooks = read(join('claude-code', plugin.hooks));

    // Act
    const modules: Array<string> = hooks.modules;

    // Assert
    expect(hooks.hooks).toBeUndefined();
    expect(modules.length).toBe(1);
    expect(statSync(join(ROOT, 'claude-code', dirname(plugin.hooks), modules[0]!)).isFile()).toBe(true);
    expect(statSync(join(ROOT, 'claude-code', plugin.types)).isFile()).toBe(true);
  });
  test(`should name the tools of the module in its rules`, () => {
    // Arrange, Act
    const rules = readFileSync(join(ROOT, 'claude-code', 'templates', 'INSTRUCTIONS.md'), 'utf8');

    // Assert
    expect(rules).toContain(`\`${TOOL_NAMES.WRITE}\` tool`);
  });
});

describe('the Pi package', () => {
  test(`should be a Pi package that loads its extensions folder`, () => {
    // Arrange, Act
    const pkg = read(PI.manifest);

    // Assert
    expect(pkg.name).toBe('pi-agent-journal');
    expect(pkg.license).toBe('MIT');
    expect(pkg.keywords).toContain('pi-package');
    expect(pkg.pi).toEqual({ extensions: ['./extensions'], skills: ['./skills'] });
    expect(statSync(join(ROOT, 'pi', 'extensions', 'agent-journal.ts')).isFile()).toBe(true);
  });

  test(`should name the tools of the extension in its rules`, () => {
    // Arrange, Act
    const rules = readFileSync(join(ROOT, 'pi', 'templates', 'INSTRUCTIONS.md'), 'utf8');

    // Assert
    expect(rules).toContain(`\`${PI_TOOL_NAMES.WRITE}\` tool`);
  });

  /** npm publishes only the paths in `files`, and the extension runs the CLI, reads the templates and imports the shared code. */
  test(`should publish the extension, the CLI, the shared code, the templates and the skills`, () => {
    // Arrange, Act
    const pkg = read(PI.manifest);

    // Assert
    expect(pkg.files).toEqual(['extensions', 'lib', 'scripts', 'skills', 'templates', 'LICENSE', 'README.md']);
    for (const path of pkg.files) expect(statSync(join(ROOT, 'pi', path), { throwIfNoEntry: false })).toBeDefined();
  });

  /** Pi gives its own packages to an extension, so a package must not install a second copy. */
  test(`should take Pi as a peer and have no dependencies of its own`, () => {
    // Arrange, Act
    const pkg = read(PI.manifest);

    // Assert
    expect(pkg.peerDependencies).toEqual({ '@earendil-works/pi-coding-agent': '*' });
    expect(pkg.dependencies).toBeUndefined();
  });
});

describe('the Codex marketplace', () => {
  test(`should offer the Codex plugin folder as the plugin it holds`, () => {
    // Arrange, Act
    const market = read(join('.agents', 'plugins', 'marketplace.json'));

    // Assert
    expect(market.name).toBe('zirkelc');
    expect(market.plugins.length).toBe(1);
    const [entry] = market.plugins;
    expect(entry.name).toBe('agent-journal');
    /** The folder that holds `.codex-plugin/plugin.json`. */
    expect(entry.source).toEqual({ source: 'local', path: './codex' });
  });
});

describe('the Codex adapter', () => {
  test(`should name itself and the session`, () => {
    // Arrange, Act
    const out = execFileSync(join(ROOT, 'codex', 'session-start.sh'), {
      encoding: 'utf8',
      input: JSON.stringify({ session_id: 'shared-1', cwd: ROOT, source: 'startup' }),
      env: { ...process.env, PLUGIN_ROOT: join(ROOT, 'codex') },
    });
    const rendered = JSON.parse(out).hookSpecificOutput;

    // Assert
    expect(rendered.hookEventName).toBe('SessionStart');
    expect(rendered.additionalContext).toContain('`agent`: `codex`');
    expect(rendered.additionalContext).toContain('shared-1');
  });

  test(`should name files of the plugin folder for its MCP server and its interface`, () => {
    // Arrange
    const manifest = read(join('codex', '.codex-plugin', 'plugin.json'));

    // Act
    const config = read(join('codex', manifest.mcpServers));
    const server = config.mcpServers['agent-journal'];

    // Assert
    // Codex joins only a relative `cwd` to the plugin root, so the launcher's path is relative to that `cwd`.
    expect(server.cwd).toBe('.');
    expect(server.command).toBe('sh');
    expect(isExecutable(join(ROOT, 'codex', server.args[0]))).toBe(true);
    for (const key of ['composerIcon', 'logo']) {
      expect(existsSync(join(ROOT, 'codex', manifest.interface[key]))).toBe(true);
    }
  });

  // The pnpm and volta shims pick the Node of the directory they run in, so the check runs where the server runs.
  test(`should check the Node for the server in the plugin folder`, () => {
    // Arrange
    const store = fixture();
    const plugin = realpathSync(join(ROOT, 'codex'));
    const log = join(store.fakes, 'node.log');
    writeFileSync(join(store.fakes, 'node'), `#!/bin/sh\npwd -P >> "${log}"\n`, { mode: 0o755 });

    // Act
    execFileSync(join(plugin, 'session-start.sh'), {
      cwd: store.repo,
      encoding: 'utf8',
      input: JSON.stringify({ session_id: 's1', cwd: store.repo, source: 'startup' }),
      env: baseEnv(store, { PLUGIN_ROOT: plugin }),
    });

    // Assert
    expect(readFileSync(log, 'utf8')).toBe(`${plugin}\n`);
  });

  // Codex counts about 4 bytes for each token, and a character of the result is up to 4 bytes.
  test(`should let Codex keep a list or a read result of the full size`, () => {
    // Arrange, Act
    const tools = read(join('codex', '.mcp.json')).mcpServers['agent-journal'].tools;

    // Assert
    expect(tools.list.output_token_limit).toBe(MAX_OUTPUT);
    expect(tools.read.output_token_limit).toBe(MAX_OUTPUT);
  });

  // The model calls the tools as `mcp__<server>__<tool>`, with each `-` of the server name as `_`.
  test(`should name the MCP server as the rules name its tools`, () => {
    // Arrange, Act
    const config = read(join('codex', '.mcp.json'));
    const rules = readFileSync(join(ROOT, 'codex', 'templates', 'INSTRUCTIONS.md'), 'utf8');

    // Assert
    expect(Object.keys(config.mcpServers)).toEqual(['agent-journal']);
    expect(rules).toContain('`mcp__agent_journal__write` tool');
  });
});

describe('the core the plugin ships', () => {
  test(`should be executable, since the hook runs it directly`, () => {
    // Assert
    expect(isExecutable(join(ROOT, 'shared', 'bin', 'agent-journal'))).toBe(true);
    expect(isExecutable(join(ROOT, 'install.sh'))).toBe(true);
  });

  test(`should be accepted by Claude Code itself`, (context) => {
    // Arrange, Act
    let output: string;
    try {
      output = execFileSync('claude', ['plugin', 'validate', join(ROOT, 'claude-code')], { encoding: 'utf8' });
    } catch (error: any) {
      /** Not installed, which is the normal state in CI. The cases above are what run there. */
      if (error.code === 'ENOENT') return context.skip();
      throw error;
    }

    // Assert
    expect(output.toLowerCase()).not.toContain('error');
  });
});
