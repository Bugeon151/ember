import '@fontsource-variable/archivo/wdth.css';
import './style.css';
import { HOUSES, TIERS, EMPTY_AT, PIPE_ALERT_C, SCENARIOS, SOURCES, type House, type Scenario } from './data';
import { fnOf, warmthLevel, type Series } from './engine/model';
import type { Forecast, Reading } from './engine/infer';
import { loadWeather, type Weather } from './weather';
import { virtualHouse, thermometer } from './sim';
import { drawChart } from './chart';
import { initResponders } from './responders';
import type { Job } from './worker';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const THRS = TIERS.map((t) => t.T);
type Result = { id: number; tNow: number; f: Forecast; sigma: number; mismatch: boolean; kappa: number; n: number };

const S = {
  sc: SCENARIOS[0] as Scenario, house: HOUSES[0] as House, unitF: false,
  phase: 'idle' as 'idle' | 'loading' | 'running' | 'paused' | 'done',
  startMs: 0, tz: 'America/Chicago', w: null as Weather | null,
  t: 0, speed: 1, nextReading: 0, endAt: 72, tMax: 48,
  readings: [] as Reading[], truth: null as ReturnType<typeof virtualHouse> | null, therm: thermometer(42),
  res: null as Result | null, check: null as { tNow: number; f: Forecast } | null,
  jobId: 0, busy: false, pending: false, last: 0,
};

const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
worker.onmessage = (e: MessageEvent<Result>) => {
  S.busy = false;
  if (e.data.id !== S.jobId) return;
  S.res = e.data;
  if (!S.check && S.truth && e.data.tNow >= 1) S.check = { tNow: e.data.tNow, f: e.data.f };
  render();
  if (S.pending) { S.pending = false; infer(); }
};

function infer() {
  if (!S.w || !S.readings.length) return;
  if (S.busy) { S.pending = true; return; }
  S.busy = true;
  const job: Job = { id: ++S.jobId, readings: S.readings.slice(), series: S.w.series, prior: S.house.prior, tNow: S.t, horizon: 96, thrs: THRS };
  worker.postMessage(job);
}

// ---------- live session persistence (survives sleep and reloads) ----------
const KEY = 'ember:live-session';
const saveLive = (lat: number, lon: number) => { try { localStorage.setItem(KEY, JSON.stringify({ startMs: S.startMs, lat, lon, house: S.house.id, readings: S.readings })); } catch { /* private mode */ } };
const loadLive = () => { try { const v = JSON.parse(localStorage.getItem(KEY) ?? 'null'); return v && Date.now() - v.startMs < 4 * 864e5 ? v as { startMs: number; lat: number; lon: number; house: string; readings: Reading[] } : null; } catch { return null; } };
const clearLive = () => { try { localStorage.removeItem(KEY); } catch { /* ignore */ } };
let liveLoc: [number, number] = [NaN, NaN], liveTimer = 0;

// ---------- formatting ----------
const fmtT = (c: number) => (S.unitF ? `${(c * 1.8 + 32).toFixed(1)} °F` : `${c.toFixed(1)} °C`);
const fmtH = (h: number) => (!isFinite(h) ? 'over 4 days' : h < 1 ? `${Math.max(1, Math.round(h * 60))} min` : h < 48 ? `${h.toFixed(h < 10 ? 1 : 0)} h` : `${(h / 24).toFixed(1)} days`);
const clockAt = (h: number) => new Intl.DateTimeFormat('en-US', { timeZone: S.tz, weekday: 'short', hour: 'numeric', minute: '2-digit' }).format(S.startMs + h * 3.6e6);
const tierLabel = (c: number) => (S.unitF ? `Below ${(c * 1.8 + 32).toFixed(0)} °F` : `Below ${c} °C`);

// ironbow: thermal-camera palette, cold → hot
const IRON = ['#2b0f54', '#ab1f5c', '#f2542d', '#f9a03f', '#ffe66d'];
function iron(x: number) {
  const p = Math.min(0.999, Math.max(0, x)) * (IRON.length - 1), i = Math.floor(p), k = p - i;
  const a = IRON[i].match(/\w\w/g)!.map((h) => parseInt(h, 16)), b = IRON[i + 1].match(/\w\w/g)!.map((h) => parseInt(h, 16));
  return `rgb(${a.map((v, j) => Math.round(v + (b[j] - v) * k)).join(',')})`;
}

function drawBattery(level: number) {
  const h = 176 * level, c = iron(level);
  $('battery').innerHTML = `<rect x="40" y="2" width="40" height="14" rx="3" fill="#1b2733"/><rect x="6" y="16" width="108" height="200" rx="12" fill="none" stroke="#1b2733" stroke-width="6"/><rect x="18" y="${28 + 176 - h}" width="84" height="${h}" rx="4" fill="${c}"/>`;
  document.documentElement.style.setProperty('--warmth', String(level));
  document.documentElement.style.setProperty('--heat', c);
}

