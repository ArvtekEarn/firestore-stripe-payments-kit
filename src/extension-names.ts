/*
 * Kit addition (0.3.0), Apache-2.0.
 *
 * Deploys the kit's functions under the names the extension gave them (ext-<instance id>-<function>), without the
 * `prefix` key of firebase.json, which firebase-tools 16 rejects. The Firebase SDK joins nested export groups with "-"
 * (https://firebase.google.com/docs/functions/organize-functions), so
 *   { ext: { firestore: { stripe: { payments: { createCustomer } } } } }
 * is deployed as ext-firestore-stripe-payments-createCustomer. Works the same on firebase-tools 15 and 16.
 */
const DEFAULT_INSTANCE_ID = 'firestore-stripe-payments';
// Extension instance ids: lowercase letters, digits and dashes, from a letter to a letter or digit.
const INSTANCE_ID_RE = /^[a-z][a-z0-9-]*[a-z0-9]$/;

export function nestUnderExtensionNames(
  functions: Record<string, unknown>,
  instanceId: string = DEFAULT_INSTANCE_ID,
): Record<string, any> {
  if (typeof instanceId !== 'string' || !INSTANCE_ID_RE.test(instanceId)) {
    throw new Error(
      `"${instanceId}" is not an extension instance id (see \`firebase ext:list\`), e.g. ${DEFAULT_INSTANCE_ID}.`,
    );
  }
  // Only the deployable functions: the SDK marks them with __endpoint.
  const deployable = Object.fromEntries(
    Object.entries(functions).filter(([, fn]) => typeof fn === 'function' && (fn as any).__endpoint),
  );
  return `ext-${instanceId}`
    .split('-')
    .reduceRight<Record<string, any>>((inner, part) => ({ [part]: inner }), deployable);
}
