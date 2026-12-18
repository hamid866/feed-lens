#!/bin/bash
# Double-click this file to start the Mirror study tool on this Mac (practice mode).
cd "$(dirname "$0")" || exit 1
PAGE=http://localhost:8080/researcher/
echo "Mirror Feed (practice mode on this Mac)"
if lsof -nP -iTCP:8080 -sTCP:LISTEN >/dev/null 2>&1; then
  echo "Mirror is already running. Opening the page."
  echo "You can close this window."
  open "$PAGE"
  exit 0
fi
# the AI used by "Write with AI"
OLLAMA="$(command -v ollama || echo /opt/homebrew/bin/ollama)"
if ! curl -s -m 2 http://127.0.0.1:11434/api/tags >/dev/null && [ -x "$OLLAMA" ]; then
  ("$OLLAMA" serve >/dev/null 2>&1 &)
fi
(sleep 2; open "$PAGE") &
echo
echo "  Researcher page:  $PAGE"
echo "  Take part:        http://localhost:8080"
echo
echo "Keep this window open. To stop Mirror, close it."
echo
MIRROR_DEV=1 exec python3 server/server.py
