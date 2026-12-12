import test from "node:test";
import assert from "node:assert/strict";
import { probeEvmMainnet, probeTronMainnet, getMainnetRpcHealth } from "../src/rpc-health.js";

test("RPC health uses a public read-only fallback when no endpoint is configured", async () => {
  const mockFetch = async (_url, options) => {
    const { method } = JSON.parse(options.body);
    return { ok: true, json: async () => ({ result: method === "eth_chainId" ? "0x1" : "0x1234" }) };
  };
  const result = await probeEvmMainnet("ethereum", {}, mockFetch);
  assert.equal(result.status, "healthy");
  assert.equal(result.expectedChainId, 1);
  assert.equal(result.configurationSource, "public_read_only_fallback");
  assert.equal(result.endpointHost, "ethereum-rpc.publicnode.com");
  assert.equal(result.latestBlock, 0x1234);
});

test("RPC health rejects non-HTTPS endpoints", async () => {
  const result = await probeEvmMainnet("ethereum", { ETHEREUM_MAINNET_RPC_URL: "http://localhost:8545" });
  assert.equal(result.status, "invalid_configuration");
});

test("TRON RPC health uses TronGrid by default and forwards an optional API key", async () => {
  let requestedUrl;
  let requestedHeaders;
  const mockFetch = async (url, options) => {
    requestedUrl = String(url);
    requestedHeaders = options.headers;
    return { ok: true, json: async () => ({ block_header: { raw_data: { number: 123456 } } }) };
  };
  const result = await probeTronMainnet({ TRON_MAINNET_RPC_API_KEY: "test-key" }, mockFetch);
  assert.equal(result.network, "tron");
  assert.equal(result.status, "healthy");
  assert.equal(result.configurationSource, "trongrid_default");
  assert.equal(result.endpointHost, "api.trongrid.io");
  assert.equal(result.latestBlock, 123456);
  assert.equal(requestedUrl, "https://api.trongrid.io/wallet/getnowblock");
  assert.equal(requestedHeaders["TRON-PRO-API-KEY"], "test-key");
});

test("health catalog probes public EVM fallbacks and TronGrid default", async () => {
  const chainIds = {
    "ethereum-rpc.publicnode.com": "0x1",
    "bsc-rpc.publicnode.com": "0x38",
    "polygon-bor-rpc.publicnode.com": "0x89",
    "arbitrum-one-rpc.publicnode.com": "0xa4b1",
    "base-rpc.publicnode.com": "0x2105"
  };
  const mockFetch = async (url, options) => {
    const { method } = JSON.parse(options.body);
    const chainId = chainIds[new URL(url).hostname];
    return { ok: true, json: async () => ({ result: method === "eth_chainId" ? chainId : "0x1234" }) };
  };
  const result = await getMainnetRpcHealth({}, async (url, options) => {\n    if (String(url).includes("api.trongrid.io")) return { ok: true, json: async () => ({ block_header: { raw_data: { number: 987 } } }) };\n    return mockFetch(url, options);\n  });
  assert.deepEqual(result.map(item => item.network), ["ethereum", "bsc", "polygon", "arbitrum", "base", "tron"]);
  assert.ok(result.slice(0, 5).every(item => item.status === "healthy"));
  assert.equal(result[5].status, "healthy");\n  assert.equal(result[5].configurationSource, "trongrid_default");
});

test("TRON health reports unconfigured endpoint without network access", async () => {
  const result = await probeEvmMainnet("tron", {});
  assert.equal(result.status, "unsupported");
});
