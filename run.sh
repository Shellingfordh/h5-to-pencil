#!/usr/bin/env bash
# Capture the Kouyutong H5 into an editable Pencil .pen file.
# 把口语通 H5 采集成可编辑的 Pencil .pen。
set -euo pipefail
cd "$(dirname "$0")"

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js 22 or newer is required. 需要 Node.js 22 或更高版本。"
  exit 1
fi

major="$(node -p "process.versions.node.split('.')[0]")"
if [ "$major" -lt 22 ]; then
  echo "Node.js 22 or newer is required. Current: $(node -v)"
  exit 1
fi

if [ ! -d node_modules/playwright ]; then
  echo "Installing Playwright..."
  npm install
fi

if ! npx playwright install --dry-run chromium >/dev/null 2>&1; then
  echo "Installing Chromium for Playwright..."
  npx playwright install chromium
fi

exec node build-pen.mjs "$@"
