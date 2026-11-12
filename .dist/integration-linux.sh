#!/usr/bin/env bash
set -euo pipefail
cd '/mnt/c/Users/Naveen/Downloads/Nepal Indoor Sports Platform'
export PATH="/tmp/kheldim-sandbox-services/node/bin:$PATH"
export LD_LIBRARY_PATH="/tmp/kheldim-sandbox-services/root/usr/lib/x86_64-linux-gnu"
export RUN_INTEGRATION=true
node --env-file=.env.sandbox.local node_modules/vitest/vitest.mjs run backend/api/src/bookings.integration.test.ts