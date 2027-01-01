// Compiles OptiQRegistry.sol with solc 0.8.24 (optimizer on, 200 runs),
// writes OptiQRegistry.abi.json + OptiQRegistry.bytecode.txt, injects the
// bytecode into ../deploy.html, then runs logic tests on a local ganache EVM.
// Usage: npm install && node compile-and-test.mjs
import solc from "solc";
import ganache from "ganache";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const source = readFileSync(join(here, "OptiQRegistry.sol"), "utf8");

const input = {
  language: "Solidity",
  sources: { "OptiQRegistry.sol": { content: source } },
  settings: {
    optimizer: { enabled: true, runs: 200 },
    outputSelection: { "*": { "*": ["abi", "evm.bytecode.object", "evm.deployedBytecode.object"] } },
  },
};
const out = JSON.parse(solc.compile(JSON.stringify(input)));
const errors = (out.errors || []).filter((e) => e.severity === "error");
const warnings = (out.errors || []).filter((e) => e.severity !== "error");
if (warnings.length) console.log("warnings:", warnings.map((w) => w.message));
if (errors.length) { console.error(errors); process.exit(1); }
const c = out.contracts["OptiQRegistry.sol"].OptiQRegistry;
const abi = c.abi;
const bytecode = "0x" + c.evm.bytecode.object;
writeFileSync(join(here, "OptiQRegistry.abi.json"), JSON.stringify(abi, null, 2) + "\n");
writeFileSync(join(here, "OptiQRegistry.bytecode.txt"), bytecode + "\n");
console.log(`compiled OK · solc ${solc.version()} · deployment bytecode ${(bytecode.length - 2) / 2} bytes · deployed code ${c.evm.deployedBytecode.object.length / 2} bytes`);
console.log("functions:", abi.filter((x) => x.type === "function").map((x) => `${x.name}(${x.inputs.map((i) => i.type).join(",")})`).join("  "));
console.log("payable functions:", abi.filter((x) => x.stateMutability === "payable").length);

const deployPath = join(here, "..", "deploy.html");
if (existsSync(deployPath)) {
  let html = readFileSync(deployPath, "utf8");
  html = html.replace(/\/\*BYTECODE_START\*\/[\s\S]*?\/\*BYTECODE_END\*\//,
    `/*BYTECODE_START*/"${bytecode}"/*BYTECODE_END*/`);
  writeFileSync(deployPath, html);
  console.log("bytecode injected into deploy.html");
}

// --- local EVM tests ---
const sha3 = (await import("js-sha3")).default;
const keccak256 = sha3.keccak256;
const provider = ganache.provider({ logging: { quiet: true } });
const rpc = (method, params) => provider.request({ method, params });
const [alice, bob] = await rpc("eth_accounts", []);
const selector = (sig) => "0x" + keccak256(sig).slice(0, 8);
const word = (v) => {
  let x = BigInt(v);
  if (x < 0n) x = (1n << 256n) + x;
  return x.toString(16).padStart(64, "0");
};
const addrWord = (a) => a.toLowerCase().slice(2).padStart(64, "0");
const call = (to, data, from) => rpc("eth_call", [{ to, data, from }, "latest"]);
const send = async (from, to, data) => {
  const hash = await rpc("eth_sendTransaction", [{ from, to, data, gas: "0x80000" }]);
  let receipt = null;
  while (!receipt) receipt = await rpc("eth_getTransactionReceipt", [hash]);
  return receipt;
};
const words = (hex) => {
  const o = [];
  for (let i = 2; i + 64 <= hex.length; i += 64) o.push(BigInt("0x" + hex.slice(i, i + 64)));
  return o;
};
let passed = 0, failed = 0;
const check = (name, cond) => { console.log((cond ? "PASS" : "FAIL") + " " + name); cond ? passed++ : failed++; };
const expectRevert = async (name, from, to, data) => {
  let reverted = false;
  try { await call(to, data, from); } catch { reverted = true; }
  check(name, reverted);
};

// deploy
const deployHash = await rpc("eth_sendTransaction", [{ from: alice, data: bytecode, gas: "0x100000" }]);
let receipt = null;
while (!receipt) receipt = await rpc("eth_getTransactionReceipt", [deployHash]);
const registry = receipt.contractAddress;
check("deploys", !!registry && receipt.status === "0x1");
console.log("registry (local):", registry);

