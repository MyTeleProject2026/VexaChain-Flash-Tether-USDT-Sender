import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { id, parseUnits } from "ethers";
import { verifyTrc20TransferInfo } from "../src/trc20-settlement-verifier.js";

const alphabet = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function toBase58(hex) {
  const payload = Buffer.from(hex, "hex");
  const checksum = createHash("sha256").update(createHash("sha256").update(payload).digest()).digest().subarray(0,4);
  const bytes = Buffer.concat([payload,checksum]);
  let n = BigInt("0x" + bytes.toString("hex"));
  let out = "";
  while (n > 0n) { out = alphabet[Number(n % 58n)] + out; n /= 58n; }
  for (const b of bytes) { if (b !== 0) break; out = "1" + out; }
  return out;
}
const token = toBase58("41" + "11".repeat(20));
const sender = toBase58("41" + "33".repeat(20));
const recipient = toBase58("41" + "22".repeat(20));
const txid = "ab".repeat(32);
const senderTopic = "0".repeat(24) + "33".repeat(20);
const topicAddress = "0".repeat(24) + "22".repeat(20);
function fixture({ to=topicAddress, amount=parseUnits("12.5",6), result="SUCCESS", block=100, current=125 }={}) {
  return {
    transactionInfo: {
      id: txid, blockNumber:block, result: result === "FAILED" ? "FAILED" : "SUCCESS", receipt:{result},
      log:[{address:"41" + "11".repeat(20),topics:[id("Transfer(address,address,uint256)"),senderTopic,to],data:amount.toString(16).padStart(64,"0")}]
    },
    expectedTxId:txid, trustedTokenAddress:token, expectedSender:sender, expectedRecipient:recipient,
    expectedAmount:"12.5", decimals:6, minimumConfirmations:20, currentBlock:current
  };
}
test("verifies an exact confirmed TRC-20 Transfer event",()=>{
  const result=verifyTrc20TransferInfo(fixture());
  assert.equal(result.verified,true);
  assert.equal(result.network,"tron");
  assert.equal(result.confirmations,26);
});
test("rejects a mismatched transaction id",()=>{
  assert.throws(()=>verifyTrc20TransferInfo({...fixture(),expectedTxId:"cd".repeat(32)}),/does not match/);
});
test("rejects a failed transaction",()=>{
  assert.throws(()=>verifyTrc20TransferInfo(fixture({result:"FAILED"})),/execution failed|not successful/);
});
test("rejects an incorrect recipient",()=>{
  assert.throws(()=>verifyTrc20TransferInfo(fixture({to:"0".repeat(24)+"33".repeat(20)})),/matching Transfer event/);
});
test("rejects an incorrect token contract",()=>{
  const f=fixture(); f.transactionInfo.log[0].address="41"+"44".repeat(20);
  assert.throws(()=>verifyTrc20TransferInfo(f),/matching Transfer event/);
});
test("rejects insufficient confirmations",()=>{
  assert.throws(()=>verifyTrc20TransferInfo(fixture({current:105})),/insufficient confirmations/);
});

test("rejects a transfer from a different sender",()=>{
  const f=fixture();
  f.transactionInfo.log[0].topics[1]="0".repeat(24)+"44".repeat(20);
  assert.throws(()=>verifyTrc20TransferInfo(f),/matching Transfer event/);
});
