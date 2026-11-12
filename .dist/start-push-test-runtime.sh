#!/usr/bin/env bash
set -euo pipefail
SERVICE_ROOT=/tmp/kheldim-sandbox-services
export PATH="$SERVICE_ROOT/node/bin:$PATH"
export LD_LIBRARY_PATH="$SERVICE_ROOT/root/usr/lib/x86_64-linux-gnu${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
PG_BIN="$SERVICE_ROOT/root/usr/lib/postgresql/15/bin"
for entry in "$SERVICE_ROOT/data/PG_VERSION" "$PG_BIN/pg_ctl" "$SERVICE_ROOT/root/usr/bin/redis-server" "$SERVICE_ROOT/node/bin/node" "$SERVICE_ROOT/redis.conf"; do
  if [ ! -f "$entry" ]; then echo 'An existing isolated WSL runtime file is unavailable.' >&2; exit 1; fi
done
if ! "$PG_BIN/pg_ctl" -D "$SERVICE_ROOT/data" status >/dev/null 2>&1; then
  "$PG_BIN/pg_ctl" -D "$SERVICE_ROOT/data" -l "$SERVICE_ROOT/postgres.log" -o "-p 55432 -h 127.0.0.1 -k $SERVICE_ROOT/socket -c jit=off" start
fi
if [ ! -f "$SERVICE_ROOT/redis.pid" ] || ! kill -0 "$(cat "$SERVICE_ROOT/redis.pid")" 2>/dev/null; then
  "$SERVICE_ROOT/root/usr/bin/redis-server" "$SERVICE_ROOT/redis.conf"
fi
echo 'Existing PostgreSQL and Redis started on WSL loopback only; no migrations or seeds applied.'
