# VexaChain — Non-custodial Ethereum USDT Wallet

Transfers existing, genuine Tether USDT from a user's own wallet. It does not mint, simulate, disguise, or expire tokens. No platform transfer fee; users pay Ethereum network gas in ETH.

## Services
- `backend/`: Express API, PostgreSQL persistence, signed-wallet authentication, receipt/event verification and admin API.
- `frontend-user/`: React wallet dashboard, send, verified activity and settings.
- `frontend-administrator-panel/`: separate administrator login, overview, wallet directory and verified transaction table.
- `render.yaml`: three independent Render services.
- `.github/workflows/build.yml`: CI builds.

## Ethereum contract
Ethereum Mainnet (chain ID 1), official Tether ERC-20 contract:
`0xdAC17F958D2ee523a2206206994597C13D831ec7`.
Token decimals: 6. Other networks are disabled until their official token contracts are independently verified.

## Render deployment
1. Create a managed PostgreSQL database on Render (or another trusted PostgreSQL provider).
2. Import this repository as a Render Blueprint.
3. Set backend environment variables: `DATABASE_URL`, `JWT_SECRET` (at least 32 random characters), `ADMIN_USERNAME`, `ADMIN_PASSWORD_HASH` (bcrypt hash), `ETHEREUM_RPC_URL` (trusted Ethereum mainnet JSON-RPC endpoint), and `ALLOWED_ORIGINS` (exact comma-separated user/admin site URLs).
4. Set `VITE_API_BASE_URL` on both static sites to the backend Render URL.
5. If using custom domains, update `ALLOWED_ORIGINS` and redeploy the backend.

Generate a bcrypt password hash locally from the `backend/` directory (where `bcryptjs` is installed):
```bash
node -e "const b=require('bcryptjs'); console.log(b.hashSync(process.argv[1], 12))" 'REPLACE_WITH_A_LONG_UNIQUE_PASSWORD'
```
Generate the JWT secret with `openssl rand -hex 32`. Never commit secrets, database URLs, RPC keys, private keys or seed phrases.

## Authentication and verification
- Wallet sign-in uses a one-time nonce and EIP-191 signature; it does not request token approval or transfer.
- The API stores wallet addresses and verified transfer metadata only. It never stores private keys or seed phrases.
- Transactions are recorded only after the backend checks a successful Ethereum mainnet receipt, a direct call to the official USDT contract, and a matching Transfer event from the authenticated wallet.
- A transaction hash submitted by the browser is not trusted until backend verification succeeds.
- Administrator login checks a bcrypt password hash and issues a short-lived JWT.
- Rate limits are applied to authentication and transaction recording endpoints.

## Operational notes
- The API initializes PostgreSQL tables automatically at startup. Configure managed database backups.
- Keep the Ethereum RPC endpoint reliable and protect provider API keys.
- Monitor Render logs and GitHub Actions builds before opening the service to users.
- Transfers are irreversible. Verify recipient, amount, network and token contract before signing. This is not a proof-of-funds generator or a temporary-token service.

## Local development
Install dependencies in `backend/`, `frontend-user/`, and `frontend-administrator-panel/`. Configure backend environment variables before starting it. Set `VITE_API_BASE_URL` in both frontend build environments to the API URL.


## Temporary demonstration registry (selected architecture)
The registry is a separate, clearly labeled demonstration feature. It stores a recipient address, network, demonstration amount, requested visibility duration, and expiry in PostgreSQL. Records are never represented as USDT and never change a recipient's external wallet balance.

Authenticated API:
- `POST /api/registry/entries` creates a VexaChain-only demonstration record.
- `GET /api/registry/entries` lists the authenticated user's records and marks expired records.
- Supported network labels: Ethereum, BNB Smart Chain, TRON, Polygon, Arbitrum, and Base.
- Supported durations: 1 hour, 6 hours, 12 hours, 24 hours, 3 days, 7 days, and 30 days.

**Blockchain anchoring is not yet enabled.** A record is returned with `blockchainAnchor: not_submitted`; the API does not broadcast a transaction, claim a transaction hash, mint a token, or alter wallet balances. Actual multi-chain anchoring requires a separately audited registry contract or equivalent network-specific transaction design, verified RPC endpoints, and wallet-side signing/consent for each chain. Until those are implemented and tested, do not describe registry creation as an on-chain transaction.


### EVM demonstration registry contract (source only)

The EVM contract source is in `contracts/src/VexaDemoRegistry.sol`. It stores a public record containing the creator, recipient address, arbitrary six-decimal demonstration quantity, creation time, and expiry time. It emits a `DemoRecordCreated` event containing the EVM chain ID. The amount is demonstration metadata only.

The contract has no ERC-20 interface and no token transfer, mint, approval, custody, or burn functions. Expiry is a logical status: the on-chain record remains permanent and visible on the chain after its expiry time. It is not deleted or hidden from block explorers.

The source is not yet deployed or independently audited. A separate deployment and verification is required on each EVM network (Ethereum, BNB Smart Chain, Polygon, Arbitrum, and Base). TRON requires a separate TVM-compatible deployment and wallet/RPC integration. Do not enable frontend transaction submission until each deployment address, chain ID, verified source, and transaction flow have been checked.


## USDŦ — custom token source
A separate custom fixed-supply ERC-20 source is available at `contracts/src/VexaUSDToken.sol`. Its exact token name is `USDŦ`, symbol is `USDŦ`, and decimals are 6. The constructor assigns the chosen initial supply to a treasury; there is no post-deployment mint, burn, freeze, blacklist, or upgrade function. Holders can transfer this custom asset and pay native network gas. It is not official Tether USDT and has no guaranteed peg, redemption, or exchange acceptance.

EVM deployment targets are recorded in `contracts/networks.json`. All addresses remain null and all networks remain disabled until a deployment is signed, verified on its explorer, and tested. TRON requires its own TRC-20 implementation and deployment. Wallet recognition is wallet-specific; exchanges must explicitly support the exact USDŦ contract and network before deposits are attempted.
