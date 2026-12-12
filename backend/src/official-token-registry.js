// Issuer-published USDt references. Identification metadata only; this registry
// never grants minting rights, transfer authority, exchange acceptance, or value.
const SOURCE = "https://tether.to/en/supported-protocols/";

const issuerListed = (network, standard, identifier, identifierType, note, decimals = null) => Object.freeze({
  network,
  standard,
  identifier,
  identifierType,
  contractAddress: identifierType === "contract" ? identifier : null,
  asset: "USDt",
  issuer: "Tether",
  issuerSource: SOURCE,
  verification: "issuer_published",
  decimals,
  transferEnabled: false,
  note: `${note} Issuer reference only; no transaction signing, minting, or balance credit is performed.`
});

const NOT_LISTED = (network) => Object.freeze({
  network,
  standard: null,
  identifier: null,
  identifierType: null,
  contractAddress: null,
  asset: "USDt",
  issuer: null,
  issuerSource: SOURCE,
  verification: "not_listed_on_tether_supported_protocols",
  decimals: null,
  transferEnabled: false,
  note: "No official USDt contract for this network is listed on Tether's supported-protocols page. Do not substitute a similarly named token."
});

export const OFFICIAL_USDT_REFERENCES = Object.freeze([
  issuerListed("ethereum", "ERC-20", "0xdAC17F958D2ee523a2206206994597C13D831ec7", "contract", "Tether-listed Ethereum USDt contract.", 6),
  issuerListed("avalanche", "ERC-20", "0x9702230a8ea53601f5cd2dc00fdbc13d4df4a8c7", "contract", "Tether-listed Avalanche USDt contract."),
  issuerListed("kava", "ERC-20", "0x919C1c267BC06a7039e03fcc2eF738525769109c", "contract", "Tether-listed Kava USDt contract."),
  issuerListed("celo", "ERC-20", "0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e", "contract", "Tether-listed Celo USDt contract."),
  issuerListed("kaia", "ERC-20", "0xd077a400968890eacc75cdc901f0356c943e4fdb", "contract", "Tether-listed Kaia USDt contract."),
  issuerListed("tron", "TRC-20", "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t", "contract", "Tether-listed TRON USDt contract.", 6),
  issuerListed("solana", "SPL Token", "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", "mint", "Tether-listed Solana USDt mint."),
  issuerListed("liquid", "Liquid Asset", "ce091c998b83c78bb71a632313ba3760f1763d9cfcffae02258ffa9865a37bd2", "asset_id", "Tether-listed Liquid USDt asset."),
  issuerListed("polkadot-assethub", "AssetHub", "1984", "asset_id", "Tether-listed Polkadot AssetHub USDt asset ID."),
  issuerListed("tezos", "FA2", "KT1XnTn74bUtxHfDtBmm2bGZAQfhPbvKWR8o", "contract", "Tether-listed Tezos USDt contract; token ID 0.", null),
  issuerListed("near", "NEP-141", "usdt.tether-token.near", "token_account", "Tether-listed NEAR USDt token account."),
  issuerListed("ton", "Jetton", "EQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_sDs", "jetton_master", "Tether-listed TON USDt Jetton master."),
  issuerListed("aptos", "Fungible Asset", "0xf73e887a8754f540ee6e1a93bdc6dde2af69fc7ca5de32013e89dd44244473cb", "contract", "Tether-listed Aptos USDt contract; associated object asset ID is documented by Tether.")
]);

export const TOKEN_REFERENCE_NETWORKS = Object.freeze([
  "ethereum", "avalanche", "kava", "celo", "kaia", "tron", "solana",
  "liquid", "polkadot-assethub", "tezos", "near", "ton", "aptos",
  "bsc", "polygon", "arbitrum", "base"
]);

export function getOfficialUsdtReferences() {
  const byNetwork = new Map(OFFICIAL_USDT_REFERENCES.map(item => [item.network, item]));
  return TOKEN_REFERENCE_NETWORKS.map(network => byNetwork.get(network) ?? NOT_LISTED(network));
}
