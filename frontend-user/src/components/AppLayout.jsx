import { Wallet, Clock3, ShieldCheck } from "lucide-react";
export default function AppLayout({account,onConnect,onDisconnect,children}) {
  return <div className="shell">
    <aside>
      <div className="brand"><b>V</b> VexaChain</div>
      <small>WORKSPACE</small>
      <button className="nav active"><Clock3 size={17}/> Temporary registry</button>
      <div className="sidebottom"><ShieldCheck/> Demo records only</div>
    </aside>
    <main>
      <header>
        <span>Temporary visibility registry <i className="dot"/> No token transfers</span>
        {account
          ? <button className="connect" onClick={onDisconnect}><Wallet/>{account.slice(0,6)}…{account.slice(-4)}</button>
          : <button className="connect" onClick={onConnect}><Wallet/> Connect wallet</button>}
      </header>
      <div className="content">
        {children}
        <footer>© 2026 VexaChain <span>Temporary registry · No external wallet balance changes</span></footer>
      </div>
    </main>
  </div>;
}
