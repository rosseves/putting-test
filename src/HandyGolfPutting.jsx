import React, { useState, useMemo, useEffect } from "react";

/**
 * HANDY GOLF — Putting suite prototype
 *
 *   Home ─┬─ Putting Ladder   (3→15 ft, Easy / Hard)
 *         ├─ Spiral Roll      (3→10 ft, one putt each, count the holes)
 *         └─ Dashboard        (all-time, across every game)
 *
 * Two global preferences live at app level and apply everywhere — the game
 * result screens and the dashboard read the same two values:
 *   level  : "basic" | "advanced"   — plain English vs strokes gained
 *   target : 0–28 | "tour"          — who you're comparing yourself against
 *
 * Both games emit identical putt records:
 *   { game, station (ft), outcome, holed (bool), finish (ft) }
 * so every reference panel and the dashboard work off one shape. A new mode
 * plugs in by emitting the same record — no downstream changes.
 *
 * Persistence: state only. Swap `sessions` for the localStorage shim on port.
 */

/* ============ tokens ============ */
const NAVY = "#1a2844";
const NAVY_DEEP = "#131f36";
const GREEN = "#1DB14F";
const RED = "#E4574C";
const AMBER = "#E8A33D";
const BLUE = "#1668B8";
const MUTED = "#7A8394";
const DIM = "#9AA4B8";

/* ============ baselines ============ */
/* PGA Tour expected putts by distance (Broadie / ShotLink) */
const E_TABLE = [
  [0.5, 1.0], [1, 1.001], [2, 1.02], [3, 1.05], [4, 1.13], [5, 1.23],
  [6, 1.34], [7, 1.42], [8, 1.5], [9, 1.56], [10, 1.61], [12, 1.7],
  [15, 1.78], [20, 1.87],
];
function expectedPutts(ft) {
  if (ft <= 0) return 0;
  if (ft <= E_TABLE[0][0]) return E_TABLE[0][1];
  for (let i = 1; i < E_TABLE.length; i++) {
    const [d1, e1] = E_TABLE[i], [d0, e0] = E_TABLE[i - 1];
    if (ft <= d1) return e0 + ((ft - d0) / (d1 - d0)) * (e1 - e0);
  }
  return E_TABLE[E_TABLE.length - 1][1];
}

/* Generic handicap interpolator over anchor rows */
function buildLevels(anchors, tourRow) {
  const keys = Object.keys(anchors).map(Number).sort((a, b) => a - b);
  const out = { tour: tourRow };
  for (let h = 0; h <= 28; h++) {
    let lo = keys[0], hi = keys[keys.length - 1];
    for (let i = 1; i < keys.length; i++) if (h <= keys[i]) { lo = keys[i - 1]; hi = keys[i]; break; }
    const t = hi === lo ? 0 : (h - lo) / (hi - lo);
    out[h] = anchors[lo].map((v, i) => v + t * (anchors[hi][i] - v));
  }
  return out;
}

/* Make % by distance and level. Tour row is published; amateur rows are
   approximations pending the same sourcing pass the chipping CSV got. */
const MAKE_DISTS = [3, 4, 5, 6, 7, 8, 9, 10, 12, 15];
const MAKE_TOUR = [0.96, 0.88, 0.80, 0.69, 0.62, 0.55, 0.50, 0.40, 0.32, 0.23];
const MAKE = buildLevels({
  0:  [0.93, 0.83, 0.72, 0.60, 0.52, 0.44, 0.38, 0.33, 0.27, 0.20],
  5:  [0.91, 0.80, 0.68, 0.55, 0.47, 0.39, 0.33, 0.29, 0.23, 0.17],
  10: [0.88, 0.76, 0.63, 0.50, 0.42, 0.35, 0.30, 0.26, 0.20, 0.15],
  15: [0.85, 0.72, 0.58, 0.45, 0.37, 0.31, 0.26, 0.22, 0.17, 0.13],
  20: [0.82, 0.68, 0.55, 0.42, 0.34, 0.28, 0.24, 0.20, 0.15, 0.12],
  25: [0.79, 0.64, 0.51, 0.39, 0.31, 0.26, 0.22, 0.18, 0.13, 0.10],
  28: [0.77, 0.62, 0.49, 0.37, 0.30, 0.25, 0.21, 0.17, 0.12, 0.09],
  32: [0.744, 0.594, 0.464, 0.344, 0.283, 0.233, 0.193, 0.153, 0.107, 0.077],
  36: [0.717, 0.567, 0.437, 0.317, 0.267, 0.217, 0.177, 0.137, 0.093, 0.063],
}, MAKE_TOUR);

/* After a typical miss a player is left with roughly this many expected putts.
   Blend of the tap-in and 3ft+ buckets — calibrated so a tour player's
   strokes gained comes out at zero, which is what the baseline demands. */
const MISS_FINISH_E = 1.078;

/* Strokes gained vs tour that a given level would average from this distance.
   Lets every comparison on screen use ONE reference point: your target. */
function sgBaseline(lvl, ft) {
  return expectedPutts(ft) - 1 - (1 - makeRate(lvl, ft)) * MISS_FINISH_E;
}

function makeRate(level, ft) {
  const row = MAKE[level];
  if (ft <= MAKE_DISTS[0]) return row[0];
  for (let i = 1; i < MAKE_DISTS.length; i++) {
    if (ft <= MAKE_DISTS[i]) {
      const t = (ft - MAKE_DISTS[i - 1]) / (MAKE_DISTS[i] - MAKE_DISTS[i - 1]);
      return row[i - 1] + t * (row[i] - row[i - 1]);
    }
  }
  return row[row.length - 1];
}

/* Ladder pass rates (make + gate) by rung and level */
const L_TOUR_PASS = [0.989, 0.896, 0.773, 0.633, 0.523];
const L_PASS = buildLevels({
  0:  [0.965, 0.760, 0.566, 0.453, 0.360],
  5:  [0.951, 0.712, 0.511, 0.399, 0.319],
  10: [0.930, 0.660, 0.468, 0.352, 0.278],
  15: [0.907, 0.604, 0.415, 0.303, 0.243],
  20: [0.883, 0.565, 0.377, 0.269, 0.217],
  25: [0.857, 0.524, 0.345, 0.234, 0.190],
  28: [0.842, 0.502, 0.327, 0.218, 0.177],
}, L_TOUR_PASS);

const INDEX_MAX = 36;
function skillIndex(putts) {
  if (putts.length < 8) return null;
  let bestH = 0, bestLL = -Infinity;
  for (let h = 0; h <= INDEX_MAX; h++) {
    let ll = 0;
    putts.forEach((p) => {
      const q = Math.min(0.995, Math.max(0.005, makeRate(h, p.station)));
      ll += p.holed ? Math.log(q) : Math.log(1 - q);
    });
    if (ll > bestLL) { bestLL = ll; bestH = h; }
  }
  return { handicap: bestH, provisional: putts.length < 40, n: putts.length, capped: bestH >= INDEX_MAX };
}

const BANDS = [
  { label: "3–4 ft", min: 0, max: 4.5 },
  { label: "5–6 ft", min: 4.5, max: 6.5 },
  { label: "7–9 ft", min: 6.5, max: 9.5 },
  { label: "10–12 ft", min: 9.5, max: 13 },
  { label: "15 ft", min: 13, max: 99 },
];
const sgOf = (p) => expectedPutts(p.station) - expectedPutts(p.finish) - 1;
const fmtSG = (v) => (v >= 0 ? "+" : "\u2212") + Math.abs(v).toFixed(2);
const levelLabel = (t) => (t === "tour" ? "tour player" : `${t} handicap`);
const levelShort = (t) => (t === "tour" ? "tour" : `${t} hcp`);

/* ============ shared UI ============ */
function Shell({ children }) {
  return (
    <div className="w-full min-h-screen flex justify-center" style={{ background: NAVY_DEEP }}>
      <div className="w-full" style={{ maxWidth: 430, background: NAVY }}>{children}</div>
    </div>
  );
}
function Header({ title, onBack }) {
  return (
    <div className="flex items-center px-4 py-4">
      <button onClick={onBack} className="text-white text-2xl w-8" style={{ visibility: onBack ? "visible" : "hidden" }}>‹</button>
      <div className="flex-1 text-center text-white font-bold text-base">{title}</div>
      <div className="w-8 h-8 rounded-full" style={{ background: `linear-gradient(135deg, ${GREEN}, ${BLUE})` }} />
    </div>
  );
}
function StatCard({ vals, labels, centerColor = GREEN }) {
  const cols = [[vals[0], labels[0], MUTED, "text-2xl"], [vals[1], labels[1], centerColor, "text-4xl"], [vals[2], labels[2], BLUE, "text-2xl"]];
  return (
    <div className="rounded-2xl bg-white px-4 py-3 flex" style={{ border: `1.5px solid ${GREEN}` }}>
      {cols.map(([v, lab, col, size], i) => (
        <div key={lab} className="flex-1 flex flex-col items-center" style={{ borderLeft: i ? "1px solid #E2E5EA" : "none" }}>
          <div className={`${size} font-bold leading-tight`} style={{ color: col }}>{v}</div>
          <div className="w-4/5 mt-1 mb-1" style={{ borderTop: "1px solid #E2E5EA" }} />
          <div className="text-xs" style={{ color: MUTED }}>{lab}</div>
        </div>
      ))}
    </div>
  );
}
function Panel({ title, children }) {
  return (
    <div className="mt-4 rounded-2xl px-4 py-4" style={{ background: "rgba(255,255,255,0.06)" }}>
      {title && <div className="text-xs font-semibold tracking-widest mb-3" style={{ color: GREEN }}>{title}</div>}
      {children}
    </div>
  );
}
function Toggle({ options, value, onChange, small }) {
  return (
    <div className="rounded-full flex p-1" style={{ background: "rgba(255,255,255,0.08)" }}>
      {options.map(([k, lab]) => (
        <button key={k} onClick={() => onChange(k)} className={`flex-1 rounded-full font-bold ${small ? "py-1.5 text-xs" : "py-2.5 text-sm"}`}
          style={{ background: value === k ? GREEN : "transparent", color: value === k ? "#fff" : DIM }}>{lab}</button>
      ))}
    </div>
  );
}
function HandicapSelect({ target, setTarget, compact }) {
  return (
    <select value={target} onChange={(e) => setTarget(e.target.value === "tour" ? "tour" : Number(e.target.value))}
      className={`rounded-xl text-white font-bold ${compact ? "px-2 py-1.5 text-xs" : "w-full px-3 py-3"}`}
      style={{ background: "rgba(255,255,255,0.1)", border: "1px solid rgba(255,255,255,0.15)" }}>
      <option value="tour" style={{ color: "#000" }}>Tour player</option>
      {Array.from({ length: 29 }, (_, h) => (
        <option key={h} value={h} style={{ color: "#000" }}>{h} handicap</option>
      ))}
    </select>
  );
}
/* One control block, used identically on both result screens and the dashboard */
function CompareControls({ level, setLevel, target, setTarget }) {
  return (
    <div className="mt-4 rounded-2xl px-4 py-3" style={{ background: "rgba(255,255,255,0.06)" }}>
      <div className="flex items-center gap-3">
        <span className="text-xs font-semibold tracking-widest" style={{ color: GREEN }}>VS</span>
        <div className="flex-1"><HandicapSelect target={target} setTarget={setTarget} compact /></div>
        <div style={{ width: 150 }}>
          <Toggle small options={[["basic", "Basic"], ["advanced", "Advanced"]]} value={level} onChange={setLevel} />
        </div>
      </div>
    </div>
  );
}
function PrimaryBtn({ children, onClick }) {
  return <button onClick={onClick} className="w-full rounded-full py-4 font-bold text-white text-lg" style={{ background: GREEN }}>{children}</button>;
}
function GhostBtn({ children, onClick }) {
  return <button onClick={onClick} className="w-full rounded-full py-3.5 font-bold mt-2.5" style={{ border: `1.5px solid ${GREEN}`, color: GREEN }}>{children}</button>;
}
function Bar({ value, benchmark, color = GREEN }) {
  return (
    <div className="flex-1 h-1.5 rounded-full mx-2" style={{ background: "rgba(255,255,255,0.1)", position: "relative" }}>
      <div className="h-1.5 rounded-full" style={{ width: `${Math.min(100, value * 100)}%`, background: color }} />
      {benchmark != null && (
        <div style={{ position: "absolute", left: `${Math.min(100, benchmark * 100)}%`, top: -3, width: 2, height: 12, background: "#fff", opacity: 0.75 }} />
      )}
    </div>
  );
}

