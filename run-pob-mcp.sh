#!/bin/bash
# Launches the pob MCP server; picks up POE_SESSION_ID from .poe-session.env if it is filled in.
f="$(cd "$(dirname "$0")" && pwd)/.poe-session.env"
if [ -f "$f" ]; then
  v="$(grep -E '^POE_SESSION_ID=' "$f" | head -1 | cut -d= -f2- | tr -d '[:space:]"')"
  [ -n "$v" ] && export POE_SESSION_ID="$v"
fi
exec /usr/local/bin/node /Users/kostik/pob-mcp/build/index.js
