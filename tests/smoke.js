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
assert.deepStrictEqual(Object.keys(kit).filter((k) => kit[k].__endpoint).sort(), Object.keys(want).sort());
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

// The names the Firebase SDK reports to the CLI (`firebase deploy`, emulator) for the README's index.js.
const fs = require("fs"), os = require("os"), path = require("path");
const { loadStack } = require(path.join(__dirname, "../node_modules/firebase-functions/lib/runtime/loader.js"));
(async () => {
  for (const id of ["firestore-stripe-payments", "renamed-instance-2"]) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kit-smoke-"));
    fs.writeFileSync(path.join(dir, "index.js"), `module.exports = require(${JSON.stringify(path.join(__dirname, "../lib/index.js"))}).withExtensionNames("${id}");`);
    const { endpoints } = await loadStack(dir);
    assert.deepStrictEqual(Object.keys(endpoints).sort(), Object.keys(want).map((n) => `ext-${id}-${n}`).sort());
    // The runtime finds each function by walking its dotted entry point.
    for (const ep of Object.values(endpoints)) {
      assert.strictEqual(typeof ep.entryPoint.split(".").reduce((m, k) => m[k], require(dir)), "function", ep.entryPoint);
    }
    fs.rmSync(dir, { recursive: true });
  }
  console.log("smoke ok: withExtensionNames() gives the extension's function names");
})().catch((e) => { console.error(e); process.exit(1); });