/* Session panel. Basic counts putts, Advanced counts strokes — but BOTH
   compare against the same selected target, never a mix of tour and target. */
function SessionSG({ putts, target, level }) {
  const expHoled = putts.reduce((a, p) => a + makeRate(target, Math.min(15, p.station)), 0);
  const actHoled = putts.filter((p) => p.holed).length;
  const d = actHoled - expHoled;

  if (level === "basic") return (
    <Panel title="HOW YOU DID">
      <div className="text-center">
        <div className="text-3xl font-bold text-white">
          {actHoled} <span className="text-xl" style={{ color: DIM }}>of {putts.length}</span>
        </div>
        <p className="text-sm mt-2 leading-relaxed" style={{ color: DIM }}>
          A {levelLabel(target)} holes {expHoled.toFixed(1)} of {putts.length}
        </p>
        <p className="text-base font-bold mt-2" style={{ color: d >= 0 ? GREEN : RED }}>
          {d >= 0 ? `${Math.abs(d).toFixed(1)} better` : `${Math.abs(d).toFixed(1)} short`}
        </p>
      </div>
    </Panel>
  );

  const sgYou = putts.reduce((a, p) => a + sgOf(p), 0);
  const sgTarget = putts.reduce((a, p) => a + sgBaseline(target, Math.min(15, p.station)), 0);
  const gap = sgYou - sgTarget;
  return (
    <Panel title="STROKES GAINED">
      <div className="flex items-baseline gap-2">
        <span className="text-3xl font-bold" style={{ color: gap >= 0 ? GREEN : RED }}>{fmtSG(gap)}</span>
        <span className="text-sm" style={{ color: DIM }}>vs a {levelLabel(target)}</span>
      </div>
      <p className="text-xs mt-1" style={{ color: MUTED }}>
        You {fmtSG(sgYou)} vs tour · a {levelShort(target)} would be {fmtSG(sgTarget)} vs tour
      </p>
      <div className="mt-3 pt-3" style={{ borderTop: "1px solid rgba(255,255,255,0.1)" }}>
        {BANDS.map((b) => {
          const at = putts.filter((p) => p.station > b.min && p.station <= b.max);
          if (!at.length) return null;
          const g = at.reduce((a, p) => a + sgOf(p) - sgBaseline(target, Math.min(15, p.station)), 0);
          return (
            <div key={b.label} className="flex items-center py-1">
              <span className="text-sm text-white w-20">{b.label}</span>
              <span className="text-xs flex-1" style={{ color: MUTED }}>{at.filter((p) => p.holed).length}/{at.length} holed</span>
              <span className="text-sm font-bold" style={{ color: g >= 0 ? GREEN : RED }}>{fmtSG(g)}</span>
            </div>
          );
        })}
      </div>
    </Panel>
  );
}

/* ============ LADDER ============ */
const L_STATIONS = [3, 6, 9, 12, 15];
const L_LIMIT = 20;
const L_OUT = {
  holed:     { label: "Holed it",              pass: true,  finish: 0,    holed: true,  short: false },
  gate:      { label: 'Past, inside 18"',      pass: true,  finish: 0.75, holed: false, short: false },
  shortNear: { label: "Short, inside 3 ft",    pass: false, finish: 1.8,  holed: false, short: true },
  shortFar:  { label: "Short, over 3 ft",      pass: false, finish: 4.0,  holed: false, short: true },
  pastNear:  { label: 'Past 18", inside 3 ft', pass: false, finish: 2.2,  holed: false, short: false },
  pastFar:   { label: "Past, over 3 ft",       pass: false, finish: 4.5,  holed: false, short: false },
};

function ladderScore(putts, highest, completed) {
  if (!putts.length) return 0;
  const passes = putts.filter((p) => L_OUT[p.outcome].pass).length;
  const holed = putts.filter((p) => p.holed).length;
  const v = 100 * highest + 200 * (passes / putts.length) + Math.min(150, 30 * holed) +
    (completed ? 150 * Math.max(0, (L_LIMIT - putts.length) / (L_LIMIT - L_STATIONS.length)) : 0);
  return Math.min(1000, Math.round(v / 5) * 5);
}

function LadderRungs({ highest, current, compact }) {
  return (
    <div className="flex items-end justify-center gap-2">
      {L_STATIONS.map((ft, i) => {
        const done = i < highest, active = i === current;
        return (
          <div key={ft} className="flex flex-col items-center gap-1.5">
            <div className="rounded-xl flex items-center justify-center font-bold" style={{
              width: compact ? 46 : 54, height: compact ? 36 + i * 5 : 42 + i * 9,
              background: done ? GREEN : active ? "#fff" : "rgba(255,255,255,0.08)",
              color: done ? "#fff" : active ? NAVY : "rgba(255,255,255,0.45)",
              border: active ? `2px solid ${GREEN}` : "1px solid rgba(255,255,255,0.12)",
              fontSize: compact ? 13 : 15,
            }}>{ft}</div>
            <div className="text-xs" style={{ color: "rgba(255,255,255,0.35)" }}>ft</div>
          </div>
        );
      })}
    </div>
  );
}

function LadderGreen({ distance }) {
  const W = 300, H = 300, holeY = 80, pxPerFt = 175 / 15;
  const ballY = holeY + distance * pxPerFt, gate = 1.5 * pxPerFt;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" style={{ maxHeight: 260 }}>
      <defs><radialGradient id="turf1" cx="50%" cy="35%" r="75%">
        <stop offset="0%" stopColor="#2F7D3E" /><stop offset="100%" stopColor="#1B4A26" />
      </radialGradient></defs>
      <rect width={W} height={H} rx="20" fill="url(#turf1)" />
      <path d={`M ${150 - gate} ${holeY} A ${gate} ${gate} 0 0 1 ${150 + gate} ${holeY} Z`} fill={GREEN} opacity="0.3" />
      <path d={`M ${150 - gate} ${holeY} A ${gate} ${gate} 0 0 1 ${150 + gate} ${holeY}`} fill="none" stroke="#fff" strokeWidth="1.5" strokeDasharray="5 4" opacity="0.85" />
      <text x="150" y={holeY - gate - 9} textAnchor="middle" fill="#fff" fontSize="11" fontWeight="600">18&quot; gate</text>
      <ellipse cx="150" cy={holeY} rx="11" ry="6" fill="#000" opacity="0.7" />
      <line x1="150" y1={ballY - 8} x2="150" y2={holeY + 6} stroke="#fff" strokeWidth="1.5" strokeDasharray="3 6" opacity="0.5" />
      <circle cx="150" cy={ballY} r="8" fill="#fff" />
      <text x="150" y={Math.min(ballY + 26, H - 10)} textAnchor="middle" fill="#fff" fontSize="15" fontWeight="700">{distance} ft</text>
    </svg>
  );
}

function LadderGame({ onExit, onSave, history, level, setLevel, target, setTarget }) {
  const [phase, setPhase] = useState("setup");
  const [mode, setMode] = useState("hard");
  const [putts, setPutts] = useState([]);
  const [cur, setCur] = useState(0);
  const [high, setHigh] = useState(0);
  const [last, setLast] = useState(null);

  const hist = history.filter((s) => s.mode === mode);
  const avg = hist.length ? Math.round(hist.reduce((a, s) => a + s.score, 0) / hist.length) : "—";
  const best = hist.length ? Math.max(...hist.map((s) => s.score)) : "—";
  const liveSG = useMemo(() => putts.reduce((a, p) => a + sgOf(p), 0), [putts]);

  const start = () => { setPutts([]); setCur(0); setHigh(0); setPhase("play"); };

  function record(key) {
    const o = L_OUT[key];
    const rec = { game: "ladder", station: L_STATIONS[cur], stationIdx: cur, outcome: key, holed: o.holed, finish: o.finish };
    const next = [...putts, rec];
    const idx = o.pass ? cur + 1 : mode === "easy" ? Math.max(0, cur - 1) : 0;
    const hi = o.pass ? Math.max(high, cur + 1) : high;
    setPutts(next); setHigh(hi);
    const done = idx >= L_STATIONS.length, out = next.length >= L_LIMIT;
    if (done || out) {
      const s = { game: "ladder", mode, score: ladderScore(next, hi, done), putts: next, highest: hi, completed: done, at: Date.now() };
      setLast(s); onSave(s); setCur(Math.min(idx, 4)); setPhase("results");
    } else setCur(idx);
  }
  function endEarly() {
    if (!putts.length) { setPhase("setup"); return; }
    const s = { game: "ladder", mode, score: ladderScore(putts, high, false), putts, highest: high, completed: false, at: Date.now() };
    setLast(s); onSave(s); setPhase("results");
  }

  if (phase === "setup") return (
    <Shell>
      <Header title="Putting Ladder" onBack={onExit} />
      <div className="px-5 pb-8">
        <p className="text-sm leading-relaxed mt-1" style={{ color: DIM }}>
          Climb from 3 ft to 15 ft. Hole it, or finish past the hole inside 18 inches, to move up a rung. You get 20 putts.
        </p>
        <div className="mt-5"><Toggle options={[["easy", "Easy"], ["hard", "Hard"]]} value={mode} onChange={setMode} /></div>
        <p className="mt-2.5 text-sm text-center" style={{ color: DIM }}>
          {mode === "easy" ? "A miss drops you down one rung" : "A miss sends you back to 3 ft"}
        </p>
        <div className="mt-6"><LadderRungs highest={0} current={-1} /></div>
        <Panel title="TYPICAL PUTTS TO COMPLETE">
          {[["Tour", 13, 9], ["Scratch", 35, 19], ["10 handicap", 74, 37], ["20 handicap", 166, 85]].map(([l, h, e]) => (
            <div key={l} className="flex justify-between py-1.5">
              <span className="text-sm text-white">{l}</span>
              <span className="text-sm font-bold" style={{ color: GREEN }}>{mode === "easy" ? e : h} putts</span>
            </div>
          ))}
          <p className="text-xs mt-2 leading-relaxed" style={{ color: MUTED }}>
            Median of 60,000 simulated sessions. Most players won't finish inside 20 putts — climbing high is the win.
          </p>
        </Panel>
        <div className="mt-4"><StatCard vals={[avg, hist.length ? hist[hist.length - 1].score : "—", best]} labels={["AVG", "LAST", "BEST"]} /></div>
      </div>
      <div className="px-5 pt-4 pb-6" style={{ borderTop: "1px solid rgba(255,255,255,0.08)" }}><PrimaryBtn onClick={start}>Start game</PrimaryBtn></div>
    </Shell>
  );

  if (phase === "play") {
    const B = (k, lab, col, outline) => (
      <button onClick={() => record(k)} className="flex-1 rounded-full py-3 font-bold text-sm px-2"
        style={outline ? { border: `2px solid ${col}`, color: col } : { background: col, color: "#fff" }}>{lab}</button>
    );
    return (
      <Shell>
        <Header title={`Ladder · ${mode === "easy" ? "Easy" : "Hard"}`} onBack={endEarly} />
        <div className="px-5">
          <StatCard vals={[`${putts.length}/${L_LIMIT}`, L_STATIONS[cur] + " ft", fmtSG(liveSG)]} labels={["PUTTS", "STATION", "SG"]} centerColor={NAVY} />
          <div className="mt-3"><LadderRungs highest={high} current={cur} compact /></div>
          <div className="mt-3"><LadderGreen distance={L_STATIONS[cur]} /></div>
          <div className="mt-3 space-y-2">
            <div className="flex">{B("holed", "Holed it", GREEN, false)}</div>
            <div className="flex">{B("gate", 'Past, inside 18"', GREEN, true)}</div>
            <div className="flex gap-2">{B("shortNear", "Short, in 3 ft", RED, true)}{B("shortFar", "Short, 3 ft+", RED, true)}</div>
            <div className="flex gap-2">{B("pastNear", "Past, in 3 ft", AMBER, true)}{B("pastFar", "Past, 3 ft+", AMBER, true)}</div>
          </div>
          <div className="flex justify-center gap-6 mt-4 pb-8 text-sm">
            <button onClick={() => { if (putts.length) { setPutts(putts.slice(0, -1)); setCur(putts[putts.length - 1].stationIdx); } }}
              style={{ color: putts.length ? DIM : "rgba(255,255,255,0.2)" }}>Undo last putt</button>
            <button onClick={endEarly} style={{ color: DIM }}>End session</button>
          </div>
        </div>
      </Shell>
    );
  }

  const s = last, p = s.putts;
  const shortM = p.filter((x) => !L_OUT[x.outcome].pass && L_OUT[x.outcome].short).length;
  const longM = p.filter((x) => !L_OUT[x.outcome].pass && !L_OUT[x.outcome].short).length;

  return (
    <Shell>
      <div className="px-5 pt-6 pb-8">
        <h2 className="text-3xl font-bold text-white text-center">{s.completed ? "Ladder complete!" : "Session complete"}</h2>
        <div className="text-center mt-4">
          <div className="text-6xl font-bold" style={{ color: GREEN }}>{s.completed ? p.length : `${L_STATIONS[Math.max(0, s.highest - 1)]} ft`}</div>
          <div className="text-sm mt-1" style={{ color: DIM }}>{s.completed ? "putts to climb the ladder" : `highest rung in ${p.length} putts`}</div>
        </div>
        <div className="mt-5"><StatCard vals={[avg, s.score, best]} labels={["AVG", "SCORE", "BEST"]} /></div>
        <div className="mt-5"><LadderRungs highest={s.highest} current={-1} /></div>

        <CompareControls level={level} setLevel={setLevel} target={target} setTarget={setTarget} />

        <Panel title={level === "basic" ? "HOW OFTEN YOU CLEARED EACH RUNG" : "PASS RATE BY RUNG"}>
          {L_STATIONS.map((ft, i) => {
            const at = p.filter((x) => x.stationIdx === i);
            const k = at.filter((x) => L_OUT[x.outcome].pass).length;
            const bench = L_PASS[target][i];
            return (
              <div key={ft} className="flex items-center py-1.5">
                <span className="text-sm text-white w-12">{ft} ft</span>
                <span className="text-xs w-12" style={{ color: MUTED }}>{at.length ? `${k}/${at.length}` : "—"}</span>
                <Bar value={at.length ? k / at.length : 0} benchmark={bench}
                  color={at.length && k / at.length >= bench ? GREEN : AMBER} />
                <span className="text-xs w-16 text-right" style={{ color: MUTED }}>
                  {levelShort(target)} {Math.round(bench * 100)}%
                </span>
              </div>
            );
          })}
          <p className="text-xs mt-2" style={{ color: MUTED }}>
            White marker = how often a {levelLabel(target)} clears that rung
          </p>
        </Panel>

        <SessionSG putts={p} target={target} level={level} />

        <p className="mt-5 text-sm italic text-center leading-relaxed" style={{ color: "#C6CDDB" }}>
          {shortM + longM === 0 ? "A clean climb — nothing left short, nothing run through the gate."
            : shortM > longM ? `${shortM} of your ${shortM + longM} misses came up short. A putt that never reaches the hole can't drop and can't make the gate.`
            : longM > shortM ? `${longM} of your ${shortM + longM} misses ran past the gate. The line is getting there; the pace is costing you the rung.`
            : "Misses split evenly short and long — that points at speed control rather than read."}
        </p>
      </div>
      <div className="px-5 pt-4 pb-6" style={{ borderTop: "1px solid rgba(255,255,255,0.08)" }}>
        <PrimaryBtn onClick={start}>Play again</PrimaryBtn>
        <GhostBtn onClick={onExit}>Back to menu</GhostBtn>
      </div>
    </Shell>
  );
}

