# USDŦ token contracts

## Asset identity
- Name: USDŦ
- Symbol: USDŦ
- Decimals: 6
- Type: independent fixed-supply custom token
- Identity: not issued, backed, endorsed, or redeemable by Tether; not official USDT.

## Contract behavior
The EVM source at `src/VexaUSDToken.sol` mints the constructor-specified initial supply once to the constructor-specified treasury. There is no later minting, burning, freezing, blacklist, owner role, or upgrade mechanism. Transfers use standard ERC-20 `Transfer` and `Approval` events. The sender must hold USDŦ and the chain's native gas asset.

## EVM deployments
The same EVM source can be deployed independently to Ethereum, BNB Smart Chain, Polygon, Arbitrum, and Base. Each deployment has a different contract address and requires chain-specific explorer verification. No production addresses are configured yet.

## TRON / TRC-20
The TRON implementation must be compiled and deployed to TRON separately. TRC-20 is TRON's token interface; a TRC-20 contract address is distinct from every EVM deployment. The TRON sender pays network fees in TRX or applicable bandwidth/energy resources. Do not enable sending until the deployed contract, source verification, six decimals, treasury supply, and a small test transfer have been independently checked.

## Wallet and exchange recognition
A wallet may display the token after its exact contract address is added or accepted by a supported token registry. Automatic recognition is wallet-specific and cannot be guaranteed. Exchanges decide independently whether they support deposits for this exact asset and contract. Never send to an exchange deposit address unless the exchange explicitly confirms support for USDŦ on that network.

## Not enabled for production
No network is production-enabled until deployment, source verification, chain ID/network, decimals, treasury, supply, and a small test transfer have been independently checked. This custom asset must never be presented as genuine Tether USDT.
