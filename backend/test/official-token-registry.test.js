import test from "node:test";
import assert from "node:assert/strict";
import { getOfficialUsdtReferences } from "../src/official-token-registry.js";

test("Ethereum and TRON retain their issuer-published USDt contract references", () => {
  const refs = getOfficialUsdtReferences();
  const eth = refs.find(x => x.network === "ethereum");
  const tron = refs.find(x => x.network === "tron");
  assert.equal(eth.contractAddress, "0xdAC17F958D2ee523a2206206994597C13D831ec7");
  assert.equal(tron.contractAddress, "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t");
  assert.equal(eth.verification, "issuer_published");
  assert.equal(tron.verification, "issuer_published");
  assert.equal(eth.decimals, 6);
  assert.equal(tron.decimals, 6);
});

test("additional issuer-published networks use Tether's documented identifiers", () => {
  const refs = getOfficialUsdtReferences();
  const expected = {
    avalanche: "0x9702230a8ea53601f5cd2dc00fdbc13d4df4a8c7",
    kava: "0x919C1c267BC06a7039e03fcc2eF738525769109c",
    celo: "0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e",
    kaia: "0xd077a400968890eacc75cdc901f0356c943e4fdb",
    solana: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
    ton: "EQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_sDs",
    near: "usdt.tether-token.near",
    aptos: "0xf73e887a8754f540ee6e1a93bdc6dde2af69fc7ca5de32013e89dd44244473cb"
  };
  for (const [network, identifier] of Object.entries(expected)) {
    const item = refs.find(x => x.network === network);
    assert.equal(item.identifier, identifier, network);
    assert.equal(item.verification, "issuer_published", network);
  }
});

test("networks not listed by Tether are not assigned guessed token contracts", () => {
  const refs = getOfficialUsdtReferences();
  for (const network of ["bsc", "polygon", "arbitrum", "base"]) {
    const item = refs.find(x => x.network === network);
    assert.equal(item.contractAddress, null);
    assert.equal(item.identifier, null);
    assert.equal(item.verification, "not_listed_on_tether_supported_protocols");
  }
});

test("every reference includes issuer provenance and keeps transfers disabled", () => {
  const refs = getOfficialUsdtReferences();
  assert.ok(refs.every(item => item.issuerSource === "https://tether.to/en/supported-protocols/"));
  assert.ok(refs.every(item => item.transferEnabled === false));
});
