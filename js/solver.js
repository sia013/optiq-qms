// OptiQ solver — discrete QUBO-style portfolio optimization.
//
// The allocation is discretized into 1% units (100 units total). Choosing
// which units go to which asset is a binary (QUBO) problem: minimize
//   E(x) = -expectedReturn(x) + lambda * variance(x)
// subject to sum(weights) = 100% and each weight <= maxAlloc.
// We solve it with simulated annealing + local search over unit moves.
// This is the same problem class QMS miners solve as useful work; today
// the solver runs in the browser, and the result is recorded onchain.

export const ASSETS = [
  { symbol: "BTC", name: "Bitcoin", color: "#f7931a", expReturn: 0.18, volatility: 0.65 },
  { symbol: "ETH", name: "Ethereum", color: "#627eea", expReturn: 0.22, volatility: 0.80 },
  { symbol: "SOL", name: "Solana", color: "#14f195", expReturn: 0.28, volatility: 1.10 },
  { symbol: "QMS", name: "QMS (testnet)", color: "#a78bfa", expReturn: 0.35, volatility: 1.40 },
  { symbol: "USDC", name: "USD Coin", color: "#2775ca", expReturn: 0.04, volatility: 0.01 },
];

// Demo correlation matrix (assumptions for the testnet demo, not market data).
export const CORRELATIONS = [
  [1.00, 0.85, 0.75, 0.55, 0.00],
  [0.85, 1.00, 0.80, 0.60, 0.00],
  [0.75, 0.80, 1.00, 0.55, 0.00],
  [0.55, 0.60, 0.55, 1.00, 0.00],
  [0.00, 0.00, 0.00, 0.00, 1.00],
];

export function portfolioStats(weights, assets = ASSETS, corr = CORRELATIONS) {
  let expReturn = 0;
  for (let i = 0; i < weights.length; i++) expReturn += weights[i] * assets[i].expReturn;
  let variance = 0;
  for (let i = 0; i < weights.length; i++) {
    for (let j = 0; j < weights.length; j++) {
      variance += weights[i] * weights[j] * assets[i].volatility * assets[j].volatility * corr[i][j];
    }
  }
  const volatility = Math.sqrt(Math.max(variance, 0));
  const sharpe = volatility > 0 ? (expReturn - 0.04) / volatility : 0;
  return { expReturn, volatility, variance, sharpe };
}

// risk: 0 (return-seeking) .. 1 (risk-averse). Maps to lambda in the objective.
export function objective(weights, risk, assets = ASSETS, corr = CORRELATIONS) {
  const lambda = 0.02 + risk * risk * 1.1;
  const { expReturn, variance } = portfolioStats(weights, assets, corr);
  return expReturn - lambda * variance;
}

// Deterministic PRNG so results are reproducible for a given problem.
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Solve the discretized allocation problem.
 * @param {object} opts
 * @param {number} opts.risk 0..1
 * @param {number} opts.maxAlloc max weight per asset, 0..1 (e.g. 0.6)
 * @param {boolean[]} [opts.enabled] which assets are in the problem
 * @param {number} [opts.seed]
 * @returns {{weights:number[], weightsBps:number[], score:number, scoreInt:number,
 *            stats:object, baseline:{weights:number[], stats:object, score:number},
 *            iterations:number}}
 */
export function solve({ risk = 0.5, maxAlloc = 0.6, enabled = null, seed = 42 } = {}) {
  const n = ASSETS.length;
  const on = enabled || ASSETS.map(() => true);
  const active = [];
  for (let i = 0; i < n; i++) if (on[i]) active.push(i);
  if (active.length < 2) throw new Error("Select at least 2 assets");
  const maxUnits = Math.max(1, Math.floor(maxAlloc * 100));
  if (active.length * maxUnits < 100) throw new Error("Max allocation too low for selected assets");

  const rand = mulberry32(seed);
  // Start from equal weight (in 1% units), respecting the cap.
  const units = new Array(n).fill(0);
  let remaining = 100;
  let idx = 0;
  while (remaining > 0) {
    const i = active[idx % active.length];
    if (units[i] < maxUnits) { units[i]++; remaining--; }
    idx++;
    if (idx > 100000) break;
  }
  const toWeights = (u) => u.map((x) => x / 100);
  let current = objective(toWeights(units), risk);
  let bestUnits = units.slice();
  let best = current;

  const iterations = 60000;
  for (let step = 0; step < iterations; step++) {
    const temp = 0.004 * Math.pow(0.99985, step);
    const from = active[Math.floor(rand() * active.length)];
    const to = active[Math.floor(rand() * active.length)];
    if (from === to || units[from] === 0 || units[to] >= maxUnits) continue;
    units[from]--; units[to]++;
    const next = objective(toWeights(units), risk);
    const delta = next - current;
    if (delta >= 0 || rand() < Math.exp(delta / Math.max(temp, 1e-9))) {
      current = next;
      if (next > best) { best = next; bestUnits = units.slice(); }
    } else {
      units[from]++; units[to]--;
    }
  }

  // Final local-search polish: accept only improving unit moves.
  const u = bestUnits.slice();
  let improved = true;
  while (improved) {
    improved = false;
    for (const from of active) {
      for (const to of active) {
        if (from === to || u[from] === 0 || u[to] >= maxUnits) continue;
        u[from]--; u[to]++;
        const v = objective(toWeights(u), risk);
        if (v > best + 1e-12) { best = v; improved = true; }
        else { u[from]++; u[to]--; }
      }
    }
  }

  const weights = toWeights(u);
  const weightsBps = u.map((x) => x * 100);
  const stats = portfolioStats(weights);

  const baseUnits = new Array(n).fill(0);
  remaining = 100; idx = 0;
  while (remaining > 0) {
    const i = active[idx % active.length];
    if (baseUnits[i] < maxUnits) { baseUnits[i]++; remaining--; }
    idx++;
    if (idx > 100000) break;
  }
  const baseWeights = toWeights(baseUnits);

  return {
    weights,
    weightsBps,
    score: best,
    scoreInt: Math.round(best * 10000),
    stats,
    baseline: {
      weights: baseWeights,
      stats: portfolioStats(baseWeights),
      score: objective(baseWeights, risk),
    },
    iterations,
  };
}
