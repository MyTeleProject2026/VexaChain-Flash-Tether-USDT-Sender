import test from "node:test";
import assert from "node:assert/strict";
import { Interface, keccak256, toUtf8Bytes } from "ethers";
import { REGISTRY_ABI, verifyRegistryAnchor } from "../src/registry-receipt.js";

const iface = new Interface(REGISTRY_ABI);
const creator = "0x000000000000000000000000000000000000dEaD";
const registry = "0x000000000000000000000000000000000000bEEF";
const recordHash = keccak256(toUtf8Bytes("vexa-test-record"));
const txHash = keccak256(toUtf8Bytes("vexa-test-transaction"));
const createdAt = 1_800_000_000n;
const expiresAt = createdAt + 86_400n;
const duration = 86400;
const data = iface.encodeFunctionData("anchorRecord", [recordHash, duration]);
const event = iface.encodeEventLog(iface.getEvent("RecordAnchored"), [recordHash, creator, createdAt, expiresAt]);
const log = { address: registry, topics: event.topics, data: event.data, index: 0, transactionIndex: 0, blockNumber: 100, transactionHash: txHash, blockHash: keccak256(toUtf8Bytes("block")), removed: false };

function makeProvider(overrides = {}) {
  return {
    getNetwork: async () => ({ chainId: 1n }),
    getTransaction: async () => ({ to: registry, from: creator, data, value: 0n, chainId: 1n }),
    getTransactionReceipt: async () => ({ to: registry, from: creator, status: 1, blockNumber: 100, logs: [log] }),
    getBlockNumber: async () => 102,
    ...overrides
  };
}
const common = {
  provider: makeProvider(),
  contractAddress: registry,
  expectedCreator: creator,
  expectedRecordHash: recordHash,
  expectedDurationSeconds: duration,
  transactionHash: txHash,
  readAnchor: async () => ({ creator, createdAt, expiresAt })
};

test("accepts a confirmed Mainnet anchor matching the Neon record", async () => {
  const result = await verifyRegistryAnchor(common);
  assert.equal(result.confirmations, 3);
  assert.equal(result.expiresAt, Number(expiresAt));
});

test("rejects non-Mainnet provider", async () => {
  await assert.rejects(
    verifyRegistryAnchor({ ...common, provider: makeProvider({ getNetwork: async () => ({ chainId: 11155111n }) }) }),
    /Ethereum Mainnet/
  );
});

test("rejects failed receipts", async () => {
  await assert.rejects(
    verifyRegistryAnchor({ ...common, provider: makeProvider({ getTransactionReceipt: async () => ({ to: registry, from: creator, status: 0, blockNumber: 100, logs: [] }) }) }),
    /transaction failed/
  );
});

test("rejects wrong transaction sender", async () => {
  await assert.rejects(
    verifyRegistryAnchor({ ...common, provider: makeProvider({ getTransaction: async () => ({ to: registry, from: "0x0000000000000000000000000000000000000001", data, value: 0n, chainId: 1n }) }) }),
    /signer does not match/
  );
});

test("rejects wrong contract destination", async () => {
  await assert.rejects(
    verifyRegistryAnchor({ ...common, provider: makeProvider({ getTransaction: async () => ({ to: creator, from: creator, data, value: 0n, chainId: 1n }) }) }),
    /destination/
  );
});

test("rejects too few confirmations", async () => {
  await assert.rejects(
    verifyRegistryAnchor({ ...common, provider: makeProvider({ getBlockNumber: async () => 101 }) }),
    /confirmations/
  );
});

test("rejects mismatched on-chain expiry", async () => {
  await assert.rejects(
    verifyRegistryAnchor({ ...common, readAnchor: async () => ({ creator, createdAt, expiresAt: expiresAt + 1n }) }),
    /expiry/
  );
});
