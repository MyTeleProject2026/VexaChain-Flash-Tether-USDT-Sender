import test from "node:test";
import assert from "node:assert/strict";
import { Interface, ZeroHash } from "ethers";
import { verifyErc20Transfer } from "../src/erc20-settlement-verifier.js";

const iface = new Interface(["event Transfer(address indexed from,address indexed to,uint256 value)"]);
const token = "0x00000000000000000000000000000000000000a1";
const sender = "0x00000000000000000000000000000000000000b2";
const recipient = "0x00000000000000000000000000000000000000c3";
const txHash = "0x" + "11".repeat(32);
function makeProvider({ chainId=1n, status=1, to=recipient, value=1_250_000n, block=100, current=115 }={}) {
  const encoded = iface.encodeEventLog(iface.getEvent("Transfer"), [sender,to,value]);
  const receipt = { status, blockNumber:block, logs:[{ address:token, topics:encoded.topics, data:encoded.data }] };
  const tx = { hash:txHash, chainId, from:sender, to:token };
  return {
    getNetwork:async()=>({chainId}),
    getTransaction:async()=>tx,
    getTransactionReceipt:async()=>receipt,
    getBlockNumber:async()=>current
  };
}
const input = { chainId:1, trustedTokenAddress:token, expectedSender:sender, expectedRecipient:recipient, expectedAmount:"1.25", decimals:6, transactionHash:txHash, minimumConfirmations:12 };

test("verifies exact confirmed transfer from trusted contract", async()=>{
  const result=await verifyErc20Transfer({...input,provider:makeProvider()});
  assert.equal(result.verified,true);
  assert.equal(result.confirmations,16);
  assert.equal(result.verification,"confirmed_erc20_transfer_event");
});
test("rejects an event sent to a different recipient", async()=>{
  await assert.rejects(()=>verifyErc20Transfer({...input,provider:makeProvider({to:sender})}),/matching transfer/);
});
test("rejects a mismatched amount", async()=>{
  await assert.rejects(()=>verifyErc20Transfer({...input,provider:makeProvider({value:1n})}),/matching transfer/);
});
test("rejects a failed transaction", async()=>{
  await assert.rejects(()=>verifyErc20Transfer({...input,provider:makeProvider({status:0})}),/execution failed/);
});
test("rejects a provider on the wrong chain", async()=>{
  await assert.rejects(()=>verifyErc20Transfer({...input,provider:makeProvider({chainId:56n})}),/chain identity/);
});
test("rejects insufficient confirmations", async()=>{
  await assert.rejects(()=>verifyErc20Transfer({...input,provider:makeProvider({current:105})}),/insufficient confirmations/);
});

test("rejects a transfer sent by a different wallet", async()=>{
  const provider = makeProvider();
  const original = provider.getTransaction;
  provider.getTransaction = async()=>({...await original(), from:recipient});
  await assert.rejects(()=>verifyErc20Transfer({...input,provider}),/authenticated sender/);
});
