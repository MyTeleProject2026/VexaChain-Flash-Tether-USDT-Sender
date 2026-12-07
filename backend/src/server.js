import express from "express";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import pg from "pg";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { randomBytes } from "node:crypto";
import { JsonRpcProvider, Interface, getAddress, verifyMessage, formatUnits, isHexString } from "ethers";

const { Pool } = pg;
const app = express();
const port = process.env.PORT || 10000;
const TOKEN = "0xdAC17F958D2ee523a2206206994597C13D831ec7";
const ABI = ["event Transfer(address indexed from,address indexed to,uint256 value)"];
const iface = new Interface(ABI);
const TRANSFER_TOPIC = iface.getEvent("Transfer").topicHash;
const databaseUrl = new URL(process.env.DATABASE_URL);
databaseUrl.searchParams.set("sslmode", (databaseUrl.hostname === "localhost" || databaseUrl.hostname === "127.0.0.1") ? "disable" : "verify-full");
const pool = new Pool({ connectionString: databaseUrl.toString() });
const provider = process.env.ETHEREUM_RPC_URL ? new JsonRpcProvider(process.env.ETHEREUM_RPC_URL, 1) : null;
const allowedOrigins = (process.env.ALLOWED_ORIGINS || "").split(",").map(x => x.trim()).filter(Boolean);
app.set("trust proxy", 1);
app.use(helmet());
app.use(cors({ origin(origin, done) { if (!origin || allowedOrigins.includes(origin)) return done(null, true); return done(new Error("Origin not allowed")); } }));
app.use(express.json({ limit: "24kb" }));
const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 25, standardHeaders: "draft-7", legacyHeaders: false });
const writeLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 40, standardHeaders: "draft-7", legacyHeaders: false });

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
    CREATE TABLE IF NOT EXISTS transactions (
      id BIGSERIAL PRIMARY KEY,
      tx_hash VARCHAR(66) UNIQUE NOT NULL,
      user_id BIGINT NOT NULL REFERENCES users(id),
      from_address VARCHAR(42) NOT NULL,
      to_address VARCHAR(42) NOT NULL,
      token_address VARCHAR(42) NOT NULL,
      amount NUMERIC(78,0) NOT NULL,
      block_number BIGINT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS transactions_user_created_idx ON transactions(user_id, created_at DESC);
    CREATE TABLE IF NOT EXISTS registry_entries (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id BIGINT NOT NULL REFERENCES users(id),
      network VARCHAR(32) NOT NULL,
      recipient_address VARCHAR(128) NOT NULL,
      demo_amount NUMERIC(36,6) NOT NULL CHECK (demo_amount > 0),
      duration_seconds INTEGER NOT NULL CHECK (duration_seconds IN (3600,21600,43200,86400,259200,604800,2592000)),
      status VARCHAR(32) NOT NULL DEFAULT 'awaiting_anchor' CHECK (status IN ('awaiting_anchor','anchored','expired','failed')),
      anchor_tx_hash VARCHAR(128),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      expires_at TIMESTAMPTZ NOT NULL,
      CHECK (expires_at > created_at)
    );
    CREATE INDEX IF NOT EXISTS registry_entries_user_created_idx ON registry_entries(user_id, created_at DESC);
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
  `);
}
function issueToken(payload, expiresIn = "12h") { return jwt.sign(payload, process.env.JWT_SECRET, { expiresIn, issuer: "vexachain-api" }); }
function requireAuth(req, res, next) {
  try { const value = req.headers.authorization || ""; if (!value.startsWith("Bearer ")) return res.status(401).json({ error: "Authentication required." }); req.identity = jwt.verify(value.slice(7), process.env.JWT_SECRET, { issuer: "vexachain-api" }); next(); }
  catch { return res.status(401).json({ error: "Session expired or invalid." }); }
}
function requireAdmin(req, res, next) { requireAuth(req, res, () => req.identity.role === "admin" ? next() : res.status(403).json({ error: "Administrator access required." })); }
function validAddress(value) { try { return getAddress(value); } catch { return null; } }

app.get("/health", async (_, res) => {
  let database = "unavailable";
  let rpc = "unavailable";
  try {
    await pool.query("SELECT 1");
    database = "connected";
    if (!provider) {
      rpc = "not_configured";
      return res.status(503).json({ ok: false, database, rpc, chainId: 1 });
    }
    rpc = "checking";
    const chainId = BigInt(await provider.send("eth_chainId", []));
    if (chainId !== 1n) {
      rpc = "wrong_chain";
      return res.status(503).json({ ok: false, database, rpc, observedChainId: chainId.toString(), expectedChainId: "1" });
    }
    await provider.getBlockNumber();
    rpc = "connected";
    res.json({ ok: true, database, rpc, service: "vexachain-api", chainId: 1 });
  } catch {
    res.status(503).json({ ok: false, database, rpc: "unavailable" });
  }
});
app.get("/api/public/config", (_, res) => res.json({ chainId: 1, network: "Ethereum Mainnet", token: { symbol: "USDT", decimals: 6, address: TOKEN }, custody: false, platformTransferFee: "0", transactionVerification: Boolean(provider) }));

app.post("/api/auth/nonce", authLimiter, async (req, res, next) => {
  try {
    const address = validAddress(req.body?.address); if (!address) return res.status(400).json({ error: "Valid Ethereum wallet address required." });
    const nonce = randomBytes(24).toString("hex");
    // Remove expired challenges so abandoned sign-in attempts do not accumulate indefinitely.
    await pool.query("DELETE FROM wallet_nonces WHERE expires_at <= NOW()");
    await pool.query("INSERT INTO wallet_nonces(wallet_address,nonce,expires_at) VALUES($1,$2,NOW()+INTERVAL '10 minutes') ON CONFLICT(wallet_address) DO UPDATE SET nonce=EXCLUDED.nonce,expires_at=EXCLUDED.expires_at", [address, nonce]);
    res.json({ nonce, message: `VexaChain wallet sign-in\nWallet: ${address}\nChain: Ethereum Mainnet (1)\nNonce: ${nonce}\nPurpose: Authenticate this wallet with VexaChain. No transaction or token approval is being requested.` });
  } catch (e) { next(e); }
});
app.post("/api/auth/verify", authLimiter, async (req, res, next) => {
  try {
    const address = validAddress(req.body?.address), signature = req.body?.signature, message = req.body?.message;
    if (!address || typeof signature !== "string" || typeof message !== "string" || !isHexString(signature)) return res.status(400).json({ error: "Address, message and wallet signature are required." });
    // Atomically consume the challenge before verifying it so concurrent replay requests cannot both succeed.
    const row = await pool.query("DELETE FROM wallet_nonces WHERE wallet_address=$1 AND expires_at>NOW() RETURNING nonce", [address]);
    if (!row.rowCount) return res.status(401).json({ error: "Sign-in challenge expired or already used. Request a new one." });
    const expected = `VexaChain wallet sign-in\nWallet: ${address}\nChain: Ethereum Mainnet (1)\nNonce: ${row.rows[0].nonce}\nPurpose: Authenticate this wallet with VexaChain. No transaction or token approval is being requested.`;
    if (message !== expected || getAddress(verifyMessage(message, signature)) !== address) return res.status(401).json({ error: "Wallet signature could not be verified. Request a new sign-in challenge." });
    const result = await pool.query("INSERT INTO users(wallet_address) VALUES($1) ON CONFLICT(wallet_address) DO UPDATE SET last_seen_at=NOW() RETURNING id,wallet_address,created_at", [address]);
    res.json({ token: issueToken({ sub: String(result.rows[0].id), wallet: address, role: "user" }), user: result.rows[0] });
  } catch (e) { next(e); }
});
app.get("/api/me", requireAuth, async (req, res, next) => {
  try { if (req.identity.role !== "user") return res.status(403).json({ error: "User account required." }); const q = await pool.query("SELECT id,wallet_address,created_at,last_seen_at FROM users WHERE id=$1", [req.identity.sub]); if (!q.rowCount) return res.status(404).json({ error: "User not found." }); res.json({ user: q.rows[0] }); }
  catch (e) { next(e); }
});
app.get("/api/transactions", requireAuth, async (req, res, next) => {
  try { if (req.identity.role !== "user") return res.status(403).json({ error: "User account required." }); const q = await pool.query("SELECT tx_hash,from_address,to_address,token_address,amount::text,block_number,created_at FROM transactions WHERE user_id=$1 ORDER BY created_at DESC LIMIT 100", [req.identity.sub]); res.json({ transactions: q.rows.map(x => ({ ...x, amount: formatUnits(x.amount, 6), explorerUrl: `https://etherscan.io/tx/${x.tx_hash}` })) }); }
  catch (e) { next(e); }
});
app.post("/api/transactions/confirm", requireAuth, writeLimiter, async (req, res, next) => {
  try {
    if (req.identity.role !== "user") return res.status(403).json({ error: "User account required." });
    if (!provider) return res.status(503).json({ error: "Transaction verification is not configured. Set ETHEREUM_RPC_URL on the backend." });
    const hash = req.body?.txHash;
    const expectedTo = validAddress(req.body?.to);
    const expectedAmount = req.body?.amountBaseUnits;
    if (typeof hash !== "string" || !/^0x[0-9a-fA-F]{64}$/.test(hash)) return res.status(400).json({ error: "Valid transaction hash required." });
    if (!expectedTo || typeof expectedAmount !== "string" || !/^[1-9][0-9]*$/.test(expectedAmount)) return res.status(400).json({ error: "Expected recipient and positive token amount are required for verification." });
    const chainId = BigInt(await provider.send("eth_chainId", []));
    if (chainId !== 1n) return res.status(503).json({ error: "The configured RPC endpoint is not connected to Ethereum Mainnet." });
    // Require two mined confirmations before writing a transfer into user history.
    const receipt = await provider.waitForTransaction(hash, 2, 90_000);
    if (!receipt) return res.status(425).json({ error: "Transaction is mined but has not reached two confirmations yet. Refresh Activity shortly." });
    if (receipt.status !== 1) return res.status(422).json({ error: "Transaction did not succeed on Ethereum Mainnet." });
    const transaction = await provider.getTransaction(hash);
    if (!transaction || transaction.chainId !== 1n) return res.status(422).json({ error: "Transaction is not a valid Ethereum Mainnet transaction." });
    const sender = validAddress(transaction.from);
    if (!transaction.to || transaction.to.toLowerCase() !== TOKEN.toLowerCase()) return res.status(422).json({ error: "Transaction was not sent directly to the official Tether USDT contract." });
    if (sender !== getAddress(req.identity.wallet)) return res.status(403).json({ error: "Transaction sender does not match the authenticated wallet." });
    // Match the complete transfer intent, not merely the first event emitted by this token.
    const matchingLogs = receipt.logs.filter(item => {
      if (item.address.toLowerCase() !== TOKEN.toLowerCase() || item.topics[0] !== TRANSFER_TOPIC || item.topics.length < 3) return false;
      try {
        const parsedLog = iface.parseLog({ topics: item.topics, data: item.data });
        return getAddress(parsedLog.args.from) === sender &&
          getAddress(parsedLog.args.to) === expectedTo &&
          parsedLog.args.value.toString() === expectedAmount;
      } catch { return false; }
    });
    if (matchingLogs.length !== 1) return res.status(422).json({ error: matchingLogs.length ? "Transaction contains ambiguous matching USDT transfer events." : "No official Tether USDT Transfer event matches the authenticated sender, requested recipient and exact amount." });
    const parsed = iface.parseLog({ topics: matchingLogs[0].topics, data: matchingLogs[0].data });
    const from = getAddress(parsed.args.from), to = getAddress(parsed.args.to), amount = parsed.args.value.toString();
    if (from !== sender || to !== expectedTo || amount !== expectedAmount || amount === "0") return res.status(422).json({ error: "Verified USDT transfer does not match the requested sender, recipient and positive amount." });
    const user = await pool.query("SELECT id FROM users WHERE wallet_address=$1", [sender]);
    if (!user.rowCount) return res.status(404).json({ error: "Wallet profile not found." });
    const saved = await pool.query("INSERT INTO transactions(tx_hash,user_id,from_address,to_address,token_address,amount,block_number) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(tx_hash) DO NOTHING RETURNING tx_hash", [hash, user.rows[0].id, sender, to, TOKEN, amount, receipt.blockNumber]);
    if (saved.rowCount) await pool.query("INSERT INTO admin_audit_logs(action,actor,details,ip_address) VALUES($1,$2,$3::jsonb,$4)", ["transaction.verified", sender, JSON.stringify({ txHash: hash, recipient: to, amount: formatUnits(amount, 6), blockNumber: receipt.blockNumber }), req.ip]);
    res.status(saved.rowCount ? 201 : 200).json({ verified: true, alreadyRecorded: !saved.rowCount, transaction: { hash, from, to, amount: formatUnits(amount, 6), blockNumber: receipt.blockNumber, explorerUrl: `https://etherscan.io/tx/${hash}` } });
  } catch (e) { next(e); }
});


