import test from "node:test";
import assert from "node:assert/strict";
import { encodeTronAddressParameter, decodeTronUint256Result } from "../src/tron-usdt-balance.js";

test("encodes a valid TRON address as a 32-byte ABI address parameter", () => {
  const encoded = encodeTronAddressParameter("TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t");
  assert.match(encoded, /^[0-9a-f]{64}$/);
  assert.equal(encoded.length, 64);
  assert.equal(encoded.slice(0, 24), "0".repeat(24));
});

test("rejects invalid TRON addresses before ABI encoding", () => {
  assert.throws(() => encodeTronAddressParameter("not-a-tron-address"), /Invalid TRON address/);
});

test("decodes a uint256 constant-call result without precision loss", () => {
  const value = "0x" + (123456789012345678901234567890n).toString(16);
  assert.equal(decodeTronUint256Result(value), 123456789012345678901234567890n);
});

test("rejects missing or malformed TRON constant-call results", () => {
  assert.throws(() => decodeTronUint256Result(undefined), /missing/);
  assert.throws(() => decodeTronUint256Result("0xzz"), /malformed/);
});
