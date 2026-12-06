# VexaChain — VEXA-DEMO temporary ledger

VexaChain DEMO mode creates temporary **off-chain demonstration records** for EVM wallet addresses. The asset is named **VexaChain Demo Token (VEXA-DEMO)**. It is not Tether, USDT, a blockchain token, proof of funds, or redeemable value.

## Existing services retained
- `backend/`: Express API, PostgreSQL persistence, signed-wallet authentication, demo issuance and expiry API, administrator API.
- `frontend-user/`: React wallet connection, VEXA-DEMO creation, balance view and activity.
- `frontend-administrator-panel/`: separate administrator login, demo issuance reporting, wallet directory, audit log and read-only legacy transfer history.
- `render.yaml`: existing three-service Render configuration.

## DEMO behavior

Wallet connection is provided by the Reown AppKit 1.8.24 with the wallet package's Zod dependency pinned to patched 4.6.6+.
- Connect an EVM wallet using Reown AppKit / WalletConnect.
- Authenticate wallet ownership using a one-time EIP-191 signature. The signature does not authorize a token transfer.
- Create a VEXA-DEMO ledger record for an EVM recipient address.
- Supported durations: 1h, 6h, 12h, 24h, 3d, 7d and 30d.
- Active demo balances are aggregated by recipient address and expire automatically.
- No genuine USDT, treasury reserve, platform purchase fee, private key, token approval or blockchain transaction is used.
- This off-chain release does not charge network gas and does not change balances shown by MetaMask, Trust Wallet, Coinbase Wallet, explorers or exchanges. Recipient records are visible in the VexaChain demo ledger only.

## Asset and safety boundaries
VEXA-DEMO is separate from Tether. It must not use Tether's name, ticker, logo, contract address or token metadata. It cannot be transferred, traded, withdrawn, redeemed or represented as payment or proof of funds. The API and UI label the record as a simulation.

The previous genuine-USDT transaction rows remain in the database for audit continuity and are displayed read-only in the administrator panel. The old transaction-confirmation API now returns HTTP 410 in DEMO mode.

## Render and Neon
The existing Render services and Neon production database are preserved. The backend creates the additive `demo_issuances` table and indexes during normal startup; existing user, nonce, transaction and audit tables are not dropped or rewritten.

Required backend variables: `DATABASE_URL`, `JWT_SECRET` (at least 32 random characters), `ADMIN_USERNAME`, `ADMIN_PASSWORD_HASH`, and `ALLOWED_ORIGINS`. `ETHEREUM_RPC_URL` is no longer required for DEMO ledger operation. The user frontend requires `VITE_WALLETCONNECT_PROJECT_ID` and `VITE_API_BASE_URL`; the administrator frontend requires `VITE_API_BASE_URL`.

Never commit secrets, database URLs, RPC keys, private keys or seed phrases.