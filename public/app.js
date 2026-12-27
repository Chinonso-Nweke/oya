(() => {
  const API = window.OYA_API || "";
  const app = document.getElementById("app");
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const MODES = { danfo: ["Danfo", "🚌"], bus: ["Bus", "🚍"], brt: ["BRT", "🚎"], keke: ["Keke", "🛺"], okada: ["Okada", "🏍️"], taxi: ["Taxi", "🚕"], train: ["Train", "🚆"], ferry: ["Ferry", "⛴️"] };
  const naira = (n) => "₦" + Number(n).toLocaleString("en-NG");
  const ls = { get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} } };
  let device = ls.get("oya_device", null);
  if (!device) { device = Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => "abcdefghijklmnopqrstuvwxyz0123456789"[b % 36]).join(""); ls.set("oya_device", device); }

  async function api(path, opts = {}) {
    const r = await fetch(API + "/api" + path, { method: opts.method || "GET", headers: { "Content-Type": "application/json", "X-Device": device }, body: opts.body ? JSON.stringify(opts.body) : undefined });
    let j = null; try { j = await r.json(); } catch {}
    if (!r.ok) throw new Error((j && j.error) || "Something went wrong. Please try again.");
    return j;
  }
  function toast(m) { document.querySelectorAll(".toast").forEach((x) => x.remove()); const t = document.createElement("div"); t.className = "toast"; t.textContent = m; document.body.appendChild(t); setTimeout(() => t.remove(), 2800); }
  const here = () => new Promise((res, rej) => { if (!navigator.geolocation) return rej(new Error("Your phone cannot share its location here.")); navigator.geolocation.getCurrentPosition((p) => res({ lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy }), () => rej(new Error("Could not get your location. Allow location for Oya, or pick a stop by name.")), { enableHighAccuracy: true, timeout: 15000 }); });

  function shell(view, body) {
    const tabs = [["plan", "#/", "🧭", "Go"], ["add", "#/add", "➕", "Add ride"], ["capture", "#/ride", "🎙️", "Record"], ["map", "#/map", "🗺️", "Map"], ["me", "#/me", "👤", "Me"]];
    app.innerHTML = `<header><div class="logo"><img src="/icon.svg" width="30" height="30" alt="">Oya</div></header>${body}<nav class="tabs">${tabs.map(([v, h, i, t]) => `<a href="${h}" class="${view === v ? "on" : ""}"><b>${i}</b>${t}</a>`).join("")}</nav>`;
  }

  // ---- a box that searches stops as you type ----
  function stopPicker(host, { label, onPick, allowHere = true, placeholder = "Type a stop, junction or landmark" }) {
    host.innerHTML = `<label class="f">${label}</label><input type="search" autocomplete="off" placeholder="${placeholder}"><div class="sug" hidden></div><div class="small muted pick"></div>`;
    const inp = $("input", host), box = $(".sug", host), pick = $(".pick", host);
    let timer, chosen = null;
    const set = (v, text) => { chosen = v; inp.value = text; box.hidden = true; pick.textContent = v && v.stopId ? "" : v ? "Using your current location" : ""; onPick(v); };
    inp.oninput = () => {
      chosen = null; onPick(null); clearTimeout(timer);
      const q = inp.value.trim();
      timer = setTimeout(async () => {
        let items = [];
        if (allowHere && q.length < 2) items.push(`<button data-here="1">📍 <b>My location</b></button>`);
        if (q.length >= 2) { try { const { stops } = await api("/stops?q=" + encodeURIComponent(q)); items = items.concat(stops.map((s) => `<button data-id="${s.id}" data-name="${esc(s.name)}">🚏 ${esc(s.name)}<br><small>${esc([s.area, s.landmark].filter(Boolean).join(" · "))}</small></button>`)); if (!stops.length) items.push(`<button disabled><small>No stop called that yet. You can add it from the Add ride tab.</small></button>`); } catch (e) { items.push(`<button disabled><small>${esc(e.message)}</small></button>`); } }
        box.innerHTML = items.join(""); box.hidden = !items.length;
      }, 200);
    };
    inp.onfocus = () => { if (!inp.value) inp.oninput(); };
    box.onclick = async (e) => {
      const b = e.target.closest("button"); if (!b) return;
      if (b.dataset.here) { try { pick.textContent = "Finding you…"; const p = await here(); set({ lat: p.lat, lng: p.lng }, "My location"); } catch (er) { pick.textContent = er.message; box.hidden = true; } }
      else if (b.dataset.id) set({ stopId: Number(b.dataset.id) }, b.dataset.name);
    };
    return { get: () => chosen, set };
  }

  // ---- PLAN A JOURNEY ----
  function viewPlan() {
    const p = ls.get("oya_pref", "easiest"); let from = null, to = null, pref = p;
    shell("plan", `<h1>Where are you going?</h1><p class="muted" style="margin-top:0">Real danfo, BRT and keke routes, with fares from people who ride them.</p>
      <div id="stats" class="small muted"></div>
      <div id="f"></div><div id="t"></div>
      <div class="chips" id="prefs">${[["easiest", "Easiest"], ["fastest", "Fastest"], ["cheapest", "Affordable"], ["fewest", "Fewest changes"]].map(([v, l]) => `<button class="chip ${pref === v ? "on" : ""}" data-p="${v}">${l}</button>`).join("")}</div>
      <button class="btn primary big" id="go">Show me how to get there</button><div id="out"></div>`);
    api("/stats").then((s) => { $("#stats").textContent = s.rides ? `${s.rides} rides and ${s.stops} stops added by ${s.contributors} commuters. ${s.verified} verified.` : "No routes yet. Be the first to add one."; }).catch(() => {});
    const pf = stopPicker($("#f"), { label: "From", onPick: (v) => (from = v) });
    const pt = stopPicker($("#t"), { label: "To", onPick: (v) => (to = v), allowHere: false });
    $("#prefs").onclick = (e) => { const b = e.target.closest("button"); if (!b) return; pref = b.dataset.p; ls.set("oya_pref", pref); document.querySelectorAll("#prefs .chip").forEach((c) => c.classList.toggle("on", c === b)); };
    $("#go").onclick = async () => {
      const f = pf.get(), t = pt.get();
      if (!f || !t) return toast("Choose where you are and where you are going from the list.");
      const q = new URLSearchParams({ pref });
      if (f.stopId) q.set("fromStop", f.stopId); else { q.set("fromlat", f.lat); q.set("fromlng", f.lng); }
      if (t.stopId) q.set("toStop", t.stopId); else { q.set("tolat", t.lat); q.set("tolng", t.lng); }
      const out = $("#out"); out.innerHTML = `<p class="empty">Looking…</p>`;
      try { const r = await api("/journey?" + q); out.innerHTML = renderOptions(r); bindOptions(out); } catch (e) { out.innerHTML = `<div class="card warn">${esc(e.message)}</div>`; }
    };
  }
  const trustBadge = (s) => s.status === "verified" ? `<span class="badge verified">✓ Verified</span>` : `<span class="badge community">Reported by commuters</span>`;
  function renderOptions(r) {
    if (!r.options.length) return `<div class="card"><h3>No route yet</h3><p class="muted">${r.reason === "no-stop-near-start" ? "There is no stop near where you are yet." : r.reason === "no-stop-near-end" ? "There is no stop near your destination yet." : "Nobody has added a ride that connects these two places."} You can fix that: ride it once and add it, and the next person gets directions.</p><a class="btn primary" href="#/add">Add a ride</a></div>`;
    return r.options.map((o, i) => `<div class="card opt"><div class="top"><div><div class="big">${o.minutes} min</div><div class="small muted">${o.changes === 0 ? "No changes" : o.changes + " change" + (o.changes > 1 ? "s" : "")} · ${o.walkMinutes} min walking</div></div><div class="fare">${o.fare != null ? "≈ " + naira(o.fare) : "fare not reported"}</div></div>
      <div style="margin:6px 0">${o.tags.map((t) => `<span class="badge">${esc(t)}</span>`).join("")}${o.weakest ? `<span class="badge community">Some rides not yet verified</span>` : `<span class="badge verified">All rides verified</span>`}</div>
      <ol class="steps">${o.steps.map(renderStep).join("")}</ol></div>`).join("") + `<p class="small muted">Fares are what commuters last reported. They can change, so keep a little extra.</p>`;
  }
  function renderStep(s) {
    if (s.kind === "walk") { const n = s.toStopInfo; return `<li><span class="ic">🚶</span>${s.final ? `Walk about ${s.minutes} min to your destination.` : `Walk about ${s.minutes} min (${s.meters} m) to <b>${esc(n ? n.name : "the next stop")}</b>${n && n.landmark ? `, ${esc(n.landmark)}` : ""}.`}</li>`; }
    const m = MODES[s.mode] || ["Ride", "🚌"], b = s.boardInfo || {}, a = s.alightInfo || {};
    return `<li><span class="ic">${m[1]}</span><b>${esc(m[0])}${s.vehicle ? ` going to ${esc(s.vehicle)}` : ""}</b><br>Board at <b>${esc(b.name)}</b>${b.landmark ? ` (${esc(b.landmark)})` : ""}.<br>Get off at <b>${esc(a.name)}</b>${a.landmark ? ` (${esc(a.landmark)})` : ""}.
      <div class="small muted">${s.minutes} min · ${s.fare != null ? naira(s.fare) : "fare not reported"} ${trustBadge(s)}${s.stale ? `<span class="badge stale">Not confirmed for 3+ months</span>` : ""}${s.lastVerified ? ` · last confirmed ${esc(s.lastVerified)}` : ""}</div>
      <div class="row">${s.legIds.map((id) => `<button class="btn small" data-confirm="${id}">👍 Still right</button><button class="btn small" data-flag="${id}">👎 Wrong now</button>`).join("")}</div></li>`;
  }
  function bindOptions(root) {
    root.onclick = async (e) => {
      const c = e.target.closest("[data-confirm]"), f = e.target.closest("[data-flag]"); if (!c && !f) return;
      try {
        if (c) { const fare = prompt("Did you pay a different fare? Type it, or leave empty if it is still the same.", ""); const body = {}; if (fare && Number(fare) >= 0) body.fare = Number(fare); await api(`/legs/${c.dataset.confirm}/confirm`, { method: "POST", body }); toast("Thanks. You helped keep this right."); }
        else { const note = prompt("What is wrong? (for example: fare is now 500, or the bus no longer goes there)", ""); await api(`/legs/${f.dataset.flag}/flag`, { method: "POST", body: { note: note || "" } }); toast("Thanks. We will check this ride."); }
      } catch (er) { toast(er.message); }
    };
  }

  // ---- ADD A RIDE ----
  function viewAdd(prefill = {}) {
    let board = prefill.board || null, alight = prefill.alight || null, mode = prefill.mode || "danfo";
    shell("add", `<h1>Add a ride</h1><p class="muted" style="margin-top:0">One trip you have taken: where you got on, where you got off, and what you paid. It takes a minute and helps everyone.</p>
      <div class="card"><div id="b"></div><div class="row"><button class="btn small" id="newB">+ New stop</button></div><div id="nb"></div></div>
      <div class="card"><div id="a"></div><div class="row"><button class="btn small" id="newA">+ New stop</button></div><div id="na"></div></div>
      <div class="card"><label class="f">How did you travel?</label><div class="chips" id="modes">${Object.entries(MODES).map(([k, [n, i]]) => `<button class="chip ${k === mode ? "on" : ""}" data-m="${k}">${i} ${n}</button>`).join("")}</div>
      <label class="f">Destination written on the vehicle, or its line name (for example Oshodi, or Ikorodu line)</label><input id="veh" maxlength="50" placeholder="Where the vehicle says it is going" value="${esc(prefill.vehicle || "")}">
      <label class="f">What did you pay? (₦)</label><input id="fare" inputmode="numeric" placeholder="300" value="${prefill.fare ?? ""}">
      <label class="f">About how many minutes did it take?</label><input id="min" inputmode="numeric" placeholder="30" value="${prefill.minutes ?? ""}"></div>
      <button class="btn primary big" id="save">Save ride</button>`);
    const pb = stopPicker($("#b"), { label: "Where did you get on?", onPick: (v) => (board = v && v.stopId ? v : null), allowHere: false });
    const pa = stopPicker($("#a"), { label: "Where did you get off?", onPick: (v) => (alight = v && v.stopId ? v : null), allowHere: false });
    if (prefill.boardName) pb.set(board, prefill.boardName); if (prefill.alightName) pa.set(alight, prefill.alightName);
    const newStop = (slot, picker, set) => async () => {
      const host = $(slot);
      host.innerHTML = `<div class="card"><label class="f">Name of the stop or junction</label><input id="ns" maxlength="60"><label class="f">A landmark people know (optional, for example: opposite the filling station)</label><input id="nl" maxlength="100"><div class="row"><button class="btn primary small" id="nsave">Use my current location for it</button><button class="btn small" id="nmap">Pick on the map</button></div><div class="small muted" id="nmsg"></div></div>`;
      const make = async (pos) => { try { const r = await api("/stops", { method: "POST", body: { name: $("#ns").value, landmark: $("#nl").value, lat: pos.lat, lng: pos.lng } }); host.innerHTML = ""; picker.set({ stopId: r.stop.id }, r.stop.name); set({ stopId: r.stop.id }); toast(r.existing ? "That stop was already there. Using it." : "Stop added."); } catch (e) { $("#nmsg").textContent = e.message; } };
      $("#nsave").onclick = async () => { $("#nmsg").textContent = "Finding you…"; try { await make(await here()); } catch (e) { $("#nmsg").textContent = e.message; } };
      $("#nmap").onclick = () => pickOnMap(host, make);
    };
    $("#newB").onclick = newStop("#nb", pb, (v) => (board = v)); $("#newA").onclick = newStop("#na", pa, (v) => (alight = v));
    $("#modes").onclick = (e) => { const b = e.target.closest("button"); if (!b) return; mode = b.dataset.m; document.querySelectorAll("#modes .chip").forEach((c) => c.classList.toggle("on", c === b)); };
    $("#save").onclick = async () => {
      if (!board || !alight) return toast("Choose both stops from the list, or add a new stop.");
      try { const r = await api("/legs", { method: "POST", body: { from: board.stopId, to: alight.stopId, mode, vehicle: $("#veh").value, fare: $("#fare").value, minutes: $("#min").value } }); toast(r.created ? "Ride added. Thank you!" : "That ride was already there. You confirmed it."); location.hash = "#/"; } catch (e) { toast(e.message); }
    };
  }

  // ---- map helpers (MapLibre + OpenStreetMap) ----
  function loadMap() { return new Promise((res, rej) => { if (window.maplibregl) return res(window.maplibregl); const s = document.createElement("script"); s.src = "/vendor/maplibre-gl.js"; s.onload = () => res(window.maplibregl); s.onerror = () => rej(new Error("The map could not load. Check your data connection.")); document.head.appendChild(s); }); }
  const STYLE = { version: 8, sources: { osm: { type: "raster", tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"], tileSize: 256, attribution: "© OpenStreetMap contributors", maxzoom: 19 } }, layers: [{ id: "osm", type: "raster", source: "osm" }] };
  async function makeMap(el, center = [3.38, 6.52], zoom = 11) { const g = await loadMap(); return new g.Map({ container: el, style: STYLE, center, zoom, attributionControl: { compact: true } }); }
  async function pickOnMap(host, onPick) {
    const wrap = document.createElement("div"); wrap.innerHTML = `<div class="map" style="height:300px"></div><div class="small muted">Move the map so the pin is on the stop, then tap Use this spot.</div><button class="btn primary" id="spot">Use this spot</button>`; host.appendChild(wrap);
    try { const m = await makeMap($(".map", wrap)); const pin = document.createElement("div"); pin.textContent = "📍"; pin.style.cssText = "position:absolute;left:50%;top:50%;transform:translate(-50%,-100%);font-size:28px;pointer-events:none;z-index:2"; $(".map", wrap).appendChild(pin); $("#spot").onclick = () => { const c = m.getCenter(); onPick({ lat: c.lat, lng: c.lng }); }; here().then((p) => m.jumpTo({ center: [p.lng, p.lat], zoom: 16 })).catch(() => {}); } catch (e) { wrap.innerHTML = `<p class="muted">${esc(e.message)}</p>`; }
  }

  // ---- RECORD A RIDE AS YOU TRAVEL ----
  function viewCapture() {
    const s = ls.get("oya_cap", null);
    if (!s) {
      shell("capture", `<h1>Record a ride</h1><p class="muted" style="margin-top:0">Start when you board, stop when you get off. Oya remembers where you were, so you only add the fare afterwards.</p>
        <div class="card"><div class="chips" id="modes">${Object.entries(MODES).map(([k, [n, i]]) => `<button class="chip ${k === "danfo" ? "on" : ""}" data-m="${k}">${i} ${n}</button>`).join("")}</div>
        <label class="f">Destination written on the vehicle</label><input id="veh" placeholder="for example Oshodi" maxlength="50"></div><button class="btn primary big" id="start">I have boarded</button><div class="small muted" id="msg" style="margin-top:8px"></div>`);
      let mode = "danfo"; $("#modes").onclick = (e) => { const b = e.target.closest("button"); if (!b) return; mode = b.dataset.m; document.querySelectorAll("#modes .chip").forEach((c) => c.classList.toggle("on", c === b)); };
      $("#start").onclick = async () => { $("#msg").textContent = "Finding you…"; try { const p = await here(); ls.set("oya_cap", { mode, vehicle: $("#veh").value, at: Date.now(), start: p }); viewCapture(); } catch (e) { $("#msg").textContent = e.message; } };
      return;
    }
    const mins = () => Math.max(1, Math.round((Date.now() - s.at) / 60000));
    shell("capture", `<h1>Riding…</h1><div class="card rec"><div class="pulse">● Recording</div><div class="big" style="font-size:30px" id="t">${mins()} min</div><div class="muted small">${esc((MODES[s.mode] || [""])[0])}${s.vehicle ? " going to " + esc(s.vehicle) : ""}</div></div><button class="btn primary big" id="stop">I have got off</button><div class="row"><button class="btn" id="cancel">Cancel</button></div><div class="small muted" id="msg"></div>`);
    const iv = setInterval(() => { const t = $("#t"); if (t) t.textContent = mins() + " min"; else clearInterval(iv); }, 15000);
    $("#cancel").onclick = () => { ls.set("oya_cap", null); clearInterval(iv); viewCapture(); };
    $("#stop").onclick = async () => { $("#msg").textContent = "Finding you…"; try { const p = await here(); clearInterval(iv); finishCapture(s, p, mins()); } catch (e) { $("#msg").textContent = e.message; } };
  }
  async function nearestStop(p) { try { const { stops } = await api(`/stops?lat=${p.lat}&lng=${p.lng}`); return stops.length && stops[0].meters <= 150 ? stops[0] : null; } catch { return null; } }
  async function finishCapture(s, end, minutes) {
    const [bs, as] = await Promise.all([nearestStop(s.start), nearestStop(end)]);
    shell("capture", `<h1>Nice ride</h1><p class="muted" style="margin-top:0">${minutes} min. Just confirm the stops and the fare.</p>
      <div class="card"><h3>Got on</h3>${bs ? `<p>Near <b>${esc(bs.name)}</b></p>` : `<label class="f">This place is new. What is it called?</label><input id="bn" maxlength="60"><label class="f">Landmark (optional)</label><input id="bl" maxlength="100">`}</div>
      <div class="card"><h3>Got off</h3>${as ? `<p>Near <b>${esc(as.name)}</b></p>` : `<label class="f">This place is new. What is it called?</label><input id="an" maxlength="60"><label class="f">Landmark (optional)</label><input id="al" maxlength="100">`}</div>
      <div class="card"><label class="f">What did you pay? (₦)</label><input id="fare" inputmode="numeric"></div><button class="btn primary big" id="save">Save ride</button><div class="small muted" id="msg"></div>`);
    $("#save").onclick = async () => {
      try {
        const mk = async (known, p, n, l) => known ? known.id : (await api("/stops", { method: "POST", body: { name: $(n).value, landmark: $(l).value, lat: p.lat, lng: p.lng } })).stop.id;
        const from = await mk(bs, s.start, "#bn", "#bl"), to = await mk(as, end, "#an", "#al");
        await api("/legs", { method: "POST", body: { from, to, mode: s.mode, vehicle: s.vehicle, fare: $("#fare").value, minutes } });
        ls.set("oya_cap", null); toast("Ride saved. Thank you!"); location.hash = "#/";
      } catch (e) { $("#msg").textContent = e.message; }
    };
  }

  // ---- MAP OF STOPS ----
  async function viewMap() {
    shell("map", `<h1>Stops</h1><p class="muted" style="margin-top:0">Every stop added so far. Tap one to see the rides that leave from it.</p><div class="map" id="m"></div><div id="info"></div>`);
    try {
      const [m, { stops }, { legs }] = await Promise.all([makeMap($("#m")), api("/stops"), api("/legs")]);
      const byId = new Map(stops.map((s) => [s.id, s]));
      m.on("load", () => stops.forEach((s) => { const el = document.createElement("div"); el.textContent = "📍"; el.style.cssText = "font-size:24px;cursor:pointer"; el.onclick = () => { const out = legs.filter((l) => l.from === s.id); $("#info").innerHTML = `<div class="card"><h3>${esc(s.name)}</h3><div class="small muted">${esc([s.area, s.landmark].filter(Boolean).join(" · "))}</div>${out.length ? out.map((l) => `<p>${(MODES[l.mode] || ["", ""])[1]} to <b>${esc((byId.get(l.to) || {}).name)}</b>${l.vehicle ? ` (${esc(l.vehicle)})` : ""}: ${l.fare != null ? naira(l.fare) : "fare not reported"}, ${l.minutes} min ${trustBadge(l)}</p>`).join("") : `<p class="muted">No rides added from here yet.</p>`}</div>`; }; new maplibregl.Marker({ element: el, anchor: "bottom" }).setLngLat([s.lng, s.lat]).addTo(m); }));
      if (!stops.length) $("#info").innerHTML = `<div class="empty">No stops yet. Add a ride and its stops will show up here.</div>`;
    } catch (e) { const el = $("#m"); if (el) el.outerHTML = `<div class="card warn">${esc(e.message)}</div>`; }
  }

  // ---- ME ----
  async function viewMe() {
    shell("me", `<h1>You</h1><div id="me" class="card">Loading…</div>
      <h2>How we keep it right</h2><div class="card"><p><span class="badge community">Reported by commuters</span> One person said it. Useful, but not checked.</p><p><span class="badge verified">✓ Verified</span> Three different people confirmed the ride.</p><p><span class="badge stale">Not confirmed for 3+ months</span> Fares change, so old reports get a warning.</p><p class="small muted">If two or more people say a ride is wrong, it stops being suggested until someone confirms it again. Only fares and routes are collected. Your account is a random code on this phone, not your name.</p></div>
      <h2>Points</h2><div class="card small muted">New ride 10 · new stop 5 · confirming a ride 3 · flagging a problem 1. Badges: Newcomer, Regular (30), Route Master (80), Lagos Navigator (200).</div>`);
    try { const m = await api("/me"); $("#me").innerHTML = `<div class="big" style="font-size:30px;font-weight:800">${m.points} points</div><div class="badge verified">${esc(m.badge)}</div><p class="muted">${m.rides} rides added · ${m.confirmations} confirmations · ${m.stops} stops added</p>`; } catch (e) { $("#me").textContent = e.message; }
  }

  function route() { const h = location.hash || "#/"; ({ "#/add": viewAdd, "#/ride": viewCapture, "#/map": viewMap, "#/me": viewMe }[h] || viewPlan)(); window.scrollTo(0, 0); }
  window.addEventListener("hashchange", route);
  if (!/^(localhost|127\.0\.0\.1)$/.test(location.hostname) && "serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
  route();
})();
