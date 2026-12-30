#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

if [[ ! -s dist/index.html ]]; then
  echo "Missing dist/index.html. Package the Vite build on prod first." >&2
  exit 1
fi

if [[ ! -f .env ]]; then
  echo "Copy .env.example to .env and set the assigned DCISM port." >&2
  exit 1
fi

node server/index.js --check
pm2 startOrRestart ecosystem.config.cjs --update-env
pm2 save
