# firestore-stripe-payments-kit: replacement for the deprecated Firebase Stripe extension

[![ci](https://github.com/ArvtekEarn/firestore-stripe-payments-kit/actions/workflows/ci.yml/badge.svg)](https://github.com/ArvtekEarn/firestore-stripe-payments-kit/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/firestore-stripe-payments-kit)](https://www.npmjs.com/package/firestore-stripe-payments-kit)

A maintained, drop-in replacement for the **Run Payments with Stripe** Firebase Extension
(`stripe/firestore-stripe-payments`, `invertase/firestore-stripe-payments`), which is archived, with Firebase
Extensions shutting down on 31 March 2027. It ships as an ordinary Firebase function kit (Cloud Functions) you deploy
from your own repo. Same Firestore collections, same settings, same function names: your app and the
`@invertase/firestore-stripe-payments` client SDK keep working unchanged.

Why it exists:
- The extension's repo was archived in June 2026: "no further updates, bug fixes, or support"
  ([invertase/stripe-firebase-extensions](https://github.com/invertase/stripe-firebase-extensions)).
- "The Firebase Extensions service is deprecated and will shut down on March 31, 2027"
  ([Firebase FAQ](https://firebase.google.com/docs/extensions/faq-and-troubleshooting)).

What's different from the extension: Node 24 (the extension ran on Node 20), firebase-functions 7, firebase-admin 14,
stripe-node 17 with the extension's API version `2022-11-15` by default, so every Firestore document keeps the same
shape. Since 0.2.0 you can opt in to a newer Stripe API version (e.g. for 100%-off promotion codes): see
[Newer Stripe API version](#newer-stripe-api-version).

> Status: 0.3.0 on [npm](https://www.npmjs.com/package/firestore-stripe-payments-kit) (see [CHANGELOG](CHANGELOG.md)). Unit, smoke and emulator
> integration tests pass (see [Tests](#tests)); not yet deployed against live Stripe by us: try it on a staging
> project or in Stripe test mode first.

**Docs and migration guide:** https://arvtekearn.github.io/firestore-stripe-payments-kit/ (subscriptions, one-time
payments, customer portal, webhooks, Firestore schema, Node 24, Stripe API version, [alternatives](https://arvtekearn.github.io/firestore-stripe-payments-kit/alternatives/), FAQ).

**Need help migrating?** Open an [issue](https://github.com/ArvtekEarn/firestore-stripe-payments-kit/issues/new) with
your setup (instance id, region, which features you use).

## Migrate from the extension in 10 minutes

You need firebase-tools 15.38 or later, 16.x included (tested in the emulator on 15.40.0 and 16.0.1), and the project on
the Blaze plan (it already is if the extension runs).
The steps assume the default instance id `firestore-stripe-payments`; use yours if you renamed it (`firebase ext:list`).

**The trick:** `withExtensionNames('firestore-stripe-payments')` in step 2 exports the six functions under exactly the
extension's names: `ext-firestore-stripe-payments-handleWebhookEvents`, `...-createPortalLink`, etc. The webhook URL
in Stripe and the callable name in your app stay the same. Because the names are the same, the extension must be
uninstalled before the kit deploys (step 4): plan a gap of 2–5 minutes, see "During the gap" below.

1. **Export the extension's config** (params, secret references, region) into a new codebase folder. The command also
   relabels the extension's secrets so uninstalling it does not delete them. Answer **Y** when it asks to migrate secrets.
   ```
   firebase ext:export --mode functions --instance firestore-stripe-payments --outputDir stripe-payments
   ```
   You get `stripe-payments/.env.<project-id>` with `PRODUCTS_COLLECTION`, `CUSTOMERS_COLLECTION`,
   `SYNC_USERS_ON_CREATE`, `DELETE_STRIPE_CUSTOMERS`, `STRIPE_CONFIG_COLLECTION`, `CREATE_CHECKOUT_SESSION_MIN_INSTANCES`,
   `LOCATION` or `FUNCTION_DEFAULT_REGION`, and `FIREBASE_SECRET_REF_STRIPE_API_KEY` / `FIREBASE_SECRET_REF_STRIPE_WEBHOOK_SECRET`
   pointing at the extension's existing secrets. The kit reads exactly these names. Keep a copy of this file: it is
   also your rollback.

2. **Add the kit as a codebase.** In `stripe-payments/`:
   ```json
   {
     "name": "stripe-payments",
     "private": true,
     "main": "index.js",
     "engines": { "node": "24" },
     "dependencies": { "firestore-stripe-payments-kit": "^0.3.0" }
   }
   ```
   `index.js`:
   ```js
   module.exports = require('firestore-stripe-payments-kit').withExtensionNames('firestore-stripe-payments');
   ```
   Then `cd stripe-payments && npm install`.

3. **Register it in `firebase.json`** next to your existing functions:
   ```json
   "functions": [
     { "source": "functions", "codebase": "default" },
     { "source": "stripe-payments", "codebase": "stripe-payments" }
   ]
   ```

4. **Swap:** uninstall the extension, then deploy the kit right after.
   ```
   firebase ext:uninstall firestore-stripe-payments --immediate
   firebase deploy --only functions:stripe-payments
   ```
   `--immediate` matters: without it, `ext:uninstall` only edits `firebase.json` and the extension stays installed.
   The function URLs come back identical, so **there is nothing to change in the Stripe dashboard**. If you'd rather use
   new names (`index.js` without `withExtensionNames`), deploy first, then edit the existing endpoint in Stripe → Developers → Webhooks and replace the
   URL with `https://<region>-<project-id>.cloudfunctions.net/handleWebhookEvents`. Editing the endpoint keeps its
   signing secret. Then change the callable name in your app to `createPortalLink`.

5. **Check** (2 minutes): in Stripe → Webhooks → your endpoint, "Send test webhook" `product.updated` and watch it
   return 200; create a test checkout session from your app; `firebase functions:log --only ext-firestore-stripe-payments-handleWebhookEvents`.

**During the gap** (between uninstall and the end of the deploy): Stripe retries failed webhooks automatically for up to
3 days, so no subscription or payment update is lost. Checkout session documents written during the gap are not
processed: the user clicks "pay" again. Users who sign up during the gap get their Stripe customer created on their
first checkout (the kit creates missing customers on the fly, as the extension did).

**Rollback.** Remove the codebase from `firebase.json`, delete the kit's functions and reinstall the extension with the same settings:
```
firebase functions:delete --force ext-firestore-stripe-payments-createCustomer ext-firestore-stripe-payments-createCheckoutSession ext-firestore-stripe-payments-createPortalLink ext-firestore-stripe-payments-handleWebhookEvents ext-firestore-stripe-payments-onUserDeleted ext-firestore-stripe-payments-onCustomerDataDeleted
firebase ext:install invertase/firestore-stripe-payments
firebase deploy --only extensions
```
Re-enter the values from the `.env` you kept in step 1 (the secrets still exist in Secret Manager). Rollback only
works until 31 Mar 2027: after that, extensions can no longer be installed or configured.

### Already migrated with `"prefix"` in firebase.json?

Guides before 0.3.0 put `"prefix": "ext-firestore-stripe-payments"` in `firebase.json`. firebase-tools 16 refuses that key:
`'prefix' is not supported in firebase.json functions configuration.` To move to 16, in one go:
1. `npm install firestore-stripe-payments-kit@^0.3.0` in `stripe-payments/`;
2. in `stripe-payments/index.js`: `module.exports = require('firestore-stripe-payments-kit').withExtensionNames('firestore-stripe-payments');`
3. delete the `"prefix"` line from `firebase.json` (keeping both would double the names on 15.x);
4. `firebase deploy --only functions:stripe-payments`. The names are the same, so the functions are updated in place.

Staying on 15.x with `prefix` keeps working with this version too.

`firebase ext:migrate` is not a way to install this kit: it names functions `kit-<instance id>-…`, and refuses 1st-gen
functions, which this kit uses, like the extension.

### Stay on the extension, or move?

| | Leave the extension as is | Move to this kit |
|---|---|---|
| After 31 Mar 2027 | Keeps running ("Will existing deployed extensions stop working after March 31, 2027? No.") | Keeps running |
| Change a setting, rotate the Stripe key | Impossible: "you will lose all ability to update, reconfigure, or uninstall these extensions" | Edit `.env` / the secret, redeploy |
| Export the config later | Impossible after 31 Mar 2027 ("You will also lose the ability to download your existing extension configurations") | n/a |
| Bug and security fixes | None since June 2026 (repo archived) | Maintained here |
| Runtime | Node 20, already decommissioned for deploys on Cloud Functions (30 Oct 2026, [runtime schedule](https://cloud.google.com/functions/docs/runtime-support)) | Node 24, supported until 30 Apr 2028 (deprecation) |
| Work | None now; a forced migration later, without the export tool | ~10 minutes now |

Firebase's own advice to users who don't migrate: "update all of your extensions to their latest versions, keep them
updated, and export your existing extension configurations" ([FAQ](https://firebase.google.com/docs/extensions/faq-and-troubleshooting)).
At the very least, run step 1 before 31 Mar 2027.

## Settings

Same names and values as the extension, read from the codebase's `.env`:

| Variable | Default | Meaning |
|---|---|---|
| `PRODUCTS_COLLECTION` | `products` | Products and prices synced from Stripe |
| `CUSTOMERS_COLLECTION` | `customers` | `customers/{uid}` with `checkout_sessions`, `subscriptions`, `payments` |
| `STRIPE_CONFIG_COLLECTION` | (none) | Optional collection holding the Stripe config |
| `SYNC_USERS_ON_CREATE` | off | `Sync` creates a Stripe customer when a Firebase Auth user is created |
| `DELETE_STRIPE_CUSTOMERS` | off | `Auto delete` deletes the Stripe customer when the user or `customers/{uid}` is deleted |
| `CREATE_CHECKOUT_SESSION_MIN_INSTANCES` | 0 | Warm instances for `createCheckoutSession` |
| `LOCATION` / `FUNCTION_DEFAULT_REGION` | `us-central1` | Region of all six functions |
| `STRIPE_API_VERSION` | `2022-11-15` | Kit addition (0.2.0), opt-in: Stripe API version for all calls, e.g. `2026-11-18.endive` or `2023-08-16`. See below |
| Secret `STRIPE_API_KEY` | | Stripe secret or restricted key (Secret Manager) |
| Secret `STRIPE_WEBHOOK_SECRET` | | Webhook signing secret `whsec_…` (Secret Manager) |

Fresh install (no extension to migrate): put the settings in `stripe-payments/.env`, then
`firebase functions:secrets:set STRIPE_API_KEY` and `firebase functions:secrets:set STRIPE_WEBHOOK_SECRET`, deploy
(with a plain `module.exports = require('firestore-stripe-payments-kit');` in `index.js` if you don't need the old names), and create the Stripe webhook endpoint pointing at
`handleWebhookEvents` with the events listed in the extension's docs.

## Newer Stripe API version

The extension always used Stripe API `2022-11-15`. With it, Checkout rejects a 100%-off promotion code in payment
mode: Stripe added [no-cost orders](https://docs.stripe.com/changelog/2023-08-16/no-cost-orders-checkout-session) in
`2023-08-16` ([firebase-tools#10915](https://github.com/firebase/firebase-tools/issues/10915)). To use a newer version,
add one line to the codebase `.env` and redeploy; remove it to go back:

```
STRIPE_API_VERSION=2026-11-18.endive
```

The kit reads both object shapes (webhook payloads follow the API version of the *endpoint* in Stripe, which may differ),
so the documents it builds keep their fields:
- subscription docs keep `current_period_start` / `current_period_end` (moved to the items in `2025-03-31.basil`);
- invoices still go under `subscriptions/{id}/invoices` (basil moved `invoice.subscription` to
  `invoice.parent.subscription_details`), and the stored invoice gets the old `subscription` and `payment_intent` fields;
  the PaymentIntent is looked up from `invoice.payments` (one extra API call per invoice event, newer shape only);
- invoice line prices are read from `pricing.price_details`;
- mobile subscriptions take the client secret from `latest_invoice.confirmation_secret`;
- `payment_method_types` in a `checkout_sessions` doc is sent as `allowed_payment_method_types` from `2026-09-30.endive`
  (Stripe refuses the old parameter there);
- a payment-mode Checkout Session with nothing to pay (100% off) has no PaymentIntent: the kit writes
  `payments/{session id}` with `status: "succeeded"`, `amount: 0`, `no_payment_required: true` and the line items.

Objects stored as Stripe sends them (subscription `items`, invoice and PaymentIntent docs) follow your version. Other
parameters in `checkout_sessions` docs are passed through as they are. Details and the full list of changes checked:
https://arvtekearn.github.io/firestore-stripe-payments-kit/stripe-api-version/

## Tests

```
npm test                 # 50 unit tests (jest), incl. both Stripe object shapes (2022-11-15 and 2026-11-18.endive)
npm run smoke            # loads the built kit like the Firebase CLI does: 6 functions, triggers, secrets, region
npm run test:integration # 23 tests: Firebase Emulator Suite + stripe-mock, no Stripe account needed
STRIPE_API_VERSION=2026-11-18.endive npm run test:integration   # the same 23 on the newest API version
```
CI runs the integration tests on firebase-tools 15.40.0 and 16.0.1, with the packed kit installed in a codebase as in the
guide (`FIREBASE_TOOLS_VERSION=15.40.0 npm run test:integration` picks the version; `NAMES=prefix` tests the old setup).
Integration needs Java 25 with firebase-tools 16 (Java 21 is enough for 15.x) and [stripe-mock](https://github.com/stripe/stripe-mock):
**v0.152.0** for the default `2022-11-15`, **v0.207.0** for `2026-11-18.endive` (stripe-mock answers in the shape of
its own release, whatever version is asked). CI runs both. Set `STRIPE_MOCK=/path/to/stripe-mock` and
`FIREBASE=/path/to/firebase` if they are not on PATH.
Webhook events are signed locally with the test webhook secret, exactly as Stripe signs them.

What only a real Stripe test account can check: Stripe's own validation (missing `success_url`, wrong price ids),
real `whsec_` signatures from Stripe's servers, hosted Checkout and Customer Portal pages, and async payment events.

## Licence

Apache-2.0, as the original. Fork of [invertase/stripe-firebase-extensions](https://github.com/invertase/stripe-firebase-extensions)
(© Stripe, Inc. and Invertase); see `NOTICE`.

---

Built with AI coding agents.
