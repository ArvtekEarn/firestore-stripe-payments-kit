import { stripeApiVersion, apiVersionAtLeast, PINNED_API_VERSION, getStripe, resetStripeClient } from '../src/config';

describe('STRIPE_API_VERSION (opt-in)', () => {
  it('defaults to the extension version when unset or empty', () => {
    expect(stripeApiVersion({})).toBe('2022-11-15');
    expect(stripeApiVersion({ STRIPE_API_VERSION: '' })).toBe(PINNED_API_VERSION);
    expect(stripeApiVersion({ STRIPE_API_VERSION: '  ' })).toBe(PINNED_API_VERSION);
  });
  it('accepts dated and named versions', () => {
    expect(stripeApiVersion({ STRIPE_API_VERSION: '2023-08-16' })).toBe('2023-08-16');
    expect(stripeApiVersion({ STRIPE_API_VERSION: ' 2026-11-18.endive ' })).toBe('2026-11-18.endive');
  });
  it('rejects typos and versions older than the extension', () => {
    expect(() => stripeApiVersion({ STRIPE_API_VERSION: 'latest' })).toThrow(/not a Stripe API version/);
    expect(() => stripeApiVersion({ STRIPE_API_VERSION: '2026-11-18endive' })).toThrow(/not a Stripe API version/);
    expect(() => stripeApiVersion({ STRIPE_API_VERSION: '2020-08-27' })).toThrow(/older than 2022-11-15/);
  });
  it('compares by date', () => {
    expect(apiVersionAtLeast('2025-03-31', {})).toBe(false);
    expect(apiVersionAtLeast('2025-03-31', { STRIPE_API_VERSION: '2025-03-31.basil' })).toBe(true);
    expect(apiVersionAtLeast('2026-09-30', { STRIPE_API_VERSION: '2025-11-17.clover' })).toBe(false);
  });
  it('the Stripe client sends the configured version (Stripe-Version header)', () => {
    const env = { ...process.env };
    try {
      process.env.STRIPE_API_KEY = 'sk_test_x';
      delete process.env.STRIPE_API_VERSION;
      resetStripeClient();
      expect((getStripe() as any).getApiField('version')).toBe('2022-11-15');
      process.env.STRIPE_API_VERSION = '2026-11-18.endive';
      resetStripeClient();
      expect((getStripe() as any).getApiField('version')).toBe('2026-11-18.endive');
      expect((getStripe() as any)._appInfo?.version ?? (getStripe() as any).getAppInfoAsString?.()).toContain(require('../package.json').version);
    } finally {
      process.env = env;
      resetStripeClient();
    }
  });
});
