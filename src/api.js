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
const TABLES = { stop: "oya_stops", leg: "oya_legs", place: "oya_places" };
const slow = rateLimit({ windowMs: 60 * 60 * 1000, max: 60, message: "You are adding things very fast. Please try again in a while." });

const stopOut = (s) => ({ id: s.id, name: s.name, kind: s.kind, area: s.area, landmark: s.landmark, lat: s.lat, lng: s.lng });

const PERIODS = ["peak", "day", "night"];
// Lagos is UTC+1 all year. Rush hour: weekdays 6-10am and 4-8pm. Night: 9pm-5am.
function periodNow(d = new Date()) {
  const l = new Date(+d + 3600000), h = l.getUTCHours(), wd = l.getUTCDay() >= 1 && l.getUTCDay() <= 5;
  if (h >= 21 || h < 5) return "night";
  if (wd && ((h >= 6 && h < 10) || (h >= 16 && h < 20))) return "peak";
  return "day";
}
async function legsWithTrust(period = "any") {
  const { rows: legs } = await pool.query("SELECT l.* FROM oya_legs l JOIN oya_stops a ON a.id=l.from_stop JOIN oya_stops b ON b.id=l.to_stop WHERE NOT l.hidden AND NOT a.hidden AND NOT b.hidden");
  const { rows: reps } = await pool.query("SELECT leg_id, device, kind, fare, minutes, period, created_at FROM oya_reports");
  const by = new Map();
  for (const r of reps) { if (!by.has(r.leg_id)) by.set(r.leg_id, []); by.get(r.leg_id).push(r); }
  return legs.map((l) => {
    const t = summarise(by.get(l.id) || [], Date.now(), period);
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
      `SELECT * FROM oya_stops WHERE NOT hidden AND (lower(name) LIKE $1 OR lower(area) LIKE $1 OR lower(landmark) LIKE $1)
       ORDER BY (lower(name) LIKE $2) DESC, (lower(name) LIKE $1) DESC, name LIMIT 30`, ["%" + q + "%", q + "%"]));
  } else if (req.query.popular) {
    // Busiest stops: the ones with the most rides leaving or arriving.
    ({ rows } = await pool.query(
      `SELECT s.*, count(l.id) AS n FROM oya_stops s LEFT JOIN oya_legs l ON l.from_stop = s.id OR l.to_stop = s.id
       WHERE NOT s.hidden GROUP BY s.id ORDER BY n DESC, s.name LIMIT 8`));
  } else {
    ({ rows } = await pool.query("SELECT * FROM oya_stops WHERE NOT hidden ORDER BY name LIMIT 500"));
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
  const period = PERIODS.includes(req.body.period) ? req.body.period : "any";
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
  await pool.query("INSERT INTO oya_reports (leg_id, device, kind, fare, minutes, period) VALUES ($1,$2,$3,$4,$5,$6)", [rows[0].id, req.device, rows[0].created ? "submit" : "confirm", Math.round(fare), minutes == null ? null : Math.round(minutes), period]);
  res.status(rows[0].created ? 201 : 200).json({ id: rows[0].id, created: rows[0].created });
}));

