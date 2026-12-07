import { type Fn, step, trajAt } from './model';

export interface Reading { t: number; T: number }          // t [h], T [°C]
export interface Prior { mu: number; sd: number }          // lognormal on tau (natural log); omitted => log-uniform
export interface InferOpts {
  tauMin?: number; tauMax?: number; n?: number;
  prior?: Prior;
  sigmas?: number[];   // candidate reading-noise sd [°C], log-uniform prior; inferred from data
  fast?: number[];     // candidate fast (air↔mass) time constants [h]; air heat capacity / surface conductance
                       // ≈ minutes to ~20 min, so capped at 0.35 h (longer lets it mimic the slow decline)
  kappas?: number[];   // candidate air leak fractions: quasi-steady air = (1-κ)·Tmass + κ·Tout
  sD?: number;         // prior sd of the fast-mode amplitude [°C]
  g?: number; dt?: number;
}

/**
 * Two-node house (air + thermal mass) with air in quasi-steady state:
 *   mass:  dM/dt = (Tout - M)/tau + g,  M(t0) = M0
 *   air:   T(t)  = (1-κ)·M(t) + κ·Tout(t) + D·exp(-(t-t0)/tf)
 *   κ = share of the air node tied to outdoors; D = fast transient after heat stops
 *   (sign free: forced-air heat → D>0, warm floor/ondol → D<0).
 * Given (tau, tf, κ, sigma) the model is linear in β = (M0, D); M0 ~ flat, D ~ N(0, sD²),
 * both marginalized analytically. (tau, tf, κ, sigma) live on a grid.
 */
export interface Combo { k: number; tau: number; tf: number; kappa: number; sigma: number; w: number; m: [number, number]; C: [number, number, number] }
export interface Posterior {
  combos: Combo[];
  tau: Float64Array; tauW: Float64Array;   // tau grid + marginal posterior
  t0: number; g: number; dt: number;
  sigmaMap: number;                          // most probable reading noise
  mismatch: boolean;                         // data scatter too large for any plausible thermometer
}

const DEF_SIGMAS = [0.05, 0.1, 0.2, 0.4, 0.8, 1.6], DEF_FAST = [0.05, 0.1, 0.2, 0.35], DEF_KAPPA = [0, 0.02, 0.04, 0.08, 0.16, 0.32];

export function posterior(rs: Reading[], tout: Fn, o: InferOpts = {}): Posterior {
  if (!rs.length) throw new Error('need at least one reading');
  const { tauMin = 1, tauMax = 1000, n = 240, prior, sigmas = DEF_SIGMAS, fast = DEF_FAST, kappas = DEF_KAPPA, sD = 2, g = 0, dt = 0.1 } = o;
  const r = [...rs].sort((a, b) => a.t - b.t), t0 = r[0].t, times = r.map((x) => x.t), N = r.length;
  const To = r.map((x) => tout(x.t));
  const tau = new Float64Array(n), l0 = Math.log(tauMin), dl = (Math.log(tauMax) - l0) / (n - 1);
  const raw: Omit<Combo, 'tau' | 'w'>[] = [], lws: number[] = [];
  for (let k = 0; k < n; k++) {
    const lt = l0 + k * dl, tk = (tau[k] = Math.exp(lt));
    const b = trajAt(0, t0, times, tout, tk, g, dt), c = r.map((x) => Math.exp(-(x.t - t0) / tk));
    const valid = fast.filter((tf) => tf <= tk / 3), lpTau = prior ? -((lt - prior.mu) ** 2) / (2 * prior.sd ** 2) : 0;
    for (const kappa of kappas) {
      const y = r.map((x, i) => x.T - (1 - kappa) * b[i] - kappa * To[i]), cx = c.map((v) => (1 - kappa) * v);
      for (const tf of valid) {
        const f = r.map((x) => Math.exp(-(x.t - t0) / tf));
        let cc = 0, cf = 0, ff = 0, cy = 0, fy = 0, yy = 0;
        for (let i = 0; i < N; i++) { cc += cx[i] * cx[i]; cf += cx[i] * f[i]; ff += f[i] * f[i]; cy += cx[i] * y[i]; fy += f[i] * y[i]; yy += y[i] * y[i]; }
        for (const s of sigmas) {
          const s2 = s * s, a00 = cc / s2, a01 = cf / s2, a11 = ff / s2 + 1 / (sD * sD), det = a00 * a11 - a01 * a01;
          if (!(det > 0)) continue;
          const b0 = cy / s2, b1 = fy / s2, i00 = a11 / det, i01 = -a01 / det, i11 = a00 / det;
          const m0 = i00 * b0 + i01 * b1, m1 = i01 * b0 + i11 * b1, quad = b0 * m0 + b1 * m1;
          lws.push(lpTau - Math.log(valid.length) - N * Math.log(s) - 0.5 * Math.log(det) - 0.5 * (yy / s2 - quad));
          raw.push({ k, tf, kappa, sigma: s, m: [m0, m1], C: [i00, i01, i11] });
        }
      }
    }
  }
  let mx = -Infinity; for (const v of lws) if (v > mx) mx = v;
  const tauW = new Float64Array(n);
  let tot = 0; const combos: Combo[] = raw.map((x, i) => { const w = Math.exp(lws[i] - mx); tot += w; return { ...x, tau: tau[x.k], w }; });
  const sw = new Map<number, number>();
  for (const c of combos) { c.w /= tot; tauW[c.k] += c.w; sw.set(c.sigma, (sw.get(c.sigma) ?? 0) + c.w); }
  const sigmaMap = [...sw.entries()].sort((a, b) => b[1] - a[1])[0][0];
  return { combos, tau, tauW, t0, g, dt, sigmaMap, mismatch: N >= 5 && sigmaMap >= 1.6 };
}

