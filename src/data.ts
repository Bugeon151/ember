import type { Prior } from './engine/infer';

export interface House { id: string; label: string; prior?: Prior; tauTrue: number; note: string; src?: string }

// Lognormal priors on the slow time constant tau [h].
// "Typical": winter tau of >10,000 North American homes is mostly 15–55 h (John et al., IBPC 2018).
//   Read conservatively as the central 50% → median √(15·55) ≈ 28.7 h, sd = ln(55/15)/(2·0.6745) ≈ 0.96.
// "High-performance": NIST Net-Zero Energy Residential Test Facility, tau_e = 104 h from a night decay test
//   (NIST TN 1891). One house, so the spread (sd 0.5) is our assumption.
export const HOUSES: House[] = [
  { id: 'typical', label: 'Typical home', prior: { mu: Math.log(28.7), sd: 0.963 }, tauTrue: 28.7,
    note: 'Most North American homes lose heat with a time constant of 15–55 h in winter.',
    src: 'https://surface.syr.edu/ibpc/2018/posters/17' },
  { id: 'efficient', label: 'High-performance home', prior: { mu: Math.log(104), sd: 0.5 }, tauTrue: 104,
    note: 'A net-zero energy test house measured by NIST: time constant 104 h.',
    src: 'https://nvlpubs.nist.gov/nistpubs/TechnicalNotes/NIST.TN.1891.pdf' },
  { id: 'unknown', label: "I don't know", tauTrue: 28.7,
    note: 'Flat prior from 1 h to 1000 h — your readings decide everything.' },
];

export interface Tier { T: number; label: string; detail: string; act: string }
// PHE Cold Weather Plan for England (Making the Case, Table 1.1); WHO Housing & Health Guidelines 2018 (18 °C).
export const TIERS: Tier[] = [
  { T: 18, label: 'Below 18 °C', detail: 'WHO / UK minimum for a healthy home', act: 'Add layers. Babies and older people feel it first.' },
  { T: 16, label: 'Below 16 °C', detail: 'may weaken resistance to respiratory disease', act: 'Gather everyone in one small room and close the door.' },
  { T: 12, label: 'Below 12 °C', detail: 'may raise blood pressure and cardiovascular risk', act: 'Leave for a warming center or a warm home.' },
];
export const EMPTY_AT = 12;            // warmth battery 0 %
export const PIPE_ALERT_C = -6.7;      // 20 °F outdoor alert threshold for uninsulated pipes (Univ. Illinois BRC)

export interface Scenario { id: string; label: string; place: string; lat: number; lon: number; startUtc?: string; days?: [string, string] }
export const SCENARIOS: Scenario[] = [
  { id: 'uri', label: 'Winter Storm Uri', place: 'Austin, TX · Feb 15, 2021, 2 AM', lat: 30.27, lon: -97.74, startUtc: '2021-02-15T08:00', days: ['2021-02-14', '2021-02-21'] },
  { id: 'buffalo', label: 'Buffalo Blizzard', place: 'Buffalo, NY · Dec 24, 2022, midnight', lat: 42.89, lon: -78.88, startUtc: '2022-12-24T05:00', days: ['2022-12-23', '2022-12-30'] },
  { id: 'live', label: 'My location', place: 'Live forecast · outage starts now', lat: NaN, lon: NaN },
];

export const SOURCES = [
  ['Texas DSHS: Feb 2021 winter storm mortality report', 'https://www.dshs.texas.gov/sites/default/files/news/updates/SMOC_FebWinterStorm_MortalitySurvReport_12-30-21.pdf'],
  ['WHO Housing and Health Guidelines (2018): 18 °C', 'https://www.ncbi.nlm.nih.gov/books/NBK535294/'],
  ['PHE Cold Weather Plan: temperature effects table', 'https://derbyshire.gov.uk/site-elements/documents/pdf/social-health/health-and-wellbeing/your-health/cold-weather-plan-making-the-case.pdf'],
  ['John et al. (IBPC 2018): time constants of 10,000+ homes', 'https://surface.syr.edu/ibpc/2018/posters/17'],
  ['NIST TN 1891: learning a house time constant from one night', 'https://nvlpubs.nist.gov/nistpubs/TechnicalNotes/NIST.TN.1891.pdf'],
  ['Klugman et al. (HotMobile 2014): GridWatch, outage detection from charging state', 'https://lab11.eecs.berkeley.edu/projects/gridwatch/index.html'],
  ['RMI: Hours of Safety in Cold Weather', 'https://rmi.org/insight/hours-of-safety-in-cold-weather'],
  ['Univ. Illinois Building Research Council: 20 °F pipe-freeze alert', 'https://multco.us/file/46297/download'],
  ['Weather data: Open-Meteo (CC BY 4.0)', 'https://open-meteo.com/'],
] as const;
