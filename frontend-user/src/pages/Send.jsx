import { useState } from "react";
import { parseUnits, isAddress, formatUnits } from "ethers";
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
      if (to.toLowerCase() === account.toLowerCase()) throw Error("Recipient is the connected wallet. Enter a different address.");
      if (!amount || !/^\d+(\.\d{1,6})?$/.test(amount) || Number(amount) <= 0) {
        throw Error("Enter a positive amount with up to six decimal places.");
      }

      setBusy(true);
      const value = parseUnits(amount, 6);
      const signer = await provider.getSigner();
      const walletBalance = await contract.balanceOf(account);
      if (value > walletBalance) {
        throw Error("Insufficient USDT balance. Available: " + formatUnits(walletBalance, 6) + " USDT.");
      }

      // Estimate the actual token-transfer gas and verify the wallet can cover it.
      const connectedContract = contract.connect(signer);
      const gasLimit = await connectedContract.transfer.estimateGas(to, value);
      const feeData = await provider.getFeeData();
      const gasPrice = feeData.maxFeePerGas ?? feeData.gasPrice;
      if (gasPrice == null) throw Error("Could not estimate Ethereum network fees. Try again.");
      const estimatedFee = gasLimit * gasPrice;
      const nativeBalance = await provider.getBalance(account);
      if (nativeBalance < estimatedFee) {
        throw Error("Insufficient ETH for estimated network gas. Your USDT balance is not used to pay Ethereum gas.");
      }

      toast("Review the recipient, amount and estimated gas in your wallet.", "info");
      const tx = await connectedContract.transfer(to, value, { gasLimit });
      toast("Transaction submitted; awaiting Ethereum confirmation.", "info");
      const receipt = await tx.wait();
      if (!receipt || receipt.status !== 1) throw Error("Ethereum did not confirm this transfer successfully.");

      // Update the on-chain balance even if the activity API is temporarily unavailable.
      await onTransferComplete?.();

      const response = await fetch(API + "/api/transactions/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + session },
        body: JSON.stringify({ txHash: tx.hash, to, amountBaseUnits: value.toString() })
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
    <input value={to} onChange={event => setTo(event.target.value.trim())} placeholder="0x… Ethereum address" autoComplete="off" spellCheck="false" />
    <label>Amount (USDT)</label>
    <input value={amount} onChange={event => setAmount(event.target.value)} placeholder="0.00" inputMode="decimal" />
    <div className="notice">
      <Info /> Your wallet signs the transfer. Estimated gas is paid in ETH directly to Ethereum. VexaChain does not collect a transfer fee.
    </div>
    <button className="yellow full" disabled={busy || !account || !session || !to || !amount} onClick={submit}>
      {busy ? "Checking & processing…" : "Review & send"} <ArrowUpRight />
    </button>
    <p className="fine"><ShieldCheck /> Verify recipient, amount and gas in your wallet. Blockchain transfers are irreversible.</p>
  </section>;
}
