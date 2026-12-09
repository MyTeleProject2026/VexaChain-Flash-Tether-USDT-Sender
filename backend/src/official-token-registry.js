// Issuer-published USDt reference registry. This is identification metadata only.
export const OFFICIAL_USDT_REFERENCES = Object.freeze([
  {
    network: "ethereum",
    standard: "ERC-20",
    contractAddress: "0xdAC17F958D2ee523a2206206994597C13D831ec7",
    asset: "USDt",
    issuer: "Tether",
    issuerSource: "https://tether.to/en/supported-protocols/",
    verification: "issuer_published",
    decimals: 6,
    transferEnabled: false,
    note: "Issuer-listed Ethereum USDt contract. Metadata reference only; no transaction signing or balance credit."
  },
  {
    network: "tron",
    standard: "TRC-20",
    contractAddress: "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t",
    asset: "USDt",
    issuer: "Tether",
    issuerSource: "https://tether.to/en/supported-protocols/",
    verification: "issuer_published",
    decimals: 6,
    transferEnabled: false,
    note: "Issuer-listed TRON USDt contract. Metadata reference only; no transaction signing or balance credit."
  }
]);
export const TOKEN_REFERENCE_NETWORKS = Object.freeze(["ethereum","tron","bsc","polygon","arbitrum","base"]);
export function getOfficialUsdtReferences() {
  const byNetwork = new Map(OFFICIAL_USDT_REFERENCES.map(item => [item.network,item]));
  return TOKEN_REFERENCE_NETWORKS.map(network => byNetwork.get(network) ?? ({
    network,
    asset: "USDt",
    issuer: null,
    contractAddress: null,
    verification: "not_listed_on_tether_supported_protocols",
    issuerSource: "https://tether.to/en/supported-protocols/",
    transferEnabled: false,
    note: "No official USDt contract for this network is listed on Tether's supported-protocols page. Do not substitute a similarly named token."
  }));
}
