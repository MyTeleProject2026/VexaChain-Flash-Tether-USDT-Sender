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