router.post("/legs/:id/confirm", needDevice, slow, wrap(async (req, res) => {
  const id = Number(req.params.id) || 0;
  const fare = num(req.body.fare), minutes = num(req.body.minutes);
  const { rows } = await pool.query("SELECT id FROM oya_legs WHERE id = $1", [id]);
  if (!rows.length) return res.status(404).json({ error: "Ride not found." });
  if (fare != null && (!Number.isFinite(fare) || fare < 0 || fare > 100000)) throw bad("That fare does not look right.");
  await pool.query("INSERT INTO oya_reports (leg_id, device, kind, fare, minutes, period) VALUES ($1,$2,'confirm',$3,$4,$5)", [id, req.device, fare == null ? null : Math.round(fare), minutes == null ? null : Math.round(minutes), PERIODS.includes(req.body.period) ? req.body.period : "any"]);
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
  const { rows: stops } = await pool.query("SELECT * FROM oya_stops WHERE NOT hidden");
  const period = PERIODS.includes(req.query.when) ? req.query.when : periodNow();
  const legs = (await legsWithTrust(period)).filter((l) => l.status !== "disputed");
  const wanted = PREFS.includes(req.query.pref) ? [req.query.pref, ...PREFS.filter((p) => p !== req.query.pref)] : PREFS;
  const r = journeys(stops.map(stopOut), legs, from, to, wanted);
  const names = new Map(stops.map((s) => [s.id, stopOut(s)]));
  for (const o of r.options) for (const s of o.steps) { for (const k of ["board", "alight", "toStop", "fromStop"]) if (s[k]) s[k + "Info"] = names.get(s[k]); }
  // Recent rider notes (last 3 hours) on each ride in the answer.
  const ids = [...new Set(r.options.flatMap((o) => o.steps.flatMap((s) => s.legIds || [])))];
  if (ids.length) {
    const { rows: nr } = await pool.query("SELECT leg_id, kind, count(DISTINCT device)::int n, max(created_at) latest FROM oya_notes WHERE leg_id = ANY($1) AND created_at > now() - interval '3 hours' GROUP BY leg_id, kind", [ids]);
    for (const o of r.options) for (const s of o.steps) if (s.legIds) s.notes = nr.filter((n) => s.legIds.includes(n.leg_id)).map((n) => ({ kind: n.kind, people: n.n, minutesAgo: Math.max(0, Math.round((Date.now() - +new Date(n.latest)) / 60000)) }));
  }
  r.period = period;
  res.json(r);
}));

// ---- live notes: "heavy traffic", "long queue" ... they disappear after 3 hours ----
router.post("/legs/:id/note", needDevice, slow, wrap(async (req, res) => {
  const id = Number(req.params.id) || 0, kind = String(req.body.kind || "");
  if (!["traffic", "queue", "not_running", "closed"].includes(kind)) throw bad("Choose what is happening.");
  const { rows } = await pool.query("SELECT id FROM oya_legs WHERE id=$1 AND NOT hidden", [id]);
  if (!rows.length) return res.status(404).json({ error: "Ride not found." });
  const { rows: dup } = await pool.query("SELECT 1 FROM oya_notes WHERE leg_id=$1 AND device=$2 AND kind=$3 AND created_at > now() - interval '30 minutes'", [id, req.device, kind]);
  if (!dup.length) await pool.query("INSERT INTO oya_notes (leg_id, device, kind) VALUES ($1,$2,$3)", [id, req.device, kind]);
  res.json({ ok: true });
}));

// ---- places near a stop: small businesses people add and rate. A place always belongs to a stop. ----
const CATEGORIES = ["food", "pharmacy", "market", "shop", "salon", "repair", "money", "other"];
async function placesFor(stopId, device) {
  const { rows } = await pool.query(
    `SELECT p.id, p.name, p.category, p.note, (p.device = $2) AS mine,
            count(r.device)::int AS n, round(avg(r.stars)::numeric, 1)::float AS avg,
            max(CASE WHEN r.device = $2 THEN r.stars END) AS my_stars
       FROM oya_places p LEFT JOIN oya_place_ratings r ON r.place_id = p.id
      WHERE p.stop_id = $1 AND NOT p.hidden GROUP BY p.id ORDER BY n DESC, p.created_at DESC LIMIT 40`, [stopId, device || ""]);
  // Under 3 ratings an average is not meaningful, so only show it from 3 people.
  return rows.map((p) => ({ id: p.id, name: p.name, category: p.category, note: p.note, mine: p.mine, ratings: p.n, rating: p.n >= 3 ? p.avg : null, myStars: p.my_stars || null }));
}
router.get("/places", wrap(async (req, res) => {
  const stop = Number(req.query.stop) || 0;
  if (!stop) throw bad("Choose a stop first.");
  res.json({ places: await placesFor(stop, deviceHash(req)) });
}));
router.post("/places", needDevice, slow, wrap(async (req, res) => {
  const stop = Number(req.body.stop) || 0, name = titleCase(clean(req.body.name, 60));
  const category = CATEGORIES.includes(req.body.category) ? req.body.category : "other";
  if (name.length < 3) throw bad("Give the place a name of at least 3 letters.");
  const { rows: st } = await pool.query("SELECT id FROM oya_stops WHERE id=$1 AND NOT hidden", [stop]);
  if (!st.length) return res.status(404).json({ error: "That stop was not found." });
  const { rows: same } = await pool.query("SELECT id FROM oya_places WHERE stop_id=$1 AND lower(name)=lower($2)", [stop, name]);
  if (same.length) return res.json({ id: same[0].id, existing: true });
  const { rows } = await pool.query("INSERT INTO oya_places (stop_id, name, category, note, device) VALUES ($1,$2,$3,$4,$5) RETURNING id", [stop, name, category, clean(req.body.note, 100), req.device]);
  res.status(201).json({ id: rows[0].id });
}));
router.post("/places/:id/rate", needDevice, slow, wrap(async (req, res) => {
  const id = Number(req.params.id) || 0, stars = Math.round(Number(req.body.stars));
  if (!(stars >= 1 && stars <= 5)) throw bad("Choose 1 to 5 stars.");
  const { rows } = await pool.query("SELECT device FROM oya_places WHERE id=$1 AND NOT hidden", [id]);
  if (!rows.length) return res.status(404).json({ error: "That place was not found." });
  if (rows[0].device === req.device) throw bad("You added this place, so someone else needs to rate it.");
  await pool.query(
    `INSERT INTO oya_place_ratings (place_id, device, stars, comment) VALUES ($1,$2,$3,$4)
     ON CONFLICT (place_id, device) DO UPDATE SET stars = EXCLUDED.stars, comment = EXCLUDED.comment`, [id, req.device, stars, clean(req.body.comment, 140)]);
  res.json({ ok: true });
}));

