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

export function formatTronUnits(value, decimals) {
  if (typeof value !== "bigint" || !Number.isInteger(decimals) || decimals < 0 || decimals > 36) {
    throw new Error("Invalid TRON token amount or decimals.");
  }
  if (decimals === 0) return value.toString();
  const divisor = 10n ** BigInt(decimals);
  const whole = value / divisor;
  const fraction = (value % divisor).toString().padStart(decimals, "0").replace(/0+$/, "");
  return fraction ? whole.toString() + "." + fraction : whole.toString();
}
