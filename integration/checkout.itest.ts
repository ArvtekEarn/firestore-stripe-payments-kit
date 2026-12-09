// Ports of the original checkoutsessions/{createCheckoutSession,subscriptionCheckoutSessions}.test.ts
import { db, createUser, waitForField } from './helpers';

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
  });

  // Not ported: "throws when success_url/cancel_url/line_items are missing" (skipped upstream too).
  // stripe-mock does not enforce Stripe's business rules, so this needs a real Stripe test key.
});
