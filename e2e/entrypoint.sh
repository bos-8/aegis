#!/usr/bin/env bash
set -euo pipefail
# Trust only the mounted public development CA, in Node and Chromium's NSS store.
mkdir -p "$HOME/.pki/nssdb"
certutil -N --empty-password -d "sql:$HOME/.pki/nssdb"
certutil -A -d "sql:$HOME/.pki/nssdb" -n hohohack-local -t 'C,,' -i /certs/rootCA.pem
exec /runner/node_modules/.bin/playwright "$@"
