// Deploy-discovery smoke test, real firebase-functions (no mocks): load the built kit the way
// the Firebase CLI does and check the exported functions, their triggers and secrets.
const assert = require('node:assert');
process.env.GCLOUD_PROJECT = 'demo-kit';
process.env.CUSTOMERS_COLLECTION = 'users';
process.env.LOCATION = 'europe-west1';
const kit = require('../lib/index.js');
const want = {
  createCustomer: 'providers/firebase.auth/eventTypes/user.create',
  createCheckoutSession: 'providers/cloud.firestore/eventTypes/document.create',
  createPortalLink: 'callable',
  handleWebhookEvents: 'https',
  onUserDeleted: 'providers/firebase.auth/eventTypes/user.delete',
  onCustomerDataDeleted: 'providers/cloud.firestore/eventTypes/document.delete',
};
assert.deepStrictEqual(Object.keys(kit).sort(), Object.keys(want).sort());
for (const [name, type] of Object.entries(want)) {
  const ep = kit[name].__endpoint;
  assert.ok(ep, `${name} has no endpoint`);
  const got = ep.eventTrigger ? ep.eventTrigger.eventType : ep.callableTrigger ? 'callable' : 'https';
  assert.strictEqual(got, type, name);
  assert.deepStrictEqual(ep.region, ['europe-west1'], `${name} region`);
  assert.deepStrictEqual((ep.secretEnvironmentVariables || []).map((s) => s.key).sort(), ['STRIPE_API_KEY', 'STRIPE_WEBHOOK_SECRET'], `${name} secrets`);
}
const res = kit.createCheckoutSession.__endpoint.eventTrigger.eventFilters.resource;
assert.ok(res.endsWith('/documents/users/{uid}/checkout_sessions/{id}'), res);
// The Firebase CLI only accepts an exact major (found by the emulator run: ">=22" is rejected).
assert.ok(['22', '24', '26'].includes(require('../package.json').engines.node), 'engines.node must be 22, 24 or 26');
console.log('smoke OK: 6 functions, triggers, secrets, CUSTOMERS_COLLECTION + LOCATION honoured');
