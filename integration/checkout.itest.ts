// Ports of the original checkoutsessions/{createCheckoutSession,subscriptionCheckoutSessions}.test.ts
import { db, createUser, waitForField, stripeRequests, API_VERSION } from './helpers';

async function customerRef() {
  const user = await createUser();
  const ref = db.collection('customers').doc(user.uid);
  await waitForField(ref, 'stripeId');
  return ref;
}

describe('createCheckoutSession', () => {
  test('web client, one-time payment: writes sessionId + url', async () => {
    const ref = await customerRef();
    const doc = await ref.collection('checkout_sessions').add({
      mode: 'payment',
      success_url: 'http://test.com/success',
      cancel_url: 'http://test.com/cancel',
      line_items: [{ price: 'price_123', quantity: 1 }],
    });
    const d = await waitForField(doc, 'created');
    expect(d.client).toBe('web');
    expect(d.success_url).toBe('http://test.com/success');
    expect(d.sessionId).toMatch(/^cs_/);
    expect(d.url).toBeDefined();
    expect(d.error).toBeUndefined();
  });

  test('web client, subscription via price: writes sessionId', async () => {
    const ref = await customerRef();
    const doc = await ref.collection('checkout_sessions').add({
      price: 'price_123',
      success_url: 'http://test.com/success',
      cancel_url: 'http://test.com/cancel',
    });
    const d = await waitForField(doc, 'created');
    expect(d.mode).toBe('subscription');
    expect(d.sessionId).toMatch(/^cs_/);
  });

  test('mobile client, payment: payment intent + ephemeral key', async () => {
    const ref = await customerRef();
    const doc = await ref.collection('checkout_sessions').add({
      client: 'mobile', mode: 'payment', amount: 1000, currency: 'eur',
    });
    const d = await waitForField(doc, 'created');
    expect(d.paymentIntentClientSecret).toBeTruthy();
    expect(d.ephemeralKeySecret).toBeTruthy();
    expect(d.error).toBeUndefined();
  });

  test('mobile client, setup: setup intent secret', async () => {
    const ref = await customerRef();
    const doc = await ref.collection('checkout_sessions').add({ client: 'mobile', mode: 'setup' });
    const d = await waitForField(doc, 'created');
    expect(d.setupIntentClientSecret).toBeTruthy();
  });

  test('mobile client, subscription (original test): payment intent + ephemeral key', async () => {
    const ref = await customerRef();
    const doc = await ref.collection('checkout_sessions').add({
      client: 'mobile', mode: 'subscription', price: 'price_123',
      success_url: 'http://test.com/success', cancel_url: 'http://test.com/cancel',
    });
    const d = await waitForField(doc, 'created');
    expect(d.client).toBe('mobile');
    expect(d.paymentIntentClientSecret).toBeTruthy();
    expect(d.ephemeralKeySecret).toBeTruthy();
    // basil+ removed latest_invoice.payment_intent: the kit expands confirmation_secret instead.
    const subs = (await stripeRequests('/v1/subscriptions')).filter((q) => q.method === 'POST');
    const expand = API_VERSION.slice(0, 10) >= '2025-03-31' ? 'latest_invoice.confirmation_secret' : 'latest_invoice.payment_intent';
    expect(subs[subs.length - 1].body).toContain(`expand[0]=${expand}`);
    const keys = (await stripeRequests('/v1/ephemeral_keys')).filter((q) => q.method === 'POST');
    expect(keys[keys.length - 1].version).toBe(API_VERSION);
  });

  test('web, payment, promotion_code (firebase-tools#10915): sent with the configured API version', async () => {
    const ref = await customerRef();
    const doc = await ref.collection('checkout_sessions').add({
      mode: 'payment', promotion_code: 'promo_free100',
      success_url: 'http://test.com/success', cancel_url: 'http://test.com/cancel',
      line_items: [{ price: 'price_123', quantity: 1 }],
    });
    const d = await waitForField(doc, 'created');
    expect(d.error).toBeUndefined();
    const req = (await stripeRequests('/v1/checkout/sessions')).filter((q) => q.method === 'POST' && q.body.includes('promo_free100'));
    expect(req).toHaveLength(1);
    expect(req[0].version).toBe(API_VERSION);
    expect(req[0].body).toContain('discounts[0][promotion_code]=promo_free100');
  });

  test('payment_method_types in the doc: sent as the API version wants it', async () => {
    const ref = await customerRef();
    const doc = await ref.collection('checkout_sessions').add({
      mode: 'payment', payment_method_types: ['card'], client_reference_id: 'pmt_check',
      success_url: 'http://test.com/success', cancel_url: 'http://test.com/cancel',
      line_items: [{ price: 'price_123', quantity: 1 }],
    });
    const d = await waitForField(doc, 'created');
    expect(d.error).toBeUndefined();
    const [req] = (await stripeRequests('/v1/checkout/sessions')).filter((q) => q.body.includes('pmt_check'));
    const endive = API_VERSION.slice(0, 10) >= '2026-09-30';
    expect(req.body).toContain(endive ? 'allowed_payment_method_types[0]=card' : 'payment_method_types[0]=card');
    if (endive) expect(req.body).not.toMatch(/(^|&)payment_method_types/);
  });

  // Not ported: "throws when success_url/cancel_url/line_items are missing" (skipped upstream too).
  // stripe-mock does not enforce Stripe's business rules, so this needs a real Stripe test key.
});
