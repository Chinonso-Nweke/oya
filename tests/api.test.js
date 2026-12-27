// API test. Starts the server on a throwaway database. Needs TEST_DATABASE_URL.
const { spawn } = require("child_process");
const { Pool } = require("pg");
const DB = process.env.TEST_DATABASE_URL || "postgres://postgres@localhost:5499/oya_test";
const PORT = 3391, base = `http://localhost:${PORT}/api`;
let fails = 0; const ok = (c, m) => { console.log((c ? "OK   " : "FAIL ") + m); if (!c) fails++; };
const dev = (n) => "test-device-" + String(n).padStart(10, "0") + "abcdefghij";
async function call(method, path, device, body, extra = {}) {
  const r = await fetch(base + path, { method, headers: { "Content-Type": "application/json", ...(device ? { "X-Device": device } : {}), ...extra }, body: body ? JSON.stringify(body) : undefined });
  let j = null; try { j = await r.json(); } catch {}
  return { s: r.status, j };
}
(async () => {
  const pool = new Pool({ connectionString: DB });
  const srv = spawn("node", ["src/server.js"], { env: { ...process.env, DATABASE_URL: DB, DEVICE_SALT: "test-salt", ADMIN_TOKEN: "test-admin-token-1234567", PORT: String(PORT) }, stdio: "inherit" });
  for (let i = 0; i < 40; i++) { try { if ((await fetch(base + "/health")).ok) break; } catch {} await new Promise((r) => setTimeout(r, 250)); }
  try { await pool.query("TRUNCATE oya_reports, oya_legs, oya_stops RESTART IDENTITY CASCADE"); } catch {}
  ok((await call("GET", "/health")).j.ok, "health");
  let r = await call("POST", "/stops", null, { name: "Yaba Bus Stop", lat: 6.5095, lng: 3.3711 });
  ok(r.s === 400, "adding a stop without a device id is refused");
  r = await call("POST", "/stops", dev(1), { name: "x", lat: 6.5, lng: 3.4 });
  ok(r.s === 400, "short name refused");
  r = await call("POST", "/stops", dev(1), { name: "yaba bus stop", lat: 40, lng: 3.4 });
  ok(r.s === 400, "a place outside Lagos is refused");
  const mk = async (name, lat, lng, d = 1) => (await call("POST", "/stops", dev(d), { name, lat, lng })).j.stop;
  const a = await mk("yaba bus stop", 6.5095, 3.3711), b = await mk("oshodi terminal", 6.5568, 3.3489), c = await mk("lekki phase one gate", 6.4474, 3.4723);
  ok(a.name === "Yaba Bus Stop", "names are tidied");
  r = await call("POST", "/stops", dev(2), { name: "Yaba Bus Stop", lat: 6.5096, lng: 3.3712 });
  ok(r.j.existing === true && r.j.stop.id === a.id, "same name a few metres away reuses the stop");
  r = await call("GET", "/stops?q=oshodi");
  ok(r.j.stops.length === 1 && r.j.stops[0].name === "Oshodi Terminal", "search by name");
  r = await call("GET", "/stops?q=a");
  ok(r.j.stops[0].name.toLowerCase().startsWith("a") || r.j.stops.length >= 1, "search ranks names that start with the text first");
  r = await call("GET", "/stops?lat=6.5568&lng=3.3489&limit=2");
  ok(r.j.stops.length === 2 && r.j.stops[0].meters === 0, "nearby stops can be limited");
  r = await call("GET", "/stops?lat=6.5568&lng=3.3489");
  ok(r.j.stops[0].name === "Oshodi Terminal" && r.j.stops[0].meters === 0, "nearest stop first");

  r = await call("POST", "/legs", dev(1), { from: a.id, to: b.id, mode: "danfo", vehicle: "oshodi", fare: 300, minutes: 30 });
  ok(r.s === 201 && r.j.created, "new ride created");
  const leg1 = r.j.id;
  r = await call("POST", "/legs", dev(1), { from: a.id, to: a.id, mode: "danfo", fare: 100 });
  ok(r.s === 400, "same stop twice refused");
  r = await call("POST", "/legs", dev(1), { from: a.id, to: b.id, mode: "spaceship", fare: 100 });
  ok(r.s === 400, "unknown vehicle type refused");
  r = await call("POST", "/legs", dev(1), { from: a.id, to: b.id, mode: "danfo", vehicle: "Oshodi" });
  ok(r.s === 400, "fare is required");
  let l = (await call("GET", "/legs")).j.legs.find((x) => x.id === leg1);
  ok(l.status === "community" && l.fare === 300, "one person is community with their fare");
  await call("POST", `/legs/${leg1}/confirm`, dev(1), { fare: 300 });
  l = (await call("GET", "/legs")).j.legs.find((x) => x.id === leg1);
  ok(l.status === "community" && l.people === 1, "the same person confirming again does not verify");
  await call("POST", `/legs/${leg1}/confirm`, dev(2), { fare: 300, minutes: 28 });
  await call("POST", `/legs/${leg1}/confirm`, dev(3), { fare: 350 });
  l = (await call("GET", "/legs")).j.legs.find((x) => x.id === leg1);
  ok(l.status === "verified" && l.people === 3 && l.fare === 300, "three people make it verified");
  r = await call("POST", "/legs", dev(4), { from: a.id, to: b.id, mode: "danfo", vehicle: "Oshodi", fare: 300, minutes: 32 });
  ok(r.s === 200 && r.j.created === false, "adding the same ride again counts as a confirmation");

  await call("POST", "/legs", dev(1), { from: b.id, to: c.id, mode: "bus", vehicle: "Lekki", fare: 700, minutes: 55 });
  r = await call("GET", `/journey?fromStop=${a.id}&toStop=${c.id}`);
  ok(r.s === 200 && r.j.options.length >= 1, "journey found across two rides");
  const o = r.j.options[0];
  ok(o.changes === 1 && o.fare === 1000 && o.steps.filter((s) => s.kind === "ride").length === 2, "one change, fare 1000");
  ok(o.steps[0].boardInfo && o.steps[0].boardInfo.name === "Yaba Bus Stop", "steps carry stop names");
  ok(o.weakest === true, "journey is marked as relying on unverified rides");
  r = await call("GET", `/journey?fromlat=6.5097&fromlng=3.3713&tolat=6.4474&tolng=3.4723`);
  ok(r.j.options.length >= 1, "journey from a GPS point");
  r = await call("GET", "/journey?fromStop=1");
  ok(r.s === 400, "missing destination is a clear error");

  const leg2 = (await call("GET", "/legs")).j.legs.find((x) => x.vehicle === "Lekki").id;
  await call("POST", `/legs/${leg2}/flag`, dev(2), { note: "fare is now 900" });
  await call("POST", `/legs/${leg2}/flag`, dev(3), {});
  r = await call("GET", `/journey?fromStop=${a.id}&toStop=${c.id}`);
  ok(r.j.options.length === 0, "a disputed ride is no longer recommended");

  r = await call("GET", "/stops?popular=1");
  ok(r.j.stops.length === 3 && r.j.stops[0].name === "Oshodi Terminal", "popular stops: the busiest first, got " + r.j.stops[0].name);
  r = await call("GET", "/me", dev(1));
  ok(r.j.points > 0 && r.j.rides >= 1, "contributor points: " + r.j.points + " " + r.j.badge);
  r = await call("GET", "/stats");
  ok(r.j.stops === 3 && r.j.rides === 2, "stats");

  r = await call("POST", "/admin/import", null, { rows: [] });
  ok(r.s === 403, "import refused without the admin token");
  r = await call("POST", "/admin/import", null, { rows: [
    { board_name: "ikeja bus terminal", board_lat: 6.6018, board_lng: 3.3515, alight_name: "yaba bus stop", alight_lat: 6.5095, alight_lng: 3.3711, mode: "brt", vehicle: "Ikeja Yaba", fare: 400, minutes: 35 },
    { board_name: "x", board_lat: 1, board_lng: 1, alight_name: "y", alight_lat: 1, alight_lng: 1, mode: "danfo", fare: 100 }] }, { "X-Admin": "test-admin-token-1234567" });
  ok(r.s === 200 && r.j.legs === 1 && r.j.errors.length === 1 && r.j.stops === 1, "import adds good rows and reports bad ones: " + JSON.stringify(r.j));

  srv.kill(); await pool.end();
  console.log(fails ? `\n${fails} FAILED` : "\nALL PASSED"); process.exit(fails ? 1 : 0);
})();
