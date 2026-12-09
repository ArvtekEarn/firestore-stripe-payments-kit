# Changelog

## 0.2.0 (unreleased)

### Added
- **`STRIPE_API_VERSION`** (opt-in, codebase `.env`): the Stripe API version for every call, e.g. `2026-11-18.endive`
  or `2023-08-16`. Unset = `2022-11-15`, the extension's version, so existing installs behave as before. An invalid value,
  or one older than `2022-11-15`, makes the functions fail with a clear error.
  Unlocks 100%-off promotion codes in payment-mode Checkout (no-cost orders, Stripe `2023-08-16`;
  [firebase-tools#10915](https://github.com/firebase/firebase-tools/issues/10915)).
- Both Stripe object shapes are read (by shape, not by setting, since webhook payloads follow the endpoint's version):
  subscription `current_period_*` on the items (basil), `invoice.parent.subscription_details`, `invoice.payments`,
  invoice line `pricing.price_details`, `latest_invoice.confirmation_secret` for mobile subscriptions,
  `allowed_payment_method_types` instead of `payment_method_types` from `2026-09-30.endive`.
- Invoices stored with a newer version also get the old top-level `subscription` and `payment_intent` fields.
- Docs page: https://arvtekearn.github.io/firestore-stripe-payments-kit/stripe-api-version/

### Fixed (all API versions)
- A payment-mode Checkout Session with no PaymentIntent (nothing to pay) no longer fails the webhook: it is written to
  `payments/{session id}` with `status: "succeeded"`, `amount: 0`, `no_payment_required: true`.
- One-off invoices (no subscription, e.g. `invoice_creation`) no longer fail the webhook: their prices are still written
  to the payment; nothing is written under `subscriptions/`. The extension threw on these.
- Mobile subscription with no first payment (trial): `paymentIntentClientSecret` is `null` instead of an error.
- `appInfo` sent to Stripe now carries the package version.

### Tests
- 41 unit tests (was 10), with the same subscription, invoice and Checkout Session in the `2022-11-15` and
  `2026-11-18.endive` shapes.
- Integration (Firebase Emulator Suite + stripe-mock): 23 tests (was 18), run in CI twice: stripe-mock v0.152.0 on the
  default version and stripe-mock v0.207.0 on `2026-11-18.endive`. The stripe-mock proxy records each request's
  `Stripe-Version` header and body, so tests check the version and params actually sent.

### Other
- `homepage` in package.json points to the docs site.

## 0.1.0 (8 Dec 2026)
- First release: fork of the archived Run Payments with Stripe extension (0.3.12) as a function kit on Node 24,
  firebase-functions 7, firebase-admin 14, stripe-node 17 (API `2022-11-15`), same Firestore schema, settings and
  function names.