// Temporary demonstration registry. These entries are VexaChain records only;
// they are not USDT, do not alter any wallet token balance, and are not marked
// blockchain-anchored until a separately verified network anchor is implemented.
const REGISTRY_NETWORKS = new Set(["ethereum","bsc","tron","polygon","arbitrum","base"]);
const REGISTRY_DURATIONS = new Set([3600,21600,43200,86400,259200,604800,2592000]);
function validRegistryRecipient(network, value) {
  if (typeof value !== "string" || value.length > 128) return false;
  if (network === "tron") return /^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(value);
  return /^0x[0-9a-fA-F]{40}$/.test(value);
}
app.post("/api/registry/entries", requireAuth, writeLimiter, async (req, res, next) => {
  try {
    if (req.identity.role !== "user") return res.status(403).json({ error: "User account required." });
    const network = String(req.body?.network || "").toLowerCase();
    const recipient = req.body?.recipientAddress;
    const amount = req.body?.demoAmount;
    const duration = Number(req.body?.durationSeconds);
    if (!REGISTRY_NETWORKS.has(network)) return res.status(400).json({ error: "Choose a supported demonstration network." });
    if (!validRegistryRecipient(network, recipient)) return res.status(400).json({ error: "Recipient address format does not match the selected network." });
    if (typeof amount !== "string" || !/^(?=.*[1-9])\d{1,12}(?:\.\d{1,6})?$/.test(amount)) return res.status(400).json({ error: "Enter a positive demonstration amount with up to six decimal places." });
    if (!REGISTRY_DURATIONS.has(duration)) return res.status(400).json({ error: "Choose a supported visibility duration." });
    const saved = await pool.query(
      "INSERT INTO registry_entries(user_id,network,recipient_address,demo_amount,duration_seconds,expires_at) VALUES($1,$2,$3,$4,$5,NOW()+($5 * INTERVAL '1 second')) RETURNING id,network,recipient_address,demo_amount::text,duration_seconds,status,created_at,expires_at",
      [req.identity.sub, network, recipient, amount, duration]
    );
    res.status(201).json({
      entry: { ...saved.rows[0], amountType: "DEMONSTRATION ONLY — NOT USDT", blockchainAnchor: "not_submitted", walletBalanceEffect: "none" },
      notice: "A temporary VexaChain demonstration record was created. No blockchain transaction was submitted and no external wallet balance was changed."
    });
  } catch (e) { next(e); }
});
app.get("/api/registry/entries", requireAuth, async (req, res, next) => {
  try {
    if (req.identity.role !== "user") return res.status(403).json({ error: "User account required." });
    await pool.query("UPDATE registry_entries SET status='expired' WHERE user_id=$1 AND expires_at<=NOW() AND status IN ('awaiting_anchor','anchored')", [req.identity.sub]);
    const q = await pool.query(
      "SELECT id,network,recipient_address,demo_amount::text,duration_seconds,status,created_at,expires_at,anchor_tx_hash FROM registry_entries WHERE user_id=$1 ORDER BY created_at DESC LIMIT 100",
      [req.identity.sub]
    );
    res.json({ entries: q.rows.map(entry => ({ ...entry, amountType: "DEMONSTRATION ONLY — NOT USDT", blockchainAnchor: entry.anchor_tx_hash ? "recorded" : "not_submitted", walletBalanceEffect: "none" })) });
  } catch (e) { next(e); }
});

