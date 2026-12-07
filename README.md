# EMBER

**Your phone has a battery. So does your home.**

**Live demo: https://bugeon151.github.io/ember/** (works offline after the first visit)

When a winter storm cuts the power, the heat stored in your walls starts draining. EMBER learns how fast *your* home loses it from a few thermometer readings and tells you how long you have before it gets unsafe, with an honest range instead of a guess.

![EMBER replaying Winter Storm Uri in Austin, TX](docs/screenshot.png)

## Why

In the February 2021 Texas winter storm, 246 people died. 158 of those deaths (64%) were hypothermia, and 19 were carbon monoxide poisoning ([Texas DSHS](https://www.dshs.texas.gov/sites/default/files/news/updates/SMOC_FebWinterStorm_MortalitySurvReport_12-30-21.pdf)). Most people sitting in a cooling home have no way to know whether they have 3 hours or 30.

## What it does

- **Notices the outage.** In a supported browser, EMBER can tell when your device stops charging, the same idea the GridWatch research project used to map blackouts with phones. A button works everywhere.
- **Learns your home.** Every reading updates a Bayesian estimate over about 34,000 candidate homes. The first hour of cooling is enough to narrow the answer a lot.
- **Shows a warmth battery and a countdown** to three health thresholds: 18 °C (WHO / UK minimum), 16 °C and 12 °C (UK Cold Weather Plan).
- **Replays real storms.** Winter Storm Uri (Austin, 2021) and the Buffalo blizzard (2022) use real hourly weather, bundled with the app.
- **Ranks who to check on first** for responders, by the earliest plausible time each home gets dangerous.
- **Works offline.** In a real outage the Wi-Fi router is down too, so the whole app and its data are cached on the device.

## How it works

A home is modelled as two parts: the air, and the heavy stuff that stores heat (walls, floors, furniture).

```
mass:  dM/dt = (T_out − M) / τ
air:   T = (1 − κ)·M + κ·T_out + D·exp(−t/τ_f)
```

`τ` is the home's time constant, `κ` how strongly the air is tied to outdoors, `D` the quick change right after the heat stops (positive for forced air, negative for a warm floor). For each grid point of (τ, κ, τ_f, noise σ) the model is linear in the start temperature and `D`, so those are integrated out exactly. The forecast band is the 10–90% range of 400 simulated futures driven by the outdoor forecast.

Priors come from measurements: most North American homes have a winter time constant of 15–55 h ([John et al., IBPC 2018](https://surface.syr.edu/ibpc/2018/posters/17), 10,000+ homes), and a high-performance home measured by NIST has 104 h ([NIST TN 1891](https://nvlpubs.nist.gov/nistpubs/TechnicalNotes/NIST.TN.1891.pdf)).

## How we checked it

`npm test` runs 13 tests, including three experiments. Pass criteria were fixed before running.

| Experiment | Result | Required |
|---|---|---|
| 90% interval for τ on 300 simulated one-part homes | 88.7% coverage | — |
| 80% band on 240 two-part homes (full ODE, the model only approximates it) | 84.2% coverage | ≥ 72% |
| Early edge of the band before the real danger, same 240 homes | 90.0% | ≥ 85% |
| Median predicted / true time to danger | 1.03 | — |
| Real Uri + Buffalo weather, 80 homes, 1 hour of readings | 86.3% coverage, 90.0% early edge | ≥ 68%, ≥ 82% |

## Run it

```bash
npm ci
npm run dev     # local server
npm test        # model tests and experiments
npm run build   # static site in dist/
```

## Limits

- Thresholds are for the general population; evidence for exact cut-offs is limited, and vulnerable people should act earlier.
- One thermometer describes one room. Keep it away from heaters, windows and people.
- Simulated homes in replays and the responder list use measured time constants but an illustrative air/mass split.
- EMBER gives estimates, not medical advice.

## Data and credits

Weather: [Open-Meteo](https://open-meteo.com/) (CC BY 4.0). Thresholds: [WHO Housing and Health Guidelines](https://www.ncbi.nlm.nih.gov/books/NBK535294/), [PHE Cold Weather Plan](https://derbyshire.gov.uk/site-elements/documents/pdf/social-health/health-and-wellbeing/your-health/cold-weather-plan-making-the-case.pdf). Pipe alert: University of Illinois Building Research Council, 20 °F. Outage detection idea: [GridWatch](https://lab11.eecs.berkeley.edu/projects/gridwatch/index.html). Concept of hours of safety: [RMI](https://rmi.org/insight/hours-of-safety-in-cold-weather). Font: Archivo (SIL OFL).

MIT License.
