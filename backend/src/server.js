import express from "express";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import pg from "pg";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { randomBytes } from "node:crypto";
import { getAddress, verifyMessage, isHexString, formatUnits } from "ethers";
import { createRecordCommitment, encryptRecordSalt, loadRecordEncryptionKey, decryptRecordSalt } from "./record-commitment.js";
import { Contract, JsonRpcProvider } from "ethers";
import { REGISTRY_ABI, verifyRegistryAnchor } from "./registry-receipt.js";
import { validateRecipientAddress, publicNetworkCapabilities } from "./network-adapters.js";
import { getMainnetRpcHealth } from "./rpc-health.js";
import { getOfficialUsdtReferences, OFFICIAL_USDT_REFERENCES } from "./official-token-registry.js";
import { verifyErc20Transfer } from "./erc20-settlement-verifier.js";
import { isValidTronAddress, recoverTronMessageAddress } from "./tron-auth.js";
import { encodeTronAddressParameter, decodeTronUint256Result, formatTronUnits } from "./tron-usdt-balance.js";
import { normalizeProviderConfig, providerConfigPublicView } from "./authorized-credit-provider-config.js";

const { Pool } = pg;
const app = express();
const port = process.env.PORT || 10000;
const databaseUrl = new URL(process.env.DATABASE_URL);
databaseUrl.searchParams.set("sslmode", (databaseUrl.hostname === "localhost" || databaseUrl.hostname === "127.0.0.1") ? "disable" : "verify-full");
const pool = new Pool({ connectionString: databaseUrl.toString() });
const allowedOrigins = (process.env.ALLOWED_ORIGINS || "").split(",").map(x => x.trim()).filter(Boolean);
app.set("trust proxy", 1);
app.use(helmet());
app.use(cors({ origin(origin, done) { if (!origin || allowedOrigins.includes(origin)) return done(null, true); return done(new Error("Origin not allowed")); } }));
app.use(express.json({ limit: "24kb" }));

const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 25, standardHeaders: "draft-7", legacyHeaders: false });
const writeLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 40, standardHeaders: "draft-7", legacyHeaders: false });
const rpcReadLimiter = rateLimit({ windowMs: 60 * 1000, limit: 30, standardHeaders: "draft-7", legacyHeaders: false });
const REGISTRY_NETWORKS = new Set(["ethereum", "bsc", "tron", "polygon", "arbitrum", "base"]);
const REGISTRY_DURATIONS = new Set([3600, 21600, 43200, 86400, 259200, 604800, 2592000]);

