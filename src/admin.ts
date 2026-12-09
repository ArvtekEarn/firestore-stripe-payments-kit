/*
 * firestore-stripe-payments-kit: firebase-admin 13+ removed the namespaced API
 * (admin.firestore(), admin.auth()) that the archived extension used. This shim
 * keeps the original call sites and maps them to the modular API.
 */
import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';

export const admin = {
  initializeApp: () => (getApps().length ? getApps()[0] : initializeApp()),
  firestore: () => getFirestore(),
  auth: () => getAuth(),
};
