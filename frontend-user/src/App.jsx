import { useEffect, useState, useCallback, useRef } from "react";
import { BrowserProvider } from "ethers";
import { useAppKit, useAppKitAccount, useAppKitNetwork, useAppKitProvider, useDisconnect } from "@reown/appkit/react";
import Registry from "./pages/Registry.jsx";
import Toast from "./components/Toast.jsx";
import AppLayout from "./components/AppLayout.jsx";
import { appKit } from "./config/appkit.js";

const API = (import.meta.env.VITE_API_BASE_URL || "").replace(/\/$/, "");

export default function App() {
  if (!appKit) {
    return <main style={{maxWidth:640,margin:"12vh auto",padding:24,fontFamily:"system-ui"}}>
      <h1>Wallet connection is not configured</h1>
      <p>Set VITE_WALLETCONNECT_PROJECT_ID in the Render user frontend environment and redeploy.</p>
    </main>;
  }
  return <WalletApp />;
}

function WalletApp() {
  const [account, setAccount] = useState("");
  const [session, setSession] = useState(sessionStorage.getItem("walletSession") || "");
  const [tronAccount, setTronAccount] = useState(typeof window !== "undefined" ? (window.tron?.tronWeb?.defaultAddress?.base58 || window.tronLink?.tronWeb?.defaultAddress?.base58 || "") : "");
  const [tronSession, setTronSession] = useState(sessionStorage.getItem("tronWalletSession") || "");
  const [notice, setNotice] = useState(null);
  const authAttempt = useRef("");
  const { open } = useAppKit();
  const { address, isConnected } = useAppKitAccount({ namespace: "eip155" });
  const { chainId } = useAppKitNetwork();
  const { walletProvider } = useAppKitProvider("eip155");
  const { disconnect: disconnectWallet } = useDisconnect();

  const toast = useCallback((message, type = "info") => setNotice({ message, type }), []);
  const close = useCallback(() => setNotice(null), []);

  useEffect(() => {
    let cancelled = false;
    async function authenticate() {
      if (!isConnected || !address || !walletProvider) {
        setAccount("");
        setSession("");
        sessionStorage.removeItem("walletSession");
        authAttempt.current = "";
        return;
      }
      if (Number(chainId) !== 1) {
        authAttempt.current = "";
        setAccount("");
        setSession("");
        sessionStorage.removeItem("walletSession");
        toast("Switch to Ethereum Mainnet to sign in to the VexaChain registry.", "error");
        return;
      }
      const attemptKey = address.toLowerCase() + ":registry";
      if (authAttempt.current === attemptKey) return;
      authAttempt.current = attemptKey;
      try {
        const nextProvider = new BrowserProvider(walletProvider);
        const network = await nextProvider.getNetwork();
        if (network.chainId !== 1n) throw Error("Wallet must be connected to Ethereum Mainnet for sign-in.");
        const savedToken = sessionStorage.getItem("walletSession") || "";
        if (savedToken) {
          const savedResponse = await fetch(API + "/api/me", { headers: { Authorization: "Bearer " + savedToken } });
          const saved = await savedResponse.json();
          if (savedResponse.ok && saved.user?.wallet_address?.toLowerCase() === address.toLowerCase()) {
            if (!cancelled) { setAccount(address); setSession(savedToken); }
            return;
          }
        }
        const challengeResponse = await fetch(API + "/api/auth/nonce", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ address })
        });
        const challenge = await challengeResponse.json();
        if (!challengeResponse.ok) throw Error(challenge.error || "Could not create wallet sign-in challenge.");
        const signer = await nextProvider.getSigner(address);
        const signature = await signer.signMessage(challenge.message);
        const verifyResponse = await fetch(API + "/api/auth/verify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ address, message: challenge.message, signature })
        });
        const verified = await verifyResponse.json();
        if (!verifyResponse.ok) throw Error(verified.error || "Wallet authentication failed.");
        if (!cancelled) {
          setAccount(address);
          setSession(verified.token);
          sessionStorage.setItem("walletSession", verified.token);
          toast("Wallet connected for registry access.", "success");
        }
      } catch (error) {
        authAttempt.current = "";
        if (!cancelled) {
          setAccount("");
          setSession("");
          sessionStorage.removeItem("walletSession");
          toast(error.message || "Wallet authentication failed.", "error");
        }
      }
    }
    authenticate();
    return () => { cancelled = true; };
  }, [address, isConnected, walletProvider, chainId, toast]);


  const connectTron = useCallback(async () => {
    try {
      const tronWeb = window.tron?.tronWeb || window.tronLink?.tronWeb;
      const provider = window.tron || window.tronLink;
      if (!tronWeb?.trx?.signMessageV2) throw Error("TronLink was not detected. Install or unlock the TronLink wallet, then refresh this page.");
      if (!tronWeb.defaultAddress?.base58 && provider?.request) {
        await provider.request({ method: "eth_requestAccounts" });
      }
      const address = tronWeb.defaultAddress?.base58;
      if (!address) throw Error("Authorize this site in TronLink and select a TRON Mainnet account.");
      const challengeResponse = await fetch(API + "/api/auth/tron/nonce", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ address })
      });
      const challenge = await challengeResponse.json();
      if (!challengeResponse.ok) throw Error(challenge.error || "Could not create TRON sign-in challenge.");
      const signature = await tronWeb.trx.signMessageV2(challenge.message);
      const verifyResponse = await fetch(API + "/api/auth/tron/verify", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ address, message: challenge.message, signature })
      });
      const verified = await verifyResponse.json();
      if (!verifyResponse.ok) throw Error(verified.error || "TRON wallet authentication failed.");
      setTronAccount(address);
      setTronSession(verified.token);
      sessionStorage.setItem("tronWalletSession", verified.token);
      toast("TronLink connected. Message signing did not send a transaction or cost network fees.", "success");
    } catch (error) {
      toast(typeof error === "string" ? error : (error.message || "TRON wallet authentication failed."), "error");
    }
  }, [toast]);

  const disconnectTron = useCallback(() => {
    setTronAccount("");
    setTronSession("");
    sessionStorage.removeItem("tronWalletSession");
  }, []);

  const connect = useCallback(() => open({ view: "Connect", namespace: "eip155" }), [open]);
  const disconnect = useCallback(async () => {
    try { await disconnectWallet({ namespace: "eip155" }); }
    finally {
      setAccount("");
      setSession("");
      sessionStorage.removeItem("walletSession");
      authAttempt.current = "";
    }
  }, [disconnectWallet]);

  return <>
    <AppLayout account={account} onConnect={connect} onDisconnect={disconnect}>
      <Registry account={account} session={session} walletProvider={walletProvider} tronAccount={tronAccount} tronSession={tronSession} onConnectTron={connectTron} onDisconnectTron={disconnectTron} toast={toast} />
    </AppLayout>
    <Toast notice={notice} onClose={close} />
  </>;
}
