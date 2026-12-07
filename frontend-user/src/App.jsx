import { useEffect, useState, useCallback, useMemo, useRef } from "react";
import { BrowserProvider, Contract } from "ethers";
import {
  useAppKit,
  useAppKitAccount,
  useAppKitNetwork,
  useAppKitProvider,
  useDisconnect
} from "@reown/appkit/react";
import Dashboard from "./pages/Dashboard.jsx";
import Send from "./pages/Send.jsx";
import Registry from "./pages/Registry.jsx";
import Activity from "./pages/Activity.jsx";
import Settings from "./pages/Settings.jsx";
import Toast from "./components/Toast.jsx";
import AppLayout from "./components/AppLayout.jsx";
import { appKit } from "./config/appkit.js";

const ADDR = "0xdAC17F958D2ee523a2206206994597C13D831ec7";
const ABI = ["function balanceOf(address) view returns(uint256)", "function transfer(address,uint256) returns(bool)"];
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
  const [provider, setProvider] = useState(null);
  const [account, setAccount] = useState("");
  const [balance, setBalance] = useState(null);
  const [page, setPage] = useState("dashboard");
  const [notice, setNotice] = useState(null);
  const [session, setSession] = useState(sessionStorage.getItem("walletSession") || "");
  const authAttempt = useRef("");
  const { open } = useAppKit();
  const { address, isConnected } = useAppKitAccount({ namespace: "eip155" });
  const { chainId } = useAppKitNetwork();
  const { walletProvider } = useAppKitProvider("eip155");
  const { disconnect: disconnectWallet } = useDisconnect();

  const toast = useCallback((message, type = "info") => setNotice({ message, type }), []);
  const close = useCallback(() => setNotice(null), []);

  // AppKit restores injected and WalletConnect sessions. Authenticate every
  // newly selected account with the backend's existing nonce/signature flow.
  useEffect(() => {
    let cancelled = false;
    async function authenticate() {
      if (!isConnected || !address || !walletProvider) {
        setProvider(null);
        setAccount("");
        setBalance(null);
        setSession("");
        sessionStorage.removeItem("walletSession");
        authAttempt.current = "";
        return;
      }
      if (Number(chainId) !== 1) {
        setProvider(null);
        setAccount("");
        setBalance(null);
        setSession("");
        sessionStorage.removeItem("walletSession");
        toast("Please select Ethereum Mainnet (chain ID 1) in your wallet.", "error");
        return;
      }

      const attemptKey = address.toLowerCase() + ":1";
      if (authAttempt.current === attemptKey) return;
      authAttempt.current = attemptKey;

      try {
        const nextProvider = new BrowserProvider(walletProvider);
        const network = await nextProvider.getNetwork();
        if (network.chainId !== 1n) throw Error("Wallet must be connected to Ethereum Mainnet.");

        const savedToken = sessionStorage.getItem("walletSession") || "";
        if (savedToken) {
          const savedResponse = await fetch(API + "/api/me", {
            headers: { Authorization: "Bearer " + savedToken }
          });
          const saved = await savedResponse.json();
          if (savedResponse.ok && saved.user?.wallet_address?.toLowerCase() === address.toLowerCase()) {
            if (!cancelled) {
              setProvider(nextProvider);
              setAccount(address);
              setSession(savedToken);
            }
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
          setProvider(nextProvider);
          setAccount(address);
          setSession(verified.token);
          sessionStorage.setItem("walletSession", verified.token);
          toast("Wallet connected and authenticated.", "success");
        }
      } catch (error) {
        authAttempt.current = "";
        if (!cancelled) {
          setProvider(null);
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

  const connect = useCallback(() => {
    open({ view: "Connect", namespace: "eip155" });
  }, [open]);

  const disconnect = useCallback(async () => {
    try {
      await disconnectWallet({ namespace: "eip155" });
    } finally {
      setProvider(null);
      setAccount("");
      setBalance(null);
      setSession("");
      sessionStorage.removeItem("walletSession");
      authAttempt.current = "";
    }
  }, [disconnectWallet]);

  const refreshBalance = useCallback(async () => {
    if (!provider || !account) {
      setBalance(null);
      return;
    }
    try {
      const raw = await new Contract(ADDR, ABI, provider).balanceOf(account);
      const whole = raw / 1_000_000n;
      const fraction = (raw % 1_000_000n).toString().padStart(6, "0").replace(/0+$/, "");
      setBalance(whole.toLocaleString("en-US") + (fraction ? "." + fraction : ""));
    } catch {
      toast("Could not refresh the official USDT balance.", "error");
    }
  }, [provider, account, toast]);

  useEffect(() => { refreshBalance(); }, [refreshBalance]);

  const contract = useMemo(() => provider ? new Contract(ADDR, ABI, provider) : null, [provider]);

  return <>
    <AppLayout page={page} setPage={setPage} account={account} balance={balance} onConnect={connect} onDisconnect={disconnect}>
      {page === "dashboard"
        ? <Dashboard balance={balance} account={account} go={setPage} />
        : page === "send"
          ? <Send account={account} provider={provider} contract={contract} session={session} toast={toast} onTransferComplete={refreshBalance} />
          : page === "activity"
            ? <Activity account={account} session={session} />
            : page === "registry"
              ? <Registry account={account} session={session} toast={toast} />
              : <Settings />}
    </AppLayout>
    <Toast notice={notice} onClose={close} />
  </>;
}
