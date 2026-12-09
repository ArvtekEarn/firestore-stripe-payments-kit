// The same subscription / invoice / Checkout Session in the two shapes the kit has to read.
// Field names follow the Stripe API reference for each version (trimmed to what the kit reads):
//   legacy = 2022-11-15 (the extension's pinned version, the kit's default)
//   endive = 2026-11-18.endive (newest at the time of 0.2.0; basil moved these fields in 2025-03-31)
const T0 = 1765000000;
const T1 = T0 + 30 * 86400;

const priceObj = {
  id: 'price_pro', object: 'price', active: true, currency: 'eur', unit_amount: 900, type: 'recurring',
  recurring: { interval: 'month', interval_count: 1 },
  product: { id: 'prod_pro', object: 'product', metadata: { firebaseRole: 'pro' } },
};

export const legacy = {
  version: '2022-11-15',
  subscription: {
    id: 'sub_1', object: 'subscription', customer: 'cus_1', status: 'active', livemode: false, metadata: {},
    cancel_at_period_end: false, cancel_at: null, canceled_at: null, created: T0, ended_at: null,
    trial_start: null, trial_end: null, default_payment_method: null,
    current_period_start: T0, current_period_end: T1,
    items: { object: 'list', data: [{ id: 'si_1', object: 'subscription_item', quantity: 1, price: priceObj }] },
  },
  invoice: {
    id: 'in_1', object: 'invoice', customer: 'cus_1', amount_due: 900,
    subscription: 'sub_1', payment_intent: 'pi_1',
    lines: { object: 'list', data: [{ id: 'il_1', object: 'line_item', price: { id: 'price_pro', product: 'prod_pro' } }] },
  },
  oneOffInvoice: {
    id: 'in_2', object: 'invoice', customer: 'cus_1', amount_due: 500, subscription: null, payment_intent: 'pi_2',
    lines: { object: 'list', data: [{ id: 'il_2', object: 'line_item', price: { id: 'price_once', product: 'prod_once' } }] },
  },
};

export const endive = {
  version: '2026-11-18.endive',
  subscription: {
    ...legacy.subscription,
    current_period_start: undefined, current_period_end: undefined,
    items: {
      object: 'list',
      data: [{ id: 'si_1', object: 'subscription_item', quantity: 1, price: priceObj,
        current_period_start: T0, current_period_end: T1 }],
    },
  } as any,
  invoice: {
    id: 'in_1', object: 'invoice', customer: 'cus_1', amount_due: 900,
    parent: { type: 'subscription_details', quote_details: null,
      subscription_details: { subscription: 'sub_1', metadata: {} } },
    lines: { object: 'list', data: [{ id: 'il_1', object: 'line_item',
      parent: { type: 'subscription_item_details', subscription_item_details: { subscription: 'sub_1', subscription_item: 'si_1', proration: false } },
      pricing: { type: 'price_details', price_details: { price: 'price_pro', product: 'prod_pro' }, unit_amount_decimal: '900' } }] },
  } as any,
  invoicePayments: {
    object: 'list',
    data: [
      { id: 'inpay_0', object: 'invoice_payment', status: 'canceled', is_default: false, payment: { type: 'payment_intent', payment_intent: 'pi_old' } },
      { id: 'inpay_1', object: 'invoice_payment', status: 'paid', is_default: true, payment: { type: 'payment_intent', payment_intent: 'pi_1' } },
    ],
  },
  // clover 2025-12-15+: price_details.price can be expanded
  lineExpanded: { pricing: { type: 'price_details', price_details: { price: { id: 'price_pro', product: 'prod_pro' }, product: 'prod_pro' } } },
};

// A payment-mode Checkout Session paid in full with a 100%-off promotion code (2023-08-16+):
// no PaymentIntent, payment_status no_payment_required (https://docs.stripe.com/payments/checkout/no-cost-orders).
export const noCostSession = {
  id: 'cs_free', object: 'checkout.session', mode: 'payment', customer: 'cus_1', payment_intent: null,
  payment_status: 'no_payment_required', status: 'complete', amount_subtotal: 900, amount_total: 0,
  currency: 'eur', created: T0, livemode: false, metadata: { order: 'o1' },
  total_details: { amount_discount: 900, amount_shipping: 0, amount_tax: 0 },
  tax_id_collection: { enabled: false },
};
export const T = { T0, T1 };
