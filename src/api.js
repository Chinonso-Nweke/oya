const crypto = require("crypto");
const express = require("express");
const { pool } = require("./db");
const { summarise } = require("./trust");
const { journeys, haversine, PREFS } = require("./routing");
const { rateLimit } = require("./rateLimit");
const auth = require("./auth");

const router = express.Router();
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const MODES = ["danfo", "bus", "brt", "keke", "okada", "taxi", "train", "ferry"];
const KINDS = ["stop", "terminal", "brt", "rail", "jetty", "landmark"];
const clean = (s, max) => String(s || "").replace(/\s+/g, " ").trim().slice(0, max);
const titleCase = (s) => s.toLowerCase().replace(/(^|[\s-])([a-z])/g, (m, a, b) => a + b.toUpperCase());
const bad = (msg) => Object.assign(new Error(msg), { status: 400 });
const num = (v) => (v === "" || v == null ? null : Number(v));

function deviceHash(req) {
  const raw = String(req.get("X-Device") || "");
  if (!/^[A-Za-z0-9_-]{20,80}$/.test(raw)) return null;
  return crypto.createHash("sha256").update(process.env.DEVICE_SALT + raw).digest("hex");
}
function needDevice(req, res, next) {
  const d = req.user ? auth.userKey(req.user.id) : deviceHash(req);
  if (!d) return res.status(400).json({ error: "Missing device id. Reload the app and try again." });
  req.device = d; next();
}
const slow = rateLimit({ windowMs: 60 * 60 * 1000, max: 60, message: "You are adding things very fast. Please try again in a while." });

const stopOut = (s) => ({ id: s.id, name: s.name, kind: s.kind, area: s.area, landmark: s.landmark, lat: s.lat, lng: s.lng });

async function legsWithTrust() {
  const { rows: legs } = await pool.query("SELECT * FROM oya_legs");
  const { rows: reps } = await pool.query("SELECT leg_id, device, kind, fare, minutes, created_at FROM oya_reports");
  const by = new Map();
  for (const r of reps) { if (!by.has(r.leg_id)) by.set(r.leg_id, []); by.get(r.leg_id).push(r); }
  return legs.map((l) => {
    const t = summarise(by.get(l.id) || []);
    return { id: l.id, from: l.from_stop, to: l.to_stop, mode: l.mode, vehicle: l.vehicle, group: l.route_group || null, ...t, fare: t.fare, minutes: t.minutes || 20, source: l.source };
  });
}

router.use(auth.attachUser);
router.use("/auth", auth.router);
router.get("/health", (req, res) => res.json({ ok: true }));

// ---- stops ----
router.get("/stops", wrap(async (req, res) => {
  const q = clean(req.query.q, 60).toLowerCase().replace(/[%_]/g, "");
  const near = req.query.lat && req.query.lng ? { lat: Number(req.query.lat), lng: Number(req.query.lng) } : null;
  let rows;
  if (q) {
    // Names that start with what you typed come first, then names that contain it, then area and landmark matches.
    ({ rows } = await pool.query(
      `SELECT * FROM oya_stops WHERE lower(name) LIKE $1 OR lower(area) LIKE $1 OR lower(landmark) LIKE $1
       ORDER BY (lower(name) LIKE $2) DESC, (lower(name) LIKE $1) DESC, name LIMIT 30`, ["%" + q + "%", q + "%"]));
  } else if (req.query.popular) {
    // Busiest stops: the ones with the most rides leaving or arriving.
    ({ rows } = await pool.query(
      `SELECT s.*, count(l.id) AS n FROM oya_stops s LEFT JOIN oya_legs l ON l.from_stop = s.id OR l.to_stop = s.id
       GROUP BY s.id ORDER BY n DESC, s.name LIMIT 8`));
  } else {
    ({ rows } = await pool.query("SELECT * FROM oya_stops ORDER BY name LIMIT 500"));
  }
  let out = rows.map(stopOut);
  if (near && Number.isFinite(near.lat) && Number.isFinite(near.lng)) {
    out = out.map((s) => ({ ...s, meters: Math.round(haversine(near, s)) }));
    if (!q && !req.query.popular) out.sort((a, b) => a.meters - b.meters);
    if (req.query.limit) out = out.slice(0, Math.min(20, Number(req.query.limit) || 20));
  }
  res.json({ stops: out });
}));

