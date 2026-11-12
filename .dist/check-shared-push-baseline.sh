#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "$0")/.."
export PATH="/tmp/kheldim-sandbox-services/node/bin:$PATH"
exec node --env-file=.env.runtime.local .dist/check-shared-push-baseline.cjs
