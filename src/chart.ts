import type { Reading } from './engine/infer';
import type { Series } from './engine/model';

export interface ChartData {
  tMax: number; now: number; unitF: boolean;
  readings: Reading[];
  band?: { t: number[]; lo: number[]; mid: number[]; hi: number[] };  // absolute hours
  truth?: { t: number[]; T: number[] };
  outdoor: Series; tiers: number[]; pipe: number;
}

const W = 760, H = 310, OH = 90, L = 44, R = 16, T = 24, B = 24;
const f = (c: number, F: boolean) => (F ? c * 1.8 + 32 : c);
const path = (pts: [number, number][]) => pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join('');

export function drawChart(el: HTMLElement, d: ChartData) {
  const x = (t: number) => L + (t / d.tMax) * (W - L - R);
  const yMin = 4, yMax = 24, y = (c: number) => T + (1 - (c - yMin) / (yMax - yMin)) * (H - T - B);
  const step = d.tMax > 48 ? 12 : 6, u = d.unitF ? '°F' : '°C';
  const s: string[] = [`<svg viewBox="0 0 ${W} ${H + OH}" role="img" aria-label="Indoor temperature since the power went out, with the predicted range"><defs><clipPath id="plot"><rect x="${L}" y="${T}" width="${W - L - R}" height="${H - T - B}"/></clipPath></defs>`];

  // ticks on round numbers of the unit shown
  const dStep = d.unitF ? 5 : 2, toC = (v: number) => (d.unitF ? (v - 32) / 1.8 : v);
  for (let v = Math.ceil(f(yMin, d.unitF) / dStep) * dStep; v <= f(yMax, d.unitF); v += dStep) s.push(`<line x1="${L}" x2="${W - R}" y1="${y(toC(v))}" y2="${y(toC(v))}" stroke="#dbe3ea"/><text x="${L - 8}" y="${y(toC(v)) + 4}" text-anchor="end">${v}</text>`);
  for (let t = 0; t <= d.tMax; t += step) s.push(`<text x="${x(t)}" y="${H - 6}" text-anchor="middle">${t} h</text>`);
  s.push(`<text x="${L}" y="${T - 10}">Inside, ${u}</text>`);
  for (const c of d.tiers) s.push(`<line x1="${L}" x2="${W - R}" y1="${y(c)}" y2="${y(c)}" stroke="#ab1f5c" stroke-dasharray="5 5" stroke-width="1.2"/><text x="${W - R}" y="${y(c) - 5}" text-anchor="end" style="fill:#ab1f5c">${f(c, d.unitF).toFixed(0)}${u}</text>`);

  s.push('<g clip-path="url(#plot)">');
  if (d.band) {
    const b = d.band, up = b.t.map((t, i) => [x(t), y(b.hi[i])] as [number, number]), lo = b.t.map((t, i) => [x(t), y(b.lo[i])] as [number, number]).reverse();
    s.push(`<path d="${path([...up, ...lo])}Z" fill="#f9a03f" fill-opacity="0.28"/>`);
    s.push(`<path d="${path(b.t.map((t, i) => [x(t), y(b.mid[i])]))}" fill="none" stroke="#f2542d" stroke-width="2.5"/>`);
  }
  for (const r of d.readings) s.push(`<circle cx="${x(r.t)}" cy="${y(r.T)}" r="3" fill="#1b2733"/>`);
  if (d.truth) s.push(`<path d="${path(d.truth.t.filter((t) => t <= d.tMax).map((t, i) => [x(t), y(d.truth!.T[i])]))}" fill="none" stroke="#ab1f5c" stroke-width="2.5" stroke-dasharray="6 4"/>`);
  s.push('</g>');
  s.push(`<line x1="${x(d.now)}" x2="${x(d.now)}" y1="${T}" y2="${H - B}" stroke="#1b2733" stroke-width="1.5"/>`);

  // outdoor strip
  const oT = H + 14, oB = H + OH - 8, ov = d.outdoor.t.map((t, i) => [t, d.outdoor.v[i]] as const).filter(([t]) => t >= 0 && t <= d.tMax);
  if (ov.length > 1) {
    const lo = Math.min(...ov.map((p) => p[1]), d.pipe) - 1, hi = Math.max(...ov.map((p) => p[1]), d.pipe) + 1, oy = (c: number) => oB - ((c - lo) / (hi - lo)) * (oB - oT);
    s.push(`<text x="${L}" y="${oT - 2}">Outdoor</text>`);
    s.push(`<line x1="${L}" x2="${W - R}" y1="${oy(d.pipe)}" y2="${oy(d.pipe)}" stroke="#2b0f54" stroke-dasharray="3 4"/><text x="${W - R}" y="${oy(d.pipe) - 4}" text-anchor="end" style="fill:#2b0f54">pipes at risk ${d.unitF ? '20°F' : '−6.7°C'}</text>`);
    s.push(`<path d="${path(ov.map(([t, c]) => [x(t), oy(c)]))}" fill="none" stroke="#4a5866" stroke-width="1.5"/>`);
    s.push(`<text x="${L - 8}" y="${oy(hi - 1) + 4}" text-anchor="end">${f(hi - 1, d.unitF).toFixed(0)}</text><text x="${L - 8}" y="${oy(lo + 1) + 4}" text-anchor="end">${f(lo + 1, d.unitF).toFixed(0)}</text>`);
  }
  s.push('</svg>');
  el.innerHTML = s.join('');
}