router.post("/stops", needDevice, slow, wrap(async (req, res) => {
  const name = titleCase(clean(req.body.name, 60));
  const lat = Number(req.body.lat), lng = Number(req.body.lng);
  if (name.length < 3) throw bad("Give the stop a name of at least 3 letters.");
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < 6.2 || lat > 6.8 || lng < 2.6 || lng > 4.0) throw bad("That place is outside the Lagos area.");
  const kind = KINDS.includes(req.body.kind) ? req.body.kind : "stop";
  // Do not create a twin of a stop that is already there with the same name within 150 m.
  const { rows: same } = await pool.query("SELECT * FROM oya_stops WHERE lower(name) = lower($1)", [name]);
  const twin = same.find((s) => haversine({ lat, lng }, s) < 150);
  if (twin) return res.json({ stop: stopOut(twin), existing: true });
  const { rows } = await pool.query("INSERT INTO oya_stops (name, kind, area, landmark, lat, lng, device) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *",
    [name, kind, titleCase(clean(req.body.area, 40)), clean(req.body.landmark, 100), lat, lng, req.device]);
  res.status(201).json({ stop: stopOut(rows[0]) });
}));

// ---- rides (legs) ----
router.get("/legs", wrap(async (req, res) => {
  const stop = Number(req.query.stop) || 0;
  let legs = await legsWithTrust();
  if (stop) legs = legs.filter((l) => l.from === stop || l.to === stop);
  res.json({ legs });
}));

// Add a ride, or add your report to a ride that already exists.
router.post("/legs", needDevice, slow, wrap(async (req, res) => {
  const from = Number(req.body.from), to = Number(req.body.to);
  const mode = String(req.body.mode || ""), vehicle = titleCase(clean(req.body.vehicle, 50));
  const fare = num(req.body.fare), minutes = num(req.body.minutes);
  if (!from || !to || from === to) throw bad("Choose two different stops.");
  if (!MODES.includes(mode)) throw bad("Choose how you travelled: danfo, bus, BRT, keke, okada, taxi, train or ferry.");
  if (fare == null || !Number.isFinite(fare) || fare < 0 || fare > 100000) throw bad("Enter the fare you paid in naira. Enter 0 if it was free.");
  if (minutes != null && (!Number.isFinite(minutes) || minutes < 1 || minutes > 600)) throw bad("Journey time must be between 1 and 600 minutes.");
  const { rows: st } = await pool.query("SELECT id FROM oya_stops WHERE id = ANY($1)", [[from, to]]);
  if (st.length !== 2) throw bad("One of those stops does not exist.");
  const { rows } = await pool.query(
    `INSERT INTO oya_legs (from_stop, to_stop, mode, vehicle, route_group, device) VALUES ($1,$2,$3,$4,$5,$6)
     ON CONFLICT (from_stop, to_stop, mode, vehicle) DO UPDATE SET mode = EXCLUDED.mode RETURNING *, (xmax = 0) AS created`,
    [from, to, mode, vehicle, titleCase(clean(req.body.group, 40)), req.device]);
  await pool.query("INSERT INTO oya_reports (leg_id, device, kind, fare, minutes) VALUES ($1,$2,$3,$4,$5)", [rows[0].id, req.device, rows[0].created ? "submit" : "confirm", Math.round(fare), minutes == null ? null : Math.round(minutes)]);
  res.status(rows[0].created ? 201 : 200).json({ id: rows[0].id, created: rows[0].created });
}));

router.post("/legs/:id/confirm", needDevice, slow, wrap(async (req, res) => {
  const id = Number(req.params.id) || 0;
  const fare = num(req.body.fare), minutes = num(req.body.minutes);
  const { rows } = await pool.query("SELECT id FROM oya_legs WHERE id = $1", [id]);
  if (!rows.length) return res.status(404).json({ error: "Ride not found." });
  if (fare != null && (!Number.isFinite(fare) || fare < 0 || fare > 100000)) throw bad("That fare does not look right.");
  await pool.query("INSERT INTO oya_reports (leg_id, device, kind, fare, minutes) VALUES ($1,$2,'confirm',$3,$4)", [id, req.device, fare == null ? null : Math.round(fare), minutes == null ? null : Math.round(minutes)]);
  res.json({ ok: true });
}));

router.post("/legs/:id/flag", needDevice, slow, wrap(async (req, res) => {
  const id = Number(req.params.id) || 0;
  const { rows } = await pool.query("SELECT id FROM oya_legs WHERE id = $1", [id]);
  if (!rows.length) return res.status(404).json({ error: "Ride not found." });
  await pool.query("INSERT INTO oya_reports (leg_id, device, kind, note) VALUES ($1,$2,'flag',$3)", [id, req.device, clean(req.body.note, 140)]);
  res.json({ ok: true });
}));

