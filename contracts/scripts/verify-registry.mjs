import assert from "node:assert/strict";
import fs from "node:fs";
import solc from "solc";

const source = fs.readFileSync("src/VexaDemoRegistry.sol", "utf8");
const input = {
  language: "Solidity",
  sources: { "VexaDemoRegistry.sol": { content: source } },
  settings: {
    optimizer: { enabled: true, runs: 200 },
    outputSelection: { "*": { "*": ["abi", "evm.bytecode.object"] } }
  }
};
const output = JSON.parse(solc.compile(JSON.stringify(input)));
const errors = (output.errors || []).filter(item => item.severity === "error");
assert.equal(errors.length, 0, errors.map(item => item.formattedMessage).join("\n"));

const compiled = output.contracts["VexaDemoRegistry.sol"].VexaDemoRegistry;
assert.ok(compiled.evm.bytecode.object.length > 0, "contract bytecode must be produced");
const functions = compiled.abi.filter(item => item.type === "function").map(item => item.name);
for (const required of ["anchorRecord", "getAnchor", "isExpired"]) {
  assert.ok(functions.includes(required), `missing required registry method: ${required}`);
}
for (const forbidden of [
  "transfer", "transferFrom", "approve", "allowance", "balanceOf",
  "mint", "burn", "createDemoRecord", "recipientAddress",
  "recipientNetwork", "demoAmountMicrounits"
]) {
  assert.ok(!functions.includes(forbidden), `unexpected token or private-data method: ${forbidden}`);
}
assert.match(source, /bytes32 recordHash/);
assert.match(source, /mapping\(bytes32 => Anchor\) private anchors/);
assert.doesNotMatch(source, /string (public|calldata|memory) recipient(Address|Network)/);
assert.doesNotMatch(source, /demoAmount/i);
for (const seconds of [3600, 21600, 43200, 86400, 259200, 604800, 2592000]) {
  assert.ok(source.includes(`durationSeconds == ${seconds}`), `missing duration: ${seconds}`);
}
assert.match(source, /not a token/i);
console.log("VexaDemoRegistry verified: compiles, stores only salted record hashes and anchor metadata, and exposes no ERC-20/token-transfer or recipient-detail methods.");