// ---- report something wrong (a fake stop, a spam ride). Three different people hide it until an admin looks. ----
router.post("/report", needDevice, slow, wrap(async (req, res) => {
  const target = ["stop", "leg", "place"].includes(req.body.target) ? req.body.target : null, id = Number(req.body.id) || 0;
  if (!target || !id) throw bad("Nothing to report.");
  const table = TABLES[target];
  const { rows } = await pool.query(`SELECT id FROM ${table} WHERE id=$1`, [id]);
  if (!rows.length) return res.status(404).json({ error: "Not found." });
  const { rows: dup } = await pool.query("SELECT 1 FROM oya_abuse WHERE target=$1 AND target_id=$2 AND device=$3 AND NOT resolved", [target, id, req.device]);
  if (!dup.length) await pool.query("INSERT INTO oya_abuse (target, target_id, device, reason) VALUES ($1,$2,$3,$4)", [target, id, req.device, clean(req.body.reason, 140)]);
  const { rows: c } = await pool.query("SELECT count(DISTINCT device)::int n FROM oya_abuse WHERE target=$1 AND target_id=$2 AND NOT resolved", [target, id]);
  if (c[0].n >= 3) await pool.query(`UPDATE ${table} SET hidden=true WHERE id=$1`, [id]);
  res.json({ ok: true });
}));

