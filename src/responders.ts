import type { Series } from './engine/model';
import { fnOf, warmthLevel } from './engine/model';
import { mulberry32, type Forecast, type Reading } from './engine/infer';
import { virtualHouse, thermometer } from './sim';
import { HOUSES } from './data';
import type { Job } from './worker';

// A simulated, opt-in neighborhood. Households are fictional. Their time constants are drawn log-uniformly from the
// 15–55 h range that most homes fall in (John et al., IBPC 2018); the estimator itself still uses the wider prior.
const HOMES = [
  ['Two adults, one on a home oxygen machine', true], ['Lives alone, age 84', true], ['Family with a newborn', true],
  ['Three students', false], ['Lives alone, age 67', true], ['Family of four', false], ['Couple in their 30s', false],
  ['Adult with a heart condition', true], ['Couple in their 70s', true], ['Shared house, five adults', false],
  ['Single parent, two kids', false], ['Lives alone, age 45', false],
] as const;

export function initResponders(el: HTMLElement, ctx: () => { series?: Series; t: number; startMs: number; tz: string; live: boolean }) {
  el.hidden = false;
  el.innerHTML = `<h2>Who to check on first</h2>
    <p>Twelve simulated homes in the same storm share their readings. EMBER ranks them by the earliest plausible time each one gets dangerous: 12 °C for most homes, 16 °C for older people, babies, and anyone on powered medical equipment.</p>
    <button id="q-build" class="primary small">Build the check-on list</button> <span class="hint" id="q-status">Run a storm above first.</span>
    <div id="q-table"></div>`;
  const btn = el.querySelector<HTMLButtonElement>('#q-build')!, status = el.querySelector<HTMLElement>('#q-status')!, table = el.querySelector<HTMLElement>('#q-table')!;
  const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });

  btn.addEventListener('click', async () => {
    const c = ctx();
    if (!c.series) { status.textContent = 'Run a storm above first: the list needs its weather.'; return; }
    btn.disabled = true;
    const tObs = Math.max(1, Math.min(c.t, 12)), tout = fnOf(c.series), rnd = mulberry32(2021), prior = HOUSES[0].prior!;
    const rows: { who: string; vul: boolean; tau: number; Tnow: number; key: number; f: Forecast }[] = [];
    for (let i = 0; i < HOMES.length; i++) {
      status.textContent = `Estimating home ${i + 1} of ${HOMES.length}…`;
      const tau = 15 * Math.exp(rnd() * Math.log(55 / 15));
      const house = virtualHouse(tau, tout, tObs + 1, 20 + rnd() * 2), therm = thermometer(100 + i), readings: Reading[] = [];
      for (let t = 0; t <= tObs + 1e-9; t += 0.25) readings.push({ t, T: therm(house.at(t)) });
      const job: Job = { id: i, readings, series: c.series, prior, tNow: tObs, horizon: 96, thrs: [16, 12] };
      const f = await new Promise<Forecast>((ok) => { w.onmessage = (e) => ok(e.data.f); w.postMessage(job); });
      const vul = HOMES[i][1];
      rows.push({ who: HOMES[i][0], vul, tau, Tnow: f.Tnow, key: (vul ? f.hits[0] : f.hits[1]).p10, f });
    }
    rows.sort((a, b) => a.key - b.key);
    last = { rows, tObs, c };
    draw();
    status.textContent = `Based on ${tObs < 1.05 ? '1 hour' : tObs.toFixed(0) + ' hours'} of readings from each home.`;
    btn.disabled = false;
  });

  let last: { rows: { who: string; vul: boolean; tau: number; Tnow: number; key: number; f: Forecast }[]; tObs: number; c: ReturnType<typeof ctx> } | null = null, unitF = false;
  window.addEventListener('ember:units', (e) => { unitF = (e as CustomEvent<boolean>).detail; draw(); });
  const deg = (c: number) => (unitF ? `${(c * 1.8 + 32).toFixed(0)} °F` : `${c.toFixed(c % 1 ? 1 : 0)} °C`);
  function draw() {
    if (!last) return;
    const { rows, tObs, c } = last;
    const fmt = (h: number) => (!isFinite(h) ? 'over 4 days' : h < 1 ? `${Math.max(1, Math.round(h * 60))} min` : `${h.toFixed(1)} h`);
    const clock = (h: number) => (c.live ? '' : ' · ' + new Intl.DateTimeFormat('en-US', { timeZone: c.tz, hour: 'numeric', minute: '2-digit' }).format(c.startMs + (tObs + h) * 3.6e6));
    table.innerHTML = `<table class="queue"><thead><tr><th>Order</th><th>Household</th><th>Inside now</th><th>Warmth left</th><th>Gets dangerous as early as</th></tr></thead><tbody>${rows.map((r, i) => {
      const lvl = warmthLevel(r.Tnow, 21, 12);
      return `<tr><td>${i + 1}</td><td>${r.who}</td><td>${deg(r.Tnow)}</td><td><div class="bar"><i style="width:${(lvl * 100).toFixed(0)}%;background:${lvl > 0.5 ? '#f9a03f' : lvl > 0.25 ? '#f2542d' : '#ab1f5c'}"></i></div></td><td>${r.key === 0 ? 'Now' : 'in ' + fmt(r.key) + clock(r.key)} <small>(${deg(r.vul ? 16 : 12)})</small></td></tr>`;
    }).join('')}</tbody></table>`;
  }
}
