/**
 * Runs the cases in Codex, once with the journal tools and once without
 * them, and writes one JSON record per session into the results folder.
 *
 *   node eval/codex/run.ts [--modes tools,files] [--cases id,id] [--repeat N]
 *                          [--model id] [--provider chatgpt|azure] [--jobs N] [--out DIR]
 *
 * Each session gets its own home with a fresh copy of the journal and its own
 * config, and its own `CODEX_HOME` with only this checkout's plugin, so
 * nothing from this machine gets in and nothing gets to the real journal.
 * With the ChatGPT login, only `auth.json` comes from the real Codex folder,
 * as a link, and a session has no price. With Azure, the model is a
 * deployment of the Azure resource that Pi uses, with Pi's key, and the cost
 * of a session comes from its tokens and Pi's price of the model.
 *
 * Codex has no process that takes one message after another. The first
 * message starts a thread with `codex exec`, and each later message continues
 * it with `codex exec resume`. A session without a UI cannot trust the hooks,
 * so each run bypasses the trust. The sessions run in `workspace-write` with no
 * approval. Without the tools, the session starts with `AGENT_JOURNAL_TOOLS=off`,
 * as in the other runners, and the journal is a writable root, because the
 * model then writes each entry with its own tools in the sandbox. The MCP
 * server of the tools runs outside the sandbox and needs no writable root.
 */
import { type ChildProcess, execFileSync, spawn } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { rm } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { type Case, fill, loadCases, materialize, type Placed } from '../dataset.ts';
import { grade, type Session } from '../grade.ts';
import {
  cleanPath,
  HOST,
  initRepo,
  isClean,
  type Mode,
  recapsOf,
  runsIn,
  pickZone,
  pool,
  type Record_,
  repoState,
  runGitBefore,
  strayEntries,
  type ToolCall,
  USER,
} from '../runner.ts';

/** The time zone of every session and of the grader, so that both see the same local days. */
const TZ = pickZone(new Date());
process.env.TZ = TZ;

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
/** The marketplace and the plugin in this checkout, as `.agents/plugins/marketplace.json` names them. */
const PLUGIN = 'agent-journal@zirkelc';
/** How long one message may take before the session counts as stuck. */
const MESSAGE_TIMEOUT_MS = 5 * 60_000;

/**
 * The `codex` program, found before the PATH of the sessions loses the
 * folders with the CLI: an install script can put both into `~/.local/bin`.
 */
const CODEX = execFileSync('sh', ['-c', 'command -v codex'], { encoding: 'utf8' }).trim();

/** The real Codex folder, for the login. */
const REAL_CODEX_HOME = process.env.CODEX_HOME ?? join(homedir(), '.codex');

/** The real Pi folder, with the endpoint and the key of the Azure resource. */
const PI_AGENT_DIR = process.env.PI_CODING_AGENT_DIR ?? join(homedir(), '.pi', 'agent');

type Provider = 'chatgpt' | 'azure';

/** The prices of a model in dollars per million tokens. */
type Price = { input: number; output: number; cacheRead: number; cacheWrite: number };

/**
 * The endpoint and the key of the Azure resource, and the prices of its
 * models. The endpoint and the key come from the environment, or else from
 * Pi's config. The prices come from Pi's model data, which the Pi package of
 * this repository carries.
 */
function azure(): { baseUrl: string; key: string; prices: Record<string, Price> } {
  const readJson = (path: string): Record<string, any> =>
    existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : {};
  const endpoint =
    process.env.AZURE_OPENAI_BASE_URL ?? readJson(join(PI_AGENT_DIR, 'models.json')).providers?.azure?.baseUrl;
  const key = process.env.AZURE_OPENAI_API_KEY ?? readJson(join(PI_AGENT_DIR, 'auth.json')).azure?.key;
  if (!endpoint || !key) throw new Error(`no Azure endpoint or key in the environment or in ${PI_AGENT_DIR}`);
  // pnpm puts the packages that Pi needs next to it, so the price data of `pi-ai` is in the same folder.
  const pi = realpathSync(fileURLToPath(import.meta.resolve('@earendil-works/pi-coding-agent')));
  const scope = pi.slice(0, pi.lastIndexOf('/pi-coding-agent/'));
  const data = readJson(join(scope, 'pi-ai', 'dist', 'providers', 'data', 'azure.json'));
  const prices: Record<string, Price> = {};
  for (const models of Object.values(data)) {
    for (const model of Object.values(models as Record<string, any>)) if (model?.cost) prices[model.id] = model.cost;
  }
  const baseUrl = `${String(endpoint)
    .replace(/\/+$/, '')
    .replace(/\/openai(\/v1)?$/, '')}/openai/v1`;
  return { baseUrl, key, prices };
}

