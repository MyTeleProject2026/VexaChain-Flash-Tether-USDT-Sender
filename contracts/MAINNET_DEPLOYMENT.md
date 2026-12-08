# Ethereum Mainnet deployment runbook

## Scope and warning

This runbook deploys **VexaDemoRegistry**, a metadata-only registry, to Ethereum Mainnet (chain ID 1). It is not a token contract and cannot mint, transfer, approve, hold, or credit USDT or any other ERC-20 asset.

The contract stores the recipient network label, recipient address string, demonstration quantity, creator address, creation time, and expiry time in public Ethereum state and emits them in a public event. **These details are permanently public and cannot be erased after deployment.** Expiry is a logical flag only; it does not delete the record. Do not deploy with real recipient information or sensitive amounts unless the user has explicitly accepted permanent public disclosure.

The contract is not independently audited. Passing CI is not a security audit. Mainnet deployment is irreversible in practice and consumes real ETH. Do not deploy until the source has received an independent security review and the public-data implications have been accepted.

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

The CI workflow compiles the source with the pinned `solc@0.8.30` package and checks that the ABI contains the expected registry methods and no ERC-20/token-transfer methods. Re-run `npm ci && npm run verify` from `contracts/` before deployment.

## Deploy using your own wallet

1. Open the official Remix URL: https://app.remix.live/ . Check the browser address bar carefully; the official Remix documentation identifies `app.remix.live` as the stable URL.
2. Create `VexaDemoRegistry.sol` in Remix and copy the complete contents of the repository source file into it. Do not use a third-party copy.
3. In Solidity Compiler, select version `0.8.30`, enable optimization, and set runs to `200`. Compile `VexaDemoRegistry.sol`; resolve any warning or error before proceeding.
4. Open Deploy & Run. Select the browser-wallet environment (Browser Extension / Injected Provider, depending on the Remix version).
5. In your wallet, independently confirm the network is **Ethereum Mainnet** and chain ID is **1**. Confirm the connected account is the intended deployer account.
6. Select `VexaDemoRegistry`. It has no constructor arguments. Leave transaction value at `0`.
7. Review the deployment gas estimate and fee in your wallet. Only proceed if you understand and accept the ETH cost. Click Deploy and personally approve the transaction in your wallet.
8. Wait for the transaction to be mined. Save the contract address, transaction hash, deployer address, and block number. Do not share your seed phrase or private key with anyone.

Remix documents browser-wallet deployment and requires the wallet to approve the transaction before it is broadcast: https://remix-ide.readthedocs.io/en/latest/run.html

## Verify the deployed source

1. In Remix, enable the contract verification option during deployment if configured, or use the Contract Verification plugin after deployment.
2. Verify against the exact source and matching compiler version, optimizer settings, EVM settings, and constructor arguments (none).
3. Check the verification result on Sourcify and Etherscan. Etherscan verification requires an API key configured in Remix.
4. Open the deployed address on Etherscan and confirm chain ID/network, verified source, creator address, and deployment transaction.
5. Read `nextRecordId()` from the deployed contract. It should initially be `1`.
6. Do not create a production record until the deployed address and verified bytecode have been reviewed.

Remix verification requirements: https://remix-ide.readthedocs.io/en/latest/contract_verification.html

## Post-deployment integration gate

The current VexaChain frontend and backend do **not** call this contract. Deployment alone will not anchor existing Neon records or alter the app. A separate integration change is required to:

- configure the verified Mainnet contract address as a backend setting;
- submit metadata transactions only after explicit user wallet approval;
- wait for the configured confirmation depth;
- verify receipt status, emitting contract address, event signature, creator, record ID, and event payload;
- persist the transaction hash and block number in Neon;
- distinguish pending, confirmed, failed, and expired registry records;
- display the contract address and Etherscan link to the user and administrator;
- never represent the record as a token balance, USDT deposit, or external-wallet asset.

No private key, seed phrase, or wallet secret belongs in GitHub, Render environment variables, application source, or chat. Use a wallet that you control to approve the deployment and subsequent transactions.