/* ============ SPIRAL ROLL ============ */
const S_STATIONS = [3, 4, 5, 6, 7, 8, 9, 10];
/* Points rise with distance, roughly inverse to tour make rate.
   A tour player averages about 607 of the 1000 on offer. */
const S_POINTS = [60, 80, 95, 110, 125, 140, 170, 220];
const S_OUT = {
  holed: { label: "Holed it",       holed: true,  finish: 0 },
  tapIn: { label: "Missed, tap-in", holed: false, finish: 1.6 },
  miss:  { label: "Missed, 3 ft+",  holed: false, finish: 4.2 },
};

function spiralXY(ft, R = 118, turns = 1.15) {
  const u = ft / 10, r = R * u, th = -Math.PI / 2 + turns * 2 * Math.PI * u;
  return [150 + r * Math.cos(th), 150 + r * Math.sin(th)];
}
function SpiralGreen({ current, results }) {
  const pts = [];
  for (let u = 0.06; u <= 1.001; u += 0.005) {
    const r = 118 * u, th = -Math.PI / 2 + 1.15 * 2 * Math.PI * u;
    pts.push(`${(150 + r * Math.cos(th)).toFixed(1)},${(150 + r * Math.sin(th)).toFixed(1)}`);
  }
  return (
    <svg viewBox="0 0 300 300" className="w-full" style={{ maxHeight: 300 }}>
      <defs><radialGradient id="turf2" cx="50%" cy="50%" r="70%">
        <stop offset="0%" stopColor="#2F7D3E" /><stop offset="100%" stopColor="#173F20" />
      </radialGradient></defs>
      <rect width="300" height="300" rx="20" fill="url(#turf2)" />
      <polyline points={pts.join(" ")} fill="none" stroke="#fff" strokeWidth="1.5" strokeDasharray="4 5" opacity="0.45" />
      <ellipse cx="150" cy="150" rx="11" ry="7" fill="#000" opacity="0.75" />
      {S_STATIONS.map((ft, i) => {
        const [x, y] = spiralXY(ft);
        const r = results[i], done = r !== undefined;
        const fill = !done ? "rgba(255,255,255,0.22)" : r === "holed" ? GREEN : r === "tapIn" ? AMBER : RED;
        const isNow = i === current;
        return (
          <g key={ft}>
            {isNow && <circle cx={x} cy={y} r="13" fill="none" stroke="#fff" strokeWidth="2" />}
            <circle cx={x} cy={y} r={isNow ? 8 : 7} fill={done ? fill : "#fff"} opacity={done || isNow ? 1 : 0.55} />
            <text x={x} y={y - 15} textAnchor="middle" fill="#fff" fontSize="11" fontWeight="600" opacity={isNow ? 1 : 0.7}>{ft}</text>
          </g>
        );
      })}
    </svg>
  );
}

function SpiralGame({ onExit, onSave, history, level, setLevel, target, setTarget }) {
  const [phase, setPhase] = useState("setup");
  const [results, setResults] = useState([]);
  const [last, setLast] = useState(null);
  const cur = results.length;

  const avg = history.length ? Math.round(history.reduce((a, s) => a + s.score, 0) / history.length) : "—";
  const best = history.length ? Math.max(...history.map((s) => s.score)) : "—";
  const holedSoFar = results.filter((r) => r === "holed").length;
  const start = () => { setResults([]); setPhase("play"); };

  function record(key) {
    const next = [...results, key];
    setResults(next);
    if (next.length === S_STATIONS.length) {
      const putts = next.map((k, i) => ({
        game: "spiral", station: S_STATIONS[i], stationIdx: i, outcome: k,
        holed: S_OUT[k].holed, finish: S_OUT[k].finish,
      }));
      const score = putts.reduce((a, p, i) => a + (p.holed ? S_POINTS[i] : 0), 0);
      const s = { game: "spiral", score, putts, holed: putts.filter((p) => p.holed).length, at: Date.now() };
      setLast(s); onSave(s); setPhase("results");
    }
  }

  if (phase === "setup") return (
    <Shell>
      <Header title="Spiral Roll" onBack={onExit} />
      <div className="px-5 pb-8">
        <p className="text-sm leading-relaxed mt-1" style={{ color: DIM }}>
          Eight putts, one each from 3 ft out to 10 ft, working around the spiral. No ladder, no resets — just count how many you hole.
        </p>
        <div className="flex items-center gap-5 mt-3 text-sm" style={{ color: "#C6CDDB" }}><span>⏱ 10 min</span><span>⛳ Ball, Putter, Tees</span></div>
        <div className="mt-4"><SpiralGreen current={-1} results={[]} /></div>
        <Panel title={`WHAT A ${levelShort(target).toUpperCase()} HOLES`}>
          {S_STATIONS.map((ft) => (
            <div key={ft} className="flex items-center py-1">
              <span className="text-sm text-white w-14">{ft} ft</span>
              <Bar value={makeRate(target, ft)} benchmark={null} color={BLUE} />
              <span className="text-sm font-bold w-12 text-right" style={{ color: DIM }}>{Math.round(makeRate(target, ft) * 100)}%</span>
            </div>
          ))}
          <div className="mt-3"><HandicapSelect target={target} setTarget={setTarget} /></div>
        </Panel>
        <div className="mt-4"><StatCard vals={[avg, history.length ? history[history.length - 1].score : "—", best]} labels={["AVG", "LAST", "BEST"]} /></div>
      </div>
      <div className="px-5 pt-4 pb-6" style={{ borderTop: "1px solid rgba(255,255,255,0.08)" }}><PrimaryBtn onClick={start}>Start game</PrimaryBtn></div>
    </Shell>
  );

  if (phase === "play") return (
    <Shell>
      <Header title="Spiral Roll" onBack={() => setPhase("setup")} />
      <div className="px-5">
        <StatCard vals={[`${cur + 1}/8`, S_STATIONS[cur] + " ft", holedSoFar]} labels={["PUTT", "DISTANCE", "HOLED"]} centerColor={NAVY} />
        <div className="mt-3"><SpiralGreen current={cur} results={results} /></div>
        <p className="text-center text-sm mt-2" style={{ color: DIM }}>
          Worth {S_POINTS[cur]} points · a {levelShort(target)} holes {Math.round(makeRate(target, S_STATIONS[cur]) * 100)}% from here
        </p>
        <div className="mt-4 space-y-2">
          <button onClick={() => record("holed")} className="w-full rounded-full py-4 font-bold text-white text-lg" style={{ background: GREEN }}>Holed it</button>
          <button onClick={() => record("tapIn")} className="w-full rounded-full py-3.5 font-bold" style={{ border: `2px solid ${AMBER}`, color: AMBER }}>Missed, tap-in left</button>
          <button onClick={() => record("miss")} className="w-full rounded-full py-3.5 font-bold" style={{ border: `2px solid ${RED}`, color: RED }}>Missed, 3 ft+ left</button>
        </div>
        <div className="flex justify-center mt-4 pb-8 text-sm">
          <button onClick={() => setResults(results.slice(0, -1))} style={{ color: results.length ? DIM : "rgba(255,255,255,0.2)" }}>Undo last putt</button>
        </div>
      </div>
    </Shell>
  );

  const s = last, p = s.putts;
  const expHoled = p.reduce((a, x) => a + makeRate(target, x.station), 0);
  return (
    <Shell>
      <div className="px-5 pt-6 pb-8">
        <h2 className="text-3xl font-bold text-white text-center">Spiral complete</h2>
        <div className="text-center mt-4">
          <div className="text-6xl font-bold" style={{ color: GREEN }}>{s.holed}<span className="text-3xl" style={{ color: DIM }}> / 8</span></div>
          <div className="text-sm mt-1" style={{ color: DIM }}>putts holed · a {levelShort(target)} holes {expHoled.toFixed(1)}</div>
        </div>
        <div className="mt-5"><StatCard vals={[avg, s.score, best]} labels={["AVG", "SCORE", "BEST"]} /></div>
        <div className="mt-4"><SpiralGreen current={-1} results={s.putts.map((x) => x.outcome)} /></div>

        <CompareControls level={level} setLevel={setLevel} target={target} setTarget={setTarget} />

        <Panel title="PUTT BY PUTT">
          {p.map((x, i) => {
            const bench = makeRate(target, x.station);
            return (
              <div key={i} className="flex items-center py-1.5">
                <span className="text-sm text-white w-12">{x.station} ft</span>
                <span className="text-lg w-6" style={{ color: x.holed ? GREEN : x.outcome === "tapIn" ? AMBER : RED }}>
                  {x.holed ? "●" : "○"}
                </span>
                <div className="flex-1 px-1">
                  <div className="h-1.5 rounded-full" style={{ background: "rgba(255,255,255,0.1)", position: "relative" }}>
                    <div style={{ position: "absolute", left: `${bench * 100}%`, top: -3, width: 2, height: 12, background: "#fff", opacity: 0.75 }} />
                  </div>
                </div>
                <span className="text-xs w-16 text-right" style={{ color: MUTED }}>{levelShort(target)} {Math.round(bench * 100)}%</span>
                <span className="text-sm font-bold w-14 text-right" style={{ color: x.holed ? GREEN : MUTED }}>
                  {level === "basic" ? (x.holed ? `+${S_POINTS[i]}` : "0") : fmtSG(sgOf(x))}
                </span>
              </div>
            );
          })}
          <p className="text-xs mt-2" style={{ color: MUTED }}>
            White marker = how often a {levelLabel(target)} holes from that distance
            {level === "advanced" ? " · right column is strokes gained" : " · right column is points"}
          </p>
        </Panel>

        <SessionSG putts={p} target={target} level={level} />
      </div>
      <div className="px-5 pt-4 pb-6" style={{ borderTop: "1px solid rgba(255,255,255,0.08)" }}>
        <PrimaryBtn onClick={start}>Play again</PrimaryBtn>
        <GhostBtn onClick={onExit}>Back to menu</GhostBtn>
      </div>
    </Shell>
  );
}

