import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, DocumentReference } from 'firebase-admin/firestore';
import Stripe from 'stripe';

export const PROJECT = 'demo-kit';
// Deployed as in the README, so names (and URLs) are the extension's.
export const FUNCTIONS = `http://127.0.0.1:5001/${PROJECT}/us-central1/ext-${process.env.INSTANCE_ID || 'firestore-stripe-payments'}`;
export const WEBHOOK_SECRET = 'whsec_integration';

if (!getApps().length) initializeApp({ projectId: PROJECT });
export const db = getFirestore();
export const auth = getAuth();

// The API version under test: unset = the kit's default (the extension's 2022-11-15).
export const API_VERSION = process.env.STRIPE_API_VERSION || '2022-11-15';
export const NEW_SHAPES = API_VERSION.slice(0, 10) >= '2025-03-31';
const MOCK_PORT = Number(process.env.STRIPE_MOCK_PORT || 12111);

// Same client config as the kit, pointed at stripe-mock.
export const stripe = new Stripe('sk_test_stripemock', {
  apiVersion: API_VERSION as any,
  host: 'localhost',
  port: MOCK_PORT,
  protocol: 'http',
});

let n = 0;
export async function createUser(password?: string) {
  const email = `user${Date.now()}-${n++}@example.com`;
  return auth.createUser({ email, password });
}

/** Poll until `check` returns a truthy value (functions run asynchronously in the emulator). */
export async function waitFor<T>(
  get: () => Promise<T>,
  check: (v: T) => boolean,
  ms = 20000,
): Promise<T> {
  const end = Date.now() + ms;
  let last: T;
  do {
    last = await get();
    if (check(last)) return last;
    await new Promise((r) => setTimeout(r, 250));
  } while (Date.now() < end);
  throw new Error(`timed out; last value: ${JSON.stringify(last!)}`);
}

export const waitForField = (ref: DocumentReference, field: string) =>
  waitFor(() => ref.get(), (s) => s.exists && s.get(field) !== undefined).then((s) => s.data()!);

/** Send a Stripe event the way Stripe does: JSON body + `Stripe-Signature` header. */
export async function sendWebhook(type: string, object: any, secret = WEBHOOK_SECRET) {
  const payload = JSON.stringify({
    id: `evt_${Date.now()}${n++}`,
    object: 'event',
    api_version: API_VERSION,
    created: Math.floor(Date.now() / 1000),
    type,
    data: { object },
    livemode: false,
  });
  const header = stripe.webhooks.generateTestHeaderString({ payload, secret });
  const res = await fetch(`${FUNCTIONS}-handleWebhookEvents`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'stripe-signature': header },
    body: payload,
  });
  return { status: res.status, body: await res.text() };
}

/** ID token from the Auth emulator, to call callable functions as a signed-in user. */
export async function idToken(email: string, password: string) {
  const r = await fetch(
    'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo',
    { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password, returnSecureToken: true }) },
  );
  return ((await r.json()) as any).idToken as string;
}

/** Requests the kit sent to Stripe (recorded by mock-proxy.js), newest last. */
export async function stripeRequests(pathPrefix: string) {
  const r = await fetch(`http://127.0.0.1:${MOCK_PORT}/__kit/requests`);
  const all = (await r.json()) as { method: string; path: string; version: string | null; body: string }[];
  return all.filter((q) => q.path.startsWith(pathPrefix));
}
