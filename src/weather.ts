import type { Series } from './engine/model';
import type { Scenario } from './data';

export interface Weather { series: Series; source: 'bundled' | 'archive' | 'forecast' | 'cache' | 'synthetic' }

const toHours = (iso: string, startMs: number) => (Date.parse(iso + 'Z') - startMs) / 3.6e6;

function store(key: string, val?: unknown) {
  try { if (val === undefined) return JSON.parse(localStorage.getItem(key) ?? 'null'); localStorage.setItem(key, JSON.stringify(val)); } catch { /* storage unavailable */ }
  return null;
}

/** Hourly 2 m temperature, as hours relative to the outage start. Falls back to cache, then a labelled synthetic cold snap. */
export async function loadWeather(sc: Scenario, lat: number, lon: number, startMs: number): Promise<Weather> {
  if (sc.days) {
    // Real storm data ships with the app (verified snapshot of the Open-Meteo archive), so replays never depend on the network.
    try {
      const d = await (await fetch(`./data/${sc.id}.json`)).json() as { start: string; temperature_2m: number[] };
      const t0 = (Date.parse(d.start + 'Z') - startMs) / 3.6e6;
      return { series: { t: d.temperature_2m.map((_, i) => t0 + i), v: d.temperature_2m }, source: 'bundled' };
    } catch { /* fall through to the API */ }
  }
  const q = `latitude=${lat.toFixed(2)}&longitude=${lon.toFixed(2)}&hourly=temperature_2m&timezone=GMT`;
  const url = sc.days
    ? `https://archive-api.open-meteo.com/v1/archive?${q}&start_date=${sc.days[0]}&end_date=${sc.days[1]}`
    : `https://api.open-meteo.com/v1/forecast?${q}&past_days=1&forecast_days=5`;
  let raw: { time: string[]; temperature_2m: (number | null)[] } | null = null, source: Weather['source'] = sc.days ? 'archive' : 'forecast';
  try {
    const r = await fetch(url);
    if (!r.ok) throw new Error(String(r.status));
    raw = (await r.json()).hourly;
    store('ember:' + (sc.days ? url : 'live'), raw);
  } catch {
    raw = store('ember:' + (sc.days ? url : 'live'));
    source = 'cache';
  }
  if (!raw) {
    const t = Array.from({ length: 24 * 7 }, (_, i) => i - 24);
    return { series: { t, v: t.map((h) => -8 - 4 * Math.cos((2 * Math.PI * (h + 4)) / 24)) }, source: 'synthetic' };
  }
  const t: number[] = [], v: number[] = [];
  raw.time.forEach((iso, i) => { const x = raw!.temperature_2m[i]; if (x != null) { t.push(toHours(iso, startMs)); v.push(x); } });
  return { series: { t, v }, source };
}
