// Firestore sync with both Stripe object shapes, on an in-memory Firestore.
import { legacy, endive, noCostSession, T } from './fixtures/shapes';

const writes: Record<string, any> = {};
const stripeMock = {
  subscriptions: { retrieve: jest.fn() },
  invoices: { retrieve: jest.fn() },
  paymentIntents: { retrieve: jest.fn() },
  checkout: { sessions: { listLineItems: jest.fn() } },
};

function ref(path: string): any {
  return {
    path,
    id: path.split('/').pop(),
    collection: (c: string) => col(`${path}/${c}`),
    set: async (data: any, opts?: any) => {
      writes[path] = opts?.merge ? { ...(writes[path] || {}), ...data } : data;
    },
    get: async () => ({ exists: !!writes[path], data: () => writes[path] }),
  };
}
function col(path: string): any {
  return {
    doc: (id: string) => {
      if (typeof id !== 'string' || !id) throw new Error(`bad doc id ${id}`);
      return ref(`${path}/${id}`);
    },
    // Only used as .where('stripeId', '==', cus).get(): one customer "uid1" with stripeId cus_1.
    where: (_f: string, _op: string, v: string) => ({
      get: async () => {
        const docs = v === 'cus_1' ? [{ id: 'uid1', ref: ref('customers/uid1') }] : [];
        return { size: docs.length, docs };
      },
    }),
  };
}

jest.mock('../src/admin', () => ({
  admin: {
    firestore: () => ({ collection: (c: string) => col(c) }),
    auth: () => ({ getUser: async () => ({ customClaims: {} }), setCustomUserClaims: jest.fn() }),
  },
}));
jest.mock('../src/config', () => {
  const actual = jest.requireActual('../src/config');
  return {
    ...actual,
    __esModule: true,
    default: { customersCollectionPath: 'customers', productsCollectionPath: 'products' },
    stripe: stripeMock,
  };
});
jest.mock('../src/logs');

import {
  manageSubscriptionStatusChange,
  insertInvoiceRecord,
  handleCheckoutSessionEvent,
} from '../src/utils';

beforeEach(() => {
  for (const k of Object.keys(writes)) delete writes[k];
  jest.clearAllMocks();
});

describe.each([
  ['legacy 2022-11-15', legacy],
  ['endive 2026-11-18', endive],
])('%s', (_n, f: any) => {
  it('subscription doc has the same fields, current_period_* included', async () => {
    stripeMock.subscriptions.retrieve.mockResolvedValue(f.subscription);
    await manageSubscriptionStatusChange('sub_1', 'cus_1', false);
    const d = writes['customers/uid1/subscriptions/sub_1'];
    expect(d.status).toBe('active');
    expect(d.role).toBe('pro');
    expect(d.price.path).toBe('products/prod_pro/prices/price_pro');
    expect(d.current_period_start.toMillis()).toBe(T.T0 * 1000);
    expect(d.current_period_end.toMillis()).toBe(T.T1 * 1000);
  });

  it('invoice goes under its subscription, prices onto the payment', async () => {
    stripeMock.invoices.retrieve.mockResolvedValue({ ...f.invoice, payments: endive.invoicePayments });
    await insertInvoiceRecord(f.invoice);
    const inv = writes['customers/uid1/subscriptions/sub_1/invoices/in_1'];
    expect(inv.id).toBe('in_1');
    // old top-level fields present in both shapes (added for newer versions)
    expect(inv.subscription).toBe('sub_1');
    expect(inv.payment_intent).toBe('pi_1');
    const pay = writes['customers/uid1/payments/pi_1'];
    expect(pay.prices.map((p: any) => p.path)).toEqual(['products/prod_pro/prices/price_pro']);
  });
});

it('legacy invoice makes no extra Stripe call', async () => {
  await insertInvoiceRecord(legacy.invoice as any);
  expect(stripeMock.invoices.retrieve).not.toHaveBeenCalled();
});

it('one-off invoice (no subscription): payment prices written, no subscriptions/null doc', async () => {
  await insertInvoiceRecord(legacy.oneOffInvoice as any);
  expect(Object.keys(writes).some((k) => k.includes('/subscriptions/'))).toBe(false);
  expect(writes['customers/uid1/payments/pi_2'].prices[0].path).toBe('products/prod_once/prices/price_once');
});

it('100%-off payment-mode Checkout Session (no PaymentIntent) writes a succeeded 0-amount payment', async () => {
  stripeMock.checkout.sessions.listLineItems.mockResolvedValue({
    data: [{ price: { id: 'price_once', product: 'prod_once' }, quantity: 1 }],
  });
  await handleCheckoutSessionEvent(noCostSession as any);
  expect(stripeMock.paymentIntents.retrieve).not.toHaveBeenCalled();
  const p = writes['customers/uid1/payments/cs_free'];
  expect(p).toMatchObject({ status: 'succeeded', amount: 0, no_payment_required: true, currency: 'eur', customer: 'cus_1' });
  expect(p.prices[0].path).toBe('products/prod_once/prices/price_once');
  expect(p.items).toHaveLength(1);
});

it('paid payment-mode session still reads the PaymentIntent (unchanged)', async () => {
  stripeMock.paymentIntents.retrieve.mockResolvedValue({ id: 'pi_9', customer: 'cus_1', status: 'succeeded', amount: 900 });
  stripeMock.checkout.sessions.listLineItems.mockResolvedValue({ data: [] });
  await handleCheckoutSessionEvent({ ...noCostSession, id: 'cs_paid', payment_intent: 'pi_9', payment_status: 'paid' } as any);
  expect(stripeMock.paymentIntents.retrieve).toHaveBeenCalledWith('pi_9');
  expect(writes['customers/uid1/payments/pi_9'].status).toBe('succeeded');
});
