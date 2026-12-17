import { spawn } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, test } from 'vitest';
import { journalServer, SANDBOX_STATE } from '../codex/mcp/server.ts';
import { baseEnv, type Fixture, fixture, frontmatter, ROOT, seed } from './helpers.ts';

/** The Codex plugin folder, whose files the tests run as Codex runs them. */
const PLUGIN = join(ROOT, 'codex');

/** The `_meta` that Codex gives a tool call of the main conversation, with the parts the server reads. */
function metaOf(input: { cwd?: string; threadId?: string; model?: string; parentThreadId?: string } = {}) {
  return {
    threadId: input.threadId ?? 'thread-1',
    sessionId: 'session-1',
    'x-codex-turn-metadata': {
      model: input.model ?? 'gpt-5.6',
      ...(input.parentThreadId ? { parent_thread_id: input.parentThreadId, subagent_kind: 'thread_spawn' } : {}),
    },
    ...(input.cwd ? { [SANDBOX_STATE]: { sandboxCwd: pathToFileURL(input.cwd).href } } : {}),
  };
}

/** One tool call, as Codex sends it, and the text of its answer. */
async function call(
  store: Fixture,
  input: { name: string; args: Record<string, unknown>; meta: unknown; env?: Record<string, string> },
) {
  const server = journalServer({ env: baseEnv(store, input.env) });
  const answer = await server.handle({
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/call',
    params: { name: input.name, arguments: input.args, _meta: input.meta },
  });
  const result = answer?.result as { content: Array<{ text: string }>; isError?: boolean };
  return { text: result.content.map((block) => block.text).join('\n'), isError: result.isError === true };
}

/** The entries in the fixture's journal, by file name. */
const entries = (store: Fixture): Array<string> =>
  existsSync(store.journalDir) ? readdirSync(store.journalDir).filter((name) => name.endsWith('.md')) : [];

