import { Clock3, ShieldCheck } from "lucide-react";
export default function Dashboard({go}) {
  return <section className="hero">
    <div className="between">
      <div><small>VEXACHAIN / TEMPORARY REGISTRY</small><h1>Temporary visibility records</h1></div>
      <span className="pill">DEMO RECORDS ONLY</span>
    </div>
    <p className="muted">Create and manage a time-limited record associated with a recipient address across supported network formats.</p>
    <div className="registry-warning"><ShieldCheck size={18}/><span><b>This is not a token sender.</b> Records are stored by VexaChain only. They do not create USDT, transfer assets, change external wallet balances, or create exchange deposits.</span></div>
    <div className="stats">
      {[["Recipient networks","6 supported"],["Visibility periods","1 hour–30 days"],["Blockchain submission","Disabled"],["Wallet balance effect","None"]].map(([a,b])=><div key={a}><small>{a}</small><b>{b}</b></div>)}
    </div>
    <div className="actions"><button className="yellow" onClick={()=>go("registry")}><Clock3/> Create temporary record</button></div>
  </section>;
}
