#!/usr/bin/env bash
set -euo pipefail
ps -ef | grep -E 'postgres|redis' | grep -v grep
ss -lnt | head -n 12
tail -n 8 /tmp/kheldim-sandbox-services/postgres.log
