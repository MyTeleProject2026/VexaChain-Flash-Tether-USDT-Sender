/**
 * Authorized external-credit provider boundary.
 *
 * This module does not mint tokens, submit blockchain transfers, or write to
 * exchange ledgers. Concrete providers must be separately approved by the
 * recipient institution and implement its documented API and authentication.
 */
export const CREDIT_STATES = Object.freeze([
  "requested",
  "authorized",
  "credited",
  "rejected",
  "expired",
  "reversed"
]);

const AMOUNT_RE = /^(?=.*[1-9])\d{1,30}(?:\.\d{1,18})?$/;

export function normalizeCreditRequest(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new TypeError("Credit request must be an object.");
  }
  const { providerId, recipientId, asset, network, amount, expiresAt, idempotencyKey } = input;
  for (const [field, value] of Object.entries({ providerId, recipientId, asset, network, idempotencyKey })) {
    if (typeof value !== "string" || !value.trim() || value.length > 160) {
      throw new TypeError(`${field} must be a non-empty string of at most 160 characters.`);
    }
  }
  if (asset !== "USDT") throw new TypeError("Only the explicitly selected USDT asset is supported.");
  if (typeof amount !== "string" || !AMOUNT_RE.test(amount)) {
    throw new TypeError("Amount must be a positive decimal string.");
  }
  const expiry = new Date(expiresAt);
  if (!Number.isFinite(expiry.getTime()) || expiry.getTime() <= Date.now()) {
    throw new TypeError("Credit expiry must be a future timestamp.");
  }
  return Object.freeze({
    providerId: providerId.trim(),
    recipientId: recipientId.trim(),
    asset,
    network: network.trim().toLowerCase(),
    amount,
    expiresAt: expiry.toISOString(),
    idempotencyKey: idempotencyKey.trim()
  });
}

/**
 * Accept only a response returned by a configured, authorized provider
 * adapter. "credited" must be provider-confirmed, never inferred from request
 * acceptance or a client-submitted transaction hash.
 */
export function normalizeProviderResult(result, expected) {
  if (!result || typeof result !== "object" || Array.isArray(result)) {
    throw new TypeError("Provider result must be an object.");
  }
  const { providerId, providerReference, status, asset, network, amount, recipientId, expiresAt } = result;
  if (providerId !== expected.providerId) throw new Error("Provider identity mismatch.");
  if (typeof providerReference !== "string" || !providerReference.trim() || providerReference.length > 200) {
    throw new TypeError("Provider reference is required.");
  }
  if (!CREDIT_STATES.includes(status)) throw new TypeError("Unsupported provider credit status.");
  if (asset !== expected.asset || network !== expected.network || amount !== expected.amount || recipientId !== expected.recipientId) {
    throw new Error("Provider result does not match the authorized request.");
  }
  const expiry = new Date(expiresAt);
  if (!Number.isFinite(expiry.getTime()) || expiry.toISOString() !== expected.expiresAt) {
    throw new Error("Provider expiry does not match the authorized request.");
  }
  if (status === "credited" && result.providerConfirmed !== true) {
    throw new Error("A credit cannot be marked credited without provider confirmation.");
  }
  return Object.freeze({
    providerId,
    providerReference: providerReference.trim(),
    status,
    asset,
    network,
    amount,
    recipientId,
    expiresAt: expiry.toISOString(),
    providerConfirmed: status === "credited"
  });
}
