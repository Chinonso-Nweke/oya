// Browser test on a throwaway database. Places and fares below are made-up test data.
const { spawn } = require("child_process");
const { chromium } = require("playwright");
const { Pool } = require("pg");
const DB = process.env.TEST_DATABASE_URL || "postgres://postgres@localhost:5499/oya_test";
const PORT = 3392, base = `http://localhost:${PORT}`;
let fails = 0; const ok = (c, m) => { console.log((c ? "OK   " : "FAIL ") + m); if (!c) fails++; };
const dev = "seed-device-0000000000abcdefghij";
const call = async (path, body) => (await fetch(base + "/api" + path, { method: "POST", headers: { "Content-Type": "application/json", "X-Device": dev + (body.d || "") }, body: JSON.stringify(body) })).json();
(async () => {
  const pool = new Pool({ connectionString: DB });
  const srv = spawn("node", ["src/server.js"], { env: { ...process.env, DATABASE_URL: DB, DEVICE_SALT: "t", ADMIN_TOKEN: "x".repeat(20), PORT: String(PORT) }, stdio: ["ignore", "pipe", "inherit"] });
  let serverLog = ""; srv.stdout.on("data", (d) => { serverLog += d; });
  for (let i = 0; i < 40; i++) { try { if ((await fetch(base + "/api/health")).ok) break; } catch {} await new Promise((r) => setTimeout(r, 250)); }
  await pool.query("TRUNCATE oya_reports, oya_legs, oya_stops, oya_users, oya_sessions, oya_resets RESTART IDENTITY CASCADE");
  const A = (await call("/stops", { name: "Test Stop Alpha", lat: 6.50, lng: 3.35, landmark: "by the test pharmacy" })).stop;
  const B = (await call("/stops", { name: "Test Stop Bravo", lat: 6.55, lng: 3.36 })).stop;
  const C = (await call("/stops", { name: "Test Stop Charlie", lat: 6.45, lng: 3.45 })).stop;
  await call("/legs", { from: A.id, to: B.id, mode: "danfo", vehicle: "Bravo", fare: 300, minutes: 25 });
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, colorScheme: "light", geolocation: { latitude: 6.5001, longitude: 3.3501 }, permissions: ["geolocation"] });
  const p = await ctx.newPage(); const errors = [];
  p.on("pageerror", (e) => errors.push(e.message)); p.on("console", (m) => { if (m.type() === "error" && !/tile|maplibre|unpkg|ERR_|Failed to load resource/.test(m.text())) errors.push(m.text()); });
  p.on("dialog", (d) => d.accept(""));
  await p.goto(base); await p.waitForSelector("h1");
  ok(/Where are you going/.test(await p.textContent("h1")), "home screen");
  await p.waitForFunction(() => /rides and/.test(document.querySelector("#stats").textContent)); ok(true, "shows how much data there is");
  // tapping the empty box already offers suggestions
  await p.click("#f input"); await p.waitForSelector("#f .sug [data-here]");
  await p.waitForSelector("#f .sug .hd:has-text('Popular stops')"); ok(true, "tapping From shows My location and popular stops");
  await p.click("#f .sug .it[data-id] .star"); await p.waitForSelector(".toast:has-text('Saved')"); ok(true, "can star a place");
  await p.click("#t input"); await p.waitForSelector("#t .sug .hd:has-text('Saved places')"); ok(await p.isVisible("#t .sug .it[data-id]"), "starred place appears under Saved places in the other box");
  await p.fill("#f input", "alpha"); await p.waitForSelector("#f .sug .it[data-id]:has-text('Alpha')"); await p.click("#f .sug .it[data-id]:has-text('Alpha')");
  await p.fill("#t input", "bravo"); await p.waitForSelector("#t .sug .it[data-id]:has-text('Bravo')"); await p.click("#t .sug .it[data-id]:has-text('Bravo')");
  await p.click("#go"); await p.waitForSelector(".opt");
  const txt = await p.textContent(".opt");
  ok(/25 min/.test(txt) && /₦300/.test(txt) && /danfo going to Bravo/i.test(txt), "journey card shows time, fare and the vehicle");
  ok(/by the test pharmacy/.test(txt), "landmark appears in the directions");
  ok(/Reported by commuters/.test(txt), "unverified ride is labelled");
  ok(/Leave now, arrive about/.test(txt), "shows an arrival time");
  ok(await p.isVisible("[data-share]"), "has a share button");
  await p.click("#swap"); ok((await p.inputValue("#f input")) === "Test Stop Bravo" && (await p.inputValue("#t input")) === "Test Stop Alpha", "swap button flips start and end");
  await p.click("#swap");
  await p.click("[data-confirm]"); await p.waitForSelector(".toast");
  ok(true, "can confirm a ride");
  // My location as the starting point
  await p.reload(); await p.waitForSelector("#f input"); await p.click("#f input"); await p.waitForSelector("#f .sug [data-here]"); await p.click("#f .sug [data-here]");
  await p.fill("#t input", "bravo"); await p.waitForSelector("#t .sug .it[data-id]:has-text('Bravo')"); await p.click("#t .sug .it[data-id]:has-text('Bravo')"); await p.click("#go"); await p.waitForSelector(".opt");
  ok(/Walk|danfo/i.test(await p.textContent(".opt")), "works from my location");
  // no route case
  await p.reload(); await p.waitForSelector("#f input");
  await p.fill("#f input", "alpha"); await p.waitForSelector("#f .sug .it[data-id]:has-text('Alpha')"); await p.click("#f .sug .it[data-id]:has-text('Alpha')");
  await p.fill("#t input", "charlie"); await p.waitForSelector("#t .sug .it[data-id]:has-text('Charlie')"); await p.click("#t .sug .it[data-id]:has-text('Charlie')"); await p.click("#go");
  await p.waitForSelector("text=No route yet",{timeout:8000}).catch(async e=>{console.log("DBG",await p.textContent("#out"),await p.inputValue("#f input"),await p.inputValue("#t input"));throw e}); ok(true, "friendly message when nobody has added the route");
  // add a ride through the form
  await p.click("nav >> text=Add ride"); await p.waitForSelector("#save");
  await p.fill("#b input", "bravo"); await p.waitForSelector("#b .sug .it[data-id]:has-text('Bravo')"); await p.click("#b .sug .it[data-id]:has-text('Bravo')");
  await p.fill("#a input", "charlie"); await p.waitForSelector("#a .sug .it[data-id]:has-text('Charlie')"); await p.click("#a .sug .it[data-id]:has-text('Charlie')");
  await p.click("#modes >> text=BRT"); await p.fill("#veh", "charlie"); await p.fill("#fare", "450"); await p.fill("#min", "30"); await p.click("#save");
  await p.waitForSelector("h1:has-text('Where are you going')");
  ok((await pool.query("select count(*)::int n from oya_legs")).rows[0].n === 2, "ride from the form was saved");
  // validation message
  await p.click("nav >> text=Add ride"); await p.waitForSelector("#save"); await p.click("#save"); await p.waitForSelector(".toast"); ok(/Choose both stops/.test(await p.textContent(".toast")), "asks for stops before saving");
  // record a ride
  await p.click("nav >> text=Record"); await p.waitForSelector("#start"); await p.fill("#veh", "Bravo"); await p.click("#start"); await p.waitForSelector("text=Recording");
  await ctx.setGeolocation({ latitude: 6.5501, longitude: 3.3601 }); await p.click("#stop"); await p.waitForSelector("text=Nice ride");
  ok(/Test Stop Alpha/.test(await p.textContent("body")) && /Test Stop Bravo/.test(await p.textContent("body")), "recorded ride finds the known stops by location");
  await p.fill("#fare", "300"); await p.click("#save"); await p.waitForSelector("h1:has-text('Where are you going')");
  const rep = await pool.query("select count(*)::int n from oya_reports"); ok(rep.rows[0].n >= 4, "recorded ride counted as a report");
  const dark0 = await p.evaluate(() => document.documentElement.dataset.resolved);
  await p.click("#themeBtn"); const dark1 = await p.evaluate(() => document.documentElement.dataset.resolved);
  ok(dark0 !== dark1, "theme button switches between light and dark (" + dark0 + " to " + dark1 + ")");
  await p.reload(); await p.waitForSelector("h1");
  ok((await p.evaluate(() => document.documentElement.dataset.resolved)) === dark1, "the theme choice is remembered");
  await p.click("nav >> text=Me"); await p.waitForSelector("text=points");
  await p.click("#theme >> text=Dark"); ok((await p.evaluate(() => document.documentElement.dataset.resolved)) === "dark", "appearance setting: dark");
  await p.click("#theme >> text=Light"); ok((await p.evaluate(() => document.documentElement.dataset.resolved)) === "light", "appearance setting: light");
  ok(/Test Stop/.test(await p.textContent("#favs")), "saved places are listed on the Me screen"); ok(/points/.test(await p.textContent("#me")), "points screen");
  await p.click("nav >> text=Map"); await p.waitForSelector("h1:has-text('Stops')"); ok(true, "map screen loads");
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= 392), "no sideways scrolling");
  // ---- accounts in the browser ----
  await p.click("nav >> text=Me"); await p.waitForSelector("text=Keep your points safe"); ok(true, "signed-out Me shows the sign-up card");
  await p.click("text=Create account"); await p.waitForSelector("#pw");
  await p.fill("#em", "tester@example.com"); await p.fill("#pw", "abc"); await p.click("#asubmit");
  await p.waitForSelector("#aerr:has-text('at least 8')"); ok(true, "short password explained");
  await p.click("[data-eye=pw]"); ok((await p.getAttribute("#pw", "type")) === "text", "show password works");
  await p.fill("#nm", "Tola Test"); await p.fill("#pw", "my long password 1"); await p.click("#asubmit");
  await p.waitForSelector("h1:has-text('Hi, Tola')"); ok(true, "sign up logs you in");
  await p.reload(); await p.waitForSelector("h1:has-text('Hi, Tola')"); ok(true, "stays logged in after reload");
  await p.click("#logout"); await p.waitForSelector("text=Keep your points safe"); ok(true, "log out");
  await p.goto(base + "/#/login"); await p.waitForSelector("#pw"); await p.fill("#em", "tester@example.com"); await p.fill("#pw", "wrong wrong wrong"); await p.click("#asubmit");
  await p.waitForSelector("#aerr:has-text('Wrong email or password')"); ok(true, "wrong password message");
  await p.click("text=Forgot password?"); await p.waitForSelector("#em"); await p.fill("#em", "tester@example.com"); await p.click("#asubmit");
  await p.waitForSelector("#cd"); ok(true, "forgot password asks for the emailed code");
  const code = (serverLog.match(/reset code is (\d{6})/g) || []).pop().match(/\d{6}/)[0];
  await p.fill("#cd", code); await p.fill("#pw", "fresh new password 2"); await p.click("#asubmit");
  await p.waitForSelector("h1:has-text('Hi, Tola')"); ok(true, "reset with the code logs you in");
  await p.click("#logout"); await p.waitForSelector("text=Keep your points safe");
  require("fs").mkdirSync("/tmp/oya-shots", { recursive: true });
  await p.click("nav >> text=Go"); await p.waitForSelector("#f input");
  await p.fill("#f input", "alpha"); await p.waitForSelector("#f .sug .it[data-id]:has-text('Alpha')"); await p.click("#f .sug .it[data-id]:has-text('Alpha')");
  await p.fill("#t input", "bravo"); await p.waitForSelector("#t .sug .it[data-id]:has-text('Bravo')"); await p.click("#t .sug .it[data-id]:has-text('Bravo')"); await p.click("#go"); await p.waitForSelector(".opt");
  await p.screenshot({ path: "/tmp/oya-shots/plan.png", fullPage: true });
  ok(errors.length === 0, "no errors " + errors.join("|"));
  await b.close(); srv.kill(); await pool.end();
  console.log(fails ? `\n${fails} FAILED` : "\nALL PASSED"); process.exit(fails ? 1 : 0);
})();
