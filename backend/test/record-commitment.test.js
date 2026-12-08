import test from "node:test";
import assert from "node:assert/strict";
import { createRecordCommitment, decryptRecordSalt, encryptRecordSalt, loadRecordEncryptionKey } from "../src/record-commitment.js";

const key = Buffer.alloc(32, 7);
const sample = {
  creatorAddress: "0x000000000000000000000000000000000000dEaD",
  network: "tron",
  recipientAddress: "TTWTMq3jRedLJ8paJLCKvFTgkteSNdSiEy",
  demoAmount: "123.456789",
  durationSeconds: 86400
};

test("creates deterministic commitment for same private record and salt", () => {
  const salt = Buffer.alloc(32, 9);
  const a = createRecordCommitment({ ...sample, salt });
  const b = createRecordCommitment({ ...sample, salt });
  assert.equal(a.recordHash, b.recordHash);
  assert.equal(a.salt.length, 32);
});

test("different salts produce different commitments", () => {
  const a = createRecordCommitment({ ...sample, salt: Buffer.alloc(32, 1) });
  const b = createRecordCommitment({ ...sample, salt: Buffer.alloc(32, 2) });
  assert.notEqual(a.recordHash, b.recordHash);
});

test("encrypts salt at rest and decrypts only with correct key", () => {
  const salt = Buffer.alloc(32, 3);
  const encrypted = encryptRecordSalt(salt, key);
  assert.deepEqual(decryptRecordSalt(encrypted, key), salt);
  assert.notDeepEqual(Buffer.from(encrypted.ciphertext, "hex"), salt);
  assert.throws(() => decryptRecordSalt(encrypted, Buffer.alloc(32, 4)));
});

test("rejects invalid encryption key and malformed salt", () => {
  assert.throws(() => loadRecordEncryptionKey("abcd"));
  assert.throws(() => createRecordCommitment({ ...sample, salt: Buffer.alloc(8) }));
});
