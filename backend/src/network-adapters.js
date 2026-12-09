import { getAddress } from "ethers";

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

export function validateRecipientAddress(network, address) {
  const config = getNetworkConfig(network);
  if (!config || typeof address !== "string") return { valid: false, reason: "unsupported_network" };
  if (config.family === "tron") {
    // Syntax-only check. Full Base58Check validation must be performed by a TRON SDK/provider.
    return /^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(address)
      ? { valid: true, normalized: address, validation: "syntax_only" }
      : { valid: false, reason: "invalid_tron_address_format" };
  }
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
