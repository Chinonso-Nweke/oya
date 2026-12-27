// Journey finder. Pure code: give it stops and rides, get back step-by-step journeys.
const WALK_KMH = 4.5;
const MAX_WALK_M = 450;      // longest walk allowed between two stops when changing vehicles
const MAX_ENDPOINT_WALK_M = 900; // longest walk from where you are, or to where you go

function haversine(a, b) {
  const R = 6371000, rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}
const walkMin = (m) => Math.max(1, Math.round((m / 1000 / WALK_KMH) * 60));

// How each preference scores a journey: lower is better.
const WEIGHTS = {
  easiest:  { time: 1, walk: 2, transfer: 8, fare: 0 },
  fastest:  { time: 1, walk: 1, transfer: 3, fare: 0 },
  cheapest: { time: 0.4, walk: 0.8, transfer: 4, fare: 0.12 },
  fewest:   { time: 0.3, walk: 1, transfer: 30, fare: 0 },
};
const PREFS = Object.keys(WEIGHTS);
const LABEL = { easiest: "Easiest", fastest: "Fastest", cheapest: "Affordable", fewest: "Fewest changes" };

function build(stops, legs) {
  const byId = new Map(stops.map((s) => [s.id, s]));
  const out = new Map(); // stopId -> [{type, to, leg?, m?}]
  const add = (id, e) => { if (!out.has(id)) out.set(id, []); out.get(id).push(e); };
  for (const l of legs) { if (byId.has(l.from) && byId.has(l.to)) add(l.from, { type: "ride", to: l.to, leg: l }); }
  for (let i = 0; i < stops.length; i++) for (let j = i + 1; j < stops.length; j++) {
    const m = haversine(stops[i], stops[j]);
    if (m <= MAX_WALK_M) { add(stops[i].id, { type: "walk", to: stops[j].id, m }); add(stops[j].id, { type: "walk", to: stops[i].id, m }); }
  }
  return { byId, out, stops };
}

function nearby(graph, point, maxM = MAX_ENDPOINT_WALK_M, limit = 4) {
  return graph.stops.map((s) => ({ stop: s, m: haversine(point, s) })).filter((x) => x.m <= maxM).sort((a, b) => a.m - b.m).slice(0, limit);
}

// Dijkstra over (stop, vehicle you are sitting in). Starting points can be several nearby stops.
function search(graph, starts, goals, pref, banned = new Set()) {
  const w = WEIGHTS[pref], goalMap = new Map(goals.map((g) => [g.stop.id, g.m]));
  const best = new Map(), heap = [];
  const push = (n) => { heap.push(n); heap.sort((a, b) => a.score - b.score); };
  for (const s of starts) push({ score: w.walk * walkMin(s.m), stop: s.stop.id, leg: null, time: walkMin(s.m), walk: walkMin(s.m), fare: 0, transfers: 0, path: [{ type: "walk", to: s.stop.id, m: s.m, start: true }] });
  let guard = 0;
  while (heap.length && guard++ < 60000) {
    const n = heap.shift(), key = n.stop + "|" + (n.leg ? n.leg.id : "");
    if (best.has(key) && best.get(key) <= n.score) continue; best.set(key, n.score);
    if (goalMap.has(n.stop)) {
      const fin = goalMap.get(n.stop), t = walkMin(fin);
      return { ...n, time: n.time + t, walk: n.walk + t, score: n.score + w.walk * t, path: [...n.path, { type: "walk", to: null, m: fin, end: true }] };
    }
    for (const e of graph.out.get(n.stop) || []) {
      if (e.type === "ride") {
        if (banned.has(e.leg.id)) continue;
        const stay = n.leg && n.leg.id === e.leg.id;
        const sameRoute = n.leg && n.leg.vehicle === e.leg.vehicle && n.leg.mode === e.leg.mode && n.leg.group === e.leg.group && e.leg.group;
        const change = n.leg && !stay && !sameRoute ? 1 : 0; // a second ride after a walk is a change too
        const board = !n.leg || change ? 1 : 0;
        const t = e.leg.minutes, f = e.leg.fare ?? 0;
        const extraFare = n.leg && sameRoute ? 0 : f;
        const transfers = n.transfers + (n.leg ? change : 0);
        push({ score: n.score + w.time * t + w.fare * extraFare + (n.leg ? w.transfer * change : 0), stop: e.to, leg: e.leg, time: n.time + t + (board && n.leg ? 4 : 0), walk: n.walk, fare: n.fare + extraFare, transfers, path: [...n.path, { type: "ride", to: e.to, leg: e.leg }] });
      } else {
        const t = walkMin(e.m);
        push({ score: n.score + w.walk * t + (n.leg ? w.transfer * 0.5 : 0), stop: e.to, leg: null, time: n.time + t, walk: n.walk + t, fare: n.fare, transfers: n.transfers + (n.leg ? 1 : 0), path: [...n.path, { type: "walk", to: e.to, m: e.m, from: n.stop }] });
      }
    }
  }
  return null;
}