/* ============ CIRCLE DRILL ============ */
const C_DISTANCES = [3, 4, 5, 6, 8, 10];
const C_BALLS = 8;
/* Every putt is the same length, so the distance you pick carries the
   difficulty — no need to weight putts within a round. Stats are kept per
   distance, the way Chipping Bullseye keeps them per yardage. */
const C_PER_PUTT = 1000 / C_BALLS;

function CircleGreen({ distance, current, results }) {
  const R = 55 + ((distance - 3) / 7) * 70;
  const pos = (i) => {
    const th = -Math.PI / 2 + (i / C_BALLS) * 2 * Math.PI;
    return [150 + R * Math.cos(th), 150 + R * Math.sin(th)];
  };
  return (
    <svg viewBox="0 0 300 300" className="w-full" style={{ maxHeight: 300 }}>
      <defs><radialGradient id="turf3" cx="50%" cy="50%" r="70%">
        <stop offset="0%" stopColor="#2F7D3E" /><stop offset="100%" stopColor="#173F20" />
      </radialGradient></defs>
      <rect width="300" height="300" rx="20" fill="url(#turf3)" />
      <circle cx="150" cy="150" r={R} fill="none" stroke="#fff" strokeWidth="1.5" strokeDasharray="4 5" opacity="0.45" />
      <ellipse cx="150" cy="150" rx="11" ry="7" fill="#000" opacity="0.75" />
      <text x="150" y={150 - R - 12} textAnchor="middle" fill="#fff" fontSize="12" fontWeight="700" opacity="0.9">{distance} ft</text>
      {Array.from({ length: C_BALLS }, (_, i) => {
        const [x, y] = pos(i);
        const r = results[i], done = r !== undefined;
        const fill = !done ? "#fff" : r === "holed" ? GREEN : r === "tapIn" ? AMBER : RED;
        const isNow = i === current;
        return (
          <g key={i}>
            {isNow && <circle cx={x} cy={y} r="13" fill="none" stroke="#fff" strokeWidth="2" />}
            <circle cx={x} cy={y} r={isNow ? 8 : 7} fill={fill} opacity={done || isNow ? 1 : 0.5} />
          </g>
        );
      })}
    </svg>
  );
}

function CircleGame({ onExit, onSave, history, level, setLevel, target, setTarget }) {
  const [phase, setPhase] = useState("setup");
  const [distance, setDistance] = useState(6);
  const [results, setResults] = useState([]);
  const [last, setLast] = useState(null);
  const cur = results.length;

  const hist = history.filter((s) => s.distance === distance);
  const avg = hist.length ? Math.round(hist.reduce((a, s) => a + s.score, 0) / hist.length) : "—";
  const best = hist.length ? Math.max(...hist.map((s) => s.score)) : "—";
  const holedSoFar = results.filter((r) => r === "holed").length;
  const bench = makeRate(target, distance);
  const start = () => { setResults([]); setPhase("play"); };

  function record(key) {
    const next = [...results, key];
    setResults(next);
    if (next.length === C_BALLS) {
      const putts = next.map((k) => ({
        game: "circle", station: distance, outcome: k,
        holed: S_OUT[k].holed, finish: S_OUT[k].finish,
      }));
      const holed = putts.filter((p) => p.holed).length;
      const s = { game: "circle", distance, score: Math.round(C_PER_PUTT * holed), putts, holed, at: Date.now() };
      setLast(s); onSave(s); setPhase("results");
    }
  }

  if (phase === "setup") return (
    <Shell>
      <Header title="Circle Drill" onBack={onExit} />
      <div className="px-5 pb-8">
        <p className="text-sm leading-relaxed mt-1" style={{ color: DIM }}>
          Eight balls in a ring around the hole, all from the same distance. Work your way round and count how many you hole.
        </p>
        <div className="flex items-center gap-5 mt-3 text-sm" style={{ color: "#C6CDDB" }}><span>⏱ 10 min</span><span>⛳ 8 Balls, Putter</span></div>

        <div className="text-xs font-semibold tracking-widest mt-5 mb-2" style={{ color: GREEN }}>DISTANCE</div>
        <div className="flex gap-2 flex-wrap">
          {C_DISTANCES.map((d) => (
            <button key={d} onClick={() => setDistance(d)} className="rounded-full px-4 py-2.5 font-bold text-sm"
              style={{
                background: distance === d ? GREEN : "rgba(255,255,255,0.08)",
                color: distance === d ? "#fff" : DIM,
                border: distance === d ? `1px solid ${GREEN}` : "1px solid rgba(255,255,255,0.12)",
              }}>{d} ft</button>
          ))}
        </div>

        <div className="mt-4"><CircleGreen distance={distance} current={-1} results={[]} /></div>

        <Panel title="WHAT TO EXPECT">
          <div className="text-center">
            <div className="text-3xl font-bold" style={{ color: GREEN }}>{(bench * C_BALLS).toFixed(1)}<span className="text-xl" style={{ color: DIM }}> / 8</span></div>
            <p className="text-sm mt-1" style={{ color: DIM }}>
              is what a {levelLabel(target)} holes from {distance} ft
            </p>
            <p className="text-xs mt-1" style={{ color: MUTED }}>{Math.round(bench * 100)}% make rate</p>
          </div>
          <div className="mt-3"><HandicapSelect target={target} setTarget={setTarget} /></div>
        </Panel>

        <div className="mt-4"><StatCard vals={[avg, hist.length ? hist[hist.length - 1].score : "—", best]} labels={["AVG", "LAST", "BEST"]} /></div>
        <p className="text-xs mt-3 text-center" style={{ color: MUTED }}>Stats are kept separately for each distance</p>
      </div>
      <div className="px-5 pt-4 pb-6" style={{ borderTop: "1px solid rgba(255,255,255,0.08)" }}><PrimaryBtn onClick={start}>Start game</PrimaryBtn></div>
    </Shell>
  );

  if (phase === "play") return (
    <Shell>
      <Header title={`Circle Drill · ${distance} ft`} onBack={() => setPhase("setup")} />
      <div className="px-5">
        <StatCard vals={[`${cur + 1}/8`, holedSoFar, Math.round(C_PER_PUTT * holedSoFar)]} labels={["BALL", "HOLED", "POINTS"]} centerColor={NAVY} />
        <div className="mt-3"><CircleGreen distance={distance} current={cur} results={results} /></div>
        <p className="text-center text-sm mt-2" style={{ color: DIM }}>
          A {levelShort(target)} holes {Math.round(bench * 100)}% from {distance} ft
        </p>
        <div className="mt-4 space-y-2">
          <button onClick={() => record("holed")} className="w-full rounded-full py-4 font-bold text-white text-lg" style={{ background: GREEN }}>Holed it</button>
          <button onClick={() => record("tapIn")} className="w-full rounded-full py-3.5 font-bold" style={{ border: `2px solid ${AMBER}`, color: AMBER }}>Missed, tap-in left</button>
          <button onClick={() => record("miss")} className="w-full rounded-full py-3.5 font-bold" style={{ border: `2px solid ${RED}`, color: RED }}>Missed, 3 ft+ left</button>
        </div>
        <div className="flex justify-center mt-4 pb-8 text-sm">
          <button onClick={() => setResults(results.slice(0, -1))} style={{ color: results.length ? DIM : "rgba(255,255,255,0.2)" }}>Undo last putt</button>
        </div>
      </div>
    </Shell>
  );

  const s = last, p = s.putts;
  const expHoled = bench * C_BALLS;
  const d = s.holed - expHoled;
  return (
    <Shell>
      <div className="px-5 pt-6 pb-8">
        <h2 className="text-3xl font-bold text-white text-center">Circle complete</h2>
        <div className="text-center mt-4">
          <div className="text-6xl font-bold" style={{ color: GREEN }}>{s.holed}<span className="text-3xl" style={{ color: DIM }}> / 8</span></div>
          <div className="text-sm mt-1" style={{ color: DIM }}>
            holed from {s.distance} ft · a {levelShort(target)} holes {expHoled.toFixed(1)}
          </div>
        </div>
        <div className="mt-5"><StatCard vals={[avg, s.score, best]} labels={["AVG", "SCORE", "BEST"]} /></div>
        <div className="mt-4"><CircleGreen distance={s.distance} current={-1} results={p.map((x) => x.outcome)} /></div>

        <CompareControls level={level} setLevel={setLevel} target={target} setTarget={setTarget} />

        <Panel title="AROUND THE CIRCLE">
          <div className="flex items-center justify-center gap-1.5 mb-3">
            {p.map((x, i) => (
              <div key={i} className="rounded-full" style={{
                width: 26, height: 26, display: "flex", alignItems: "center", justifyContent: "center",
                background: x.holed ? GREEN : x.outcome === "tapIn" ? "rgba(232,163,61,0.25)" : "rgba(228,87,76,0.25)",
                border: x.holed ? "none" : `1px solid ${x.outcome === "tapIn" ? AMBER : RED}`,
                color: x.holed ? "#fff" : x.outcome === "tapIn" ? AMBER : RED, fontSize: 11, fontWeight: 700,
              }}>{i + 1}</div>
            ))}
          </div>
          <div className="flex items-center py-1.5">
            <span className="text-sm text-white w-20">Make rate</span>
            <span className="text-xs w-12" style={{ color: MUTED }}>{s.holed}/8</span>
            <Bar value={s.holed / C_BALLS} benchmark={bench} color={s.holed / C_BALLS >= bench ? GREEN : AMBER} />
            <span className="text-xs w-16 text-right" style={{ color: MUTED }}>{levelShort(target)} {Math.round(bench * 100)}%</span>
          </div>
          <div className="flex justify-between py-1.5">
            <span className="text-sm text-white">vs a {levelLabel(target)}</span>
            <span className="text-sm font-bold" style={{ color: d >= 0 ? GREEN : RED }}>
              {d >= 0 ? "+" : "\u2212"}{Math.abs(d).toFixed(1)} putts
            </span>
          </div>
          <p className="text-xs mt-2" style={{ color: MUTED }}>
            Green = holed, amber = tap-in left, red = 3 ft or more left
          </p>
        </Panel>

        <SessionSG putts={p} target={target} level={level} />
      </div>
      <div className="px-5 pt-4 pb-6" style={{ borderTop: "1px solid rgba(255,255,255,0.08)" }}>
        <PrimaryBtn onClick={start}>Play again</PrimaryBtn>
        <GhostBtn onClick={() => setPhase("setup")}>Change distance</GhostBtn>
        <GhostBtn onClick={onExit}>Back to menu</GhostBtn>
      </div>
    </Shell>
  );
}

