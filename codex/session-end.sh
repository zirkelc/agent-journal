#!/bin/sh
#
# Codex SessionEnd adapter: the last git sync of the session.
#
# The journal's MCP server syncs after each entry that its write tool makes.
# This sync also takes the entries that were written another way, as files.
# Codex waits at most a few seconds for this hook, so the sync runs detached,
# with none of the hook's streams, and the hook exits at once. A push that has
# not finished when the machine goes to sleep is made by the next sync. It does
# not pull first, because the next session's start pulls anyway. It does
# nothing when the config leaves sync off.
#
# Nothing here is worth failing a session over, so every path exits 0.

set -u

# The whole payload is read before anything here can exit, so the writer does
# not get a broken pipe.
cat >/dev/null

[ -n "${PLUGIN_ROOT:-}" ] || exit 0
[ -x "$PLUGIN_ROOT/scripts/agent-journal" ] || exit 0

( "$PLUGIN_ROOT/scripts/agent-journal" sync --no-pull </dev/null >/dev/null 2>&1 & )

exit 0