// ---- admin (signed in, email confirmed, and listed in ADMIN_EMAILS) ----
const needAdmin = (req, res, next) => (req.user && auth.isAdmin(req.user) ? next() : next(Object.assign(new Error("Not allowed."), { status: 403 })));
router.get("/admin/reports", needAdmin, wrap(async (req, res) => {
  const { rows } = await pool.query(`SELECT a.target, a.target_id, count(DISTINCT a.device)::int people, max(a.created_at) latest, array_agg(DISTINCT NULLIF(a.reason,'')) reasons FROM oya_abuse a WHERE NOT a.resolved GROUP BY a.target, a.target_id ORDER BY people DESC, latest DESC LIMIT 100`);
  const out = [];
  for (const r of rows) {
    if (r.target === "stop") { const { rows: s } = await pool.query("SELECT * FROM oya_stops WHERE id=$1", [r.target_id]); if (s[0]) out.push({ ...r, title: s[0].name, detail: [s[0].area, s[0].landmark].filter(Boolean).join(" · "), hidden: s[0].hidden }); }
    else if (r.target === "place") { const { rows: p } = await pool.query("SELECT p.*, s.name sn FROM oya_places p JOIN oya_stops s ON s.id=p.stop_id WHERE p.id=$1", [r.target_id]); if (p[0]) out.push({ ...r, title: p[0].name, detail: `${p[0].category} near ${p[0].sn}${p[0].note ? " · " + p[0].note : ""}`, hidden: p[0].hidden }); }
    else { const { rows: l } = await pool.query("SELECT l.*, a.name an, b.name bn FROM oya_legs l JOIN oya_stops a ON a.id=l.from_stop JOIN oya_stops b ON b.id=l.to_stop WHERE l.id=$1", [r.target_id]); if (l[0]) out.push({ ...r, title: `${l[0].mode} ${l[0].an} to ${l[0].bn}`, detail: l[0].vehicle, hidden: l[0].hidden }); }
  }
  res.json({ reports: out.map((r) => ({ ...r, reasons: (r.reasons || []).filter(Boolean) })) });
}));
router.post("/admin/reports/resolve", needAdmin, wrap(async (req, res) => {
  const target = ["stop", "place"].includes(req.body.target) ? req.body.target : "leg", id = Number(req.body.id) || 0, action = req.body.action;
  if (!["hide", "restore", "dismiss"].includes(action)) throw bad("Unknown action.");
  const table = TABLES[target];
  if (action === "hide") await pool.query(`UPDATE ${table} SET hidden=true WHERE id=$1`, [id]);
  else await pool.query(`UPDATE ${table} SET hidden=false WHERE id=$1`, [id]);
  await pool.query("UPDATE oya_abuse SET resolved=true WHERE target=$1 AND target_id=$2", [target, id]);
  res.json({ ok: true });
}));

// ---- share my trip: a private link that shows where you are for a few hours ----
const tripKey = /^[A-Za-z0-9_-]{16}$/;
router.post("/trips", needDevice, slow, wrap(async (req, res) => {
  const from = clean(req.body.from, 80), to = clean(req.body.to, 80);
  if (!from || !to) throw bad("Choose a route first.");
  await pool.query("DELETE FROM oya_trips WHERE expires_at < now() - interval '1 day'");
  const token = crypto.randomBytes(12).toString("base64url");
  await pool.query("INSERT INTO oya_trips (token, device, from_name, to_name, summary, expires_at) VALUES ($1,$2,$3,$4,$5, now() + interval '6 hours')", [token, req.device, from, to, clean(req.body.summary, 200)]);
  res.status(201).json({ token });
}));
router.post("/trips/:token/ping", needDevice, wrap(async (req, res) => {
  const lat = Number(req.body.lat), lng = Number(req.body.lng);
  if (!tripKey.test(req.params.token) || !(lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180)) throw bad("Bad location.");
  const { rowCount } = await pool.query("UPDATE oya_trips SET lat=$3, lng=$4, pinged_at=now() WHERE token=$1 AND device=$2 AND NOT ended AND expires_at > now()", [req.params.token, req.device, lat, lng]);
  res.json({ ok: rowCount === 1 });
}));
router.post("/trips/:token/end", needDevice, wrap(async (req, res) => {
  await pool.query("UPDATE oya_trips SET ended=true, lat=NULL, lng=NULL WHERE token=$1 AND device=$2", [req.params.token, req.device]);
  res.json({ ok: true });
}));
router.get("/trips/:token", rateLimit({ windowMs: 60000, max: 90 }), wrap(async (req, res) => {
  if (!tripKey.test(req.params.token)) return res.status(404).json({ error: "This trip link is not valid." });
  const { rows } = await pool.query("SELECT from_name, to_name, summary, lat, lng, ended, pinged_at, expires_at FROM oya_trips WHERE token=$1", [req.params.token]);
  if (!rows[0]) return res.status(404).json({ error: "This trip link is not valid." });
  const t = rows[0], over = t.ended || new Date(t.expires_at) < new Date();
  res.set("Cache-Control", "no-store");
  res.json({ from: t.from_name, to: t.to_name, summary: t.summary, over, lat: over ? null : t.lat, lng: over ? null : t.lng, updatedSecondsAgo: t.pinged_at ? Math.round((Date.now() - +new Date(t.pinged_at)) / 1000) : null });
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
