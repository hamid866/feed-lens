#!/bin/bash
# Double-click to start the Mirror Feed study server on this Mac. Close this window to stop it.
cd "/Users/mc/feed-lens/server" || exit 1
if curl -s -m 2 -o /dev/null http://127.0.0.1:8080/api/health; then
  echo "The study server is already running."
  open "http://localhost:8080/researcher/"
  exit 0
fi
echo "STUDY SERVER - keep this window open."
echo "Login codes for test participants appear here."
echo
( sleep 2; open "http://localhost:8080/researcher/" ) &
PY="/opt/homebrew/bin/python3"; [ -x "$PY" ] || PY=python3
exec "$PY" server.py
