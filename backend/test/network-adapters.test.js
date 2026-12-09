import test from "node:test";
import assert from "node:assert/strict";
import { getNetworkConfig, validateRecipientAddress, publicNetworkCapabilities } from "../src/network-adapters.js";

test("catalog exposes the six configured mainnet families", () => {
  assert.deepEqual(
    ["ethereum", "bsc", "tron", "polygon", "arbitrum", "base"].map(id => getNetworkConfig(id)?.id),
    ["ethereum", "bsc", "tron", "polygon", "arbitrum", "base"]
  );
  assert.equal(getNetworkConfig("unknown"), null);
});

test("EVM addresses are checksum-normalized", () => {
  const result = validateRecipientAddress("ethereum", "0x52908400098527886E0F7030069857D2E4169EE7");
  assert.equal(result.valid, true);
  assert.equal(result.validation, "checksum");
  assert.equal(result.normalized, "0x52908400098527886E0F7030069857D2E4169EE7");
});

test("invalid EVM and TRON address formats are rejected", () => {
  assert.equal(validateRecipientAddress("base", "not-an-address").valid, false);
  assert.equal(validateRecipientAddress("tron", "not-a-tron-address").valid, false);
});

test("TRON addresses require valid Base58Check checksum and network prefix", () => {
  const valid = validateRecipientAddress("tron", "TXLAQ63Xg1NAzckPwKHvzw7CSEmLMEqcdj");
  assert.equal(valid.valid, true);
  assert.equal(valid.validation, "base58check");
  assert.equal(validateRecipientAddress("tron", "TTWTMq3jRedLJ8paJLCKvFTgkteSNdSiEy").valid, false);
  assert.equal(validateRecipientAddress("tron", "1111111111111111111111111111111111").valid, false);
});

test("network capability metadata never claims transaction settlement", () => {
  for (const network of publicNetworkCapabilities()) {
    assert.equal(network.transactionSubmission, false);
    assert.equal(network.tokenSettlement, false);
    assert.equal(network.recipientBalanceEffect, "none");
  }
});
