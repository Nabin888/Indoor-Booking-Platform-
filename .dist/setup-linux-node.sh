#!/usr/bin/env bash
set -euo pipefail
cd /tmp/kheldim-sandbox-services
if [ ! -x node/bin/node ]; then
  curl -fsSLO https://nodejs.org/dist/v22.17.0/node-v22.17.0-linux-x64.tar.xz
  curl -fsSLO https://nodejs.org/dist/v22.17.0/SHASUMS256.txt
  grep ' node-v22.17.0-linux-x64.tar.xz$' SHASUMS256.txt | sha256sum -c -
  mkdir -p node
  python3 - <<'PY'
import tarfile
with tarfile.open('node-v22.17.0-linux-x64.tar.xz') as archive:
    for member in archive.getmembers():
        member.name='/'.join(member.name.split('/')[1:])
        if member.name: archive.extract(member,'node',filter='data')
PY
fi
node/bin/node --version