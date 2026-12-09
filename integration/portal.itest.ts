// Port of the original portalLinks/createPortalLink.test.ts, called over HTTP as the client SDK does.
import { db, createUser, waitForField, idToken, FUNCTIONS } from './helpers';

async function call(token: string | null, data: any) {
  const r = await fetch(`${FUNCTIONS}-createPortalLink`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ data }),
  });
  return r.json() as Promise<any>;
}

describe('createPortalLink (callable)', () => {
  test('returns a billing portal session for the signed-in user', async () => {
    const user = await createUser('secret123');
    const ref = db.collection('customers').doc(user.uid);
    await waitForField(ref, 'stripeId');
    const res = await call(await idToken(user.email!, 'secret123'), { returnUrl: 'http://test.com' });
    expect(res.error).toBeUndefined();
    expect(res.result.object).toBe('billing_portal.session');
    expect(res.result.url).toBeDefined();
  });

  test('rejects an unauthenticated call', async () => {
    const res = await call(null, { returnUrl: 'http://test.com' });
    expect(res.error.status).toBe('UNAUTHENTICATED');
  });
});
