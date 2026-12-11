#!/bin/sh
#
# Starts the journal's MCP server. Codex runs this from the plugin root.

set -u

. ./node.sh

if ! journal_find_node; then
  printf '%s\n' 'agent-journal: no Node 22.18 or later found, so the journal tools are off.' >&2
  exit 127
fi

exec "$journal_node" ./mcp/server.ts
