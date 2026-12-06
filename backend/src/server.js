import express from "express";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import pg from "pg";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { randomBytes } from "node:crypto";
import { getAddress, verifyMessage, formatUnits, parseUnits, isHexString } from "ethers";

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
    CREATE TABLE IF NOT EXISTS demo_issuances (
      id BIGSERIAL PRIMARY KEY,
      issuer_user_id BIGINT NOT NULL REFERENCES users(id),
      issuer_address VARCHAR(42) NOT NULL,
      recipient_address VARCHAR(42) NOT NULL,
      amount_base_units NUMERIC(78,0) NOT NULL CHECK (amount_base_units > 0),
      duration_seconds INTEGER NOT NULL CHECK (duration_seconds IN (3600,21600,43200,86400,259200,604800,2592000)),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      expires_at TIMESTAMPTZ NOT NULL,
      status VARCHAR(16) NOT NULL DEFAULT 'active' CHECK (status IN ('active','expired'))
    );
    CREATE INDEX IF NOT EXISTS demo_issuances_recipient_expiry_idx ON demo_issuances(recipient_address, expires_at DESC);
    CREATE INDEX IF NOT EXISTS demo_issuances_issuer_created_idx ON demo_issuances(issuer_user_id, created_at DESC);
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
  try { await pool.query("SELECT 1"); res.json({ ok:true, database:"connected", service:"vexachain-api", mode:"demo-ledger", blockchainRequired:false }); }
  catch { res.status(503).json({ ok:false, database:"unavailable", service:"vexachain-api", mode:"demo-ledger" }); }
});
app.get("/api/public/config", (_, res) => res.json({
  mode:"demo", asset:{name:"VexaChain Demo Token",symbol:"VEXA-DEMO",decimals:6},
  ledger:"off-chain", transferable:false, redeemable:false, blockchainRequired:false,
  platformFee:"0", disclaimer:"VEXA-DEMO is a simulated ledger balance. It is not Tether, USDT, cryptocurrency, or redeemable value."
}));

