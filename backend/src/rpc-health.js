const RPC_ENV = Object.freeze({
  ethereum: "ETHEREUM_MAINNET_RPC_URL",
  bsc: "BSC_MAINNET_RPC_URL",
  polygon: "POLYGON_MAINNET_RPC_URL",
  arbitrum: "ARBITRUM_MAINNET_RPC_URL",
  base: "BASE_MAINNET_RPC_URL"
});
const CHAIN_IDS = Object.freeze({ ethereum: 1, bsc: 56, polygon: 137, arbitrum: 42161, base: 8453 });

async function rpcCall(url, method, params = []) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      signal: controller.signal
    });
    if (!response.ok) throw new Error("rpc_http_error");
    const payload = await response.json();
    if (payload.error || payload.result === undefined) throw new Error("rpc_response_error");
    return payload.result;
  } finally {
    clearTimeout(timer);
  }
}

export async function probeEvmMainnet(network, env = process.env) {
  const expectedChainId = CHAIN_IDS[network];
  const envName = RPC_ENV[network];
  if (!expectedChainId || !envName) return { network, status: "unsupported" };
  const endpoint = env[envName];
  if (!endpoint) return { network, status: "not_configured", expectedChainId };
  let parsed;
  try { parsed = new URL(endpoint); } catch { return { network, status: "invalid_configuration", expectedChainId }; }
  if (parsed.protocol !== "https:") return { network, status: "invalid_configuration", expectedChainId };
  try {
    const [chainIdHex, blockHex] = await Promise.all([
      rpcCall(endpoint, "eth_chainId"),
      rpcCall(endpoint, "eth_blockNumber")
    ]);
    const chainId = Number(BigInt(chainIdHex));
    if (chainId !== expectedChainId) return { network, status: "wrong_chain", expectedChainId, actualChainId: chainId };
    return { network, status: "healthy", chainId, latestBlock: Number(BigInt(blockHex)), checkedAt: new Date().toISOString() };
  } catch {
    return { network, status: "unavailable", expectedChainId };
  }
}

export async function getMainnetRpcHealth(env = process.env) {
  const networks = Object.keys(CHAIN_IDS);
  return Promise.all(networks.map(network => probeEvmMainnet(network, env)));
}
