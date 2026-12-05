import { useEffect, useState, useCallback } from "react";
import { BrowserProvider, Contract, formatUnits } from "ethers";
import Dashboard from "./pages/Dashboard.jsx";
import Send from "./pages/Send.jsx";
import Activity from "./pages/Activity.jsx";
import Settings from "./pages/Settings.jsx";
import Toast from "./components/Toast.jsx";
import AppLayout from "./components/AppLayout.jsx";

const ADDR = "0xdAC17F958D2ee523a2206206994597C13D831ec7";
const ABI = ["function balanceOf(address) view returns(uint256)", "function transfer(address,uint256) returns(bool)"];
const API = (import.meta.env.VITE_API_BASE_URL || "").replace(/\/$/, "");

export default function App() {
  const [provider, setProvider] = useState(null);
  const [account, setAccount] = useState("");
  const [balance, setBalance] = useState(null);
  const [page, setPage] = useState("dashboard");
  const [notice, setNotice] = useState(null);
  const [session, setSession] = useState(sessionStorage.getItem("walletSession") || "");

  // Restore the wallet session after refresh without opening a wallet prompt.
  useEffect(() => {
    let cancelled = false;
    async function restoreSession() {
      if (!session || !window.ethereum) return;
      try {
        const nextProvider = new BrowserProvider(window.ethereum);
        const network = await nextProvider.getNetwork();
        if (network.chainId !== 1n) throw Error("Wrong network");
        const accounts = await nextProvider.send("eth_accounts", []);
        if (!accounts.length) throw Error("No connected account");
        const address = accounts[0];
        const response = await fetch(API + "/api/me", {
          headers: { Authorization: "Bearer " + session }
        });
        const result = await response.json();
        if (!response.ok || result.user?.wallet_address?.toLowerCase() !== address.toLowerCase()) {
          throw Error("Saved session does not match the connected wallet");
        }
        if (!cancelled) {
          setProvider(nextProvider);
          setAccount(address);
        }
      } catch {
        if (!cancelled) {
          setProvider(null);
          setAccount("");
          setBalance(null);
          setSession("");
          sessionStorage.removeItem("walletSession");
        }
      }
    }
    restoreSession();
    return () => { cancelled = true; };
  }, []);

  const toast = useCallback((message, type = "info") => setNotice({ message, type }), []);
  const close = useCallback(() => setNotice(null), []);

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

  async function connect() {
    try {
      if (!window.ethereum) throw Error("Install MetaMask or another injected wallet.");
      let nextProvider = new BrowserProvider(window.ethereum);
      let network = await nextProvider.getNetwork();
      if (network.chainId !== 1n) {
        await window.ethereum.request({ method: "wallet_switchEthereumChain", params: [{ chainId: "0x1" }] });
        nextProvider = new BrowserProvider(window.ethereum);
        network = await nextProvider.getNetwork();
        if (network.chainId !== 1n) throw Error("Wallet must be on Ethereum Mainnet (chain ID 1).");
      }

      const accounts = await nextProvider.send("eth_requestAccounts", []);
      const address = accounts[0];
      const challengeResponse = await fetch(API + "/api/auth/nonce", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ address })
      });
      const challenge = await challengeResponse.json();
      if (!challengeResponse.ok) throw Error(challenge.error || "Could not create wallet sign-in challenge.");

      const signer = await nextProvider.getSigner();
      const signature = await signer.signMessage(challenge.message);
      const verifyResponse = await fetch(API + "/api/auth/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ address, message: challenge.message, signature })
      });
      const verified = await verifyResponse.json();
      if (!verifyResponse.ok) throw Error(verified.error || "Wallet authentication failed.");

      setProvider(nextProvider);
      setAccount(address);
      setSession(verified.token);
      sessionStorage.setItem("walletSession", verified.token);
      toast("Wallet connected and authenticated.", "success");
    } catch (error) {
      toast(error.message || "Wallet connection failed.", "error");
    }
  }

  function disconnect() {
    setProvider(null);
    setAccount("");
    setBalance(null);
    setSession("");
    sessionStorage.removeItem("walletSession");
  }

  useEffect(() => {
    refreshBalance();
  }, [refreshBalance]);

  useEffect(() => {
    if (!window.ethereum) return;
    const reset = () => disconnect();
    window.ethereum.on?.("accountsChanged", reset);
    window.ethereum.on?.("chainChanged", reset);
    return () => {
      window.ethereum.removeListener?.("accountsChanged", reset);
      window.ethereum.removeListener?.("chainChanged", reset);
    };
  }, []);

  const contract = provider ? new Contract(ADDR, ABI, provider) : null;
  return <>
    <AppLayout page={page} setPage={setPage} account={account} balance={balance} onConnect={connect} onDisconnect={disconnect}>
      {page === "dashboard"
        ? <Dashboard balance={balance} account={account} go={setPage} />
        : page === "send"
          ? <Send account={account} provider={provider} contract={contract} session={session} toast={toast} onTransferComplete={refreshBalance} />
          : page === "activity"
            ? <Activity account={account} session={session} />
            : <Settings />}
    </AppLayout>
    <Toast notice={notice} onClose={close} />
  </>;
}
