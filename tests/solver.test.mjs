// Solver sanity tests: node tests/solver.test.mjs
import { solve, ASSETS } from "../js/solver.js";

let passed = 0, failed = 0;
const check = (name, cond, extra = "") => {
  console.log((cond ? "PASS" : "FAIL") + " " + name + (extra ? " · " + extra : ""));
  cond ? passed++ : failed++;
};
const fmt = (w) => ASSETS.map((a, i) => `${a.symbol} ${(w[i] * 100).toFixed(0)}%`).join(" ");

for (const risk of [0, 0.25, 0.5, 0.75, 1]) {
  const r = solve({ risk, maxAlloc: 0.6 });
  const sum = r.weightsBps.reduce((a, b) => a + b, 0);
  check(`risk=${risk} weights sum to 10000 bps`, sum === 10000, fmt(r.weights));
  check(`risk=${risk} respects 60% cap`, r.weights.every((w) => w <= 0.6001));
  check(
    `risk=${risk} beats or matches equal-weight baseline score`,
    r.score >= r.baseline.score - 1e-9,
    `score ${r.score.toFixed(4)} vs baseline ${r.baseline.score.toFixed(4)}`
  );
  console.log(
    `  risk=${risk}: expReturn ${(r.stats.expReturn * 100).toFixed(1)}% vol ${(r.stats.volatility * 100).toFixed(1)}% sharpe ${r.stats.sharpe.toFixed(2)} scoreInt ${r.scoreInt}`
  );
}

const low = solve({ risk: 0, maxAlloc: 0.6 });
const high = solve({ risk: 1, maxAlloc: 0.6 });
check("higher risk aversion => lower volatility", high.stats.volatility < low.stats.volatility,
  `vol ${(low.stats.volatility * 100).toFixed(1)}% -> ${(high.stats.volatility * 100).toFixed(1)}%`);
check("risk-averse holds more USDC", high.weights[4] > low.weights[4],
  `USDC ${(low.weights[4] * 100).toFixed(0)}% -> ${(high.weights[4] * 100).toFixed(0)}%`);

const capped = solve({ risk: 0, maxAlloc: 0.3 });
check("30% cap respected", capped.weights.every((w) => w <= 0.3001), fmt(capped.weights));

const subset = solve({ risk: 0.5, maxAlloc: 0.8, enabled: [true, true, false, false, true] });
check("disabled assets get 0", subset.weights[2] === 0 && subset.weights[3] === 0, fmt(subset.weights));
check("subset sums to 10000 bps", subset.weightsBps.reduce((a, b) => a + b, 0) === 10000);

const a = solve({ risk: 0.5, maxAlloc: 0.6, seed: 7 });
const b = solve({ risk: 0.5, maxAlloc: 0.6, seed: 7 });
check("deterministic for same seed", JSON.stringify(a.weightsBps) === JSON.stringify(b.weightsBps));

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
