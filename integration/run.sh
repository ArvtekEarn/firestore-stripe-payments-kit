#!/usr/bin/env bash
# Integration tests with no Stripe account: Firebase Emulator Suite (auth, firestore, functions)
# running the built kit, and stripe-mock (github.com/stripe/stripe-mock) as the Stripe API.
# Needs: Node 22, Java 21 (Firestore emulator), stripe-mock on PATH or in STRIPE_MOCK,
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
# Pinned: firebase-tools 16.0 (16 Dec 2026) rejects "prefix" in firebase.json functions configs and needs Java 25.
# 15.40.0 is the last release that accepts it. Override with FIREBASE="npx -y firebase-tools@<version>".
FIREBASE=${FIREBASE:-"npx -y firebase-tools@15.40.0"}
npm run build >/dev/null
"$STRIPE_MOCK" -http-port $((PORT+2)) -https-port $((PORT+3)) >/tmp/stripe-mock.log 2>&1 &
SM_PID=$!
node integration/mock-proxy.js $PORT $((PORT+2)) >/tmp/stripe-mock-proxy.log 2>&1 &
PX_PID=$!
sleep 1
cleanup() { kill $SM_PID $PX_PID 2>/dev/null || true; rm -f "$KIT/.env.local" "$KIT/.secret.local"; }
trap cleanup EXIT
# Instance settings as the extension had them (.env), secrets as Secret Manager would give them.
cat > "$KIT/.env.local" <<ENV
SYNC_USERS_ON_CREATE=Sync
DELETE_STRIPE_CUSTOMERS="Auto delete"
STRIPE_API_HOST=localhost
STRIPE_API_PORT=$PORT
STRIPE_API_PROTOCOL=http
STRIPE_API_VERSION=${STRIPE_API_VERSION:-}
ENV
cat > "$KIT/.secret.local" <<ENV
STRIPE_API_KEY=sk_test_stripemock
STRIPE_WEBHOOK_SECRET=whsec_integration
ENV
cd integration
$FIREBASE emulators:exec --project demo-kit --only auth,firestore,functions \
  "npx jest -c jest.config.js $*"
