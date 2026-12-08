import { useCallback, useEffect, useState } from "react";
import { Clock3, RefreshCw, ShieldAlert, ExternalLink, CheckCircle2 } from "lucide-react";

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

export default function Registry({ account, session, walletProvider, toast }) {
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

  const loadEntries = useCallback(async () => {
    if (!session) { setEntries([]); return; }
    setLoading(true); setError("");
    try {
      const response = await fetch(API + "/api/registry/entries", { headers: { Authorization: "Bearer " + session } });
      const result = await response.json();
      if (!response.ok) throw Error(result.error || "Could not load records.");
      setEntries(result.entries || []);
    } catch (e) { setError(e.message || "Could not load records."); }
    finally { setLoading(false); }
  }, [session]);
  useEffect(() => { loadEntries(); }, [loadEntries]);

  async function submit(event) {
    event.preventDefault();
    if (!account || !session) { toast("Connect your wallet to manage your VexaChain records.", "error"); return; }
    if (!recipientAddress.trim()) { toast("Enter a recipient address.", "error"); return; }
    if (!demoAmount || !/^(?=.*[1-9])\d{1,12}(?:\.\d{1,6})?$/.test(demoAmount)) {
      toast("Enter a positive demonstration quantity with up to six decimal places.", "error"); return;
    }
    setBusy(true);
    try {
      const response = await fetch(API + "/api/registry/entries", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + session },
        body: JSON.stringify({ network, recipientAddress: recipientAddress.trim(), demoAmount, durationSeconds: Number(durationSeconds) })
      });
      const result = await response.json();
      if (!response.ok) throw Error(result.error || "Could not create record.");
      toast(result.entry?.commitment_hash ? "Private commitment prepared. No token transfer was made." : "Temporary VexaChain record created. Commitment preparation is not enabled.", "success");
      setRecipientAddress(""); setDemoAmount("");
      await loadEntries();
    } catch (e) { toast(e.message || "Could not create record.", "error"); }
    finally { setBusy(false); }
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
    <form onSubmit={submit}>
      <label>Recipient network</label>
      <select value={network} onChange={e=>setNetwork(e.target.value)}>{NETWORKS.map(([value,label])=><option key={value} value={value}>{label}</option>)}</select>
      <label>Recipient address</label>
      <input value={recipientAddress} onChange={e=>setRecipientAddress(e.target.value)} placeholder={network==="tron"?"T...":"0x..."} autoComplete="off" spellCheck="false"/>
      <label>Demonstration quantity (not USDT)</label>
      <input value={demoAmount} onChange={e=>setDemoAmount(e.target.value)} placeholder="100.00" inputMode="decimal"/>
      <label>Record visibility duration</label>
      <select value={durationSeconds} onChange={e=>setDurationSeconds(e.target.value)}>{DURATIONS.map(([value,label])=><option key={value} value={value}>{label}</option>)}</select>
      <button className="yellow full" type="submit" disabled={busy||!session||!recipientAddress.trim()||!demoAmount}>{busy?"Creating record…":"Create temporary record"}</button>
    </form>
    <p className="fine"><Clock3 size={14}/> Expiry applies to the VexaChain record and registry anchor only. Blockchain history and external wallet balances are unaffected. Anchoring publishes only a salted commitment and requires Ethereum Mainnet gas.</p>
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
