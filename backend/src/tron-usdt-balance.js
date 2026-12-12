import { TronWeb } from "tronweb";
import { isValidTronAddress } from "./tron-auth.js";

export function encodeTronAddressParameter(address) {
  if (!isValidTronAddress(address)) throw new Error("Invalid TRON address.");
  const hexAddress = TronWeb.address.toHex(address).toLowerCase();
  const payload = hexAddress.startsWith("41") ? hexAddress.slice(2) : hexAddress;
  if (!/^[0-9a-f]{40}$/.test(payload)) throw new Error("Invalid TRON address encoding.");
  return payload.padStart(64, "0");
}

export function decodeTronUint256Result(value) {
  if (typeof value !== "string") throw new Error("TRON constant-call result is missing.");
  const hex = value.replace(/^0x/i, "");
  if (!/^[0-9a-f]{1,64}$/i.test(hex)) throw new Error("TRON constant-call result is malformed.");
  return BigInt("0x" + hex);
}
