import { useEffect,useState } from "react";
import { ShieldCheck,LayoutDashboard,LockKeyhole,RefreshCw,LogOut,Users,Clock3 } from "lucide-react";
const api=(import.meta.env.VITE_API_BASE_URL||"").replace(/\/$/,"");
export default function App(){
  const [token,T]=useState(sessionStorage.getItem("adminToken")||"");
  const [user,U]=useState(""); const [pass,P]=useState("");
  const [data,D]=useState(null); const [users,US]=useState([]); const [entries,EN]=useState([]); const [audit,AU]=useState([]);
  const [tab,TB]=useState("overview"); const [error,E]=useState(""); const [busy,B]=useState(false);
  async function request(path,t=token){const r=await fetch(api+path,{headers:{Authorization:"Bearer "+t}});const d=await r.json();if(!r.ok)throw Error(d.error||"Request failed.");return d}
  async function load(t=token){
    if(!t)return; B(true);E("");
    try{
      const [overview,people,records,logs]=await Promise.all([
        request("/api/admin/overview",t),request("/api/admin/users",t),request("/api/admin/registry",t),request("/api/admin/audit",t)
      ]);
      D(overview);US(people.users||[]);EN(records.entries||[]);AU(logs.events||[]);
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
  function logout(){T("");D(null);US([]);EN([]);AU([]);sessionStorage.removeItem("adminToken")}
  useEffect(()=>{if(token)load(token)},[]);
  return <div className="layout"><aside><div className="brand"><b>V</b> VexaChain</div><small>REGISTRY ADMIN</small>
    {data&&<><button className={tab==="overview"?"nav active":"nav"} onClick={()=>TB("overview")}><LayoutDashboard/> Overview</button>
      <button className={tab==="users"?"nav active":"nav"} onClick={()=>TB("users")}><Users/> Wallet users</button>
      <button className={tab==="records"?"nav active":"nav"} onClick={()=>TB("records")}><Clock3/> Temporary records</button>
      <button className={tab==="audit"?"nav active":"nav"} onClick={()=>TB("audit")}><ShieldCheck/> Audit log</button></>}
    <div className="bottom"><ShieldCheck/> Demo registry only</div></aside>
    <main><header><div><small>CONTROL CENTER</small><h1>Temporary registry</h1></div>{data&&<button onClick={logout}><LogOut/> Sign out</button>}</header>
      {!data?<form className="card login" onSubmit={login}><LockKeyhole/><h2>Administrator sign in</h2><p>Use the administrator credentials configured on the backend.</p>
        <input autoComplete="username" value={user} onChange={e=>U(e.target.value)} placeholder="Username"/>
        <input autoComplete="current-password" type="password" value={pass} onChange={e=>P(e.target.value)} placeholder="Password"/>
        <button disabled={!user||!pass||busy}>{busy?"Signing in…":"Sign in securely"}</button>{error&&<p className="error">{error}</p>}</form>
      :<>{error&&<p className="error">{error}</p>}<div className="row"><p className="muted">VexaChain records only · no token transfers</p><button onClick={()=>load()} disabled={busy}><RefreshCw/> Refresh</button></div>
        {tab==="overview"?<><section className="cards">{[["REGISTERED WALLETS",data.registeredWallets],["TOTAL RECORDS",data.totalRecords],["ACTIVE RECORDS",data.activeRecords],["EXPIRED RECORDS",data.expiredRecords]].map(([a,b])=><div className="card" key={a}><small>{a}</small><h2>{b}</h2></div>)}</section>
          <section className="card"><h2>Registry configuration</h2><p>Status: {data.status}</p><p>Recipient networks: {data.networks.join(", ")}</p><p>Blockchain submission: disabled</p><p>External wallet balance effect: none</p><p>Updated: {new Date(data.updatedAt).toLocaleString()}</p></section></>
        :tab==="users"?<section className="card"><h2>Wallet users</h2><div className="table-wrap"><table><thead><tr><th>Wallet</th><th>Joined</th><th>Records</th></tr></thead><tbody>{users.map(x=><tr key={x.id}><td>{x.wallet_address.slice(0,10)}…{x.wallet_address.slice(-7)}</td><td>{new Date(x.created_at).toLocaleDateString()}</td><td>{x.record_count}</td></tr>)}</tbody></table></div></section>
        :tab==="records"?<section className="card"><h2>Temporary records</h2><div className="table-wrap"><table><thead><tr><th>Created</th><th>Network</th><th>Recipient</th><th>Demo quantity</th><th>Expires</th><th>Anchor</th><th>Status</th></tr></thead><tbody>{entries.map(x=><tr key={x.id}><td>{new Date(x.created_at).toLocaleString()}</td><td>{x.network}</td><td>{x.recipient_address.slice(0,10)}…</td><td>{x.demo_amount} DEMO</td><td>{new Date(x.expires_at).toLocaleString()}</td><td>{x.anchor_tx_hash?<a href={"https://etherscan.io/tx/"+x.anchor_tx_hash} target="_blank" rel="noreferrer">View transaction</a>:x.commitment_hash?"Prepared · not anchored":"Not prepared"}</td><td>{x.status}</td></tr>)}</tbody></table></div><p className="muted">All quantities are demonstration metadata only, not token balances.</p></section>
        :<section className="card"><h2>Security audit log</h2><div className="table-wrap"><table><thead><tr><th>Time</th><th>Event</th><th>Actor</th><th>Details</th><th>IP</th></tr></thead><tbody>{audit.map(x=><tr key={x.id}><td>{new Date(x.created_at).toLocaleString()}</td><td>{x.action}</td><td>{x.actor}</td><td><code>{JSON.stringify(x.details)}</code></td><td>{x.ip_address||"—"}</td></tr>)}</tbody></table></div></section>}
      </>}</main></div>;
}
