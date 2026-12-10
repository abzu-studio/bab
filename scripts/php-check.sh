#!/usr/bin/env bash
# Runs scripts/api-check.mjs against the production stack (PHP + MySQL) on an EMPTY database:
#   scripts/php-check.sh <database> <user> <password>   (needs npm run build first)
# The site goes to a temporary folder (dist + php, as on the host) with its own BAB_DATA beside it,
# so it never touches a real installation.
set -euo pipefail
here=$(cd "$(dirname "$0")/.." && pwd)
work=$(mktemp -d); port=${PORT:-8790}; pid=
trap '[ -n "$pid" ] && kill "$pid" 2>/dev/null; rm -rf "$work"' EXIT
mkdir "$work/site"
cp -R "$here/dist/." "$work/site/"
cp "$here"/php/*.php "$work/site/"
# the two made-up identities the checks use, whatever identities this build carries
ids=${BAB_IDENTITIES:-$here/tests/fixtures/identities}
node -e 'const fs=require("fs"),d=process.argv[1];console.log(JSON.stringify(fs.readdirSync(d).map(i=>JSON.parse(fs.readFileSync(d+"/"+i+"/identity.json","utf8")))))' "$ids" > "$work/site/identities.json"
export BAB_DATA="$work/bab-data"
code=$(php "$work/site/install.php" "$1" "$2" "$3" | sed -n 's/^Setup code[^:]*: //p')
[ -n "$code" ] || { echo "install.php gave no setup code" >&2; exit 1; }
php -S "127.0.0.1:$port" -t "$work/site" "$here/scripts/php-router.php" >"$work/server.log" 2>&1 & pid=$!
for _ in $(seq 50); do curl -s "http://127.0.0.1:$port/api/health" >/dev/null && break; sleep 0.1; done
node "$here/scripts/api-check.mjs" "http://127.0.0.1:$port" "$code" || { cat "$work/server.log"; exit 1; }