/** Weighted quantile; values may include Infinity. */
export function wquantile(v: ArrayLike<number>, w: ArrayLike<number>, q: number): number {
  const idx = Array.from({ length: v.length }, (_, i) => i).sort((a, b) => v[a] - v[b]);
  let tot = 0, c = 0;
  for (let i = 0; i < w.length; i++) tot += w[i];
  for (const i of idx) { c += w[i]; if (c >= q * tot) return v[i]; }
  return v[idx[idx.length - 1]];
}

export function mulberry32(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface Hit { thr: number; p10: number; p50: number; p90: number }
export interface Forecast {
  hit: Hit;                                          // first threshold; hours from tNow (Infinity = not within horizon)
  hits: Hit[];                                       // every threshold, same draws
  tauQ: { p10: number; p50: number; p90: number };
  Tnow: number;                                      // posterior-mean temperature at tNow
  band: { t: number[]; lo: number[]; mid: number[]; hi: number[] }; // t = hours from tNow
}

/** Monte Carlo predictive from the posterior. Deterministic for a given seed. */
export function forecast(p: Posterior, tNow: number, tout: Fn, thr: number | number[], horizon = 96, draws = 800, every = 0.5, seed = 1): Forecast {
  const thrs = Array.isArray(thr) ? thr : [thr];
  const rnd = mulberry32(seed), cdf = new Float64Array(p.combos.length);
  let c = 0; p.combos.forEach((x, i) => (cdf[i] = c += x.w));
  const gauss = () => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());
  const steps = Math.round(horizon / p.dt), stride = Math.max(1, Math.round(every / p.dt)), outN = Math.floor(steps / stride) + 1;
  const toutGrid = new Float64Array(steps);
  const toutEnd = new Float64Array(steps);
  for (let s = 0; s < steps; s++) { toutGrid[s] = tout(tNow + (s + 0.5) * p.dt); toutEnd[s] = tout(tNow + (s + 1) * p.dt); }
  const bNow = new Map<number, number>();
  const hits = thrs.map(() => new Float64Array(draws)), nowT = new Float64Array(draws), taus = new Float64Array(draws);
  const traj = Array.from({ length: outN }, () => new Float64Array(draws));
  for (let d = 0; d < draws; d++) {
    const u = rnd() * c; let lo = 0, hi = cdf.length - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (cdf[mid] < u) lo = mid + 1; else hi = mid; }
    const i = lo;
    const x = p.combos[i], tau = (taus[d] = x.tau);
    // β ~ N(m, C) via Cholesky
    const l00 = Math.sqrt(x.C[0]), l10 = x.C[1] / l00, l11 = Math.sqrt(Math.max(0, x.C[2] - l10 * l10)), z0 = gauss(), z1 = gauss();
    const M0 = x.m[0] + l00 * z0, D = x.m[1] + l10 * z0 + l11 * z1, kp = x.kappa;
    if (!bNow.has(x.k)) bNow.set(x.k, trajAt(0, p.t0, [tNow], tout, tau, p.g, p.dt)[0]);
    let M = M0 * Math.exp(-(tNow - p.t0) / tau) + bNow.get(x.k)!;
    const air = (h: number, to: number) => (1 - kp) * M + kp * to + D * Math.exp(-(tNow + h - p.t0) / x.tf);
    let T = air(0, tout(tNow));
    nowT[d] = T; thrs.forEach((h, j) => (hits[j][d] = T <= h ? 0 : Infinity)); traj[0][d] = T;
    for (let s = 0; s < steps; s++) {
      M = step(M, toutGrid[s], tau, p.g, p.dt);
      const Tn = air((s + 1) * p.dt, toutEnd[s]);
      for (let j = 0; j < thrs.length; j++) if (hits[j][d] === Infinity && Tn <= thrs[j]) hits[j][d] = s * p.dt + p.dt * (T - thrs[j]) / (T - Tn);
      T = Tn;
      if ((s + 1) % stride === 0) traj[(s + 1) / stride][d] = T;
    }
  }
  const ones = new Float64Array(draws).fill(1), q = (v: ArrayLike<number>, x: number) => wquantile(v, ones, x);
  const band = { t: [] as number[], lo: [] as number[], mid: [] as number[], hi: [] as number[] };
  traj.forEach((col, i) => { band.t.push(i * stride * p.dt); band.lo.push(q(col, 0.1)); band.mid.push(q(col, 0.5)); band.hi.push(q(col, 0.9)); });
  const hitsQ = thrs.map((h, j) => ({ thr: h, p10: q(hits[j], 0.1), p50: q(hits[j], 0.5), p90: q(hits[j], 0.9) }));
  return {
    hit: hitsQ[0], hits: hitsQ,
    tauQ: { p10: wquantile(p.tau, p.tauW, 0.1), p50: wquantile(p.tau, p.tauW, 0.5), p90: wquantile(p.tau, p.tauW, 0.9) },
    Tnow: nowT.reduce((a, b) => a + b, 0) / draws,
    band,
  };
}
