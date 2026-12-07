import { useCallback, useEffect, useState } from "react";
import { Clock3, RefreshCw, ShieldAlert } from "lucide-react";

const API = (import.meta.env.VITE_API_BASE_URL || "").replace(/\/$/, "");
const NETWORKS = [
  ["ethereum", "Ethereum"],
  ["bsc", "BNB Smart Chain"],
  ["tron", "TRON"],
  ["polygon", "Polygon"],
  ["arbitrum", "Arbitrum"],
  ["base", "Base"]
];
const DURATIONS = [
  [3600, "1 hour"],
  [21600, "6 hours"],
  [43200, "12 hours"],
  [86400, "24 hours"],
  [259200, "3 days"],
  [604800, "7 days"],
  [2592000, "30 days"]
];

function formatDate(value) {
  return new Date(value).toLocaleString();
}

export default function Registry({ account, session, toast }) {
  const [network, setNetwork] = useState("ethereum");
  const [recipientAddress, setRecipientAddress] = useState("");
  const [demoAmount, setDemoAmount] = useState("");
  const [durationSeconds, setDurationSeconds] = useState("86400");
  const [entries, setEntries] = useState([]);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const loadEntries = useCallback(async () => {
    if (!session) { setEntries([]); return; }
    setLoading(true);
    setError("");
    try {
      const response = await fetch(API + "/api/registry/entries", {
        headers: { Authorization: "Bearer " + session }
      });
      const result = await response.json();
      if (!response.ok) throw Error(result.error || "Could not load registry records.");
      setEntries(result.entries || []);
    } catch (e) {
      setError(e.message || "Could not load registry records.");
    } finally {
      setLoading(false);
    }
  }, [session]);

  useEffect(() => { loadEntries(); }, [loadEntries]);

  async function submit(event) {
    event.preventDefault();
    if (!account || !session) {
      toast("Connect and authenticate your Ethereum wallet to use the VexaChain registry.", "error");
      return;
    }
    if (!recipientAddress.trim()) {
      toast("Enter the recipient wallet address.", "error");
      return;
    }
    if (!demoAmount || !/^(?:0*[1-9]\d{0,11})(?:\.\d{1,6})?$/.test(demoAmount)) {
      toast("Enter a positive demo amount with up to six decimal places.", "error");
      return;
    }
    setBusy(true);
    try {
      const response = await fetch(API + "/api/registry/entries", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + session
        },
        body: JSON.stringify({
          network,
          recipientAddress: recipientAddress.trim(),
          demoAmount,
          durationSeconds: Number(durationSeconds)
        })
      });
      const result = await response.json();
      if (!response.ok) throw Error(result.error || "Could not create demonstration record.");
      toast("VexaChain demonstration record created. No blockchain transaction was sent.", "success");
      setRecipientAddress("");
      setDemoAmount("");
      await loadEntries();
    } catch (e) {
      toast(e.message || "Could not create demonstration record.", "error");
    } finally {
      setBusy(false);
    }
  }

  return <section className="panel registry-panel">
    <div className="between">
      <div>
        <small className="registry-kicker">VEXACHAIN / DEMONSTRATION</small>
        <h2>Temporary demo registry</h2>
      </div>
      <span className="registry-tag">Off-chain record</span>
    </div>
    <p className="muted">Create a time-limited demonstration entry associated with a recipient address. It appears only in VexaChain and is not a token transfer.</p>
    <div className="registry-warning">
      <ShieldAlert size={18}/>
      <span><b>Not USDT and not a wallet balance.</b> This creates a database record only. It does not send tokens, change balances in MetaMask/TronLink/other wallets, or submit an on-chain registry transaction.</span>
    </div>
    <form onSubmit={submit}>
      <label>Network</label>
      <select value={network} onChange={e => setNetwork(e.target.value)}>
        {NETWORKS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select>
      <label>Recipient wallet address</label>
      <input value={recipientAddress} onChange={e => setRecipientAddress(e.target.value)} placeholder={network === "tron" ? "T..." : "0x..."} autoComplete="off" spellCheck="false"/>
      <label>Demo amount (not USDT)</label>
      <input value={demoAmount} onChange={e => setDemoAmount(e.target.value)} placeholder="100.00" inputMode="decimal"/>
      <label>Demo visibility duration</label>
      <select value={durationSeconds} onChange={e => setDurationSeconds(e.target.value)}>
        {DURATIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select>
      <button className="yellow full" type="submit" disabled={busy || !session || !recipientAddress.trim() || !demoAmount}>
        {busy ? "Creating record…" : "Create demo record"}
      </button>
    </form>
    <p className="fine"><Clock3 size={14}/> Entries expire from this VexaChain registry after the selected duration.</p>
    <div className="registry-history">
      <div className="between">
        <h3>My demo records</h3>
        <button className="connect" type="button" onClick={loadEntries} disabled={loading}><RefreshCw size={14}/> Refresh</button>
      </div>
      {!session ? <div className="empty">Connect your wallet to view your records.</div>
        : error ? <p className="error">{error}</p>
        : loading && entries.length === 0 ? <div className="empty">Loading records…</div>
        : entries.length === 0 ? <div className="empty">No demonstration records yet.</div>
        : <div className="activity-list">{entries.map(entry => <div className="activity-row" key={entry.id}>
          <div>
            <b>{entry.demo_amount} DEMO · {entry.network.toUpperCase()}</b>
            <small>{entry.recipient_address.slice(0, 12)}…{entry.recipient_address.slice(-6)} · Expires {formatDate(entry.expires_at)}</small>
            <small className="registry-status">{entry.status === "expired" ? "Expired" : "Awaiting anchor · Off-chain only"}</small>
          </div>
          <span className="registry-tag">NOT USDT</span>
        </div>)}</div>}
    </div>
  </section>;
}