/* ============ CROSSHAIRS ============ */
/* Four arms (N/E/S/W) × four rings = four balls at every distance.
   Played ring by ring: all four at the shortest distance, then step out.
   Tiers overlap by 2 ft so stepping up is a progression, not a cliff. */
const X_TIERS = {
  short:  { label: "Short",  dists: [3, 4, 5, 6] },
  medium: { label: "Medium", dists: [5, 6, 7, 8] },
  long:   { label: "Long",   dists: [7, 8, 9, 10] },
};
const X_ARMS = 4;
/* Difficulty weights, same scale the Spiral uses */
const X_WEIGHT = { 3: 60, 4: 80, 5: 95, 6: 110, 7: 125, 8: 140, 9: 170, 10: 220 };
function xPoints(tier, ft) {
  const ds = X_TIERS[tier].dists;
  const total = ds.reduce((a, d) => a + X_WEIGHT[d], 0) * X_ARMS;
  return (1000 * X_WEIGHT[ft]) / total;
}

function CrosshairGreen({ tier, current, results }) {
  const ds = X_TIERS[tier].dists;
  const radius = (i) => 50 + (i / (ds.length - 1)) * 75;
  const angle = (j) => -Math.PI / 2 + (j / X_ARMS) * 2 * Math.PI;
  const maxR = radius(ds.length - 1);
  return (
    <svg viewBox="0 0 300 300" className="w-full" style={{ maxHeight: 300 }}>
      <defs><radialGradient id="turf4" cx="50%" cy="50%" r="70%">
        <stop offset="0%" stopColor="#2F7D3E" /><stop offset="100%" stopColor="#173F20" />
      </radialGradient></defs>
      <rect width="300" height="300" rx="20" fill="url(#turf4)" />
      {Array.from({ length: X_ARMS }, (_, j) => {
        const th = angle(j);
        return <line key={j} x1="150" y1="150" x2={150 + (maxR + 18) * Math.cos(th)} y2={150 + (maxR + 18) * Math.sin(th)}
          stroke="#fff" strokeWidth="1.2" opacity="0.35" />;
      })}
      {ds.map((d, i) => (
        <circle key={d} cx="150" cy="150" r={radius(i)} fill="none" stroke="#fff" strokeWidth="1.2" strokeDasharray="3 5" opacity="0.32" />
      ))}
      {ds.map((d, i) => (
        <text key={"l" + d} x="150" y={150 - radius(i) - 4} textAnchor="middle" fill="#fff" fontSize="10" fontWeight="600" opacity="0.75">{d}</text>
      ))}
      <ellipse cx="150" cy="150" rx="11" ry="7" fill="#000" opacity="0.75" />
      {ds.map((d, i) =>
        Array.from({ length: X_ARMS }, (_, j) => {
          const k = i * X_ARMS + j, th = angle(j), r = radius(i);
          const x = 150 + r * Math.cos(th), y = 150 + r * Math.sin(th);
          const res = results[k], done = res !== undefined;
          const fill = !done ? "#fff" : res === "holed" ? GREEN : res === "tapIn" ? AMBER : RED;
          const isNow = k === current;
          return (
            <g key={k}>
              {isNow && <circle cx={x} cy={y} r="12" fill="none" stroke="#fff" strokeWidth="2" />}
              <circle cx={x} cy={y} r={isNow ? 7 : 6} fill={fill} opacity={done || isNow ? 1 : 0.45} />
            </g>
          );
        })
      )}
    </svg>
  );
}

function CrosshairsGame({ onExit, onSave, history, level, setLevel, target, setTarget }) {
  const [phase, setPhase] = useState("setup");
  const [tier, setTier] = useState("short");
  const [results, setResults] = useState([]);
  const [last, setLast] = useState(null);

  const ds = X_TIERS[tier].dists;
  const total = ds.length * X_ARMS;
  const cur = results.length;
  const curDist = ds[Math.floor(Math.min(cur, total - 1) / X_ARMS)];

  const hist = history.filter((s) => s.tier === tier);
  const avg = hist.length ? Math.round(hist.reduce((a, s) => a + s.score, 0) / hist.length) : "—";
  const best = hist.length ? Math.max(...hist.map((s) => s.score)) : "—";
  const holedSoFar = results.filter((r) => r === "holed").length;
  const expTier = ds.reduce((a, d) => a + makeRate(target, d) * X_ARMS, 0);
  const start = () => { setResults([]); setPhase("play"); };

  function record(key) {
    const next = [...results, key];
    setResults(next);
    if (next.length === total) {
      const putts = next.map((k, i) => ({
        game: "crosshairs", station: ds[Math.floor(i / X_ARMS)], outcome: k,
        holed: S_OUT[k].holed, finish: S_OUT[k].finish,
      }));
      const raw = putts.reduce((a, p) => a + (p.holed ? xPoints(tier, p.station) : 0), 0);
      const s = { game: "crosshairs", tier, score: Math.round(raw), putts, holed: putts.filter((p) => p.holed).length, at: Date.now() };
      setLast(s); onSave(s); setPhase("results");
    }
  }

  if (phase === "setup") return (
    <Shell>
      <Header title="Crosshairs" onBack={onExit} />
      <div className="px-5 pb-8">
        <p className="text-sm leading-relaxed mt-1" style={{ color: DIM }}>
          Sixteen putts — four balls at each of four distances, set out on a crosshair. Work round each ring, then step out to the next.
        </p>
        <div className="flex items-center gap-5 mt-3 text-sm" style={{ color: "#C6CDDB" }}><span>⏱ 15 min</span><span>⛳ 4 Balls, Putter</span></div>

        <div className="mt-5"><Toggle options={Object.keys(X_TIERS).map((k) => [k, X_TIERS[k].label])} value={tier} onChange={setTier} /></div>
        <p className="mt-2.5 text-sm text-center" style={{ color: DIM }}>{ds.join(" · ")} ft</p>

        <div className="mt-4"><CrosshairGreen tier={tier} current={-1} results={[]} /></div>

        <Panel title="WHAT TO EXPECT">
          <div className="text-center">
            <div className="text-3xl font-bold" style={{ color: GREEN }}>{expTier.toFixed(1)}<span className="text-xl" style={{ color: DIM }}> / {total}</span></div>
            <p className="text-sm mt-1" style={{ color: DIM }}>is what a {levelLabel(target)} holes on this ring set</p>
          </div>
          <div className="mt-3 pt-3" style={{ borderTop: "1px solid rgba(255,255,255,0.1)" }}>
            {ds.map((d) => (
              <div key={d} className="flex items-center py-1">
                <span className="text-sm text-white w-14">{d} ft</span>
                <Bar value={makeRate(target, d)} benchmark={null} color={BLUE} />
                <span className="text-xs w-20 text-right" style={{ color: MUTED }}>
                  {Math.round(makeRate(target, d) * 100)}% · {Math.round(xPoints(tier, d))} pts
                </span>
              </div>
            ))}
          </div>
          <div className="mt-3"><HandicapSelect target={target} setTarget={setTarget} /></div>
        </Panel>

        <div className="mt-4"><StatCard vals={[avg, hist.length ? hist[hist.length - 1].score : "—", best]} labels={["AVG", "LAST", "BEST"]} /></div>
        <p className="text-xs mt-3 text-center" style={{ color: MUTED }}>Stats are kept separately for each tier</p>
      </div>
      <div className="px-5 pt-4 pb-6" style={{ borderTop: "1px solid rgba(255,255,255,0.08)" }}><PrimaryBtn onClick={start}>Start game</PrimaryBtn></div>
    </Shell>
  );

  if (phase === "play") return (
    <Shell>
      <Header title={`Crosshairs · ${X_TIERS[tier].label}`} onBack={() => setPhase("setup")} />
      <div className="px-5">
        <StatCard vals={[`${cur + 1}/${total}`, curDist + " ft", holedSoFar]} labels={["BALL", "DISTANCE", "HOLED"]} centerColor={NAVY} />
        <div className="mt-3"><CrosshairGreen tier={tier} current={cur} results={results} /></div>
        <p className="text-center text-sm mt-2" style={{ color: DIM }}>
          Worth {Math.round(xPoints(tier, curDist))} points · a {levelShort(target)} holes {Math.round(makeRate(target, curDist) * 100)}% from here
        </p>
        <div className="mt-4 space-y-2">
          <button onClick={() => record("holed")} className="w-full rounded-full py-4 font-bold text-white text-lg" style={{ background: GREEN }}>Holed it</button>
          <button onClick={() => record("tapIn")} className="w-full rounded-full py-3.5 font-bold" style={{ border: `2px solid ${AMBER}`, color: AMBER }}>Missed, tap-in left</button>
          <button onClick={() => record("miss")} className="w-full rounded-full py-3.5 font-bold" style={{ border: `2px solid ${RED}`, color: RED }}>Missed, 3 ft+ left</button>
        </div>
        <div className="flex justify-center mt-4 pb-8 text-sm">
          <button onClick={() => setResults(results.slice(0, -1))} style={{ color: results.length ? DIM : "rgba(255,255,255,0.2)" }}>Undo last putt</button>
        </div>
      </div>
    </Shell>
  );

  const s = last, p = s.putts;
  const sDs = X_TIERS[s.tier].dists;
  const exp = sDs.reduce((a, d) => a + makeRate(target, d) * X_ARMS, 0);
  const d = s.holed - exp;
  return (
    <Shell>
      <div className="px-5 pt-6 pb-8">
        <h2 className="text-3xl font-bold text-white text-center">Crosshairs complete</h2>
        <div className="text-center mt-4">
          <div className="text-6xl font-bold" style={{ color: GREEN }}>{s.holed}<span className="text-3xl" style={{ color: DIM }}> / {p.length}</span></div>
          <div className="text-sm mt-1" style={{ color: DIM }}>holed · a {levelShort(target)} holes {exp.toFixed(1)}</div>
        </div>
        <div className="mt-5"><StatCard vals={[avg, s.score, best]} labels={["AVG", "SCORE", "BEST"]} /></div>
        <div className="mt-4"><CrosshairGreen tier={s.tier} current={-1} results={p.map((x) => x.outcome)} /></div>

        <CompareControls level={level} setLevel={setLevel} target={target} setTarget={setTarget} />

        <Panel title="RING BY RING">
          {sDs.map((dist, i) => {
            const at = p.filter((_, k) => Math.floor(k / X_ARMS) === i);
            const k = at.filter((x) => x.holed).length;
            const bench = makeRate(target, dist);
            const sg = at.reduce((a, x) => a + sgOf(x), 0);
            return (
              <div key={dist} className="flex items-center py-1.5">
                <span className="text-sm text-white w-12">{dist} ft</span>
                <span className="text-xs w-10" style={{ color: MUTED }}>{k}/{X_ARMS}</span>
                <Bar value={k / X_ARMS} benchmark={bench} color={k / X_ARMS >= bench ? GREEN : AMBER} />
                <span className="text-xs w-14 text-right" style={{ color: MUTED }}>{levelShort(target)} {Math.round(bench * 100)}%</span>
                <span className="text-sm font-bold w-14 text-right" style={{ color: level === "basic" ? (k ? GREEN : MUTED) : sg >= 0 ? GREEN : RED }}>
                  {level === "basic" ? `+${Math.round(xPoints(s.tier, dist) * k)}` : fmtSG(sg)}
                </span>
              </div>
            );
          })}
          <div className="flex justify-between pt-2 mt-2" style={{ borderTop: "1px solid rgba(255,255,255,0.1)" }}>
            <span className="text-sm text-white">vs a {levelLabel(target)}</span>
            <span className="text-sm font-bold" style={{ color: d >= 0 ? GREEN : RED }}>
              {d >= 0 ? "+" : "\u2212"}{Math.abs(d).toFixed(1)} putts
            </span>
          </div>
          <p className="text-xs mt-2" style={{ color: MUTED }}>
            White marker = how often a {levelLabel(target)} holes from that ring
            {level === "advanced" ? " · right column is strokes gained" : " · right column is points"}
          </p>
        </Panel>

        <SessionSG putts={p} target={target} level={level} />
      </div>
      <div className="px-5 pt-4 pb-6" style={{ borderTop: "1px solid rgba(255,255,255,0.08)" }}>
        <PrimaryBtn onClick={start}>Play again</PrimaryBtn>
        <GhostBtn onClick={() => setPhase("setup")}>Change tier</GhostBtn>
        <GhostBtn onClick={onExit}>Back to menu</GhostBtn>
      </div>
    </Shell>
  );
}

