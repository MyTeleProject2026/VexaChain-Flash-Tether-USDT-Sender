import { Interface, getAddress, isHexString, parseUnits } from "ethers";

const TRANSFER_ABI = [
  "event Transfer(address indexed from,address indexed to,uint256 value)"
];
const transferInterface = new Interface(TRANSFER_ABI);

/**
 * Verify an already-mined ERC-20 transfer receipt.
 * This function never submits a transaction or changes balances.
 * Callers must supply a contract address independently verified for the selected chain.
 */
export async function verifyErc20Transfer({
  provider,
  chainId,
  trustedTokenAddress,
  expectedSender,
  expectedRecipient,
  expectedAmount,
  decimals,
  transactionHash,
  minimumConfirmations = 12
}) {
  if (!Number.isSafeInteger(chainId) || chainId <= 0) throw new Error("Invalid expected chain ID.");
  if (!isHexString(transactionHash, 32)) throw new Error("Invalid transaction hash.");
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 36) throw new Error("Invalid token decimals.");
  if (!Number.isInteger(minimumConfirmations) || minimumConfirmations < 1) throw new Error("Invalid confirmation threshold.");
  if (typeof expectedAmount !== "string" || !/^(?:0|[1-9]\d*)(?:\.\d+)?$/.test(expectedAmount)) throw new Error("Invalid expected token amount.");

  const token = getAddress(trustedTokenAddress);
  const sender = getAddress(expectedSender);
  const recipient = getAddress(expectedRecipient);
  const expectedValue = parseUnits(expectedAmount, decimals);
  const network = await provider.getNetwork();
  if (network.chainId !== BigInt(chainId)) throw new Error("RPC chain identity does not match the selected network.");

  const [tx, receipt, currentBlock] = await Promise.all([
    provider.getTransaction(transactionHash),
    provider.getTransactionReceipt(transactionHash),
    provider.getBlockNumber()
  ]);
  if (!tx || !receipt) throw new Error("Transaction or receipt not found.");
  if (!tx.from || getAddress(tx.from) !== sender) throw new Error("Transaction origin does not match the authenticated sender wallet.");
  if (receipt.status !== 1) throw new Error("Transaction execution failed.");
  if (tx.chainId !== BigInt(chainId)) throw new Error("Transaction chain ID does not match.");
  if (currentBlock - receipt.blockNumber + 1 < minimumConfirmations) throw new Error("Transaction has insufficient confirmations.");

  const transfers = receipt.logs.flatMap(log => {
    if (getAddress(log.address) !== token) return [];
    try {
      const parsed = transferInterface.parseLog(log);
      if (parsed?.name !== "Transfer") return [];
      return [{ from: getAddress(parsed.args.from), to: getAddress(parsed.args.to), value: parsed.args.value }];
    } catch {
      return [];
    }
  });
  const matching = transfers.filter(event => event.from === sender && event.to === recipient && event.value === expectedValue);
  if (matching.length !== 1) throw new Error("Receipt does not contain exactly one matching transfer from the authenticated sender through the trusted token contract.");

  return {
    verified: true,
    transactionHash: tx.hash,
    chainId,
    tokenAddress: token,
    sender,
    recipient,
    amount: expectedAmount,
    decimals,
    blockNumber: receipt.blockNumber,
    confirmations: currentBlock - receipt.blockNumber + 1,
    verification: "confirmed_erc20_transfer_event",
    transactionSubmission: false
  };
}
