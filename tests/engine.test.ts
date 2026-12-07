import { afterAll, describe, expect, it } from 'vitest';
import { interp, step, trajAt, timeToThreshold, warmthLevel } from '../src/engine/model';
import { posterior, forecast, wquantile, mulberry32, type Reading } from '../src/engine/infer';

const constant = (v: number) => () => v;
const gauss = (r: () => number) => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());

describe('model', () => {
  it('interp is linear and clamped', () => {
    const s = { t: [0, 1, 3], v: [0, 10, 30] };
    expect(interp(s, -1)).toBe(0);
    expect(interp(s, 2)).toBeCloseTo(20, 12);
    expect(interp(s, 9)).toBe(30);
  });

  it('matches the closed form under constant outdoor temperature', () => {
    const tau = 17, T0 = 21, To = -8, ts = [0.3, 1, 5.5, 24, 60];
    const got = trajAt(T0, 0, ts, constant(To), tau);
    ts.forEach((t, i) => expect(got[i]).toBeCloseTo(To + (T0 - To) * Math.exp(-t / tau), 10));
  });

  it('time to threshold matches tau·ln((T0-To)/(thr-To))', () => {
    const tau = 30, T0 = 21, To = -10, thr = 18;
    expect(timeToThreshold(T0, 0, 500, constant(To), tau, thr, 0, 0.05)).toBeCloseTo(tau * Math.log((T0 - To) / (thr - To)), 3);
    expect(timeToThreshold(T0, 0, 1, constant(To), tau, thr)).toBe(Infinity);
    expect(timeToThreshold(17, 0, 10, constant(To), tau, thr)).toBe(0);
  });

  it('internal gain shifts the equilibrium to To + g·tau', () => {
    let T = 20; for (let i = 0; i < 5000; i++) T = step(T, 0, 10, 0.5, 0.1);
    expect(T).toBeCloseTo(5, 8);
  });

  it('warmth level is bounded 0..1', () => {
    expect(warmthLevel(21, 21, 18)).toBe(1);
    expect(warmthLevel(19.5, 21, 18)).toBeCloseTo(0.5, 12);
    expect(warmthLevel(10, 21, 18)).toBe(0);
    expect(warmthLevel(17, 17, 18)).toBe(0);
  });
});

describe('inference', () => {
  const readings = (tau: number, T0: number, To: (t: number) => number, n: number, every: number, sigma: number, r?: () => number): Reading[] => {
    const ts = Array.from({ length: n }, (_, i) => i * every), T = trajAt(T0, 0, ts, To, tau);
    return ts.map((t, i) => ({ t, T: T[i] + (r ? sigma * gauss(r) : 0) }));
  };

  it('recovers tau from noiseless readings', () => {
    const p = posterior(readings(20, 21, constant(-5), 13, 0.25, 0), constant(-5));
    let best = 0; for (let k = 1; k < p.tauW.length; k++) if (p.tauW[k] > p.tauW[best]) best = k;
    expect(Math.abs(p.tau[best] / 20 - 1)).toBeLessThan(0.03);
    const top = p.combos.reduce((a, b) => (b.w > a.w ? b : a));
    expect((1 - top.kappa) * top.m[0] + top.kappa * -5 + top.m[1]).toBeCloseTo(21, 1); // air temp at t0
  });

  it('a single reading carries no information about tau (posterior = prior)', () => {
    const p = posterior([{ t: 0, T: 20 }], constant(0));
    const u = 1 / p.tauW.length;
    p.tauW.forEach((w) => expect(w).toBeCloseTo(u, 12));
  });

  it('90% credible interval is calibrated (simulation-based check, 300 trials)', () => {
    const r = mulberry32(7), trials = 300; let inside = 0;
    for (let k = 0; k < trials; k++) {
      const tau = Math.exp(Math.log(1) + r() * Math.log(1000)), T0 = 15 + 10 * r(), base = -15 + 15 * r();
      const To = (t: number) => base - 0.5 * t;
      const p = posterior(readings(tau, T0, To, 9, 0.25, 0.3, r), To);
      if (tau >= wquantile(p.tau, p.tauW, 0.05) && tau <= wquantile(p.tau, p.tauW, 0.95)) inside++;
    }
    const cov = inside / trials;
    console.log(`[calibration] 90% CI coverage = ${(cov * 100).toFixed(1)}% (${inside}/${trials})`);
    expect(cov).toBeGreaterThan(0.85);
    expect(cov).toBeLessThan(0.95);
  });

  it('the interval narrows as readings accumulate', () => {
    const To = constant(-5), r = mulberry32(3), all = readings(25, 21, To, 13, 0.25, 0.2, r);
    const width = (rs: Reading[]) => { const p = posterior(rs, To); return wquantile(p.tau, p.tauW, 0.9) / wquantile(p.tau, p.tauW, 0.1); };
    const w3 = width(all.slice(0, 3)), w13 = width(all);
    console.log(`[narrowing] p90/p10 of tau: 3 readings = ${w3.toFixed(2)}, 13 readings = ${w13.toFixed(2)}`);
    expect(w13).toBeLessThan(w3);
  });

  it('forecast hit time matches the closed form when tau is pinned', () => {
    const To = constant(-10), tau = 30;
    const p = posterior(readings(tau, 21, To, 13, 0.25, 0), To, { sigmas: [0.01], prior: { mu: Math.log(tau), sd: 0.01 } });
    const f = forecast(p, 0, To, 18, 200, 400, 0.5, 1);
    expect(f.hit.p50 / (tau * Math.log(31 / 28))).toBeCloseTo(1, 1);
    expect(f.band.t.length).toBe(401);
    const m = forecast(p, 0, To, [18, 12], 200, 400, 0.5, 1);
    expect(m.hits[0].p50).toBeCloseTo(f.hit.p50, 6);                                  // same seed → same draws
    expect(m.hits[1].p50 / (tau * Math.log(31 / 22))).toBeCloseTo(1, 1);
  });

  it('flags model mismatch when residuals are far above the noise level', () => {
    const rs: Reading[] = [0, 0.5, 1, 1.5, 2, 2.5].map((t, i) => ({ t, T: 20 + (i % 2 ? 2 : -2) }));
    expect(posterior(rs, constant(0)).mismatch).toBe(true);
  });
});

