// Copies the website into mobile/www and points it at the live server.
const fs = require("fs"), path = require("path");
const server = (process.argv[2] || process.env.OYA_SERVER || "https://oya-api-di56.onrender.com").replace(/\/$/, "");
const from = path.join(__dirname, "..", "..", "public"), to = path.join(__dirname, "..", "www");
fs.rmSync(to, { recursive: true, force: true });
fs.cpSync(from, to, { recursive: true });
fs.rmSync(path.join(to, "sw.js"), { force: true });
fs.writeFileSync(path.join(to, "config.js"), `window.OYA_API = ${JSON.stringify(server)};\n`);
console.log("Prepared mobile/www for server", server);
