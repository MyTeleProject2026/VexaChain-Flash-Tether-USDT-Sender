import { getAddress } from "ethers";
import { createHash } from "node:crypto";

export const NETWORK_CATALOG = Object.freeze({
  ethereum: { id: "ethereum", label: "Ethereum", family: "evm", chainId: 1, nativeAsset: "ETH", addressType: "EVM", addressEffect: "none" },
  bsc: { id: "bsc", label: "BNB Smart Chain", family: "evm", chainId: 56, nativeAsset: "BNB", addressType: "EVM", addressEffect: "none" },
  tron: { id: "tron", label: "TRON", family: "tron", chainId: null, nativeAsset: "TRX", addressType: "TRON Base58Check", addressEffect: "none" },
  polygon: { id: "polygon", label: "Polygon", family: "evm", chainId: 137, nativeAsset: "POL", addressType: "EVM", addressEffect: "none" },
  arbitrum: { id: "arbitrum", label: "Arbitrum One", family: "evm", chainId: 42161, nativeAsset: "ETH", addressType: "EVM", addressEffect: "none" },
  base: { id: "base", label: "Base", family: "evm", chainId: 8453, nativeAsset: "ETH", addressType: "EVM", addressEffect: "none" }
});

export function getNetworkConfig(network) {
  if (typeof network !== "string") return null;
  return NETWORK_CATALOG[network.toLowerCase()] ?? null;
}


const BASE58_ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function decodeBase58(value) {
  let number = 0n;
  for (const char of value) {
    const digit = BASE58_ALPHABET.indexOf(char);
    if (digit < 0) return null;
    number = number * 58n + BigInt(digit);
  }
  let hex = number.toString(16);
  if (hex.length % 2) hex = "0" + hex;
  const leadingZeroes = value.match(/^1*/)?.[0].length ?? 0;
  const body = number === 0n ? Buffer.alloc(0) : Buffer.from(hex, "hex");
  return Buffer.concat([Buffer.alloc(leadingZeroes), body]);
}
function sha256(value) {
  return createHash("sha256").update(value).digest();
}
export function validateTronAddress(address) {
  if (typeof address !== "string" || address.length < 30 || address.length > 36) {
    return { valid: false, reason: "invalid_tron_address_format" };
  }
  const decoded = decodeBase58(address);
  if (!decoded || decoded.length !== 25) return { valid: false, reason: "invalid_tron_address_length" };
  const payload = decoded.subarray(0, 21);
  const checksum = decoded.subarray(21);
  if (payload[0] !== 0x41) return { valid: false, reason: "invalid_tron_address_prefix" };
  const expected = sha256(sha256(payload)).subarray(0, 4);
  if (!checksum.equals(expected)) return { valid: false, reason: "invalid_tron_address_checksum" };
  return { valid: true, normalized: address, validation: "base58check" };
}

export function validateRecipientAddress(network, address) {
  const config = getNetworkConfig(network);
  if (!config || typeof address !== "string") return { valid: false, reason: "unsupported_network" };
  if (config.family === "tron") return validateTronAddress(address);
  try {
    return { valid: true, normalized: getAddress(address), validation: "checksum" };
  } catch {
    return { valid: false, reason: "invalid_evm_address" };
  }
}

export function publicNetworkCapabilities() {
  return Object.values(NETWORK_CATALOG).map(network => ({
    ...network,
    transactionSubmission: false,
    tokenContractConfigured: false,
    tokenSettlement: false,
    recipientBalanceEffect: "none",
    note: "Network/address metadata only; no token transfer or balance credit is performed."
  }));
}
