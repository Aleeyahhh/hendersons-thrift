#!/bin/bash
# Double-click to start Henderson's Thrift and open it in your browser.
cd "$(dirname "$0")"
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js is not installed. Install the LTS version from https://nodejs.org, then double-click this file again."
  open "https://nodejs.org/en/download"
  read -p "Press Enter to close."
  exit 1
fi
if [ ! -d node_modules ]; then
  echo "First run: installing the shop. This takes a minute..."
  npm install || { echo "Install failed. Check your internet connection and try again."; read -p "Press Enter to close."; exit 1; }
fi
echo "Starting Henderson's Thrift. Your browser will open by itself."
OPEN_BROWSER=1 node server.js
