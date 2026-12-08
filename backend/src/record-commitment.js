import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { AbiCoder, getAddress, keccak256, parseUnits, toUtf8Bytes } from "ethers";

const DOMAIN = keccak256(toUtf8Bytes("VexaChainDemoRecord:v1"));
const coder = AbiCoder.defaultAbiCoder();

export function loadRecordEncryptionKey(value = process.env.VEXACHAIN_RECORD_ENCRYPTION_KEY) {
  if (typeof value !== "string" || !/^[0-9a-fA-F]{64}$/.test(value)) {
    throw new Error("VEXACHAIN_RECORD_ENCRYPTION_KEY must be a 32-byte hex key.");
  }
  return Buffer.from(value, "hex");
}

export function createRecordCommitment({ creatorAddress, network, recipientAddress, demoAmount, durationSeconds, salt = randomBytes(32) }) {
  const creator = getAddress(creatorAddress);
  if (!Buffer.isBuffer(salt) || salt.length !== 32) throw new Error("Record salt must be exactly 32 random bytes.");
  if (typeof network !== "string" || !network.length || network.length > 32) throw new Error("Invalid recipient network.");
  if (typeof recipientAddress !== "string" || !recipientAddress.length || recipientAddress.length > 128) throw new Error("Invalid recipient address.");
  if (!Number.isInteger(durationSeconds) || durationSeconds <= 0) throw new Error("Invalid record duration.");
  const amountMicrounits = parseUnits(demoAmount, 6);
  const recordHash = keccak256(coder.encode(
    ["bytes32", "address", "string", "string", "uint256", "uint32", "bytes32"],
    [DOMAIN, creator, network, recipientAddress, amountMicrounits, durationSeconds, "0x" + salt.toString("hex")]
  ));
  return { recordHash, salt };
}

export function encryptRecordSalt(salt, key = loadRecordEncryptionKey()) {
  if (!Buffer.isBuffer(salt) || salt.length !== 32) throw new Error("Record salt must be exactly 32 bytes.");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(salt), cipher.final()]);
  return { ciphertext: ciphertext.toString("hex"), iv: iv.toString("hex"), tag: cipher.getAuthTag().toString("hex") };
}

export function decryptRecordSalt({ ciphertext, iv, tag }, key = loadRecordEncryptionKey()) {
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "hex"));
  decipher.setAuthTag(Buffer.from(tag, "hex"));
  return Buffer.concat([decipher.update(Buffer.from(ciphertext, "hex")), decipher.final()]);
}
