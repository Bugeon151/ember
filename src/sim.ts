import type { Fn } from './engine/model';
import { mulberry32 } from './engine/infer';

/**
 * A simulated home for replays: full two-node RC ODE (air with its own heat capacity + thermal mass).
 * tauSlow from the house preset; air/mass split (kappa, tf) is illustrative, not measured.
 */
export function virtualHouse(tauSlow: number, tout: Fn, horizon: number, T0 = 21, kappa = 0.05, tf = 0.1) {
  const ta = tf / kappa, tc = tf / (1 - kappa), mr = tauSlow / (ta + tc) - 1, h = 0.002, every = 25;
  const t: number[] = [], T: number[] = [];
  let a = T0, m = T0;
  for (let i = 0; i <= horizon / h; i++) {
    if (i % every === 0) { t.push(i * h); T.push(a); }
    const to = tout(i * h), da = (to - a) / ta + (m - a) / tc, dm = (a - m) / (tc * mr);
    a += h * da; m += h * dm;
  }
  const at = (x: number) => { const i = Math.min(T.length - 1, Math.max(0, x / (h * every))), j = Math.floor(i), f = i - j; return j + 1 < T.length ? T[j] * (1 - f) + T[j + 1] * f : T[j]; };
  return { t, T, at };
}

/** Thermometer: Gaussian noise, rounded to 0.1 °C like a cheap digital display. */
export function thermometer(seed: number, sd = 0.2) {
  const r = mulberry32(seed);
  return (T: number) => Math.round((T + sd * Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r())) * 10) / 10;
}
