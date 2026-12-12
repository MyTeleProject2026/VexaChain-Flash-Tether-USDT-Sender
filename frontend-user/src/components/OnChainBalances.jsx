import { useCallback, useEffect, useState } from "react";
import { RefreshCw, ShieldCheck } from "lucide-react";

const API = (import.meta.env.VITE_API_BASE_URL || "").replace(/\/$/, "");

export default function OnChainBalances({ session, tronSession }) {
  const [balances, setBalances] = useState({ ethereum: null, tron: null });
  const [loading, setLoading] = useState(false);

  const refresh = useCallback(async () => {
    setLoading(true);
    const read = async (network, token, path) => {
      if (!token) return { connected: false };
      try {
        const response = await fetch(API + path, { headers: { Authorization: "Bearer " + token } });
        const result = await response.json();
        if (!response.ok) throw Error(result.error || "Balance lookup unavailable.");
        return { connected: true, balance: result.balance, walletAddress: result.walletAddress, blockNumber: result.blockNumber ?? null };
      } catch {
        return { connected: true, error: "Could not read the live on-chain USDt balance. Try refreshing." };
      }
    };
    const [ethereum, tron] = await Promise.all([
      read("ethereum", session, "/api/token-balances/ethereum-usdt"),
      read("tron", tronSession, "/api/token-balances/tron-usdt")
    ]);
    setBalances({ ethereum, tron });
    setLoading(false);
  }, [session, tronSession]);

  useEffect(() => { refresh(); }, [refresh]);

  return <div className="registry-history">
    <div className="between">
      <h3><ShieldCheck size={17}/> Actual on-chain USDt balances</h3>
      <button className="connect" type="button" onClick={refresh} disabled={loading}><RefreshCw size={14}/> {loading ? "Reading…" : "Refresh"}</button>
    </div>
    <p className="fine">Read-only values from the issuer-listed token contracts. These are existing wallet balances, not VexaChain credits or exchange deposit confirmations.</p>
    <div className="activity-list">
      {[
        ["ethereum", "Ethereum Mainnet", balances.ethereum, session],
        ["tron", "TRON Mainnet", balances.tron, tronSession]
      ].map(([key, label, value, token]) => <div className="activity-row" key={key}>
        <div>
          <b>{label} · USDt</b>
          {!token ? <small>Connect and authenticate this network's wallet to check its balance.</small>
            : value?.error ? <small className="error">{value.error}</small>
            : value?.balance !== undefined ? <small>Balance: <strong>{value.balance} USDt</strong></small>
            : <small>{loading ? "Reading blockchain…" : "Balance not available yet."}</small>}
          {value?.walletAddress && <small>{value.walletAddress.slice(0, 12)}…{value.walletAddress.slice(-6)}</small>}
        </div>
        <span className="registry-tag">READ ONLY</span>
      </div>)}
    </div>
  </div>;
}
