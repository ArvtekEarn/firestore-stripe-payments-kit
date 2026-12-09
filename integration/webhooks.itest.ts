// Ports of the original webhookevents/{handleWebhookEvents,subscriptions}.test.ts (both were skipped
// upstream because they needed a live Stripe account + stripe-cli). Here events are signed locally
// with the webhook secret, exactly like Stripe signs them, and follow-up API calls go to stripe-mock.
import { db, stripe, createUser, waitFor, waitForField, sendWebhook, NEW_SHAPES } from './helpers';

const product = (id: string, extra = {}) => ({
  id, object: 'product', active: true, name: 'Pro plan', description: null, images: [],
  metadata: { firebaseRole: 'pro' }, tax_code: null, ...extra,
});
const price = (id: string, productId: string) => ({
  id, object: 'price', active: true, currency: 'eur', unit_amount: 900, product: productId,
  type: 'recurring', recurring: { interval: 'month', interval_count: 1, trial_period_days: null },
  billing_scheme: 'per_unit', tiers_mode: null, tax_behavior: 'unspecified', metadata: {},
  description: null, nickname: null, transform_quantity: null,
});

describe('handleWebhookEvents', () => {
  test('rejects a bad signature with 401', async () => {
    const r = await sendWebhook('product.created', product('prod_bad'), 'whsec_wrong');
    expect(r.status).toBe(401);
  });

  test('product.created / updated / deleted sync products/{id}', async () => {
    const ref = db.collection('products').doc('prod_it1');
    expect((await sendWebhook('product.created', product('prod_it1'))).body).toContain('received');
    const d = await waitForField(ref, 'name');
    expect(d.role).toBe('pro');
    expect(d.active).toBe(true);
    await sendWebhook('product.updated', product('prod_it1', { name: 'Pro plan v2' }));
    await waitFor(() => ref.get(), (s) => s.get('name') === 'Pro plan v2');
    await sendWebhook('product.deleted', product('prod_it1'));
    await waitFor(() => ref.get(), (s) => !s.exists);
  });

  test('price.created / deleted sync products/{prod}/prices/{id}', async () => {
    const ref = db.collection('products').doc('prod_it2').collection('prices').doc('price_it2');
    const r = await sendWebhook('price.created', price('price_it2', 'prod_it2'));
    expect(r.body).toContain('received');
    const d = await waitForField(ref, 'unit_amount');
    expect(d.unit_amount).toBe(900);
    expect(d.interval).toBe('month');
    await sendWebhook('price.deleted', price('price_it2', 'prod_it2'));
    await waitFor(() => ref.get(), (s) => !s.exists);
  });

  test('tax_rate.created writes products/tax_rates/tax_rates/{id}', async () => {
    await sendWebhook('tax_rate.created', {
      id: 'txr_it', object: 'tax_rate', percentage: 21, display_name: 'VAT', metadata: { a: 'b' },
    });
    const d = await waitForField(db.doc('products/tax_rates/tax_rates/txr_it'), 'percentage');
    expect(d.percentage).toBe(21);
    expect(d['stripe_metadata_a']).toBe('b');
  });

  test('customer.subscription.created writes customers/{uid}/subscriptions/{id}', async () => {
    // stripe-mock is stateless: subscriptions.retrieve returns a fixture whose customer id we map to a user.
    const fixture = await stripe.subscriptions.retrieve('sub_it', { expand: ['items.data.price.product'] });
    const user = await createUser();
    const ref = db.collection('customers').doc(user.uid);
    await waitForField(ref, 'stripeId');
    await ref.set({ stripeId: fixture.customer }, { merge: true });
    const r = await sendWebhook('customer.subscription.created', { id: fixture.id, object: 'subscription', customer: fixture.customer });
    expect(r.body).toContain('received');
    const d = await waitForField(ref.collection('subscriptions').doc(fixture.id), 'status');
    expect(d.status).toBe(fixture.status);
    expect(d.price.path).toContain('/prices/');
  });

  test('payment_intent.succeeded writes customers/{uid}/payments/{id}', async () => {
    const user = await createUser();
    const ref = db.collection('customers').doc(user.uid);
    const { stripeId } = await waitForField(ref, 'stripeId');
    await sendWebhook('payment_intent.succeeded', {
      id: 'pi_it', object: 'payment_intent', amount: 1000, currency: 'eur', status: 'succeeded', customer: stripeId,
    });
    const d = await waitForField(ref.collection('payments').doc('pi_it'), 'status');
    expect(d.amount).toBe(1000);
  });

  test('invoice.paid writes the invoice under the subscription and prices on the payment', async () => {
    const user = await createUser();
    const ref = db.collection('customers').doc(user.uid);
    const { stripeId } = await waitForField(ref, 'stripeId');
    await sendWebhook('invoice.paid', {
      id: 'in_it', object: 'invoice', customer: stripeId, subscription: 'sub_x', payment_intent: 'pi_inv',
      lines: { data: [{ price: { id: 'price_a', product: 'prod_a' } }] },
    });
    await waitForField(ref.collection('subscriptions').doc('sub_x').collection('invoices').doc('in_it'), 'id');
    const p = await waitForField(ref.collection('payments').doc('pi_inv'), 'prices');
    expect(p.prices[0].path).toBe('products/prod_a/prices/price_a');
  });

  test('checkout.session.completed (payment mode) writes the payment with line items', async () => {
    const user = await createUser();
    const ref = db.collection('customers').doc(user.uid);
    await waitForField(ref, 'stripeId');
    const pi = await stripe.paymentIntents.retrieve('pi_cs');
    await ref.set({ stripeId: pi.customer ?? 'cus_none' }, { merge: true });
    if (!pi.customer) return; // fixture without customer: nothing to map
    await sendWebhook('checkout.session.completed', {
      id: 'cs_it', object: 'checkout.session', mode: 'payment', payment_intent: 'pi_cs', customer: pi.customer,
    });
    const d = await waitForField(ref.collection('payments').doc(pi.id), 'items');
    expect(Array.isArray(d.items)).toBe(true);
  });

  test('invoice.paid in the basil+ shape (parent.subscription_details, pricing.price_details)', async () => {
    const user = await createUser();
    const ref = db.collection('customers').doc(user.uid);
    const { stripeId } = await waitForField(ref, 'stripeId');
    // No payment_intent field and no payments list: the kit asks Stripe (stripe-mock) for the payments.
    await sendWebhook('invoice.paid', {
      id: 'in_new', object: 'invoice', customer: stripeId, amount_due: 900,
      parent: { type: 'subscription_details', subscription_details: { subscription: 'sub_new', metadata: {} } },
      lines: { data: [{ pricing: { type: 'price_details', price_details: { price: 'price_b', product: 'prod_b' } } }] },
    });
    const inv = await waitForField(ref.collection('subscriptions').doc('sub_new').collection('invoices').doc('in_new'), 'id');
    expect(inv.subscription).toBe('sub_new');
    expect('payment_intent' in inv).toBe(true);
    // The payment record is keyed by the PaymentIntent when Stripe returns one, else by the invoice id.
    const key = inv.payment_intent ?? 'in_new';
    const p = await waitForField(ref.collection('payments').doc(key), 'prices');
    expect(p.prices[0].path).toBe('products/prod_b/prices/price_b');
  });

  test('checkout.session.completed for a 100%-off order (no PaymentIntent) writes a succeeded payment', async () => {
    const user = await createUser();
    const ref = db.collection('customers').doc(user.uid);
    const { stripeId } = await waitForField(ref, 'stripeId');
    const r = await sendWebhook('checkout.session.completed', {
      id: 'cs_free', object: 'checkout.session', mode: 'payment', customer: stripeId, payment_intent: null,
      payment_status: 'no_payment_required', status: 'complete', amount_total: 0, amount_subtotal: 900,
      currency: 'eur', created: 1765000000, metadata: {}, total_details: { amount_discount: 900 },
    });
    expect(r.body).toContain('received');
    expect(r.body).not.toContain('failed');
    const d = await waitForField(ref.collection('payments').doc('cs_free'), 'items');
    expect(d.status).toBe('succeeded');
    expect(d.amount).toBe(0);
    expect(d.no_payment_required).toBe(true);
  });

  test('subscription doc has current_period_* in this shape too', async () => {
    const fixture: any = await stripe.subscriptions.retrieve('sub_it2', { expand: ['items.data.price.product'] });
    expect(NEW_SHAPES ? fixture.items.data[0].current_period_end : fixture.current_period_end).toBeDefined();
    // stripe-mock returns the same customer id every time: unmap it from the earlier test's user.
    const prev = await db.collection('customers').where('stripeId', '==', fixture.customer).get();
    await Promise.all(prev.docs.map((d) => d.ref.set({ stripeId: 'cus_unmapped' }, { merge: true })));
    const user = await createUser();
    const ref = db.collection('customers').doc(user.uid);
    await waitForField(ref, 'stripeId');
    await ref.set({ stripeId: fixture.customer }, { merge: true });
    await sendWebhook('customer.subscription.updated', { id: fixture.id, object: 'subscription', customer: fixture.customer });
    const d = await waitForField(ref.collection('subscriptions').doc(fixture.id), 'current_period_end');
    expect(d.current_period_end).not.toBeNull();
  });
});
