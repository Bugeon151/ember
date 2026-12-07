import { posterior, forecast, type Prior, type Reading } from './engine/infer';
import { fnOf, type Series } from './engine/model';

export interface Job { id: number; readings: Reading[]; series: Series; prior?: Prior; tNow: number; horizon: number; thrs: number[] }

self.onmessage = (e: MessageEvent<Job>) => {
  const { id, readings, series, prior, tNow, horizon, thrs } = e.data;
  const tout = fnOf(series), p = posterior(readings, tout, { prior });
  const f = forecast(p, tNow, tout, thrs, horizon, 400, 0.25, 1);
  let kappa = 0; for (const c of p.combos) kappa += c.w * c.kappa;
  postMessage({ id, tNow, f, sigma: p.sigmaMap, mismatch: p.mismatch, kappa, n: p.combos.length });
};
