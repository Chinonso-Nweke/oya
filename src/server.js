require("dotenv").config();
const express = require("express");
const path = require("path");

for (const key of ["DATABASE_URL", "DEVICE_SALT"]) {
  if (!process.env[key]) {
    console.error(`${key} is not set. Copy .env.example to .env and fill it in.`);
    process.exit(1);
  }
}

const { init } = require("./db");
const { router } = require("./api");

const app = express();
app.set("trust proxy", 1);
app.disable("x-powered-by");

// Pages hosted elsewhere (for example a Vercel copy) may call the API. No cookies are used.
app.use("/api", (req, res, next) => {
  const origin = req.headers.origin;
  const allowed = (process.env.EXTRA_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean);
  if (origin && (allowed.includes(origin) || /^https:\/\/oya[a-z0-9-]*\.vercel\.app$/.test(origin) || origin === "https://localhost")) {
    res.set("Access-Control-Allow-Origin", origin);
    res.set("Vary", "Origin");
    res.set("Access-Control-Allow-Headers", "X-Device, X-Admin, Content-Type, Authorization");
    res.set("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
    if (req.method === "OPTIONS") return res.sendStatus(204);
  }
  next();
});

app.use(express.json({ limit: "20kb" }));
app.use((req, res, next) => {
  res.set("X-Content-Type-Options", "nosniff");
  res.set("Referrer-Policy", "no-referrer");
  next();
});
app.use("/api", router);
app.use("/api", (req, res) => res.status(404).json({ error: "Not found." }));
app.use(express.static(path.join(__dirname, "..", "public"), { maxAge: "5m" }));

app.use((err, req, res, next) => {
  if (!err.status || err.status >= 500) console.error(err);
  if (res.headersSent) return next(err);
  res.status(err.status || 500).json({ error: err.status && err.status < 500 ? err.message : "Something went wrong. Please try again." });
});

const port = process.env.PORT || 3000;
init()
  .then(() => app.listen(port, () => console.log(`Oya running on http://localhost:${port}`)))
  .catch((e) => { console.error("Could not start:", e.message); process.exit(1); });
