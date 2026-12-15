import { execFile, spawn } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import {
  CliError,
  type CliRun,
  failureOf,
  type Filters,
  InputError,
  isToolsOn,
  LIST_TOOL,
  listAnswer,
  queryOf,
  READ_TOOL,
  readAnswer,
  RECAP_LIST_TOOL,
  RECAP_READ_TOOL,
  RECAP_WRITE_TOOL,
  recapListAnswer,
  recapOf,
  recapReadAnswer,
  recapWriteAnswer,
  type Session,
  stringsOf,
  TOOLS,
  TOOLS_ENV,
  WRITE_TOOL,
  writeArgs,
  writtenIdOf,
} from '../lib/tools.ts';

/**
 * The MCP server of Agent Journal for Codex.
 *
 * It gives the model the tools that write and read the journal (`write`,
 * `list` and `read`) and its recaps (`recap_list`, `recap_read` and
 * `recap_write`). Codex starts one server for each thread and speaks
 * JSON-RPC to it, one message on each line of stdin and stdout. The server
 * has no dependencies, because an install copies only the plugin folder and
 * runs no package manager. Node runs this file as it is and strips the types.
 *
 * Codex does not run an MCP server in its sandbox, so the server writes to the
 * journal folder without a writable root for it. Codex sends the values of
 * the session in the `_meta` of each tool call: the thread, the model, and,
 * because the server asks for the sandbox state, the directory the session
 * works in. The write tool fills the entry with them, as the tools of Claude
 * Code and Pi do.
 *
 * It runs one program, the `agent-journal` script in this plugin, and never
 * an `agent-journal` from `PATH`.
 */

/** The CLI in this plugin, next to this folder. */
export const CLI = join(dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'agent-journal');

/**
 * The capability that makes Codex send the sandbox state, with the directory
 * of the session, in each tool call. Codex 0.147 and earlier know only the
 * name with `-meta`, and later versions take both.
 */
export const SANDBOX_STATE = 'codex/sandbox-state';
const SANDBOX_STATE_META = `${SANDBOX_STATE}-meta`;

/** The key of the turn's metadata in a tool call's `_meta`. */
const TURN_METADATA = 'x-codex-turn-metadata';

/** Long enough for the commands that only read files and run `git rev-parse`. */
const CLI_TIMEOUT_MS = 10_000;

/**
 * The most output of the CLI that the server keeps. Only a read of a long
 * period gives more, and the server then lists the summaries of that period
 * in its place, so the rest of the output is not needed.
 */
const MAX_BUFFER = 4 * 1_024 * 1_024;

/**
 * The text that Codex shows the model as the description of the server's
 * tools. The rules of the session-start hook say when to write an entry and
 * how. This text is the short form, so the tools also make sense in a
 * session that did not get those rules.
 */
export const INSTRUCTIONS = [
  "The user's journal: one small markdown file for each milestone of the work, which the agent writes itself.",
  `Write an entry with \`${TOOLS.WRITE}\` at each problem solved, piece of work finished, pivotal decision or a-ha moment of the main conversation, without asking. Never write an entry about the entry or about a session that did nothing worth remembering.`,
  `Use \`${TOOLS.LIST}\` and \`${TOOLS.READ}\` when the user asks about past work: what was done, decided, tried or rejected, and why.`,
].join(' ');

/**
 * The annotations tell Codex that no call reaches the network and that no
 * call destroys data, so Codex asks for no approval. A write only adds a
 * file. A recap write replaces the recap of its period, but a recap is made
 * from the entries, which it never changes, so it can always be made again.
 */
const TOOL_DEFINITIONS = [
  {
    name: TOOLS.WRITE,
    ...WRITE_TOOL,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  },
  { name: TOOLS.LIST, ...LIST_TOOL, annotations: { readOnlyHint: true, openWorldHint: false } },
  { name: TOOLS.READ, ...READ_TOOL, annotations: { readOnlyHint: true, openWorldHint: false } },
  { name: TOOLS.RECAP_LIST, ...RECAP_LIST_TOOL, annotations: { readOnlyHint: true, openWorldHint: false } },
  { name: TOOLS.RECAP_READ, ...RECAP_READ_TOOL, annotations: { readOnlyHint: true, openWorldHint: false } },
  {
    name: TOOLS.RECAP_WRITE,
    ...RECAP_WRITE_TOOL,
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
];

type Json = Record<string, unknown>;

/** The value of an object, or an empty object for any other shape. */
const objectOf = (value: unknown): Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Json) : {};

/** A string that is not empty, or undefined. */
const textOf = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;

/** A directory from the sandbox state: a `file://` URI, or a path. */
function pathOf(value: unknown): string | undefined {
  const text = textOf(value);
  if (!text) return undefined;
  if (!text.startsWith('file://')) return text;
  try {
    return fileURLToPath(text);
  } catch {
    return undefined;
  }
}

