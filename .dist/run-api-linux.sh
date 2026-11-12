#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "$0")/.."
export PATH="/tmp/kheldim-sandbox-services/node/bin:$PATH"
export LD_LIBRARY_PATH="/tmp/kheldim-sandbox-services/root/usr/lib/x86_64-linux-gnu"
exec node --env-file=.env.runtime.local backend/api/dist/main.js
