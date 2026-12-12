/**
 * Validates administrator-managed metadata for institution-authorized credit
 * integrations. Credentials remain in server-side secret storage and are
 * never accepted from or returned to browser clients.
 */
export const PROVIDER_NETWORKS = Object.freeze(["ethereum", "bsc", "tron", "polygon", "arbitrum", "base"]);
export const PROVIDER_INTEGRATION_TYPES = Object.freeze(["documented_api", "exchange_credit_api", "institutional_facility"]);

export function normalizeProviderConfig(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new TypeError("Provider configuration must be an object.");
  const providerId = typeof input.providerId === "string" ? input.providerId.trim().toLowerCase() : "";
  if (!/^[a-z0-9][a-z0-9._-]{1,63}$/.test(providerId)) throw new TypeError("Provider ID must be 2–64 lowercase letters, digits, dots, underscores or hyphens.");
  const displayName = typeof input.displayName === "string" ? input.displayName.trim() : "";
  if (!displayName || displayName.length > 120) throw new TypeError("Provider display name is required and must be at most 120 characters.");
  const integrationType = input.integrationType;
  if (!PROVIDER_INTEGRATION_TYPES.includes(integrationType)) throw new TypeError("Unsupported provider integration type.");
  let apiBaseUrl = null;
  if (input.apiBaseUrl) {
    let url;
    try { url = new URL(input.apiBaseUrl); } catch { throw new TypeError("Provider API URL must be a valid HTTPS URL."); }
    if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) throw new TypeError("Provider API URL must use HTTPS and cannot contain credentials, query parameters or fragments.");
    apiBaseUrl = url.toString().replace(/\\/$/, "");
  }
  const secretEnvVar = typeof input.secretEnvVar === "string" ? input.secretEnvVar.trim() : "";
  if (secretEnvVar && !/^[A-Z][A-Z0-9_]{2,127}$/.test(secretEnvVar)) throw new TypeError("Secret environment variable must be an uppercase environment-variable name.");
  const networks = input.supportedNetworks;
  if (!Array.isArray(networks) || networks.length < 1 || networks.some(n => !PROVIDER_NETWORKS.includes(n)) || new Set(networks).size !== networks.length) throw new TypeError("Select at least one unique supported network.");
  return Object.freeze({ providerId, displayName, integrationType, apiBaseUrl, secretEnvVar: secretEnvVar || null, supportedNetworks: [...networks], enabled: input.enabled === true });
}

export function providerConfigPublicView(row) {
  return Object.freeze({
    providerId: row.provider_id,
    displayName: row.display_name,
    integrationType: row.integration_type,
    apiBaseUrl: row.api_base_url,
    secretConfigured: Boolean(row.secret_env_var && process.env[row.secret_env_var]),
    secretEnvVarConfigured: Boolean(row.secret_env_var),
    supportedNetworks: row.supported_networks,
    enabled: row.enabled,
    connectionStatus: row.enabled && row.secret_env_var && process.env[row.secret_env_var] ? "configured_not_verified" : "not_connected",
    updatedAt: row.updated_at
  });
}
