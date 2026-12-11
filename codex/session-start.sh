#!/bin/sh
#
# Codex SessionStart adapter.
#
# The core prints the text a session should be given. All an adapter does is
# deliver that text the way one agent reads it, which is the seam that keeps the
# rest of this project from knowing Codex exists.
#
# Codex reads JSON on stdout and uses `additionalContext`, which reaches the
# model alone. Plain text on stdout is accepted too and means the same thing;
# the JSON is written out in full because an explicit event name is worth more
# than the lines it costs.
#
# Codex will not run a hook it has not been shown. Hooks are recorded as trusted
# against a hash, and a new or changed one is skipped in silence until the person
# runs `/hooks` and trusts it. A first install therefore looks as though this
# script does nothing, which is why the installer mentions the extra step.
#
# The `resume` event is deliberately not matched in hooks.json: a
# resumed session still carries the instruction it was given, so a second copy
# would only spend context. If Codex turns out to drop developer context when it
# restores a session, that matcher is the one place to change.
#
# Nothing here is worth failing a session over, so every path exits 0.

set -u

# The whole payload is read before anything here can exit. The agent writes it
# into a pipe, and a hook that leaves without reading it hands the writer a
# broken pipe.
payload=$(cat)

# Codex names the plugin root. Every path is written out from it in full, and
# none is worked out from where this script sits.
[ -n "${PLUGIN_ROOT:-}" ] || exit 0
[ -x "$PLUGIN_ROOT/scripts/agent-journal" ] || exit 0
[ -r "$PLUGIN_ROOT/hook-json.sh" ] || exit 0

. "$PLUGIN_ROOT/hook-json.sh"

# The rules for the journal's tools only when the MCP server can start: it
# needs a Node that strips types, and the switch must not turn the tools off.
# Otherwise the rules for files, which the model writes and reads itself.
# Codex starts the server in the plugin root, and a Node shim (pnpm, volta)
# picks the version of the directory it runs in, so the check runs there too.
tools=
case $(printf '%s' "${AGENT_JOURNAL_TOOLS:-}" | tr '[:upper:]' '[:lower:]' | tr -d '[:space:]') in
  off | 0 | false) ;;
  *)
    if [ -r "$PLUGIN_ROOT/node.sh" ]; then
      . "$PLUGIN_ROOT/node.sh"
      (cd "$PLUGIN_ROOT" && journal_find_node) && tools=mcp__agent_journal__
    fi
    ;;
esac

journal_read_payload <<EOF
$payload
EOF

# With sync on, what other machines pushed comes in as the session starts. The
# sync runs detached, with none of this hook's streams, so the session does not
# wait for the network; it does nothing when the config leaves sync off.
( "$PLUGIN_ROOT/scripts/agent-journal" sync </dev/null >/dev/null 2>&1 & )

# Without a cwd in the payload, the core falls back to the directory it runs in.
out=$("$PLUGIN_ROOT/scripts/agent-journal" context \
  --cwd "$cwd" \
  --session-id "$session_id" \
  --agent "$(journal_agent codex)" \
  ${tools:+--tools "$tools"} 2>/dev/null) || exit 0
[ -n "$out" ] || exit 0

printf '%s\n' "$out" | journal_emit_context

exit 0
