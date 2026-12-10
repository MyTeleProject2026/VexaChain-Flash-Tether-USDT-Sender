import { createHash } from "node:crypto";
import { Interface, id, parseUnits } from "ethers";

const transferInterface = new Interface([
  "event Transfer(address indexed from,address indexed to,uint256 value)"
]);
const TRANSFER_TOPIC = id("Transfer(address,address,uint256)").toLowerCase();
const BASE58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

function base58CheckToHex(address) {
  if (typeof address !== "string" || address.length < 26 || address.length > 40) throw new Error("Invalid TRON address.");
  let n = 0n;
  for (const char of address) {
    const digit = BASE58.indexOf(char);
    if (digit < 0) throw new Error("Invalid TRON base58 character.");
    n = n * 58n + BigInt(digit);
  }
  let hex = n.toString(16);
  if (hex.length % 2) hex = "0" + hex;
  let bytes = Buffer.from(hex, "hex");
  let leadingZeroes = 0;
  while (address[leadingZeroes] === "1") leadingZeroes++;
  if (leadingZeroes) bytes = Buffer.concat([Buffer.alloc(leadingZeroes), bytes]);
  if (bytes.length !== 25) throw new Error("Invalid TRON address payload length.");
  const payload = bytes.subarray(0, 21);
  const checksum = createHash("sha256").update(createHash("sha256").update(payload).digest()).digest().subarray(0, 4);
  if (!checksum.equals(bytes.subarray(21))) throw new Error("Invalid TRON address checksum.");
  if (payload[0] !== 0x41) throw new Error("Address is not on TRON.");
  return payload.toString("hex").toLowerCase();
}
function normalizeTronHex(value) {
  if (typeof value !== "string") return null;
  const hex = value.replace(/^0x/i, "").toLowerCase();
  if (/^41[0-9a-f]{40}$/.test(hex)) return hex;
  if (/^[0-9a-f]{40}$/.test(hex)) return "41" + hex;
  return null;
}

/**
 * Validate an already-mined TRON transaction-info response.
 * Supply transactionInfo from a trusted TRON Mainnet full node.
 * This verifier does not broadcast transactions or create token balances.
 */
export function verifyTrc20TransferInfo({
  transactionInfo,
  expectedTxId,
  trustedTokenAddress,
  expectedSender,
  expectedRecipient,
  expectedAmount,
  decimals = 6,
  minimumConfirmations = 20,
  currentBlock
}) {
  if (!transactionInfo || typeof transactionInfo !== "object") throw new Error("TRON transaction information is required.");
  if (!/^[0-9a-f]{64}$/i.test(expectedTxId || "")) throw new Error("Invalid TRON transaction ID.");
  if (String(transactionInfo.id || "").toLowerCase() !== expectedTxId.toLowerCase()) throw new Error("Transaction ID does not match the requested transaction.");
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 36) throw new Error("Invalid token decimals.");
  if (!Number.isInteger(minimumConfirmations) || minimumConfirmations < 1) throw new Error("Invalid confirmation threshold.");
  if (!Number.isSafeInteger(currentBlock) || currentBlock < 1) throw new Error("A trusted current TRON block height is required.");
  if (transactionInfo.result === "FAILED") throw new Error("TRON transaction execution failed.");
  const receipt = transactionInfo.receipt || {};
  if (receipt.result !== "SUCCESS") throw new Error("TRON transaction execution failed or is not successful.");
  const blockNumber = Number(transactionInfo.blockNumber);
  if (!Number.isSafeInteger(blockNumber) || blockNumber < 1) throw new Error("Transaction is not confirmed in a block.");
  const confirmations = currentBlock - blockNumber + 1;
  if (confirmations < minimumConfirmations) throw new Error("TRON transaction has insufficient confirmations.");

  const tokenHex = base58CheckToHex(trustedTokenAddress);
  const senderHex = base58CheckToHex(expectedSender);
  const recipientHex = base58CheckToHex(expectedRecipient);
  const expectedValue = parseUnits(expectedAmount, decimals);
  const logs = Array.isArray(transactionInfo.log) ? transactionInfo.log : [];
  const matches = [];
  for (const log of logs) {
    const address = normalizeTronHex(log.address);
    if (address !== tokenHex || !Array.isArray(log.topics) || log.topics.length < 3) continue;
    if (String(log.topics[0]).toLowerCase() !== TRANSFER_TOPIC) continue;
    const fromTopic = String(log.topics[1]).replace(/^0x/i, "").toLowerCase();
    const toTopic = String(log.topics[2]).replace(/^0x/i, "").toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(fromTopic) || ("41" + fromTopic.slice(-40)) !== senderHex) continue;
    if (!/^[0-9a-f]{64}$/.test(toTopic) || ("41" + toTopic.slice(-40)) !== recipientHex) continue;
    const data = String(log.data || "").replace(/^0x/i, "");
    if (!/^[0-9a-f]{64}$/i.test(data)) continue;
    if (BigInt("0x" + data) === expectedValue) matches.push(log);
  }
  if (matches.length !== 1) throw new Error("TRON receipt does not contain exactly one matching Transfer event from the trusted token contract.");

  return {
    verified: true,
    transactionHash: expectedTxId.toLowerCase(),
    network: "tron",
    tokenAddress: trustedTokenAddress,
    sender: expectedSender,
    recipient: expectedRecipient,
    amount: expectedAmount,
    decimals,
    blockNumber,
    confirmations,
    verification: "confirmed_trc20_transfer_event",
    transactionSubmission: false
  };
}