const CREATE = selector("createJob(bytes32,uint8,uint16,uint16)");
const SUBMIT = selector("submitSolution(uint256,uint16[],int256)");
const TOTALJOBS = selector("totalJobs()");
const TOTALSOL = selector("totalSolutions()");
const GETJOB = selector("getJob(uint256)");
const BESTW = selector("getBestWeights(uint256)");
const STATS = selector("solverStats(address)");

const problemHash = keccak256("optiq-demo-problem");
const createData = CREATE + problemHash.padStart(64, "0") + word(5) + word(5000) + word(6000);
receipt = await send(alice, registry, createData);
check("createJob succeeds", receipt.status === "0x1");
check("totalJobs == 1", words(await call(registry, TOTALJOBS, alice))[0] === 1n);

const submitData = (jobId, weights, score) =>
  SUBMIT + word(jobId) + word(96) + word(score) + word(weights.length) +
  weights.map((w) => word(w)).join("");

receipt = await send(alice, registry, submitData(0, [1300, 1100, 1100, 1500, 5000], 953));
check("submitSolution (valid) succeeds", receipt.status === "0x1");
let job = words(await call(registry, GETJOB + word(0), alice));
check("job solutionCount == 1", job[6] === 1n);
check("job bestScore == 953", job[8] === 953n);
let bestW = words(await call(registry, BESTW + word(0), alice));
check("best weights stored", bestW[1] === 5n && bestW[2] === 1300n && bestW[6] === 5000n);

// bob submits a worse score: not best
receipt = await send(bob, registry, submitData(0, [2000, 2000, 2000, 2000, 2000], 100));
check("worse solution accepted, not best", receipt.status === "0x1");
job = words(await call(registry, GETJOB + word(0), alice));
check("bestScore unchanged after worse", job[8] === 953n);
check("solutionCount == 2", job[6] === 2n);

// bob submits a better score: becomes best, stats move
receipt = await send(bob, registry, submitData(0, [1000, 1000, 1000, 1000, 6000], 1200));
check("better solution succeeds", receipt.status === "0x1");
job = words(await call(registry, GETJOB + word(0), alice));
check("bestScore == 1200", job[8] === 1200n);
const aliceStats = words(await call(registry, STATS + addrWord(alice), alice));
const bobStats = words(await call(registry, STATS + addrWord(bob), bob));
check("alice stats: 1 submitted, 1 job, 0 best", aliceStats[0] === 1n && aliceStats[1] === 1n && aliceStats[2] === 0n);
check("bob stats: 2 submitted, 0 jobs, 1 best", bobStats[0] === 2n && bobStats[1] === 0n && bobStats[2] === 1n);
check("totalSolutions == 3", words(await call(registry, TOTALSOL, alice))[0] === 3n);

// validation reverts
await expectRevert("weights not summing to 10000 reverts", alice, registry,
  submitData(0, [1000, 1000, 1000, 1000, 1000], 9999));
await expectRevert("weight above maxAlloc reverts", alice, registry,
  submitData(0, [7000, 1000, 1000, 500, 500], 9999));
await expectRevert("wrong weights length reverts", alice, registry,
  submitData(0, [5000, 5000], 9999));
await expectRevert("unknown job reverts", alice, registry,
  submitData(99, [2000, 2000, 2000, 2000, 2000], 1));
await expectRevert("assetCount < 2 reverts", alice, registry,
  CREATE + problemHash.padStart(64, "0") + word(1) + word(5000) + word(6000));
await expectRevert("impossible maxAlloc reverts", alice, registry,
  CREATE + problemHash.padStart(64, "0") + word(5) + word(5000) + word(1000));
await expectRevert("riskBps > 10000 reverts", alice, registry,
  CREATE + problemHash.padStart(64, "0") + word(5) + word(10001) + word(6000));

// negative score job
receipt = await send(alice, registry, CREATE + problemHash.padStart(64, "0") + word(2) + word(10000) + word(10000));
check("second job created", receipt.status === "0x1");
receipt = await send(alice, registry, submitData(1, [5000, 5000], -562));
check("negative score accepted as first best", receipt.status === "0x1");
job = words(await call(registry, GETJOB + word(1), alice));
check("bestScore stored as -562", job[8] === (1n << 256n) - 562n);

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
