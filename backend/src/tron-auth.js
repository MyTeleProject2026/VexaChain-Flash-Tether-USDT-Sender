import { TronWeb, Trx } from "tronweb";

export function isValidTronAddress(address) {
  return typeof address === "string"
    && /^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(address)
    && TronWeb.isAddress(address);
}

export function recoverTronMessageAddress(message, signature) {
  if (typeof message !== "string" || message.length < 1 || message.length > 2048) {
    throw new Error("Invalid TRON sign-in message.");
  }
  if (typeof signature !== "string" || !/^0x[0-9a-f]{130}$/i.test(signature)) {
    throw new Error("Invalid TRON message signature.");
  }
  const recovered = Trx.verifyMessageV2(message, signature);
  if (!isValidTronAddress(recovered)) throw new Error("TRON signature recovery failed.");
  return recovered;
}
