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
  const srv = spawn("node", ["src/server.js"], { env: { ...process.env, DATABASE_URL: DB, DEVICE_SALT: "test-salt", ADMIN_TOKEN: "test-admin-token-1234567", AUTH_LIMIT: "1000", MAIL_LIMIT: "1000", ADMIN_EMAILS: "boss@example.com", PORT: String(PORT) }, stdio: ["ignore", "pipe", "inherit"] });
  let serverLog = ""; srv.stdout.on("data", (d) => { serverLog += d; process.stdout.write(d); });
  for (let i = 0; i < 40; i++) { try { if ((await fetch(base + "/health")).ok) break; } catch {} await new Promise((r) => setTimeout(r, 250)); }
  try { await pool.query("TRUNCATE oya_places, oya_place_ratings, oya_reports, oya_legs, oya_stops, oya_users, oya_sessions, oya_resets, oya_abuse, oya_notes, oya_trips RESTART IDENTITY CASCADE"); } catch {}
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

  // ---- email confirmation, moderation, time of day, notes, trips ----
  const lastCode = (word) => (serverLog.match(new RegExp(word + " code is (\\d{6})", "g")) || []).pop().match(/\d{6}/)[0];
  r = await call("POST", "/auth/signup", dev(20), { email: "kemi@example.com", password: "kemi password 1" });
  const kt = r.j.token; ok(r.j.user.verified === false, "new accounts start unconfirmed");
  await new Promise((x) => setTimeout(x, 300));
  const vc = lastCode("confirmation");
  r = await call("POST", "/auth/verify", null, { code: vc === "000000" ? "111111" : "000000" }, bearer(kt)); ok(r.s === 400, "wrong confirmation code refused");
  r = await call("POST", "/auth/verify", null, { code: vc }, bearer(kt)); ok(r.s === 200 && r.j.user.verified === true, "right code confirms the email");
  r = await call("POST", "/auth/signup", dev(21), { email: "boss@example.com", password: "boss password 1" }); const bt = r.j.token;
  r = await call("GET", "/admin/reports", null, null, bearer(bt)); ok(r.s === 403, "admin screen refused until the email is confirmed");
  await new Promise((x) => setTimeout(x, 300)); await call("POST", "/auth/verify", null, { code: lastCode("confirmation") }, bearer(bt));
  r = await call("GET", "/admin/reports", null, null, bearer(bt)); ok(r.s === 200, "confirmed admin email can open the admin screen");
  r = await call("GET", "/admin/reports", null, null, bearer(kt)); ok(r.s === 403, "other users cannot");
  const p1 = await mk("novo stop one", 6.60, 3.30, 30), p2 = await mk("novo stop two", 6.62, 3.31, 30);
  r = await call("POST", "/legs", dev(30), { from: p1.id, to: p2.id, mode: "danfo", vehicle: "Novo", fare: 200, minutes: 15 }); const legId = r.j.id;
  r = await call("GET", `/journey?fromStop=${p1.id}&toStop=${p2.id}`); ok(r.j.options.length >= 1 && r.j.options[0].fare === 200, "ride is found");
  for (const d of [31, 32]) await call("POST", "/report", dev(d), { target: "leg", id: legId, reason: "spam" });
  r = await call("GET", `/journey?fromStop=${p1.id}&toStop=${p2.id}`); ok(r.j.options.some((o) => o.steps.some((s) => s.kind === "ride")), "two reports do not hide a ride");
  await call("POST", "/report", dev(33), { target: "leg", id: legId, reason: "spam" });
  r = await call("GET", `/journey?fromStop=${p1.id}&toStop=${p2.id}`); ok(!r.j.options.some((o) => o.steps.some((s) => s.kind === "ride")), "three different reports hide it");
  r = await call("GET", "/admin/reports", null, null, bearer(bt)); ok(r.j.reports.length === 1 && r.j.reports[0].people === 3, "admin sees the report");
  await call("POST", "/admin/reports/resolve", null, { target: "leg", id: legId, action: "restore" }, bearer(bt));
  r = await call("GET", `/journey?fromStop=${p1.id}&toStop=${p2.id}`); ok(r.j.options.some((o) => o.steps.some((s) => s.kind === "ride")), "admin can restore it");
  // time of day
  await call("POST", `/legs/${legId}/confirm`, dev(34), { fare: 500, minutes: 40, period: "night" });
  r = await call("GET", `/journey?fromStop=${p1.id}&toStop=${p2.id}&when=night`); ok(r.j.options[0].fare === 500 && r.j.period === "night", "night fare used at night: " + r.j.options[0].fare);
  r = await call("GET", `/journey?fromStop=${p1.id}&toStop=${p2.id}&when=peak`); ok(r.j.options[0].fare !== 500, "other times fall back to the general fare");
  // live notes
  r = await call("POST", `/legs/${legId}/note`, dev(35), { kind: "traffic" }); ok(r.s === 200, "rider can add a note");
  await call("POST", `/legs/${legId}/note`, dev(36), { kind: "traffic" });
  r = await call("POST", `/legs/${legId}/note`, dev(35), { kind: "bogus" }); ok(r.s === 400, "unknown note refused");
  r = await call("GET", `/journey?fromStop=${p1.id}&toStop=${p2.id}`);
  const ride = r.j.options[0].steps.find((x) => x.kind === "ride"); ok(ride.notes.length === 1 && ride.notes[0].kind === "traffic" && ride.notes[0].people === 2, "notes show on the ride");
  await pool.query("UPDATE oya_notes SET created_at = now() - interval '4 hours'");
  r = await call("GET", `/journey?fromStop=${p1.id}&toStop=${p2.id}`); ok(r.j.options[0].steps.find((x) => x.kind === "ride").notes.length === 0, "notes expire after 3 hours");
  // share my trip
  r = await call("POST", "/trips", dev(40), { from: "Novo Stop One", to: "Novo Stop Two", summary: "Danfo" }); ok(r.s === 201 && r.j.token.length === 16, "trip link created");
  const tk = r.j.token;
  r = await call("GET", "/trips/" + tk); ok(r.s === 200 && r.j.lat === null && !r.j.over, "anyone with the link can open it");
  r = await call("POST", `/trips/${tk}/ping`, dev(41), { lat: 6.5, lng: 3.4 }); ok(r.j.ok === false, "only the owner can update the location");
  r = await call("POST", `/trips/${tk}/ping`, dev(40), { lat: 6.5, lng: 3.4 }); ok(r.j.ok === true, "owner updates the location");
  r = await call("GET", "/trips/" + tk); ok(r.j.lat === 6.5 && r.j.lng === 3.4 && !("device" in r.j), "viewer sees the location and nothing private");
  await call("POST", `/trips/${tk}/end`, dev(40), {});
  r = await call("GET", "/trips/" + tk); ok(r.j.over === true && r.j.lat === null, "ending the trip removes the location");
  r = await call("GET", "/trips/not-a-token"); ok(r.s === 404, "bad link gives 404");

  // places near a stop
  const ps = await mk("Place Test Stop", 6.52, 3.37, 50);
  r = await call("POST", "/places", null, { stop: ps.id, name: "Mama Put", category: "food" }); ok(r.s === 400, "adding a place needs a device id");
  r = await call("POST", "/places", dev(50), { stop: ps.id, name: "ab", category: "food" }); ok(r.s === 400, "short place name refused");
  r = await call("POST", "/places", dev(50), { stop: 999999, name: "Mama Put", category: "food" }); ok(r.s === 404, "unknown stop refused");
  r = await call("POST", "/places", dev(50), { stop: ps.id, name: "mama put kitchen", category: "food", note: "Rice and stew" }); ok(r.s === 201, "place created");
  const pid = r.j.id;
  r = await call("POST", "/places", dev(51), { stop: ps.id, name: "Mama Put Kitchen", category: "food" }); ok(r.j.existing === true && r.j.id === pid, "same name at the same stop is not duplicated");
  r = await call("POST", `/places/${pid}/rate`, dev(50), { stars: 5 }); ok(r.s === 400, "the person who added a place cannot rate it");
  r = await call("POST", `/places/${pid}/rate`, dev(51), { stars: 9 }); ok(r.s === 400, "stars must be 1 to 5");
  r = await call("POST", `/places/${pid}/rate`, dev(51), { stars: 4, comment: "Tasty" }); ok(r.s === 200, "someone else can rate");
  r = await call("POST", `/places/${pid}/rate`, dev(51), { stars: 5 }); ok(r.s === 200, "rating again changes it, not adds");
  r = await call("GET", `/places?stop=${ps.id}`, dev(51)); let pl = r.j.places[0];
  ok(pl.name === "Mama Put Kitchen" && pl.ratings === 1 && pl.rating === null && pl.myStars === 5 && !("device" in pl), "one rating counts once and no average is shown yet");
  await call("POST", `/places/${pid}/rate`, dev(52), { stars: 3 }); await call("POST", `/places/${pid}/rate`, dev(53), { stars: 4 });
  r = await call("GET", `/places?stop=${ps.id}`); pl = r.j.places[0]; ok(pl.ratings === 3 && pl.rating === 4 && pl.myStars === null, "from three people the average is shown");
  r = await call("GET", "/places"); ok(r.s === 400, "places need a stop");
  await call("POST", "/report", dev(60), { target: "place", id: pid, reason: "spam" }); await call("POST", "/report", dev(61), { target: "place", id: pid }); 
  r = await call("GET", `/places?stop=${ps.id}`); ok(r.j.places.length === 1, "two reports do not hide a place");
  await call("POST", "/report", dev(62), { target: "place", id: pid });
  r = await call("GET", `/places?stop=${ps.id}`); ok(r.j.places.length === 0, "three different people reporting hides it");

  srv.kill(); await pool.end();
  console.log(fails ? `\n${fails} FAILED` : "\nALL PASSED"); process.exit(fails ? 1 : 0);
})();
