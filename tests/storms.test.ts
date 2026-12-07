import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fnOf } from '../src/engine/model';
import { posterior, forecast, mulberry32, type Reading } from '../src/engine/infer';
import { virtualHouse, thermometer } from '../src/sim';
import { HOUSES, SCENARIOS } from '../src/data';

/**
 * Experiment on real outdoor weather (bundled Open-Meteo snapshots of Winter Storm Uri and the 2022 Buffalo blizzard).
 * 40 homes per storm, tau drawn from the "typical home" prior, simulated as full two-node ODEs.
 * Observe 1 h after the power cut, predict when the home falls below 12 °C. Pass criteria fixed before running:
 *   80% band coverage >= 0.68 (n = 80, ~2.7 sd below nominal), early-edge safety >= 0.82.
 */
it('calibrated on real storm weather (80 homes)', () => {
  const prior = HOUSES[0].prior!, r = mulberry32(99);
  let n = 0, inBand = 0, safe = 0;
  for (const id of ['uri', 'buffalo']) {
    const sc = SCENARIOS.find((s) => s.id === id)!, d = JSON.parse(readFileSync(`public/data/${id}.json`, 'utf8'));
    const t0 = (Date.parse(d.start + 'Z') - Date.parse(sc.startUtc + 'Z')) / 3.6e6;
    const series = { t: d.temperature_2m.map((_: number, i: number) => t0 + i), v: d.temperature_2m }, tout = fnOf(series);
    let cin = 0, csafe = 0;
    for (let k = 0; k < 40; k++) {
      const g = Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r()), tau = Math.exp(prior.mu + prior.sd * g);
      const house = virtualHouse(tau, tout, 96), therm = thermometer(500 + k), rs: Reading[] = [];
      for (let t = 0; t <= 1 + 1e-9; t += 0.25) rs.push({ t, T: therm(house.at(t)) });
      const i = house.T.findIndex((T) => T <= 12), truth = i >= 0 ? house.t[i] : Infinity;
      const f = forecast(posterior(rs, tout, { prior }), 1, tout, 12, 95, 400, 1, k + 1).hit;
      const lo = 1 + f.p10, hi = 1 + f.p90;
      n++;
      if (truth >= lo && truth <= hi) { inBand++; cin++; }
      if (truth >= lo) { safe++; csafe++; }
    }
    console.log(`[storm] ${id.padEnd(8)} inBand=${cin}/40 safe=${csafe}/40`);
  }
  console.log(`[storm] coverage=${(inBand / n).toFixed(3)} safety=${(safe / n).toFixed(3)} n=${n}`);
  expect(inBand / n).toBeGreaterThanOrEqual(0.68);
  expect(safe / n).toBeGreaterThanOrEqual(0.82);
}, 300000);
