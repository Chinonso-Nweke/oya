// Run from mobile/ after `npx cap add android`. Adds location permission, the icon and the signing key.
const fs = require("fs"), path = require("path"), { execSync } = require("child_process");
const root = path.join(__dirname, ".."), android = path.join(root, "android");
const manifestPath = path.join(android, "app/src/main/AndroidManifest.xml");
let m = fs.readFileSync(manifestPath, "utf8");
const perms = ["android.permission.ACCESS_COARSE_LOCATION", "android.permission.ACCESS_FINE_LOCATION"];
const permXml = perms.filter((p) => !m.includes(p)).map((p) => `    <uses-permission android:name="${p}" />`).join("\n");
if (permXml) { m = m.replace("<application", permXml + "\n    <application"); fs.writeFileSync(manifestPath, m); }
const res = path.join(android, "app/src/main/res");
try {
  execSync("command -v convert", { stdio: "ignore" });
  fs.rmSync(path.join(res, "mipmap-anydpi-v26"), { recursive: true, force: true });
  const icon = path.join(root, "..", "public", "icon-512.png");
  for (const [d, px] of [["mdpi", 48], ["hdpi", 72], ["xhdpi", 96], ["xxhdpi", 144], ["xxxhdpi", 192]]) {
    fs.mkdirSync(path.join(res, "mipmap-" + d), { recursive: true });
    for (const n of ["ic_launcher", "ic_launcher_round", "ic_launcher_foreground"]) execSync(`convert "${icon}" -resize ${px}x${px} "${path.join(res, "mipmap-" + d, n + ".png")}"`);
  }
} catch { console.log("No icon conversion available: keeping the default icon"); }
// Same key every build so a new APK installs over the old one. Sideload key, not for the Play Store.
const gradle = path.join(android, "app/build.gradle");
let g = fs.readFileSync(gradle, "utf8");
if (!g.includes("oya-debug.jks")) {
  g += `\nandroid {\n    signingConfigs {\n        debug {\n            storeFile file('../../keystore/oya-debug.jks')\n            storePassword 'oyadebug'\n            keyAlias 'oya'\n            keyPassword 'oyadebug'\n        }\n    }\n}\n`;
  fs.writeFileSync(gradle, g);
}
console.log("Patched the Android project");