describe('the Codex MCP server', () => {
  test(`should ask Codex for the sandbox state and describe its tools`, async () => {
    // Arrange
    const store = fixture();
    const server = journalServer({ env: baseEnv(store) });

    // Act
    const answer = await server.handle({
      jsonrpc: '2.0',
      id: 0,
      method: 'initialize',
      params: { protocolVersion: '2025-06-18', capabilities: {} },
    });

    // Assert
    const result = answer?.result as Record<string, any>;
    expect(result.protocolVersion).toBe('2025-06-18');
    expect(result.capabilities.experimental).toEqual({ [SANDBOX_STATE]: {}, [`${SANDBOX_STATE}-meta`]: {} });
    expect(result.instructions).toContain('`write`');
  });

  test(`should mark only the write tool as one that changes something`, async () => {
    // Arrange
    const store = fixture();
    const server = journalServer({ env: baseEnv(store) });

    // Act
    const answer = await server.handle({ jsonrpc: '2.0', id: 1, method: 'tools/list' });

    // Assert
    const tools = (answer!.result as { tools: Array<{ name: string; annotations: Record<string, boolean> }> }).tools;
    expect(tools.map((tool) => [tool.name, tool.annotations.readOnlyHint])).toEqual([
      ['write', false],
      ['list', true],
      ['read', true],
      ['recap_list', true],
      ['recap_read', true],
      ['recap_write', false],
    ]);
    expect(tools.every((tool) => tool.annotations.openWorldHint === false)).toBe(true);
    // Codex asks for approval before a destructive call, which a session without a UI cancels.
    expect(tools.every((tool) => tool.annotations.destructiveHint !== true)).toBe(true);
  });

  test(`should list no tools when the switch turns them off`, async () => {
    // Arrange
    const store = fixture();
    const server = journalServer({ env: baseEnv(store, { AGENT_JOURNAL_TOOLS: 'off' }) });

    // Act
    const answer = await server.handle({ jsonrpc: '2.0', id: 1, method: 'tools/list' });

    // Assert
    expect((answer!.result as { tools: Array<unknown> }).tools.length).toBe(0);
  });

  test(`should write an entry with the session's directory, thread and model from the call`, async () => {
    // Arrange
    const store = fixture();

    // Act
    const result = await call(store, {
      name: 'write',
      args: { summary: 'Moved the CSV export to a worker.', body: 'Exports no longer time out.' },
      meta: metaOf({ cwd: store.repo, threadId: '019a-thread', model: 'gpt-5.6' }),
    });

    // Assert
    expect(result.isError).toBe(false);
    const [name] = entries(store);
    expect(result.text).toBe(`Wrote the journal entry ${name!.replace(/\.md$/, '')}.`);
    const fields = frontmatter(readFileSync(join(store.journalDir, name!), 'utf8'));
    expect(fields.session_id).toBe('019a-thread');
    expect(fields.agent).toBe('codex/gpt-5.6');
    expect(fields.project).toBe('repo');
  });

  test(`should refuse a write from a subagent`, async () => {
    // Arrange
    const store = fixture();

    // Act
    const result = await call(store, {
      name: 'write',
      args: { summary: 'A subagent finished.', body: 'Body.' },
      meta: metaOf({ cwd: store.repo, threadId: 'child', parentThreadId: 'thread-1' }),
    });

    // Assert
    expect(result.isError).toBe(true);
    expect(entries(store).length).toBe(0);
  });

  test(`should refuse a write when Codex does not send the session's directory`, async () => {
    // Arrange
    const store = fixture();

    // Act
    const result = await call(store, {
      name: 'write',
      args: { summary: 'No directory.', body: 'Body.' },
      meta: metaOf(),
    });

    // Assert
    expect(result.isError).toBe(true);
    expect(entries(store).length).toBe(0);
  });

  test(`should list the entries when Codex does not send the session's directory and no filter needs it`, async () => {
    // Arrange
    const store = fixture();
    seed(store, [{ stem: '2026-10-01T100000Z', project: 'repo', summary: 'Ours.' }]);

    // Act
    const result = await call(store, { name: 'list', args: {}, meta: metaOf() });

    // Assert
    expect(result.isError).toBe(false);
    expect(result.text).toBe('2026-10-01T100000Z\trepo\tOurs.');
  });

  test(`should refuse a summary that the CLI would refuse, before it runs`, async () => {
    // Arrange
    const store = fixture();

    // Act
    const result = await call(store, {
      name: 'write',
      args: { summary: 'Says "quoted".', body: 'Body.' },
      meta: metaOf({ cwd: store.repo }),
    });

    // Assert
    expect(result.isError).toBe(true);
    expect(entries(store).length).toBe(0);
  });

  test(`should list the entries of the current project`, async () => {
    // Arrange
    const store = fixture();
    seed(store, [
      { stem: '2026-10-01T100000Z', project: 'repo', summary: 'Ours.' },
      { stem: '2026-10-02T100000Z', project: 'other', summary: 'Theirs.' },
    ]);

    // Act
    const result = await call(store, { name: 'list', args: { project: '.' }, meta: metaOf({ cwd: store.repo }) });

    // Assert
    expect(result.isError).toBe(false);
    expect(result.text).toBe('2026-10-01T100000Z\trepo\tOurs.');
  });

  test(`should name no tools in its instructions when the switch turns them off`, async () => {
    // Arrange
    const store = fixture();
    const server = journalServer({ env: baseEnv(store, { AGENT_JOURNAL_TOOLS: 'off' }) });

    // Act
    const answer = await server.handle({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });

    // Assert
    expect((answer!.result as { instructions?: string }).instructions).toBe(undefined);
  });

  test.each([['2026-10'], ['2026-W40']])(
    `should give whole entries of the period %s and the offset of the rest, when its entries are larger than one result`,
    async (period) => {
      // Arrange
      const store = fixture();
      const body = 'x'.repeat(30_000);
      seed(
        store,
        Array.from({ length: 50 }, (_, index) => ({
          stem: `2026-10-01T10${String(index).padStart(2, '0')}00Z`,
          project: 'repo',
          summary: `Entry ${index}.`,
          body,
        })),
      );

      // Act
      const result = await call(store, { name: 'read', args: { which: [period] }, meta: metaOf({ cwd: store.repo }) });

      // Assert
      expect(result.isError).toBe(false);
      expect(result.text).toContain('summary: "Entry 49."');
      expect(result.text).not.toContain('summary: "Entry 48."');
      expect(result.text).toContain(body);
      expect(result.text.split('\n').at(-1)).toBe(
        'matches 1 to 1 of 50, counted from the newest. 49 older matches, back to 2026-10-01, are not in this result: call again with offset 1 before you answer about them.',
      );
    },
  );

  test(`should read the latest entry in full`, async () => {
    // Arrange
    const store = fixture();
    seed(store, [{ stem: '2026-10-01T100000Z', project: 'repo', summary: 'Ours.', body: 'The body.' }]);

    // Act
    const result = await call(store, { name: 'read', args: { which: ['latest'] }, meta: metaOf({ cwd: store.repo }) });

    // Assert
    expect(result.isError).toBe(false);
    expect(result.text).toBe('---\ndate: 2026-10-01T10:00:00Z\nproject: repo\nsummary: "Ours."\n---\n\nThe body.');
  });

  test(`should save a recap of the current project and read it back`, async () => {
    // Arrange
    const store = fixture();
    seed(store, [
      { stem: '2026-10-01T100000Z', project: 'repo', summary: 'Ours.' },
      { stem: '2026-10-02T100000Z', project: 'other', summary: 'Theirs.' },
    ]);
    const meta = metaOf({ cwd: store.repo });

    // Act
    const written = await call(store, {
      name: 'recap_write',
      args: { period: '2026-10', project: '.', summary: 'Ours was done.', body: '### Ours (done)\n\nDone.' },
      meta,
    });
    const read = await call(store, { name: 'recap_read', args: { period: '2026-10', project: 'repo' }, meta });

    // Assert
    const path = join(store.journalDir, 'recaps', 'projects', 'repo', '2026-10.md');
    expect(written).toEqual({ text: `Saved the recap to ${path}.`, isError: false });
    expect(read.isError).toBe(false);
    expect(read.text).toBe(readFileSync(path, 'utf8').trim());
    expect(frontmatter(read.text).count).toBe('1');
  });

  test(`should answer that a period has no recap, as an answer and not an error`, async () => {
    // Arrange
    const store = fixture();

    // Act
    const result = await call(store, { name: 'recap_read', args: { period: '2026-10' }, meta: metaOf() });

    // Assert
    expect(result).toEqual({ text: 'no recap of 2026-10', isError: false });
  });

  test(`should list the state of the recaps of a period`, async () => {
    // Arrange
    const store = fixture();
    seed(store, [{ stem: '2026-10-01T100000Z', project: 'repo', summary: 'Ours.' }]);

    // Act
    const result = await call(store, { name: 'recap_list', args: { period: '2026-10' }, meta: metaOf() });

    // Assert
    expect(result.isError).toBe(false);
    expect(result.text.split('\n\n')[1]).toBe('(all)\t1\tmissing\t\nrepo\t1\tmissing\t');
  });

  test(`should answer over stdio when Codex starts it with the launcher`, async () => {
    // Arrange
    const store = fixture();
    const child = spawn('sh', ['./mcp/launch.sh'], { cwd: PLUGIN, env: baseEnv(store) });
    const lines: Array<string> = [];
    const answered = new Promise<void>((done) => {
      child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
        lines.push(...chunk.split('\n').filter((line) => line !== ''));
        if (lines.length >= 2) done();
      });
    });

    // Act
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 0, method: 'initialize', params: {} })}\n`);
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' })}\n`);
    await answered;
    child.stdin.end();

    // Assert
    const answers = lines.map((line) => JSON.parse(line));
    expect(answers.map((answer) => answer.id)).toEqual([0, 1]);
    expect(answers[1].result.tools.length).toBe(6);
  });
});
