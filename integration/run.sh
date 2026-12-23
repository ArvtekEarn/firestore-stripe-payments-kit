#!/usr/bin/env bash
# Integration tests with no Stripe account: Firebase Emulator Suite (auth, firestore, functions)
# running the packed kit, and stripe-mock (github.com/stripe/stripe-mock) as the Stripe API.
# Needs: Node 24, Java 25 (firebase-tools 16; Java 21 is enough for 15.x), stripe-mock on PATH or in STRIPE_MOCK,
# firebase-tools (npx, no login: demo-* project ids never reach Google).
# Two runs (CI does both):
#   default API version (2022-11-15): stripe-mock v0.152.0 (Mar 2023, speaks that version's shapes)
#   STRIPE_API_VERSION=2026-11-18.endive bash integration/run.sh: stripe-mock v0.207.0 (Dec 2026, endive
#   shapes; it rejects params removed since, e.g. payment_method_types or expand latest_invoice.payment_intent)
set -euo pipefail
cd "$(dirname "$0")/.."
KIT=$PWD
STRIPE_MOCK=${STRIPE_MOCK:-stripe-mock}
PORT=${STRIPE_MOCK_PORT:-12111}
export STRIPE_MOCK_PORT=$PORT
# Pinned, not @latest: 16.0.0 broke the guide's "prefix" key overnight. CI runs 15.40.0 (Java 21) and 16.0.1 (Java 25).
FIREBASE=${FIREBASE:-"npx -y firebase-tools@${FIREBASE_TOOLS_VERSION:-16.0.1}"}
# The codebase, set up as the README's migration guide says, with the packed kit instead of the npm version.
#   INSTANCE_ID=<id>   a renamed extension instance (default firestore-stripe-payments)
#   NAMES=helper       names from withExtensionNames() (default; firebase-tools 15 and 16)
#   NAMES=prefix       names from "prefix" in firebase.json, the guide before this release (firebase-tools 15 only)
export INSTANCE_ID=${INSTANCE_ID:-firestore-stripe-payments}
NAMES=${NAMES:-helper}
CODEBASE=$KIT/integration/codebase
rm -rf "$CODEBASE" && mkdir -p "$CODEBASE"
npm pack --silent --pack-destination "$CODEBASE" >/dev/null
mv "$CODEBASE"/*.tgz "$CODEBASE/kit.tgz"
cat > "$CODEBASE/package.json" <<JSON
{ "name": "codebase", "private": true, "main": "index.js", "engines": { "node": "24" },
  "dependencies": { "firestore-stripe-payments-kit": "file:./kit.tgz" } }
JSON
CONFIG=firebase.json
if [ "$NAMES" = prefix ]; then
  echo "module.exports = require('firestore-stripe-payments-kit');" > "$CODEBASE/index.js"
  CONFIG=firebase.prefix.json
  sed "s/\"codebase\": \"kit\"/\"codebase\": \"kit\", \"prefix\": \"ext-$INSTANCE_ID\"/" integration/firebase.json > "integration/$CONFIG"
else
  echo "module.exports = require('firestore-stripe-payments-kit').withExtensionNames('$INSTANCE_ID');" > "$CODEBASE/index.js"
fi
(cd "$CODEBASE" && npm install --silent --no-audit --no-fund)
"$STRIPE_MOCK" -http-port $((PORT+2)) -https-port $((PORT+3)) >/tmp/stripe-mock.log 2>&1 &
SM_PID=$!
node integration/mock-proxy.js $PORT $((PORT+2)) >/tmp/stripe-mock-proxy.log 2>&1 &
PX_PID=$!
sleep 1
cleanup() { kill $SM_PID $PX_PID 2>/dev/null || true; rm -rf "$CODEBASE" "$KIT/integration/firebase.prefix.json"; }
trap cleanup EXIT
# Instance settings as the extension had them (.env), secrets as Secret Manager would give them.
cat > "$CODEBASE/.env.local" <<ENV
SYNC_USERS_ON_CREATE=Sync
DELETE_STRIPE_CUSTOMERS="Auto delete"
STRIPE_API_HOST=localhost
STRIPE_API_PORT=$PORT
STRIPE_API_PROTOCOL=http
STRIPE_API_VERSION=${STRIPE_API_VERSION:-}
ENV
cat > "$CODEBASE/.secret.local" <<ENV
STRIPE_API_KEY=sk_test_stripemock
STRIPE_WEBHOOK_SECRET=whsec_integration
ENV
cd integration
$FIREBASE emulators:exec --config "$CONFIG" --project demo-kit --only auth,firestore,functions \
  "npx jest -c jest.config.js $*"