// ---- find a journey ----
router.get("/journey", wrap(async (req, res) => {
  const point = (p, s) => (s ? { stopId: Number(s) } : { lat: Number(req.query[p + "lat"]), lng: Number(req.query[p + "lng"]) });
  const from = point("from", req.query.fromStop), to = point("to", req.query.toStop);
  for (const p of [from, to]) if (!p.stopId && (!Number.isFinite(p.lat) || !Number.isFinite(p.lng))) throw bad("Choose where you are and where you are going.");
  const { rows: stops } = await pool.query("SELECT * FROM oya_stops");
  const legs = (await legsWithTrust()).filter((l) => l.status !== "disputed");
  const wanted = PREFS.includes(req.query.pref) ? [req.query.pref, ...PREFS.filter((p) => p !== req.query.pref)] : PREFS;
  const r = journeys(stops.map(stopOut), legs, from, to, wanted);
  const names = new Map(stops.map((s) => [s.id, stopOut(s)]));
  for (const o of r.options) for (const s of o.steps) { for (const k of ["board", "alight", "toStop", "fromStop"]) if (s[k]) s[k + "Info"] = names.get(s[k]); }
  res.json(r);
}));

// ---- contributors ----
router.get("/me", needDevice, wrap(async (req, res) => {
  const { rows } = await pool.query("SELECT kind, count(*)::int n FROM oya_reports WHERE device=$1 GROUP BY kind", [req.device]);
  const { rows: sr } = await pool.query("SELECT count(*)::int n FROM oya_stops WHERE device=$1", [req.device]);
  const c = Object.fromEntries(rows.map((r) => [r.kind, r.n]));
  const points = (c.submit || 0) * 10 + (c.confirm || 0) * 3 + (c.flag || 0) * 1 + sr[0].n * 5;
  const badge = points >= 200 ? "Lagos Navigator" : points >= 80 ? "Route Master" : points >= 30 ? "Regular" : points >= 1 ? "Newcomer" : "No contributions yet";
  res.json({ points, badge, rides: (c.submit || 0), confirmations: (c.confirm || 0), stops: sr[0].n });
}));

router.get("/stats", wrap(async (req, res) => {
  const [a, b, c] = await Promise.all([pool.query("SELECT count(*)::int n FROM oya_stops"), pool.query("SELECT count(*)::int n FROM oya_legs"), pool.query("SELECT count(DISTINCT device)::int n FROM oya_reports")]);
  const legs = await legsWithTrust();
  res.json({ stops: a.rows[0].n, rides: b.rows[0].n, contributors: c.rows[0].n, verified: legs.filter((l) => l.status === "verified").length });
}));

// ---- bulk import for a field team (needs the admin token) ----
router.post("/admin/import", wrap(async (req, res) => {
  const tok = process.env.ADMIN_TOKEN;
  if (!tok || tok.length < 16 || req.get("X-Admin") !== tok) return res.status(403).json({ error: "Not allowed." });
  const rows = Array.isArray(req.body.rows) ? req.body.rows.slice(0, 2000) : [];
  const dev = crypto.createHash("sha256").update("import").digest("hex");
  let legs = 0, stops = 0; const errors = [];
  const stopFor = async (name, lat, lng, landmark) => {
    name = titleCase(clean(name, 60)); lat = Number(lat); lng = Number(lng);
    if (name.length < 3 || !(lat >= 6.2 && lat <= 6.8 && lng >= 2.6 && lng <= 4.0)) throw new Error("bad stop " + name);
    const { rows: same } = await pool.query("SELECT * FROM oya_stops WHERE lower(name)=lower($1)", [name]);
    const t = same.find((s) => haversine({ lat, lng }, s) < 150);
    if (t) return t.id;
    const { rows: ins } = await pool.query("INSERT INTO oya_stops (name, lat, lng, landmark, device) VALUES ($1,$2,$3,$4,$5) RETURNING id", [name, lat, lng, clean(landmark, 100), dev]);
    stops++; return ins[0].id;
  };
  for (const [i, r] of rows.entries()) {
    try {
      if (!MODES.includes(r.mode)) throw new Error("bad mode " + r.mode);
      const fare = Number(r.fare); if (!Number.isFinite(fare) || fare < 0) throw new Error("bad fare");
      const a = await stopFor(r.board_name, r.board_lat, r.board_lng, r.board_landmark), b = await stopFor(r.alight_name, r.alight_lat, r.alight_lng, r.alight_landmark);
      if (a === b) throw new Error("same stop");
      const { rows: l } = await pool.query("INSERT INTO oya_legs (from_stop,to_stop,mode,vehicle,route_group,device,source) VALUES ($1,$2,$3,$4,$5,$6,'import') ON CONFLICT (from_stop,to_stop,mode,vehicle) DO UPDATE SET mode=EXCLUDED.mode RETURNING id", [a, b, r.mode, titleCase(clean(r.vehicle, 50)), titleCase(clean(r.group, 40)), dev]);
      await pool.query("INSERT INTO oya_reports (leg_id,device,kind,fare,minutes) VALUES ($1,$2,'submit',$3,$4)", [l[0].id, dev + i, Math.round(fare), r.minutes ? Math.round(Number(r.minutes)) : null]);
      legs++;
    } catch (e) { errors.push({ row: i + 1, error: e.message }); }
  }
  res.json({ legs, stops, errors });
}));

module.exports = { router };
