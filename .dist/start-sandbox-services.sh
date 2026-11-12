#!/usr/bin/env bash
set -euo pipefail
SERVICE_ROOT=/tmp/kheldim-sandbox-services
WORKSPACE=$(cd -- "$(dirname -- "$0")/.." && pwd)
mkdir -p "$SERVICE_ROOT"/lists/partial "$SERVICE_ROOT"/packages "$SERVICE_ROOT"/root "$SERVICE_ROOT"/socket
APT_ARGS=(-o "Dir::Etc::sourcelist=$SERVICE_ROOT/sources.list" -o Dir::Etc::sourceparts=- -o "Dir::State::lists=$SERVICE_ROOT/lists" -o "Dir::Cache::pkgcache=$SERVICE_ROOT/pkgcache.bin" -o "Dir::Cache::srcpkgcache=$SERVICE_ROOT/srcpkgcache.bin")
if [ ! -x "$SERVICE_ROOT/root/usr/lib/postgresql/15/bin/postgres" ]; then
  printf '%s\n' 'deb [signed-by=/usr/share/keyrings/debian-archive-keyring.gpg] https://deb.debian.org/debian bookworm main' > "$SERVICE_ROOT/sources.list"
  APT_ARGS=(-o "Dir::Etc::sourcelist=$SERVICE_ROOT/sources.list" -o Dir::Etc::sourceparts=- -o "Dir::State::lists=$SERVICE_ROOT/lists" -o "Dir::Cache::pkgcache=$SERVICE_ROOT/pkgcache.bin" -o "Dir::Cache::srcpkgcache=$SERVICE_ROOT/srcpkgcache.bin")
  apt-get "${APT_ARGS[@]}" update
  cd "$SERVICE_ROOT/packages"
  apt-get "${APT_ARGS[@]}" download postgresql-15/bookworm postgresql-client-15/bookworm libpq5/bookworm libicu72/bookworm libssl3/bookworm libldap-2.5-0/bookworm libsasl2-2/bookworm libreadline8/bookworm libedit2/bookworm libxml2/bookworm libxslt1.1/bookworm liblzf1/bookworm libjemalloc2/bookworm redis-server/bookworm redis-tools/bookworm libatomic1/bookworm
  for file in "$SERVICE_ROOT"/packages/*.deb; do dpkg-deb -x "$file" "$SERVICE_ROOT/root"; done
fi
if [ ! -f "$SERVICE_ROOT/root/usr/lib/x86_64-linux-gnu/libatomic.so.1" ]; then
  cd "$SERVICE_ROOT/packages"
  apt-get "${APT_ARGS[@]}" download libatomic1/bookworm
  for file in "$SERVICE_ROOT"/packages/libatomic1_*.deb; do dpkg-deb -x "$file" "$SERVICE_ROOT/root"; done
fi
PG_PASSWORD=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["pgPassword"])' "$WORKSPACE/.dist/sandbox-services.json")
python3 - "$WORKSPACE/.dist/sandbox-services.json" "$SERVICE_ROOT" <<'PY'
import json,sys,os
settings=json.load(open(sys.argv[1])); directory=sys.argv[2]
open(directory+'/pg-password','w').write(settings['pgPassword']+'\n')
os.chmod(directory+'/pg-password',0o600)
open(directory+'/redis.conf','w').write('bind 127.0.0.1\nport 56379\nprotected-mode yes\ndaemonize yes\nrequirepass '+settings['redisPassword']+'\npidfile '+directory+'/redis.pid\nlogfile '+directory+'/redis.log\ndir '+directory+'\nsave ""\nappendonly no\n')
os.chmod(directory+'/redis.conf',0o600)
PY
export LD_LIBRARY_PATH="$SERVICE_ROOT/root/usr/lib/x86_64-linux-gnu${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
PG_BIN="$SERVICE_ROOT/root/usr/lib/postgresql/15/bin"
if [ ! -f "$SERVICE_ROOT/data/PG_VERSION" ]; then
  "$PG_BIN/initdb" -D "$SERVICE_ROOT/data" -U kheldim_test --auth-host=scram-sha-256 --auth-local=trust --pwfile="$SERVICE_ROOT/pg-password" --locale=C.UTF-8 -E UTF8 > "$SERVICE_ROOT/initdb.log"
fi
if ! "$PG_BIN/pg_ctl" -D "$SERVICE_ROOT/data" status >/dev/null 2>&1; then
  "$PG_BIN/pg_ctl" -D "$SERVICE_ROOT/data" -l "$SERVICE_ROOT/postgres.log" -o "-p 55432 -h 127.0.0.1 -k $SERVICE_ROOT/socket -c jit=off" start
fi
export PGPASSWORD="$PG_PASSWORD"
if ! "$PG_BIN/psql" -h 127.0.0.1 -p 55432 -U kheldim_test -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname='kheldim_sandbox'" | tr -d ' ' | grep -qx 1; then
  "$PG_BIN/createdb" -h 127.0.0.1 -p 55432 -U kheldim_test kheldim_sandbox
fi
if [ ! -f "$SERVICE_ROOT/redis.pid" ] || ! kill -0 "$(cat "$SERVICE_ROOT/redis.pid")" 2>/dev/null; then
  "$SERVICE_ROOT/root/usr/bin/redis-server" "$SERVICE_ROOT/redis.conf"
fi
echo 'Isolated PostgreSQL and Redis are ready on localhost:55432 and localhost:56379.'
