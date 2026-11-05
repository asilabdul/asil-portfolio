// Local-only font lab: overlays trial foundry fonts on a copy of dist/ in lab/.
// Trial licences allow mockups only, so lab/ and fonts-trial/ are git-ignored and never deployed.
// Usage: node build.mjs && node font-lab.mjs   (then: node serve.mjs 4174 lab)
import { cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { basename, extname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const dist = join(here, "dist");
const trial = join(here, "fonts-trial");
const lab = join(here, "lab");

const FAMILIES = {
  monument: { name: "Monument Grotesk", foundry: "ABC Dinamo", match: /monumentgrotesk/, skip: /mono|semi|condensed|expanded|extended|compressed|wide|narrow/, url: "https://abcdinamo.com/form/request-trial-fonts" },
  gravity: { name: "Gravity", foundry: "ABC Dinamo", match: /gravity/, skip: /condensed|expanded|extended|compressed|wide|narrow/, url: "https://abcdinamo.com/form/request-trial-fonts" },
  tiemposText: { name: "Tiempos Text", foundry: "Klim", match: /tiempostext/, url: "https://klim.co.nz/test-fonts/" },
  tiemposHead: { name: "Tiempos Headline", foundry: "Klim", match: /tiemposheadline/, url: "https://klim.co.nz/test-fonts/" },
  spot: { name: "Spot Mono", foundry: "Schick Toikka", match: /spot/, url: "https://www.schick-toikka.com/trials" },
  screamer: { name: "Screamer", foundry: "Florian Karsten", match: /screamer/, url: "https://fonts.floriankarsten.com/trials" },
  softcore: { name: "Softcore", foundry: "Tekio", match: /softcore/, url: "https://contemporarytype.com/fonts/softcore" },
  animo: { name: "Animo", foundry: "Heavyweight", match: /animo/, url: "https://heavyweight-type.com/fonts/animo/test" },
  slussen: { name: "Slussen", foundry: "Blaze Type", match: /slussen/, skip: /mono|stencil|condensed|expanded|extended|compressed|wide|narrow/, url: "https://blazetype.eu/trials" },
  maru: { name: "GT Maru", foundry: "Grilli Type", match: /maru/, skip: /mono|mega/, url: "https://www.grillitype.com/free-trial-fonts" },
};

// role order: display (headings), copy (descriptions), sans (UI/body), mono (labels, clock, chips)
const PAIRINGS = [
  { id: "grotesk", label: "Monument Grotesk + Spot Mono", display: "monument", copy: "monument", sans: "monument", mono: "spot" },
  { id: "editorial", label: "Tiempos + Monument + Spot Mono", display: "tiemposHead", copy: "tiemposText", sans: "monument", mono: "spot" },
  { id: "gravity", label: "Gravity heads + Monument + Spot Mono", display: "gravity", copy: "monument", sans: "monument", mono: "spot" },
  { id: "screamer", label: "Screamer heads + Monument + Spot Mono", display: "screamer", copy: "monument", sans: "monument", mono: "spot" },
  { id: "softcore", label: "Softcore + Slussen + Spot Mono", display: "softcore", copy: "softcore", sans: "slussen", mono: "spot" },
  { id: "animo", label: "Animo heads + Slussen + Spot Mono", display: "animo", copy: "slussen", sans: "slussen", mono: "spot" },
  { id: "slussen", label: "Slussen + Spot Mono", display: "slussen", copy: "slussen", sans: "slussen", mono: "spot" },
  { id: "maru", label: "GT Maru + Tiempos Text + Spot Mono", display: "maru", copy: "tiemposText", sans: "maru", mono: "spot" },
];

const FALLBACK = { display: "ui-sans-serif, system-ui, sans-serif", copy: "ui-sans-serif, system-ui, sans-serif", sans: "ui-sans-serif, system-ui, sans-serif", mono: "ui-monospace, Consolas, monospace" };
const FORMATS = { ".woff2": "woff2", ".woff": "woff", ".otf": "opentype", ".ttf": "truetype" };
const RANK = [".woff2", ".woff", ".otf", ".ttf"];
const WEIGHTS = [
  [/hairline|thin/, 100], [/extralight|ultralight/, 200], [/light/, 300], [/book/, 400],
  [/semibold|demibold|demi/, 600], [/extrabold|ultrabold|heavy/, 800], [/black|ultra/, 900],
  [/bold/, 700], [/medium/, 500],
];

async function walk(dir) {
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  const out = [];
  for (const e of entries) {
    const p = join(dir, e.name);
    if (e.isDirectory()) out.push(...(await walk(p)));
    else if (FORMATS[extname(e.name).toLowerCase()]) out.push(p);
  }
  return out;
}

function face(file) {
  const key = basename(file, extname(file)).toLowerCase().replace(/[^a-z0-9]/g, "");
  const variable = /variable|vf$|vf[^a-z]/.test(key);
  const italic = /italic|oblique/.test(key);
  const weight = variable ? "100 900" : (WEIGHTS.find(([re]) => re.test(key.replace(/italic|oblique/g, "")))?.[1] ?? 400);
  return { key, variable, italic, weight };
}

const files = await walk(trial);
const found = {};
for (const [id, fam] of Object.entries(FAMILIES)) {
  const all = files.filter((f) => fam.match.test(face(f).key));
  const kept = fam.skip ? all.filter((f) => !fam.skip.test(face(f).key.replace(fam.match, ""))) : all;
  const byFace = new Map();
  for (const f of kept.length ? kept : all) {
    const { weight, italic, variable } = face(f);
    const slot = `${weight}|${italic}|${variable}`;
    const prev = byFace.get(slot);
    if (!prev || RANK.indexOf(extname(f).toLowerCase()) < RANK.indexOf(extname(prev).toLowerCase())) byFace.set(slot, f);
  }
  found[id] = [...byFace.values()];
}

await rm(lab, { recursive: true, force: true });
await cp(dist, lab, { recursive: true });
await mkdir(join(lab, "lab-fonts"), { recursive: true });

const faces = [];
for (const [id, list] of Object.entries(found)) {
  for (const f of list) {
    const rel = relative(trial, f).replace(/\\/g, "/");
    await mkdir(join(lab, "lab-fonts", rel, ".."), { recursive: true });
    await cp(f, join(lab, "lab-fonts", rel));
    const { weight, italic } = face(f);
    faces.push(`@font-face { font-family: "Lab ${FAMILIES[id].name}"; src: url("lab-fonts/${encodeURI(rel)}") format("${FORMATS[extname(f).toLowerCase()]}"); font-weight: ${weight}; font-style: ${italic ? "italic" : "normal"}; font-display: swap; }`);
  }
}

const stack = (role, id) => `"Lab ${FAMILIES[id].name}", ${FALLBACK[role]}`;
const rules = PAIRINGS.map((p) => `:root[data-lab="${p.id}"] {
  --display: ${stack("display", p.display)};
  --copy-font: ${stack("copy", p.copy)};
  --sans: ${stack("sans", p.sans)};
  --mono: ${stack("mono", p.mono)};
}`);

const css = `${faces.join("\n")}

${rules.join("\n\n")}

.lab-panel { position: fixed; z-index: 9999; right: 12px; bottom: 12px; width: min(340px, calc(100vw - 24px)); padding: 12px 14px; border: 1px solid #0003; border-radius: 10px; background: #fffffff2; color: #111; font: 12px/1.45 ui-sans-serif, system-ui, sans-serif; box-shadow: 0 8px 30px #0002; }
.lab-panel select { width: 100%; margin: 6px 0; padding: 4px; font: inherit; }
.lab-panel ul { margin: 6px 0 0; padding: 0; list-style: none; }
.lab-panel li.missing { color: #b91c1c; }
.lab-panel a { color: inherit; }
.lab-panel .lab-min { float: right; border: 0; background: none; cursor: pointer; font: inherit; }
.lab-panel.min > :not(.lab-head) { display: none; }
html.lab-embed .lab-panel { display: none; }
`;

const status = Object.fromEntries(Object.entries(FAMILIES).map(([id, f]) => [id, { name: f.name, foundry: f.foundry, url: f.url, files: found[id].length }]));
const js = `(() => {
  const PAIRINGS = ${JSON.stringify(PAIRINGS)};
  const FAMS = ${JSON.stringify(status)};
  const root = document.documentElement;
  const q = new URLSearchParams(location.search);
  if (q.has("embed")) root.classList.add("lab-embed");
  const pick = (id) => {
    const p = PAIRINGS.find((x) => x.id === id) ?? PAIRINGS[0];
    root.dataset.lab = p.id;
    if (!q.has("embed")) localStorage.setItem("lab-pair", p.id);
    return p;
  };
  let current = pick(q.get("pair") ?? localStorage.getItem("lab-pair"));
  if (q.has("embed")) return;
  const panel = document.createElement("aside");
  panel.className = "lab-panel";
  panel.innerHTML = '<div class="lab-head"><strong>Font lab</strong> (local only) <button class="lab-min" type="button">–</button></div>' +
    '<select aria-label="Font pairing">' + PAIRINGS.map((p) => '<option value="' + p.id + '">' + p.label + '</option>').join("") + '</select>' +
    '<ul></ul><p style="margin:8px 0 0"><a href="compare.html">compare all pairings →</a></p>';
  document.body.append(panel);
  const sel = panel.querySelector("select");
  const list = panel.querySelector("ul");
  const render = () => {
    sel.value = current.id;
    const roles = [["display", "headings"], ["copy", "descriptions"], ["sans", "UI"], ["mono", "labels"]];
    list.innerHTML = roles.map(([r, label]) => {
      const f = FAMS[current[r]];
      return f.files ? '<li>' + label + ': ' + f.name + '</li>'
        : '<li class="missing">' + label + ': ' + f.name + ' missing (system fallback) — <a href="' + f.url + '" target="_blank" rel="noopener">trial</a></li>';
    }).join("");
  };
  sel.addEventListener("change", () => { current = pick(sel.value); render(); });
  panel.querySelector(".lab-min").addEventListener("click", () => panel.classList.toggle("min"));
  render();
})();
`;

const compare = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Font lab — compare</title>
<style>
  body { margin: 0; padding: 20px; background: #e7e2d8; font: 13px/1.4 ui-sans-serif, system-ui, sans-serif; color: #111; }
  h1 { font-size: 16px; margin: 0 0 4px; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, 640px); gap: 20px; margin-top: 16px; }
  figure { margin: 0; background: #fff; border-radius: 10px; overflow: hidden; box-shadow: 0 4px 16px #0001; }
  .frame { width: 640px; height: 520px; overflow: hidden; }
  iframe { width: 1280px; height: 1040px; border: 0; transform: scale(0.5); transform-origin: 0 0; pointer-events: none; }
  figcaption { padding: 8px 12px; border-top: 1px solid #0001; display: flex; justify-content: space-between; gap: 8px; }
  .miss { color: #b91c1c; }
</style></head><body>
<h1>Font lab — every pairing on the real hero (1280px wide, shown at 50%)</h1>
<p>Red = trial file not in <code>fonts-trial/</code> yet, so that role shows a system fallback. Click a caption to open it full size.</p>
<div class="grid">
${PAIRINGS.map((p) => {
  const missing = [...new Set([p.display, p.copy, p.sans, p.mono])].filter((id) => !found[id].length).map((id) => FAMILIES[id].name);
  return `<figure><div class="frame"><iframe loading="lazy" src="index.html?embed&amp;pair=${p.id}" title="${p.label}"></iframe></div>
  <figcaption><a href="index.html?pair=${p.id}">${p.label}</a>${missing.length ? `<span class="miss">missing: ${missing.join(", ")}</span>` : ""}</figcaption></figure>`;
}).join("\n")}
</div></body></html>
`;

await writeFile(join(lab, "lab.css"), css);
await writeFile(join(lab, "lab.js"), js);
await writeFile(join(lab, "compare.html"), compare);
const index = await readFile(join(lab, "index.html"), "utf8");
await writeFile(join(lab, "index.html"), index.replace("</head>", '<link rel="stylesheet" href="lab.css">\n<script src="lab.js" defer></script>\n</head>'));

console.log("font lab → lab/ (serve with: node serve.mjs 4174 lab)");
for (const [id, f] of Object.entries(FAMILIES)) console.log(`  ${found[id].length ? "✓" : "·"} ${f.name.padEnd(17)} ${found[id].length ? `${found[id].length} file(s)` : `missing — ${f.url}`}`);
