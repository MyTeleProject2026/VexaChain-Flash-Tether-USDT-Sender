import test from "node:test";
import assert from "node:assert/strict";
import { normalizeCreditRequest, normalizeProviderResult } from "../src/authorized-credit-adapter.js";

const request = () => normalizeCreditRequest({
  providerId: "approved-exchange",
  recipientId: "exchange-account-123",
  asset: "USDT",
  network: "tron",
  amount: "25.5",
  expiresAt: "2099-01-01T00:00:00.000Z",
  idempotencyKey: "request-001"
});

test("normalizes an authorized provider credit request", () => {
  assert.deepEqual(request(), {
    providerId: "approved-exchange",
    recipientId: "exchange-account-123",
    asset: "USDT",
    network: "tron",
    amount: "25.5",
    expiresAt: "2099-01-01T00:00:00.000Z",
    idempotencyKey: "request-001"
  });
});

test("rejects non-USDT asset, zero amount, and expired validity", () => {
  assert.throws(() => normalizeCreditRequest({ ...request(), asset: "FAKE-USDT" }));
  assert.throws(() => normalizeCreditRequest({ ...request(), amount: "0" }));
  assert.throws(() => normalizeCreditRequest({ ...request(), expiresAt: "2000-01-01T00:00:00.000Z" }));
});

test("accepts a provider-confirmed credit only when every field matches", () => {
  const expected = request();
  const result = normalizeProviderResult({
    providerId: expected.providerId,
    providerReference: "provider-ref-001",
    status: "credited",
    asset: expected.asset,
    network: expected.network,
    amount: expected.amount,
    recipientId: expected.recipientId,
    expiresAt: expected.expiresAt,
    providerConfirmed: true
  }, expected);
  assert.equal(result.status, "credited");
  assert.equal(result.providerConfirmed, true);
});

test("rejects a claimed credit without provider confirmation", () => {
  const expected = request();
  assert.throws(() => normalizeProviderResult({
    providerId: expected.providerId,
    providerReference: "provider-ref-002",
    status: "credited",
    asset: expected.asset,
    network: expected.network,
    amount: expected.amount,
    recipientId: expected.recipientId,
    expiresAt: expected.expiresAt,
    providerConfirmed: false
  }, expected), /provider confirmation/);
});

test("rejects provider identity, recipient, amount, or network mismatches", () => {
  const expected = request();
  const base = {
    providerId: expected.providerId,
    providerReference: "provider-ref-003",
    status: "authorized",
    asset: expected.asset,
    network: expected.network,
    amount: expected.amount,
    recipientId: expected.recipientId,
    expiresAt: expected.expiresAt
  };
  for (const change of [
    { providerId: "unapproved-provider" },
    { recipientId: "different-recipient" },
    { amount: "250" },
    { network: "ethereum" }
  ]) {
    assert.throws(() => normalizeProviderResult({ ...base, ...change }, expected));
  }
});
