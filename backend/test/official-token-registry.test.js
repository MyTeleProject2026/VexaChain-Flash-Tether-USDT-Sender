import test from "node:test";
import assert from "node:assert/strict";
import { getOfficialUsdtReferences } from "../src/official-token-registry.js";

test("only issuer-listed Ethereum and TRON USDt references are marked issuer-published", () => {
  const refs = getOfficialUsdtReferences();
  const eth = refs.find(x => x.network === "ethereum");
  const tron = refs.find(x => x.network === "tron");
  assert.equal(eth.contractAddress, "0xdAC17F958D2ee523a2206206994597C13D831ec7");
  assert.equal(tron.contractAddress, "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t");
  assert.equal(eth.verification, "issuer_published");
  assert.equal(tron.verification, "issuer_published");
});

test("networks not listed by issuer are not assigned guessed token contracts", () => {
  const refs = getOfficialUsdtReferences();
  for (const network of ["bsc", "polygon", "arbitrum", "base"]) {
    const item = refs.find(x => x.network === network);
    assert.equal(item.contractAddress, null);
    assert.equal(item.verification, "not_listed_on_tether_supported_protocols");
  }
});

test("issuer-listed references include explicit source and six-decimal metadata", () => {
  const refs = getOfficialUsdtReferences();
  for (const network of ["ethereum", "tron"]) {
    const item = refs.find(x => x.network === network);
    assert.equal(item.issuer, "Tether");
    assert.equal(item.issuerSource, "https://tether.to/en/supported-protocols/");
    assert.equal(item.decimals, 6);
    assert.equal(item.transferEnabled, false);
  }
});

test("reference registry never enables token transfers", () => {
  assert.ok(getOfficialUsdtReferences().every(item => item.transferEnabled === false));
});