async function initialize() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id BIGSERIAL PRIMARY KEY,
      wallet_address VARCHAR(42) UNIQUE NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS wallet_nonces (
      wallet_address VARCHAR(42) PRIMARY KEY,
      nonce VARCHAR(128) NOT NULL,
      expires_at TIMESTAMPTZ NOT NULL
    );
    CREATE TABLE IF NOT EXISTS registry_entries (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id BIGINT NOT NULL REFERENCES users(id),
      network VARCHAR(32) NOT NULL,
      recipient_address VARCHAR(128) NOT NULL,
      demo_amount NUMERIC(36,6) NOT NULL CHECK (demo_amount > 0),
      duration_seconds INTEGER NOT NULL CHECK (duration_seconds IN (3600,21600,43200,86400,259200,604800,2592000)),
      status VARCHAR(32) NOT NULL DEFAULT 'awaiting_anchor' CHECK (status IN ('awaiting_anchor','anchored','expired','failed')),
      anchor_tx_hash VARCHAR(128),
      commitment_version VARCHAR(32),
      commitment_hash VARCHAR(66),
      salt_ciphertext TEXT,
      salt_iv VARCHAR(24),
      salt_tag VARCHAR(32),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      expires_at TIMESTAMPTZ NOT NULL,
      CHECK (expires_at > created_at)
    );
    ALTER TABLE registry_entries ADD COLUMN IF NOT EXISTS commitment_version VARCHAR(32);
    ALTER TABLE registry_entries ADD COLUMN IF NOT EXISTS commitment_hash VARCHAR(66);
    ALTER TABLE registry_entries ADD COLUMN IF NOT EXISTS salt_ciphertext TEXT;
    ALTER TABLE registry_entries ADD COLUMN IF NOT EXISTS salt_iv VARCHAR(24);
    ALTER TABLE registry_entries ADD COLUMN IF NOT EXISTS salt_tag VARCHAR(32);
    CREATE TABLE IF NOT EXISTS settlement_verifications (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id BIGINT NOT NULL REFERENCES users(id),
      network VARCHAR(32) NOT NULL CHECK (network IN ('ethereum','tron')),
      tx_hash VARCHAR(66) NOT NULL,
      sender_address VARCHAR(42) NOT NULL,
      recipient_address VARCHAR(42) NOT NULL,
      token_address VARCHAR(42) NOT NULL,
      amount NUMERIC(36,6) NOT NULL CHECK (amount > 0),
      token_decimals SMALLINT NOT NULL CHECK (token_decimals BETWEEN 0 AND 36),
      block_number BIGINT NOT NULL,
      confirmations INTEGER NOT NULL CHECK (confirmations >= 1),
      verification VARCHAR(64) NOT NULL CHECK (verification IN ('confirmed_erc20_transfer_event','confirmed_trc20_transfer_event')),
      verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(network, tx_hash)
    );
    ALTER TABLE settlement_verifications DROP CONSTRAINT IF EXISTS settlement_verifications_network_check;
    ALTER TABLE settlement_verifications ADD CONSTRAINT settlement_verifications_network_check CHECK (network IN ('ethereum','tron'));
    ALTER TABLE settlement_verifications DROP CONSTRAINT IF EXISTS settlement_verifications_verification_check;
    ALTER TABLE settlement_verifications ADD CONSTRAINT settlement_verifications_verification_check CHECK (verification IN ('confirmed_erc20_transfer_event','confirmed_trc20_transfer_event'));
    CREATE INDEX IF NOT EXISTS settlement_verifications_user_created_idx ON settlement_verifications(user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS registry_entries_user_created_idx ON registry_entries(user_id, created_at DESC);
    CREATE UNIQUE INDEX IF NOT EXISTS registry_entries_anchor_tx_hash_unique ON registry_entries(anchor_tx_hash) WHERE anchor_tx_hash IS NOT NULL;
    CREATE INDEX IF NOT EXISTS registry_entries_expiry_idx ON registry_entries(expires_at);
    CREATE TABLE IF NOT EXISTS admin_audit_logs (
      id BIGSERIAL PRIMARY KEY,
      action VARCHAR(80) NOT NULL,
      actor VARCHAR(160) NOT NULL,
      details JSONB NOT NULL DEFAULT '{}'::jsonb,
      ip_address VARCHAR(64),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS admin_audit_created_idx ON admin_audit_logs(created_at DESC);
    CREATE TABLE IF NOT EXISTS platform_settings (
      id SMALLINT PRIMARY KEY CHECK (id = 1),
      settings JSONB NOT NULL,
      updated_by VARCHAR(160) NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS authorized_credit_provider_configs (
      provider_id VARCHAR(64) PRIMARY KEY,
      display_name VARCHAR(120) NOT NULL,
      integration_type VARCHAR(40) NOT NULL CHECK (integration_type IN ('documented_api','exchange_credit_api','institutional_facility')),
      api_base_url TEXT,
      secret_env_var VARCHAR(128),
      supported_networks JSONB NOT NULL CHECK (jsonb_typeof(supported_networks) = 'array'),
      enabled BOOLEAN NOT NULL DEFAULT FALSE,
      updated_by VARCHAR(160) NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS internal_restricted_credits (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id BIGINT NOT NULL REFERENCES users(id),
      recipient_wallet VARCHAR(42) NOT NULL,
      network VARCHAR(32) NOT NULL CHECK (network IN ('ethereum','bsc','tron','polygon','arbitrum','base')),
      amount NUMERIC(36,18) NOT NULL CHECK (amount > 0),
      asset_label VARCHAR(100) NOT NULL DEFAULT 'VexaChain Restricted Credit (NOT USDT)',
      status VARCHAR(16) NOT NULL DEFAULT 'active' CHECK (status IN ('active','expired','reversed')),
      reason VARCHAR(500) NOT NULL,
      created_by VARCHAR(160) NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      expires_at TIMESTAMPTZ NOT NULL,
      reversed_at TIMESTAMPTZ,
      reversed_by VARCHAR(160),
      CHECK (expires_at > created_at),
      CHECK ((status = 'reversed' AND reversed_at IS NOT NULL AND reversed_by IS NOT NULL) OR status <> 'reversed')
    );
    CREATE INDEX IF NOT EXISTS internal_restricted_credits_user_idx ON internal_restricted_credits(user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS internal_restricted_credits_expiry_idx ON internal_restricted_credits(expires_at) WHERE status='active';
    CREATE TABLE IF NOT EXISTS internal_credit_ledger_events (
      id BIGSERIAL PRIMARY KEY,
      credit_id UUID NOT NULL REFERENCES internal_restricted_credits(id),
      event_type VARCHAR(24) NOT NULL CHECK (event_type IN ('issued','expired','reversed')),
      actor VARCHAR(160) NOT NULL,
      details JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS internal_credit_ledger_events_credit_idx ON internal_credit_ledger_events(credit_id, created_at);
    INSERT INTO platform_settings(id, settings, updated_by)
    VALUES (1, jsonb_build_object(
      'enabledNetworks', jsonb_build_array('ethereum','bsc','tron','polygon','arbitrum','base'),
      'allowedDurationsSeconds', jsonb_build_array(3600,21600,43200,86400,259200,604800,2592000),
      'maxDemoAmount', '1000000',
      'tokenContracts', jsonb_build_object()
    ), 'system:defaults')
    ON CONFLICT (id) DO NOTHING;
  `);
}

async function reconcileExpiredRecords() {
  const result = await pool.query(
    `WITH expired AS (
      UPDATE registry_entries
      SET status = 'expired'
      WHERE expires_at <= NOW() AND status IN ('awaiting_anchor', 'anchored')
      RETURNING id, user_id, network, expires_at, anchor_tx_hash
    ), audited AS (
      INSERT INTO admin_audit_logs(action, actor, details)
      SELECT 'registry.expired', 'system:expiry-reconciler',
        jsonb_build_object('entryId', id, 'userId', user_id, 'network', network,
          'expiredAt', expires_at, 'anchorVerified', anchor_tx_hash IS NOT NULL)
      FROM expired RETURNING id
     ) SELECT COUNT(*)::int AS count FROM expired`
  );
  return result.rows[0]?.count ?? 0;
}
async function reconcileExpiredInternalCredits() {
  const result = await pool.query(`
    WITH expired AS (
      UPDATE internal_restricted_credits
      SET status='expired'
      WHERE status='active' AND expires_at <= NOW()
      RETURNING id, amount::text, network, user_id, expires_at
    )
    INSERT INTO internal_credit_ledger_events(credit_id,event_type,actor,details)
    SELECT id,'expired','system:internal-credit-expiry',
      jsonb_build_object('amount',amount,'network',network,'userId',user_id,'expiredAt',expires_at)
    FROM expired
    RETURNING credit_id
  `);
  return result.rowCount;
}

function issueToken(payload, expiresIn = "12h") {
  return jwt.sign(payload, process.env.JWT_SECRET, { expiresIn, issuer: "vexachain-api" });
}
function requireAuth(req, res, next) {
  try {
    const value = req.headers.authorization || "";
    if (!value.startsWith("Bearer ")) return res.status(401).json({ error: "Authentication required." });
    req.identity = jwt.verify(value.slice(7), process.env.JWT_SECRET, { issuer: "vexachain-api" });
    next();
  } catch {
    return res.status(401).json({ error: "Session expired or invalid." });
  }
}
function requireAdmin(req, res, next) {
  requireAuth(req, res, () => req.identity.role === "admin" ? next() : res.status(403).json({ error: "Administrator access required." }));
}
function validAddress(value) {
  try { return getAddress(value); } catch { return null; }
}
function validRegistryRecipient(network, value) {
  if (typeof value !== "string" || value.length > 128) return false;
  return validateRecipientAddress(network, value).valid;
}
const DEFAULT_SETTINGS = Object.freeze({
  enabledNetworks: [...REGISTRY_NETWORKS],
  allowedDurationsSeconds: [...REGISTRY_DURATIONS],
  maxDemoAmount: "1000000",
  tokenContracts: {}
});
async function getPlatformSettings() {
  const q = await pool.query("SELECT settings,updated_by,updated_at FROM platform_settings WHERE id=1");
  return q.rows[0] ?? { settings: DEFAULT_SETTINGS, updated_by: "system:defaults", updated_at: null };
}
function validatePlatformSettings(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return "Settings object is required.";
  const networks = input.enabledNetworks;
  if (!Array.isArray(networks) || networks.length < 1 || networks.some(n => !REGISTRY_NETWORKS.has(n)) || new Set(networks).size !== networks.length) return "Enabled networks must be a unique non-empty subset of supported networks.";
  const durations = input.allowedDurationsSeconds;
  if (!Array.isArray(durations) || durations.length < 1 || durations.some(n => !REGISTRY_DURATIONS.has(Number(n))) || new Set(durations.map(Number)).size !== durations.length) return "Durations must be a unique non-empty subset of supported durations.";
  if (typeof input.maxDemoAmount !== "string" || !/^(?=.*[1-9])\d{1,12}(?:\.\d{1,6})?$/.test(input.maxDemoAmount)) return "Maximum demonstration amount must be a positive decimal with up to six places.";
  if (input.tokenContracts === null || typeof input.tokenContracts !== "object" || Array.isArray(input.tokenContracts)) return "Token contract metadata must be an object.";
  for (const [network, address] of Object.entries(input.tokenContracts)) {
    if (!REGISTRY_NETWORKS.has(network) || typeof address !== "string" || address.length > 128) return "Token contract metadata contains an unsupported network or invalid value.";
    if (address && !validRegistryRecipient(network, address)) return "Token contract address format does not match its network.";
  }
  return null;
}

app.get("/health", async (_, res) => {
  try {
    await pool.query("SELECT 1");
    res.json({ ok: true, database: "connected", service: "vexachain-temporary-registry" });
  } catch {
    res.status(503).json({ ok: false, database: "unavailable" });
  }
});

app.get("/api/public/config", async (_, res, next) => {
  try {
    const { settings } = await getPlatformSettings();
    const enabled = new Set(settings.enabledNetworks || []);
    res.json({
      mode: "temporary-visibility-registry",
      networks: publicNetworkCapabilities().map(n => ({ ...n, enabled: enabled.has(n.id) })),
      durationsSeconds: settings.allowedDurationsSeconds || [],
      maxDemoAmount: settings.maxDemoAmount,
      tokenContractsConfigured: Object.keys(settings.tokenContracts || {}).length,
      recordType: "DEMONSTRATION ONLY — NOT USDT",
      blockchainSubmission: false,
      walletBalanceEffect: "none"
    });
  } catch (e) { next(e); }
});

app.get("/api/public/token-references", (_, res) => {
  res.json({
    assets: getOfficialUsdtReferences(),
    source: "Tether supported-protocols documentation",
    sourceUrl: "https://tether.to/en/supported-protocols/",
    purpose: "issuer identity/reference metadata",
    transactionSubmission: false,
    walletBalanceEffect: "none",
    warning: "A listed contract reference identifies an asset; it does not create, fund, transfer, or guarantee an external wallet or exchange credit."
  });
});

app.get("/api/token-balances/ethereum-usdt", requireAuth, rpcReadLimiter, async (req, res, next) => {
  try {
    if (req.identity.role !== "user") return res.status(403).json({ error: "User account required." });
    const wallet = validAddress(req.query.address || req.identity.wallet);
    if (!wallet) return res.status(400).json({ error: "A valid EVM wallet address is required." });
    const token = OFFICIAL_USDT_REFERENCES.find(item => item.network === "ethereum" && item.verification === "issuer_published");
    if (!token?.contractAddress || token.decimals !== 6) return res.status(503).json({ error: "The issuer-published Ethereum USDt reference is unavailable or incomplete." });
    const rpcUrl = process.env.ETHEREUM_MAINNET_RPC_URL || "https://ethereum-rpc.publicnode.com";
    const provider = new JsonRpcProvider(rpcUrl, 1, { staticNetwork: true });
    const network = await provider.getNetwork();
    if (network.chainId !== 1n) return res.status(503).json({ error: "RPC endpoint is not connected to Ethereum mainnet." });
    const contract = new Contract(token.contractAddress, [
      "function balanceOf(address) view returns (uint256)",
      "function decimals() view returns (uint8)"
    ], provider);
    const [rawBalance, onChainDecimals, blockNumber] = await Promise.all([
      contract.balanceOf(wallet),
      contract.decimals(),
      provider.getBlockNumber()
    ]);
    if (Number(onChainDecimals) !== token.decimals) return res.status(503).json({ error: "On-chain token decimals do not match the issuer reference." });
    res.json({
      network: "ethereum",
      chainId: 1,
      asset: "USDt",
      issuer: "Tether",
      tokenAddress: token.contractAddress,
      walletAddress: wallet,
      rawBalance: rawBalance.toString(),
      balance: formatUnits(rawBalance, token.decimals),
      decimals: token.decimals,
      blockNumber,
      source: process.env.ETHEREUM_MAINNET_RPC_URL ? "configured_rpc" : "public_read_only_fallback",
      verification: "live_on_chain_balance_of",
      transactionSubmission: false,
      balanceMutation: false,
      exchangeDepositCredit: false,
      note: "This is a read-only on-chain token balance. It does not submit a transfer or guarantee exchange deposit acceptance."
    });
  } catch (e) {
    next(e);
  }
});

app.get("/api/token-balances/tron-usdt", requireAuth, rpcReadLimiter, async (req, res, next) => {
  try {
    if (req.identity.role !== "user" || req.identity.chain !== "tron") {
      return res.status(403).json({ error: "Sign in with your TRON wallet to check a TRON USDt balance." });
    }
    const wallet = req.query.address || req.identity.wallet;
    if (!isValidTronAddress(wallet)) return res.status(400).json({ error: "A valid TRON Mainnet wallet address is required." });
    if (wallet !== req.identity.wallet) return res.status(403).json({ error: "The requested address must match the authenticated TRON wallet." });

    const token = OFFICIAL_USDT_REFERENCES.find(item => item.network === "tron" && item.verification === "issuer_published");
    if (!token?.contractAddress || token.decimals !== 6) {
      return res.status(503).json({ error: "The issuer-published TRON USDt reference is unavailable or incomplete." });
    }
    const rpcUrl = process.env.TRON_MAINNET_RPC_URL || "https://api.trongrid.io";
    let endpoint;
    try { endpoint = new URL(rpcUrl); } catch { return res.status(503).json({ error: "TRON Mainnet RPC configuration is invalid." }); }
    if (endpoint.protocol !== "https:") return res.status(503).json({ error: "TRON Mainnet RPC must use HTTPS." });

    // Read from TRON's solidity node so the reported balance reflects solidified state.
    const callConstant = async (functionSelector, parameter = "") => {
      const response = await fetch(new URL("/walletsolidity/triggerconstantcontract", endpoint), {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(process.env.TRON_MAINNET_RPC_API_KEY ? { "TRON-PRO-API-KEY": process.env.TRON_MAINNET_RPC_API_KEY } : {})
        },
        body: JSON.stringify({
          owner_address: wallet,
          contract_address: token.contractAddress,
          function_selector: functionSelector,
          ...(parameter ? { parameter } : {}),
          visible: true
        }),
        signal: AbortSignal.timeout(10000)
      });
      if (!response.ok) throw new Error("TRON Mainnet solidified constant-call request failed.");
      const payload = await response.json();
      if (payload?.result?.result !== true || !Array.isArray(payload.constant_result) || typeof payload.constant_result[0] !== "string") {
        throw new Error("TRON Mainnet solidity node did not return a valid USDt constant-call result.");
      }
      return payload.constant_result[0];
    };
    const blockResponse = await fetch(new URL("/walletsolidity/getnowblock", endpoint), {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(process.env.TRON_MAINNET_RPC_API_KEY ? { "TRON-PRO-API-KEY": process.env.TRON_MAINNET_RPC_API_KEY } : {})
      },
      body: "{}",
      signal: AbortSignal.timeout(10000)
    });
    if (!blockResponse.ok) throw new Error("TRON Mainnet solidified block request failed.");
    const blockPayload = await blockResponse.json();
    const blockNumber = blockPayload?.block_header?.raw_data?.number;
    if (!Number.isSafeInteger(blockNumber) || blockNumber < 0) {
      throw new Error("TRON Mainnet solidity node returned an invalid solidified block height.");
    }
    const [rawBalance, rawDecimals] = await Promise.all([
      callConstant("balanceOf(address)", encodeTronAddressParameter(wallet)),
      callConstant("decimals()")
    ]);
    const balanceValue = decodeTronUint256Result(rawBalance);
    const decimalsValue = decodeTronUint256Result(rawDecimals);
    if (decimalsValue !== BigInt(token.decimals)) {
      return res.status(503).json({ error: "On-chain TRON USDt decimals do not match the issuer reference." });
    }
    res.json({
      network: "tron",
      asset: "USDt",
      issuer: "Tether",
      tokenAddress: token.contractAddress,
      walletAddress: wallet,
      rawBalance: balanceValue.toString(),
      balance: formatTronUnits(balanceValue, token.decimals),
      decimals: token.decimals,
      blockNumber,
      source: process.env.TRON_MAINNET_RPC_URL ? "configured_rpc_solidified" : "trongrid_solidified_read_only_fallback",
      verification: "solidified_on_chain_balance_of",
      transactionSubmission: false,
      balanceMutation: false,
      exchangeDepositCredit: false,
      note: "This is a read-only on-chain token balance. It does not submit a transfer or guarantee exchange deposit acceptance."
    });
  } catch (e) {
    next(e);
  }
});

app.post("/api/auth/nonce", authLimiter, async (req, res, next) => {
  try {
    const address = validAddress(req.body?.address);
    if (!address) return res.status(400).json({ error: "Valid EVM wallet address required for sign-in." });
    const nonce = randomBytes(24).toString("hex");
    await pool.query("DELETE FROM wallet_nonces WHERE expires_at <= NOW()");
    await pool.query(
      "INSERT INTO wallet_nonces(wallet_address,nonce,expires_at) VALUES($1,$2,NOW()+INTERVAL '10 minutes') ON CONFLICT(wallet_address) DO UPDATE SET nonce=EXCLUDED.nonce,expires_at=EXCLUDED.expires_at",
      [address, nonce]
    );
    res.json({
      nonce,
      message: `VexaChain registry sign-in\nWallet: ${address}\nNonce: ${nonce}\nPurpose: Authenticate to manage VexaChain demonstration records only. No token transfer, approval, or blockchain transaction is being requested.`
    });
  } catch (e) { next(e); }
});

app.post("/api/auth/verify", authLimiter, async (req, res, next) => {
  try {
    const address = validAddress(req.body?.address);
    const signature = req.body?.signature;
    const message = req.body?.message;
    if (!address || typeof signature !== "string" || typeof message !== "string" || !isHexString(signature)) {
      return res.status(400).json({ error: "Address, message and wallet signature are required." });
    }
    const row = await pool.query(
      "DELETE FROM wallet_nonces WHERE wallet_address=$1 AND expires_at>NOW() RETURNING nonce",
      [address]
    );
    if (!row.rowCount) return res.status(401).json({ error: "Sign-in challenge expired or already used. Request a new one." });
    const expected = `VexaChain registry sign-in\nWallet: ${address}\nNonce: ${row.rows[0].nonce}\nPurpose: Authenticate to manage VexaChain demonstration records only. No token transfer, approval, or blockchain transaction is being requested.`;
    if (message !== expected || getAddress(verifyMessage(message, signature)) !== address) {
      return res.status(401).json({ error: "Wallet signature could not be verified. Request a new sign-in challenge." });
    }
    const result = await pool.query(
      "INSERT INTO users(wallet_address) VALUES($1) ON CONFLICT(wallet_address) DO UPDATE SET last_seen_at=NOW() RETURNING id,wallet_address,created_at",
      [address]
    );
    res.json({ token: issueToken({ sub: String(result.rows[0].id), wallet: address, role: "user" }), user: result.rows[0] });
  } catch (e) { next(e); }
});


app.post("/api/auth/tron/nonce", authLimiter, async (req, res, next) => {
  try {
    const address = req.body?.address;
    if (!isValidTronAddress(address)) return res.status(400).json({ error: "Valid TRON Mainnet wallet address required for sign-in." });
    const nonce = randomBytes(24).toString("hex");
    await pool.query("DELETE FROM wallet_nonces WHERE expires_at <= NOW()");
    await pool.query(
      "INSERT INTO wallet_nonces(wallet_address,nonce,expires_at) VALUES($1,$2,NOW()+INTERVAL '10 minutes') ON CONFLICT(wallet_address) DO UPDATE SET nonce=EXCLUDED.nonce,expires_at=EXCLUDED.expires_at",
      [address, nonce]
    );
    const message = `VexaChain TRON registry sign-in
Wallet: ${address}
Nonce: ${nonce}
Purpose: Authenticate to verify existing TRON USDt transfers and manage VexaChain demonstration records only. No token transfer, approval, or blockchain transaction is being requested.`;
    res.json({ nonce, message, network: "tron-mainnet", signing: "TIP-191 message only; no transaction or fee" });
  } catch (e) { next(e); }
});

app.post("/api/auth/tron/verify", authLimiter, async (req, res, next) => {
  try {
    const address = req.body?.address;
    const signature = req.body?.signature;
    const message = req.body?.message;
    if (!isValidTronAddress(address) || typeof signature !== "string" || typeof message !== "string") {
      return res.status(400).json({ error: "Valid TRON address, message and signature are required." });
    }
    const row = await pool.query(
      "DELETE FROM wallet_nonces WHERE wallet_address=$1 AND expires_at>NOW() RETURNING nonce",
      [address]
    );
    if (!row.rowCount) return res.status(401).json({ error: "TRON sign-in challenge expired or already used. Request a new one." });
    const expected = `VexaChain TRON registry sign-in
Wallet: ${address}
Nonce: ${row.rows[0].nonce}
Purpose: Authenticate to verify existing TRON USDt transfers and manage VexaChain demonstration records only. No token transfer, approval, or blockchain transaction is being requested.`;
    if (message !== expected) return res.status(401).json({ error: "TRON sign-in message does not match the server challenge." });
    let recovered;
    try { recovered = recoverTronMessageAddress(expected, signature); }
    catch { return res.status(401).json({ error: "TRON wallet signature could not be verified. Request a new challenge." }); }
    if (recovered !== address) return res.status(401).json({ error: "TRON signature does not match the requested wallet." });
    const result = await pool.query(
      "INSERT INTO users(wallet_address) VALUES($1) ON CONFLICT(wallet_address) DO UPDATE SET last_seen_at=NOW() RETURNING id,wallet_address,created_at",
      [address]
    );
    res.json({ token: issueToken({ sub: String(result.rows[0].id), wallet: address, role: "user", chain: "tron" }), user: result.rows[0], network: "tron-mainnet" });
  } catch (e) { next(e); }
});

app.get("/api/me", requireAuth, async (req, res, next) => {
  try {
    if (req.identity.role !== "user") return res.status(403).json({ error: "User account required." });
    const q = await pool.query("SELECT id,wallet_address,created_at,last_seen_at FROM users WHERE id=$1", [req.identity.sub]);
    if (!q.rowCount) return res.status(404).json({ error: "User not found." });
    res.json({ user: q.rows[0] });
  } catch (e) { next(e); }
});

app.post("/api/registry/entries", requireAuth, writeLimiter, async (req, res, next) => {
  try {
    if (req.identity.role !== "user") return res.status(403).json({ error: "User account required." });
    const network = String(req.body?.network || "").toLowerCase();
    const recipient = req.body?.recipientAddress;
    const amount = req.body?.demoAmount;
    const duration = Number(req.body?.durationSeconds);
    const { settings } = await getPlatformSettings();
    if (!(settings.enabledNetworks || []).includes(network)) return res.status(400).json({ error: "This network is currently disabled by the administrator." });
    if (!validRegistryRecipient(network, recipient)) return res.status(400).json({ error: "Recipient address format does not match the selected network." });
    if (typeof amount !== "string" || !/^(?=.*[1-9])\d{1,12}(?:\.\d{1,6})?$/.test(amount)) {
      return res.status(400).json({ error: "Enter a positive demonstration amount with up to six decimal places." });
    }
    if (Number(amount) > Number(settings.maxDemoAmount)) return res.status(400).json({ error: "Amount exceeds the administrator-configured demonstration limit." });
    if (!(settings.allowedDurationsSeconds || []).includes(duration)) return res.status(400).json({ error: "This visibility duration is disabled by the administrator." });
    let commitment = null;
    let encryptedSalt = null;
    if (process.env.VEXACHAIN_COMMITMENTS_ENABLED === "true") {
      let encryptionKey;
      try { encryptionKey = loadRecordEncryptionKey(); }
      catch { return res.status(503).json({ error: "Private record commitment storage is not configured. Contact the administrator." }); }
      commitment = createRecordCommitment({
        creatorAddress: req.identity.wallet,
        network,
        recipientAddress: recipient,
        demoAmount: amount,
        durationSeconds: duration
      });
      encryptedSalt = encryptRecordSalt(commitment.salt, encryptionKey);
    }
    const saved = await pool.query(
      "INSERT INTO registry_entries(user_id,network,recipient_address,demo_amount,duration_seconds,expires_at,commitment_version,commitment_hash,salt_ciphertext,salt_iv,salt_tag) VALUES($1,$2,$3,$4,$5,NOW()+($5 * INTERVAL '1 second'),$6,$7,$8,$9,$10) RETURNING id,network,recipient_address,demo_amount::text,duration_seconds,status,created_at,expires_at,commitment_version,commitment_hash",
      [req.identity.sub, network, recipient, amount, duration, commitment ? "VexaChainDemoRecord:v1" : null, commitment?.recordHash ?? null, encryptedSalt?.ciphertext ?? null, encryptedSalt?.iv ?? null, encryptedSalt?.tag ?? null]
    );
    await pool.query(
      "INSERT INTO admin_audit_logs(action,actor,details,ip_address) VALUES($1,$2,$3::jsonb,$4)",
      ["registry.created", req.identity.wallet, JSON.stringify({ id: saved.rows[0].id, network, recipient, demoAmount: amount, durationSeconds: duration }), req.ip]
    );
    res.status(201).json({
      entry: { ...saved.rows[0], amountType: "DEMONSTRATION ONLY — NOT USDT", blockchainAnchor: "not_submitted", commitmentStatus: commitment ? "prepared_not_submitted" : "disabled", walletBalanceEffect: "none" },
      notice: "A temporary VexaChain demonstration record was created. No blockchain transaction was submitted and no external wallet balance was changed."
    });
  } catch (e) { next(e); }
});


app.post("/api/registry/entries/:id/confirm-anchor", requireAuth, writeLimiter, async (req, res, next) => {
  try {
    if (req.identity.role !== "user") return res.status(403).json({ error: "User account required." });
    if (process.env.VEXACHAIN_ANCHOR_VERIFICATION_ENABLED !== "true") {
      return res.status(503).json({ error: "On-chain anchor verification is not enabled." });
    }
    const rpcUrl = process.env.ETHEREUM_MAINNET_RPC_URL || process.env.ETHEREUM_RPC_URL;
    const registryAddress = process.env.VEXACHAIN_REGISTRY_CONTRACT_ADDRESS;
    if (!rpcUrl || !registryAddress) return res.status(503).json({ error: "Verified Ethereum Mainnet registry configuration is incomplete." });
    const suppliedTxHash = req.body?.transactionHash;
    if (typeof suppliedTxHash !== "string" || !/^0x[0-9a-fA-F]{64}$/.test(suppliedTxHash)) {
      return res.status(400).json({ error: "A valid Ethereum transaction hash is required." });
    }
    const txHash = suppliedTxHash.toLowerCase();
    const row = await pool.query(
      "SELECT id,network,recipient_address,demo_amount::text,duration_seconds,status,commitment_version,commitment_hash,salt_ciphertext,salt_iv,salt_tag,anchor_tx_hash FROM registry_entries WHERE id=$1 AND user_id=$2",
      [req.params.id, req.identity.sub]
    );
    if (!row.rowCount) return res.status(404).json({ error: "Demonstration record not found." });
    const entry = row.rows[0];
    if (entry.anchor_tx_hash === txHash && ["anchored", "expired"].includes(entry.status)) {
      return res.json({ status: entry.status, transactionHash: txHash, idempotent: true, blockchainAnchor: "verified", walletBalanceEffect: "none" });
    }
    if (entry.status !== "awaiting_anchor" || entry.anchor_tx_hash) {
      return res.status(409).json({ error: "This record is not awaiting an anchor transaction." });
    }
    if (entry.commitment_version !== "VexaChainDemoRecord:v1" || !entry.commitment_hash || !entry.salt_ciphertext || !entry.salt_iv || !entry.salt_tag) {
      return res.status(409).json({ error: "This record has no prepared private commitment." });
    }
    const salt = decryptRecordSalt({
      ciphertext: entry.salt_ciphertext,
      iv: entry.salt_iv,
      tag: entry.salt_tag
    });
    const recomputed = createRecordCommitment({
      creatorAddress: req.identity.wallet,
      network: entry.network,
      recipientAddress: entry.recipient_address,
      demoAmount: entry.demo_amount,
      durationSeconds: entry.duration_seconds,
      salt
    });
    if (recomputed.recordHash.toLowerCase() !== entry.commitment_hash.toLowerCase()) {
      return res.status(409).json({ error: "Stored private record does not match its commitment." });
    }
    const provider = new JsonRpcProvider(rpcUrl, 1, { staticNetwork: true });
    const registry = new Contract(getAddress(registryAddress), REGISTRY_ABI, provider);
    const verified = await verifyRegistryAnchor({
      provider,
      contractAddress: registryAddress,
      expectedCreator: req.identity.wallet,
      expectedRecordHash: entry.commitment_hash,
      expectedDurationSeconds: entry.duration_seconds,
      transactionHash: txHash,
      readAnchor: hash => registry.getAnchor(hash)
    });
    const updated = await pool.query(
      "UPDATE registry_entries SET status=CASE WHEN to_timestamp($3)<=NOW() THEN 'expired' ELSE 'anchored' END,anchor_tx_hash=$2,created_at=to_timestamp($4),expires_at=to_timestamp($3) WHERE id=$1 AND user_id=$5 AND status='awaiting_anchor' AND anchor_tx_hash IS NULL RETURNING id,status,created_at,expires_at,anchor_tx_hash",
      [entry.id, txHash, verified.expiresAt, verified.createdAt, req.identity.sub]
    );
    if (!updated.rowCount) return res.status(409).json({ error: "Record changed while anchor verification was running. Refresh its status." });
    await pool.query(
      "INSERT INTO admin_audit_logs(action,actor,details,ip_address) VALUES($1,$2,$3::jsonb,$4)",
      ["registry.anchor_verified", req.identity.wallet, JSON.stringify({ id: entry.id, transactionHash: txHash, blockNumber: verified.blockNumber, confirmations: verified.confirmations }), req.ip]
    );
    res.json({
      entry: updated.rows[0],
      blockchainAnchor: "verified",
      blockNumber: verified.blockNumber,
      confirmations: verified.confirmations,
      walletBalanceEffect: "none",
      notice: "The registry anchor was verified on Ethereum Mainnet. This is a demonstration-record commitment, not a token transfer or wallet balance."
    });
  } catch (e) { next(e); }
});



app.get("/api/settlements", requireAuth, async (req, res, next) => {
  try {
    if (req.identity.role !== "user") return res.status(403).json({ error: "User account required." });
    const q = await pool.query(
      "SELECT id,network,tx_hash,sender_address,recipient_address,token_address,amount::text,token_decimals,block_number,confirmations,verification,verified_at FROM settlement_verifications WHERE user_id=$1 ORDER BY verified_at DESC LIMIT 100",
      [req.identity.sub]
    );
    res.json({ settlements: q.rows, scope: "confirmed on-chain transfers from this authenticated wallet" });
  } catch (e) { next(e); }
});

app.post("/api/settlements/verify-ethereum-usdt", requireAuth, writeLimiter, async (req, res, next) => {
  try {
    if (req.identity.role !== "user") return res.status(403).json({ error: "User account required." });
    // Prefer the operator's authenticated endpoint; use a shared public endpoint
    // only as a read-only verification fallback (never for transaction signing).
    const rpcUrl = process.env.ETHEREUM_MAINNET_RPC_URL || "https://ethereum-rpc.publicnode.com";
    const rpcSource = process.env.ETHEREUM_MAINNET_RPC_URL ? "configured" : "public_read_only_fallback";
    const transactionHash = String(req.body?.transactionHash || "").toLowerCase();
    const recipient = req.body?.recipientAddress;
    const amount = req.body?.amount;
    if (!/^0x[0-9a-f]{64}$/.test(transactionHash)) return res.status(400).json({ error: "A valid Ethereum transaction hash is required." });
    const recipientAddress = normalizeEvmAddress(recipient);
    if (!recipientAddress) return res.status(400).json({ error: "A valid Ethereum recipient address is required." });
    if (typeof amount !== "string" || !/^(?:0|[1-9]\d*)(?:\.\d{1,6})?$/.test(amount) || Number(amount) <= 0) {
      return res.status(400).json({ error: "Enter a positive USDt amount with up to six decimal places." });
    }
    const user = await pool.query("SELECT wallet_address FROM users WHERE id=$1", [req.identity.sub]);
    if (!user.rowCount) return res.status(404).json({ error: "Authenticated wallet user was not found." });
    const tokenReference = OFFICIAL_USDT_REFERENCES.find(item => item.network === "ethereum" && item.verification === "issuer_published");
    if (!tokenReference) return res.status(503).json({ error: "An issuer-published Ethereum USDt contract reference is unavailable." });
    const provider = new JsonRpcProvider(rpcUrl, 1, { staticNetwork: true });
    let verified;
    try {
      verified = await verifyErc20Transfer({
        provider, chainId: 1, trustedTokenAddress: tokenReference.contractAddress,
        expectedSender: user.rows[0].wallet_address, expectedRecipient: recipientAddress,
        expectedAmount: amount, decimals: tokenReference.decimals, transactionHash,
        minimumConfirmations: 12
      });
    } catch (error) {
      return res.status(422).json({ error: "The transaction could not be verified as a confirmed Ethereum USDt transfer from your authenticated wallet.", detail: String(error.message || "verification_failed") });
    }
    const inserted = await pool.query(
      `INSERT INTO settlement_verifications(user_id,network,tx_hash,sender_address,recipient_address,token_address,amount,token_decimals,block_number,confirmations,verification)
       VALUES($1,'ethereum',$2,$3,$4,$5,$6,$7,$8,$9,$10)
       ON CONFLICT(network,tx_hash) DO NOTHING
       RETURNING id,network,tx_hash,sender_address,recipient_address,token_address,amount::text,token_decimals,block_number,confirmations,verification,verified_at`,
      [req.identity.sub, verified.transactionHash, verified.sender, verified.recipient, verified.tokenAddress, verified.amount, verified.decimals, verified.blockNumber, verified.confirmations, verified.verification]
    );
    if (inserted.rowCount) return res.status(201).json({ settlement: inserted.rows[0], duplicate: false, rpcSource, walletBalanceEffect: "actual_on_chain_transfer_only" });
    const existing = await pool.query(
      "SELECT id,user_id,network,tx_hash,sender_address,recipient_address,token_address,amount::text,token_decimals,block_number,confirmations,verification,verified_at FROM settlement_verifications WHERE network='ethereum' AND tx_hash=$1",
      [verified.transactionHash]
    );
    if (!existing.rowCount || String(existing.rows[0].user_id) !== String(req.identity.sub)) return res.status(409).json({ error: "This transaction hash is already associated with another VexaChain account." });
    const { user_id, ...settlement } = existing.rows[0];
    return res.json({ settlement, duplicate: true, rpcSource, walletBalanceEffect: "actual_on_chain_transfer_only" });
  } catch (e) { next(e); }
});


app.post("/api/settlements/verify-tron-usdt", requireAuth, writeLimiter, async (req, res, next) => {
  try {
    if (req.identity.role !== "user" || req.identity.chain !== "tron") {
      return res.status(403).json({ error: "Sign in with your TRON wallet to verify a TRON USDt settlement." });
    }
    const transactionHash = String(req.body?.transactionHash || "").trim();
    const recipientAddress = req.body?.recipientAddress;
    const amount = String(req.body?.amount ?? "").trim();
    if (!/^[0-9a-f]{64}$/i.test(transactionHash)) return res.status(400).json({ error: "A 64-character TRON transaction ID is required." });
    if (!isValidTronAddress(recipientAddress)) return res.status(400).json({ error: "Valid TRON recipient address required." });
    if (!/^(?=.*[1-9])\d{1,24}(?:\.\d{1,6})?$/.test(amount)) return res.status(400).json({ error: "Enter a positive USDt amount with up to six decimal places." });

    const user = await pool.query("SELECT wallet_address FROM users WHERE id=$1", [req.identity.sub]);
    if (!user.rowCount || !isValidTronAddress(user.rows[0].wallet_address) || user.rows[0].wallet_address !== req.identity.wallet) {
      return res.status(403).json({ error: "Authenticated TRON wallet does not match the sender account." });
    }
    const reference = OFFICIAL_USDT_REFERENCES.find(item => item.network === "tron" && item.verification === "issuer_published");
    if (!reference?.contractAddress) return res.status(503).json({ error: "Official TRON USDt contract reference is not configured." });
    // TronGrid is the default read/verification endpoint. An explicitly configured
    // endpoint still takes precedence; API credentials remain server-side.
    const rpcUrl = process.env.TRON_MAINNET_RPC_URL || "https://api.trongrid.io";
    let endpoint;
    try { endpoint = new URL(rpcUrl); } catch { return res.status(503).json({ error: "TRON Mainnet RPC configuration is invalid." }); }
    if (endpoint.protocol !== "https:") return res.status(503).json({ error: "TRON Mainnet RPC must use HTTPS." });

    const requestRpc = (path, body) => fetch(new URL(path, endpoint), {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(process.env.TRON_MAINNET_RPC_API_KEY ? { "TRON-PRO-API-KEY": process.env.TRON_MAINNET_RPC_API_KEY } : {})
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10000)
    });
    const [infoResponse, blockResponse] = await Promise.all([
      requestRpc("/walletsolidity/gettransactioninfobyid", { value: transactionHash }),
      requestRpc("/walletsolidity/getnowblock", {})
    ]);
    if (!infoResponse.ok || !blockResponse.ok) throw new Error("TRON Mainnet RPC request failed.");
    const [transactionInfo, blockInfo] = await Promise.all([infoResponse.json(), blockResponse.json()]);
    const currentBlock = blockInfo?.block_header?.raw_data?.number;
    const verified = verifyTrc20TransferInfo({
      transactionInfo,
      expectedTxId: transactionHash,
      trustedTokenAddress: reference.contractAddress,
      expectedSender: user.rows[0].wallet_address,
      expectedRecipient: recipientAddress,
      expectedAmount: amount,
      decimals: reference.decimals,
      minimumConfirmations: 20,
      currentBlock
    });
    const inserted = await pool.query(
      `INSERT INTO settlement_verifications(user_id,network,tx_hash,sender_address,recipient_address,token_address,amount,token_decimals,block_number,confirmations,verification)
       VALUES($1,'tron',$2,$3,$4,$5,$6,$7,$8,$9,$10)
       ON CONFLICT(network,tx_hash) DO NOTHING
       RETURNING id,network,tx_hash,sender_address,recipient_address,token_address,amount::text,token_decimals,block_number,confirmations,verification,verified_at`,
      [req.identity.sub, verified.transactionHash, verified.sender, verified.recipient, verified.tokenAddress, verified.amount, verified.decimals, verified.blockNumber, verified.confirmations, verified.verification]
    );
    if (inserted.rowCount) return res.status(201).json({ settlement: inserted.rows[0], duplicate: false, walletBalanceEffect: "actual_on_chain_transfer_only" });
    const existing = await pool.query(
      "SELECT id,user_id,network,tx_hash,sender_address,recipient_address,token_address,amount::text,token_decimals,block_number,confirmations,verification,verified_at FROM settlement_verifications WHERE network='tron' AND tx_hash=$1",
      [verified.transactionHash]
    );
    if (!existing.rowCount || String(existing.rows[0].user_id) !== String(req.identity.sub)) {
      return res.status(409).json({ error: "This transaction is already associated with another account." });
    }
    const { user_id, ...settlement } = existing.rows[0];
    return res.json({ settlement, duplicate: true, walletBalanceEffect: "actual_on_chain_transfer_only" });
  } catch (e) {
    res.status(422).json({
      error: "The transaction could not be verified as a confirmed TRON USDt transfer from your authenticated wallet.",
      detail: String(e.message || "verification_failed")
    });
  }
});

app.get("/api/registry/entries", requireAuth, async (req, res, next) => {
  try {
    if (req.identity.role !== "user") return res.status(403).json({ error: "User account required." });
    await reconcileExpiredRecords();
    const q = await pool.query(
      "SELECT id,network,recipient_address,demo_amount::text,duration_seconds,status,created_at,expires_at,commitment_version,commitment_hash,anchor_tx_hash FROM registry_entries WHERE user_id=$1 ORDER BY created_at DESC LIMIT 100",
      [req.identity.sub]
    );
    res.json({ entries: q.rows.map(entry => ({
      ...entry,
      amountType: "DEMONSTRATION ONLY — NOT USDT",
      blockchainAnchor: entry.status === "anchored" || entry.status === "expired" && entry.anchor_tx_hash ? "verified" : "not_submitted",
      commitmentStatus: entry.anchor_tx_hash ? "verified" : entry.commitment_hash ? "prepared_not_submitted" : "disabled",
      walletBalanceEffect: "none"
    })) });
  } catch (e) { next(e); }
});

app.post("/api/admin/login", authLimiter, async (req, res) => {
  const username = process.env.ADMIN_USERNAME;
  const hash = process.env.ADMIN_PASSWORD_HASH;
  if (!username || !hash || !process.env.JWT_SECRET) return res.status(503).json({ error: "Administrator credentials are not configured." });
  const password = req.body?.password;
  if (req.body?.username !== username || typeof password !== "string" || !await bcrypt.compare(password, hash)) {
    await pool.query(
      "INSERT INTO admin_audit_logs(action,actor,details,ip_address) VALUES($1,$2,$3::jsonb,$4)",
      ["admin.login_failed", String(req.body?.username || "unknown").slice(0, 160), JSON.stringify({ reason: "invalid_credentials" }), req.ip]
    );
    return res.status(401).json({ error: "Invalid administrator credentials." });
  }
  await pool.query(
    "INSERT INTO admin_audit_logs(action,actor,details,ip_address) VALUES($1,$2,$3::jsonb,$4)",
    ["admin.login_succeeded", username, JSON.stringify({ role: "admin" }), req.ip]
  );
  res.json({ token: issueToken({ sub: "admin", role: "admin" }), expiresIn: "12h" });
});

app.get("/api/admin/overview", requireAdmin, async (_, res, next) => {
  try {
    // Reconcile first so dashboard counts reflect the same persisted lifecycle
    // state shown by the sender and registry-monitoring endpoints.
    await reconcileExpiredRecords();
    const [users, totals, active, expired] = await Promise.all([
      pool.query("SELECT COUNT(*)::int AS count FROM users"),
      pool.query("SELECT COUNT(*)::int AS count FROM registry_entries"),
      pool.query("SELECT COUNT(*)::int AS count FROM registry_entries WHERE status IN ('awaiting_anchor','anchored') AND expires_at>NOW()"),
      pool.query("SELECT COUNT(*)::int AS count FROM registry_entries WHERE status='expired'")
    ]);
    res.json({
      status: "operational",
      product: "temporary-visibility-registry",
      networks: [...REGISTRY_NETWORKS],
      registeredWallets: users.rows[0].count,
      totalRecords: totals.rows[0].count,
      activeRecords: active.rows[0].count,
      expiredRecords: expired.rows[0].count,
      blockchainSubmission: false,
      walletBalanceEffect: "none",
      updatedAt: new Date().toISOString()
    });
  } catch (e) { next(e); }
});

app.get("/api/admin/token-registry", requireAdmin, async (_, res) => {
  res.json({
    assets: getOfficialUsdtReferences(),
    source: "Tether supported-protocols documentation",
    sourceUrl: "https://tether.to/en/supported-protocols/",
    purpose: "issuer identity/reference metadata",
    transactionSubmission: false,
    walletBalanceEffect: "none"
  });
});

app.get("/api/admin/network-health", requireAdmin, async (_, res, next) => {
  try {
    const networks = await getMainnetRpcHealth();
    res.json({
      networks,
      scope: "read-only RPC connectivity and chain identity checks",
      transactionSubmission: false,
      tokenBalanceEffect: "none",
      note: "RPC health does not verify token ownership, token contract authenticity, or recipient settlement."
    });
  } catch (e) { next(e); }
});

app.get("/api/admin/settings", requireAdmin, async (_, res, next) => {
  try {
    const row = await getPlatformSettings();
    res.json({ settings: row.settings, updatedBy: row.updated_by, updatedAt: row.updated_at, supportedNetworks: [...REGISTRY_NETWORKS], supportedDurationsSeconds: [...REGISTRY_DURATIONS], tokenContractsAreMetadataOnly: true });
  } catch (e) { next(e); }
});
app.put("/api/admin/settings", requireAdmin, writeLimiter, async (req, res, next) => {
  try {
    const settings = req.body?.settings;
    const validationError = validatePlatformSettings(settings);
    if (validationError) return res.status(400).json({ error: validationError });
    const saved = await pool.query(
      "INSERT INTO platform_settings(id,settings,updated_by,updated_at) VALUES(1,$1::jsonb,$2,NOW()) ON CONFLICT(id) DO UPDATE SET settings=EXCLUDED.settings,updated_by=EXCLUDED.updated_by,updated_at=NOW() RETURNING settings,updated_by,updated_at",
      [JSON.stringify(settings), String(req.identity.sub)]
    );
    await pool.query(
      "INSERT INTO admin_audit_logs(action,actor,details,ip_address) VALUES($1,$2,$3::jsonb,$4)",
      ["admin.settings_updated", String(req.identity.sub), JSON.stringify({ enabledNetworks: settings.enabledNetworks, allowedDurationsSeconds: settings.allowedDurationsSeconds, maxDemoAmount: settings.maxDemoAmount, tokenContractMetadataCount: Object.keys(settings.tokenContracts).length }), req.ip]
    );
    res.json({ settings: saved.rows[0].settings, updatedBy: saved.rows[0].updated_by, updatedAt: saved.rows[0].updated_at, tokenContractsAreMetadataOnly: true });
  } catch (e) { next(e); }
});

app.get("/api/admin/providers", requireAdmin, async (_, res, next) => {
  try {
    const result = await pool.query(
      "SELECT provider_id,display_name,integration_type,api_base_url,secret_env_var,supported_networks,enabled,updated_at FROM authorized_credit_provider_configs ORDER BY display_name"
    );
    res.json({
      providers: result.rows.map(providerConfigPublicView),
      credentialsPolicy: "Secret values are stored only in server-side environment secrets and are never returned by this API.",
      creditIssuance: "Configuration only; no credit is issued until an institution-authorized adapter independently confirms it."
    });
  } catch (e) { next(e); }
});

app.get("/api/admin/providers/capabilities", requireAdmin, async (_, res, next) => {
  try {
    const result = await pool.query(
      "SELECT provider_id,display_name,integration_type,supported_networks,enabled,secret_env_var,api_base_url FROM authorized_credit_provider_configs ORDER BY display_name"
    );
    res.json({
      providers: result.rows.map(row => ({
        providerId: row.provider_id,
        displayName: row.display_name,
        integrationType: row.integration_type,
        supportedNetworks: row.supported_networks,
        enabled: row.enabled,
        endpointConfigured: Boolean(row.api_base_url),
        secretConfigured: Boolean(row.secret_env_var && process.env[row.secret_env_var]),
        adapterRegistered: false,
        connectionStatus: "adapter_not_implemented",
        externalCreditAvailable: false
      })),
      capability: "configuration_only",
      message: "Provider settings are metadata only until a provider-specific, institution-authorized adapter is implemented, credentials are validated server-side, and the provider independently confirms credit status. No external credit is issued by this endpoint."
    });
  } catch (e) { next(e); }
});

app.put("/api/admin/providers/:providerId", requireAdmin, writeLimiter, async (req, res, next) => {
  try {
    const config = normalizeProviderConfig({ ...req.body, providerId: req.params.providerId });
    const saved = await pool.query(
      `INSERT INTO authorized_credit_provider_configs
       (provider_id,display_name,integration_type,api_base_url,secret_env_var,supported_networks,enabled,updated_by,updated_at)
       VALUES($1,$2,$3,$4,$5,$6::jsonb,$7,$8,NOW())
       ON CONFLICT(provider_id) DO UPDATE SET
         display_name=EXCLUDED.display_name,integration_type=EXCLUDED.integration_type,
         api_base_url=EXCLUDED.api_base_url,secret_env_var=EXCLUDED.secret_env_var,
         supported_networks=EXCLUDED.supported_networks,enabled=EXCLUDED.enabled,
         updated_by=EXCLUDED.updated_by,updated_at=NOW()
       RETURNING provider_id,display_name,integration_type,api_base_url,secret_env_var,supported_networks,enabled,updated_at`,
      [config.providerId,config.displayName,config.integrationType,config.apiBaseUrl,config.secretEnvVar,
       JSON.stringify(config.supportedNetworks),config.enabled,String(req.identity.sub)]
    );
    await pool.query(
      "INSERT INTO admin_audit_logs(action,actor,details,ip_address) VALUES($1,$2,$3::jsonb,$4)",
      ["admin.provider_configured",String(req.identity.sub),JSON.stringify({
        providerId:config.providerId,integrationType:config.integrationType,
        supportedNetworks:config.supportedNetworks,enabled:config.enabled,
        apiBaseUrlConfigured:Boolean(config.apiBaseUrl),secretReferenceConfigured:Boolean(config.secretEnvVar)
      }),req.ip]
    );
    res.json({ provider: providerConfigPublicView(saved.rows[0]), notice: "Provider metadata saved. Connection and credit authorization have not been verified." });
  } catch (e) {
    if (e instanceof TypeError) return res.status(400).json({ error: e.message });
    next(e);
  }
});

// Internal restricted credits are VexaChain-only ledger entries. They are not
// token balances, on-chain transfers, exchange deposits, or redeemable USDT.
app.get("/api/internal-credits", requireAuth, async (req, res, next) => {
  try {
    if (req.identity.role !== "user") return res.status(403).json({ error: "User account required." });
    await reconcileExpiredInternalCredits();
    const result = await pool.query(
      `SELECT id,network,amount::text,asset_label,status,reason,created_at,expires_at,reversed_at
       FROM internal_restricted_credits WHERE user_id=$1 ORDER BY created_at DESC LIMIT 100`,
      [req.identity.sub]
    );
    res.json({
      credits: result.rows,
      creditType: "INTERNAL_RESTRICTED_CREDIT",
      externalWalletBalanceEffect: "none",
      exchangeDepositEffect: "none",
      transferable: false,
      redeemableAsUsdt: false
    });
  } catch (e) { next(e); }
});

app.get("/api/admin/internal-credits", requireAdmin, async (_, res, next) => {
  try {
    await reconcileExpiredInternalCredits();
    const result = await pool.query(
      `SELECT c.id,c.recipient_wallet,c.network,c.amount::text,c.asset_label,c.status,c.reason,
              c.created_by,c.created_at,c.expires_at,c.reversed_at,c.reversed_by
       FROM internal_restricted_credits c ORDER BY c.created_at DESC LIMIT 500`
    );
    res.json({
      credits: result.rows,
      creditType: "INTERNAL_RESTRICTED_CREDIT",
      externalWalletBalanceEffect: "none",
      exchangeDepositEffect: "none"
    });
  } catch (e) { next(e); }
});

app.post("/api/admin/internal-credits", requireAdmin, writeLimiter, async (req, res, next) => {
  const { recipientWallet, network, amount, durationSeconds, reason } = req.body || {};
  const wallet = validAddress(recipientWallet);
  const supportedNetworks = new Set(["ethereum","bsc","polygon","arbitrum","base"]);
  if (!wallet || !supportedNetworks.has(network) || !validRegistryRecipient(network, wallet)) {
    return res.status(400).json({ error: "Provide a valid EVM recipient wallet and supported network." });
  }
  if (typeof amount !== "string" || !/^(?=.*[1-9])\\d{1,18}(?:\\.\\d{1,18})?$/.test(amount)) {
    return res.status(400).json({ error: "Amount must be a positive decimal with up to 18 fractional digits." });
  }
  const duration = Number(durationSeconds);
  if (!Number.isInteger(duration) || duration < 3600 || duration > 2592000) {
    return res.status(400).json({ error: "Expiry must be between 1 hour and 30 days." });
  }
  if (typeof reason !== "string" || !reason.trim() || reason.trim().length > 500) {
    return res.status(400).json({ error: "A reason of 1–500 characters is required." });
  }
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const account = await client.query(
      `INSERT INTO users(wallet_address) VALUES($1)
       ON CONFLICT(wallet_address) DO UPDATE SET last_seen_at=NOW()
       RETURNING id,wallet_address`,
      [wallet]
    );
    const created = await client.query(
      `INSERT INTO internal_restricted_credits
       (user_id,recipient_wallet,network,amount,reason,created_by,expires_at)
       VALUES($1,$2,$3,$4,$5,$6,NOW()+($7::int * INTERVAL '1 second'))
       RETURNING id,user_id,recipient_wallet,network,amount::text,asset_label,status,reason,created_by,created_at,expires_at`,
      [account.rows[0].id,wallet,network,amount,reason.trim(),String(req.identity.sub),duration]
    );
    await client.query(
      `INSERT INTO internal_credit_ledger_events(credit_id,event_type,actor,details)
       VALUES($1,'issued',$2,$3::jsonb)`,
      [created.rows[0].id,String(req.identity.sub),JSON.stringify({ network, amount, durationSeconds: duration, recipientWallet: wallet, reason: reason.trim() })]
    );
    await client.query(
      `INSERT INTO admin_audit_logs(action,actor,details,ip_address)
       VALUES('admin.internal_credit_issued',$1,$2::jsonb,$3)`,
      [String(req.identity.sub),JSON.stringify({ creditId: created.rows[0].id, recipientWallet: wallet, network, amount, durationSeconds: duration, creditType: "INTERNAL_RESTRICTED_CREDIT" }),req.ip]
    );
    await client.query("COMMIT");
    res.status(201).json({
      credit: created.rows[0],
      creditType: "INTERNAL_RESTRICTED_CREDIT",
      externalWalletBalanceEffect: "none",
      exchangeDepositEffect: "none",
      transferable: false,
      redeemableAsUsdt: false
    });
  } catch (e) {
    await client.query("ROLLBACK");
    next(e);
  } finally { client.release(); }
});

app.post("/api/admin/internal-credits/:creditId/reverse", requireAdmin, writeLimiter, async (req, res, next) => {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const updated = await client.query(
      `UPDATE internal_restricted_credits
       SET status='reversed',reversed_at=NOW(),reversed_by=$2
       WHERE id=$1 AND status='active' AND expires_at>NOW()
       RETURNING id,recipient_wallet,network,amount::text,status,reversed_at,reversed_by`,
      [req.params.creditId,String(req.identity.sub)]
    );
    if (!updated.rowCount) {
      await client.query("ROLLBACK");
      return res.status(409).json({ error: "Credit not found or no longer active." });
    }
    await client.query(
      `INSERT INTO internal_credit_ledger_events(credit_id,event_type,actor,details)
       VALUES($1,'reversed',$2,$3::jsonb)`,
      [req.params.creditId,String(req.identity.sub),JSON.stringify({ reason: typeof req.body?.reason === "string" ? req.body.reason.slice(0,500) : "Administrator reversal" })]
    );
    await client.query(
      `INSERT INTO admin_audit_logs(action,actor,details,ip_address)
       VALUES('admin.internal_credit_reversed',$1,$2::jsonb,$3)`,
      [String(req.identity.sub),JSON.stringify({ creditId: req.params.creditId, recipientWallet: updated.rows[0].recipient_wallet, network: updated.rows[0].network, amount: updated.rows[0].amount }),req.ip]
    );
    await client.query("COMMIT");
    res.json({ credit: updated.rows[0], creditType: "INTERNAL_RESTRICTED_CREDIT", externalWalletBalanceEffect: "none" });
  } catch (e) {
    await client.query("ROLLBACK");
    next(e);
  } finally { client.release(); }
});

app.get("/api/admin/users", requireAdmin, async (_, res, next) => {
  try {
    const q = await pool.query(
      "SELECT u.id,u.wallet_address,u.created_at,u.last_seen_at,COUNT(r.id)::int AS record_count FROM users u LEFT JOIN registry_entries r ON r.user_id=u.id GROUP BY u.id ORDER BY u.created_at DESC LIMIT 200"
    );
    res.json({ users: q.rows });
  } catch (e) { next(e); }
});

app.get("/api/admin/registry", requireAdmin, async (_, res, next) => {
  try {
    await reconcileExpiredRecords();
    const q = await pool.query(
      "SELECT r.id,r.network,r.recipient_address,r.demo_amount::text,r.duration_seconds,r.status,r.created_at,r.expires_at,r.commitment_version,r.commitment_hash,r.anchor_tx_hash,u.wallet_address AS creator_wallet FROM registry_entries r JOIN users u ON u.id=r.user_id ORDER BY r.created_at DESC LIMIT 500"
    );
    res.json({ entries: q.rows });
  } catch (e) { next(e); }
});


app.get("/api/admin/settlements", requireAdmin, async (_, res, next) => {
  try {
    const q = await pool.query(
      "SELECT s.id,s.network,s.tx_hash,s.sender_address,s.recipient_address,s.token_address,s.amount::text,s.token_decimals,s.block_number,s.confirmations,s.verification,s.verified_at,s.created_at,u.wallet_address AS account_wallet FROM settlement_verifications s JOIN users u ON u.id=s.user_id ORDER BY s.verified_at DESC LIMIT 500"
    );
    res.json({ settlements: q.rows, scope: "independently verified on-chain transfers only", simulatedCreditsIncluded: false });
  } catch (e) { next(e); }
});

app.get("/api/admin/audit", requireAdmin, async (_, res, next) => {
  try {
    const q = await pool.query("SELECT id,action,actor,details,ip_address,created_at FROM admin_audit_logs ORDER BY created_at DESC LIMIT 200");
    res.json({ events: q.rows });
  } catch (e) { next(e); }
});

app.use((err, _, res, __) => {
  console.error(err);
  res.status(500).json({ error: "Internal server error." });
});

async function start() {
  if (!process.env.DATABASE_URL || !process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
    throw new Error("DATABASE_URL and a JWT_SECRET of at least 32 characters are required.");
  }
  await initialize();
  await reconcileExpiredRecords();
  const expiryTimer = setInterval(() => {
    reconcileExpiredRecords().catch(error => console.error("Registry expiry reconciliation failed:", error));
    reconcileExpiredInternalCredits().catch(error => console.error("Internal credit expiry reconciliation failed:", error));
  }, 60_000);
  await reconcileExpiredInternalCredits();
  expiryTimer.unref();
  app.listen(port, () => console.log("VexaChain temporary registry API listening on " + port));
}
start().catch(e => { console.error(e); process.exit(1); });
