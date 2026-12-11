import { useEffect,useState } from "react";
import { ShieldCheck,LayoutDashboard,LockKeyhole,RefreshCw,LogOut,Users,Clock3,Settings,Save,Activity } from "lucide-react";
const api=(import.meta.env.VITE_API_BASE_URL||"").replace(/\/$/,"");
export default function App(){
  const [token,T]=useState(sessionStorage.getItem("adminToken")||"");
  const [user,U]=useState(""); const [pass,P]=useState("");
  const [data,D]=useState(null); const [users,US]=useState([]); const [entries,EN]=useState([]); const [audit,AU]=useState([]); const [settlements,SE]=useState([]);
  const [tab,TB]=useState("overview"); const [error,E]=useState(""); const [notice,N]=useState(""); const [busy,B]=useState(false); const [settings,ST]=useState(null); const [saving,SV]=useState(false); const [health,HE]=useState([]); const [tokenRefs,TR]=useState([]);
  async function request(path,t=token){const r=await fetch(api+path,{headers:{Authorization:"Bearer "+t}});const d=await r.json();if(!r.ok)throw Error(d.error||"Request failed.");return d}
  async function load(t=token){
    if(!t)return; B(true);E("");
    try{
      const [overview,people,records,logs,config,rpc,registry,settlementData]=await Promise.all([
        request("/api/admin/overview",t),request("/api/admin/users",t),request("/api/admin/registry",t),request("/api/admin/audit",t),request("/api/admin/settings",t),request("/api/admin/network-health",t),request("/api/admin/token-registry",t),request("/api/admin/settlements",t)
      ]);
      D(overview);US(people.users||[]);EN(records.entries||[]);AU(logs.events||[]);ST(config);HE(rpc.networks||[]);TR(registry.assets||[]);SE(settlementData.settlements||[]);
      T(t);sessionStorage.setItem("adminToken",t);
    }catch(e){E(e.message);D(null);if(e.message.includes("Session")||e.message.includes("Authentication"))logout()}
    finally{B(false)}
  }
  async function login(e){
    e.preventDefault();B(true);E("");
    try{
      const r=await fetch(api+"/api/admin/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({username:user,password:pass})});
      const d=await r.json();if(!r.ok)throw Error(d.error||"Login failed.");P("");await load(d.token);
    }catch(e){E(e.message);B(false)}
  }
  function logout(){T("");D(null);US([]);EN([]);AU([]);ST(null);sessionStorage.removeItem("adminToken")}
  async function saveSettings(e){
    e.preventDefault();SV(true);E("");N("");
    try{
      const r=await fetch(api+"/api/admin/settings",{method:"PUT",headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},body:JSON.stringify({settings:settings.settings})});
      const d=await r.json();if(!r.ok)throw Error(d.error||"Unable to save settings.");
      ST(d);N("Settings saved successfully.");
    }catch(e){E(e.message);N("")}finally{SV(false)}
  }
  function patchSettings(patch){ST(current=>({...current,settings:{...current.settings,...patch}}))}
  const networks=[["ethereum","Ethereum"],["bsc","BNB Smart Chain"],["tron","TRON"],["polygon","Polygon"],["arbitrum","Arbitrum One"],["base","Base"]];
  const durations=[[3600,"1 hour"],[21600,"6 hours"],[43200,"12 hours"],[86400,"24 hours"],[259200,"3 days"],[604800,"7 days"],[2592000,"30 days"]];
  useEffect(()=>{if(token)load(token)},[]);
  return <div className="layout"><aside><div className="brand"><b>V</b> VexaChain</div><small>REGISTRY ADMIN</small>
    {data&&<><button className={tab==="overview"?"nav active":"nav"} onClick={()=>TB("overview")}><LayoutDashboard/> Overview</button>
      <button className={tab==="users"?"nav active":"nav"} onClick={()=>TB("users")}><Users/> Wallet users</button>
      <button className={tab==="records"?"nav active":"nav"} onClick={()=>TB("records")}><Clock3/> Temporary records</button><button className={tab==="settlements"?"nav active":"nav"} onClick={()=>TB("settlements")}><Activity/> Verified settlements</button>
      <button className={tab==="audit"?"nav active":"nav"} onClick={()=>TB("audit")}><ShieldCheck/> Audit log</button><button className={tab==="settings"?"nav active":"nav"} onClick={()=>TB("settings")}><Settings/> Configuration</button><button className={tab==="health"?"nav active":"nav"} onClick={()=>TB("health")}><Activity/> Network health</button><button className={tab==="tokens"?"nav active":"nav"} onClick={()=>TB("tokens")}><ShieldCheck/> USDt registry</button></>}
    <div className="bottom"><ShieldCheck/> Demo registry only</div></aside>
    <main><header><div><small>CONTROL CENTER</small><h1>Temporary registry</h1></div>{data&&<button onClick={logout}><LogOut/> Sign out</button>}</header>
      {!data?<form className="card login" onSubmit={login}><LockKeyhole/><h2>Administrator sign in</h2><p>Use the administrator credentials configured on the backend.</p>
        <input autoComplete="username" value={user} onChange={e=>U(e.target.value)} placeholder="Username"/>
        <input autoComplete="current-password" type="password" value={pass} onChange={e=>P(e.target.value)} placeholder="Password"/>
        <button disabled={!user||!pass||busy}>{busy?"Signing in…":"Sign in securely"}</button>{error&&<p className="error">{error}</p>}</form>
      :<>{error&&<p className="error">{error}</p>}{notice&&<p className="success">{notice}</p>}<div className="row"><p className="muted">VexaChain records only · no token transfers</p><button onClick={()=>load()} disabled={busy}><RefreshCw/> Refresh</button></div>
        {tab==="overview"?<><section className="cards">{[["REGISTERED WALLETS",data.registeredWallets],["TOTAL RECORDS",data.totalRecords],["ACTIVE RECORDS",data.activeRecords],["EXPIRED RECORDS",data.expiredRecords]].map(([a,b])=><div className="card" key={a}><small>{a}</small><h2>{b}</h2></div>)}</section>
          <section className="card"><h2>Registry configuration</h2><p>Status: {data.status}</p><p>Recipient networks: {data.networks.join(", ")}</p><p>Blockchain submission: disabled</p><p>External wallet balance effect: none</p><p>Updated: {new Date(data.updatedAt).toLocaleString()}</p></section></>
        :tab==="settlements"?<section className="card"><h2>Verified external settlements</h2><p className="muted">Only independently confirmed on-chain USDt transfers are listed. These are actual transfers, not VexaChain-generated credits. TRON and Ethereum are supported by the current settlement verification API.</p><div className="table-wrap"><table><thead><tr><th>Network</th><th>Transaction</th><th>Sender</th><th>Recipient</th><th>Amount</th><th>Block</th><th>Confirmations</th><th>Verified</th></tr></thead><tbody>{settlements.map(x=><tr key={x.id}><td>{x.network.toUpperCase()}</td><td><a href={(x.network==="tron"?"https://tronscan.org/#/transaction/":"https://etherscan.io/tx/")+encodeURIComponent(x.tx_hash)} target="_blank" rel="noreferrer">{x.tx_hash.slice(0,10)}…</a></td><td>{x.sender_address.slice(0,8)}…</td><td>{x.recipient_address.slice(0,8)}…</td><td>{x.amount} USDt</td><td>{x.block_number}</td><td>{x.confirmations}</td><td>{new Date(x.verified_at).toLocaleString()}</td></tr>)}</tbody></table></div>{settlements.length===0&&<p className="muted">No verified external settlements have been recorded.</p>}</section>
        :tab==="tokens"?<section className="card"><h2>Issuer-published USDt references</h2><p className="muted">Read-only reference data from Tether's supported-protocols documentation. This does not authorize token transfers or external balance credits.</p><div className="table-wrap"><table><thead><tr><th>Network</th><th>Standard</th><th>Contract</th><th>Reference status</th></tr></thead><tbody>{tokenRefs.map(x=><tr key={x.network}><td>{x.network}</td><td>{x.standard||"—"}</td><td>{x.contractAddress||"Not listed"}</td><td>{x.verification}</td></tr>)}</tbody></table></div><p><a href="https://tether.to/en/supported-protocols/" target="_blank" rel="noreferrer">Open Tether's official supported-protocols page</a></p><p className="muted">Networks absent from the issuer's list are deliberately not assigned guessed contracts. Confirm any new deployment with the issuer before enabling it.</p></section>
        :tab==="health"?<section className="card"><h2>Mainnet RPC health</h2><p className="muted">Read-only chain connectivity checks. Configure HTTPS RPC endpoint variables on the backend; never put wallet private keys here.</p><div className="table-wrap"><table><thead><tr><th>Network</th><th>Status</th><th>Expected chain</th><th>Detected chain</th><th>Latest block</th></tr></thead><tbody>{health.map(x=><tr key={x.network}><td>{x.network}</td><td>{x.status}</td><td>{x.expectedChainId??"—"}</td><td>{x.chainId??x.actualChainId??"—"}</td><td>{x.latestBlock??"—"}</td></tr>)}</tbody></table></div><p className="muted">RPC health does not verify USDT contract authenticity or create/credit token balances. TRON health checks the configured TRON endpoint and latest block; endpoint trust remains an administrator responsibility.</p></section>
        :tab==="users"?<section className="card"><h2>Wallet users</h2><div className="table-wrap"><table><thead><tr><th>Wallet</th><th>Joined</th><th>Records</th></tr></thead><tbody>{users.map(x=><tr key={x.id}><td>{x.wallet_address.slice(0,10)}…{x.wallet_address.slice(-7)}</td><td>{new Date(x.created_at).toLocaleDateString()}</td><td>{x.record_count}</td></tr>)}</tbody></table></div></section>
        :tab==="settings"?<section className="card"><h2>Platform configuration</h2><p className="muted">These settings control demonstration-record creation only. Contract addresses are reference metadata; they do not authorize transfers or change external wallet balances.</p>
          {settings&&<form onSubmit={saveSettings} className="settings-form">
            <h3>Enabled mainnets</h3>{networks.map(([id,label])=><label className="setting-row" key={id}><input type="checkbox" checked={settings.settings.enabledNetworks.includes(id)} onChange={e=>patchSettings({enabledNetworks:e.target.checked?[...settings.settings.enabledNetworks,id]:settings.settings.enabledNetworks.filter(x=>x!==id)})}/>{label}</label>)}
            <h3>Allowed visibility durations</h3>{durations.map(([value,label])=><label className="setting-row" key={value}><input type="checkbox" checked={settings.settings.allowedDurationsSeconds.includes(value)} onChange={e=>patchSettings({allowedDurationsSeconds:e.target.checked?[...settings.settings.allowedDurationsSeconds,value]:settings.settings.allowedDurationsSeconds.filter(x=>x!==value)})}/>{label}</label>)}
            <h3>Maximum demonstration amount</h3><input value={settings.settings.maxDemoAmount} onChange={e=>patchSettings({maxDemoAmount:e.target.value})} inputMode="decimal"/>
            <h3>Token contract reference metadata</h3><p className="muted">Optional network address references. They are not presented as verified Tether contracts.</p>
            {networks.map(([id,label])=><label className="field" key={id}>{label}<input value={settings.settings.tokenContracts?.[id]||""} placeholder="Optional contract address" onChange={e=>patchSettings({tokenContracts:{...settings.settings.tokenContracts,[id]:e.target.value}})}/></label>)}
            <button disabled={saving||!settings.settings.enabledNetworks.length||!settings.settings.allowedDurationsSeconds.length}><Save/>{saving?"Saving…":"Save configuration"}</button>
            <p className="muted">Last updated: {settings.updatedAt?new Date(settings.updatedAt).toLocaleString():"Defaults"} · Saved changes are recorded in the audit log.</p>
          </form>}</section>
        :tab==="records"?<section className="card"><h2>Temporary records</h2><div className="table-wrap"><table><thead><tr><th>Created</th><th>Network</th><th>Recipient</th><th>Demo quantity</th><th>Expires</th><th>Anchor</th><th>Status</th></tr></thead><tbody>{entries.map(x=><tr key={x.id}><td>{new Date(x.created_at).toLocaleString()}</td><td>{x.network}</td><td>{x.recipient_address.slice(0,10)}…</td><td>{x.demo_amount} DEMO</td><td>{new Date(x.expires_at).toLocaleString()}</td><td>{x.anchor_tx_hash?<a href={"https://etherscan.io/tx/"+x.anchor_tx_hash} target="_blank" rel="noreferrer">View transaction</a>:x.commitment_hash?"Prepared · not anchored":"Not prepared"}</td><td>{x.status}</td></tr>)}</tbody></table></div><p className="muted">All quantities are demonstration metadata only, not token balances.</p></section>
        :<section className="card"><h2>Security audit log</h2><div className="table-wrap"><table><thead><tr><th>Time</th><th>Event</th><th>Actor</th><th>Details</th><th>IP</th></tr></thead><tbody>{audit.map(x=><tr key={x.id}><td>{new Date(x.created_at).toLocaleString()}</td><td>{x.action}</td><td>{x.actor}</td><td><code>{JSON.stringify(x.details)}</code></td><td>{x.ip_address||"—"}</td></tr>)}</tbody></table></div></section>}
      </>}</main></div>;
}
