/** Hourly weather series: t in hours (any origin), sorted ascending. */
export interface Series { t: number[]; v: number[] }
export type Fn = (t: number) => number;

/** Linear interpolation, clamped at the ends. */
export function interp(s: Series, t: number): number {
  const { t: x, v } = s, n = x.length;
  if (t <= x[0]) return v[0];
  if (t >= x[n - 1]) return v[n - 1];
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (x[m] <= t) lo = m; else hi = m; }
  return v[lo] + (v[hi] - v[lo]) * (t - x[lo]) / (x[hi] - x[lo]);
}

export const fnOf = (s: Series): Fn => (t) => interp(s, t);

/**
 * Exact 1R1C step for dT/dt = (Tout - T)/tau + g, with Tout held constant over dt.
 * tau [h], g [°C/h] internal gain, dt [h].
 */
export function step(T: number, tout: number, tau: number, g: number, dt: number): number {
  const eq = tout + g * tau;
  return eq + (T - eq) * Math.exp(-dt / tau);
}

/** State at each requested time (sorted, >= t0), stepping exactly onto every time. */
export function trajAt(T0: number, t0: number, times: ArrayLike<number>, tout: Fn, tau: number, g = 0, dt = 0.1): Float64Array {
  const out = new Float64Array(times.length);
  let T = T0, t = t0;
  for (let i = 0; i < times.length; i++) {
    const target = times[i];
    while (target - t > 1e-12) {
      const h = Math.min(dt, target - t);
      T = step(T, tout(t + h / 2), tau, g, h);
      t += h;
    }
    out[i] = T;
  }
  return out;
}

/** Hours from t0 until T first reaches thr (linear within a step); Infinity if not within horizon. */
export function timeToThreshold(T0: number, t0: number, horizon: number, tout: Fn, tau: number, thr: number, g = 0, dt = 0.1): number {
  if (T0 <= thr) return 0;
  let T = T0;
  for (let t = 0; t < horizon; t += dt) {
    const h = Math.min(dt, horizon - t), Tn = step(T, tout(t0 + t + h / 2), tau, g, h);
    if (Tn <= thr) return t + h * (T - thr) / (T - Tn);
    T = Tn;
  }
  return Infinity;
}

/** Share of heat stored above the danger line, relative to outage start. 1 = full, 0 = at threshold. */
export const warmthLevel = (T: number, Tstart: number, thr: number) =>
  Tstart <= thr ? 0 : Math.min(1, Math.max(0, (T - thr) / (Tstart - thr)));