const { values } = parseArgs({
  options: {
    modes: { type: 'string', default: 'tools,files' },
    cases: { type: 'string' },
    repeat: { type: 'string', default: '1' },
    model: { type: 'string', default: 'gpt-5.6-terra' },
    provider: { type: 'string', default: 'chatgpt' },
    jobs: { type: 'string', default: '4' },
    out: { type: 'string' },
  },
});

const PROVIDER = values.provider as Provider;
if (PROVIDER !== 'chatgpt' && PROVIDER !== 'azure') throw new Error(`unknown provider: ${PROVIDER}`);
const AZURE = PROVIDER === 'azure' ? azure() : undefined;

/** The environment of every Codex process of a session. */
function envOf(run: { home: string; codexHome: string; mode: Mode }): NodeJS.ProcessEnv {
  return {
    ...(AZURE ? { AZURE_OPENAI_API_KEY: AZURE.key } : {}),
    ...process.env,
    HOME: run.home,
    CODEX_HOME: run.codexHome,
    XDG_CONFIG_HOME: join(run.home, '.config'),
    PATH: cleanPath(),
    TZ,
    GIT_CEILING_DIRECTORIES: run.home,
    AGENT_JOURNAL_TOOLS: run.mode === 'tools' ? 'on' : 'off',
  };
}

/**
 * A home directory with the journal, the config and the case's working
 * directory, and a Codex folder with the login, the settings of the run and
 * the plugin installed from this checkout.
 */
function prepare(test: Case, now: Date, mode: Mode, model: string) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'aj-eval-')));
  const home = join(base, 'home');
  const journalDir = join(home, 'agent-journal');
  const placed = materialize(journalDir, now, { host: HOST, user: USER });
  const config = join(home, '.config', 'agent-journal');
  mkdirSync(config, { recursive: true });
  writeFileSync(join(config, 'config'), `journal_dir=${journalDir}\nhost=${HOST}\nuser=${USER}\n`);
  const cwd = join(home, test.dir);
  mkdirSync(cwd, { recursive: true });
  if (test.git) initRepo(cwd);
  const codexHome = join(base, 'codex');
  mkdirSync(codexHome, { recursive: true });
  if (!AZURE) symlinkSync(join(REAL_CODEX_HOME, 'auth.json'), join(codexHome, 'auth.json'));
  // The top-level keys come first, because each key after a table header belongs to that table.
  const lines = [`model = ${JSON.stringify(model)}`, 'approval_policy = "never"', 'sandbox_mode = "workspace-write"'];
  if (AZURE) lines.push('model_provider = "azure"');
  if (mode === 'files') lines.push('', '[sandbox_workspace_write]', `writable_roots = [${JSON.stringify(journalDir)}]`);
  if (AZURE) {
    lines.push('', '[model_providers.azure]', 'name = "Azure"', `base_url = ${JSON.stringify(AZURE.baseUrl)}`);
    lines.push('env_key = "AZURE_OPENAI_API_KEY"', 'wire_api = "responses"');
  }
  writeFileSync(join(codexHome, 'config.toml'), `${lines.join('\n')}\n`);
  const env = envOf({ home, codexHome, mode });
  const codex = (args: Array<string>) => execFileSync(CODEX, args, { cwd: home, env, stdio: 'ignore' });
  codex(['plugin', 'marketplace', 'add', ROOT]);
  codex(['plugin', 'add', PLUGIN]);
  return { base, home, codexHome, journalDir, cwd, placed, env, before: new Set(readdirSync(journalDir)) };
}

type Event = Record<string, any>;

