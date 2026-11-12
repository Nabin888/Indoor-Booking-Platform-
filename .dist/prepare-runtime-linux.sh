#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "$0")/.."
export PATH="/tmp/kheldim-sandbox-services/node/bin:$PATH"
export LD_LIBRARY_PATH="/tmp/kheldim-sandbox-services/root/usr/lib/x86_64-linux-gnu"
node --env-file=.env.runtime.local node_modules/prisma/build/index.js migrate deploy --schema backend/api/prisma/schema.prisma
node --env-file=.env.runtime.local --import tsx backend/api/prisma/seed.ts
