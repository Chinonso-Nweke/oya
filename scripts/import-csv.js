// Usage: ADMIN_TOKEN=... node scripts/import-csv.js data/my-routes.csv https://your-api-address
const fs = require("fs");
const [file, api] = process.argv.slice(2);
if (!file || !api || !process.env.ADMIN_TOKEN) { console.error("Usage: ADMIN_TOKEN=... node scripts/import-csv.js file.csv https://api-address"); process.exit(1); }
const parse = (line) => { const out = []; let cur = "", q = false; for (const ch of line) { if (ch === '"') q = !q; else if (ch === "," && !q) { out.push(cur); cur = ""; } else cur += ch; } out.push(cur); return out.map((s) => s.trim()); };
const [head, ...lines] = fs.readFileSync(file, "utf8").split(/\r?\n/).filter(Boolean); const cols = parse(head);
const rows = lines.map((l) => Object.fromEntries(parse(l).map((v, i) => [cols[i], v])));
fetch(api.replace(/\/$/, "") + "/api/admin/import", { method: "POST", headers: { "Content-Type": "application/json", "X-Admin": process.env.ADMIN_TOKEN }, body: JSON.stringify({ rows }) }).then((r) => r.json()).then((j) => console.log(JSON.stringify(j, null, 1)));