/** What a tool call tells about the session that makes it. */
export type CallContext = {
  /** The directory of the session, or undefined when Codex did not send it. */
  cwd?: string;
  /** The thread that makes the call, which `codex resume` takes. */
  sessionId?: string;
  model?: string;
  /** Whether a subagent makes the call, rather than the main conversation. */
  isSubagent: boolean;
};

/** The session of a tool call, from its `_meta`. Every field is optional, because each Codex version sends its own set. */
export function contextOf(meta: unknown): CallContext {
  const fields = objectOf(meta);
  const turn = objectOf(fields[TURN_METADATA]);
  const sandbox = objectOf(fields[SANDBOX_STATE] ?? fields[SANDBOX_STATE_META]);
  return {
    cwd: pathOf(sandbox.sandboxCwd),
    sessionId: textOf(fields.threadId) ?? textOf(turn.thread_id) ?? textOf(fields.sessionId),
    model: textOf(turn.model),
    isSubagent: textOf(turn.parent_thread_id) !== undefined || textOf(turn.subagent_kind) !== undefined,
  };
}

/** The agent and its model, as an entry records them. */
export const agentOf = (context: CallContext): string => (context.model ? `codex/${context.model}` : 'codex');

/** Runs the CLI in a directory. It never rejects: a run that did not finish has a code that is not 0. */
function runCli(input: { args: Array<string>; cwd: string; env: NodeJS.ProcessEnv }): Promise<CliRun> {
  const { args, cwd, env } = input;
  return new Promise((done) => {
    execFile(CLI, args, { cwd, env, timeout: CLI_TIMEOUT_MS, maxBuffer: MAX_BUFFER }, (error, stdout, stderr) => {
      if (!error) return done({ exitCode: 0, stdout, stderr });
      const code = (error as { code?: unknown }).code;
      // The output is then much longer than one tool result, which the caller cuts or replaces in any case.
      if (code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') return done({ exitCode: 0, stdout, stderr });
      if (typeof code === 'number') return done({ exitCode: code, stdout, stderr });
      const reason = (error as { killed?: boolean }).killed ? 'agent-journal did not finish in time' : error.message;
      done({ exitCode: -1, stdout, stderr: reason });
    });
  });
}

/**
 * The git sync of the journal, one at a time. A sync that is asked for while
 * one runs starts when that one ends, so the last write is always in a sync
 * that started after it. Each sync runs in its own process group, so it
 * finishes also when Codex stops the server, and the server does not wait for
 * it to exit.
 */
function syncer(input: { cwd: () => string; env: NodeJS.ProcessEnv }) {
  let isRunning = false;
  let isPending = false;
  const start = () => {
    isRunning = true;
    isPending = false;
    const child = spawn(CLI, ['sync'], { cwd: input.cwd(), env: input.env, detached: true, stdio: 'ignore' });
    // A child that fails to start can emit both `error` and `exit`, and only the first ends its run.
    let isDone = false;
    const next = () => {
      if (isDone) return;
      isDone = true;
      isRunning = false;
      if (isPending) start();
    };
    child.on('exit', next);
    child.on('error', next);
    child.unref();
  };
  return () => {
    if (isRunning) isPending = true;
    else start();
  };
}

/** Whether the config turns git sync on. Read once, at the first write, as the rules read the config once. */
function syncCheck(env: NodeJS.ProcessEnv) {
  let isOn: Promise<boolean> | null = null;
  return (cwd: string): Promise<boolean> => {
    isOn ??= runCli({ args: ['config'], cwd, env }).then((run) => {
      if (run.exitCode !== 0) {
        isOn = null;
        return false;
      }
      return /^sync=git$/m.test(run.stdout);
    });
    return isOn;
  };
}

type ToolResult = { content: Array<{ type: 'text'; text: string }>; isError?: boolean };

const textResult = (text: string): ToolResult => ({ content: [{ type: 'text', text }] });

const errorResult = (text: string): ToolResult => ({ content: [{ type: 'text', text }], isError: true });

/** Whether a filter names something of the session: `.` for its project, branch or commit, or a relative directory. */
export function isSessionBound(filters: Filters): boolean {
  const { project, branch, commit, cwd } = filters;
  if ([project, branch, commit].some((value) => value?.trim() === '.')) return true;
  return cwd !== undefined && !cwd.startsWith('/') && !cwd.startsWith('~');
}

/** The server's answers, without the transport, so a test can call them one by one. */
export function journalServer(options: { env?: NodeJS.ProcessEnv } = {}) {
  const env = options.env ?? process.env;
  const hasTools = isToolsOn(env[TOOLS_ENV]);
  let lastCwd: string | undefined;
  const isSyncOn = syncCheck(env);
  const sync = syncer({ cwd: () => lastCwd ?? homedir(), env });

  async function call(input: { name: string; args: Json; meta: unknown }): Promise<ToolResult> {
    const { name, args } = input;
    const context = contextOf(input.meta);
    if (context.cwd) lastCwd = context.cwd;
    try {
      const filters = name === TOOLS.WRITE ? {} : queryOf(args);
      /**
       * A call without the directory uses the one of an earlier call of the
       * thread. Without either, a new entry's project and a `.` filter would be
       * those of the directory the server runs in, but the other calls do not
       * depend on it.
       */
      const isBound = name === TOOLS.WRITE || isSessionBound(filters);
      const cwd = context.cwd ?? lastCwd ?? (isBound ? undefined : homedir());
      if (!cwd) {
        return errorResult(
          'Codex did not send the working directory of this session, so the journal cannot name its project.',
        );
      }
      const run = (argv: Array<string>) => runCli({ args: argv, cwd, env });
      if (name === TOOLS.WRITE) {
        if (context.isSubagent) return errorResult('Only the main conversation writes journal entries.');
        const session: Session = { cwd, sessionId: context.sessionId, agent: agentOf(context) };
        const summary = typeof args.summary === 'string' ? args.summary : '';
        const body = typeof args.body === 'string' ? args.body : '';
        const ran = await run(writeArgs({ summary, body, session }));
        const id = ran.exitCode === 0 ? writtenIdOf(ran.stdout) : undefined;
        if (!id) return errorResult(failureOf(ran));
        // The push runs in the background, so the turn does not wait for it.
        void isSyncOn(cwd).then((isOn) => (isOn ? sync() : undefined));
        return textResult(`Wrote the journal entry ${id}.`);
      }
      // A sync pushes a new recap as it pushes a new entry.
      if (name === TOOLS.RECAP_WRITE) {
        const text = await recapWriteAnswer({ recap: recapOf(args), run });
        void isSyncOn(cwd).then((isOn) => (isOn ? sync() : undefined));
        return textResult(text);
      }
      if (name === TOOLS.RECAP_LIST) return textResult(await recapListAnswer({ recap: recapOf(args), run }));
      if (name === TOOLS.RECAP_READ) return textResult(await recapReadAnswer({ recap: recapOf(args), run }));
      if (name === TOOLS.LIST) return textResult(await listAnswer({ query: filters, run }));
      if (name === TOOLS.READ) return textResult(await readAnswer({ which: stringsOf(args.which), filters, run }));
      return errorResult(`Unknown journal tool: ${name}`);
    } catch (error) {
      if (error instanceof InputError || error instanceof CliError) return errorResult(error.message);
      throw error;
    }
  }

  /** The answer to one JSON-RPC request, or undefined for a notification. */
  async function handle(message: Json): Promise<Json | undefined> {
    const { id, method } = message;
    const params = objectOf(message.params);
    if (id === undefined || id === null) return undefined;
    const reply = (result: unknown) => ({ jsonrpc: '2.0', id, result });
    switch (method) {
      case 'initialize':
        return reply({
          protocolVersion: textOf(params.protocolVersion) ?? '2025-06-18',
          capabilities: { tools: {}, experimental: { [SANDBOX_STATE]: {}, [SANDBOX_STATE_META]: {} } },
          serverInfo: { name: 'agent-journal', version: '1' },
          ...(hasTools ? { instructions: INSTRUCTIONS } : {}),
        });
      case 'ping':
        return reply({});
      case 'tools/list':
        return reply({ tools: hasTools ? TOOL_DEFINITIONS : [] });
      case 'tools/call': {
        if (!hasTools) return reply(errorResult(`The journal tools are off (${TOOLS_ENV}).`));
        return reply(
          await call({ name: String(params.name ?? ''), args: objectOf(params.arguments), meta: params._meta }),
        );
      }
      default:
        return { jsonrpc: '2.0', id, error: { code: -32_601, message: `Method not found: ${String(method)}` } };
    }
  }

  return { handle };
}

/** Reads one message from each line of stdin and writes each answer as one line to stdout. */
function serve(): void {
  const server = journalServer();
  const send = (message: Json) => process.stdout.write(`${JSON.stringify(message)}\n`);
  createInterface({ input: process.stdin }).on('line', (line) => {
    if (line.trim() === '') return;
    let message: Json;
    try {
      message = objectOf(JSON.parse(line));
    } catch {
      send({ jsonrpc: '2.0', id: null, error: { code: -32_700, message: 'Parse error' } });
      return;
    }
    server.handle(message).then(
      (answer) => answer && send(answer),
      (error: unknown) =>
        send({ jsonrpc: '2.0', id: message.id ?? null, error: { code: -32_603, message: String(error) } }),
    );
  });
}

/** Whether Node runs this file, rather than a test that imports it. Both paths are real paths, as a link can name the folder. */
const isMain = (): boolean => {
  try {
    return (
      process.argv[1] !== undefined && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))
    );
  } catch {
    return false;
  }
};

if (isMain()) serve();
