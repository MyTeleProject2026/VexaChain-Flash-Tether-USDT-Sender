# VexaChain — Mainnet USDT Wallet

Non-custodial Ethereum mainnet USDT sender. Transfers existing genuine USDT from the connected wallet; it does not mint, simulate, disguise, or expire tokens.

## Render services
- backend/: Express API and protected read-only admin endpoint.
- frontend-user/: Vite/React wallet dashboard.
- frontend-administrator-panel/: separate Vite/React operations console.
- render.yaml: deploys all three services independently.

Ethereum mainnet only. Official Tether ERC-20 contract: `0xdAC17F958D2ee523a2206206994597C13D831ec7`. Users sign transfers in their own wallet; gas is paid in ETH. No custody or platform transfer fee. Other networks are disabled pending contract verification.

Deploy with Render Blueprint. Set backend `ADMIN_API_TOKEN` secret and `VITE_API_BASE_URL` on both static sites. Never commit secrets. Transactions are irreversible; verify recipient, amount, chain and contract before signing. Not a proof-of-funds generator.
