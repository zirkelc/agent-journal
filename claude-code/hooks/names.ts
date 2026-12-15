import { TOOL_PREFIXES, toolNamesOf } from '../lib/tools.js';

/** The plugin's name, as its manifest declares it. */
export const PLUGIN = 'agent-journal';

/** The pane's id and title, and the slash command that opens it. */
export const PANE_ID = 'journal';
export const PANE_TITLE = 'Journal';
export const COMMAND = 'agent-journal';

/**
 * Whether the pane answers questions about the journal (its Ask view, and
 * `/agent-journal <question>`), with the search agent. The journal's tools
 * stay registered either way, because the main conversation uses them.
 *
 * Off for now, because the Claude Code plugin directory does not list a mod
 * whose permission hook answers `allow`, and without one the search cannot
 * run in auto mode. The auto mode classifier denies a spawn that no model
 * response asked for, and Claude Code ignores an allow rule for the agent
 * there (it would bypass the classifier). In the other modes the two tools
 * ask the person each time unless they allow them. The code stays, and a
 * later version may answer from the main conversation or with plain model
 * calls instead of an agent.
 */
export const IS_ASK_ON: boolean = false;

export const COMMAND_DESCRIPTION = IS_ASK_ON
  ? 'Open the journal, or ask it a question: /agent-journal what did we fix last week?'
  : 'Open the journal';

/** The search agent: its short name, and the type the engine lists it under. */
export const AGENT_NAME = 'search';
export const AGENT_TYPE = `${PLUGIN}:${AGENT_NAME}`;

/**
 * The journal tools, by short name: the mod registers them by these names, and
 * the model calls them by their full names, with the prefix of the plugin.
 */
export { TOOLS } from '../lib/tools.js';

/** What every tool name of the plugin starts with, as the model calls it. */
export const TOOL_PREFIX = TOOL_PREFIXES['claude-code'];

/** The full name of each journal tool, as the model calls it. */
export const TOOL_NAMES = toolNamesOf(TOOL_PREFIX);

/**
 * The switch that turns the tools off, which the Pi extension reads too. The
 * engine takes the name of a variable only as a literal, so the session start
 * writes it out again: the tests set this one, and fail if the two differ.
 */
export { isToolsOn, TOOLS_ENV } from '../lib/tools.js';

/** Every tool name the search agent may call, and nothing else. */
export const AGENT_TOOLS: ReadonlyArray<string> = [TOOL_NAMES.LIST, TOOL_NAMES.READ];

/** What the agent must never have, whatever it inherits. */
export const DENIED_TOOLS: ReadonlyArray<string> = ['Write', 'Edit', 'NotebookEdit', 'Bash'];

/** The CLI the plugin ships, relative to its root. */
export const CLI_IN_CHECKOUT = 'scripts/agent-journal';

/**
 * The mark the rules' row opens with, which says the conversation holds them.
 * A comment of the mod's own, not a sentence of the rules: those are quoted,
 * pasted and read in this very repository without the rules being there.
 */
export const RULES_MARK = '<!-- agent-journal rules -->';