// ---------- render ----------
function render() {
  const r = S.res, f = r?.f, started = S.phase !== 'idle' && S.readings.length > 0;
  const Tstart = S.readings[0]?.T ?? 21, Tnow = f ? f.Tnow : S.readings[S.readings.length - 1]?.T ?? Tstart;
  const level = started ? warmthLevel(Tnow, Tstart, EMPTY_AT) : 1;
  drawBattery(level);
  $('pct').textContent = String(Math.round(level * 100));
  $('now-temp').textContent = !started ? (S.phase === 'loading' ? 'Loading the weather…' : 'Waiting for the power to go out') : `Inside now: about ${fmtT(Tnow)}`;
  $('clock').textContent = started ? `Power out for ${fmtH(S.t)}. ${S.sc.id === 'live' ? '' : `Simulated clock: ${clockAt(S.t)}`}` : '';

  const lag = r ? S.t - r.tNow : 0;
  $('tiers').innerHTML = TIERS.map((tier, i) => {
    const h0 = f?.hits[i], h = h0 && { p10: Math.max(0, h0.p10 - lag), p50: Math.max(0, h0.p50 - lag), p90: Math.max(0, h0.p90 - lag) };
    if (!started || !h) return `<li><span class="t">${tierLabel(tier.T)}<small>${tier.detail}</small></span><span class="when">–</span></li>`;
    if (Tnow <= tier.T || h.p50 === 0) return `<li class="past"><span class="t">${tierLabel(tier.T)}<small>${tier.detail}</small></span><span class="when">Now<small>${tier.act}</small></span></li>`;
    const range = isFinite(h.p90) ? `likely between ${fmtH(h.p10)} and ${fmtH(h.p90)}` : `not before ${fmtH(h.p10)}, could take much longer`;
    const at = isFinite(h.p50) && S.sc.id !== 'live' ? `, around ${clockAt(S.t + h.p50)}` : '';
    return `<li><span class="t">${tierLabel(tier.T)}<small>${tier.detail}</small></span><span class="when">in ${fmtH(h.p50)}<small>${range}${at}</small></span></li>`;
  }).join('');

  // pipe alert from the outdoor series
  const pipe = $('pipe');
  if (started && S.w) {
    const s = S.w.series, i = s.t.findIndex((t, j) => t >= S.t && s.v[j] <= PIPE_ALERT_C);
    pipe.hidden = i < 0;
    if (i >= 0) pipe.textContent = (s.t[i] - S.t < 1 ? 'Outdoor is below 20 °F (−6.7 °C).' : `Outdoor drops below 20 °F (−6.7 °C) in ${fmtH(s.t[i] - S.t)}.`) + ' Pipes in unheated spaces can freeze: open cabinet doors and let taps drip.';
  } else pipe.hidden = true;
  $('mismatch').hidden = !r?.mismatch;

  if (S.w) drawChart($('chart'), {
    tMax: S.tMax, now: S.t, unitF: S.unitF, readings: S.readings,
    band: f && r ? { t: f.band.t.map((x) => x + r.tNow), lo: f.band.lo, mid: f.band.mid, hi: f.band.hi } : undefined,
    truth: S.truth && ($('reveal') as HTMLInputElement).checked ? { t: S.truth.t.filter((x) => x <= S.t), T: S.truth.T } : undefined,
    outdoor: S.w.series, tiers: THRS, pipe: PIPE_ALERT_C,
  });
  else drawChart($('chart'), { tMax: 48, now: 0, unitF: S.unitF, readings: [], outdoor: { t: [], v: [] }, tiers: THRS, pipe: PIPE_ALERT_C });

  if (f && r) $('live-params').textContent = `Right now: time constant τ between ${f.tauQ.p10.toFixed(0)} and ${f.tauQ.p90.toFixed(0)} h (median ${f.tauQ.p50.toFixed(0)} h), air leak share κ ≈ ${r.kappa.toFixed(2)}, thermometer noise ≈ ${r.sigma} °C, ${S.readings.length} readings, ${r.n.toLocaleString('en-US')} homes weighed.`;
  renderVerdict();
  const at = ($('at-time') as HTMLInputElement).value;
  if (at && f && r && S.sc.id === 'live') {
    const [hh, mm] = at.split(':').map(Number), d = new Date(); d.setHours(hh, mm, 0, 0);
    if (d.getTime() < S.startMs + S.t * 3.6e6) d.setDate(d.getDate() + 1);
    const h = (d.getTime() - S.startMs) / 3.6e6 - r.tNow, i = Math.round(h / (f.band.t[1] - f.band.t[0]));
    $('at-out').textContent = i >= 0 && i < f.band.t.length ? `${at}: ${fmtT(f.band.lo[i])} to ${fmtT(f.band.hi[i])}, most likely ${fmtT(f.band.mid[i])}` : `${at} is outside the forecast window`;
  } else $('at-out').textContent = '';
}

