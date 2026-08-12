# Handy Golf — Putting Suite

Five putting practice games with strokes gained analysis, a skill index and a
cross-game dashboard.

## Games

| Game | Format | Measures |
|---|---|---|
| Putting Ladder | 3→15 ft, Easy / Hard, 20 putts | Pressure, speed control |
| Spiral Roll | One putt each 3→10 ft | Make rate across distances |
| Circle Drill | 8 balls at one distance (3–10 ft) | Make rate at a single distance |
| Crosshairs | 4 balls × 4 distances, 3 tiers | Where make rate falls off |
| Gate Drill | 10 putts through a 4.5/5/6 cm gate | Start line only — no strokes gained |

## Running it

```
npm install
npm run dev      # local dev server
npm run build    # production build into dist/
```

## Data model

Every hole-out game emits identical putt records:

```js
{ game, station /* ft */, outcome, holed /* bool */, finish /* ft */ }
```

The dashboard and skill index work off that one shape, so a new game plugs in
without changing anything downstream. The Gate Drill deliberately does NOT
emit this shape — it has no hole, so it is stored separately and excluded from
the make-rate fit.

## Metrics

- **Points** (0–1000) — game currency, weighted by distance where a round
  mixes distances.
- **Skill index** — best-fit handicap by maximum likelihood on made/missed
  putts. Likelihood rather than an average, because attempts per distance are
  very uneven.
- **Strokes gained** — vs Broadie's ShotLink tour expected-putts baseline,
  reported per 30 putts so it doesn't drift as volume grows.

## Known soft data

The tour baseline is published. The amateur make rates by handicap, the ladder
gate rates, and the gate-drill start-line spreads are estimates and should be
recalibrated against real user data before this is treated as authoritative.

## Storage

Sessions and preferences persist to `localStorage` under `handygolf.putting.v1`.
Per-browser, per-device — no sync. Swap `loadState` / `saveState` in
`src/HandyGolfPutting.jsx` for API calls when a backend exists.
