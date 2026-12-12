import { useCallback, useEffect, useState } from "react";
import { Clock3, RefreshCw, ShieldAlert, ExternalLink, CheckCircle2 } from "lucide-react";
import OnChainBalances from "../components/OnChainBalances.jsx";

const API = (import.meta.env.VITE_API_BASE_URL || "").replace(/\/$/, "");
const REGISTRY_ADDRESS = import.meta.env.VITE_REGISTRY_CONTRACT_ADDRESS || "";
const REGISTRY_ABI = ["function anchorRecord(bytes32 recordHash,uint32 durationSeconds)"];
const NETWORKS = [
  ["ethereum", "Ethereum"], ["bsc", "BNB Smart Chain"], ["tron", "TRON"],
  ["polygon", "Polygon"], ["arbitrum", "Arbitrum"], ["base", "Base"]
];
const DURATIONS = [
  [3600, "1 hour"], [21600, "6 hours"], [43200, "12 hours"], [86400, "24 hours"],
  [259200, "3 days"], [604800, "7 days"], [2592000, "30 days"]
];
function formatDate(value) { return new Date(value).toLocaleString(); }

export default function Registry({ account, session, walletProvider, tronAccount, tronSession, onConnectTron, onDisconnectTron, toast }) {
  const [network, setNetwork] = useState("ethereum");
  const [recipientAddress, setRecipientAddress] = useState("");
  const [demoAmount, setDemoAmount] = useState("");
  const [durationSeconds, setDurationSeconds] = useState("86400");
  const [entries, setEntries] = useState([]);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [anchorBusy, setAnchorBusy] = useState("");
  const [anchorHashes, setAnchorHashes] = useState({});
  const [settlementTxHash, setSettlementTxHash] = useState("");
  const [settlementRecipient, setSettlementRecipient] = useState("");
  const [settlementAmount, setSettlementAmount] = useState("");
  const [settlements, setSettlements] = useState([]);
  const [settlementBusy, setSettlementBusy] = useState(false);
  const [tronTxHash, setTronTxHash] = useState("");
  const [tronRecipient, setTronRecipient] = useState("");
  const [tronAmount, setTronAmount] = useState("");
  const [tronSettlements, setTronSettlements] = useState([]);
  const [tronSettlementBusy, setTronSettlementBusy] = useState(false);

  const activeSession = network === "tron" ? tronSession : session;
  const loadEntries = useCallback(async () => {
    if (!activeSession) { setEntries([]); return; }
    setLoading(true); setError("");
    try {
      const response = await fetch(API + "/api/registry/entries", { headers: { Authorization: "Bearer " + activeSession } });
      const result = await response.json();
      if (!response.ok) throw Error(result.error || "Could not load records.");
      setEntries(result.entries || []);
    } catch (e) { setError(e.message || "Could not load records."); }
    finally { setLoading(false); }
  }, [activeSession]);
  useEffect(() => { loadEntries(); }, [loadEntries]);

  async function submit(event) {
    event.preventDefault();
    const authenticated = network === "tron" ? Boolean(tronAccount && tronSession) : Boolean(account && session);
    if (!authenticated) {
      toast(network === "tron" ? "Connect and authenticate TronLink to create a TRON record." : "Connect and authenticate an EVM wallet to create this record.", "error");
      return;
    }
    if (!recipientAddress.trim()) { toast("Enter a recipient address.", "error"); return; }
    if (!demoAmount || !/^(?=.*[1-9])\d{1,12}(?:\.\d{1,6})?$/.test(demoAmount)) {
      toast("Enter a positive demonstration quantity with up to six decimal places.", "error"); return;
    }
    const authorization = network === "tron" ? tronSession : session;
    setBusy(true);
    try {
      const response = await fetch(API + "/api/registry/entries", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + authorization },
        body: JSON.stringify({ network, recipientAddress: recipientAddress.trim(), demoAmount, durationSeconds: Number(durationSeconds) })
      });
      const result = await response.json();
      if (!response.ok) throw Error(result.error || "Could not create record.");
      toast(result.entry?.commitment_hash ? "Private commitment prepared. No token transfer was made." : "Temporary VexaChain record created. This is an application record, not an external USDT deposit.", "success");
      setRecipientAddress(""); setDemoAmount("");
      await loadEntries();
    } catch (e) { toast(e.message || "Could not create record.", "error"); }
    finally { setBusy(false); }
  }


  const loadSettlements = useCallback(async () => {
    if (!session) { setSettlements([]); return; }
    try {
      const response = await fetch(API + "/api/settlements", { headers: { Authorization: "Bearer " + session } });
      const result = await response.json();
      if (!response.ok) throw Error(result.error || "Could not load settlement history.");
      setSettlements(result.settlements || []);
    } catch (e) { setError(e.message || "Could not load settlement history."); }
  }, [session]);
  useEffect(() => { loadSettlements(); }, [loadSettlements]);

  async function verifyExistingSettlement(event) {
    event.preventDefault();
    if (!session || !account) { toast("Connect the Ethereum wallet that sent the transfer.", "error"); return; }
    setSettlementBusy(true);
    try {
      const response = await fetch(API + "/api/settlements/verify-ethereum-usdt", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + session },
        body: JSON.stringify({ transactionHash: settlementTxHash.trim(), recipientAddress: settlementRecipient.trim(), amount: settlementAmount.trim() })
      });
      const result = await response.json();
      if (!response.ok) throw Error(result.error || "The transfer could not be verified.");
      setSettlementTxHash(""); setSettlementRecipient(""); setSettlementAmount("");
      toast("Existing Ethereum Mainnet USDt transfer verified and recorded. No new transaction was submitted.", "success");
      await loadSettlements();
    } catch (e) { toast(e.message || "Settlement verification failed.", "error"); }
    finally { setSettlementBusy(false); }
  }


  const loadTronSettlements = useCallback(async () => {
    if (!tronSession) { setTronSettlements([]); return; }
    try {
      const response = await fetch(API + "/api/settlements", { headers: { Authorization: "Bearer " + tronSession } });
      const result = await response.json();
      if (!response.ok) throw Error(result.error || "Could not load TRON settlement history.");
      setTronSettlements((result.settlements || []).filter(item => item.network === "tron"));
    } catch (e) { setError(e.message || "Could not load TRON settlement history."); }
  }, [tronSession]);
  useEffect(() => { loadTronSettlements(); }, [loadTronSettlements]);

  async function verifyExistingTronSettlement(event) {
    event.preventDefault();
    if (!tronSession || !tronAccount) { toast("Connect the TRON wallet that sent the transfer.", "error"); return; }
    setTronSettlementBusy(true);
    try {
      const response = await fetch(API + "/api/settlements/verify-tron-usdt", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + tronSession },
        body: JSON.stringify({ transactionHash: tronTxHash.trim(), recipientAddress: tronRecipient.trim(), amount: tronAmount.trim() })
      });
      const result = await response.json();
      if (!response.ok) throw Error(result.error || "The TRON transfer could not be verified.");
      setTronTxHash(""); setTronRecipient(""); setTronAmount("");
      toast("Existing TRON Mainnet USDt transfer verified. No new transaction was submitted.", "success");
      await loadTronSettlements();
    } catch (e) { toast(e.message || "TRON settlement verification failed.", "error"); }
    finally { setTronSettlementBusy(false); }
  }

  async function anchorEntry(entry) {
    if (!walletProvider || !account || !session) { toast("Connect the record creator wallet first.", "error"); return; }
    if (!REGISTRY_ADDRESS) { toast("Registry contract address is not configured in the frontend environment.", "error"); return; }
    if (!entry.commitment_hash) { toast("This record has no prepared commitment. Ask the administrator to enable commitment preparation.", "error"); return; }
    setAnchorBusy(entry.id);
    try {
      const { BrowserProvider, Contract, getAddress } = await import("ethers");
      const provider = new BrowserProvider(walletProvider);
      const network = await provider.getNetwork();
      if (network.chainId !== 1n) throw Error("Switch your wallet to Ethereum Mainnet.");
      const signer = await provider.getSigner();
      if (getAddress(await signer.getAddress()) !== getAddress(account)) throw Error("Connected wallet does not match the record creator.");
      const contract = new Contract(getAddress(REGISTRY_ADDRESS), REGISTRY_ABI, signer);
      const tx = await contract.anchorRecord(entry.commitment_hash, Number(entry.duration_seconds));
      toast("Anchor transaction submitted. Waiting for the wallet transaction receipt…", "info");
      await tx.wait(3);
      const response = await fetch(API + "/api/registry/entries/" + encodeURIComponent(entry.id) + "/confirm-anchor", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + session },
        body: JSON.stringify({ transactionHash: tx.hash })
      });
      const result = await response.json();
      if (!response.ok) throw Error(result.error || "The backend could not verify the anchor yet.");
      toast("Ethereum Mainnet registry anchor verified. No token balance was transferred or changed.", "success");
      await loadEntries();
    } catch (e) {
      toast(e.shortMessage || e.message || "Could not anchor this record.", "error");
      await loadEntries();
    } finally { setAnchorBusy(""); }
  }

  async function verifyExistingAnchor(entry) {
    const transactionHash = String(anchorHashes[entry.id] || "").trim();
    if (!/^0x[0-9a-fA-F]{64}$/.test(transactionHash)) {
      toast("Paste the 32-byte Ethereum transaction hash for this record.", "error");
      return;
    }
    if (!session) { toast("Reconnect the wallet that created this record.", "error"); return; }
    setAnchorBusy(entry.id);
    try {
      const response = await fetch(API + "/api/registry/entries/" + encodeURIComponent(entry.id) + "/confirm-anchor", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + session },
        body: JSON.stringify({ transactionHash })
      });
      const result = await response.json();
      if (!response.ok) throw Error(result.error || "The backend could not verify the anchor yet.");
      setAnchorHashes(current => ({ ...current, [entry.id]: "" }));
      toast("Ethereum Mainnet registry anchor verified. No token balance was transferred or changed.", "success");
      await loadEntries();
    } catch (e) {
      toast(e.message || "Anchor verification is not complete yet. You can retry with the same transaction hash.", "error");
    } finally { setAnchorBusy(""); }
  }

  return <section className="panel registry-panel">
    <div className="between">
      <div><small className="registry-kicker">VEXACHAIN / TEMPORARY REGISTRY</small><h2>Create temporary record</h2></div>
      <span className="registry-tag">Off-chain only</span>
    </div>
    <div className="registry-warning"><ShieldAlert size={18}/><span><b>Not USDT, not a token, and not a wallet balance.</b> This feature creates a VexaChain record only. It cannot appear as genuine USDT in external wallets or exchanges. No blockchain transaction is submitted.</span></div>
    <OnChainBalances session={session} tronSession={tronSession} />
    <form onSubmit={submit}>
      <label>Recipient network</label>
      <select value={network} onChange={e=>setNetwork(e.target.value)}>{NETWORKS.map(([value,label])=><option key={value} value={value}>{label}</option>)}</select>
      <label>Recipient address</label>
      <input value={recipientAddress} onChange={e=>setRecipientAddress(e.target.value)} placeholder={network==="tron"?"T...":"0x..."} autoComplete="off" spellCheck="false"/>
      <label>Demonstration quantity (not USDT)</label>
      <input value={demoAmount} onChange={e=>setDemoAmount(e.target.value)} placeholder="100.00" inputMode="decimal"/>
      <label>Record visibility duration</label>
      <select value={durationSeconds} onChange={e=>setDurationSeconds(e.target.value)}>{DURATIONS.map(([value,label])=><option key={value} value={value}>{label}</option>)}</select>
      <button className="yellow full" type="submit" disabled={busy||!activeSession||!(network === "tron" ? tronAccount : account)||!recipientAddress.trim()||!demoAmount}>{busy?"Creating record…":"Create temporary record"}</button>
    </form>
    <p className="fine"><Clock3 size={14}/> Expiry applies to the VexaChain record and registry anchor only. Blockchain history and external wallet balances are unaffected. Anchoring publishes only a salted commitment and requires Ethereum Mainnet gas.</p>
    <div className="registry-history">
      <div className="between"><h3>Verify an existing Ethereum USDt transfer</h3></div>
      <div className="registry-warning"><ShieldAlert size={18}/><span>This verifies a transfer that has already occurred on Ethereum Mainnet. Your connected wallet must be the transaction sender. VexaChain will not submit a transfer, create USDt, or change a wallet balance.</span></div>
      <form onSubmit={verifyExistingSettlement}>
        <label>Ethereum transaction hash</label>
        <input value={settlementTxHash} onChange={e=>setSettlementTxHash(e.target.value)} placeholder="0x…" autoComplete="off" spellCheck="false"/>
        <label>Recipient address</label>
        <input value={settlementRecipient} onChange={e=>setSettlementRecipient(e.target.value)} placeholder="0x…" autoComplete="off" spellCheck="false"/>
        <label>Actual USDt amount</label>
        <input value={settlementAmount} onChange={e=>setSettlementAmount(e.target.value)} placeholder="10.00" inputMode="decimal"/>
        <button className="connect" type="submit" disabled={settlementBusy||!session||!settlementTxHash.trim()||!settlementRecipient.trim()||!settlementAmount.trim()}>{settlementBusy?"Verifying…":"Verify existing settlement"}</button>
      </form>
      <div className="between"><h3>Verified external settlements</h3><button className="connect" type="button" onClick={loadSettlements}>Refresh</button></div>
      {settlements.length===0?<div className="empty">No verified external settlements recorded for this wallet.</div>
        :<div className="activity-list">{settlements.map(item=><div className="activity-row" key={item.id}><div><b>{item.amount} USDt · Ethereum Mainnet</b><small>{item.sender_address.slice(0,12)}… → {item.recipient_address.slice(0,12)}…</small><small>{item.confirmations} confirmations · {formatDate(item.verified_at)}</small><small><a href={"https://etherscan.io/tx/"+item.tx_hash} target="_blank" rel="noreferrer">View transaction <ExternalLink size={12}/></a></small></div><span className="registry-verified"><CheckCircle2 size={14}/> Verified</span></div>)}</div>}
    </div>

    <div className="registry-history">
      <div className="between"><h3>Verify an existing TRON USDt transfer</h3>
        {tronSession
          ? <button className="connect" type="button" onClick={onDisconnectTron}>Disconnect TronLink</button>
          : <button className="connect" type="button" onClick={onConnectTron}>Connect TronLink</button>}
      </div>
      <div className="registry-warning"><ShieldAlert size={18}/><span>Connect the TRON wallet that sent the transfer. VexaChain checks the issuer-listed TRC-20 USDt contract, the sender and recipient event, amount, and 20 confirmations. Signing the login message does not send a transaction or spend TRX.</span></div>
      {tronSession
        ? <>
          <p className="fine">Authenticated TRON sender: <b>{tronAccount || "Connected wallet"}</b></p>
          <form onSubmit={verifyExistingTronSettlement}>
            <label>TRON transaction ID (64 hex characters)</label>
            <input value={tronTxHash} onChange={e=>setTronTxHash(e.target.value)} placeholder="Transaction ID" autoComplete="off" spellCheck="false"/>
            <label>Recipient TRON address</label>
            <input value={tronRecipient} onChange={e=>setTronRecipient(e.target.value)} placeholder="T..." autoComplete="off" spellCheck="false"/>
            <label>Actual USDt amount</label>
            <input value={tronAmount} onChange={e=>setTronAmount(e.target.value)} placeholder="10.00" inputMode="decimal"/>
            <button className="connect" type="submit" disabled={tronSettlementBusy||!tronTxHash.trim()||!tronRecipient.trim()||!tronAmount.trim()}>{tronSettlementBusy?"Verifying…":"Verify existing TRON settlement"}</button>
          </form>
          <div className="between"><h3>Verified TRON settlements</h3><button className="connect" type="button" onClick={loadTronSettlements}>Refresh</button></div>
          {tronSettlements.length===0?<div className="empty">No verified TRON USDt transfers recorded for this wallet.</div>
            :<div className="activity-list">{tronSettlements.map(item=><div className="activity-row" key={item.id}><div><b>{item.amount} USDt · TRON Mainnet</b><small>{item.sender_address.slice(0,10)}… → {item.recipient_address.slice(0,10)}…</small><small>{item.confirmations} confirmations · {formatDate(item.verified_at)}</small><small><a href={"https://tronscan.org/#/transaction/"+item.tx_hash} target="_blank" rel="noreferrer">View transaction <ExternalLink size={12}/></a></small></div><span className="registry-verified"><CheckCircle2 size={14}/> Verified</span></div>)}</div>}
        </>
        : <div className="empty">Connect TronLink to verify a real, already-confirmed TRON USDt transfer.</div>}
    </div>

    <div className="registry-history">
      <div className="between"><h3>My records</h3><button className="connect" type="button" onClick={loadEntries} disabled={loading}><RefreshCw size={14}/> Refresh</button></div>
      {!session?<div className="empty">Connect your wallet to view your records.</div>
        :error?<p className="error">{error}</p>
        :loading&&entries.length===0?<div className="empty">Loading records…</div>
        :entries.length===0?<div className="empty">No temporary records yet.</div>
        :<div className="activity-list">{entries.map(entry=><div className="activity-row" key={entry.id}>
          <div><b>{entry.demo_amount} DEMO · {entry.network.toUpperCase()}</b>
            <small>{entry.recipient_address.slice(0,12)}…{entry.recipient_address.slice(-6)} · Expires {formatDate(entry.expires_at)}</small>
            <small className="registry-status">{entry.status==="expired"?"Expired":entry.status==="anchored"?"Mainnet commitment anchored":"VexaChain record only"}</small>
            {entry.commitment_hash&&<small>Commitment: {entry.commitment_hash.slice(0,14)}…{entry.commitment_hash.slice(-8)}</small>}
            {entry.anchor_tx_hash&&<small><a href={"https://etherscan.io/tx/"+entry.anchor_tx_hash} target="_blank" rel="noreferrer">View verified anchor <ExternalLink size={12}/></a></small>}
          </div>
          <div className="registry-actions"><span className="registry-tag">NOT USDT</span>
            {entry.commitment_hash&&!entry.anchor_tx_hash&&entry.status==="awaiting_anchor"&&<>
              <button className="connect" type="button" disabled={!!anchorBusy||!REGISTRY_ADDRESS||!walletProvider} onClick={()=>anchorEntry(entry)}>{anchorBusy===entry.id?"Confirming…":"Anchor on Ethereum"}</button>
              <input aria-label="Existing Ethereum anchor transaction hash" value={anchorHashes[entry.id]||""} onChange={e=>setAnchorHashes(current=>({...current,[entry.id]:e.target.value}))} placeholder="0x transaction hash" autoComplete="off" spellCheck="false"/>
              <button className="connect" type="button" disabled={!!anchorBusy||!(anchorHashes[entry.id]||"").trim()} onClick={()=>verifyExistingAnchor(entry)}>{anchorBusy===entry.id?"Verifying…":"Verify submitted transaction"}</button>
            </>}
            {entry.anchor_tx_hash&&<span className="registry-verified"><CheckCircle2 size={14}/> Verified</span>}
          </div>
        </div>)}</div>}
    </div>
  </section>;
}