/* ============ GATE DRILL ============ */
/* This drill has no hole, so it has no strokes gained — see notes below.
   What it does have is geometry. Ball 42.67mm, gate 12 inches out:
   a 5cm gate leaves 3.66mm either side, which is a start line inside
   ±0.69°. The ball must finish within 32.7mm of the hole centre to drop,
   so ±0.69° is exactly the start-line precision a 9-footer demands. */
const BALL_MM = 42.67, HOLE_MM = 108, GATE_DIST_MM = 304.8;
const G_WIDTHS = [
  { mm: 60, label: "Wide", tag: "6.0 cm" },
  { mm: 50, label: "Standard", tag: "5.0 cm" },
  { mm: 45, label: "Tight", tag: "4.5 cm" },
];
const G_BALLS = 10;
const gateAngle = (mm) => (Math.atan(((mm - BALL_MM) / 2) / GATE_DIST_MM) * 180) / Math.PI;
const gateEquivFt = (mm) => ((HOLE_MM - BALL_MM) / 2) / Math.tan((gateAngle(mm) * Math.PI) / 180) / 304.8;
/* Start-line spread by level, in degrees. Estimates — the softest data here. */
const G_SIGMA = { tour: 0.5, 0: 0.85, 10: 1.25, 20: 1.65, 28: 2.0 };
function normCdf(z) {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989423 * Math.exp((-z * z) / 2);
  const p = d * t * (1.330274 * t * t * t * t - 1.821256 * t * t * t + 1.781478 * t * t - 0.356538 * t + 0.3193815);
  return z > 0 ? 1 - p : p;
}
function sigmaFor(lvl) {
  if (lvl === "tour") return G_SIGMA.tour;
  const k = [0, 10, 20, 28];
  let lo = 0, hi = 28;
  for (let i = 1; i < k.length; i++) if (lvl <= k[i]) { lo = k[i - 1]; hi = k[i]; break; }
  const t = hi === lo ? 0 : (lvl - lo) / (hi - lo);
  return G_SIGMA[lo] + t * (G_SIGMA[hi] - G_SIGMA[lo]);
}
const gatePassRate = (lvl, mm) => 2 * normCdf(gateAngle(mm) / sigmaFor(lvl)) - 1;

function GateGreen({ mm, current, results }) {
  const scale = 3.1, ballY = 250, gateY = 250 - 150;
  const half = (mm / 2) * scale * 0.55;
  return (
    <svg viewBox="0 0 300 300" className="w-full" style={{ maxHeight: 300 }}>
      <defs><linearGradient id="turf5" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#2F7D3E" /><stop offset="100%" stopColor="#1B4A26" />
      </linearGradient></defs>
      <rect width="300" height="300" rx="20" fill="url(#turf5)" />
      <line x1="150" y1={ballY} x2="150" y2="24" stroke="#fff" strokeWidth="1" strokeDasharray="3 6" opacity="0.4" />
      <line x1={150 - half} y1={gateY - 26} x2={150 - half} y2={gateY + 4} stroke="#fff" strokeWidth="3" strokeLinecap="round" />
      <line x1={150 + half} y1={gateY - 26} x2={150 + half} y2={gateY + 4} stroke="#fff" strokeWidth="3" strokeLinecap="round" />
      <circle cx={150 - half} cy={gateY + 4} r="2.5" fill="#fff" opacity="0.8" />
      <circle cx={150 + half} cy={gateY + 4} r="2.5" fill="#fff" opacity="0.8" />
      <text x="150" y={gateY - 36} textAnchor="middle" fill="#fff" fontSize="11" fontWeight="600" opacity="0.9">
        {(mm / 10).toFixed(1)} cm gate
      </text>
      <line x1="150" y1={ballY - 6} x2="150" y2={gateY + 10} stroke="#fff" strokeWidth="1" opacity="0.25" />
      <text x="168" y={(ballY + gateY) / 2} fill="#fff" fontSize="10" opacity="0.6">12 in</text>
      {results.map((r, i) => {
        const off = r === "through" ? 0 : r === "left" ? -half - 9 : half + 9;
        const jitter = ((i % 5) - 2) * 3;
        return <circle key={i} cx={150 + off + (r === "through" ? jitter : 0)} cy={gateY - 44 - (i % 3) * 13}
          r="4" fill={r === "through" ? GREEN : RED} opacity="0.85" />;
      })}
      <circle cx="150" cy={ballY} r="9" fill="#fff" />
      <text x="150" y={ballY + 28} textAnchor="middle" fill="#fff" fontSize="12" fontWeight="700">
        {current < G_BALLS ? `Ball ${current + 1}` : ""}
      </text>
    </svg>
  );
}

function GateGame({ onExit, onSave, history, target, setTarget }) {
  const [phase, setPhase] = useState("setup");
  const [mm, setMm] = useState(50);
  const [results, setResults] = useState([]);
  const [last, setLast] = useState(null);
  const cur = results.length;

  const hist = history.filter((h) => h.mm === mm);
  const avg = hist.length ? Math.round(hist.reduce((a, h) => a + h.score, 0) / hist.length) : "—";
  const best = hist.length ? Math.max(...hist.map((h) => h.score)) : "—";
  const bench = gatePassRate(target, mm);
  const start = () => { setResults([]); setPhase("play"); };

  function record(key) {
    const next = [...results, key];
    setResults(next);
    if (next.length === G_BALLS) {
      const passed = next.filter((r) => r === "through").length;
      const s = { game: "gate", mm, results: next, passed, score: passed * 100, at: Date.now() };
      setLast(s); onSave(s); setPhase("results");
    }
  }

  if (phase === "setup") return (
    <Shell>
      <Header title="Gate Drill" onBack={onExit} />
      <div className="px-5 pb-8">
        <p className="text-sm leading-relaxed mt-1" style={{ color: DIM }}>
          Two tees a gate's width apart, 12 inches in front of the ball. Ten putts — count how many roll through cleanly.
        </p>
        <div className="flex items-center gap-5 mt-3 text-sm" style={{ color: "#C6CDDB" }}><span>⏱ 10 min</span><span>⛳ Ball, Putter, 2 Tees</span></div>

        <div className="mt-5"><Toggle options={G_WIDTHS.map((w) => [String(w.mm), w.label])} value={String(mm)} onChange={(v) => setMm(Number(v))} /></div>
        <p className="mt-2.5 text-sm text-center" style={{ color: DIM }}>
          {G_WIDTHS.find((w) => w.mm === mm).tag} · start line inside ±{gateAngle(mm).toFixed(2)}°
        </p>

        <div className="mt-4"><GateGreen mm={mm} current={-1} results={[]} /></div>

        <Panel title="WHAT THIS GATE IS WORTH">
          <p className="text-sm leading-relaxed text-white">
            A ball is 42.7 mm wide, so a {(mm / 10).toFixed(1)} cm gate leaves {(((mm - BALL_MM) / 2)).toFixed(1)} mm either side.
            That's the same start-line accuracy it takes to hole from <b style={{ color: GREEN }}>{gateEquivFt(mm).toFixed(0)} feet</b>.
          </p>
          <div className="mt-3 pt-3" style={{ borderTop: "1px solid rgba(255,255,255,0.1)" }}>
            <div className="flex items-center py-1">
              <span className="text-sm text-white flex-1">A {levelLabel(target)} gets through</span>
              <span className="text-sm font-bold" style={{ color: GREEN }}>{(bench * G_BALLS).toFixed(1)} / 10</span>
            </div>
          </div>
          <div className="mt-3"><HandicapSelect target={target} setTarget={setTarget} /></div>
        </Panel>

        <div className="mt-4"><StatCard vals={[avg, hist.length ? hist[hist.length - 1].score : "—", best]} labels={["AVG", "LAST", "BEST"]} /></div>
        <p className="text-xs mt-3 text-center leading-relaxed" style={{ color: MUTED }}>
          No strokes gained on this one — there's no hole to gain them against. This measures start line only.
        </p>
      </div>
      <div className="px-5 pt-4 pb-6" style={{ borderTop: "1px solid rgba(255,255,255,0.08)" }}><PrimaryBtn onClick={start}>Start game</PrimaryBtn></div>
    </Shell>
  );

  if (phase === "play") return (
    <Shell>
      <Header title={`Gate Drill · ${(mm / 10).toFixed(1)} cm`} onBack={() => setPhase("setup")} />
      <div className="px-5">
        <StatCard vals={[`${cur + 1}/10`, results.filter((r) => r === "through").length, `${(bench * G_BALLS).toFixed(1)}`]}
          labels={["BALL", "THROUGH", levelShort(target).toUpperCase()]} centerColor={NAVY} />
        <div className="mt-3"><GateGreen mm={mm} current={cur} results={results} /></div>
        <div className="mt-3 space-y-2">
          <button onClick={() => record("through")} className="w-full rounded-full py-4 font-bold text-white text-lg" style={{ background: GREEN }}>Through the gate</button>
          <div className="flex gap-2">
            <button onClick={() => record("left")} className="flex-1 rounded-full py-3.5 font-bold" style={{ border: `2px solid ${RED}`, color: RED }}>Hit left tee</button>
            <button onClick={() => record("right")} className="flex-1 rounded-full py-3.5 font-bold" style={{ border: `2px solid ${RED}`, color: RED }}>Hit right tee</button>
          </div>
        </div>
        <div className="flex justify-center mt-4 pb-8 text-sm">
          <button onClick={() => setResults(results.slice(0, -1))} style={{ color: results.length ? DIM : "rgba(255,255,255,0.2)" }}>Undo last putt</button>
        </div>
      </div>
    </Shell>
  );

  const s = last;
  const L = s.results.filter((r) => r === "left").length;
  const R = s.results.filter((r) => r === "right").length;
  const b = gatePassRate(target, s.mm);
  const bias = L + R === 0 ? null : L > R * 2 ? "left" : R > L * 2 ? "right" : null;
  return (
    <Shell>
      <div className="px-5 pt-6 pb-8">
        <h2 className="text-3xl font-bold text-white text-center">Gate drill complete</h2>
        <div className="text-center mt-4">
          <div className="text-6xl font-bold" style={{ color: GREEN }}>{s.passed}<span className="text-3xl" style={{ color: DIM }}> / 10</span></div>
          <div className="text-sm mt-1" style={{ color: DIM }}>through the gate · a {levelShort(target)} gets {(b * G_BALLS).toFixed(1)}</div>
        </div>
        <div className="mt-5"><StatCard vals={[avg, s.score, best]} labels={["AVG", "SCORE", "BEST"]} /></div>
        <div className="mt-4"><GateGreen mm={s.mm} current={G_BALLS} results={s.results} /></div>

        <Panel title="WHERE THEY WENT">
          <div className="flex items-center justify-around text-center py-2">
            <div><div className="text-3xl font-bold" style={{ color: L ? RED : MUTED }}>{L}</div><div className="text-xs mt-1" style={{ color: MUTED }}>left</div></div>
            <div><div className="text-3xl font-bold" style={{ color: GREEN }}>{s.passed}</div><div className="text-xs mt-1" style={{ color: MUTED }}>through</div></div>
            <div><div className="text-3xl font-bold" style={{ color: R ? RED : MUTED }}>{R}</div><div className="text-xs mt-1" style={{ color: MUTED }}>right</div></div>
          </div>
          <div className="flex items-center pt-2 mt-1" style={{ borderTop: "1px solid rgba(255,255,255,0.1)" }}>
            <span className="text-sm text-white w-24">Pass rate</span>
            <Bar value={s.passed / G_BALLS} benchmark={b} color={s.passed / G_BALLS >= b ? GREEN : AMBER} />
            <span className="text-xs w-16 text-right" style={{ color: MUTED }}>{levelShort(target)} {Math.round(b * 100)}%</span>
          </div>
        </Panel>

        <Panel title="WHAT IT MEANS">
          <p className="text-sm leading-relaxed text-white">
            Getting through this gate takes a start line inside ±{gateAngle(s.mm).toFixed(2)}° — the accuracy a {gateEquivFt(s.mm).toFixed(0)}-footer demands.
            You managed it {s.passed} times in 10.
          </p>
          {bias && (
            <p className="text-sm mt-3 leading-relaxed" style={{ color: AMBER }}>
              {bias === "right"
                ? `${R} of your ${L + R} misses caught the right tee. On a putt the face is doing most of the work on start line, so that's a face sitting open at impact rather than a path problem.`
                : `${L} of your ${L + R} misses caught the left tee. That points at a face closing through impact rather than anything in the path.`}
            </p>
          )}
          {!bias && L + R > 0 && (
            <p className="text-sm mt-3 leading-relaxed" style={{ color: DIM }}>
              Your misses are split both ways, so this is dispersion rather than a bias — the face isn't consistently open or shut, it's just variable.
            </p>
          )}
        </Panel>
      </div>
      <div className="px-5 pt-4 pb-6" style={{ borderTop: "1px solid rgba(255,255,255,0.08)" }}>
        <PrimaryBtn onClick={start}>Play again</PrimaryBtn>
        <GhostBtn onClick={() => setPhase("setup")}>Change gate width</GhostBtn>
        <GhostBtn onClick={onExit}>Back to menu</GhostBtn>
      </div>
    </Shell>
  );
}

