# Ethereum Mainnet deployment runbook

## Scope and privacy model

This runbook covers `VexaDemoRegistry`, a privacy-preserving commitment registry for VexaChain demonstration records. It is intended for Ethereum Mainnet (chain ID 1) only. It is not a token contract and cannot mint, transfer, approve, hold, or credit USDT or any other ERC-20 asset.

The contract stores only:
- a `bytes32` salted record commitment;
- the creator wallet address;
- creation and logical expiry timestamps.

It does **not** store recipient network, recipient address, demonstration quantity, or the record's private salt. Those details remain in Neon. The commitment is still permanently public and linkable to its creator; do not put personal or sensitive information directly in the hash input without a high-entropy random salt.

Expiry is logical only. The on-chain commitment and event remain permanently visible after expiry. This is an anchor, not deletion, token issuance, payment, deposit, proof of funds, or a change to any external wallet balance.

The contract is not independently audited. Passing CI is not a security audit. Mainnet deployment is irreversible in practice and consumes real ETH. Do not deploy until source review, build verification, privacy review, and explicit wallet-owner approval are complete.

## Commitment format

The application must generate a cryptographically random 32-byte salt for each record and store it only in Neon, alongside the record. Never publish the salt in an event, transaction input, frontend URL, log, or public API.

For version `VexaChainDemoRecord:v1`, compute the commitment off-chain as:

```text
recordHash = keccak256(abi.encode(
  keccak256(toUtf8Bytes("VexaChainDemoRecord:v1")),
  creatorAddress,
  recipientNetwork,
  recipientAddress,
  demoAmountMicrounits,
  durationSeconds,
  salt
))
```

Use the same canonical values that are stored in Neon. `demoAmountMicrounits` is an integer representing the demonstration quantity at six decimal places; it is not a token amount. The salt must be generated with a cryptographically secure random number generator (32 bytes). Keep the salt in Neon so an authorized user can later prove that a private record matches its on-chain commitment. A hash is not encryption: revealing the salt and preimage reveals the record details.

The contract validates only that the hash is nonzero and that the duration is supported. It cannot validate the private preimage because that data is intentionally not submitted to Ethereum.

## Exact source and build

- Source: `contracts/src/VexaDemoRegistry.sol`
- Contract: `VexaDemoRegistry`
- Solidity compiler: `0.8.30`
- Optimizer: enabled
- Optimizer runs: `200`
- Constructor arguments: none
- Deployment value: `0 ETH`
- Target network: Ethereum Mainnet only
- Chain ID: `1`

Run `npm ci && npm run verify` from `contracts/` before considering deployment. CI verifies compilation, expected methods, supported durations, and the absence of ERC-20 methods or recipient-detail storage/accessors. CI is not an audit.

## Deploy using your own wallet — NOT YET AUTHORIZED

1. Do not deploy until the final verification checklist below is complete and you explicitly authorize a deployment.
2. When authorized, open the official Remix URL: https://app.remix.live/ . Check the browser address bar carefully.
3. Copy the exact repository source into Remix.
4. Select Solidity `0.8.30`, enable optimization, and set runs to `200`. Compile and resolve all errors and warnings.
5. Select Browser Extension / Injected Provider in Deploy & Run.
6. Independently confirm Ethereum Mainnet and chain ID `1`, and confirm the intended deployer account.
7. Select `VexaDemoRegistry`; it has no constructor arguments. Set transaction value to `0`.
8. Review the gas estimate and fee. Only the wallet owner may approve and broadcast the deployment transaction. Never share a seed phrase or private key.

Official Remix deployment documentation: https://remix-ide.readthedocs.io/en/latest/run.html

## Verify the deployed source

After a separately authorized deployment:
1. Verify against the exact source, compiler version, optimizer settings, EVM settings, and constructor arguments (none).
2. Check verification on Sourcify and Etherscan.
3. Confirm the deployed address, chain ID, deployment transaction, and verified bytecode.
4. Exercise read-only calls for known test commitments only after a reviewed test plan is approved.
5. Save the verified contract address, transaction hash, block number, and verification URLs in the deployment record.

Remix verification documentation: https://remix-ide.readthedocs.io/en/latest/contract_verification.html

## Application integration gate

The current application stores recipient details and demonstration quantities in Neon and does not submit an Ethereum anchor transaction. This contract change does not itself enable on-chain anchoring.

A separate integration change is required after deployment and verification:
- configure the verified Mainnet contract address and chain ID in backend configuration;
- generate a unique cryptographically random 32-byte salt per record and persist it only in Neon;
- compute the documented versioned commitment from canonical Neon values; commitment preparation is feature-flagged by `VEXACHAIN_COMMITMENTS_ENABLED=true` and remains disabled by default;
- request explicit user wallet approval for each `anchorRecord` transaction;
- submit the user's wallet-signed `anchorRecord` transaction only after explicit wallet approval; the backend endpoint `POST /api/registry/entries/:id/confirm-anchor` independently checks Ethereum Mainnet chain ID, transaction destination and signer, calldata commitment and duration, successful receipt, three confirmations, the `RecordAnchored` event, and the contract's stored anchor; it then reconciles Neon creation and expiry timestamps with the on-chain anchor;
- persist the transaction hash and reconciled anchor timestamps in Neon only after successful receipt verification;
- represent pending, confirmed, failed, and expired states accurately;
- never display the commitment as a token balance, USDT deposit, proof of funds, or external-wallet asset.

Do not put private keys, seed phrases, salts, database URLs, or RPC secrets in GitHub or frontend bundles. No deployment has been performed by this change.


## Receipt verification implementation status

The backend now contains a Mainnet-only receipt verification module and an authenticated endpoint at `POST /api/registry/entries/:id/confirm-anchor`. It requires the user's existing wallet-authenticated session and a transaction hash. It verifies the transaction and event against the configured contract, requires three confirmations, recomputes the salted commitment from Neon using the encrypted salt, and reconciles Neon timestamps with the contract's anchor timestamps.

The endpoint remains unavailable unless all of the following are explicitly configured on the backend:
- `VEXACHAIN_ANCHOR_VERIFICATION_ENABLED=true`;
- `ETHEREUM_MAINNET_RPC_URL`;
- `VEXACHAIN_REGISTRY_CONTRACT_ADDRESS`;
- `VEXACHAIN_COMMITMENTS_ENABLED=true` for records that need commitments.

Do not enable these flags or configure a contract address until the exact source has been independently reviewed, deployed by the wallet owner, and verified on Ethereum Mainnet. The API verifies an already submitted transaction; it does not hold keys, sign transactions, or submit transactions.
