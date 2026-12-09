// Ports of the original __tests__/tests/customers/{createCustomer,customerDataDeleted}.test.ts
import { db, auth, createUser, waitForField, waitFor } from './helpers';

describe('createCustomer (auth onCreate, SYNC_USERS_ON_CREATE=Sync)', () => {
  test('creates customers/{uid} with a Stripe customer id', async () => {
    const user = await createUser();
    const data = await waitForField(db.collection('customers').doc(user.uid), 'stripeId');
    expect(data.stripeId).toMatch(/^cus_/);
    expect(data.email).toBe(user.email);
    expect(data.stripeLink).toContain('dashboard.stripe.com/test/customers/');
  });
});

describe('onUserDeleted (DELETE_STRIPE_CUSTOMERS=Auto delete)', () => {
  test('deleting the auth user deletes the Stripe customer and cancels active subscriptions', async () => {
    const user = await createUser();
    const ref = db.collection('customers').doc(user.uid);
    await waitForField(ref, 'stripeId');
    const sub = ref.collection('subscriptions').doc('sub_active');
    await sub.set({ status: 'active' });
    await auth.deleteUser(user.uid);
    // status only changes after stripe.customers.del() succeeded.
    const s = await waitFor(() => sub.get(), (d) => d.get('status') === 'canceled');
    expect(s.get('ended_at')).toBeDefined();
  });
});

describe('onCustomerDataDeleted', () => {
  test('deleting customers/{uid} deletes the Stripe customer and cancels subscriptions', async () => {
    const user = await createUser();
    const ref = db.collection('customers').doc(user.uid);
    await waitForField(ref, 'stripeId');
    const sub = ref.collection('subscriptions').doc('sub_trial');
    await sub.set({ status: 'trialing' });
    await ref.delete();
    await waitFor(() => sub.get(), (d) => d.get('status') === 'canceled');
  });
});
