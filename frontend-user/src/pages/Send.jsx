import { useState } from "react";
import { parseUnits, isAddress } from "ethers";
import { Info, ArrowUpRight, ShieldCheck } from "lucide-react";

const API = (import.meta.env.VITE_API_BASE_URL || "").replace(/\/$/, "");

export default function Send({ account, provider, contract, session, toast, onTransferComplete }) {
  const [to, setTo] = useState("");
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit() {
    try {
      if (!account || !session || !provider || !contract) throw Error("Connect and authenticate your wallet first.");
      if (!isAddress(to)) throw Error("Enter a valid Ethereum address.");
      if (!amount || !/^\d+(\.\d{1,6})?$/.test(amount) || Number(amount) <= 0) {
        throw Error("Enter a positive amount with up to six decimal places.");
      }

      setBusy(true);
      const signer = await provider.getSigner();
      const tx = await contract.connect(signer).transfer(to, parseUnits(amount, 6));
      toast("Transaction submitted; awaiting Ethereum confirmation.", "info");
      const receipt = await tx.wait();

      // Refresh from the official contract as soon as the on-chain transfer confirms,
      // even if the API is temporarily unavailable when recording the activity.
      await onTransferComplete?.();

      const response = await fetch(API + "/api/transactions/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + session },
        body: JSON.stringify({ txHash: tx.hash })
      });
      const result = await response.json();
      if (!response.ok) {
        throw Error("Transfer confirmed on-chain, but VexaChain could not save the verified activity: " +
          (result.error || "Please refresh Activity later."));
      }

      toast("Transfer confirmed and recorded. Block " + receipt.blockNumber + ".", "success");
      setTo("");
      setAmount("");
    } catch (error) {
      toast(error.shortMessage || error.message || "Transfer failed.", "error");
    } finally {
      setBusy(false);
    }
  }

  return <section className="panel send">
    <small>TRANSFER / ETHEREUM</small>
    <h2>Send USDT</h2>
    <p className="muted">Transfer genuine USDT from your connected wallet.</p>
    <label>Recipient address</label>
    <input value={to} onChange={event => setTo(event.target.value)} placeholder="0x… Ethereum address" />
    <label>Amount (USDT)</label>
    <input value={amount} onChange={event => setAmount(event.target.value)} placeholder="0.00" inputMode="decimal" />
    <div className="notice">
      <Info /> Wallet signs the transaction. Ethereum gas is paid in ETH directly to the network. VexaChain does not collect a transfer fee.
    </div>
    <button className="yellow full" disabled={busy || !account || !session} onClick={submit}>
      {busy ? "Processing…" : "Review & send"} <ArrowUpRight />
    </button>
    <p className="fine"><ShieldCheck /> Verify recipient and amount in your wallet. Blockchain transfers are irreversible.</p>
  </section>;
}