app.post("/api/admin/login", authLimiter, async (req, res) => {
  const username = process.env.ADMIN_USERNAME, hash = process.env.ADMIN_PASSWORD_HASH;
  if (!username || !hash || !process.env.JWT_SECRET) return res.status(503).json({ error: "Administrator credentials are not configured." });
  const password = req.body?.password;
  if (req.body?.username !== username || typeof password !== "string" || !await bcrypt.compare(password, hash)) {
    await pool.query("INSERT INTO admin_audit_logs(action,actor,details,ip_address) VALUES($1,$2,$3::jsonb,$4)", ["admin.login_failed", String(req.body?.username || "unknown").slice(0, 160), JSON.stringify({ reason: "invalid_credentials" }), req.ip]);
    return res.status(401).json({ error: "Invalid administrator credentials." });
  }
  await pool.query("INSERT INTO admin_audit_logs(action,actor,details,ip_address) VALUES($1,$2,$3::jsonb,$4)", ["admin.login_succeeded", username, JSON.stringify({ role: "admin" }), req.ip]);
  res.json({ token: issueToken({ sub: "admin", role: "admin" }), expiresIn: "12h" });
});
app.get("/api/admin/overview", requireAdmin, async (_, res, next) => {
  try {
    const [users, txs, volume] = await Promise.all([pool.query("SELECT COUNT(*)::int AS count FROM users"), pool.query("SELECT COUNT(*)::int AS count FROM transactions"), pool.query("SELECT COALESCE(SUM(amount),0)::text AS raw FROM transactions")]);
    res.json({ status: "operational", custody: false, networks: ["Ethereum Mainnet"], transferMode: "wallet-signed", platformTransferFee: "0", users: users.rows[0].count, verifiedTransactions: txs.rows[0].count, recordedVolumeUSDT: formatUnits(volume.rows[0].raw, 6), updatedAt: new Date().toISOString() });
  } catch (e) { next(e); }
});
app.get("/api/admin/users", requireAdmin, async (req, res, next) => {
  try { const q = await pool.query("SELECT u.id,u.wallet_address,u.created_at,u.last_seen_at,COUNT(t.id)::int AS transaction_count FROM users u LEFT JOIN transactions t ON t.user_id=u.id GROUP BY u.id ORDER BY u.created_at DESC LIMIT 200"); res.json({ users: q.rows }); }
  catch (e) { next(e); }
});
app.get("/api/admin/audit", requireAdmin, async (req, res, next) => {
  try {
    const q = await pool.query("SELECT id,action,actor,details,ip_address,created_at FROM admin_audit_logs ORDER BY created_at DESC LIMIT 200");
    res.json({ events: q.rows });
  } catch (e) { next(e); }
});
app.get("/api/admin/transactions", requireAdmin, async (req, res, next) => {
  try { const q = await pool.query("SELECT t.tx_hash,t.from_address,t.to_address,t.amount::text,t.block_number,t.created_at,u.wallet_address FROM transactions t JOIN users u ON u.id=t.user_id ORDER BY t.created_at DESC LIMIT 200"); res.json({ transactions: q.rows.map(x => ({ ...x, amount: formatUnits(x.amount, 6), explorerUrl: `https://etherscan.io/tx/${x.tx_hash}` })) }); }
  catch (e) { next(e); }
});
app.use((err, _, res, __) => { console.error(err); res.status(500).json({ error: "Internal server error." }); });
async function start() {
  if (!process.env.DATABASE_URL || !process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) throw new Error("DATABASE_URL and a JWT_SECRET of at least 32 characters are required.");
  await initialize();
  app.listen(port, () => console.log("VexaChain API listening on " + port));
}
start().catch(e => { console.error(e); process.exit(1); });
