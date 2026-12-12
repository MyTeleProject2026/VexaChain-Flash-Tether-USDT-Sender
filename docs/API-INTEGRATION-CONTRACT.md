# VexaChain API integration contract

This document describes the currently implemented API behavior. It is intentionally explicit about the difference between VexaChain demonstration records and actual on-chain USDT settlement.

## Product boundary

- A `registry_entry` is a temporary VexaChain demonstration/visibility record. It is not a token, deposit, exchange credit, wallet balance, or settlement.
- A `settlement_verification` is recorded only after the backend independently verifies a transfer event for the issuer-published USDT contract on a supported chain.
- No endpoint in this API mints USDT, creates an exchange ledger credit, or changes an external wallet balance.
- External exchange credits require an exchange-approved API integration. No generic RPC endpoint can create an exchange account deposit.

## Authentication

### EVM wallet
1. `POST /api/auth/nonce` with `{ "address": "0x..." }`.
2. Sign the exact returned `message` with the wallet's personal-sign function.
3. `POST /api/auth/verify` with `{ "address", "message", "signature" }`.
4. Send the returned JWT as `Authorization: Bearer <token>`.

### TRON wallet
1. `POST /api/auth/tron/nonce` with `{ "address": "T..." }`.
2. Sign the exact returned TIP-191 message (not a transaction).
3. `POST /api/auth/tron/verify` with `{ "address", "message", "signature" }`.
4. Send the returned JWT as a bearer token.

Challenges expire after ten minutes and are single-use.

## Sender endpoints

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/me` | Authenticated wallet profile |
| POST | `/api/registry/entries` | Create a clearly labelled demonstration record |
| GET | `/api/registry/entries` | List the sender's demonstration records; reconcile expiration |
| POST | `/api/registry/entries/:id/confirm-anchor` | Verify an optional Ethereum registry commitment; not a token transfer |
| GET | `/api/settlements` | List independently verified transfers |
| POST | `/api/settlements/verify-ethereum-usdt` | Verify a real Ethereum USDT transfer from the authenticated EVM wallet |
| POST | `/api/settlements/verify-tron-usdt` | Verify a real TRON USDT transfer from the authenticated TRON wallet |

### Demonstration record request

```json
{
  "network": "tron",
  "recipientAddress": "T...",
  "demoAmount": "25.00",
  "durationSeconds": 86400
}
```

The response is labelled `DEMONSTRATION ONLY — NOT USDT`, returns `blockchainAnchor: not_submitted`, and states `walletBalanceEffect: none`. The expiry reconciler changes expired records to `expired`; it does not burn or move tokens.

## Administrator endpoints

All require an administrator bearer token.

| Method | Path | Purpose |
|---|---|---|
| POST | `/api/admin/login` | Authenticate using server-configured admin credentials |
| GET | `/api/admin/overview` | Counts of users and demonstration records |
| GET | `/api/admin/token-registry` | Issuer-published token reference metadata |
| GET | `/api/admin/network-health` | Read-only RPC health and chain identity checks |
| GET | `/api/admin/settings` | Read network, duration, amount-limit and metadata settings |
| PUT | `/api/admin/settings` | Update validated settings; action is audit logged |
| GET | `/api/admin/providers` | Configured provider metadata; no issuance implied |\n| GET | `/api/admin/providers/capabilities` | Explicit provider adapter readiness; currently reports configuration-only until a real adapter is registered |\n| PUT | `/api/admin/providers/:providerId` | Save provider metadata and secret reference; does not connect or issue credit |\n| GET | `/api/admin/users` | Wallet user list |
| GET | `/api/admin/registry` | Demonstration record monitoring; reconciles expiry |
| GET | `/api/admin/settlements` | Independently verified on-chain settlements |
| GET | `/api/admin/audit` | Administrator/system audit log |

## Database entities

- `users`: unique wallet identities.
- `wallet_nonces`: expiring single-use sign-in challenges.
- `registry_entries`: demonstration records, durations, expiry and optional commitment metadata.
- `settlement_verifications`: independently verified token transfer events, unique by network and transaction hash.
- `platform_settings`: administrator-controlled public settings.
- `admin_audit_logs`: settings changes, authentication events and expiry reconciliation.

## Current network scope

The demonstration registry recognizes Ethereum, BNB Smart Chain, TRON, Polygon, Arbitrum and Base address formats. Actual settlement verification currently has dedicated verifier endpoints for Ethereum and TRON only. RPC health is not proof of token settlement.

## Required checks before calling a release production-ready

1. Run `npm ci && npm test` in `backend/`.
2. Verify Render backend health returns HTTP 200 and database connected.
3. Verify both EVM and TRON wallet nonce/signature flows with test wallets.
4. Create a demonstration record and confirm it is labelled non-USDT, then verify expiry changes its status.
5. Verify Ethereum and TRON settlement endpoints reject wrong contract, sender, recipient, amount, failed receipt, insufficient confirmations and duplicate transaction hashes.
6. Verify admin settings updates are persisted and audit logged.
7. Test all frontend screens against the deployed API and inspect browser/network errors.
8. Before any exchange credit integration, obtain that exchange's official API specification and authorization. Implement and test its adapter in a sandbox first. Never treat request acceptance as a credited deposit; only the institution's independently confirmed status is authoritative.

## Secrets and key management

- Never store user wallet private keys or seed phrases.
- Keep JWT secrets, database credentials, and provider API credentials in server-side secret storage.
- Do not put exchange API secrets in browser code or administrator-visible settings responses.
- No private key is required to configure read-only RPC health checks or verify an already-submitted transaction.


## External-credit provider readiness

Provider configuration is not provider integration. The administrator may save an institution's documented API base URL, supported networks and a server-side secret reference. The current backend does not include a concrete institution-specific adapter, so `GET /api/admin/providers/capabilities` reports `adapterRegistered: false`, `connectionStatus: adapter_not_implemented`, and `externalCreditAvailable: false`. This is intentional: no provider credit can be claimed until a documented, authorized adapter is implemented, tested against the institution's sandbox, and verifies the institution's independent credit-status response.
