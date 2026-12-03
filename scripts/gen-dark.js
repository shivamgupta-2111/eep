// Builds app/theme-dark.css: dark-mode overrides for every Tailwind colour class the app uses.
const fs = require("fs"), path = require("path");
const colors = require("tailwindcss/colors");
const root = process.argv[2] || path.join(__dirname, "..");
const files = [];
(function walk(d) {
  for (const f of fs.readdirSync(d)) {
    const p = path.join(d, f);
    if (fs.statSync(p).isDirectory()) { if (!/node_modules|\.next/.test(p)) walk(p); }
    else if (/\.(tsx|ts)$/.test(f)) files.push(p);
  }
})(path.join(root, "app")); (function walk(d) {
  for (const f of fs.readdirSync(d)) { const p = path.join(d, f); fs.statSync(p).isDirectory() ? walk(p) : /\.tsx?$/.test(f) && files.push(p); }
})(path.join(root, "components"));
const src = files.map((f) => fs.readFileSync(f, "utf8")).join("\n");
const re = /(?<![\w-])((?:hover:|focus:|group-hover:)?)(bg|text|border|divide|ring|from|to|via|placeholder)-(white|black|slate|gray|red|amber|emerald|green|blue|sky|violet|indigo|orange|rose|teal|cyan|yellow|purple)(?:-(\d{2,3}))?(?:\/(\[[\d.]+\]|\d{1,3}))?(?![\w-])/g;
const set = new Set(); let m;
while ((m = re.exec(src))) set.add(m[0]);
const hexA = (hex, a) => { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${+a.toFixed(3)})`; };
const SURF = { white: "#101c30" };
const slateDark = { 50: "#0c1626", 100: "#15223a", 200: "#1e2c47", 300: "#30415f", 400: "#64748b", 500: "#94a3b8", 600: "#a5b4c8", 700: "#cbd5e1", 800: "#e2e8f0", 900: "#f1f5f9", 950: "#f8fafc" };
const esc = (s) => s.replace(/([:/\[\].])/g, "\\$1");
const out = [];
for (const cls of [...set].sort()) {
  const [, pre, prop, col, shadeS, opS] = cls.match(/^((?:hover:|focus:|group-hover:)?)(\w+)-(\w+)(?:-(\d+))?(?:\/(.+))?$/);
  const shade = shadeS ? +shadeS : null;
  let op = opS ? (opS.startsWith("[") ? +opS.slice(1, -1) : +opS / 100) : 1;
  let val = null;
  // gradient stops: light stops turn into dark tints, strong ones (buttons, icons) stay
  if (prop === "from" || prop === "via" || prop === "to") {
    let g = null;
    if (col === "white") g = `rgba(17,29,49,${+Math.min(1, op * 0.9).toFixed(3)})`;
    else if (col === "black") g = null;
    else if (col === "slate" || col === "gray") g = shade != null && shade <= 200 ? hexA(slateDark[shade] ?? "#15223a", op) : null;
    else if (colors[col] && shade != null && shade <= 200) g = hexA(colors[col][500], (shade <= 50 ? 0.12 : shade <= 100 ? 0.16 : 0.22) * op);
    if (!g) continue;
    let sel = `.dark .${esc(cls)}:not(.on-dark *)`;
    if (pre === "hover:") sel += ":hover";
    if (pre === "group-hover:") sel = `.dark .group:hover .${esc(cls)}:not(.on-dark *)`;
    const decl =
      prop === "from" ? `--tw-gradient-from:${g} var(--tw-gradient-from-position)`
      : prop === "to" ? `--tw-gradient-to:${g} var(--tw-gradient-to-position)`
      : `--tw-gradient-stops:var(--tw-gradient-from), ${g} var(--tw-gradient-via-position), var(--tw-gradient-to)`;
    out.push(`${sel}{${decl}}`);
    continue;
  }
  if (col === "white") {
    if (prop === "text") continue; // white text stays white
    if (prop === "bg") val = op < 1 ? hexA(SURF.white, Math.max(op, 0.6)) : SURF.white;
    else if (prop === "border" || prop === "divide" || prop === "ring") val = `rgba(255,255,255,${+(op * 0.12).toFixed(3)})`;
    else continue;
  } else if (col === "black") continue;
  else if (col === "slate" || col === "gray") {
    if (shade == null) continue;
    if (prop === "bg") {
      if (shade >= 800 && op < 1) val = `rgba(226,232,240,${+(op * 1.6).toFixed(3)})`; // subtle fills
      else if (shade >= 800) continue; // dark chips stay dark
      else val = op < 1 ? hexA(slateDark[shade], op) : slateDark[shade];
    } else if (prop === "text" || prop === "placeholder") val = slateDark[shade];
    else if (prop === "border" || prop === "divide" || prop === "ring") val = `rgba(148,163,184,${+(0.16 * op).toFixed(3)})`;
    else continue;
  } else {
    const pal = colors[col]; if (!pal || shade == null) continue;
    if (prop === "bg") {
      if (shade <= 100) val = hexA(pal[500], 0.14 * (op < 1 ? op * 2 : 1));
      else if (shade <= 200) val = hexA(pal[500], 0.22);
      else continue; // strong colour backgrounds stay
    } else if (prop === "text") {
      if (shade >= 700) val = pal[300]; else if (shade >= 600) val = pal[400]; else continue;
    } else if (prop === "border" || prop === "ring" || prop === "divide") {
      if (shade <= 300) val = hexA(pal[500], 0.35); else continue;
    } else continue;
  }
  if (!val) continue;
  const p = { bg: "background-color", text: "color", placeholder: "color", border: "border-color", ring: "--tw-ring-color", divide: "border-color" }[prop];
  if (!p) continue;
  // panels that are dark in both themes (sidebar, login panel) are marked .on-dark and left alone
  let sel = `.dark .${esc(cls)}:not(.on-dark *)`;
  if (pre === "hover:") sel += ":hover";
  if (pre === "focus:") sel += ":focus";
  if (pre === "group-hover:") sel = `.dark .group:hover .${esc(cls)}:not(.on-dark *)`;
  if (prop === "divide") sel += " > :not([hidden]) ~ :not([hidden])";
  if (prop === "placeholder") sel += "::placeholder";
  out.push(`${sel}{${p}:${val}}`);
}
fs.writeFileSync(path.join(root, "app/theme-dark.css"), "/* generated by tools/gen-dark.js: dark-mode overrides for the colour classes in use */\n" + out.join("\n") + "\n");
console.log(out.length, "rules");