app.post("/api/auth/nonce", authLimiter, async (req, res, next) => {
  try {
    const address = validAddress(req.body?.address); if (!address) return res.status(400).json({ error: "Valid Ethereum wallet address required." });
    const nonce = randomBytes(24).toString("hex");
    // Remove expired challenges so abandoned sign-in attempts do not accumulate indefinitely.
    await pool.query("DELETE FROM wallet_nonces WHERE expires_at <= NOW()");
    await pool.query("INSERT INTO wallet_nonces(wallet_address,nonce,expires_at) VALUES($1,$2,NOW()+INTERVAL '10 minutes') ON CONFLICT(wallet_address) DO UPDATE SET nonce=EXCLUDED.nonce,expires_at=EXCLUDED.expires_at", [address, nonce]);
    res.json({ nonce, message: `VexaChain wallet sign-in\nWallet: ${address}\nChain: EVM wallet ownership proof (no transaction)\nNonce: ${nonce}\nPurpose: Authenticate this wallet with VexaChain. No transaction or token approval is being requested.` });
  } catch (e) { next(e); }
});
app.post("/api/auth/verify", authLimiter, async (req, res, next) => {
  try {
    const address = validAddress(req.body?.address), signature = req.body?.signature, message = req.body?.message;
    if (!address || typeof signature !== "string" || typeof message !== "string" || !isHexString(signature)) return res.status(400).json({ error: "Address, message and wallet signature are required." });
    // Atomically consume the challenge before verifying it so concurrent replay requests cannot both succeed.
    const row = await pool.query("DELETE FROM wallet_nonces WHERE wallet_address=$1 AND expires_at>NOW() RETURNING nonce", [address]);
    if (!row.rowCount) return res.status(401).json({ error: "Sign-in challenge expired or already used. Request a new one." });
    const expected = `VexaChain wallet sign-in\nWallet: ${address}\nChain: EVM wallet ownership proof (no transaction)\nNonce: ${row.rows[0].nonce}\nPurpose: Authenticate this wallet with VexaChain. No transaction or token approval is being requested.`;
    if (message !== expected || getAddress(verifyMessage(message, signature)) !== address) return res.status(401).json({ error: "Wallet signature could not be verified. Request a new sign-in challenge." });
    const result = await pool.query("INSERT INTO users(wallet_address) VALUES($1) ON CONFLICT(wallet_address) DO UPDATE SET last_seen_at=NOW() RETURNING id,wallet_address,created_at", [address]);
    res.json({ token: issueToken({ sub: String(result.rows[0].id), wallet: address, role: "user" }), user: result.rows[0] });
  } catch (e) { next(e); }
});
app.get("/api/me", requireAuth, async (req, res, next) => {
  try { if (req.identity.role !== "user") return res.status(403).json({ error: "User account required." }); const q = await pool.query("SELECT id,wallet_address,created_at,last_seen_at FROM users WHERE id=$1", [req.identity.sub]); if (!q.rowCount) return res.status(404).json({ error: "User not found." }); res.json({ user: q.rows[0] }); }
  catch (e) { next(e); }
});
const DEMO_DURATIONS = new Set([3600,21600,43200,86400,259200,604800,2592000]);
const DEMO_MAX_BASE_UNITS = 10n ** 30n;
async function expireDemoIssuances() {
  await pool.query("UPDATE demo_issuances SET status='expired' WHERE status='active' AND expires_at <= NOW()");
}
app.post("/api/demo/issuances", requireAuth, writeLimiter, async (req,res,next) => {
  try {
    if(req.identity.role!=="user") return res.status(403).json({error:"User account required."});
    const recipient=validAddress(req.body?.recipient), amountText=req.body?.amount, durationSeconds=Number(req.body?.durationSeconds);
    if(!recipient) return res.status(400).json({error:"Enter a valid EVM recipient address."});
    if(typeof amountText!=="string" || !/^\d{1,24}(?:\.\d{1,6})?$/.test(amountText)) return res.status(400).json({error:"Enter a positive demo amount with up to six decimal places."});
    const amountBaseUnits=parseUnits(amountText,6);
    if(amountBaseUnits<=0n || amountBaseUnits>DEMO_MAX_BASE_UNITS) return res.status(400).json({error:"Demo amount is outside the supported range."});
    if(!DEMO_DURATIONS.has(durationSeconds)) return res.status(400).json({error:"Choose 1h, 6h, 12h, 24h, 3d, 7d or 30d."});
    const user=await pool.query("SELECT id,wallet_address FROM users WHERE id=$1",[req.identity.sub]);
    if(!user.rowCount || user.rows[0].wallet_address.toLowerCase()!==req.identity.wallet.toLowerCase()) return res.status(401).json({error:"Authenticated wallet profile unavailable. Sign in again."});
    const saved=await pool.query("INSERT INTO demo_issuances(issuer_user_id,issuer_address,recipient_address,amount_base_units,duration_seconds,expires_at) VALUES($1,$2,$3,$4,$5,NOW()+($5 * INTERVAL '1 second')) RETURNING id,issuer_address,recipient_address,amount_base_units::text,duration_seconds,created_at,expires_at,status",[user.rows[0].id,user.rows[0].wallet_address,recipient,amountBaseUnits.toString(),durationSeconds]);
    const item=saved.rows[0];
    await pool.query("INSERT INTO admin_audit_logs(action,actor,details,ip_address) VALUES($1,$2,$3::jsonb,$4)",["demo.issuance.created",user.rows[0].wallet_address,JSON.stringify({id:item.id,recipient,amount:formatUnits(amountBaseUnits,6),durationSeconds}),req.ip]);
    res.status(201).json({issuance:{...item,amount:formatUnits(item.amount_base_units,6),asset:"VEXA-DEMO",disclaimer:"Off-chain demonstration record only; not a blockchain token or USDT."}});
  } catch(e){next(e);}
});
app.get("/api/demo/issuances",requireAuth,async(req,res,next)=>{
  try{
    if(req.identity.role!=="user") return res.status(403).json({error:"User account required."});
    await expireDemoIssuances();
    const q=await pool.query("SELECT id,issuer_address,recipient_address,amount_base_units::text,duration_seconds,created_at,expires_at,CASE WHEN expires_at<=NOW() THEN 'expired' ELSE status END AS status FROM demo_issuances WHERE issuer_user_id=$1 OR lower(recipient_address)=lower($2) ORDER BY created_at DESC LIMIT 100",[req.identity.sub,req.identity.wallet]);
    res.json({asset:"VEXA-DEMO",issuances:q.rows.map(x=>({...x,amount:formatUnits(x.amount_base_units,6)})),disclaimer:"Off-chain demo records only; not spendable tokens."});
  }catch(e){next(e);}
});
app.get("/api/demo/balance/:address",async(req,res,next)=>{
  try{
    const address=validAddress(req.params.address);
    if(!address) return res.status(400).json({error:"Valid EVM wallet address required."});
    await expireDemoIssuances();
    const [balance,records]=await Promise.all([
      pool.query("SELECT COALESCE(SUM(amount_base_units),0)::text AS amount FROM demo_issuances WHERE lower(recipient_address)=lower($1) AND status='active' AND expires_at>NOW()",[address]),
      pool.query("SELECT id,issuer_address,amount_base_units::text,duration_seconds,created_at,expires_at,status FROM demo_issuances WHERE lower(recipient_address)=lower($1) ORDER BY created_at DESC LIMIT 50",[address])
    ]);
    res.json({address,asset:{name:"VexaChain Demo Token",symbol:"VEXA-DEMO",decimals:6},activeBalance:formatUnits(balance.rows[0].amount,6),activeRecords:records.rows.filter(x=>x.status==="active"&&new Date(x.expires_at)>new Date()).length,issuances:records.rows.map(x=>({...x,amount:formatUnits(x.amount_base_units,6)})),ledger:"off-chain",disclaimer:"VEXA-DEMO is visible only in VexaChain's demonstration ledger. It is not Tether, USDT, a blockchain asset, or redeemable value."});
  }catch(e){next(e);}
});
app.get("/api/transactions", requireAuth, async (req, res, next) => {
  try { if (req.identity.role !== "user") return res.status(403).json({ error: "User account required." }); const q = await pool.query("SELECT tx_hash,from_address,to_address,token_address,amount::text,block_number,created_at FROM transactions WHERE user_id=$1 ORDER BY created_at DESC LIMIT 100", [req.identity.sub]); res.json({ transactions: q.rows.map(x => ({ ...x, amount: formatUnits(x.amount, 6), explorerUrl: `https://etherscan.io/tx/${x.tx_hash}` })) }); }
  catch (e) { next(e); }
});
app.post("/api/transactions/confirm", requireAuth, (_, res) => res.status(410).json({
  error:"Real-USDT transfer recording is disabled in DEMO mode. Use the VEXA-DEMO ledger endpoint."
}));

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
app.get("/api/admin/overview",requireAdmin,async(_,res,next)=>{
 try{
  const [users,issuances,active,volume,legacy]=await Promise.all([
   pool.query("SELECT COUNT(*)::int AS count FROM users"),
   pool.query("SELECT COUNT(*)::int AS count FROM demo_issuances"),
   pool.query("SELECT COUNT(*)::int AS count FROM demo_issuances WHERE status='active' AND expires_at>NOW()"),
   pool.query("SELECT COALESCE(SUM(amount_base_units),0)::text AS raw FROM demo_issuances"),
   pool.query("SELECT COUNT(*)::int AS count FROM transactions")
  ]);
  res.json({status:"operational",mode:"demo-ledger",custody:false,networks:["Off-chain EVM-address demo ledger"],asset:"VEXA-DEMO",blockchainRequired:false,platformFee:"0",users:users.rows[0].count,demoIssuances:issuances.rows[0].count,activeDemoIssuances:active.rows[0].count,totalDemoIssued:formatUnits(volume.rows[0].raw,6),legacyRealUsdtRecords:legacy.rows[0].count,updatedAt:new Date().toISOString()});
 }catch(e){next(e);}
});
app.get("/api/admin/users", requireAdmin, async (req, res, next) => {
  try { const q = await pool.query("SELECT u.id,u.wallet_address,u.created_at,u.last_seen_at,COUNT(t.id)::int AS transaction_count FROM users u LEFT JOIN transactions t ON t.user_id=u.id GROUP BY u.id ORDER BY u.created_at DESC LIMIT 200"); res.json({ users: q.rows }); }
  catch (e) { next(e); }
});
app.get("/api/admin/demo-issuances",requireAdmin,async(_,res,next)=>{
 try{
  await expireDemoIssuances();
  const q=await pool.query("SELECT id,issuer_address,recipient_address,amount_base_units::text,duration_seconds,created_at,expires_at,status FROM demo_issuances ORDER BY created_at DESC LIMIT 300");
  res.json({issuances:q.rows.map(x=>({...x,amount:formatUnits(x.amount_base_units,6)}))});
 }catch(e){next(e);}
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
  app.listen(port, () => console.log("VexaChain API listening on " + port + " in DEMO ledger mode"));
  const expirySweep=setInterval(()=>expireDemoIssuances().catch(error=>console.error("Demo expiry sweep failed:",error)),60_000);
  expirySweep.unref?.();
}
start().catch(e => { console.error(e); process.exit(1); });