function renderVerdict() {
  const v = $('verdict');
  if (!S.truth || !S.check || S.phase !== 'done') { v.hidden = true; return; }
  const i = S.truth.T.findIndex((T) => T <= EMPTY_AT), real = i >= 0 ? S.truth.t[i] : Infinity, h = S.check.f.hits[THRS.indexOf(EMPTY_AT)];
  const lo = S.check.tNow + h.p10, hi = S.check.tNow + h.p90, ok = real >= lo && real <= hi;
  v.hidden = false;
  const lbl = S.unitF ? `${(EMPTY_AT * 1.8 + 32).toFixed(0)} °F` : `${EMPTY_AT} °C`;
  v.innerHTML = `After ${fmtH(S.check.tNow)} of readings, EMBER said this home would fall below ${lbl} between hour ${lo.toFixed(1)} and hour ${isFinite(hi) ? hi.toFixed(1) : '96+'}. ` +
    (isFinite(real) ? `It actually got there at hour ${real.toFixed(1)}. ${ok ? 'Inside the range.' : 'Outside the range — the 80% band misses about 1 time in 5.'}` : 'It never got that cold within the replay.');
}

// ---------- flow ----------
function setChips() {
  $('scenarios').innerHTML = SCENARIOS.map((s) => `<button class="chip" data-sc="${s.id}" aria-pressed="${s.id === S.sc.id}" ${S.phase !== 'idle' ? 'disabled' : ''}>${s.label}<small>${s.place}</small></button>`).join('');
  $('houses').innerHTML = HOUSES.map((h) => `<button class="chip" data-house="${h.id}" aria-pressed="${h.id === S.house.id}" ${S.phase !== 'idle' ? 'disabled' : ''}>${h.label}</button>`).join('');
  $('house-note').innerHTML = S.house.note + (S.house.src ? ` <a href="${S.house.src}" target="_blank" rel="noopener">Source</a>` : '');
}

async function locate(): Promise<[number, number]> {
  return new Promise((ok) => {
    if (!navigator.geolocation) return ok([NaN, NaN]);
    navigator.geolocation.getCurrentPosition((p) => ok([+p.coords.latitude.toFixed(1), +p.coords.longitude.toFixed(1)]), () => ok([NaN, NaN]), { timeout: 8000 });
  });
}

async function cutPower(by: 'button' | 'charger' | 'resume') {
  if (S.phase !== 'idle') return;
  const saved = by === 'resume' ? loadLive() : null;
  S.phase = 'loading'; setChips(); ($('cut') as HTMLButtonElement).disabled = true; render();
  const live = S.sc.id === 'live';
  let lat = S.sc.lat, lon = S.sc.lon;
  if (live) {
    [lat, lon] = saved ? [saved.lat, saved.lon] : await locate();
    if (isNaN(lat)) { lat = 30.3; lon = -97.7; $('charger-hint').textContent = 'Location is blocked, so EMBER is using the Austin, TX forecast.'; }
    S.startMs = saved ? saved.startMs : Date.now(); S.tz = Intl.DateTimeFormat().resolvedOptions().timeZone; liveLoc = [lat, lon];
  } else {
    S.startMs = Date.parse(S.sc.startUtc + 'Z'); S.tz = S.sc.id === 'uri' ? 'America/Chicago' : 'America/New_York';
  }
  S.w = await loadWeather(S.sc, lat, lon, S.startMs);
  if (S.w.source === 'synthetic') $('charger-hint').textContent = "Couldn't reach the weather service, so this run uses a made-up cold snap.";
  else if (by === 'charger') $('charger-hint').textContent = 'Charger unplugged: EMBER treated it as a power cut.';
  S.t = 0; S.readings = []; S.res = null; S.check = null;
  $('co').hidden = false;
  $('instrument').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  if (live) {
    S.truth = null; S.phase = 'running';
    if (saved) { S.readings = saved.readings; if (saved.readings.length) $('charger-hint').textContent = `Picked up the outage that started ${new Date(S.startMs).toLocaleString()}.`; }
    const clock = () => { S.t = (Date.now() - S.startMs) / 3.6e6; S.tMax = Math.max(24, Math.ceil((S.t + 12) / 6) * 6); };
    clock(); saveLive(lat, lon); infer();
    $('reading-form').hidden = false; $('controls').hidden = true;
    ($('reading') as HTMLInputElement).focus();
    clearInterval(liveTimer); liveTimer = window.setInterval(() => { clock(); render(); infer(); }, 60000);
  } else {
    const tout = fnOf(S.w.series);
    S.truth = virtualHouse(S.house.tauTrue, tout, 96);
    const i = S.truth.T.findIndex((T) => T <= EMPTY_AT);
    S.endAt = i >= 0 ? Math.min(96, S.truth.t[i] + 6) : 72; S.tMax = Math.ceil(S.endAt / 12) * 12;
    S.nextReading = 0; S.phase = 'running'; $('controls').hidden = false; S.last = performance.now();
    requestAnimationFrame(tick);
  }
  setChips(); render();
}

