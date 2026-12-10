import test from "node:test";
import assert from "node:assert/strict";
import {
  registerAuthorizedCreditProvider,
  getAuthorizedCreditProvider,
  requestAuthorizedCredit,
  getAuthorizedCreditStatus
} from "../src/authorized-credit-provider-registry.js";

test("requires a server-configured adapter with both provider methods", () => {
  assert.throws(() => registerAuthorizedCreditProvider("missing-methods", {}), /authorizeCredit/);
  assert.throws(() => registerAuthorizedCreditProvider("Bad ID", {
    authorizeCredit() {}, getCreditStatus() {}
  }), /Provider ID/);
});

test("does not invoke an unregistered provider", async () => {
  assert.equal(getAuthorizedCreditProvider("not-configured"), null);
  await assert.rejects(() => requestAuthorizedCredit("not-configured", {}), /No authorized credit provider/);
});

test("returns only provider-authorized pending/accepted states", async () => {
  const id = "test-provider-registry";
  registerAuthorizedCreditProvider(id, {
    async authorizeCredit() {
      return { providerId: id, providerReference: "ref-001", status: "authorized" };
    },
    async getCreditStatus(reference) {
      return { providerId: id, providerReference: reference, status: "pending" };
    }
  });
  const result = await requestAuthorizedCredit(id, { recipientId: "account-1", amount: "5" });
  assert.equal(result.status, "authorized");
  const status = await getAuthorizedCreditStatus(id, "ref-001");
  assert.equal(status.status, "pending");
});

test("rejects provider identity mismatch and unconfirmed credited status", async () => {
  const id = "test-provider-invalid";
  registerAuthorizedCreditProvider(id, {
    async authorizeCredit() {
      return { providerId: "other-provider", providerReference: "ref-002", status: "authorized" };
    },
    async getCreditStatus(reference) {
      return { providerId: id, providerReference: reference, status: "credited", providerConfirmed: false };
    }
  });
  await assert.rejects(() => requestAuthorizedCredit(id, {}), /identity or reference/);
  await assert.rejects(() => getAuthorizedCreditStatus(id, "ref-002"), /independently confirm/);
});
