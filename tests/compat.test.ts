import { legacy, endive } from './fixtures/shapes';

const retrieveInvoice = jest.fn();
jest.mock('../src/config', () => {
  const actual = jest.requireActual('../src/config');
  return { ...actual, stripe: { invoices: { retrieve: (...a: any[]) => retrieveInvoice(...a) } } };
});

import {
  invoiceLinePrice,
  invoicePaymentIntentId,
  invoiceSubscriptionId,
  latestInvoiceSecret,
  paymentMethodTypesParam,
  subscriptionPeriod,
} from '../src/compat';
import { T } from './fixtures/shapes';

const ENV = process.env.STRIPE_API_VERSION;
afterEach(() => {
  if (ENV === undefined) delete process.env.STRIPE_API_VERSION;
  else process.env.STRIPE_API_VERSION = ENV;
  retrieveInvoice.mockReset();
});

describe.each([
  ['legacy 2022-11-15', legacy],
  ['endive 2026-11-18', endive],
])('object shapes: %s', (_name, f: any) => {
  it('reads the subscription period', () => {
    expect(subscriptionPeriod(f.subscription)).toEqual({ start: T.T0, end: T.T1 });
  });
  it('reads the invoice subscription id', () => {
    expect(invoiceSubscriptionId(f.invoice)).toBe('sub_1');
  });
  it('reads invoice line price + product', () => {
    expect(invoiceLinePrice(f.invoice.lines.data[0])).toEqual({ price: 'price_pro', product: 'prod_pro' });
  });
});

describe('invoicePaymentIntentId', () => {
  it('legacy: invoice.payment_intent, no API call', async () => {
    expect(await invoicePaymentIntentId(legacy.invoice)).toBe('pi_1');
    expect(await invoicePaymentIntentId({ ...legacy.invoice, payment_intent: null })).toBeNull();
    expect(retrieveInvoice).not.toHaveBeenCalled();
  });
  it('endive: picks the paid payment from included invoice.payments', async () => {
    expect(await invoicePaymentIntentId({ ...endive.invoice, payments: endive.invoicePayments })).toBe('pi_1');
    expect(retrieveInvoice).not.toHaveBeenCalled();
  });
  it('endive: webhook payload without payments fetches them once', async () => {
    retrieveInvoice.mockResolvedValue({ ...endive.invoice, payments: endive.invoicePayments });
    expect(await invoicePaymentIntentId(endive.invoice)).toBe('pi_1');
    expect(retrieveInvoice).toHaveBeenCalledWith('in_1', { expand: ['payments'] });
  });
  it('endive: 0-amount invoice (100%-off) has no PaymentIntent and makes no call', async () => {
    expect(await invoicePaymentIntentId({ ...endive.invoice, amount_due: 0 })).toBeNull();
    expect(retrieveInvoice).not.toHaveBeenCalled();
  });
  it('endive: a failed fetch falls back to null (record keyed by invoice id)', async () => {
    retrieveInvoice.mockRejectedValue(new Error('boom'));
    expect(await invoicePaymentIntentId(endive.invoice)).toBeNull();
  });
});

describe('other shape readers', () => {
  it('one-off invoice has no subscription in either shape', () => {
    expect(invoiceSubscriptionId(legacy.oneOffInvoice)).toBeNull();
    expect(invoiceSubscriptionId({ id: 'in_x', parent: null, lines: { data: [{ parent: null }] } })).toBeNull();
  });
  it('expanded price_details.price (clover 2025-12-15+)', () => {
    expect(invoiceLinePrice(endive.lineExpanded)).toEqual({ price: 'price_pro', product: 'prod_pro' });
  });
  it('expanded invoice.subscription object', () => {
    expect(invoiceSubscriptionId({ subscription: { id: 'sub_9' } })).toBe('sub_9');
  });
});

describe('request params follow STRIPE_API_VERSION', () => {
  it('default (unset): payment_method_types and latest_invoice.payment_intent, as the extension', () => {
    delete process.env.STRIPE_API_VERSION;
    expect(paymentMethodTypesParam(['card'])).toEqual({ payment_method_types: ['card'] });
    expect(paymentMethodTypesParam(undefined)).toEqual({});
    const s = latestInvoiceSecret();
    expect(s.expand).toBe('latest_invoice.payment_intent');
    expect(s.read({ latest_invoice: { payment_intent: { client_secret: 'pi_s' } } })).toBe('pi_s');
    expect(s.read({ latest_invoice: { payment_intent: null } })).toBeNull();
  });
  it('2023-08-16 (no-cost orders): still the old params', () => {
    process.env.STRIPE_API_VERSION = '2023-08-16';
    expect(paymentMethodTypesParam(['card'])).toEqual({ payment_method_types: ['card'] });
    expect(latestInvoiceSecret().expand).toBe('latest_invoice.payment_intent');
  });
  it('2025-03-31.basil: confirmation_secret, payment_method_types still accepted', () => {
    process.env.STRIPE_API_VERSION = '2025-03-31.basil';
    expect(paymentMethodTypesParam(['card'])).toEqual({ payment_method_types: ['card'] });
    const s = latestInvoiceSecret();
    expect(s.expand).toBe('latest_invoice.confirmation_secret');
    expect(s.read({ latest_invoice: { confirmation_secret: { client_secret: 'cs_s' } } })).toBe('cs_s');
  });
  it('2026-11-18.endive: allowed_payment_method_types', () => {
    process.env.STRIPE_API_VERSION = '2026-11-18.endive';
    expect(paymentMethodTypesParam(['card', 'sepa_debit'])).toEqual({ allowed_payment_method_types: ['card', 'sepa_debit'] });
  });
});
