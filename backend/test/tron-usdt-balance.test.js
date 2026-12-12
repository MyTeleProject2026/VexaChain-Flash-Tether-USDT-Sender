import test from "node:test";
import assert from "node:assert/strict";
import { encodeTronAddressParameter, decodeTronUint256Result, formatTronUnits } from "../src/tron-usdt-balance.js";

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

test("formats TRON token amounts exactly without floating-point rounding", () => {
  assert.equal(formatTronUnits(0n, 6), "0");
  assert.equal(formatTronUnits(1234567n, 6), "1.234567");
  assert.equal(formatTronUnits(1200000n, 6), "1.2");
  assert.equal(formatTronUnits(123456789012345678901234567890n, 6), "123456789012345678901234.567890");
});

test("rejects invalid token amounts and decimal precision", () => {
  assert.throws(() => formatTronUnits("1000000", 6), /Invalid TRON token amount/);
  assert.throws(() => formatTronUnits(1n, 37), /Invalid TRON token amount/);
});
