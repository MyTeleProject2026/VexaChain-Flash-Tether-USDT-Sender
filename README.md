# VexaChain

VexaChain is scoped to a temporary visibility **demonstration registry**. It creates a time-limited record associated with a recipient address and selected network. It does not create, mint, transfer, simulate, or represent genuine USDT.

## Product boundary
- One user workflow: connect an EVM wallet to authenticate, select a recipient network, enter a recipient address and demonstration quantity, choose a duration, and create a VexaChain record.
- Supported recipient address formats: Ethereum, BNB Smart Chain, TRON, Polygon, Arbitrum, and Base.
- Supported durations: 1 hour, 6 hours, 12 hours, 24 hours, 3 days, 7 days, and 30 days.
- Expiry changes the record's status in VexaChain only.
- No external wallet balance is modified.
- No token is deployed or transferred.
- No exchange deposit is created or credited.
- No on-chain transaction is submitted by the current application.

The record's quantity is demonstration metadata only and has no monetary or token value. It must never be described as USDT, a wallet balance, proof of funds, or a deposit.

## Services
- `backend/`: Express API, PostgreSQL persistence, EVM wallet-signature authentication, registry endpoints, and administrator API.
- `frontend-user/`: React interface for creating and viewing temporary records.
- `frontend-administrator-panel/`: administrator login, record overview, wallet directory, registry table, and audit log.
- `contracts/src/VexaDemoRegistry.sol`: optional EVM on-chain metadata registry source only; not deployed or enabled by the current app.
- `contracts/MAINNET_DEPLOYMENT.md`: Ethereum Mainnet-only deployment and verification runbook.
- `render.yaml`: three Render services.
- `.github/workflows/ci.yml`: build and syntax checks.

## API
- `GET /health`: backend/database health.
- `GET /api/public/config`: enabled record metadata and network labels.
- `POST /api/auth/nonce`, `POST /api/auth/verify`: authenticate the creator's EVM wallet with a one-time signed message. No token approval or transaction is requested.
- `POST /api/registry/entries`: create a temporary record.
- `GET /api/registry/entries`: list the authenticated creator's records and update expired statuses.
- `POST /api/admin/login`: administrator sign-in.
- `GET /api/admin/overview`, `/api/admin/users`, `/api/admin/registry`, `/api/admin/audit`: administrator views.

## Deployment
1. Keep the existing Neon database and Render services.
2. Configure backend variables: `DATABASE_URL`, `JWT_SECRET` (at least 32 random characters), `ADMIN_USERNAME`, `ADMIN_PASSWORD_HASH` (bcrypt hash), and `ALLOWED_ORIGINS` (comma-separated frontend origins).
3. Configure `VITE_API_BASE_URL` on both frontends to the backend URL.
4. Configure `VITE_WALLETCONNECT_PROJECT_ID` on the user frontend.
5. Deploy the backend and both frontends; then verify `/health`, wallet sign-in, record creation, expiry, and administrator views.

Generate an administrator password hash from `backend/`:
```bash
node -e "const b=require('bcryptjs'); console.log(b.hashSync(process.argv[1], 12))" 'REPLACE_WITH_A_LONG_UNIQUE_PASSWORD'
```
Generate the JWT secret with `openssl rand -hex 32`. Never commit secrets, database URLs, RPC keys, private keys, or seed phrases.

## Contract status
`VexaDemoRegistry.sol` stores public demonstration metadata on the EVM chain where it is deployed. Each record includes a recipient network label, recipient address string, arbitrary six-decimal demo quantity, and logical expiry. This lets one EVM registry record refer to an Ethereum, BNB Smart Chain, TRON, Polygon, Arbitrum, or Base recipient address without pretending to transfer assets on that recipient network.

The contract has no ERC-20 interface and no token transfer, mint, approval, custody, or burn functions. Expiry is logical only; the permanent record remains public on its anchor chain and block explorers. The recipient wallet balance is not changed.

The contract source is not deployed or independently audited. The current user application still creates off-chain Neon records only and does not call the contract. Before enabling an on-chain anchor, deploy and independently review this metadata-only contract, verify the deployed bytecode and address, then implement and test receipt verification against that exact deployment. Never label an off-chain record as blockchain-anchored or as an external wallet balance.
