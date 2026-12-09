# firestore-stripe-payments-kit

[![ci](https://github.com/ArvtekEarn/firestore-stripe-payments-kit/actions/workflows/ci.yml/badge.svg)](https://github.com/ArvtekEarn/firestore-stripe-payments-kit/actions/workflows/ci.yml)

A maintained replacement for the **Run Payments with Stripe** Firebase Extension
(`stripe/firestore-stripe-payments`, `invertase/firestore-stripe-payments`), shipped as ordinary Cloud Functions you
deploy from your own repo. Same Firestore collections, same settings, same function names: your app and the
`@invertase/firestore-stripe-payments` client SDK keep working unchanged.

Why it exists:
- The extension's repo was archived in June 2026: "no further updates, bug fixes, or support"
  ([invertase/stripe-firebase-extensions](https://github.com/invertase/stripe-firebase-extensions)).
- "The Firebase Extensions service is deprecated and will shut down on March 31, 2027"
  ([Firebase FAQ](https://firebase.google.com/docs/extensions/faq-and-troubleshooting)).

What's different from the extension: Node 24 (the extension ran on Node 20), firebase-functions 7, firebase-admin 14,
stripe-node 17 with the API version still pinned to `2022-11-15` so every Firestore document keeps the same shape.

> Status: 0.1.0 on [npm](https://www.npmjs.com/package/firestore-stripe-payments-kit). Unit, smoke and emulator
> integration tests pass (see [Tests](#tests)); not yet deployed against live Stripe by us: try it on a staging
> project or in Stripe test mode first.

**Docs and migration guide:** https://arvtekearn.github.io/firestore-stripe-payments-kit/ (subscriptions, one-time
payments, customer portal, webhooks, Firestore schema, Node 24, FAQ).

**Need help migrating?** Open an [issue](https://github.com/ArvtekEarn/firestore-stripe-payments-kit/issues/new) with
your setup (instance id, region, which features you use).

## Migrate from the extension in 10 minutes

You need firebase-tools ≥ 15.38 and the project on the Blaze plan (it already is if the extension runs).
The steps assume the default instance id `firestore-stripe-payments`; use yours if you renamed it (`firebase ext:list`).

**The trick:** the codebase gets the prefix `ext-firestore-stripe-payments`, so the six functions get exactly the
extension's names: `ext-firestore-stripe-payments-handleWebhookEvents`, `...-createPortalLink`, etc. The webhook URL
in Stripe and the callable name in your app stay the same. Because the names are the same, the extension must be
uninstalled before the kit deploys (step 4): plan a gap of 2–5 minutes, see "During the gap" below.

1. **Export the extension's config** (params, secret references, region) into a new codebase folder. The command also
   relabels the extension's secrets so uninstalling it does not delete them. Answer **Y** when it asks to migrate secrets.
   ```
   firebase experiments:enable extMigrationFeatures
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
     "dependencies": { "firestore-stripe-payments-kit": "^0.1.0" }
   }
   ```
   `index.js`:
   ```js
   module.exports = require('firestore-stripe-payments-kit');
   ```
   Then `cd stripe-payments && npm install`.

3. **Register it in `firebase.json`** next to your existing functions:
   ```json
   "functions": [
     { "source": "functions", "codebase": "default" },
     { "source": "stripe-payments", "codebase": "stripe-payments", "prefix": "ext-firestore-stripe-payments" }
   ]
   ```

4. **Swap:** uninstall the extension, then deploy the kit right after.
   ```
   firebase ext:uninstall firestore-stripe-payments
   firebase deploy --only functions:stripe-payments
   ```
   The function URLs come back identical, so **there is nothing to change in the Stripe dashboard**. If you'd rather use
   new names (no prefix), deploy first, then edit the existing endpoint in Stripe → Developers → Webhooks and replace the
   URL with `https://<region>-<project-id>.cloudfunctions.net/handleWebhookEvents`. Editing the endpoint keeps its
   signing secret. Then change the callable name in your app to `createPortalLink`.

5. **Check** (2 minutes): in Stripe → Webhooks → your endpoint, "Send test webhook" `product.updated` and watch it
   return 200; create a test checkout session from your app; `firebase functions:log --only ext-firestore-stripe-payments-handleWebhookEvents`.

**During the gap** (between uninstall and the end of the deploy): Stripe retries failed webhooks automatically for up to
3 days, so no subscription or payment update is lost. Checkout session documents written during the gap are not
processed: the user clicks "pay" again. Users who sign up during the gap get their Stripe customer created on their
first checkout (the kit creates missing customers on the fly, as the extension did).

**Rollback.** Delete the kit's functions and reinstall the extension with the same settings:
```
firebase functions:delete --force ext-firestore-stripe-payments-createCustomer ext-firestore-stripe-payments-createCheckoutSession ext-firestore-stripe-payments-createPortalLink ext-firestore-stripe-payments-handleWebhookEvents ext-firestore-stripe-payments-onUserDeleted ext-firestore-stripe-payments-onCustomerDataDeleted
firebase ext:install invertase/firestore-stripe-payments
```
Re-enter the values from the `.env` you kept in step 1 (the secrets still exist in Secret Manager). Rollback only
works until 31 Mar 2027: after that, extensions can no longer be installed or configured.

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
| Secret `STRIPE_API_KEY` | | Stripe secret or restricted key (Secret Manager) |
| Secret `STRIPE_WEBHOOK_SECRET` | | Webhook signing secret `whsec_…` (Secret Manager) |

Fresh install (no extension to migrate): put the settings in `stripe-payments/.env`, then
`firebase functions:secrets:set STRIPE_API_KEY` and `firebase functions:secrets:set STRIPE_WEBHOOK_SECRET`, deploy
(without the `prefix` if you don't need the old names), and create the Stripe webhook endpoint pointing at
`handleWebhookEvents` with the events listed in the extension's docs.

## Tests

```
npm test                 # 10 unit tests (jest)
npm run smoke            # loads the built kit like the Firebase CLI does: 6 functions, triggers, secrets, region
npm run test:integration # 18 tests: Firebase Emulator Suite + stripe-mock, no Stripe account needed
```
Integration needs Java 21 (Firestore emulator), firebase-tools, and
[stripe-mock](https://github.com/stripe/stripe-mock) **v0.152.0** (matches the pinned API 2022-11-15; newer releases
speak the 2025 API). Set `STRIPE_MOCK=/path/to/stripe-mock` and `FIREBASE=/path/to/firebase` if they are not on PATH.
Webhook events are signed locally with the test webhook secret, exactly as Stripe signs them.

What only a real Stripe test account can check: Stripe's own validation (missing `success_url`, wrong price ids),
real `whsec_` signatures from Stripe's servers, hosted Checkout and Customer Portal pages, and async payment events.

## Licence

Apache-2.0, as the original. Fork of [invertase/stripe-firebase-extensions](https://github.com/invertase/stripe-firebase-extensions)
(© Stripe, Inc. and Invertase); see `NOTICE`.
