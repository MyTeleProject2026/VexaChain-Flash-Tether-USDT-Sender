# Internal Restricted Credit Ledger

## Purpose and boundary

The internal restricted-credit ledger records temporary, VexaChain-only account entries. It is not a token, is not USDT, is not backed by a blockchain transfer, and is not an exchange deposit. It must never be described or displayed as a genuine wallet token balance.

An entry does not:
- mint, transfer, or burn USDT;
- change a balance in MetaMask, TronLink, Trust Wallet, Coinbase Wallet, or another external wallet;
- credit an exchange account or bypass its deposit verification;
- create a redemption right, withdrawal right, or transferable asset.

The API and user interface return the explicit type `INTERNAL_RESTRICTED_CREDIT`, the fixed label `VexaChain Restricted Credit (NOT USDT)`, and external-balance effects set to `none`.

## Lifecycle

- **active** — visible only inside the authenticated VexaChain account.
- **expired** — automatically changed after `expires_at` by the one-minute expiry reconciler and on relevant reads.
- **reversed** — an administrator can reverse an active, unexpired entry. Reversal is one-way.

Each issue, expiry, and reversal appends an immutable row to `internal_credit_ledger_events`. Administrator actions are also written to `admin_audit_logs`.

## API

All endpoints require the existing JWT authentication.

### User
- `GET /api/internal-credits` — returns the authenticated user's entries. Only role `user` is accepted.

### Administrator
- `GET /api/admin/internal-credits` — lists the latest 500 entries.
- `POST /api/admin/internal-credits` — issues an entry to an EVM wallet account.

Example request:

```json
{
  "recipientWallet": "0x1111111111111111111111111111111111111111",
  "network": "ethereum",
  "amount": "100.00",
  "durationSeconds": 86400,
  "reason": "Temporary internal demonstration credit"
}
```

The recipient is associated with a VexaChain wallet account. If that wallet has not registered before, a wallet-account row is created; the owner must still authenticate with the wallet to access the account.

- `POST /api/admin/internal-credits/:creditId/reverse` — reverses an active, unexpired entry. An optional reason may be included.

Supported network labels for this internal ledger are Ethereum, BNB Smart Chain, Polygon, Arbitrum One, and Base. The label is account metadata only; no chain transaction is made.

## Operational requirements

- Keep administrator credentials and JWT secrets in server-side secret storage.
- Restrict administrator access and monitor the audit log.
- Treat these entries as restricted, non-transferable demonstration/account records.
- Do not connect this ledger to token-balance APIs, withdrawal processing, P2P trading, exchange deposit reconciliation, or external transfer routes.
- External exchange credits require that exchange's explicit authorization and independently confirmed API response. The internal ledger is not a substitute.
