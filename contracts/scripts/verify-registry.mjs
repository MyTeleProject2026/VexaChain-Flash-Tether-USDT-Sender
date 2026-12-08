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
for (const required of ["createDemoRecord", "getDemoRecord", "isExpired", "nextRecordId"]) {
  assert.ok(functions.includes(required), `missing required registry method: ${required}`);
}
for (const forbidden of ["transfer", "transferFrom", "approve", "allowance", "balanceOf", "mint", "burn"]) {
  assert.ok(!functions.includes(forbidden), `unexpected token-like method: ${forbidden}`);
}
for (const network of ["ethereum", "bsc", "tron", "polygon", "arbitrum", "base"]) {
  assert.ok(source.includes(`keccak256("${network}")`), `missing recipient network: ${network}`);
}
for (const seconds of [3600, 21600, 43200, 86400, 259200, 604800, 2592000]) {
  assert.ok(source.includes(`durationSeconds == ${seconds}`), `missing duration: ${seconds}`);
}
assert.match(source, /does not[\s\S]*interact with ERC-20 tokens or USDT/i);
console.log("VexaDemoRegistry verified: compiles, supports the configured network labels and durations, and exposes no ERC-20/token transfer methods.");
