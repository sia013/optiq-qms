# OptiQ — Portfolio optimization as useful work

**Live (QMS Testnet):** https://optiq-qms.vercel.app
**Builder:** siya ([@siyaaaamak](https://x.com/siyaaaamak) · [github.com/sia013](https://github.com/sia013))

OptiQ formulates portfolio allocation as a **QUBO optimization problem** — the
problem class QMS miners solve as Proof-of-Useful-Work — finds the best mix
with a solver, and records the job and the best solution on **QMS Testnet**
(chain ID 19480).

## Why QMS

QMS is a post-quantum EVM Layer-1 where miners earn by solving optimization
problems instead of hashing. Portfolio optimization is the first planned use
case of its useful-work marketplace: a client picks assets, budget and risk,
the problem is compiled, and solvers return allocations. OptiQ is an early,
working version of exactly that flow — built before the marketplace exists,
ready to plug into it.

## How it works

1. **Problem.** Pick assets, budget, risk aversion and a per-asset cap.
   Return/volatility/correlation inputs are clearly labeled demo assumptions
   for testnet, not market data.
2. **Solve.** The allocation is discretized into 1% units — a binary (QUBO)
   problem: minimize `E(x) = -expectedReturn(x) + λ·variance(x)` subject to
   weights summing to 100% and respecting the cap. The solver
   (`js/solver.js`) searches it with simulated annealing + local search
   (60,000 steps, deterministic per problem) and shows the allocation against
   an equal-weight baseline.
3. **Record onchain.** `OptiQRegistry.createJob` commits the problem hash and
   parameters; `submitSolution` sends weights + score. The contract verifies
   the constraints onchain (weights sum to 10,000 bps, each ≤ cap) and keeps
   the best-scoring solution per job, with solver stats.

## Honest status

- Testnet MVP. Test QMS has no value; nothing here is financial advice.
- The solver currently runs in the browser (ours). The QMS useful-work
  marketplace (v2) is not live yet — when it is, jobs can be routed to miners
  instead of the local solver.
- The score is solver-claimed and recorded as-is; constraint validity is
  enforced by the contract. Full onchain score verification needs the
  problem data onchain or a verifier — on the roadmap.
- No builder grant/reward is promised by QMS; this is built for the Builder
  Program (Cohort III) on shipping evidence.

## Contract

`contracts/OptiQRegistry.sol` — Solidity 0.8.24, MIT, optimizer 200 runs,
no constructor arguments, no funds custody, no owner/admin functions.

- `createJob(bytes32 problemHash, uint8 assetCount, uint16 riskBps, uint16 maxAllocBps) → jobId`
- `submitSolution(uint256 jobId, uint16[] weightsBps, int256 score) → isBest`
- Views: `totalJobs()`, `totalSolutions()`, `getJob(jobId)`,
  `getBestWeights(jobId)`, `solverStats(address)`
- Events: `JobCreated`, `SolutionSubmitted`, `BestSolutionUpdated`

**Registry (QMS Testnet):**
[`0xf4397d28b6f92bd2c4e3236cf48493dc055fa327`](https://testnet.qmsscan.io/address/0xf4397d28b6f92bd2c4e3236cf48493dc055fa327)
— deployed 2027-01-01 by siya's main address
`0x1598c1F14d4563D0F2A27d9c125E43e73Bac3e55`,
[deploy tx](https://testnet.qmsscan.io/tx/0x1a1deaf71de89980bbcfb1af820a45bc4319b8b455b651ce8af8485932e18045).
Onchain bytecode verified byte-identical to the compiled
`OptiQRegistry` runtime (including metadata).

Source **fully verified** on
[testnet.qmsscan.io](https://testnet.qmsscan.io/address/0xf4397d28b6f92bd2c4e3236cf48493dc055fa327?tab=contract):
compiler `0.8.24+commit.e11b9ed9`, optimization 200 runs, MIT,
no constructor args. Redeploy your own copy from `/deploy.html` on the live
site (needs free test QMS from the
[faucet](https://faucet.testnet.qms.finance)); point the app at it with
`?registry=0x…`.

## Run locally

Static site, no build step:

```sh
npx serve .        # or any static server
```

Tests:

```sh
node tests/solver.test.mjs          # solver sanity (21 checks)
cd contracts && npm install && npm test   # compile + local-EVM logic tests (25 checks)
```

## 90-day roadmap

- **Weeks 1–2 (now):** testnet MVP — optimizer, job registry, solution
  recording, verified contract, public code.
- **Weeks 3–4:** solver leaderboard from registry stats, QWAP rebalance
  preview (one-click from allocation to swaps), shareable job links.
- **Month 2:** public beta — daily QUBO challenge for real testnet users,
  feedback loop with QMS Discord, problem-data availability for score
  verification.
- **Month 3:** mainnet-ready — security review, marketplace integration when
  QMS v2 useful-work jobs open, launch with the network.

## QMS Testnet

- Chain ID: `19480` · RPC: `https://rpc.testnet.qms.finance`
- Explorer: https://testnet.qmsscan.io
- Faucet: https://faucet.testnet.qms.finance

## License

MIT
