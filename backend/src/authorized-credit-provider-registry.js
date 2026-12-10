/**
 * Runtime registry for institution-authorized external credit providers.
 *
 * Only server-side adapters explicitly registered by the operator can be
 * invoked. No generic blockchain or exchange endpoint is treated as a credit
 * provider. Provider adapters must call the institution's documented API and
 * return a verifiable provider reference.
 */
const providers = new Map();

function validateAdapter(adapter) {
  if (!adapter || typeof adapter !== "object") throw new TypeError("Provider adapter is required.");
  for (const method of ["authorizeCredit", "getCreditStatus"]) {
    if (typeof adapter[method] !== "function") {
      throw new TypeError(`Provider adapter must implement ${method}().`);
    }
  }
}

export function registerAuthorizedCreditProvider(providerId, adapter) {
  if (typeof providerId !== "string" || !/^[a-z0-9][a-z0-9._-]{1,63}$/.test(providerId)) {
    throw new TypeError("Provider ID must be a lowercase server-configured identifier.");
  }
  validateAdapter(adapter);
  if (providers.has(providerId)) throw new Error("Provider is already registered.");
  providers.set(providerId, Object.freeze(adapter));
  return providerId;
}

export function getAuthorizedCreditProvider(providerId) {
  return providers.get(providerId) ?? null;
}

export async function requestAuthorizedCredit(providerId, request) {
  const adapter = getAuthorizedCreditProvider(providerId);
  if (!adapter) throw new Error("No authorized credit provider is configured for this provider ID.");
  const result = await adapter.authorizeCredit(Object.freeze({ ...request }));
  if (!result || typeof result !== "object" || Array.isArray(result)) {
    throw new Error("Provider returned an invalid authorization response.");
  }
  if (result.providerId !== providerId || typeof result.providerReference !== "string" || !result.providerReference.trim()) {
    throw new Error("Provider response is missing a matching provider identity or reference.");
  }
  if (!["authorized", "rejected", "pending"].includes(result.status)) {
    throw new Error("Provider response has an unsupported authorization status.");
  }
  return Object.freeze({ ...result });
}

export async function getAuthorizedCreditStatus(providerId, providerReference) {
  const adapter = getAuthorizedCreditProvider(providerId);
  if (!adapter) throw new Error("No authorized credit provider is configured for this provider ID.");
  if (typeof providerReference !== "string" || !providerReference.trim() || providerReference.length > 200) {
    throw new TypeError("A valid provider reference is required.");
  }
  const result = await adapter.getCreditStatus(providerReference);
  if (!result || typeof result !== "object" || result.providerId !== providerId ||
      result.providerReference !== providerReference ||
      !["authorized", "credited", "rejected", "expired", "reversed", "pending"].includes(result.status)) {
    throw new Error("Provider status response failed identity or state validation.");
  }
  if (result.status === "credited" && result.providerConfirmed !== true) {
    throw new Error("Provider did not independently confirm the credit.");
  }
  return Object.freeze({ ...result });
}
