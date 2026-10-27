#!/usr/bin/env bash
# Uses the isolated WSL development services previously configured on this machine.
set -euo pipefail
cd -- "$(dirname -- "$0")/.."
SERVICE_ROOT=/tmp/kheldim-sandbox-services
export PATH="$SERVICE_ROOT/node/bin:$PATH"
export LD_LIBRARY_PATH="$SERVICE_ROOT/root/usr/lib/x86_64-linux-gnu${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
PG_BIN="$SERVICE_ROOT/root/usr/lib/postgresql/15/bin"

for binary in "$SERVICE_ROOT/node/bin/node" "$PG_BIN/pg_ctl" "$SERVICE_ROOT/root/usr/bin/redis-server"; do
  if [ ! -x "$binary" ]; then
    echo 'The existing isolated WSL runtime is missing. Follow the Docker setup in docs/esewa-native.md and use npm run api:sandbox:docker.' >&2
    exit 1
  fi
done

if [ "${1:-}" = api ]; then
  exec node --env-file=.env.runtime.local backend/api/dist/main.js
fi
if [ "${1:-}" != prepare ]; then
  echo 'Expected prepare or api.' >&2
  exit 1
fi

python3 - .dist/sandbox-services.json "$SERVICE_ROOT" <<'PY'
import json, sys, os
settings = json.load(open(sys.argv[1]))
directory = sys.argv[2]
os.makedirs(directory + '/socket', exist_ok=True)
with open(directory + '/pg-password', 'w') as file:
    file.write(settings['pgPassword'] + '\n')
os.chmod(directory + '/pg-password', 0o600)
with open(directory + '/redis.conf', 'w') as file:
    file.write('bind 127.0.0.1\nport 56379\nprotected-mode yes\ndaemonize yes\nrequirepass ' + settings['redisPassword'] + '\npidfile ' + directory + '/redis.pid\nlogfile ' + directory + '/redis.log\ndir ' + directory + '\nsave ""\nappendonly no\n')
os.chmod(directory + '/redis.conf', 0o600)
PY

if [ ! -f "$SERVICE_ROOT/data/PG_VERSION" ]; then
  "$PG_BIN/initdb" -D "$SERVICE_ROOT/data" -U kheldim_test --auth-host=scram-sha-256 --auth-local=trust --pwfile="$SERVICE_ROOT/pg-password" --locale=C.UTF-8 -E UTF8 > "$SERVICE_ROOT/initdb.log"
fi
if ! "$PG_BIN/pg_ctl" -D "$SERVICE_ROOT/data" status >/dev/null 2>&1; then
  "$PG_BIN/pg_ctl" -D "$SERVICE_ROOT/data" -l "$SERVICE_ROOT/postgres.log" -o "-p 55432 -h 127.0.0.1 -k $SERVICE_ROOT/socket -c jit=off" start
fi
export PGPASSWORD
PGPASSWORD=$(python3 -c 'import json; print(json.load(open(".dist/sandbox-services.json"))["pgPassword"])')
if ! "$PG_BIN/psql" -h 127.0.0.1 -p 55432 -U kheldim_test -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname='kheldim_sandbox'" | tr -d ' ' | grep -qx 1; then
  "$PG_BIN/createdb" -h 127.0.0.1 -p 55432 -U kheldim_test kheldim_sandbox
fi
if [ ! -f "$SERVICE_ROOT/redis.pid" ] || ! kill -0 "$(cat "$SERVICE_ROOT/redis.pid")" 2>/dev/null; then
  "$SERVICE_ROOT/root/usr/bin/redis-server" "$SERVICE_ROOT/redis.conf"
fi
echo 'PostgreSQL and Redis ready (WSL loopback only).'
node --env-file=.env.runtime.local node_modules/prisma/build/index.js migrate deploy --schema backend/api/prisma/schema.prisma
node --env-file=.env.runtime.local --import tsx backend/api/prisma/seed.ts