/** Runs one message: a new thread, or the next turn of a thread. Gives its events, and never rejects. */
function runTurn(input: {
  cwd: string;
  env: NodeJS.ProcessEnv;
  threadId?: string;
  message: string;
}): Promise<{ events: Array<Event>; error?: string }> {
  const { cwd, env, threadId, message } = input;
  const common = ['--json', '--skip-git-repo-check', '--dangerously-bypass-hook-trust'];
  const args = threadId ? ['exec', 'resume', ...common, threadId, '-'] : ['exec', ...common, '-'];
  const child: ChildProcess = spawn(CODEX, args, { cwd, env, stdio: ['pipe', 'pipe', 'pipe'] });
  const events: Array<Event> = [];
  let stderr = '';
  child.stderr!.on('data', (chunk) => (stderr += chunk));
  createInterface({ input: child.stdout! }).on('line', (line) => {
    try {
      events.push(JSON.parse(line));
    } catch {
      // Codex prints a few lines that are not events.
    }
  });
  child.stdin!.end(message);
  return new Promise((done) => {
    const timer = setTimeout(() => child.kill('SIGTERM'), MESSAGE_TIMEOUT_MS);
    // `close` comes after the last line of stdout, and `exit` can come before it.
    child.once('close', (code, signal) => {
      clearTimeout(timer);
      // An `error` event can be a notice that Codex retries, so only a failed turn or one that never ends counts.
      const failed = events.find((event) => event.type === 'turn.failed');
      const completed = events.some((event) => event.type === 'turn.completed');
      const notice = [...events].reverse().find((event) => event.type === 'error');
      if (signal) return done({ events, error: `timed out; stderr: ${stderr.slice(-500)}` });
      if (failed) return done({ events, error: `the turn failed: ${JSON.stringify(failed).slice(0, 300)}` });
      if (!completed && notice) {
        return done({ events, error: `the turn did not end: ${JSON.stringify(notice).slice(0, 300)}` });
      }
      if (code !== 0 || !completed) {
        return done({ events, error: `codex exited with ${code}; stderr: ${stderr.slice(-500)}` });
      }
      done({ events });
    });
  });
}

/** The items that Codex finished, in order. */
const itemsOf = (events: Array<Event>): Array<Event> =>
  events.filter((event) => event.type === 'item.completed' && event.item).map((event) => event.item);

/** The text of an MCP tool result. */
const mcpTextOf = (result: unknown): string =>
  Array.isArray((result as Event | null)?.content)
    ? (result as Event).content.map((block: Event) => (typeof block?.text === 'string' ? block.text : '')).join('')
    : '';

/**
 * Every tool call of the session, with its arguments and the length of its
 * result. A journal tool has the name that the model sees, a shell command is
 * `shell`, and a file change is `apply_patch` with the paths it changed.
 */
function toolCallsOf(events: Array<Event>): Array<ToolCall> {
  const calls: Array<ToolCall> = [];
  for (const item of itemsOf(events)) {
    if (item.type === 'mcp_tool_call') {
      calls.push({
        name: `mcp__${String(item.server).replaceAll('-', '_')}__${item.tool}`,
        args: item.arguments,
        outChars: mcpTextOf(item.result).length,
        isError: item.status !== 'completed' || Boolean(item.error) || Boolean(item.result?.isError),
      });
    } else if (item.type === 'command_execution') {
      calls.push({
        name: 'shell',
        args: { command: item.command },
        outChars: String(item.aggregated_output ?? '').length,
        isError: item.status !== 'completed' || (item.exit_code ?? 0) !== 0,
      });
    } else if (item.type === 'file_change') {
      calls.push({
        name: 'apply_patch',
        args: { paths: (item.changes ?? []).map((change: Event) => change.path) },
        outChars: 0,
        isError: item.status !== 'completed',
      });
    } else if (item.type === 'web_search') {
      calls.push({ name: 'web_search', args: { query: item.query }, outChars: 0, isError: false });
    }
  }
  return calls;
}

/** The tokens of all turns. Codex counts the cached input in the input. */
function tokensOf(events: Array<Event>): Record_['tokens'] {
  const usages = events.filter((event) => event.type === 'turn.completed').map((event) => event.usage ?? {});
  const sum = (key: string) => usages.reduce((total, usage) => total + (Number(usage[key]) || 0), 0);
  const cacheRead = sum('cached_input_tokens');
  const tokens = {
    input: sum('input_tokens') - cacheRead,
    output: sum('output_tokens'),
    cacheRead,
    cacheWrite: sum('cache_write_input_tokens'),
  };
  return { ...tokens, total: tokens.input + tokens.output + tokens.cacheRead + tokens.cacheWrite };
}

/** The cost of the tokens with Azure. A ChatGPT login gives no price per session. */
function costOf(input: { tokens: Record_['tokens']; model: string }): number {
  const price = AZURE?.prices[input.model];
  if (!price) return 0;
  const { tokens } = input;
  return (
    (tokens.input * price.input +
      tokens.output * price.output +
      tokens.cacheRead * price.cacheRead +
      tokens.cacheWrite * price.cacheWrite) /
    1_000_000
  );
}