/* ============ DASHBOARD ============ */
/* Rules this screen now obeys:
   1. ONE reference point per screen — whatever the target dropdown says.
   2. Rates, not running totals. A cumulative figure grows with volume and
      tells you nothing about whether you're improving.
   3. Basic never shows a stroke. Advanced never shows a bare total. */
const ROUND_PUTTS = 30;

function Dashboard({ onExit, sessions, level, setLevel, target, setTarget, onReset }) {
  const [explain, setExplain] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const all = [...sessions.ladder, ...sessions.spiral, ...sessions.circle, ...sessions.crosshairs].sort((a, b) => a.at - b.at);
  const putts = all.flatMap((s) => s.putts);
  const idx = skillIndex(putts);
  /* Gate sessions are deliberately NOT in `all` or `putts`. They have no
     hole-out, so folding them into the make-rate fit would corrupt the index. */
  const gates = sessions.gate;
  const gateBalls = gates.reduce((a, g) => a + g.results.length, 0);
  const gateThrough = gates.reduce((a, g) => a + g.passed, 0);
  const gateLeft = gates.reduce((a, g) => a + g.results.filter((r) => r === "left").length, 0);
  const gateRight = gates.reduce((a, g) => a + g.results.filter((r) => r === "right").length, 0);
  const gateMm = gates.length ? gates[gates.length - 1].mm : 50;

  if (!putts.length && !gateBalls) return (
    <Shell>
      <Header title="Your putting" onBack={onExit} />
      <div className="px-5 py-16 text-center">
        <p className="text-white text-lg font-bold">Nothing to show yet</p>
        <p className="text-sm mt-2" style={{ color: DIM }}>Play any game and your numbers land here.</p>
      </div>
    </Shell>
  );

  const n = putts.length;
  const actHoled = putts.filter((p) => p.holed).length;
  const expHoled = putts.reduce((a, p) => a + makeRate(target, Math.min(15, p.station)), 0);
  const yourPct = actHoled / n, targetPct = expHoled / n;

  const sgYouPer = putts.reduce((a, p) => a + sgOf(p), 0) / n;
  const sgTgtPer = putts.reduce((a, p) => a + sgBaseline(target, Math.min(15, p.station)), 0) / n;
  const gapPerRound = (sgYouPer - sgTgtPer) * ROUND_PUTTS;

  const bands = BANDS.map((b) => {
    const at = putts.filter((p) => p.station > b.min && p.station <= b.max);
    const mid = at.length ? at.reduce((a, p) => a + p.station, 0) / at.length : (b.min + b.max) / 2;
    const gap = at.reduce((a, p) => a + sgOf(p) - sgBaseline(target, Math.min(15, p.station)), 0);
    return {
      ...b, n: at.length, holed: at.filter((p) => p.holed).length,
      rate: at.length ? at.filter((p) => p.holed).length / at.length : null,
      bench: makeRate(target, Math.min(15, mid)),
      gapPer: at.length ? gap / at.length : 0,
    };
  });
  const rated = bands.filter((b) => b.n >= 3);
  const weakest = rated.slice().sort((a, b) => (a.rate - a.bench) - (b.rate - b.bench))[0];
  const strongest = rated.slice().sort((a, b) => (b.rate - b.bench) - (a.rate - a.bench))[0];

  return (
    <Shell>
      <Header title="Your putting" onBack={onExit} />
      <div className="px-5 pb-8">
        <div className="text-center mt-2">
          {level === "basic" ? (
            <>
              <div className="text-sm" style={{ color: DIM }}>You're putting like a</div>
              <div className="text-6xl font-bold mt-1" style={{ color: GREEN }}>
                {idx ? idx.handicap : "—"}{idx && idx.capped ? "+" : ""}
              </div>
              <div className="text-sm mt-1" style={{ color: DIM }}>
                handicap · {n} putts{idx && idx.provisional ? " · still settling" : ""}
              </div>
            </>
          ) : (
            <>
              <div className="text-sm" style={{ color: DIM }}>Strokes gained vs a {levelLabel(target)}</div>
              <div className="text-6xl font-bold mt-1" style={{ color: gapPerRound >= 0 ? GREEN : RED }}>{fmtSG(gapPerRound)}</div>
              <div className="text-sm mt-1" style={{ color: DIM }}>per {ROUND_PUTTS} putts · {n} tracked</div>
            </>
          )}
        </div>

        <CompareControls level={level} setLevel={setLevel} target={target} setTarget={setTarget} />

        {level === "basic" ? (
          <Panel title="HOW OFTEN YOU HOLE OUT">
            <div className="flex items-center justify-around text-center">
              <div>
                <div className="text-4xl font-bold" style={{ color: GREEN }}>{Math.round(yourPct * 100)}%</div>
                <div className="text-xs mt-1" style={{ color: MUTED }}>you</div>
              </div>
              <div style={{ width: 1, height: 44, background: "rgba(255,255,255,0.15)" }} />
              <div>
                <div className="text-4xl font-bold" style={{ color: DIM }}>{Math.round(targetPct * 100)}%</div>
                <div className="text-xs mt-1" style={{ color: MUTED }}>a {levelShort(target)}</div>
              </div>
            </div>
            <p className="text-sm mt-4 text-center leading-relaxed" style={{ color: DIM }}>
              You've holed {actHoled} of {n} putts. A {levelLabel(target)} holes {expHoled.toFixed(0)}.
            </p>
          </Panel>
        ) : (
          <Panel title="AGAINST YOUR TARGET">
            <div className="flex justify-between py-1">
              <span className="text-sm text-white">You, vs tour</span>
              <span className="text-sm font-bold" style={{ color: sgYouPer >= 0 ? GREEN : RED }}>{fmtSG(sgYouPer * ROUND_PUTTS)}</span>
            </div>
            <div className="flex justify-between py-1">
              <span className="text-sm text-white">A {levelShort(target)}, vs tour</span>
              <span className="text-sm font-bold" style={{ color: DIM }}>{fmtSG(sgTgtPer * ROUND_PUTTS)}</span>
            </div>
            <div className="flex justify-between py-2 mt-1" style={{ borderTop: "1px solid rgba(255,255,255,0.1)" }}>
              <span className="text-sm text-white font-bold">Difference</span>
              <span className="text-sm font-bold" style={{ color: gapPerRound >= 0 ? GREEN : RED }}>{fmtSG(gapPerRound)}</span>
            </div>
            <p className="text-xs mt-2" style={{ color: MUTED }}>
              All figures per {ROUND_PUTTS} putts, so they don't drift as you play more.
            </p>
          </Panel>
        )}

        <Panel title={level === "basic" ? "BY DISTANCE" : "BY DISTANCE BAND"}>
          {bands.map((b) => (
            <div key={b.label} className="flex items-center py-1.5">
              <span className="text-sm text-white w-20">{b.label}</span>
              <span className="text-xs w-12" style={{ color: MUTED }}>{b.n ? `${b.holed}/${b.n}` : "—"}</span>
              <Bar value={b.rate || 0} benchmark={b.n ? b.bench : null} color={b.n && b.rate >= b.bench ? GREEN : AMBER} />
              <span className="text-xs w-14 text-right" style={{ color: MUTED }}>
                {b.n ? (level === "basic" ? `${Math.round(b.rate * 100)}%` : fmtSG(b.gapPer * ROUND_PUTTS)) : "—"}
              </span>
            </div>
          ))}
          <p className="text-xs mt-2" style={{ color: MUTED }}>
            White marker = what a {levelLabel(target)} holes from there
            {level === "advanced" ? ` · right column is strokes vs them per ${ROUND_PUTTS} putts` : ""}
          </p>
        </Panel>

        {level === "advanced" && (
          <Panel title="SESSIONS">
            {all.slice(-8).reverse().map((s, i) => {
              const g = s.putts.reduce((a, p) => a + sgOf(p) - sgBaseline(target, Math.min(15, p.station)), 0);
              return (
                <div key={i} className="flex items-center py-1.5">
                  <span className="text-sm text-white flex-1">
                    {s.game === "ladder" ? `Ladder · ${s.mode}` : s.game === "circle" ? `Circle · ${s.distance} ft` : s.game === "crosshairs" ? `Crosshairs · ${X_TIERS[s.tier].label}` : "Spiral Roll"}
                  </span>
                  <span className="text-xs w-14 text-right" style={{ color: MUTED }}>{s.putts.length} putts</span>
                  <span className="text-sm font-bold w-14 text-right" style={{ color: GREEN }}>{s.score}</span>
                  <span className="text-sm font-bold w-16 text-right" style={{ color: g >= 0 ? GREEN : RED }}>{fmtSG(g)}</span>
                </div>
              );
            })}
            <p className="text-xs mt-2" style={{ color: MUTED }}>Last column is strokes vs a {levelShort(target)} for that session</p>
          </Panel>
        )}

        {weakest && strongest && weakest !== strongest && (
          <p className="mt-5 text-sm italic text-center leading-relaxed" style={{ color: "#C6CDDB" }}>
            {level === "basic"
              ? `From ${weakest.label} you're holing ${Math.round(weakest.rate * 100)}% where a ${levelLabel(target)} holes ${Math.round(weakest.bench * 100)}%. That's the range worth practising.`
              : `Biggest leak is ${weakest.label} at ${fmtSG(weakest.gapPer * ROUND_PUTTS)} per ${ROUND_PUTTS} putts; best band is ${strongest.label} at ${fmtSG(strongest.gapPer * ROUND_PUTTS)}.`}
          </p>
        )}

        {gateBalls > 0 && (
          <Panel title="START LINE">
            <div className="flex items-center">
              <span className="text-sm text-white w-24">Through the gate</span>
              <span className="text-xs w-14" style={{ color: MUTED }}>{gateThrough}/{gateBalls}</span>
              <Bar value={gateThrough / gateBalls} benchmark={gatePassRate(target, gateMm)}
                color={gateThrough / gateBalls >= gatePassRate(target, gateMm) ? GREEN : AMBER} />
              <span className="text-xs w-16 text-right" style={{ color: MUTED }}>
                {levelShort(target)} {Math.round(gatePassRate(target, gateMm) * 100)}%
              </span>
            </div>
            <p className="text-xs mt-2 leading-relaxed" style={{ color: MUTED }}>
              {gateLeft + gateRight > 0
                ? `${gateLeft} left, ${gateRight} right. Kept separate from your putting handicap — the gate drill has no hole, so it can't contribute strokes gained.`
                : "Kept separate from your putting handicap — the gate drill has no hole, so it can't contribute strokes gained."}
            </p>
          </Panel>
        )}

        <button onClick={() => setExplain(!explain)} className="w-full mt-5 rounded-2xl px-4 py-3 text-left"
          style={{ background: "rgba(255,255,255,0.06)" }}>
          <div className="flex items-center justify-between">
            <span className="text-sm font-bold text-white">What do these numbers mean?</span>
            <span className="text-xl" style={{ color: GREEN }}>{explain ? "−" : "+"}</span>
          </div>
        </button>
        {explain && (
          <div className="mt-2 rounded-2xl px-4 py-4 text-sm leading-relaxed" style={{ background: "rgba(255,255,255,0.06)", color: DIM }}>
            {level === "basic" ? (
              <>
                <p><b className="text-white">Putting like a 12 handicap</b> means your make rate across every putt you've recorded is the closest match to how a 12 handicap putts. It isn't your golf handicap — it's your putting alone.</p>
                <p className="mt-3">The percentages are simply how often the ball goes in. Use the dropdown to pick who you want to measure against.</p>
                <p className="mt-3">Switch to Advanced when you want the same thing counted in strokes rather than putts.</p>
              </>
            ) : (
              <>
                <p><b className="text-white">Strokes gained</b> compares each putt to how many strokes a tour player would need from that distance. Hole a 10-footer and you gain about 0.6; miss a 3-footer and you lose nearly a full stroke.</p>
                <p className="mt-3">Every figure here is <b className="text-white">per {ROUND_PUTTS} putts</b>, roughly a round's worth, so it stays comparable as you record more. A raw running total would just grow.</p>
                <p className="mt-3">The headline is measured against your selected target, not against tour, so it reads zero when you're putting exactly like the player you picked.</p>
              </>
            )}
          </div>
        )}

        <button onClick={() => { if (confirmReset) { onReset(); setConfirmReset(false); } else setConfirmReset(true); }}
          className="w-full mt-3 rounded-2xl px-4 py-3 text-sm font-bold"
          style={{ background: "transparent", border: `1px solid ${confirmReset ? RED : "rgba(255,255,255,0.15)"}`, color: confirmReset ? RED : MUTED }}>
          {confirmReset ? "Tap again to erase every session" : "Clear all my data"}
        </button>

        <p className="mt-4 text-xs text-center leading-relaxed" style={{ color: MUTED }}>
          Tour baseline from Broadie's ShotLink expected-putts data. Amateur make rates by handicap are estimates pending the same sourcing pass as the chipping model.
        </p>
      </div>
    </Shell>
  );
}