function tick(now: number) {
  if (S.phase !== 'running' || !S.truth) return;
  const dt = Math.min(0.1, (now - S.last) / 1000); S.last = now;
  S.t = Math.min(S.endAt, S.t + dt * S.speed);
  let added = false;
  while (S.nextReading <= S.t) { S.readings.push({ t: S.nextReading, T: S.therm(S.truth.at(S.nextReading)) }); S.nextReading += 0.25; added = true; }
  if (added) infer();
  if (S.t >= S.endAt) { S.phase = 'done'; $('pause').textContent = 'Replay'; }
  render();
  if (S.phase === 'running') requestAnimationFrame(tick);
}

function reset() {
  S.phase = 'idle'; S.t = 0; S.readings = []; S.res = null; S.truth = null; S.check = null; S.w = null; S.jobId++;
  $('controls').hidden = true; $('reading-form').hidden = true; $('co').hidden = true; ($('cut') as HTMLButtonElement).disabled = false; $('pause').textContent = 'Pause';
  setChips(); render();
}

// ---------- events ----------
document.addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest('button');
  if (!b || S.phase !== 'idle') return;
  if (b.dataset.sc) { S.sc = SCENARIOS.find((s) => s.id === b.dataset.sc)!; setChips(); }
  if (b.dataset.house) { S.house = HOUSES.find((h) => h.id === b.dataset.house)!; setChips(); }
});
$('cut').addEventListener('click', () => cutPower('button'));
$('reset').addEventListener('click', reset);
$('reveal').addEventListener('change', render);
$('speed').addEventListener('change', (e) => (S.speed = +(e.target as HTMLSelectElement).value));
$('pause').addEventListener('click', () => {
  if (S.phase === 'running') { S.phase = 'paused'; $('pause').textContent = 'Resume'; }
  else if (S.phase === 'paused') { S.phase = 'running'; $('pause').textContent = 'Pause'; S.last = performance.now(); requestAnimationFrame(tick); }
  else if (S.phase === 'done') { const sc = S.sc, h = S.house; reset(); S.sc = sc; S.house = h; cutPower('button'); }
});
$('units').addEventListener('click', () => {
  S.unitF = !S.unitF; $('units').textContent = S.unitF ? '°C' : '°F';
  document.querySelectorAll('.u').forEach((n) => (n.textContent = S.unitF ? '°F' : '°C'));
  render(); window.dispatchEvent(new CustomEvent('ember:units', { detail: S.unitF }));
});
$('reading-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const inp = $('reading') as HTMLInputElement, v = parseFloat(inp.value);
  if (!isFinite(v)) return;
  S.t = (Date.now() - S.startMs) / 3.6e6;
  S.readings.push({ t: S.t, T: S.unitF ? (v - 32) / 1.8 : v });
  inp.value = ''; saveLive(...liveLoc); infer(); render();
});
$('end-live').addEventListener('click', () => { clearLive(); clearInterval(liveTimer); reset(); });
$('at-time').addEventListener('input', render);

// Outage detection from the charger (GridWatch idea). Chromium-only API; the button always works.
(async () => {
  const nav = navigator as Navigator & { getBattery?: () => Promise<{ charging: boolean; addEventListener: (t: string, f: () => void) => void }> };
  if (!nav.getBattery) return;
  try {
    const b = await nav.getBattery();
    const hint = () => { if (S.phase === 'idle') $('charger-hint').textContent = b.charging ? 'Or unplug your charger. EMBER notices when charging stops, the way it would in a real outage.' : ''; };
    hint();
    b.addEventListener('chargingchange', () => { if (!b.charging && S.phase === 'idle') cutPower('charger'); else hint(); });
  } catch { /* blocked by permissions policy */ }
})();

$('sources').innerHTML = SOURCES.map(([t, u]) => `<li><a href="${u}" target="_blank" rel="noopener">${t}</a></li>`).join('');
setChips(); render();
if (loadLive()) { S.sc = SCENARIOS.find((x) => x.id === 'live')!; S.house = HOUSES.find((h) => h.id === loadLive()!.house) ?? S.house; cutPower('resume'); }
initResponders($('responders'), () => ({ series: S.w?.series as Series | undefined, t: S.t, startMs: S.startMs, tz: S.tz, live: S.sc.id === 'live' }));