// Merge consecutive rides on one leg-chain into plain instructions.
function toSteps(graph, res, from) {
  const steps = []; let cur = from;
  for (const p of res.path) {
    if (p.type === "walk") {
      if (p.start) { cur = p.to; steps.push({ kind: "walk", minutes: walkMin(p.m), meters: Math.round(p.m), toStop: p.to, text: p.m < 30 ? null : "Walk to" }); }
      else if (p.end) steps.push({ kind: "walk", minutes: walkMin(p.m), meters: Math.round(p.m), toStop: null, final: true });
      else { steps.push({ kind: "walk", minutes: walkMin(p.m), meters: Math.round(p.m), fromStop: p.from, toStop: p.to }); cur = p.to; }
    } else {
      const last = steps[steps.length - 1];
      if (last && last.kind === "ride" && last.legIds.includes(p.leg.id) === false && last.vehicle === p.leg.vehicle && last.mode === p.leg.mode && last.group && last.group === p.leg.group && last.alight === cur) {
        last.alight = p.to; last.minutes += p.leg.minutes; last.legIds.push(p.leg.id); last.stops += 1;
      } else steps.push({ kind: "ride", mode: p.leg.mode, vehicle: p.leg.vehicle, group: p.leg.group, board: cur, alight: p.to, minutes: p.leg.minutes, fare: p.leg.fare, status: p.leg.status, stale: p.leg.stale, lastVerified: p.leg.lastVerified, legIds: [p.leg.id], stops: 1 });
      cur = p.to;
    }
  }
  return steps.filter((s) => s.kind !== "walk" || s.meters >= 30);
}

function journeys(stops, legs, from, to, wanted) {
  const graph = build(stops, legs);
  const starts = from.stopId ? [{ stop: graph.byId.get(from.stopId), m: 0 }] : nearby(graph, from);
  const goals = to.stopId ? [{ stop: graph.byId.get(to.stopId), m: 0 }] : nearby(graph, to);
  if (!starts.length || !goals.length) return { options: [], reason: !starts.length ? "no-stop-near-start" : "no-stop-near-end" };
  const options = [], seen = new Set();
  for (const pref of wanted || PREFS) {
    const r = search(graph, starts, goals, pref);
    if (!r) continue;
    const sig = r.path.filter((p) => p.type === "ride").map((p) => p.leg.id).join(",") + "/" + r.path[0].to;
    const prev = options.find((o) => o.sig === sig);
    if (prev) { prev.tags.push(LABEL[pref]); continue; }
    const steps = toSteps(graph, r, null);
    const fares = steps.filter((s) => s.kind === "ride");
    options.push({ sig, tags: [LABEL[pref]], minutes: r.time, walkMinutes: r.walk, changes: Math.max(0, fares.length - 1), fare: fares.every((s) => s.fare != null) ? r.fare : null, fareKnown: fares.filter((s) => s.fare != null).length, steps, weakest: fares.some((s) => s.status === "community" || s.stale) });
    seen.add(sig);
  }
  options.forEach((o) => delete o.sig);
  return { options };
}

module.exports = { journeys, haversine, build, nearby, walkMin, PREFS, LABEL, MAX_WALK_M, MAX_ENDPOINT_WALK_M };
