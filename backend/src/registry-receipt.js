import { Interface, getAddress, isHexString } from "ethers";

export const REGISTRY_ABI = [
  "function anchorRecord(bytes32 recordHash,uint32 durationSeconds)",
  "function getAnchor(bytes32 recordHash) view returns ((address creator,uint64 createdAt,uint64 expiresAt))",
  "event RecordAnchored(bytes32 indexed recordHash,address indexed creator,uint64 createdAt,uint64 expiresAt)"
];

const registryInterface = new Interface(REGISTRY_ABI);

export async function verifyRegistryAnchor({
  provider,
  contractAddress,
  expectedCreator,
  expectedRecordHash,
  expectedDurationSeconds,
  transactionHash,
  readAnchor,
  minimumConfirmations = 3
}) {
  if (!isHexString(transactionHash, 32)) throw new Error("Invalid Ethereum transaction hash.");
  if (!isHexString(expectedRecordHash, 32)) throw new Error("Invalid record commitment.");
  if (!Number.isInteger(expectedDurationSeconds) || expectedDurationSeconds <= 0) throw new Error("Invalid expected duration.");
  if (!Number.isInteger(minimumConfirmations) || minimumConfirmations < 1) throw new Error("Invalid confirmation threshold.");

  const target = getAddress(contractAddress);
  const creator = getAddress(expectedCreator);
  const network = await provider.getNetwork();
  if (network.chainId !== 1n) throw new Error("Registry verification is restricted to Ethereum Mainnet (chain ID 1).");

  const [transaction, receipt] = await Promise.all([
    provider.getTransaction(transactionHash),
    provider.getTransactionReceipt(transactionHash)
  ]);
  if (!transaction || !receipt) throw new Error("Transaction or receipt not found on Ethereum Mainnet.");
  if (receipt.status !== 1) throw new Error("Registry anchor transaction failed.");
  if (!transaction.to || getAddress(transaction.to) !== target || getAddress(receipt.to) !== target) {
    throw new Error("Transaction destination does not match the configured registry contract.");
  }
  if (getAddress(transaction.from) !== creator || getAddress(receipt.from) !== creator) {
    throw new Error("Transaction signer does not match the authenticated creator wallet.");
  }
  if (transaction.chainId !== 1n) throw new Error("Transaction was not submitted on Ethereum Mainnet.");

  const currentBlock = await provider.getBlockNumber();
  const confirmations = currentBlock - receipt.blockNumber + 1;
  if (confirmations < minimumConfirmations) {
    throw new Error(`Transaction has ${confirmations} confirmation(s); ${minimumConfirmations} required.`);
  }

  const call = registryInterface.parseTransaction({ data: transaction.data, value: transaction.value });
  if (!call || call.name !== "anchorRecord") throw new Error("Transaction did not call anchorRecord.");
  if (call.args.recordHash.toLowerCase() !== expectedRecordHash.toLowerCase()) {
    throw new Error("Transaction commitment does not match the Neon record.");
  }
  if (Number(call.args.durationSeconds) !== expectedDurationSeconds) {
    throw new Error("Transaction duration does not match the Neon record.");
  }

  const matchingEvents = receipt.logs
    .filter(log => getAddress(log.address) === target)
    .map(log => {
      try { return registryInterface.parseLog(log); } catch { return null; }
    })
    .filter(event => event?.name === "RecordAnchored"
      && event.args.recordHash.toLowerCase() === expectedRecordHash.toLowerCase()
      && getAddress(event.args.creator) === creator);

  if (matchingEvents.length !== 1) throw new Error("Expected exactly one matching RecordAnchored event.");
  const event = matchingEvents[0];
  const anchor = await readAnchor(expectedRecordHash);
  const createdAt = BigInt(anchor.createdAt);
  const expiresAt = BigInt(anchor.expiresAt);
  if (getAddress(anchor.creator) !== creator) throw new Error("On-chain anchor creator does not match.");
  if (BigInt(event.args.createdAt) !== createdAt || BigInt(event.args.expiresAt) !== expiresAt) {
    throw new Error("Anchor event timestamps and expiry do not match the registry's stored anchor.");
  }
  if (expiresAt - createdAt !== BigInt(expectedDurationSeconds)) {
    throw new Error("On-chain anchor expiry does not match the requested duration.");
  }

  return {
    transactionHash,
    contractAddress: target,
    creator,
    recordHash: expectedRecordHash,
    blockNumber: receipt.blockNumber,
    confirmations,
    createdAt: Number(createdAt),
    expiresAt: Number(expiresAt)
  };
}