/* ============ HOME ============ */
function Home({ go, sessions, level }) {
  const putts = [...sessions.ladder, ...sessions.spiral, ...sessions.circle, ...sessions.crosshairs].flatMap((s) => s.putts);
  const idx = skillIndex(putts);
  const totalSG = putts.reduce((a, p) => a + sgOf(p), 0);

  const Tile = ({ title, blurb, meta, onClick, art }) => (
    <button onClick={onClick} className="w-full rounded-2xl p-4 flex items-center gap-4 text-left mt-3"
      style={{ background: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.1)" }}>
      <div style={{ width: 64, height: 64, flexShrink: 0 }}>{art}</div>
      <div className="flex-1">
        <div className="text-white font-bold">{title}</div>
        <div className="text-xs mt-0.5 leading-snug" style={{ color: DIM }}>{blurb}</div>
        <div className="text-xs mt-1" style={{ color: GREEN }}>{meta}</div>
      </div>
      <span className="text-2xl" style={{ color: DIM }}>›</span>
    </button>
  );

  const ladderArt = (
    <svg viewBox="0 0 64 64" width="64" height="64">
      <rect width="64" height="64" rx="12" fill="#1B4A26" />
      {[0, 1, 2, 3, 4].map((i) => (
        <rect key={i} x={7 + i * 10} y={46 - i * 7} width="7" height={10 + i * 7} rx="2" fill={GREEN} opacity={0.45 + i * 0.13} />
      ))}
    </svg>
  );
  const spiralArt = (
    <svg viewBox="0 0 64 64" width="64" height="64">
      <rect width="64" height="64" rx="12" fill="#1B4A26" />
      <polyline fill="none" stroke={GREEN} strokeWidth="2" opacity="0.8"
        points={Array.from({ length: 60 }, (_, k) => {
          const u = 0.08 + (k / 59) * 0.92, r = 24 * u, th = -Math.PI / 2 + 1.15 * 2 * Math.PI * u;
          return `${(32 + r * Math.cos(th)).toFixed(1)},${(32 + r * Math.sin(th)).toFixed(1)}`;
        }).join(" ")} />
      <circle cx="32" cy="32" r="3.5" fill="#000" opacity="0.8" />
    </svg>
  );
  const circleArt = (
    <svg viewBox="0 0 64 64" width="64" height="64">
      <rect width="64" height="64" rx="12" fill="#1B4A26" />
      <circle cx="32" cy="32" r="20" fill="none" stroke="#fff" strokeWidth="1.2" strokeDasharray="3 4" opacity="0.45" />
      {Array.from({ length: 8 }, (_, i) => {
        const th = -Math.PI / 2 + (i / 8) * 2 * Math.PI;
        return <circle key={i} cx={32 + 20 * Math.cos(th)} cy={32 + 20 * Math.sin(th)} r="3.4" fill={GREEN} />;
      })}
      <circle cx="32" cy="32" r="3.5" fill="#000" opacity="0.8" />
    </svg>
  );

  const crossArt = (
    <svg viewBox="0 0 64 64" width="64" height="64">
      <rect width="64" height="64" rx="12" fill="#1B4A26" />
      {[0, 1, 2, 3].map((j) => {
        const th = -Math.PI / 2 + (j / 4) * 2 * Math.PI;
        return <line key={j} x1="32" y1="32" x2={32 + 24 * Math.cos(th)} y2={32 + 24 * Math.sin(th)} stroke="#fff" strokeWidth="1" opacity="0.35" />;
      })}
      {[9, 15, 21].map((r) => <circle key={r} cx="32" cy="32" r={r} fill="none" stroke="#fff" strokeWidth="0.8" strokeDasharray="2 3" opacity="0.3" />)}
      {[9, 15, 21].map((r) => [0, 1, 2, 3].map((j) => {
        const th = -Math.PI / 2 + (j / 4) * 2 * Math.PI;
        return <circle key={r + "-" + j} cx={32 + r * Math.cos(th)} cy={32 + r * Math.sin(th)} r="2.6" fill={GREEN} />;
      }))}
      <circle cx="32" cy="32" r="3.2" fill="#000" opacity="0.8" />
    </svg>
  );

  const gateArt = (
    <svg viewBox="0 0 64 64" width="64" height="64">
      <rect width="64" height="64" rx="12" fill="#1B4A26" />
      <line x1="32" y1="50" x2="32" y2="10" stroke="#fff" strokeWidth="1" strokeDasharray="2 3" opacity="0.4" />
      <line x1="25" y1="16" x2="25" y2="30" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" />
      <line x1="39" y1="16" x2="39" y2="30" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" />
      <circle cx="32" cy="46" r="5" fill={GREEN} />
    </svg>
  );

  return (
    <Shell>
      <div className="px-5 pt-6 pb-8">
        <div className="flex items-center justify-between">
          <h1 className="text-2xl font-bold text-white">Putting</h1>
          <div className="w-9 h-9 rounded-full" style={{ background: `linear-gradient(135deg, ${GREEN}, ${BLUE})` }} />
        </div>

        <button onClick={() => go("dashboard")} className="w-full rounded-2xl px-4 py-4 mt-4 text-left"
          style={{ background: "rgba(29,177,79,0.14)", border: `1px solid ${GREEN}` }}>
          <div className="flex items-center justify-between">
            <div>
              <div className="text-xs tracking-widest font-semibold" style={{ color: GREEN }}>YOUR PUTTING</div>
              <div className="text-white text-lg font-bold mt-1">
                {putts.length
                  ? (level === "basic" ? `Putting like a ${idx ? idx.handicap : "—"} handicap` : `${fmtSG(totalSG)} strokes gained`)
                  : "No sessions yet"}
              </div>
              <div className="text-xs mt-0.5" style={{ color: DIM }}>{putts.length} putts tracked</div>
            </div>
            <span className="text-2xl" style={{ color: GREEN }}>›</span>
          </div>
        </button>

        <div className="text-xs tracking-widest font-semibold mt-6" style={{ color: MUTED }}>GAMES</div>
        <Tile title="Putting Ladder" blurb="Climb 3 ft to 15 ft. Hole it or leave it inside the gate to move up." meta="15 min · Easy / Hard" onClick={() => go("ladder")} art={ladderArt} />
        <Tile title="Spiral Roll" blurb="One putt from each of 3 ft to 10 ft. Count how many you hole." meta="10 min · 8 putts" onClick={() => go("spiral")} art={spiralArt} />
        <Tile title="Circle Drill" blurb="Eight balls in a ring, all from one distance. Work your way round." meta="10 min · 3 to 10 ft" onClick={() => go("circle")} art={circleArt} />
        <Tile title="Crosshairs" blurb="Four balls at each of four distances, set on a crosshair." meta="15 min · 16 putts" onClick={() => go("crosshairs")} art={crossArt} />
        <Tile title="Gate Drill" blurb="Roll ten putts through a gate 12 inches out. Start line only." meta="10 min · 10 putts" onClick={() => go("gate")} art={gateArt} />
      </div>
    </Shell>
  );
}

/* ============ PERSISTENCE ============ */
/* Everything lives under one key so a single read on boot restores the lot.
   Bump STORE_KEY if the session shape ever changes incompatibly — old saves
   are then ignored rather than crashing the app on a field that moved. */
const STORE_KEY = "handygolf.putting.v1";
const EMPTY_SESSIONS = { ladder: [], spiral: [], circle: [], crosshairs: [], gate: [] };

function loadState() {
  if (typeof window === "undefined" || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(STORE_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw);
    const sessions = { ...EMPTY_SESSIONS };
    Object.keys(EMPTY_SESSIONS).forEach((k) => {
      if (Array.isArray(p.sessions?.[k])) sessions[k] = p.sessions[k];
    });
    return {
      sessions,
      level: p.level === "advanced" ? "advanced" : "basic",
      target: p.target === "tour" ? "tour" : Number.isFinite(p.target) ? p.target : 10,
    };
  } catch {
    return null; // corrupt or unreadable save — start clean rather than crash
  }
}

function saveState(state) {
  if (typeof window === "undefined" || !window.localStorage) return;
  try {
    window.localStorage.setItem(STORE_KEY, JSON.stringify(state));
  } catch {
    /* private browsing or quota full — the app still works for this session */
  }
}

/* ============ APP ============ */
export default function HandyGolfPutting() {
  const boot = useMemo(() => loadState(), []);
  const [screen, setScreen] = useState("home");
  const [level, setLevel] = useState(boot?.level ?? "basic");
  const [target, setTarget] = useState(boot?.target ?? 10);
  const [sessions, setSessions] = useState(boot?.sessions ?? EMPTY_SESSIONS);

  useEffect(() => { saveState({ sessions, level, target }); }, [sessions, level, target]);

  const save = (s) => setSessions((prev) => ({ ...prev, [s.game]: [...prev[s.game], s] }));
  const reset = () => setSessions(EMPTY_SESSIONS);
  const prefs = { level, setLevel, target, setTarget };

  if (screen === "ladder") return <LadderGame onExit={() => setScreen("home")} onSave={save} history={sessions.ladder} {...prefs} />;
  if (screen === "spiral") return <SpiralGame onExit={() => setScreen("home")} onSave={save} history={sessions.spiral} {...prefs} />;
  if (screen === "circle") return <CircleGame onExit={() => setScreen("home")} onSave={save} history={sessions.circle} {...prefs} />;
  if (screen === "crosshairs") return <CrosshairsGame onExit={() => setScreen("home")} onSave={save} history={sessions.crosshairs} {...prefs} />;
  if (screen === "gate") return <GateGame onExit={() => setScreen("home")} onSave={save} history={sessions.gate} target={target} setTarget={setTarget} />;
  if (screen === "dashboard") return <Dashboard onExit={() => setScreen("home")} sessions={sessions} onReset={reset} {...prefs} />;
  return <Home go={setScreen} sessions={sessions} level={level} />;
}
