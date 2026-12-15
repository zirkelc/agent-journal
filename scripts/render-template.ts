/**
 * Compiles a template of `shared/` for one plugin folder: a template or a
 * skill, with each value in double braces replaced by the value of that
 * plugin.
 *
 * A template has two kinds of values. The ones in double braces are fixed for a
 * plugin, such as the names its agent gives the journal tools, and are filled
 * here, when the sync makes the plugin's copy. The ones in double underscores
 * are known only in a session, such as the project or the clock, and the CLI
 * fills them when it prints the template.
 *
 * `{{TOOL_<key>}}` is the full name of a journal tool, with a key of the tools
 * in `shared/lib/tools.ts`, such as `{{TOOL_WRITE}}`. A block between a line
 * `{{#if NAME...}}` and a line `{{/if}}` stays only in the copy of the plugins
 * it names, such as the frontmatter that only one agent reads. Blocks do not
 * nest. Any other value in double braces is an error, so a misspelled name
 * cannot ship.
 */
import { type Harness, TOOL_PREFIXES, toolNamesOf } from '../shared/lib/tools.ts';

const BLOCK_START = /^\{\{#if ([a-z -]+)\}\}$/;
const BLOCK_END = '{{/if}}';
const VALUE = /\{\{[^}]*\}\}/g;

export function renderTemplate(input: { plugin: Harness; template: string }): string {
  const names: Record<string, string> = toolNamesOf(TOOL_PREFIXES[input.plugin]);
  let isSkipped = false;
  const kept: Array<string> = [];
  for (const line of input.template.split('\n')) {
    const block = BLOCK_START.exec(line);
    if (block) {
      isSkipped = !block[1]!.split(' ').includes(input.plugin);
      continue;
    }
    if (line === BLOCK_END) {
      isSkipped = false;
      continue;
    }
    if (isSkipped) continue;
    kept.push(
      line.replace(VALUE, (value) => {
        const name = /^\{\{TOOL_([A-Z_]+)\}\}$/.exec(value)?.[1];
        const tool = name === undefined ? undefined : names[name];
        if (tool === undefined) throw new Error(`the template has a value that the sync does not know: ${value}`);
        return tool;
      }),
    );
  }
  return kept.join('\n');
}
