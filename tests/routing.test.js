const R = require("../src/routing");
const T = require("../src/trust");
let fails = 0; const ok = (c, m) => { console.log((c ? "OK   " : "FAIL ") + m); if (!c) fails++; };
// Made-up places on a grid so the tests do not depend on real data.
const S = (id, name, lat, lng) => ({ id, name, lat, lng });
const stops = [S(1, "A", 6.50, 3.30), S(2, "B", 6.50, 3.40), S(3, "C", 6.50, 3.50), S(4, "B2", 6.5015, 3.4003), S(5, "D", 6.45, 3.50)];
const L = (id, from, to, mode, vehicle, fare, minutes, status = "verified", group = null) => ({ id, from, to, mode, vehicle, fare, minutes, status, stale: false, group });
const legs = [
  L(1, 1, 2, "danfo", "Oshodi", 300, 30), L(2, 4, 3, "bus", "Lekki", 500, 25),   // needs a short walk between B and B2
  L(3, 1, 3, "taxi", "direct", 4000, 40),                                          // direct but expensive
  L(4, 1, 5, "brt", "North", 400, 20, "verified", "brtN"), L(5, 5, 3, "brt", "North", 400, 25, "verified", "brtN"), // merges into one ride
];
const point = (s) => ({ lat: s.lat, lng: s.lng });
let r = R.journeys(stops, legs, { stopId: 1 }, { stopId: 3 });
ok(r.options.length >= 2, "gives more than one option: " + r.options.length);
const cheap = r.options.find((o) => o.tags.includes("Affordable"));
ok(cheap && cheap.fare <= 900 && cheap.fare !== 4000, "affordable option avoids the 4000 taxi, fare " + (cheap && cheap.fare));
const fewest = r.options.find((o) => o.tags.includes("Fewest changes"));
ok(fewest && fewest.changes === 0, "fewest-changes option has no changes");
const viaBrt = r.options.find((o) => o.steps.some((s) => s.mode === "brt"));
ok(!viaBrt || viaBrt.steps.filter((s) => s.mode === "brt").length === 1, "consecutive rides on one BRT line merge into one step");
ok(!viaBrt || viaBrt.steps.find((s) => s.mode === "brt").fare != null, "merged ride keeps a fare");
const viaWalk = R.journeys(stops, legs.filter((l) => l.id !== 3 && l.id < 4), { stopId: 1 }, { stopId: 3 });
const o = viaWalk.options[0];
ok(o && o.changes === 1 && o.steps.some((s) => s.kind === "walk") && o.fare === 800, "changes vehicle with a short walk, fare adds up to 800");
ok(R.walkMin(450) === 6, "450 m is about 6 minutes' walk");
const far = R.journeys(stops, [L(9, 1, 2, "danfo", "x", 300, 30)], { stopId: 1 }, { stopId: 5 });
ok(far.options.length === 0, "no route means no options, not a crash");
const near = R.journeys(stops, legs, { lat: 6.5001, lng: 3.3001 }, { lat: 6.5002, lng: 3.5001 });
ok(near.options.length > 0 && near.options[0].steps[0].kind === "walk" || near.options[0].steps[0].kind === "ride", "can start from a point, not just a stop");
const none = R.journeys(stops, legs, { lat: 7.5, lng: 3.3 }, { stopId: 3 });
ok(none.reason === "no-stop-near-start", "far from every stop gives a clear reason");
// trust
const rep = (device, kind, fare, minutes, day) => ({ device, kind, fare, minutes, created_at: `2026-12-${day}T10:00:00Z` });
const now = Date.parse("2026-12-27T10:00:00Z");
let t = T.summarise([rep("a", "submit", 300, 30, "20")], now);
ok(t.status === "community" && t.fare === 300, "one person is community");
t = T.summarise([rep("a", "submit", 300, 30, "20"), rep("b", "confirm", 300, 28, "21"), rep("c", "confirm", 350, 32, "22")], now);
ok(t.status === "verified" && t.fare === 300 && t.people === 3, "three different people verify, fare is the middle value");
t = T.summarise([rep("a", "submit", 300, 30, "20"), rep("a", "confirm", 300, 30, "21"), rep("a", "confirm", 300, 30, "22")], now);
ok(t.status === "community" && t.people === 1, "one person repeating themselves does not verify");
t = T.summarise([rep("a", "submit", 300, 30, "20"), rep("b", "flag", null, null, "21"), rep("c", "flag", null, null, "22")], now);
ok(t.status === "disputed", "two flags against one report means disputed");
t = T.summarise([{ device: "a", kind: "submit", fare: 300, minutes: 30, created_at: "2026-08-01T10:00:00Z" }], now);
ok(t.stale === true, "older than 90 days is stale");
console.log(fails ? `\n${fails} FAILED` : "\nALL PASSED"); process.exit(fails ? 1 : 0);
