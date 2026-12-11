# VexaChain settlement state machine

## Scope

This state machine governs real, verifiable settlement and VexaChain-only temporary records. It must never present an unbacked record as a genuine USDT wallet balance or exchange deposit.

## Separate record types

### Application record

A VexaChain-only record is stored in the application database. It is not an ERC-20/TRC-20 transfer, not an exchange deposit, and must be labelled as a VexaChain record anywhere it is shown.

Allowed lifecycle:

`created -> active -> expired`

Alternative terminal states:

`cancelled`, `rejected`

The expiration worker may transition `active -> expired` only when the server-side expiry timestamp has passed. Expiration changes the application record only; it never burns, reverses, or removes an on-chain token.

### Blockchain settlement

A genuine token settlement is accepted only after independent verification against the configured chain and issuer-published token contract.

Lifecycle:

`requested -> submitted -> confirming -> confirmed`

Failure paths:

`rejected`, `failed`, `reverted`, `expired`

Rules:

- `requested` is not proof of a transaction.
- `submitted` requires a transaction hash returned by the wallet/provider.
- `confirming` requires a successful transaction receipt and matching token Transfer event.
- `confirmed` requires the configured confirmation threshold.
- Verify chain ID, token contract, event signature, sender, recipient, amount, transaction status, and confirmation depth.
- Enforce uniqueness on (chain_id, transaction_hash, log_index).
- Never infer settlement from an RPC health check, token price, token metadata, or a provider's HTTP 200 response.
- A failed or reverted transaction must never be displayed as a completed deposit.

### Exchange deposit

Exchange credit is a separate institution-controlled state:

`not_requested -> submitted -> processing -> credited`

Failure paths:

`rejected`, `failed`, `returned`

Rules:

- An exchange deposit address and network must be obtained from the authenticated exchange account or its official API.
- `processing` is not `credited`.
- Only the exchange's authenticated deposit-status API or official account ledger can confirm `credited`.
- Store the exchange's deposit identifier, asset, network, amount, and status response reference.
- Never claim a CEX credit from an on-chain transaction alone; the exchange may require confirmations, compliance review, or may reject the deposit.
- Do not implement undocumented private endpoints or bypass exchange controls.

## Temporary validity

Temporary validity may apply to a VexaChain-only application record or to an institution's own explicitly authorized restricted-credit product. It cannot make an ordinary USDT transfer expire or disappear from a public blockchain.

The application expiration worker must:

1. Select only active records whose expires_at is in the past.
2. Use a transaction/row lock to avoid duplicate processing.
3. Transition the record to expired exactly once.
4. Append an immutable audit event.
5. Preserve all transaction hashes and settlement evidence.
6. Be idempotent across restarts and multiple worker instances.

## Suggested database invariants

- Amounts are stored as integer base units or exact decimal strings; never floating point.
- Chain ID and token contract are mandatory for blockchain settlements.
- Provider and exchange identifiers are mandatory for institution-controlled credits.
- External transaction and deposit IDs have unique constraints in their provider namespace.
- Every state transition stores actor, previous state, new state, timestamp, and reason.
- Admin configuration changes are audit logged.
- Secrets are never returned by admin read APIs and never stored in browser storage.
- No user seed phrase or wallet private key is collected or persisted.

## Acceptance tests

1. A VexaChain-only record is visibly identified as an application record, never as an external USDT deposit.
2. An application record expires exactly once and remains in audit history.
3. A transaction hash with wrong chain ID or token contract is rejected.
4. A failed receipt, missing Transfer event, wrong recipient, or wrong amount is rejected.
5. Duplicate chain event ingestion is idempotent.
6. A CEX deposit remains processing until the official exchange API confirms credit.
7. An exchange API error or timeout never becomes credited.
8. Expiration of an application record never alters a blockchain settlement.
9. Admin changes to networks, contracts, confirmation thresholds, and provider settings are audited.
10. No admin or backend feature requests a sender's private key.

## Integration gate

A production exchange adapter cannot be completed without the exact exchange, its official API documentation, and credentials with the required authorized scopes. Keep the adapter disabled until those are available. Do not substitute guessed endpoints or generic RPC calls.