async function runOne(test: Case, mode: Mode, repeat: number, model: string): Promise<Record_> {
  const now = new Date();
  const run = prepare(test, now, mode, model);
  const start = new Date();
  let error: string | undefined;
  let threadId: string | undefined;
  const events: Array<Event> = [];
  let answer = '';
  for (const [index, message] of test.messages.entries()) {
    runGitBefore(test, index, run.cwd);
    const turn = await runTurn({ cwd: run.cwd, env: run.env, threadId, message: fill(message, run.placed) });
    events.push(...turn.events);
    threadId ??= turn.events.find((event) => event.type === 'thread.started')?.thread_id;
    const said = itemsOf(turn.events).filter((item) => item.type === 'agent_message');
    answer = String(said.at(-1)?.text ?? '');
    if (turn.error || !threadId) {
      error = turn.error ?? 'Codex started no thread';
      break;
    }
  }
  const end = new Date();
  const written = readdirSync(run.journalDir)
    .filter((name) => name.endsWith('.md') && !run.before.has(name))
    .map((name) => ({ name, text: readFileSync(join(run.journalDir, name), 'utf8') }));
  const toolCalls = toolCallsOf(events);

  // A file change can name several paths, and the stray check takes one path per call.
  const pathCalls = toolCalls.flatMap((call) =>
    call.name === 'apply_patch'
      ? ((call.args as { paths: Array<string> }).paths ?? []).map((path) => ({ ...call, args: { path } }))
      : [],
  );
  const stray = strayEntries(run, pathCalls, (call) => (call.args as { path?: string }).path);

  const recaps = recapsOf(run.journalDir);
  const session: Session = {
    answer,
    written,
    recaps,
    stray,
    start,
    end,
    expected: {
      cwd: `~/${test.dir}`,
      host: HOST,
      user: USER,
      agent: `codex/${model}`,
      sessionId: threadId ?? '',
      ...repoState(test, run.cwd),
    },
  };
  const graded = grade(test, session, run.placed as Array<Placed>);
  const record: Record_ = {
    case: test.id,
    kind: test.kind,
    mode,
    repeat,
    // The provider in the name, so the report keeps the runs with the ChatGPT login and with Azure apart.
    model: AZURE ? `azure/${model}` : model,
    timeZone: TZ,
    score: error ? 0 : graded.score,
    checks: graded.checks,
    answer,
    written: written.map((file) => file.text),
    recaps: recaps.map((recap) => `${recap.path}\n${recap.text}`),
    toolCalls,
    tokens: tokensOf(events),
    cost: costOf({ tokens: tokensOf(events), model }),
    durationMs: end.getTime() - start.getTime(),
    ...(error ? { error } : {}),
  };
  // A clean session's folder holds only a copy of the whole journal.
  if (isClean(record)) {
    // Codex can still write in its folder after the last turn, for example a clone of a plugin repository.
    await rm(run.base, { recursive: true, force: true, maxRetries: 5, retryDelay: 1_000 }).catch(() => undefined);
    return record;
  }
  writeFileSync(join(run.base, 'events.jsonl'), events.map((event) => JSON.stringify(event)).join('\n'));
  return { ...record, ...({ workdir: run.base } as object) };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  if (AZURE && !AZURE.prices[values.model!]) console.warn(`no Azure price for ${values.model}, so the cost is 0`);
  if (!AZURE && !existsSync(join(REAL_CODEX_HOME, 'auth.json')))
    throw new Error(`no Codex login in ${REAL_CODEX_HOME}`);
  const wanted = values.cases?.split(',');
  const cases = loadCases().filter((test) => !wanted || wanted.includes(test.id));
  const modes = values.modes!.split(',') as Array<Mode>;
  const repeats = Number(values.repeat);
  const out =
    values.out ??
    join(ROOT, 'eval', 'results', `codex-${PROVIDER}-${new Date().toISOString().replaceAll(':', '').slice(0, 15)}`);
  mkdirSync(out, { recursive: true });
  const jobs = cases.flatMap((test) =>
    modes
      .filter((mode) => runsIn(test, mode))
      .flatMap((mode) =>
        Array.from({ length: repeats }, (_, repeat) => async () => {
          const file = join(out, `${test.id}.${mode}.${repeat}.json`);
          // A session that already has a record without an error is done, so a run into the same folder finishes the rest.
          if (existsSync(file) && !JSON.parse(readFileSync(file, 'utf8')).error) return undefined;
          const record = await runOne(test, mode, repeat, values.model!);
          writeFileSync(file, `${JSON.stringify(record, null, 2)}\n`);
          const calls = record.toolCalls.map((call) => call.name).join(' ');
          console.log(
            `${test.id} ${mode} #${repeat}: score ${record.score.toFixed(2)}, $${record.cost.toFixed(3)}, ${record.toolCalls.length} calls (${calls})${record.error ? `, error: ${record.error}` : ''}`,
          );
          return record;
        }),
      ),
  );
  console.log(`${jobs.length} sessions with ${values.model} in ${TZ}, ${values.jobs} at a time, into ${out}`);
  await pool(jobs, Number(values.jobs));
  console.log(`done: node eval/report.ts ${out}`);
}
