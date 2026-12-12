const RPC_ENV = Object.freeze({
  ethereum: "ETHEREUM_MAINNET_RPC_URL",
  bsc: "BSC_MAINNET_RPC_URL",
  polygon: "POLYGON_MAINNET_RPC_URL",
  arbitrum: "ARBITRUM_MAINNET_RPC_URL",
  base: "BASE_MAINNET_RPC_URL",
  tron: "TRON_MAINNET_RPC_URL"
});
const CHAIN_IDS = Object.freeze({ ethereum: 1, bsc: 56, polygon: 137, arbitrum: 42161, base: 8453 });
// Shared read-only endpoints are fallbacks for health checks and verification only.
const PUBLIC_EVM_RPC = Object.freeze({
  ethereum: "https://ethereum-rpc.publicnode.com",
  bsc: "https://bsc-rpc.publicnode.com",
  polygon: "https://polygon-bor-rpc.publicnode.com",
  arbitrum: "https://arbitrum-one-rpc.publicnode.com",
  base: "https://base-rpc.publicnode.com"
});

async function rpcCall(url, method, params = [], fetchImpl = fetch) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const response = await fetchImpl(url, {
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

export async function probeEvmMainnet(network, env = process.env, fetchImpl = fetch) {
  const expectedChainId = CHAIN_IDS[network];
  const envName = RPC_ENV[network];
  if (!expectedChainId || !envName) return { network, status: "unsupported" };
  const configuredEndpoint = env[envName] || (network === "ethereum" ? env.ETHEREUM_RPC_URL : undefined);
  const endpoint = configuredEndpoint || PUBLIC_EVM_RPC[network];
  const configurationSource = configuredEndpoint ? "environment" : "public_read_only_fallback";
  if (!endpoint) return { network, status: "not_configured", expectedChainId, requiredEnvVar: envName };
  let parsed;
  try { parsed = new URL(endpoint); } catch { return { network, status: "invalid_configuration", expectedChainId }; }
  if (parsed.protocol !== "https:") return { network, status: "invalid_configuration", expectedChainId, configurationSource };
  try {
    const [chainIdHex, blockHex] = await Promise.all([
      rpcCall(endpoint, "eth_chainId", [], fetchImpl),
      rpcCall(endpoint, "eth_blockNumber", [], fetchImpl)
    ]);
    const chainId = Number(BigInt(chainIdHex));
    if (chainId !== expectedChainId) return { network, status: "wrong_chain", expectedChainId, actualChainId: chainId, configurationSource };
    return { network, status: "healthy", chainId, latestBlock: Number(BigInt(blockHex)), checkedAt: new Date().toISOString(), configurationSource, endpointHost: parsed.hostname };
  } catch {
    return { network, status: "unavailable", expectedChainId, configurationSource, endpointHost: parsed.hostname };
  }
}


export async function probeTronMainnet(env = process.env, fetchImpl = fetch) {
  const configuredEndpoint = env.TRON_MAINNET_RPC_URL;
  const endpoint = configuredEndpoint || "https://api.trongrid.io";
  const configurationSource = configuredEndpoint ? "environment" : "trongrid_default";

  let parsed;
  try { parsed = new URL(endpoint); } catch { return { network: "tron", status: "invalid_configuration" }; }
  if (parsed.protocol !== "https:") return { network: "tron", status: "invalid_configuration" };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const response = await fetchImpl(new URL("/wallet/getnowblock", endpoint), {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(env.TRON_MAINNET_RPC_API_KEY ? { "TRON-PRO-API-KEY": env.TRON_MAINNET_RPC_API_KEY } : {})
      },
      body: "{}",
      signal: controller.signal
    });
    if (!response.ok) throw new Error("tron_rpc_http_error");
    const payload = await response.json();
    const block = payload?.block_header?.raw_data?.number;
    if (!Number.isSafeInteger(block) || block < 0) throw new Error("tron_rpc_invalid_block");
    return { network: "tron", status: "healthy", latestBlock: block, checkedAt: new Date().toISOString(), verification: "TRON_Mainnet_block_response", configurationSource, endpointHost: parsed.hostname, apiKeyConfigured: Boolean(env.TRON_MAINNET_RPC_API_KEY) };
  } catch {
    return { network: "tron", status: "unavailable", configurationSource, endpointHost: parsed.hostname, apiKeyConfigured: Boolean(env.TRON_MAINNET_RPC_API_KEY) };
  } finally {
    clearTimeout(timer);
  }
}

export async function getMainnetRpcHealth(env = process.env, fetchImpl = fetch) {
  const networks = Object.keys(CHAIN_IDS);
  const evm = await Promise.all(networks.map(network => probeEvmMainnet(network, env, fetchImpl)));
  return [...evm, await probeTronMainnet(env, fetchImpl)];
}