/**
 * Experiment: real houses are at least 2 nodes (air + thermal mass) with a fast air transient.
 * Ground truth = full 2R2C ODE (air node with its own capacity), which the inference model only
 * approximates (quasi-steady air). Observe the first 15% / 40% of the true time-to-danger and predict.
 * A probabilistic band can only be judged as a rate, so 3 houses × 2 thresholds × 2 windows × 20 noise
 * seeds = 240 trials. Pass criteria fixed before running:
 *   coverage of the p10–p90 band >= 0.72  (nominal 0.80; ~3 sd margin at n = 240)
 *   share of trials where truth >= p10 >= 0.85  (nominal 0.90) — the "earliest plausible" safety bound
 */
describe('experiment: model fit vs 2R2C ground truth', () => {
  const truth2R2C = (To: (t: number) => number, T0: number, ta: number, tc: number, mr: number, horizon: number) => {
    // Ca dTa/dt = (To-Ta)/Ra + (Tm-Ta)/Ram ; Cm dTm/dt = (Ta-Tm)/Ram ; Ca = 1, ta = Ra·Ca, tc = Ram·Ca, mr = Cm/Ca
    const h = 0.001, ts: number[] = [], Ta: number[] = [];
    let a = T0, m = T0;
    for (let i = 0; i <= Math.round(horizon / h); i++) {
      const t = i * h;
      if (i % 10 === 0) { ts.push(t); Ta.push(a); }
      const da = (To(t) - a) / ta + (m - a) / tc, dm = (a - m) / (tc * mr);
      a += h * da; m += h * dm;
    }
    return { ts, Ta };
  };
  const houses = [
    { name: 'leaky, light', ta: 1.5, tc: 0.1, mr: 6 },
    { name: 'typical', ta: 2, tc: 0.1, mr: 12 },
    { name: 'heavy mass', ta: 3, tc: 0.15, mr: 25 },
  ];
  const To = (t: number) => -8 - 2 * Math.sin((2 * Math.PI * t) / 24);

  it('band calibration and safety bound over 240 trials', () => {
    let n = 0, inBand = 0, safe = 0; const ratios: number[] = [];
    for (const c of houses) {
      const tr = truth2R2C(To, 21, c.ta, c.tc, c.mr, 400);
      for (const thr of [18, 12]) {
        const trueHit = tr.ts[tr.Ta.findIndex((T) => T <= thr)];
        expect(trueHit).toBeGreaterThan(0);
        for (const frac of [0.15, 0.4]) {
          const hours = frac * trueHit, every = Math.min(0.25, hours / 6);
          let cin = 0, csafe = 0;
          for (let seed = 1; seed <= 20; seed++) {
            const r = mulberry32(1000 * seed + 7), rs: Reading[] = [];
            for (let t = 0; t <= hours + 1e-9; t += every) rs.push({ t, T: tr.Ta[Math.round(t / 0.01)] + 0.2 * gauss(r) });
            const tNow = rs[rs.length - 1].t;
            const f = forecast(posterior(rs, To), tNow, To, thr, Math.min(400, 6 * trueHit + 10), 400, 1, seed);
            const lo = tNow + f.hit.p10, hi = tNow + f.hit.p90;
            n++; ratios.push((tNow + f.hit.p50) / trueHit);
            if (trueHit >= lo && trueHit <= hi) { inBand++; cin++; }
            if (trueHit >= lo) { safe++; csafe++; }
          }
          console.log(`[2R2C] ${c.name.padEnd(12)} thr=${thr} obs=${(frac * 100).toFixed(0)}% true=${trueHit.toFixed(1)}h inBand=${cin}/20 safe=${csafe}/20`);
        }
      }
    }
    ratios.sort((a, b) => a - b);
    const med = ratios[ratios.length >> 1];
    console.log(`[2R2C] coverage=${(inBand / n).toFixed(3)} safety=${(safe / n).toFixed(3)} median(pred50/true)=${med.toFixed(2)} n=${n}`);
    expect(inBand / n).toBeGreaterThanOrEqual(0.72);
    expect(safe / n).toBeGreaterThanOrEqual(0.85);
  }, 300000);
});
