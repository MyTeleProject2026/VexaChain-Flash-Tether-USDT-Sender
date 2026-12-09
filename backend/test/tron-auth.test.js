import test from "node:test";
import assert from "node:assert/strict";
import { TronWeb, Trx } from "tronweb";
import { isValidTronAddress, recoverTronMessageAddress } from "../src/tron-auth.js";

const privateKey = "0000000000000000000000000000000000000000000000000000000000000001";
const address = TronWeb.address.fromPrivateKey(privateKey);
const message = "VexaChain TRON sign-in test\nNonce: single-use-test-nonce";

test("accepts a valid TRON base58 address", () => {
  assert.equal(isValidTronAddress(address), true);
  assert.equal(isValidTronAddress("0x1234"), false);
});
test("recovers the signer from a TIP-191 message signature", async () => {
  const signature = await Trx.signMessageV2(message, privateKey);
  assert.equal(recoverTronMessageAddress(message, signature), address);
});
test("rejects malformed TRON signatures", () => {
  assert.throws(() => recoverTronMessageAddress(message, "0x1234"), /signature/);
});
