import test from "node:test";
import assert from "node:assert/strict";
import { normalizeProviderConfig, providerConfigPublicView } from "../src/authorized-credit-provider-config.js";

const valid = {
  providerId: "institution-credit",
  displayName: "Institution Credit Facility",
  integrationType: "institutional_facility",
  apiBaseUrl: "https://api.example-institution.test/v1",
  secretEnvVar: "INSTITUTION_CREDIT_API_KEY",
  supportedNetworks: ["ethereum", "tron"],
  enabled: true
};

test("normalizes a valid server-side provider configuration", () => {
  const result = normalizeProviderConfig(valid);
  assert.equal(result.providerId, "institution-credit");
  assert.deepEqual(result.supportedNetworks, ["ethereum", "tron"]);
  assert.equal(result.enabled, true);
  assert.equal(result.secretEnvVar, "INSTITUTION_CREDIT_API_KEY");
  const trailingSlash = normalizeProviderConfig({ ...valid, apiBaseUrl: "https://api.example-institution.test/v1/" });
  assert.equal(trailingSlash.apiBaseUrl, "https://api.example-institution.test/v1");
});

test("rejects non-HTTPS provider endpoints", () => {
  assert.throws(() => normalizeProviderConfig({ ...valid, apiBaseUrl: "http://api.example.test" }), /HTTPS/);
});

test("rejects URLs containing embedded credentials", () => {
  assert.throws(() => normalizeProviderConfig({ ...valid, apiBaseUrl: "https://user:pass@example.test/api" }), /credentials/);
});

test("rejects unsupported networks and duplicate network entries", () => {
  assert.throws(() => normalizeProviderConfig({ ...valid, supportedNetworks: ["solana"] }), /supported network/);
  assert.throws(() => normalizeProviderConfig({ ...valid, supportedNetworks: ["tron", "tron"] }), /supported network/);
});

test("rejects arbitrary secret values; accepts only an environment variable reference", () => {
  assert.throws(() => normalizeProviderConfig({ ...valid, secretEnvVar: "actual-secret-value" }), /environment-variable/);
});

test("public provider view never exposes the secret environment variable name or value", () => {
  process.env.INSTITUTION_CREDIT_API_KEY = "test-secret-value";
  const view = providerConfigPublicView({
    provider_id: valid.providerId,
    display_name: valid.displayName,
    integration_type: valid.integrationType,
    api_base_url: valid.apiBaseUrl,
    secret_env_var: valid.secretEnvVar,
    supported_networks: valid.supportedNetworks,
    enabled: true,
    updated_at: "2026-12-12T00:00:00.000Z"
  });
  assert.equal(view.secretConfigured, true);
  assert.equal(view.connectionStatus, "configured_not_verified");
  assert.equal(JSON.stringify(view).includes("test-secret-value"), false);
  assert.equal(JSON.stringify(view).includes("INSTITUTION_CREDIT_API_KEY"), false);
  delete process.env.INSTITUTION_CREDIT_API_KEY;
});

test("provider metadata cannot claim verified or credited status", () => {
  const view = providerConfigPublicView({
    provider_id: valid.providerId,
    display_name: valid.displayName,
    integration_type: valid.integrationType,
    api_base_url: valid.apiBaseUrl,
    secret_env_var: null,
    supported_networks: valid.supportedNetworks,
    enabled: true,
    updated_at: null
  });
  assert.equal(view.connectionStatus, "not_connected");
  assert.equal(Object.hasOwn(view, "credited"), false);
});
