// How much to trust a ride (leg). Pure functions, no database.
const DAY = 86400000;
const median = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2); };

// reports: [{device, kind: 'submit'|'confirm'|'flag', fare, minutes, created_at}]
// Only one vote per device counts (its latest). Verified needs 3 different people who confirm and fewer flags than confirms.
function summarise(reports, now = Date.now()) {
  const latest = new Map();
  for (const r of [...reports].sort((a, b) => +new Date(a.created_at) - +new Date(b.created_at))) latest.set(r.device, r);
  const votes = [...latest.values()];
  const agree = votes.filter((r) => r.kind !== "flag");
  const flags = votes.filter((r) => r.kind === "flag").length;
  const fares = agree.map((r) => r.fare).filter((x) => Number.isFinite(x) && x >= 0);
  const mins = agree.map((r) => r.minutes).filter((x) => Number.isFinite(x) && x > 0);
  const lastAt = agree.length ? Math.max(...agree.map((r) => +new Date(r.created_at))) : null;
  const ageDays = lastAt === null ? null : Math.floor((now - lastAt) / DAY);
  let status = "community";
  if (agree.length >= 3 && flags < agree.length) status = "verified";
  if (flags >= 2 && flags >= agree.length) status = "disputed";
  const stale = ageDays !== null && ageDays > 90;
  return { status, stale, people: agree.length, flags, fare: median(fares), minutes: median(mins), lastVerified: lastAt ? new Date(lastAt).toISOString().slice(0, 10) : null, ageDays };
}
module.exports = { summarise, median };
