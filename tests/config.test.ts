import { configFromEnv, getStripe } from '../src/config';

describe('configFromEnv (kit settings)', () => {
  it('uses the extension defaults when settings are missing', () => {
    const c = configFromEnv({});
    expect(c.productsCollectionPath).toBe('products');
    expect(c.customersCollectionPath).toBe('customers');
    expect(c.stripeConfigCollectionPath).toBeUndefined();
    expect(c.syncUsersOnCreate).toBe(false);
    expect(c.autoDeleteUsers).toBe(false);
    expect(c.minCheckoutInstances).toBe(0);
  });

  it('reads the same .env names and values as the extension', () => {
    const c = configFromEnv({
      STRIPE_API_KEY: 'rk_test_x',
      STRIPE_WEBHOOK_SECRET: 'whsec_x',
      PRODUCTS_COLLECTION: 'plans',
      CUSTOMERS_COLLECTION: 'users',
      STRIPE_CONFIG_COLLECTION: 'stripe_cfg',
      SYNC_USERS_ON_CREATE: 'Sync',
      DELETE_STRIPE_CUSTOMERS: 'Auto delete',
      CREATE_CHECKOUT_SESSION_MIN_INSTANCES: '2',
    });
    expect(c).toEqual({
      stripeSecretKey: 'rk_test_x',
      stripeWebhookSecret: 'whsec_x',
      productsCollectionPath: 'plans',
      customersCollectionPath: 'users',
      stripeConfigCollectionPath: 'stripe_cfg',
      syncUsersOnCreate: true,
      autoDeleteUsers: true,
      minCheckoutInstances: 2,
    });
  });

  it('fixes the extension bug where a bad min-instances value became NaN', () => {
    expect(configFromEnv({ CREATE_CHECKOUT_SESSION_MIN_INSTANCES: 'abc' }).minCheckoutInstances).toBe(0);
    expect(configFromEnv({ CREATE_CHECKOUT_SESSION_MIN_INSTANCES: '-1' }).minCheckoutInstances).toBe(0);
  });

  it('only the literal option labels switch the flags on', () => {
    expect(configFromEnv({ SYNC_USERS_ON_CREATE: 'true' }).syncUsersOnCreate).toBe(false);
    expect(configFromEnv({ DELETE_STRIPE_CUSTOMERS: 'Do not delete' }).autoDeleteUsers).toBe(false);
  });

  it('creates the Stripe client lazily and fails clearly without a key', () => {
    const saved = process.env.STRIPE_API_KEY;
    delete process.env.STRIPE_API_KEY;
    expect(() => getStripe()).toThrow(/STRIPE_API_KEY is not set/);
    process.env.STRIPE_API_KEY = 'sk_test_123';
    expect(getStripe()).toBe(getStripe());
    if (saved === undefined) delete process.env.STRIPE_API_KEY; else process.env.STRIPE_API_KEY = saved;
  });
});

describe('stripeHostOverride (tests only)', () => {
  const { stripeHostOverride } = require('../src/config');
  test('empty unless STRIPE_API_HOST is set', () => {
    expect(stripeHostOverride({})).toEqual({});
  });
  test('points the client at stripe-mock', () => {
    expect(stripeHostOverride({ STRIPE_API_HOST: 'localhost', STRIPE_API_PORT: '12111', STRIPE_API_PROTOCOL: 'http' }))
      .toEqual({ host: 'localhost', port: 12111, protocol: 'http' });
  });
});
