import type { ToolSpec } from 'claude-code';
import { LIST_TOOL, READ_TOOL, RECAP_LIST_TOOL, RECAP_READ_TOOL, RECAP_WRITE_TOOL, WRITE_TOOL } from '../lib/tools.js';
import { TOOLS } from './names.js';

/** How the agent's last line starts, the one that names the entries it used. */
export const SOURCES_PREFIX = 'Sources:';

/** Which entries a question is about when it names no project. */
export type Scope = 'project' | 'all';

/** The scope the pane opens on until the person picks another: the current project's entries. */
export const DEFAULT_SCOPE: Scope = 'project';

/** A stored value that is no longer a scope counts as the default. */
export const scopeOf = (value: unknown): Scope => (value === 'all' ? 'all' : DEFAULT_SCOPE);

/** The model a question goes to: one by its alias, or `inherit` for the session's own. */
export type SearchModel = 'haiku' | 'sonnet' | 'opus' | 'inherit';

/** The models the Ask view offers, in its order. */
export const SEARCH_MODELS: ReadonlyArray<SearchModel> = ['haiku', 'sonnet', 'opus', 'inherit'];

/** Fast enough for a few list and read calls, and the cheapest. */
export const DEFAULT_SEARCH_MODEL: SearchModel = 'haiku';

/** A stored value that is no longer one of the models counts as the default. */
export const searchModelOf = (value: unknown): SearchModel =>
  SEARCH_MODELS.find((model) => model === value) ?? DEFAULT_SEARCH_MODEL;

/**
 * The agent's whole system prompt. It holds only what never changes: the clock,
 * the journal and the session arrive with each question, from the CLI.
 */
export const AGENT_PROMPT = [
  'You answer one question about past work from the user’s journal, then stop.',
  '',
  `You can only read the journal, with two tools: \`${TOOLS.LIST}\` lists, searches or counts entries, and \`${TOOLS.READ}\` returns entries in full. Each takes the filters the question’s context describes. For \`since\` and \`until\`, a value of a \`_since\` or \`_until\` key of the clock block works as it is (for today, \`local_today_since\` and \`local_today_until\`).`,
  '',
  'Answer in Markdown, short: a few sentences or a short list, the most relevant first. Describe the work, not the entries: no entry ids, dates as the reader says them (Monday, 1 October). When nothing in the journal answers the question, say so, and do not guess.',
  '',
  `End with one last line, \`${SOURCES_PREFIX} \` followed by the id of every entry you used, comma-separated (\`${SOURCES_PREFIX} 2026-01-11T143000Z, 2026-01-12T091500Z\`). The reader shows those entries as a list of sources under the answer, so the answer itself does not need to name them.`,
].join('\n');

const SCOPE_TEXT: Record<Scope, string> = {
  project:
    'Unless the question names another project, only the current project’s entries count: pass `project` `.` to the tools.',
  all: 'Unless the question names a project, entries of every project count.',
};

/** One earlier question and answer of the chat, as a follow-up carries it. */
export type Exchange = { question: string; answer: string };

/**
 * The first message of one search: the CLI's text for a reader, the scope, the
 * chat so far, and the question.
 */
export function questionPrompt(
  recall: string,
  scope: Scope,
  earlier: ReadonlyArray<Exchange>,
  question: string,
): string {
  const parts = [recall.trim(), '', '## Question', '', SCOPE_TEXT[scope]];
  if (earlier.length > 0) {
    parts.push('', 'The question follows up on this conversation:');
    for (const exchange of earlier) parts.push('', `Q: ${exchange.question}`, '', `A: ${exchange.answer}`);
  }
  parts.push('', question.trim());
  return parts.join('\n');
}

/**
 * The tools that read the journal, as the model reads them. They take no room
 * in the main model's prompt: the rules name them, so the model loads them by
 * name when it is asked about past work.
 */
export const TOOL_SPECS: ReadonlyArray<ToolSpec> = [
  { name: TOOLS.LIST, ...LIST_TOOL, isDeferred: true },
  { name: TOOLS.READ, ...READ_TOOL, isDeferred: true },
  { name: TOOLS.RECAP_LIST, ...RECAP_LIST_TOOL, isDeferred: true },
  { name: TOOLS.RECAP_READ, ...RECAP_READ_TOOL, isDeferred: true },
  { name: TOOLS.RECAP_WRITE, ...RECAP_WRITE_TOOL, isDeferred: true },
];

/** The tool the main conversation writes an entry with. Writing is what every session does, so the schema stays in the prompt. */
export const WRITE_SPEC: ToolSpec = { name: TOOLS.WRITE, ...WRITE_TOOL, isDeferred: false };
