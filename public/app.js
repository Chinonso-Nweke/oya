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

  const session = { get token() { return ls.get("oya_token", null); }, set(t, u) { ls.set("oya_token", t); ls.set("oya_user", u); }, clear() { ls.set("oya_token", null); ls.set("oya_user", null); }, get user() { return ls.get("oya_user", null); } };
  async function api(path, opts = {}) {
    const headers = { "Content-Type": "application/json", "X-Device": device };
    if (session.token) headers.Authorization = "Bearer " + session.token;
    const r = await fetch(API + "/api" + path, { method: opts.method || "GET", headers, body: opts.body ? JSON.stringify(opts.body) : undefined });
    let j = null; try { j = await r.json(); } catch {}
    if (r.status === 401 && session.token && !path.startsWith("/auth/login")) { session.clear(); if (!path.startsWith("/auth/logout")) toast("You were logged out. Please log in again."); }
    if (!r.ok) throw new Error((j && j.error) || "Something went wrong. Please try again.");
    return j;
  }
  // ---- light / dark ----
  const ICON = {
    go: '<path d="M3 11l18-8-8 18-2-8-8-2z"/>', add: '<circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/>', rec: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3" fill="currentColor"/>',
    map: '<path d="M9 4L3 6v14l6-2 6 2 6-2V4l-6 2-6-2zM9 4v14M15 6v14"/>', me: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>', moon: '<path d="M21 13A9 9 0 1111 3a7 7 0 0010 10z"/>',
    swap: '<path d="M7 4v16M7 20l-3-3M7 20l3-3M17 20V4M17 4l-3 3M17 4l3 3"/>', share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4"/>',
  };
  const svg = (n) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[n]}</svg>`;
  const mq = window.matchMedia("(prefers-color-scheme: dark)");
  const themePref = () => ls.get("oya_theme", "auto");
  function applyTheme() {
    const pref = themePref(), dark = pref === "dark" || (pref === "auto" && mq.matches);
    document.documentElement.dataset.resolved = dark ? "dark" : "light";
    const m = document.querySelector('meta[name="theme-color"]'); if (m) m.content = dark ? "#0b1220" : "#2563eb";
  }
  mq.addEventListener && mq.addEventListener("change", applyTheme);
  applyTheme();
  function toggleTheme() { const dark = document.documentElement.dataset.resolved === "dark"; ls.set("oya_theme", dark ? "light" : "dark"); applyTheme(); const b = $("#themeBtn"); if (b) b.innerHTML = svg(dark ? "moon" : "sun"); }

  function toast(m) { document.querySelectorAll(".toast").forEach((x) => x.remove()); const t = document.createElement("div"); t.className = "toast"; t.textContent = m; document.body.appendChild(t); setTimeout(() => t.remove(), 2800); }
  const here = () => new Promise((res, rej) => { if (!navigator.geolocation) return rej(new Error("Your phone cannot share its location here.")); navigator.geolocation.getCurrentPosition((p) => res({ lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy }), () => rej(new Error("Could not get your location. Allow location for Oya, or pick a stop by name.")), { enableHighAccuracy: true, timeout: 15000 }); });

  // ---- language: English, Pidgin, Yoruba (key screens; AI translated, so tell us if a word is off) ----
  const I18N = {
    pcm: { nav_go: "Go", nav_add: "Put ride", nav_rec: "Record", nav_map: "Map", nav_me: "Me", plan_h1: "Where you dey go?", plan_sub: "Real danfo, BRT and keke routes, with fare wey people wey dey ride tell us.", from: "From", to: "Where you dey go", find: "Show me how to reach there", p_easiest: "Easiest", p_fastest: "Quickest", p_cheapest: "Cheapest", p_fewest: "Less change", w_now: "Now", w_peak: "Go-slow time", w_day: "Day", w_night: "Night", right: "Still correct", wrong: "No longer correct", share_route: "Share this route", share_trip: "Share my trip live", save_route: "Save this route", saved: "Your saved routes", delay: "Report delay", lang: "Language" },
    yo: { nav_go: "Lọ", nav_add: "Fi kun", nav_rec: "Gba silẹ", nav_map: "Maapu", nav_me: "Èmi", plan_h1: "Ibo ni o nlọ?", plan_sub: "Awọn ọna danfo, BRT ati keke gidi, pẹlu owo ọkọ ti awọn ero sọ fun wa.", from: "Lati", to: "Si", find: "Fi bi mo ṣe le de ibẹ han mi", p_easiest: "Rọrun julọ", p_fastest: "Yara julọ", p_cheapest: "Olowo poku", p_fewest: "Iyipada kere", w_now: "Bayii", w_peak: "Go-slow", w_day: "Ọsan", w_night: "Alẹ́", right: "Ṣi tọ́", wrong: "Kò tọ́ mọ́", share_route: "Pin ọna yii", share_trip: "Pin irin-ajo mi", save_route: "Fi ọna yii pamọ", saved: "Awọn ọna ti o fipamọ", delay: "Sọ nipa idaduro", lang: "Èdè" },
  };
  const T = (k, en) => (I18N[ls.get("oya_lang", "en")] || {})[k] || en;
  // Lagos time of day: rush hour = weekdays 6-10am and 4-8pm, night = 9pm-5am.
  function periodNow() {
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Lagos", hour: "numeric", hourCycle: "h23", weekday: "short" }).formatToParts(new Date()).map((x) => [x.type, x.value]));
    const h = Number(p.hour), wd = !/Sat|Sun/.test(p.weekday);
    if (h >= 21 || h < 5) return "night";
    if (wd && ((h >= 6 && h < 10) || (h >= 16 && h < 20))) return "peak";
    return "day";
  }
  const PERIOD_NAME = { peak: "Rush hour", day: "Daytime", night: "Night" };
  const ago = (iso) => { if (!iso) return ""; const d = Math.floor((Date.now() - new Date(iso + "T12:00:00Z")) / 86400000); return d <= 0 ? "today" : d === 1 ? "yesterday" : d + " days ago"; };
  const PUBLIC = window.OYA_API ? "https://oya-umber.vercel.app" : location.origin;

  // ---- sharing my trip: the phone sends its position every 20 seconds while this page is open ----
  let activeTrip = null;
  function stopTrip(quiet) { if (!activeTrip) return; const t = activeTrip; activeTrip = null; navigator.geolocation.clearWatch(t.watch); api(`/trips/${t.token}/end`, { method: "POST", body: {} }).catch(() => {}); if (!quiet) toast("Stopped sharing your trip"); const b = $("#tripbar"); if (b) b.remove(); }
  function showTripBar() { if ($("#tripbar") || !activeTrip) return; const h = $("header"); h.insertAdjacentHTML("afterend", `<div id="tripbar" class="offline" style="background:var(--okbg);color:var(--ok)">📍 Sharing your trip live · <a href="#" id="tripstop" style="color:inherit;text-decoration:underline">Stop</a></div>`); $("#tripstop").onclick = (e) => { e.preventDefault(); stopTrip(); }; }
  async function startTrip(from, to, summary) {
    if (!navigator.geolocation) throw new Error("This phone cannot share its location here.");
    stopTrip(true);
    const { token } = await api("/trips", { method: "POST", body: { from, to, summary } });
    let last = 0;
    const watch = navigator.geolocation.watchPosition((p) => { if (Date.now() - last < 20000) return; last = Date.now(); api(`/trips/${token}/ping`, { method: "POST", body: { lat: p.coords.latitude, lng: p.coords.longitude } }).catch(() => {}); }, () => toast("Could not read your location. Check the location permission."), { enableHighAccuracy: true, maximumAge: 10000 });
    activeTrip = { token, watch };
    return `${PUBLIC}/#/trip/${token}`;
  }

  function shell(view, body) {
    const tabs = [["plan", "#/", "go", T("nav_go", "Go")], ["add", "#/add", "add", T("nav_add", "Add ride")], ["capture", "#/ride", "rec", T("nav_rec", "Record")], ["map", "#/map", "map", T("nav_map", "Map")], ["me", "#/me", "me", T("nav_me", "Me")]];
    const dark = document.documentElement.dataset.resolved === "dark";
    app.innerHTML = `<header><div class="logo"><img src="/icon.svg" width="30" height="30" alt="">Oya</div><button class="icon-btn" id="themeBtn" aria-label="Switch between light and dark">${svg(dark ? "sun" : "moon")}</button></header>${activeTrip ? `<div id="tripbar" class="offline" style="background:var(--okbg);color:var(--ok)">📍 Sharing your trip live · <a href="#" id="tripstop" style="color:inherit;text-decoration:underline">Stop</a></div>` : ""}${navigator.onLine === false ? `<div class="offline">You are offline. Searching needs a connection.</div>` : ""}${body}<nav class="tabs">${tabs.map(([v, h, i, t]) => `<a href="${h}" class="${view === v ? "on" : ""}">${svg(i)}${t}</a>`).join("")}</nav>`;
    $("#themeBtn").onclick = toggleTheme;
    const ts = $("#tripstop"); if (ts) ts.onclick = (e) => { e.preventDefault(); stopTrip(); };
  }

  // ---- places you used before, and places you starred ----
  const recents = { get: () => ls.get("oya_recent", []), add(st) { const a = this.get().filter((x) => x.id !== st.id); a.unshift({ id: st.id, name: st.name, area: st.area || "", landmark: st.landmark || "" }); ls.set("oya_recent", a.slice(0, 6)); } };
  const favs = { get: () => ls.get("oya_favs", []), has(id) { return this.get().some((x) => x.id === id); }, toggle(st) { let a = this.get(); if (this.has(st.id)) a = a.filter((x) => x.id !== st.id); else a.unshift({ id: st.id, name: st.name, area: st.area || "", landmark: st.landmark || "" }); ls.set("oya_favs", a.slice(0, 20)); } };
  async function geoAllowed() { try { const r = await navigator.permissions.query({ name: "geolocation" }); return r.state === "granted"; } catch { return false; } }

  // ---- a box that searches stops as you type, and offers suggestions when you tap it ----
  function stopPicker(host, { label, onPick, allowHere = true, placeholder = "Search a stop, junction or landmark" }) {
    host.className = "pk";
    host.innerHTML = `<label class="f">${label}</label><input type="search" autocomplete="off" placeholder="${placeholder}"><div class="sug" hidden></div><div class="small muted pick"></div>`;
    const inp = $("input", host), box = $(".sug", host), pick = $(".pick", host);
    let timer, chosen = null, token = 0, stopsById = new Map();
    const row = (st, sub, meters) => { stopsById.set(String(st.id), st); return `<div class="it" role="button" tabindex="0" data-id="${st.id}"><span class="ico">🚏</span><span class="tx"><b>${esc(st.name)}</b><small>${esc(sub || [st.area, st.landmark].filter(Boolean).join(" · "))}</small></span>${meters != null ? `<span class="m">${meters < 1000 ? meters + " m" : (meters / 1000).toFixed(1) + " km"}</span>` : ""}<button class="star ${favs.has(st.id) ? "on" : ""}" data-star="${st.id}" aria-label="Save this place">${favs.has(st.id) ? "★" : "☆"}</button></div>`; };
    const sec = (title, items) => (items.length ? `<div class="hd">${title}</div>${items.join("")}` : "");
    const set = (v, text) => { chosen = v; inp.value = text; box.hidden = true; pick.textContent = v && !v.stopId ? "Using your current location" : ""; onPick(v); };
    const render = (html) => { box.innerHTML = html; box.hidden = !html; };
    async function suggest() {
      const my = ++token, q = inp.value.trim();
      if (q.length >= 2) {
        try { const { stops } = await api("/stops?q=" + encodeURIComponent(q)); if (my !== token) return; render(stops.length ? stops.map((s) => row(s)).join("") : `<div class="it"><span class="tx"><small>No stop called that yet. You can add it from the Add ride tab.</small></span></div>`); } catch (e) { render(`<div class="it"><span class="tx"><small>${esc(e.message)}</small></span></div>`); }
        return;
      }
      if (q.length) return render("");
      let html = allowHere ? `<div class="it" role="button" tabindex="0" data-here="1"><span class="ico">📍</span><span class="tx"><b>My location</b><small>Use where you are now</small></span></div>` : "";
      html += sec("Saved places", favs.get().map((x) => row(x)));
      html += sec("Recent", recents.get().filter((r) => !favs.has(r.id)).slice(0, 4).map((x) => row(x)));
      render(html + `<div class="hd">Near you and popular</div><div class="it"><span class="tx"><small>Loading…</small></span></div>`);
      let near = [], pop = [];
      try {
        if (await geoAllowed()) { const p = await here(); near = (await api(`/stops?lat=${p.lat}&lng=${p.lng}&limit=5`)).stops.filter((s) => s.meters <= 3000); }
        pop = (await api("/stops?popular=1")).stops;
      } catch {}
      if (my !== token) return;
      const seen = new Set();
      const fresh = (arr) => arr.filter((s) => !seen.has(s.id) && seen.add(s.id));
      const nearHtml = sec("Near you", fresh(near).map((s) => row(s, null, s.meters)));
      const popHtml = sec("Popular stops", fresh(pop).slice(0, 6).map((s) => row(s)));
      const hint = !near.length && !allowHere ? "" : "";
      render(html + nearHtml + popHtml + (nearHtml || popHtml ? "" : `<div class="it"><span class="tx"><small>No stops yet. Add a ride and its stops will show up here.</small></span></div>`) + hint);
    }
    inp.oninput = () => { chosen = null; onPick(null); clearTimeout(timer); timer = setTimeout(suggest, 180); };
    inp.onfocus = () => { suggest(); setTimeout(() => host.scrollIntoView({ block: "start", behavior: "smooth" }), 250); };
    document.addEventListener("click", (e) => { if (!host.contains(e.target)) box.hidden = true; });
    const choose = (el) => {
      if (el.dataset.here) { pick.textContent = "Finding you…"; here().then((p) => set({ lat: p.lat, lng: p.lng }, "My location")).catch((er) => { pick.textContent = er.message; box.hidden = true; }); }
      else if (el.dataset.id) { const st = stopsById.get(el.dataset.id); recents.add(st); set({ stopId: st.id }, st.name); }
    };
    box.onclick = (e) => {
      const star = e.target.closest("[data-star]");
      if (star) { const st = stopsById.get(star.dataset.star); favs.toggle(st); star.classList.toggle("on", favs.has(st.id)); star.textContent = favs.has(st.id) ? "★" : "☆"; toast(favs.has(st.id) ? "Saved to your places" : "Removed from saved places"); return; }
      const it = e.target.closest(".it[data-id],.it[data-here]"); if (it) choose(it);
    };
    box.onkeydown = (e) => { if (e.key === "Enter") { const it = e.target.closest(".it[data-id],.it[data-here]"); if (it) choose(it); } };
    return { get: () => chosen, set, stopsById };
  }

  // ---- PLAN A JOURNEY ----
  let lastPlan = { fn: "", tn: "", from: null, to: null };
  function viewPlan() {
    let from = null, to = null, pref = ls.get("oya_pref", "easiest"), when = ls.get("oya_when", "now");
    const saved = ls.get("oya_routes", []);
    shell("plan", `<h1>${T("plan_h1", "Where are you going?")}</h1><p class="muted" style="margin:0 0 10px">${T("plan_sub", "Real danfo, BRT and keke routes, with fares from people who ride them.")}</p>
      ${saved.length ? `<div class="small muted" style="margin:4px 0">${T("saved", "Your saved routes")}</div><div class="chips" id="saved">${saved.map((r, i) => `<button class="chip" data-run="${i}">⭐ ${esc(r.fn)} → ${esc(r.tn)}</button>`).join("")}</div>` : ""}
      <div class="card planner"><div id="f"></div><div id="t"></div><button class="icon-btn swap" id="swap" aria-label="Swap start and end">${svg("swap")}</button></div>
      <div class="chips" id="prefs">${[["easiest", "Easiest"], ["fastest", "Fastest"], ["cheapest", "Affordable"], ["fewest", "Fewest changes"]].map(([v, l]) => `<button class="chip ${pref === v ? "on" : ""}" data-p="${v}">${T("p_" + v, l)}</button>`).join("")}</div>
      <div class="chips" id="whens" aria-label="Time of day">${[["now", "Now (" + PERIOD_NAME[periodNow()].toLowerCase() + ")"], ["peak", "Rush hour"], ["day", "Daytime"], ["night", "Night"]].map(([v, l]) => `<button class="chip ${when === v ? "on" : ""}" data-w="${v}">${v === "now" ? T("w_now", "Now") + " (" + PERIOD_NAME[periodNow()].toLowerCase() + ")" : T("w_" + v, l)}</button>`).join("")}</div>
      <button class="btn primary big" id="go">${T("find", "Show me how to get there")}</button><div id="out"></div><div id="stats" class="small muted" style="margin-top:18px;text-align:center"></div>`);
    api("/stats").then((s) => { $("#stats").textContent = s.rides ? `${s.rides} rides and ${s.stops} stops added by ${s.contributors} commuters. ${s.verified} verified.` : "No routes yet. Be the first to add one."; }).catch(() => {});
    const pf = stopPicker($("#f"), { label: T("from", "From"), onPick: (v) => (from = v) });
    const pt = stopPicker($("#t"), { label: T("to", "To"), onPick: (v) => (to = v), allowHere: false });
    const textOf = (id) => $("input", $(id)).value;
    $("#swap").onclick = () => {
      const f = pf.get(), t = pt.get();
      if (f && !f.stopId) return toast("My location can only be the starting point.");
      const fn = textOf("#f"), tn = textOf("#t");
      if (t) pf.set(t, tn); else { $("input", $("#f")).value = ""; pf.set(null, ""); }
      if (f) pt.set(f, fn); else { $("input", $("#t")).value = ""; pt.set(null, ""); }
    };
    $("#prefs").onclick = (e) => { const b = e.target.closest("button"); if (!b) return; pref = b.dataset.p; ls.set("oya_pref", pref); document.querySelectorAll("#prefs .chip").forEach((c) => c.classList.toggle("on", c === b)); };
    $("#whens").onclick = (e) => { const b = e.target.closest("button"); if (!b) return; when = b.dataset.w; ls.set("oya_when", when); document.querySelectorAll("#whens .chip").forEach((c) => c.classList.toggle("on", c === b)); if ($("#out .opt")) $("#go").click(); };
    const run = async () => {
      const f = pf.get(), t = pt.get();
      if (!f || !t) return toast("Choose where you are and where you are going from the list.");
      const q = new URLSearchParams({ pref }); if (when !== "now") q.set("when", when);
      if (f.stopId) q.set("fromStop", f.stopId); else { q.set("fromlat", f.lat); q.set("fromlng", f.lng); }
      if (t.stopId) q.set("toStop", t.stopId); else { q.set("tolat", t.lat); q.set("tolng", t.lng); }
      lastPlan = { fn: textOf("#f"), tn: textOf("#t"), from: f, to: t };
      const out = $("#out"); out.innerHTML = `<div class="sk"></div><div class="sk"></div>`;
      document.activeElement && document.activeElement.blur();
      try {
        const r = await api("/journey?" + q); r.period = r.period || periodNow();
        const isSaved = ls.get("oya_routes", []).some((x) => x.fn === lastPlan.fn && x.tn === lastPlan.tn);
        out.innerHTML = `<p class="small muted" style="margin:10px 0 0">Fares and times for ${esc((PERIOD_NAME[r.period] || "").toLowerCase())}.</p>` + renderOptions(r) + (r.options.length ? `<div class="row"><button class="btn small" id="saveroute" ${isSaved ? "disabled" : ""}>${isSaved ? "⭐ Saved" : "☆ " + T("save_route", "Save this route")}</button></div>` : "");
        bindOptions(out, r);
        const sr = $("#saveroute"); if (sr) sr.onclick = () => { const a = ls.get("oya_routes", []); a.unshift({ fn: lastPlan.fn, tn: lastPlan.tn, from: lastPlan.from, to: lastPlan.to }); ls.set("oya_routes", a.slice(0, 12)); sr.disabled = true; sr.textContent = "⭐ Saved"; toast("Saved. Find it at the top of this screen."); };
        out.scrollIntoView({ behavior: "smooth", block: "start" });
      } catch (e) { out.innerHTML = `<div class="card warn">${esc(e.message)}</div>`; }
    };
    $("#go").onclick = run;
    const sv = $("#saved"); if (sv) sv.onclick = (e) => { const b = e.target.closest("[data-run]"); if (!b) return; const r = saved[Number(b.dataset.run)]; pf.set(r.from, r.fn); pt.set(r.to, r.tn); run(); };
  }
  const arrive = (min) => new Date(Date.now() + min * 60000).toLocaleTimeString("en-NG", { hour: "numeric", minute: "2-digit" });
  const trustBadge = (s) => s.status === "verified" ? `<span class="badge verified">✓ Verified</span>` : `<span class="badge community">Reported by commuters</span>`;
  function renderOptions(r) {
    if (!r.options.length) return `<div class="card"><h3>No route yet</h3><p class="muted">${r.reason === "no-stop-near-start" ? "There is no stop near where you are yet." : r.reason === "no-stop-near-end" ? "There is no stop near your destination yet." : "Nobody has added a ride that connects these two places."} You can fix that: ride it once and add it, and the next person gets directions.</p><a class="btn primary" href="#/add">Add a ride</a></div>`;
    return r.options.map((o, i) => `<div class="card opt"><div class="top"><div><div class="big">${o.minutes} min</div><div class="small muted">${o.changes === 0 ? "No changes" : o.changes + " change" + (o.changes > 1 ? "s" : "")} · ${o.walkMinutes} min walking</div><div class="eta">Leave now, arrive about ${arrive(o.minutes)}</div></div><div class="fare">${o.fare != null ? "≈ " + naira(o.fare) : "fare not reported"}</div></div>
      <div style="margin:6px 0">${o.tags.map((t) => `<span class="badge">${esc(t)}</span>`).join("")}${o.weakest ? `<span class="badge community">Some rides not yet verified</span>` : `<span class="badge verified">All rides verified</span>`}</div>
      <ol class="steps">${o.steps.map(renderStep).join("")}</ol><div class="row"><button class="btn small" data-share="${i}">${svg("share").replace("<svg", '<svg width="16" height="16"')} ${T("share_route", "Share this route")}</button><button class="btn small" data-trip="${i}">📍 ${T("share_trip", "Share my trip live")}</button></div></div>`).join("") + `<p class="small muted">Fares are what commuters last reported. They can change, so keep a little extra.</p>`;
  }
  function renderStep(s) {
    if (s.kind === "walk") { const n = s.toStopInfo; return `<li><span class="ic">🚶</span>${s.final ? `Walk about ${s.minutes} min to your destination.` : `Walk about ${s.minutes} min (${s.meters} m) to <b>${esc(n ? n.name : "the next stop")}</b>${n && n.landmark ? `, ${esc(n.landmark)}` : ""}.`}</li>`; }
    const m = MODES[s.mode] || ["Ride", "🚌"], b = s.boardInfo || {}, a = s.alightInfo || {};
    const NOTE = { traffic: "Heavy traffic", queue: "Long queue", not_running: "Not running", closed: "Road closed" };
    const notes = (s.notes || []).map((n) => `<span class="badge stale">⚠ ${NOTE[n.kind]} · ${n.people} ${n.people > 1 ? "riders" : "rider"} · ${n.minutesAgo < 2 ? "just now" : n.minutesAgo < 90 ? n.minutesAgo + " min ago" : Math.round(n.minutesAgo / 60) + " h ago"}</span>`).join("");
    const lid = s.legIds[0];
    return `<li><span class="ic">${m[1]}</span><b>${esc(m[0])}${s.vehicle ? ` going to ${esc(s.vehicle)}` : ""}</b><br>Board at <b>${esc(b.name)}</b>${b.landmark ? ` (${esc(b.landmark)})` : ""}.<br>Get off at <b>${esc(a.name)}</b>${a.landmark ? ` (${esc(a.landmark)})` : ""}.
      <div class="small muted">${s.minutes} min · ${s.fare != null ? naira(s.fare) : "fare not reported"} ${trustBadge(s)}${s.stale ? `<span class="badge stale">Not confirmed for 3+ months</span>` : ""}${s.lastVerified ? ` · confirmed ${esc(ago(s.lastVerified))}` : ""}</div>${notes ? `<div style="margin-top:4px">${notes}</div>` : ""}
      <div class="row">${s.legIds.map((id) => `<button class="btn small" data-confirm="${id}">👍 ${T("right", "Still right")}</button><button class="btn small" data-flag="${id}">👎 ${T("wrong", "Wrong now")}</button>`).join("")}<button class="btn small" data-delay="${lid}">⚠ ${T("delay", "Report a delay")}</button></div>
      <div class="chips" id="delay-${lid}" hidden>${Object.entries(NOTE).map(([k, v]) => `<button class="chip" data-note="${lid}" data-kind="${k}">${v}</button>`).join("")}<button class="chip" data-report="${lid}">🚩 Report this ride as fake</button></div></li>`;
  }
  function shareText(o) {
    const lines = o.steps.map((s) => s.kind === "walk" ? (s.final ? `Walk ${s.minutes} min to your destination.` : `Walk ${s.minutes} min to ${(s.toStopInfo || {}).name || "the next stop"}.`) : `${(MODES[s.mode] || ["Ride"])[0]}${s.vehicle ? " going to " + s.vehicle : ""}: board at ${(s.boardInfo || {}).name}, get off at ${(s.alightInfo || {}).name}${s.fare != null ? " (" + naira(s.fare) + ")" : ""}.`);
    return `Oya route: about ${o.minutes} min${o.fare != null ? ", about " + naira(o.fare) : ""}\n${lines.map((l, i) => i + 1 + ". " + l).join("\n")}\nFound on Oya.`;
  }
  function bindOptions(root, data) {
    root.onclick = async (e) => {
      const sh = e.target.closest("[data-share]");
      if (sh) { const text = shareText(data.options[Number(sh.dataset.share)]); try { if (navigator.share) await navigator.share({ title: "Oya route", text }); else { await navigator.clipboard.writeText(text); toast("Copied. Paste it in WhatsApp."); } } catch {} return; }
      const tr = e.target.closest("[data-trip]");
      if (tr) {
        try {
          const o = data.options[Number(tr.dataset.trip)];
          if (!confirm("Share your live location with anyone who gets the link? It stops after 6 hours, or when you tap Stop. Keep Oya open while travelling.")) return;
          const url = await startTrip(lastPlan.fn || "Start", lastPlan.tn || "Destination", `${o.minutes} min` + (o.fare != null ? `, about ${naira(o.fare)}` : ""));
          const text = `Follow my trip live on Oya: ${lastPlan.fn} to ${lastPlan.tn}.`;
          try { if (navigator.share) await navigator.share({ title: "My trip", text, url }); else { await navigator.clipboard.writeText(text + " " + url); toast("Link copied. Paste it in WhatsApp."); } } catch { toast("Link ready: sharing is on. Tap the green bar to stop."); }
          showTripBar();
        } catch (er) { toast(er.message); }
        return;
      }
      const dl = e.target.closest("[data-delay]"); if (dl) { const box = document.getElementById("delay-" + dl.dataset.delay); box.hidden = !box.hidden; return; }
      const nt = e.target.closest("[data-note]");
      if (nt) { try { await api(`/legs/${nt.dataset.note}/note`, { method: "POST", body: { kind: nt.dataset.kind } }); toast("Thanks. Other riders will see this for 3 hours."); document.getElementById("delay-" + nt.dataset.note).hidden = true; } catch (er) { toast(er.message); } return; }
      const rp = e.target.closest("[data-report]");
      if (rp) { try { await api("/report", { method: "POST", body: { target: "leg", id: Number(rp.dataset.report) } }); toast("Reported. Thank you. We will look at it."); } catch (er) { toast(er.message); } return; }
      const c = e.target.closest("[data-confirm]"), f = e.target.closest("[data-flag]"); if (!c && !f) return;
      try {
        if (c) { const fare = prompt("Did you pay a different fare? Type it, or leave empty if it is still the same.", ""); const body = { period: periodNow() }; if (fare && Number(fare) >= 0) body.fare = Number(fare); await api(`/legs/${c.dataset.confirm}/confirm`, { method: "POST", body }); toast("Thanks. You helped keep this right."); }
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
      <label class="f">When did you ride?</label><div class="seg" id="period">${[["peak", "Rush hour"], ["day", "Daytime"], ["night", "Night"]].map(([v, l]) => `<button type="button" data-v="${v}" class="${v === periodNow() ? "on" : ""}">${l}</button>`).join("")}</div>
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
    let period = periodNow();
    $("#period").onclick = (e) => { const b = e.target.closest("button"); if (!b) return; period = b.dataset.v; document.querySelectorAll("#period button").forEach((x) => x.classList.toggle("on", x === b)); };
    $("#modes").onclick = (e) => { const b = e.target.closest("button"); if (!b) return; mode = b.dataset.m; document.querySelectorAll("#modes .chip").forEach((c) => c.classList.toggle("on", c === b)); };
    $("#save").onclick = async () => {
      if (!board || !alight) return toast("Choose both stops from the list, or add a new stop.");
      try { const r = await api("/legs", { method: "POST", body: { from: board.stopId, to: alight.stopId, mode, vehicle: $("#veh").value, fare: $("#fare").value, minutes: $("#min").value, period } }); toast(r.created ? "Ride added. Thank you!" : "That ride was already there. You confirmed it."); location.hash = "#/"; } catch (e) { toast(e.message); }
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
  // ---- places near a stop: small businesses people add and rate ----
  const CATS = { food: ["Food", "🍲"], pharmacy: ["Pharmacy", "💊"], market: ["Market", "🛒"], shop: ["Shop", "🏪"], salon: ["Salon or barber", "💈"], repair: ["Repair", "🔧"], money: ["Bank, ATM or POS", "🏧"], other: ["Other", "📍"] };
  const starRow = (p) => [1, 2, 3, 4, 5].map((n) => `<button type="button" class="star ${p.myStars >= n ? "on" : ""}" data-rate="${p.id}" data-stars="${n}" aria-label="${n} star${n > 1 ? "s" : ""}">${p.myStars >= n ? "★" : "☆"}</button>`).join("");
  const placeHtml = (p) => `<div class="place" data-pid="${p.id}"><div><span aria-hidden="true">${(CATS[p.category] || CATS.other)[1]}</span> <b>${esc(p.name)}</b> <span class="small muted">${esc((CATS[p.category] || CATS.other)[0])}</span></div>${p.note ? `<div class="small muted">${esc(p.note)}</div>` : ""}<div class="small">${p.rating != null ? `<b>★ ${p.rating.toFixed(1)}</b> from ${p.ratings} people` : p.ratings ? `${p.ratings} rating${p.ratings > 1 ? "s" : ""} so far. An average shows from 3 people.` : "New. No ratings yet."}</div>${p.mine ? `<div class="small muted">You added this place.</div>` : `<div class="stars" role="group" aria-label="Rate ${esc(p.name)}">${starRow(p)}</div>`} <a href="#" class="small" data-reportplace="${p.id}">🚩 Report</a></div>`;
  async function loadPlaces(stopId) {
    const host = $("#pl"); if (!host) return;
    host.innerHTML = `<div class="small muted">Loading places…</div>`;
    try {
      const { places } = await api("/places?stop=" + stopId);
      if (!host.isConnected || Number(host.dataset.stop) !== stopId) return;
      host.innerHTML = `<h4 style="margin:10px 0 4px">Places near this stop</h4>${places.length ? places.map(placeHtml).join("") : `<p class="small muted" style="margin:0">Nobody has added a place here yet.</p>`}
        <details style="margin-top:8px"><summary class="small"><b>+ Add a place near this stop</b></summary><form id="addplace" class="pf" novalidate><label class="f" for="pn">Name of the place</label><input id="pn" maxlength="60" placeholder="e.g. Mama Ngozi Kitchen"><label class="f" for="pc">What is it?</label><select id="pc">${Object.entries(CATS).map(([k, v]) => `<option value="${k}">${v[1]} ${v[0]}</option>`).join("")}</select><label class="f" for="pt">A short note (optional)</label><input id="pt" maxlength="100" placeholder="e.g. Opposite the bus stop, opens early"><button class="btn small primary" type="submit" style="margin-top:8px">Add place</button></form></details>`;
    } catch (e) { if (host.isConnected) host.innerHTML = `<div class="small muted">${esc(e.message)}</div>`; }
  }
  async function infoClick(e) {
    const rs = e.target.closest("[data-reportstop]"), rp = e.target.closest("[data-reportplace]"), rt = e.target.closest("[data-rate]");
    if (rs || rp) { e.preventDefault(); try { await api("/report", { method: "POST", body: { target: rs ? "stop" : "place", id: Number((rs || rp).dataset[rs ? "reportstop" : "reportplace"]) } }); toast("Reported. Thank you."); } catch (er) { toast(er.message); } return; }
    if (rt) { const host = $("#pl"); try { await api(`/places/${rt.dataset.rate}/rate`, { method: "POST", body: { stars: Number(rt.dataset.stars) } }); toast("Thanks for rating."); loadPlaces(Number(host.dataset.stop)); } catch (er) { toast(er.message); } }
  }
  async function infoSubmit(e) {
    if (e.target.id !== "addplace") return; e.preventDefault();
    const host = $("#pl"), stop = Number(host.dataset.stop), name = $("#pn").value.trim();
    if (name.length < 3) return toast("Give the place a name of at least 3 letters.");
    try { const r = await api("/places", { method: "POST", body: { stop, name, category: $("#pc").value, note: $("#pt").value } }); toast(r.existing ? "That place is already listed." : "Place added. Thank you!"); loadPlaces(stop); } catch (er) { toast(er.message); }
  }
  async function viewMap() {
    shell("map", `<h1>Stops</h1><p class="muted" style="margin-top:0">Every stop added so far. Tap one to see the rides that leave from it.</p><div class="map" id="m"></div><div id="info"></div>`);
    try {
      const [m, { stops }, { legs }] = await Promise.all([makeMap($("#m")), api("/stops"), api("/legs")]);
      const byId = new Map(stops.map((s) => [s.id, s]));
      m.on("load", () => stops.forEach((s) => { const el = document.createElement("div"); el.textContent = "📍"; el.style.cssText = "font-size:24px;cursor:pointer"; el.onclick = () => { const out = legs.filter((l) => l.from === s.id); $("#info").innerHTML = `<div class="card"><h3>${esc(s.name)}</h3><div class="small muted">${esc([s.area, s.landmark].filter(Boolean).join(" · "))}</div><p style="margin:6px 0"><a href="#" data-reportstop="${s.id}" class="small">🚩 Report this stop</a></p><div id="pl" data-stop="${s.id}"></div>${out.length ? out.map((l) => `<p>${(MODES[l.mode] || ["", ""])[1]} to <b>${esc((byId.get(l.to) || {}).name)}</b>${l.vehicle ? ` (${esc(l.vehicle)})` : ""}: ${l.fare != null ? naira(l.fare) : "fare not reported"}, ${l.minutes} min ${trustBadge(l)}</p>`).join("") : `<p class="muted">No rides added from here yet.</p>`}</div>`; loadPlaces(s.id); }; new maplibregl.Marker({ element: el, anchor: "bottom" }).setLngLat([s.lng, s.lat]).addTo(m); }));
      $("#info").onclick = infoClick;
      $("#info").onsubmit = infoSubmit;
      if (!stops.length) $("#info").innerHTML = `<div class="empty">No stops yet. Add a ride and its stops will show up here.</div>`;
    } catch (e) { const el = $("#m"); if (el) el.outerHTML = `<div class="card warn">${esc(e.message)}</div>`; }
  }


  // ---- FOLLOW SOMEONE'S TRIP (opened from a shared link) ----
  let followTimer = null;
  async function viewTrip(token) {
    shell("plan", `<h1>Following a trip</h1><div class="card" id="tinfo">Loading…</div><div class="map" id="m"></div><p class="small muted">The map updates about every 20 seconds while they have Oya open. Their location is only shared for this trip.</p>`);
    let map, marker;
    try { map = await makeMap($("#m")); } catch {}
    const tick = async () => {
      if (!location.hash.startsWith("#/trip/")) { clearInterval(followTimer); return; }
      try {
        const t = await api("/trips/" + encodeURIComponent(token));
        const status = t.over ? "This trip has ended." : t.lat == null ? "Waiting for the first location…" : (t.updatedSecondsAgo < 90 ? "Live now" : "Last seen " + Math.round(t.updatedSecondsAgo / 60) + " min ago");
        $("#tinfo").innerHTML = `<h3 style="margin:0 0 4px">${esc(t.from)} → ${esc(t.to)}</h3><div class="muted small">${esc(t.summary)}</div><div style="margin-top:8px;font-weight:700;color:${t.over ? "var(--muted)" : "var(--ok)"}">${status}</div>`;
        if (map && t.lat != null) { if (!marker) { const el = document.createElement("div"); el.textContent = "📍"; el.style.fontSize = "30px"; marker = new maplibregl.Marker({ element: el, anchor: "bottom" }).setLngLat([t.lng, t.lat]).addTo(map); map.jumpTo({ center: [t.lng, t.lat], zoom: 14 }); } else { marker.setLngLat([t.lng, t.lat]); map.easeTo({ center: [t.lng, t.lat] }); } }
        else if (marker && t.over) { marker.remove(); marker = null; }
      } catch (e) { const i = $("#tinfo"); if (i) i.textContent = e.message; clearInterval(followTimer); }
    };
    clearInterval(followTimer); await tick(); followTimer = setInterval(tick, 15000);
  }

  // ---- ADMIN: things people reported ----
  async function viewAdmin() {
    shell("me", `<h1>Reported items</h1><div id="rep"><div class="sk"></div></div>`);
    const load = async () => {
      try {
        const { reports } = await api("/admin/reports");
        $("#rep").innerHTML = reports.length ? reports.map((r) => `<div class="card"><h3>${r.target === "stop" ? "📍" : r.target === "place" ? "🏪" : "🚌"} ${esc(r.title)}</h3><div class="small muted">${esc(r.detail || "")}</div><div class="small">${r.people} ${r.people > 1 ? "people" : "person"} reported it${r.reasons.length ? ": " + esc(r.reasons.join("; ")) : ""}. ${r.hidden ? "<b>Currently hidden.</b>" : "Currently visible."}</div><div class="row"><button class="btn small" data-a="hide" data-t="${r.target}" data-id="${r.target_id}">Hide it</button><button class="btn small" data-a="restore" data-t="${r.target}" data-id="${r.target_id}">Show it again</button></div></div>`).join("") : `<div class="empty">Nothing reported. 🎉</div>`;
      } catch (e) { $("#rep").innerHTML = `<div class="card warn">${esc(e.message)}</div>`; }
    };
    $("#rep").onclick = async (e) => { const b = e.target.closest("[data-a]"); if (!b) return; try { await api("/admin/reports/resolve", { method: "POST", body: { target: b.dataset.t, id: Number(b.dataset.id), action: b.dataset.a } }); toast(b.dataset.a === "hide" ? "Hidden" : "Visible again"); load(); } catch (er) { toast(er.message); } };
    load();
  }

  // ---- ME ----

  // ---- ACCOUNT: sign up, log in, forgot password ----
  const authForm = (title, sub, fields, button, extra = "") => `<h1>${title}</h1><p class="muted" style="margin:0 0 6px">${sub}</p><form class="card" id="af" novalidate>${fields}<div class="err small" id="aerr" role="alert" style="color:var(--bad);min-height:20px;margin-top:8px"></div><button class="btn primary big" id="asubmit">${button}</button>${extra}</form>`;
  const field = (id, label, type = "text", attrs = "") => `<label class="f" for="${id}">${label}</label><input id="${id}" type="${type}" ${attrs}>`;
  const pwField = (id, label, auto) => `<label class="f" for="${id}">${label}</label><div style="position:relative"><input id="${id}" type="password" autocomplete="${auto}" minlength="8" style="padding-right:64px"><button type="button" class="btn small" data-eye="${id}" style="position:absolute;right:6px;top:8px;padding:6px 10px">Show</button></div>`;
  function wireAuth(handler) {
    document.querySelectorAll("[data-eye]").forEach((b) => (b.onclick = () => { const i = $("#" + b.dataset.eye); const show = i.type === "password"; i.type = show ? "text" : "password"; b.textContent = show ? "Hide" : "Show"; }));
    $("#af").onsubmit = async (e) => {
      e.preventDefault(); const btn = $("#asubmit"), err = $("#aerr"); err.textContent = ""; btn.disabled = true; const label = btn.textContent; btn.textContent = "Please wait…";
      try { await handler(); } catch (x) { err.textContent = x.message; } finally { btn.disabled = false; btn.textContent = label; }
    };
  }
  const afterLogin = (r, msg) => { session.set(r.token, r.user); toast(msg); const next = sessionStorage.getItem("oya_next"); sessionStorage.removeItem("oya_next"); location.hash = next || "#/me"; };
  const need = (v, msg) => { if (!v) throw new Error(msg); };
  const emailRx = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

  function viewLogin() {
    shell("me", authForm("Welcome back", "Log in to keep your points and saved places on any phone.", field("em", "Email", "email", 'autocomplete="email" inputmode="email" autocapitalize="off"') + pwField("pw", "Password", "current-password"), "Log in", `<p style="text-align:center;margin:14px 0 0"><a href="#/forgot">Forgot password?</a></p><p style="text-align:center;margin:8px 0 0" class="muted">New here? <a href="#/signup">Create an account</a></p>`));
    wireAuth(async () => {
      const email = $("#em").value.trim(); need(emailRx.test(email), "Enter a valid email address."); need($("#pw").value, "Enter your password.");
      afterLogin(await api("/auth/login", { method: "POST", body: { email, password: $("#pw").value } }), "Logged in");
    });
  }
  function viewSignup() {
    shell("me", authForm("Create your account", "It is free. Your rides and points stay with you, even on a new phone.", field("nm", "Your name (optional)", "text", 'autocomplete="name" maxlength="40"') + field("em", "Email", "email", 'autocomplete="email" inputmode="email" autocapitalize="off"') + pwField("pw", "Password (8 or more characters)", "new-password"), "Create account", `<p style="text-align:center;margin:14px 0 0" class="muted">Already have one? <a href="#/login">Log in</a></p>`));
    wireAuth(async () => {
      const email = $("#em").value.trim(); need(emailRx.test(email), "Enter a valid email address."); need($("#pw").value.length >= 8, "Use at least 8 characters for your password.");
      afterLogin(await api("/auth/signup", { method: "POST", body: { name: $("#nm").value, email, password: $("#pw").value } }), "Account created");
    });
  }
  function viewForgot() {
    let stage = 1, email = "";
    const draw = () => {
      shell("me", stage === 1
        ? authForm("Forgot your password?", "Enter your email and we will send you a 6-digit code.", field("em", "Email", "email", 'autocomplete="email" inputmode="email" autocapitalize="off"'), "Send me a code", `<p style="text-align:center;margin:14px 0 0"><a href="#/login">Back to log in</a></p>`)
        : authForm("Check your email", `We sent a 6-digit code to <b>${esc(email)}</b>. It works for 15 minutes. Check spam too.`, field("cd", "6-digit code", "text", 'inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]*"') + pwField("pw", "New password (8 or more characters)", "new-password"), "Set new password", `<p style="text-align:center;margin:14px 0 0"><a href="#" id="again">Send a new code</a></p>`));
      if (stage === 2) $("#again").onclick = async (e) => { e.preventDefault(); try { await api("/auth/forgot", { method: "POST", body: { email } }); toast("New code sent"); } catch (x) { toast(x.message); } };
      wireAuth(async () => {
        if (stage === 1) { email = $("#em").value.trim(); need(emailRx.test(email), "Enter a valid email address."); await api("/auth/forgot", { method: "POST", body: { email } }); stage = 2; draw(); return; }
        need(/^\d{6}$/.test($("#cd").value.trim()), "Enter the 6-digit code from the email."); need($("#pw").value.length >= 8, "Use at least 8 characters for your password.");
        afterLogin(await api("/auth/reset", { method: "POST", body: { email, code: $("#cd").value.trim(), password: $("#pw").value } }), "Password changed. You are logged in.");
      });
    };
    draw();
  }

  async function viewMe() {
    const pref = themePref(), saved = favs.get();
    const user = session.user, routes = ls.get("oya_routes", []);
    if (user && !viewMe.refreshing) { viewMe.refreshing = true; api("/auth/me").then((r) => { const old = session.user; session.set(session.token, r.user); if (!old || old.verified !== r.user.verified || old.admin !== r.user.admin) viewMe(); }).catch(() => {}).finally(() => (viewMe.refreshing = false)); }
    const confirmCard = user && !user.verified ? `<div class="card warn"><h3 style="margin-bottom:4px">Confirm your email</h3><p class="small" style="margin:0 0 8px">We sent a 6-digit code to <b>${esc(user.email)}</b>. Enter it to confirm this is your address.</p><form id="vf"><input id="vc" inputmode="numeric" maxlength="6" autocomplete="one-time-code" placeholder="6-digit code"><div id="verr" class="small" style="color:var(--bad);min-height:18px"></div><div class="row" style="margin-top:0"><button class="btn primary">Confirm</button><button type="button" class="btn" id="vresend">Send a new code</button></div></form></div>` : "";
    const acct = user ? `<h2>Account</h2><div class="card"><div style="font-weight:700;font-size:18px">${esc(user.name || "Your account")}</div><div class="muted">${esc(user.email)}</div><div class="row"><button class="btn small" id="chname">Change name</button><button class="btn small" id="chpw">Change password</button><button class="btn small" id="logout">Log out</button></div><div id="acctform"></div><p class="small muted" style="margin:14px 0 0"><a href="#" id="delacct" style="color:var(--bad)">Delete my account</a></p></div>`
      : `<div class="card"><h3 style="margin-bottom:4px">Keep your points safe</h3><p class="muted small" style="margin:0 0 12px">Make a free account to keep your points, badges and saved routes on any phone. Everything you added so far comes with you.</p><div class="row" style="margin:0"><a class="btn primary" href="#/signup">Create account</a><a class="btn" href="#/login">Log in</a></div></div>`;
    shell("me", `<h1>${user ? "Hi" + (user.name ? ", " + esc(user.name.split(" ")[0]) : "") : "You"}</h1>${confirmCard}${acct}${user && user.admin ? `<a class="btn" href="#/admin" style="margin:8px 0">🛡 Reported items</a>` : ""}<div id="me" class="card">Loading…</div>
      <h2>Appearance</h2><div class="card"><div class="seg" id="theme">${[["auto", "Automatic"], ["light", "Light"], ["dark", "Dark"]].map(([v, l]) => `<button data-t="${v}" class="${pref === v ? "on" : ""}">${l}</button>`).join("")}</div><p class="small muted" style="margin:8px 0 0">Automatic follows your phone.</p></div>
      <h2>${T("lang", "Language")}</h2><div class="card"><div class="seg" id="lang">${[["en", "English"], ["pcm", "Pidgin"], ["yo", "Yorùbá"]].map(([v, l]) => `<button data-l="${v}" class="${ls.get("oya_lang", "en") === v ? "on" : ""}">${l}</button>`).join("")}</div><p class="small muted" style="margin:8px 0 0">Pidgin and Yorùbá cover the main screens. They were translated by AI, so tell us if a word is wrong.</p></div>
      ${routes.length ? `<h2>${T("saved", "Saved routes")}</h2><div class="card" id="routes">${routes.map((r, i) => `<div class="row" style="align-items:center;justify-content:space-between;margin:0 0 8px"><span>⭐ <b>${esc(r.fn)}</b> → <b>${esc(r.tn)}</b></span><button class="btn small" data-delroute="${i}">Remove</button></div>`).join("")}</div>` : ""}
      <h2>Saved places</h2><div class="card" id="favs">${saved.length ? saved.map((x) => `<div class="row" style="align-items:center;justify-content:space-between;margin:0 0 8px"><span><b>${esc(x.name)}</b><br><small class="muted">${esc([x.area, x.landmark].filter(Boolean).join(" · "))}</small></span><button class="btn small" data-unfav="${x.id}">Remove</button></div>`).join("") : `<p class="muted small" style="margin:0">Tap the ☆ next to a stop when you search to save it here, for example Home or Work.</p>`}</div>
      <h2>How we keep it right</h2><div class="card"><p><span class="badge community">Reported by commuters</span> One person said it. Useful, but not checked.</p><p><span class="badge verified">✓ Verified</span> Three different people confirmed the ride.</p><p><span class="badge stale">Not confirmed for 3+ months</span> Fares change, so old reports get a warning.</p><p class="small muted">If two or more people say a ride is wrong, it stops being suggested until someone confirms it again. Only fares and routes are collected. Your account is a random code on this phone, not your name.</p></div>
      <h2>Points</h2><div class="card small muted">New ride 10 · new stop 5 · confirming a ride 3 · flagging a problem 1. Badges: Newcomer, Regular (30), Route Master (80), Lagos Navigator (200).</div>`);
    if (user) {
      const form = (html, onsubmit) => { $("#acctform").innerHTML = `<form id="sf" style="margin-top:12px">${html}<div id="serr" class="small" style="color:var(--bad);min-height:18px"></div><button class="btn primary">Save</button></form>`; $("#sf").onsubmit = async (e) => { e.preventDefault(); try { await onsubmit(); } catch (x) { $("#serr").textContent = x.message; } }; };
      $("#logout").onclick = async () => { try { await api("/auth/logout", { method: "POST" }); } catch {} session.clear(); toast("Logged out"); viewMe(); };
      $("#chname").onclick = () => form(field("nn", "Your name", "text", `maxlength="40" value="${esc(user.name)}"`), async () => { const r = await api("/auth/update-profile", { method: "POST", body: { name: $("#nn").value } }); session.set(session.token, r.user); toast("Saved"); viewMe(); });
      $("#chpw").onclick = () => form(pwField("cur", "Current password", "current-password") + pwField("np", "New password", "new-password"), async () => { await api("/auth/change-password", { method: "POST", body: { current: $("#cur").value, password: $("#np").value } }); toast("Password changed"); $("#acctform").innerHTML = ""; });
      $("#delacct").onclick = (e) => { e.preventDefault(); form(`<p class="small">This removes your login and cannot be undone. Routes you added stay for other commuters, but are no longer linked to you.</p>` + pwField("dp", "Type your password to confirm", "current-password"), async () => { await api("/auth/delete-account", { method: "POST", body: { password: $("#dp").value } }); session.clear(); toast("Account deleted"); viewMe(); }); };
      document.querySelectorAll("[data-eye]").forEach((b) => (b.onclick = () => { const i = $("#" + b.dataset.eye); const show = i.type === "password"; i.type = show ? "text" : "password"; b.textContent = show ? "Hide" : "Show"; }));
    }
    $("#lang").onclick = (e) => { const b = e.target.closest("button"); if (!b) return; ls.set("oya_lang", b.dataset.l); viewMe(); };
    const rt = $("#routes"); if (rt) rt.onclick = (e) => { const b = e.target.closest("[data-delroute]"); if (!b) return; const a = ls.get("oya_routes", []); a.splice(Number(b.dataset.delroute), 1); ls.set("oya_routes", a); viewMe(); };
    const vf = $("#vf"); if (vf) {
      vf.onsubmit = async (e) => { e.preventDefault(); try { const r = await api("/auth/verify", { method: "POST", body: { code: $("#vc").value } }); session.set(session.token, r.user); toast("Email confirmed"); viewMe(); } catch (x) { $("#verr").textContent = x.message; } };
      $("#vresend").onclick = async () => { try { await api("/auth/resend-verification", { method: "POST", body: {} }); toast("New code sent. Check your email."); } catch (x) { $("#verr").textContent = x.message; } };
    }
    $("#theme").onclick = (e) => { const b = e.target.closest("button"); if (!b) return; ls.set("oya_theme", b.dataset.t); applyTheme(); document.querySelectorAll("#theme button").forEach((x) => x.classList.toggle("on", x === b)); const t = $("#themeBtn"); if (t) t.innerHTML = svg(document.documentElement.dataset.resolved === "dark" ? "sun" : "moon"); };
    $("#favs").onclick = (e) => { const b = e.target.closest("[data-unfav]"); if (!b) return; ls.set("oya_favs", favs.get().filter((x) => String(x.id) !== b.dataset.unfav)); viewMe(); };
    try { const m = await api("/me"); $("#me").innerHTML = `<div style="font-size:30px;font-weight:800">${m.points} points</div><div class="badge verified">${esc(m.badge)}</div><p class="muted" style="margin:6px 0 0">${m.rides} rides added · ${m.confirmations} confirmations · ${m.stops} stops added</p>`; } catch (e) { $("#me").textContent = e.message; }
  }

  function route() { const h = location.hash || "#/"; if (h.startsWith("#/trip/")) { viewTrip(h.slice(7)); window.scrollTo(0, 0); return; } ({ "#/add": viewAdd, "#/ride": viewCapture, "#/map": viewMap, "#/me": viewMe, "#/login": viewLogin, "#/signup": viewSignup, "#/forgot": viewForgot, "#/admin": viewAdmin }[h] || viewPlan)(); window.scrollTo(0, 0); }
  window.addEventListener("hashchange", route);
  if (!/^(localhost|127\.0\.0\.1)$/.test(location.hostname) && "serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
  route();
})();
