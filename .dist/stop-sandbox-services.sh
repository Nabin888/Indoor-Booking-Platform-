#!/usr/bin/env bash
set -euo pipefail
SERVICE_ROOT=/tmp/kheldim-sandbox-services
WORKSPACE='/mnt/c/Users/Naveen/Downloads/Nepal Indoor Sports Platform'
export LD_LIBRARY_PATH="$SERVICE_ROOT/root/usr/lib/x86_64-linux-gnu"
"$SERVICE_ROOT/root/usr/lib/postgresql/15/bin/pg_ctl" -D "$SERVICE_ROOT/data" stop -m fast
export REDISCLI_AUTH=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["redisPassword"])' "$WORKSPACE/.dist/sandbox-services.json")
"$SERVICE_ROOT/root/usr/bin/redis-cli" -h 127.0.0.1 -p 56379 shutdown nosave