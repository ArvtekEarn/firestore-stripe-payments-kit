/*
 * Copyright 2020 Stripe, Inc.
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *    https://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import { getEventarc } from 'firebase-admin/eventarc';
import Stripe from 'stripe';

export interface ExtensionConfig {
  stripeSecretKey: string;
  stripeWebhookSecret?: string;
  productsCollectionPath: string;
  customersCollectionPath: string;
  stripeConfigCollectionPath?: string;
  syncUsersOnCreate: boolean;
  autoDeleteUsers: boolean;
  minCheckoutInstances: number;
}

/**
 * Kit change: the extension read its settings once at import time. A kit reads
 * them from the instance's .env (loaded by the Firebase CLI) and from Secret
 * Manager at runtime, so every value is read lazily, with the extension's
 * defaults when a setting is missing.
 */
export const SECRET_NAMES = ['STRIPE_API_KEY', 'STRIPE_WEBHOOK_SECRET'];

export function configFromEnv(env: NodeJS.ProcessEnv = process.env): ExtensionConfig {
  const min = Number(env.CREATE_CHECKOUT_SESSION_MIN_INSTANCES);
  return {
    stripeSecretKey: env.STRIPE_API_KEY as string,
    stripeWebhookSecret: env.STRIPE_WEBHOOK_SECRET,
    productsCollectionPath: env.PRODUCTS_COLLECTION || 'products',
    customersCollectionPath: env.CUSTOMERS_COLLECTION || 'customers',
    stripeConfigCollectionPath: env.STRIPE_CONFIG_COLLECTION || undefined,
    syncUsersOnCreate: env.SYNC_USERS_ON_CREATE === 'Sync',
    autoDeleteUsers: env.DELETE_STRIPE_CUSTOMERS === 'Auto delete',
    // The extension's `Number(x) ?? 0` never fell back (NaN is not nullish).
    minCheckoutInstances: Number.isFinite(min) && min > 0 ? Math.floor(min) : 0,
  };
}

const config = new Proxy({} as ExtensionConfig, {
  get: (_t, key: string) => (configFromEnv() as any)[key],
});

/** The extension's API version. Firestore docs keep the extension's shape with it. */
export const PINNED_API_VERSION = '2022-11-15';
/** Kept for code that imported it: the default version, not necessarily the one in use. */
export const apiVersion = PINNED_API_VERSION;

const API_VERSION_RE = /^\d{4}-\d{2}-\d{2}(\.[a-z]+)?$/;

/**
 * Kit addition (0.2.0): opt-in STRIPE_API_VERSION in the codebase .env, e.g. 2026-11-18.endive.
 * Unset or empty: the extension's 2022-11-15, so nothing changes for existing installs.
 */
export function stripeApiVersion(env: NodeJS.ProcessEnv = process.env): string {
  const v = (env.STRIPE_API_VERSION || '').trim();
  if (!v) return PINNED_API_VERSION;
  if (!API_VERSION_RE.test(v)) {
    throw new Error(
      `STRIPE_API_VERSION "${v}" is not a Stripe API version (expected e.g. 2026-11-18.endive or 2023-08-16).`,
    );
  }
  if (v.slice(0, 10) < PINNED_API_VERSION) {
    throw new Error(
      `STRIPE_API_VERSION "${v}" is older than ${PINNED_API_VERSION}, the oldest version this kit supports.`,
    );
  }
  return v;
}

/** True when the configured API version is `date` (YYYY-MM-DD) or newer. */
export function apiVersionAtLeast(date: string, env: NodeJS.ProcessEnv = process.env): boolean {
  return stripeApiVersion(env).slice(0, 10) >= date;
}

export function stripeHostOverride(env: NodeJS.ProcessEnv = process.env) {
  if (!env.STRIPE_API_HOST) return {};
  return {
    host: env.STRIPE_API_HOST,
    port: env.STRIPE_API_PORT ? Number(env.STRIPE_API_PORT) : undefined,
    protocol: (env.STRIPE_API_PROTOCOL || 'https') as 'http' | 'https',
  };
}

// eslint-disable-next-line @typescript-eslint/no-var-requires
const KIT_VERSION: string = require('../package.json').version;

let stripeClient: Stripe | undefined;
export function getStripe(): Stripe {
  if (!stripeClient) {
    const key = process.env.STRIPE_API_KEY;
    if (!key) throw new Error('STRIPE_API_KEY is not set (Secret Manager secret for this kit).');
    stripeClient = new Stripe(key, {
      // The extension's version unless STRIPE_API_VERSION opts in to a newer one.
      apiVersion: stripeApiVersion() as any,
      // Register as a Stripe plugin: https://stripe.com/docs/building-plugins#setappinfo
      appInfo: { name: 'firestore-stripe-payments-kit', version: KIT_VERSION },
      // Kit addition, for tests only: point the client at stripe-mock
      // (STRIPE_API_HOST=localhost STRIPE_API_PORT=12111 STRIPE_API_PROTOCOL=http).
      ...stripeHostOverride(),
    });
  }
  return stripeClient;
}

/** Tests only: drop the cached client so the next call reads the env again. */
export function resetStripeClient() {
  stripeClient = undefined;
}

/** Same name as the extension's export, created on first use. */
export const stripe = new Proxy({} as Stripe, {
  get: (_t, key: string) => (getStripe() as any)[key],
});

export const getEventChannel = () => {
  return (
    process.env.EVENTARC_CHANNEL &&
    getEventarc().channel(process.env.EVENTARC_CHANNEL, {
      allowedEventTypes: process.env.EXT_SELECTED_EVENTS,
    })
  );
};

export default config;
