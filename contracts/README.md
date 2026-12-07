# Vexa USD Token contracts

## Asset identity
- Name: Vexa USD Token
- Symbol: USDŦ (Unicode U+0166)
- Decimals: 6
- Type: fixed-supply ERC-20
- Identity: independent custom asset; not issued, backed, endorsed, or redeemable by Tether.

## Contract behavior
`src/VexaUSDToken.sol` mints the constructor-specified initial supply once to the constructor-specified treasury. There is no later minting, burning, freezing, blacklist, owner role, or upgrade mechanism. Transfers use standard ERC-20 `Transfer` and `Approval` events. The sender must hold USDŦ and the chain's native gas asset.

## EVM deployments
The same source can be deployed independently to Ethereum, BNB Smart Chain, Polygon, Arbitrum, and Base. Each deployment has a different contract address and requires a chain-specific explorer verification. No production addresses are configured yet.

## Wallet and exchange recognition
A wallet may display the token after a verified contract address is added to a supported token registry or token list. Automatic recognition is wallet-specific and cannot be guaranteed. Exchanges decide independently whether they support deposits for this exact contract address and network. Never send to an exchange deposit address unless the exchange explicitly confirms support for this asset and contract.

## Not enabled for production
Do not enable a network in the frontend until deployment, source verification, chain ID, decimals, treasury, supply, and a small test transfer have been independently checked. TRON requires a separate TRC-20 implementation and deployment; this Solidity contract is EVM-only.
