import test from "node:test";
import assert from "node:assert/strict";
import { probeEvmMainnet, probeTronMainnet, getMainnetRpcHealth } from "../src/rpc-health.js";

test("RPC health reports unconfigured endpoints without making network calls", async () => {
  const result = await probeEvmMainnet("ethereum", {});
  assert.equal(result.status, "not_configured");
  assert.equal(result.expectedChainId, 1);
});

test("RPC health rejects non-HTTPS endpoints", async () => {
  const result = await probeEvmMainnet("ethereum", { ETHEREUM_MAINNET_RPC_URL: "http://localhost:8545" });
  assert.equal(result.status, "invalid_configuration");
});

test("TRON RPC health reports a missing Mainnet endpoint without network access", async () => {
  const result = await probeTronMainnet({});
  assert.equal(result.network, "tron");
  assert.equal(result.status, "not_configured");
});

test("health catalog reports all configured EVM mainnets", async () => {
  const result = await getMainnetRpcHealth({});
  assert.deepEqual(result.map(item => item.network), ["ethereum", "bsc", "polygon", "arbitrum", "base", "tron"]);
  assert.ok(result.every(item => item.status === "not_configured"));
});

test("TRON health reports unconfigured endpoint without network access", async () => {
  const result = await probeEvmMainnet("tron", {});
  assert.equal(result.status, "unsupported");
});
