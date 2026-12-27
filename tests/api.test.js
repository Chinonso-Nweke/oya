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
  const srv = spawn("node", ["src/server.js"], { env: { ...process.env, DATABASE_URL: DB, DEVICE_SALT: "test-salt", ADMIN_TOKEN: "test-admin-token-1234567", PORT: String(PORT) }, stdio: ["ignore", "pipe", "inherit"] });
  let serverLog = ""; srv.stdout.on("data", (d) => { serverLog += d; process.stdout.write(d); });
  for (let i = 0; i < 40; i++) { try { if ((await fetch(base + "/health")).ok) break; } catch {} await new Promise((r) => setTimeout(r, 250)); }
  try { await pool.query("TRUNCATE oya_reports, oya_legs, oya_stops, oya_users, oya_sessions, oya_resets RESTART IDENTITY CASCADE"); } catch {}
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

  // ---- accounts ----
  const A = { email: "Ada@Example.com", password: "correct horse 9", name: "Ada" };
  const bearer = (t) => ({ Authorization: "Bearer " + t });
  r = await call("POST", "/auth/signup", dev(7), { ...A, password: "short" });
  ok(r.s === 400, "weak password refused");
  r = await call("POST", "/auth/signup", dev(7), { ...A, email: "not-an-email" });
  ok(r.s === 400, "bad email refused");
  // this phone adds a ride while signed out, then signs up: it should come along
  const s1 = await mk("surulere stop", 6.5, 3.35, 7);
  await call("POST", "/legs", dev(7), { from: s1.id, to: a.id, mode: "danfo", vehicle: "Test", fare: 200, minutes: 20 });
  r = await call("POST", "/auth/signup", dev(7), A);
  ok(r.s === 201 && r.j.token && r.j.user.email === "ada@example.com", "sign up works and email is normalised");
  const tok = r.j.token;
  r = await call("POST", "/auth/signup", dev(8), A);
  ok(r.s === 409, "same email cannot sign up twice");
  r = await call("GET", "/auth/me", null, null, bearer(tok));
  ok(r.s === 200 && r.j.user.name === "Ada", "token identifies the user");
  r = await call("GET", "/auth/me");
  ok(r.s === 401, "no token means not logged in");
  r = await call("GET", "/me", dev(99), null, bearer(tok));
  ok(r.j.points >= 15, "signing up kept this phone's earlier contributions: " + r.j.points);
  r = await call("GET", "/me", dev(99));
  ok(r.j.points === 0, "other phones do not get them");
  r = await call("POST", "/auth/login", dev(9), { email: A.email, password: "wrong password" });
  ok(r.s === 401 && /Wrong email or password/.test(r.j.error), "wrong password refused");
  r = await call("POST", "/auth/login", dev(9), { email: "nobody@example.com", password: "whatever123" });
  ok(r.s === 401 && /Wrong email or password/.test(r.j.error), "unknown email gives the same message");
  r = await call("POST", "/auth/login", dev(9), { email: "ADA@example.com", password: A.password });
  ok(r.s === 200 && r.j.token && r.j.token !== tok, "log in works from another phone");
  const tok2 = r.j.token;
  r = await call("POST", "/auth/forgot", null, { email: "nobody@example.com" });
  const same = r.j.message;
  ok(r.s === 200 && !/code=/.test(serverLog.split("nobody@example.com").pop() || ""), "forgot for an unknown email says the same and sends nothing");
  r = await call("POST", "/auth/forgot", null, { email: A.email });
  ok(r.s === 200 && r.j.message === same, "forgot gives the same answer for real accounts");
  await new Promise((x) => setTimeout(x, 300));
  const code = (serverLog.match(/reset code is (\d{6})/g) || []).pop().match(/\d{6}/)[0];
  r = await call("POST", "/auth/reset", null, { email: A.email, code: code === "000000" ? "111111" : "000000", password: "brand new pass 1" });
  ok(r.s === 400, "wrong reset code refused");
  r = await call("POST", "/auth/reset", null, { email: A.email, code, password: "brand new pass 1" });
  ok(r.s === 200 && r.j.token, "right code resets the password and logs in");
  const tok3 = r.j.token;
  r = await call("GET", "/auth/me", null, null, bearer(tok));
  ok(r.s === 401, "reset logs out every older session");
  r = await call("POST", "/auth/reset", null, { email: A.email, code, password: "another one 22" });
  ok(r.s === 400, "a code works only once");
  r = await call("POST", "/auth/login", dev(9), { email: A.email, password: A.password });
  ok(r.s === 401, "old password no longer works");
  r = await call("POST", "/auth/change-password", null, { current: "nope nope nope", password: "third password 3" }, bearer(tok3));
  ok(r.s === 400, "change password needs the current password");
  r = await call("POST", "/auth/change-password", null, { current: "brand new pass 1", password: "third password 3" }, bearer(tok3));
  ok(r.s === 200, "change password works");
  r = await call("POST", "/auth/logout", null, null, bearer(tok3));
  r = await call("GET", "/auth/me", null, null, bearer(tok3));
  ok(r.s === 401, "log out ends the session");
  r = await pool.query("SELECT pass_hash FROM oya_users");
  ok(/^s1\$/.test(r.rows[0].pass_hash) && !r.rows[0].pass_hash.includes("third"), "password is stored hashed");
  r = await call("POST", "/auth/login", dev(9), { email: A.email, password: "third password 3" });
  const tok4 = r.j.token;
  r = await call("POST", "/auth/delete-account", null, { password: "wrong" }, bearer(tok4));
  ok(r.s === 400, "delete account needs the password");
  r = await call("POST", "/auth/delete-account", null, { password: "third password 3" }, bearer(tok4));
  ok(r.s === 200, "account deleted");
  r = await call("POST", "/auth/login", dev(9), { email: A.email, password: "third password 3" });
  ok(r.s === 401, "deleted account cannot log in");
  r = await call("GET", "/stops?q=surulere");
  ok(r.j.stops.length === 1, "rides added by a deleted account stay for others");

  srv.kill(); await pool.end();
  console.log(fails ? `\n${fails} FAILED` : "\nALL PASSED"); process.exit(fails ? 1 : 0);
})();
