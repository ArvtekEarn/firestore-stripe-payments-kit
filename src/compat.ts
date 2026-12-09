/*
 * Kit addition (0.2.0), Apache-2.0.
 *
 * Reads the Stripe fields the kit needs from both object shapes:
 *  - the extension's API version 2022-11-15 (the default), and
 *  - newer versions chosen with STRIPE_API_VERSION (2025-03-31.basil and later moved several fields).
 *
 * Webhook payloads follow the API version of the *webhook endpoint* in the Stripe Dashboard, which can
 * differ from STRIPE_API_VERSION, so every reader here looks at the object's shape, not at the setting.
 *
 * Changes handled (Stripe changelog):
 *  - basil 2025-03-31: Subscription.current_period_start/end moved to items.data[].current_period_*
 *    https://docs.stripe.com/changelog/basil/2025-03-31/deprecate-subscription-current-period-start-and-end
 *  - basil: Invoice.subscription -> Invoice.parent.subscription_details.subscription
 *    https://docs.stripe.com/changelog/basil/2025-03-31/adds-new-parent-field-to-invoicing-objects
 *  - basil: Invoice.payment_intent removed -> Invoice.payments (InvoicePayment, includable)
 *    https://docs.stripe.com/changelog/basil/2025-03-31/add-support-for-multiple-partial-payments-on-invoices
 *  - basil: InvoiceLineItem.price -> InvoiceLineItem.pricing.price_details.{price,product}
 *    (price is expandable since 2025-12-15.clover)
 *  - basil: expand latest_invoice.payment_intent is gone -> latest_invoice.confirmation_secret
 *  - endive 2026-09-30: payment_method_types removed from Checkout Session, PaymentIntent and SetupIntent
 *    create -> allowed_payment_method_types
 *    https://docs.stripe.com/changelog/endive/2026-09-30/remove-payment-method-types-checkout-sessions
 */
import { apiVersionAtLeast, stripe } from './config';

export const BASIL = '2025-03-31';
export const ENDIVE = '2026-09-30';

const idOf = (v: any): string | null =>
  v == null ? null : typeof v === 'string' ? v : (v.id ?? null);

/** current_period_start/end in seconds: top-level (old) or from the first item (basil+). */
export function subscriptionPeriod(sub: any): { start: number | null; end: number | null } {
  const item = sub?.items?.data?.[0] ?? {};
  return {
    start: sub?.current_period_start ?? item.current_period_start ?? null,
    end: sub?.current_period_end ?? item.current_period_end ?? null,
  };
}

/** Subscription id of an invoice, or null for a one-off invoice. */
export function invoiceSubscriptionId(invoice: any): string | null {
  if (invoice?.subscription != null) return idOf(invoice.subscription);
  const fromParent = idOf(invoice?.parent?.subscription_details?.subscription);
  if (fromParent) return fromParent;
  for (const line of invoice?.lines?.data ?? []) {
    const s = idOf(line?.parent?.subscription_item_details?.subscription);
    if (s) return s;
  }
  return null;
}

/** Price and product ids of an invoice line item, both shapes. */
export function invoiceLinePrice(line: any): { price: string | null; product: string | null } {
  if (line?.price) {
    return { price: idOf(line.price), product: idOf(line.price.product) };
  }
  const d = line?.pricing?.price_details;
  if (d) {
    const price = idOf(d.price);
    const product = idOf(d.product) ?? (typeof d.price === 'object' ? idOf(d.price?.product) : null);
    return { price, product };
  }
  return { price: null, product: null };
}

function pickPaymentIntent(payments: any[]): string | null {
  const pis = payments.filter((p) => p?.payment?.type === 'payment_intent' && p.payment.payment_intent);
  const chosen = pis.find((p) => p.status === 'paid') ?? pis.find((p) => p.is_default) ?? pis[0];
  return chosen ? idOf(chosen.payment.payment_intent) : null;
}

/**
 * The PaymentIntent id of an invoice, or null when it has none (e.g. a 0-amount invoice).
 * Old shape: invoice.payment_intent. basil+: invoice.payments, which webhook payloads don't include,
 * so it is fetched once (invoices.retrieve with expand payments).
 */
export async function invoicePaymentIntentId(invoice: any): Promise<string | null> {
  if (invoice && 'payment_intent' in invoice) return idOf(invoice.payment_intent);
  if (Array.isArray(invoice?.payments?.data)) return pickPaymentIntent(invoice.payments.data);
  if (!invoice?.id || invoice.amount_due === 0) return null;
  try {
    const full: any = await stripe.invoices.retrieve(invoice.id, { expand: ['payments'] } as any);
    return pickPaymentIntent(full?.payments?.data ?? []);
  } catch {
    return null;
  }
}

/**
 * payment_method_types the app wrote in the checkout_sessions doc, as the API version wants it:
 * endive+ rejects payment_method_types on create and takes allowed_payment_method_types instead.
 */
export function paymentMethodTypesParam(types: string[] | undefined | null): Record<string, string[]> {
  if (!types) return {};
  return apiVersionAtLeast(ENDIVE)
    ? { allowed_payment_method_types: types }
    : { payment_method_types: types };
}

/** Expand path and reader for the client secret of a mobile subscription's first invoice. */
export function latestInvoiceSecret(): { expand: string; read: (sub: any) => string | null } {
  return apiVersionAtLeast(BASIL)
    ? {
        expand: 'latest_invoice.confirmation_secret',
        read: (sub) => sub?.latest_invoice?.confirmation_secret?.client_secret ?? null,
      }
    : {
        expand: 'latest_invoice.payment_intent',
        read: (sub) => sub?.latest_invoice?.payment_intent?.client_secret ?? null,
      };
}
