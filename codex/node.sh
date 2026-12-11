# Finds the Node that runs the journal's MCP server. Sourced, never run.
#
# The server is TypeScript that Node runs as it is, which needs a Node that
# strips types (22.18 or later). The launcher of the server and the
# session-start hook both use this file, so the hook gives the rules for the
# tools only when the server can start.
#
# Codex starts the server with the PATH of the Codex process. An app that a
# desktop starts often has a short PATH, so the usual places of a Node install
# are tried after it.
#
# Nothing here writes to stderr or returns non-zero except the search itself.

# Sets `journal_node` to the first Node that strips types, and returns 1 when there is none.
journal_find_node() {
  journal_node=
  for journal_candidate in \
    "$(command -v node 2>/dev/null)" \
    /opt/homebrew/bin/node \
    /usr/local/bin/node \
    "${HOME:-}/Library/pnpm/bin/node" \
    "${HOME:-}/.local/share/pnpm/bin/node" \
    "${HOME:-}/.volta/bin/node" \
    /usr/bin/node
  do
    [ -n "$journal_candidate" ] && [ -x "$journal_candidate" ] || continue
    if "$journal_candidate" -e 'process.exit(process.features.typescript ? 0 : 1)' </dev/null >/dev/null 2>&1; then
      journal_node=$journal_candidate
      return 0
    fi
  done
  return 1
}
