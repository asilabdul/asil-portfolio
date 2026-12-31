// Renders data.json into a static, JS-optional dist/index.html.
// Usage: node build.mjs
import { readFile, writeFile, mkdir, copyFile, rm, readdir } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { basename, dirname, extname, join } from "node:path";

const root = dirname(fileURLToPath(import.meta.url));
const src = join(root, "src");
const dist = join(root, "dist");
const data = JSON.parse(await readFile(join(root, "data.json"), "utf8"));

const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// Open questions live in data._todo only; a placeholder in a rendered field fails the build.
const t = (s) => {
  if (/\{\{ASK_ASIL/.test(s)) throw new Error(`placeholder in rendered content: ${s} — move it to data._todo`);
  return esc(s);
};

const ext = (href) => (/^https?:/.test(href) ? ` target="_blank" rel="noopener"` : "");

// A link that is either real or nothing at all (never a dead link).
function link(label, href, cls = "") {
  if (!href) return "";
  return `<a class="${cls}" href="${t(href)}"${ext(href)}>${esc(label)}</a>`;
}

const { person, site } = data;
const L = person.links;
const mailto = `mailto:${L.email}`;
const year = new Intl.DateTimeFormat("en-US", { year: "numeric", timeZone: person.timeZone }).format(new Date());

const ICONS = {
  github: `<path fill="currentColor" stroke="none" d="M12 .3a12 12 0 0 0-3.8 23.38c.6.12.82-.26.82-.57v-2.04c-3.34.73-4.04-1.6-4.04-1.6-.55-1.4-1.34-1.77-1.34-1.77-1.08-.74.09-.73.09-.73 1.2.09 1.84 1.24 1.84 1.24 1.07 1.83 2.8 1.3 3.49 1 .11-.78.42-1.3.76-1.6-2.67-.31-5.47-1.34-5.47-5.94 0-1.31.47-2.38 1.24-3.22-.14-.3-.54-1.52.1-3.18 0 0 1.01-.32 3.3 1.23a11.5 11.5 0 0 1 6 0c2.28-1.55 3.29-1.23 3.29-1.23.64 1.66.24 2.88.12 3.18.77.84 1.23 1.91 1.23 3.22 0 4.61-2.8 5.63-5.48 5.92.43.37.81 1.1.81 2.22v3.29c0 .32.21.69.82.57A12 12 0 0 0 12 .3"/>`,
  linkedin: `<path fill="currentColor" stroke="none" d="M20.45 20.45h-3.55v-5.57c0-1.33-.03-3.04-1.85-3.04-1.86 0-2.14 1.45-2.14 2.94v5.67H9.35V9h3.41v1.56h.05c.48-.9 1.64-1.85 3.37-1.85 3.6 0 4.27 2.37 4.27 5.46v6.28ZM5.34 7.43a2.06 2.06 0 1 1 0-4.13 2.06 2.06 0 0 1 0 4.13Zm1.78 13.02H3.56V9h3.56v11.45ZM22.22 0H1.77C.79 0 0 .77 0 1.73v20.54C0 23.23.79 24 1.77 24h20.45c.98 0 1.78-.77 1.78-1.73V1.73C24 .77 23.2 0 22.22 0Z"/>`,
  file: `<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4M16 13H8M16 17H8M10 9H8"/>`,
  mail: `<rect width="20" height="16" x="2" y="4" rx="2"/><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/>`,
  copy: `<rect width="14" height="14" x="8" y="8" rx="2"/><path d="M4 16a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2"/>`,
  check: `<path d="M20 6 9 17l-5-5"/>`,
  ball: `<circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2v20M5 5c3.5 3.5 3.5 10.5 0 14M19 5c-3.5 3.5-3.5 10.5 0 14"/>`,
  sun: `<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>`,
  moon: `<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9"/>`,
  list: `<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>`,
};
const icon = (name, cls = "") =>
  `<svg class="icon ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;

const themeIcon = (cls = "") =>
  `<button class="theme-toggle theme-icon js-only ${cls}" type="button" aria-label="Switch theme">${icon("sun", "icon-sun")}${icon("moon", "icon-moon")}</button>`;

const copyBtn = () =>
  L.copyEmailButton
    ? `<button class="copy-email icon-btn js-only" type="button" data-email="${esc(L.email)}" title="Copy email">${icon("copy", "icon-copy")}${icon("check", "icon-check")}<span class="visually-hidden copy-status">Copy email</span></button>`
    : "";

// GitHub / LinkedIn / Resume as one button group (hero and footer share it).
function socialBtns() {
  const iconLink = (name, label, href) =>
    href ? `<a class="icon-btn" href="${t(href)}"${ext(href)} aria-label="${esc(label)}" title="${esc(label)}">${icon(name)}</a>` : "";
  const resume = L.resumePdf
    ? `<a class="icon-btn" href="${esc(L.resumePdf)}" target="_blank" rel="noopener" title="Resume (PDF)">${icon("file")}<span class="visually-hidden">Resume (PDF, opens in a new tab)</span></a>`
    : "";
  return [iconLink("github", "GitHub", L.github), iconLink("linkedin", "LinkedIn", L.linkedin), resume].filter(Boolean).join("");
}

const sep = ` <span class="sep" aria-hidden="true">·</span> `;
const pad = (i) => String(i + 1).padStart(2, "0");

// "(the paint)" eyebrow for any section the court points at.
function zoneTag(target) {
  const z = data.court.zones.find((x) => x.target === target);
  return z ? z.label : "";
}

function secHead(id, eyebrow, title, cls = "") {
  return `<header class="sec-head reveal ${cls}">
      ${eyebrow ? `<p class="eyebrow">(${esc(eyebrow)})</p>` : ""}
      <h2 id="h-${id}" class="display" tabindex="-1">${title}</h2>
    </header>`;
}

// ---------- court geometry (court units = feet × 10; plane = court + margins) ----------
const OX = 60, OY = 140, PW = 1060, PH = 780;
const px = (x) => x + OX;
const py = (y) => y + OY;
const zones = Object.fromEntries(data.court.zones.map((z) => [z.id, z]));
const featured = data.projects.find((p) => p.featured) ?? data.projects[0];
const arcProjects = [featured, ...data.projects.filter((p) => p !== featured)].slice(0, 3);
const shotSpots = [
  [300, 250],
  [214.7, 68.1],
  [214.7, 431.9],
];

function zoneLink(z, inner, extra = "") {
  return `<a class="zone" href="${z.target}" data-zone="${z.id}" aria-label="Go to ${esc(z.section)} — ${esc(z.label)}"${extra}>${inner}</a>`;
}

function courtSvg() {
  const n = data.timeline.length;
  const dots = data.timeline
    .map((e, i) => {
      const x = 80 + (i * 780) / Math.max(1, n - 1);
      return `<circle class="tl-dot${e.future ? " is-future" : ""}" cx="${x}" cy="583" r="7"/>`;
    })
    .join("");
  const shots = arcProjects
    .map((p, i) => {
      const [x, y] = shotSpots[i];
      return `<a class="zone shot" href="#project-${p.id}" data-zone="arc" data-shot="${p.id}" aria-label="Go to project ${esc(p.name)} — shot on the three-point arc">
        <circle class="shot-ring" cx="${x}" cy="${y}" r="48"/><circle class="shot-dot${p.featured ? " is-featured" : ""}" cx="${x}" cy="${y}" r="11"/></a>`;
    })
    .join("");
  const seats = Array.from({ length: 8 }, (_, i) => `<rect class="seat" x="${312 + i * 41}" y="-126" width="30" height="20" rx="4"/>`).join("");

  return `<svg class="court-svg" viewBox="-60 -140 1060 780" role="group" aria-label="Basketball court. Each zone links to a section of the page.">
  <defs>
    <pattern id="planks" width="940" height="26" patternUnits="userSpaceOnUse">
      <rect class="wood" width="940" height="26"/><rect class="wood-2" y="13" width="940" height="13"/>
      <path class="seam" d="M0 0.5H940"/><path class="seam" d="M210 0V13M630 13V26M470 0V13M860 13V26"/>
    </pattern>
    <g id="half">
      <rect class="paint" x="0" y="170" width="190" height="160"/>
      <path class="ln" d="M0 170H190V330H0"/>
      <path class="ln" d="M190 190A60 60 0 0 1 190 310"/>
      <path class="ln dash" d="M190 190A60 60 0 0 0 190 310"/>
      <path class="ln" d="M0 30H151.5A237.5 237.5 0 0 1 151.5 470H0"/>
      <path class="ln thin" d="M62 210A40 40 0 0 1 62 290"/>
      <g class="td-hoop"><path class="board-td" d="M40 210V290"/><circle class="rim-td" cx="62" cy="250" r="20"/></g>
    </g>
  </defs>
  <rect class="apron" x="-40" y="-40" width="1020" height="580" rx="6"/>
  <rect fill="url(#planks)" x="0" y="0" width="940" height="500"/>
  <use href="#half"/>
  <use href="#half" transform="translate(940 0) scale(-1 1)"/>
  <path class="ln" d="M470 0V500"/>
  <circle class="ln center-fill" cx="470" cy="250" r="60"/>
  <circle class="ln" cx="470" cy="250" r="20"/>
  <rect class="ln" x="0" y="0" width="940" height="500"/>
  <g class="bench"><rect class="bench-base" x="300" y="-132" width="340" height="34" rx="8"/>${seats}</g>
  <g class="strip"><rect class="strip-base" x="0" y="548" width="940" height="70" rx="12"/><path class="strip-line" d="M80 583H860"/>${dots}</g>

  ${zoneLink(zones.arc, `<path class="zone-shape" d="M0 30H151.5A237.5 237.5 0 0 1 151.5 470H0Z"/>`)}
  ${zoneLink(zones.paint, `<path class="zone-shape" d="M0 170H190V190A60 60 0 0 1 190 310V330H0Z"/>`)}
  ${zoneLink(zones.center, `<circle class="zone-shape" cx="470" cy="250" r="72"/>`)}
  ${zoneLink(zones.sideline, `<rect class="zone-shape" x="0" y="534" width="940" height="100" rx="14"/>`)}
  ${zoneLink(zones.bench, `<rect class="zone-shape" x="290" y="-140" width="360" height="98" rx="12"/>`)}
  ${zoneLink(zones.hoop, `<rect class="zone-shape" x="830" y="190" width="140" height="120" rx="12"/>`)}
  ${zoneLink(zones.corner, `<rect class="zone-shape" x="790" y="390" width="150" height="110" rx="10"/>`)}
  ${shots}
</svg>`;
}

const chipSpots = {
  center: [470, 178, 0],
  paint: [120, 330, 0],
  arc: [300, 204, 0],
  sideline: [470, 572, 0],
  bench: [470, -120, 0],
  hoop: [830, 190, 160],
  corner: [800, 392, 0],
};

function chip(id, x, y, lift, html, cls = "") {
  return `<div class="chip-anchor ${cls}" data-chip="${id}" style="left:${px(x)}em;top:${py(y)}em;--lift:${lift}em"><span class="chip">${html}</span></div>`;
}

function courtExtras() {
  const zoneChips = data.court.zones
    .map((z) => {
      const [x, y, lift] = chipSpots[z.id] ?? [470, 250, 0];
      return chip(z.id, x, y, lift, `<b class="chip-zone">${esc(z.label)} →</b> ${esc(z.section)}<span class="hint"> · ${esc(z.hint)}</span>`);
    })
    .join("");
  const shotChips = arcProjects
    .map((p, i) => {
      const [x, y] = shotSpots[i];
      return chip(`shot-${p.id}`, x, y - 48, 0, `${esc(p.name)}${p.featured ? " ★" : ""}`, "chip-shot");
    })
    .join("");

  const hoop = (side) => {
    const right = side === "right";
    const boardX = right ? 900 : 40;
    const rimX = right ? 878 : 62;
    const profLeft = right ? px(850) : px(-40);
    const flip = right ? ` transform="translate(130 0) scale(-1 1)"` : "";
    const proxy = right ? "hoop" : "paint";
    return `
    <div class="upright profile" data-proxy="${proxy}" style="left:${profLeft}em;top:${py(250) - 170}em;width:130em;height:170em">
      <svg viewBox="0 0 130 170" aria-hidden="true"><g${flip}>
        <rect class="pole-base" x="2" y="156" width="22" height="14" rx="3"/>
        <path class="pole" d="M12 160V40H80"/>
        <path class="board-edge" d="M80 19V75"/>
        <path class="rim-line" d="M80 70H122"/>
        <path class="net" d="M84 70L91 100H113L120 70M91 100L99 70M105 70L113 100M98 85H114"/>
      </g></svg>
    </div>
    <div class="upright board" data-proxy="${proxy}" style="left:${px(boardX)}em;top:${py(210)}em;width:151em;height:80em">
      <svg viewBox="0 0 151 80" aria-hidden="true">
        <rect class="board-face" x="95" y="1.5" width="54" height="77" rx="3"/>
        <rect class="board-square" x="101" y="28" width="20" height="24"/>
      </svg>
    </div>
    <div class="rim${right ? " rim-target" : ""}" data-proxy="${proxy}" style="left:${px(rimX)}em;top:${py(250)}em"></div>`;
  };

  return `${zoneChips}${shotChips}
    ${hoop("left")}${hoop("right")}
    <div class="ball-shadow" style="left:${px(470)}em;top:${py(250)}em"></div>
    <div class="ball-anchor" style="left:${px(470)}em;top:${py(250)}em"><div class="ball-lift"><div class="ball">
      <svg viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="19" class="ball-body"/><path class="ball-seam" d="M1 20H39M20 1V39M7 6C14 14 14 26 7 34M33 6C26 14 26 26 33 34"/></svg>
    </div></div></div>`;
}

// Org logo on a white square (dark wordmarks), or nothing. Logos must be PNG.
// With `logoDark` the square is dropped: `logo` shows in light theme, `logoDark` in dark.
function logo(item) {
  if (!item.logo) return "";
  const img = (file, cls) => {
    const png = readFileSync(join(src, file));
    const [w, h] = [png.readUInt32BE(16), png.readUInt32BE(20)];
    return `<img${cls ? ` class="${cls}"` : ""} src="${asset(file)}" alt="" width="${w}" height="${h}" loading="lazy" decoding="async">`;
  };
  if (item.logoDark) {
    return `<span class="row-logo row-logo--bare">${img(item.logo, "logo-on-light")}${img(item.logoDark, "logo-on-dark")}</span>`;
  }
  return `<span class="row-logo">${img(item.logo)}</span>`;
}

// ---------- header / hero ----------
function header() {
  return `<header class="site-header" data-tone="light">
    <nav class="primary-nav" aria-label="Primary">
      <a href="#work">Work</a>
      <a href="#projects">Projects</a>
      <a href="#timeline">Timeline</a>
      <a href="#about">About</a>
    </nav>
    ${themeIcon()}
  </header>`;
}

function hero() {
  const [first, ...rest] = person.fullName.split(" ");
  const names = [first, ...rest].map((n) => `<span>${esc(n)}</span>`).join(" ");
  return `<section id="top" class="hero" aria-labelledby="h-hero">
    <div class="hero-id">
      <h1 id="h-hero" class="hero-name">${names}</h1>
      <div class="hero-portrait"><img src="${asset("portrait.png")}" width="724" height="1024" alt="Pixel-art portrait of ${esc(person.name)}, arms crossed" decoding="async" fetchpriority="high"></div>
    </div>
    <div class="hero-side">
      <p class="hero-intro">${t(person.intro)}</p>
      <div class="hero-actions">
        <a class="btn court-only" href="#court" data-tipoff><span class="btn-label">See the court</span><span class="btn-tile" aria-hidden="true">↓</span></a>
        <a class="btn brief-only" href="${esc(L.resumePdf)}" target="_blank" rel="noopener"><span class="btn-label">Open my resume</span></a>
        <div class="view-tools"><div class="view-switch js-only" role="group" aria-label="Page view">
          <button type="button" data-view="court">${icon("ball")}Court</button>
          <button type="button" data-view="recruiter">${icon("list")}Recruiter view</button>
        </div>${themeIcon("brief-only")}</div>
      </div>
      <div class="hero-links">
        ${socialBtns()}
        <a class="icon-btn" href="${esc(mailto)}" aria-label="Email ${esc(L.email)}" title="${esc(L.email)}">${icon("mail")}</a>${copyBtn()}
      </div>
      <dl class="facts brief-only">${data.faq
        .filter((f) => f.label)
        .map((f) => `<div><dt>${esc(f.label)}</dt><dd>${t(f.a)}</dd></div>`)
        .join("")}</dl>
    </div>
    <p class="eyebrow hero-eyebrow">(${t(person.eyebrow)})</p>
  </section>`;
}

function affiliations() {
  const items = data.affiliations.map((a) => `<li><span class="aff-name">${esc(a.name)}</span><span class="aff-note">${esc(a.note)}</span></li>`).join("");
  return `<div class="affiliations" role="region" aria-labelledby="h-aff">
    <p id="h-aff" class="eyebrow aff-label">(Where I've been)</p>
    <ul class="aff-list">${items}</ul>
  </div>`;
}

// Everything the WebGL court draws (labels, banners, scoreboard, timeline signs). Only real, rendered data.
function courtData() {
  const ordered = [featured, ...data.projects.filter((p) => p !== featured)];
  const json = JSON.stringify({
    name: person.fullName,
    timeZone: person.timeZone,
    email: L.email,
    resume: L.resumePdf,
    ribbon: [person.fullName, person.eyebrow, person.lookingFor, ...data.affiliations.map((a) => a.name)],
    floor: [person.fullName.split(" ")[0], "Western"],
    zones: data.court.zones,
    shots: arcProjects.map((p) => p.id),
    projects: ordered.map(({ id, name, date, featured: f, oneLiner }) => ({ id, name, date, featured: !!f, oneLiner })),
    timeline: data.timeline,
  });
  return `<script type="application/json" id="court-data">${json.replace(/</g, "\\u003c")}</script>`;
}

function courtSection() {
  return `<section id="court" class="court-band" aria-labelledby="h-court">
    ${courtData()}
    <header class="sec-head reveal">
      <p class="eyebrow">(Explore)</p>
      <h2 id="h-court" class="display court-title">The court <br>is the menu.</h2>
    </header>
    <p class="court-hint mono">Click a zone to jump <span class="hint-3d">· drag to look around</span> · <a href="#work" data-recruiter-on>skip to the list</a> <button class="reset-view" type="button" hidden>Reset view</button></p>
    <div class="court-stage" data-mode="auto">
      <div class="court-plane" style="--pw:${PW};--ph:${PH}">
        ${courtSvg()}
        ${courtExtras()}
      </div>
    </div>
    <ol class="zone-legend" aria-label="Sections, by court zone">${data.court.zones
      .map((z) => `<li><a href="${z.target}" data-zone-legend="${z.id}"><span class="zone-section">${esc(z.target === "#contact" ? "Contact" : z.section[0].toUpperCase() + z.section.slice(1))}</span><span class="zone-spot"><kbd>${esc(z.key)}</kbd>${esc(z.label)}</span></a></li>`)
      .join("")}</ol>
  </section>`;
}

// ---------- sections ----------
function workSection() {
  const items = data.work
    .map(
      (w) => `<li class="row reveal" id="work-${w.id}">
        <div class="row-main">
          <h3 class="row-title">${t(w.org)}</h3>
          <p class="row-scope">${t(w.summary)}</p>
          <details class="more"><summary>What I did there</summary><ul class="points">${w.points.map((x) => `<li>${t(x)}</li>`).join("")}</ul>${w.note ? `<p class="muted">${t(w.note)}</p>` : ""}</details>
        </div>
        <p class="row-meta mono"><span>${t(w.role)}</span><span>${t(w.range)}</span></p>
        ${logo(w)}
      </li>`
    )
    .join("");
  return `<section id="work" class="section" aria-labelledby="h-work">
    ${secHead("work", zoneTag("#work"), "Work")}
    <ol class="rows">${items}</ol>
  </section>`;
}

function schoolSection() {
  const s = data.school[0];
  const courses = s.thisTerm.courses.map((c) => `<li><span class="code">${t(c.code)}</span> <span>${t(c.name)}</span></li>`).join("");
  return `<section id="school" class="section" aria-labelledby="h-school">
    ${secHead("school", zoneTag("#school"), "School")}
    <ol class="rows">
      <li class="row reveal" id="school-${s.id}">
        <div class="row-main">
          <h3 class="row-title">${t(s.org)}</h3>
          ${s.showGpa === true ? `<p class="row-scope">${t(s.gpa)}</p>` : ""}
        </div>
        <p class="row-meta mono"><span>${t(s.role)}</span><span>${t(s.range)}</span></p>
        ${logo(s)}
      </li>
    </ol>
    <div class="split reveal">
      <h3 class="eyebrow">(${t(s.thisTerm.label)})</h3>
      <details class="more course-details">
        <summary>Courses I'm taking this term (${s.thisTerm.courses.length})</summary>
        <ul class="course-grid mono">${courses}</ul>
      </details>
    </div>
  </section>`;
}

function projectLinks(p) {
  const l = p.links ?? {};
  const out = [link("GitHub ↗", l.github), link("Live ↗", l.live), link("Devpost ↗", l.devpost), link("Demo ↗", l.demo)].filter(Boolean);
  if (p.privateNote) out.unshift(`<span>${t(p.privateNote)}</span>`);
  return out.length ? `<p class="project-links mono">${out.join(sep)}</p>` : "";
}

const lineIcon = (d, cls = "") => `<svg${cls && ` class="${cls}"`} viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;

// The demo: a silent screen recording on a tinted stage. The picture cards are its chapters, starting at `marks`.
// Until main.js loads the video, and without it, the stage shows the first picture.
function demoStage(p) {
  if (!p.pictures) return "";
  const { shape, demo, items } = p.pictures;
  const small = (i) => `shots/${i.file}-card.webp`;
  const still = webpSize(assets.get(`shots/${items[0].file}.webp`).body);
  const side = (i, cls) => `<img class="demo-side ${cls}" src="${asset(small(i))}" alt="" loading="lazy" decoding="async">`;
  return `<div class="demo is-${shape}" style="--tint: ${esc(demo.tint)}" data-video="${asset(`demos/${demo.file}.mp4`)}" data-marks="${demo.marks.join(" ")}">
        ${shape === "tall" ? side(items.at(-1), "is-prev") + side(items[1], "is-next") : ""}
        <div class="demo-screen"><img src="${asset(`shots/${items[0].file}.webp`)}" alt="${esc(items[0].alt)}" width="${still.width}" height="${still.height}" loading="lazy" decoding="async"><video muted loop playsinline preload="none" tabindex="-1" aria-label="Demo of ${esc(p.name)}, no sound"></video></div>
        <div class="demo-tools js-only"><button class="demo-play" type="button" aria-label="Play demo">${lineIcon("M8 5v14l11-7z", "icon-play")}${lineIcon("M9 5v14M15 5v14", "icon-pause")}</button><button class="demo-open" type="button" aria-label="Open pictures full size">${lineIcon("M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7")}</button></div>
      </div>`;
}

// A row of picture cards. Each card links to the full-size picture; with main.js it plays that part of the demo.
function pictureCards(p) {
  if (!p.pictures) return "";
  const { shape, note, items } = p.pictures;
  const cards = items.map((i) => {
    const full = webpSize(assets.get(`shots/${i.file}.webp`).body);
    const small = webpSize(assets.get(`shots/${i.file}-card.webp`).body);
    return `<li><a class="pic" href="${asset(`shots/${i.file}.webp`)}" data-size="${full.width} ${full.height}">
          <img src="${asset(`shots/${i.file}-card.webp`)}" alt="${esc(i.alt)}" width="${small.width}" height="${small.height}" loading="lazy" decoding="async">
          <span class="pic-bar" aria-hidden="true"></span><span class="pic-name">${t(i.name)}</span><span class="pic-text">${t(i.text)}</span></a></li>`;
  });
  return `<div class="pics is-${shape}"><ul style="--n: ${items.length}">${cards.join("")}</ul>${note ? `<p class="pics-note">${t(note)}</p>` : ""}</div>`;
}

function pictureViewer() {
  return `<dialog class="viewer" aria-label="Project pictures">
    <button class="viewer-btn viewer-close" type="button" aria-label="Close">${lineIcon("M6 6l12 12M18 6L6 18")}</button>
    <button class="viewer-btn viewer-prev" type="button" aria-label="Previous picture">${lineIcon("M15 5l-7 7 7 7")}</button>
    <figure><img alt=""><figcaption aria-live="polite"><strong></strong><span></span><span class="viewer-count"></span></figcaption></figure>
    <button class="viewer-btn viewer-next" type="button" aria-label="Next picture">${lineIcon("M9 5l7 7-7 7")}</button>
  </dialog>`;
}

// Pixel size of a lossy or extended WebP, for the width/height attributes.
function webpSize(buf) {
  const kind = buf.toString("latin1", 12, 16);
  if (kind === "VP8 ") return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
  if (kind === "VP8X") return { width: buf.readUIntLE(24, 3) + 1, height: buf.readUIntLE(27, 3) + 1 };
  throw new Error(`unsupported WebP (${kind})`);
}

function projectRow(p) {
  const points = `<ul class="points">${p.highlights.map((x) => `<li>${t(x)}</li>`).join("")}</ul>`;
  return `<li class="project reveal${p === featured ? " is-featured" : ""}${p.pictures ? " has-demo" : ""}" id="project-${p.id}">
      <div class="project-lead">
        <h3 class="project-name">${t(p.name)}</h3>
        <p class="project-oneliner">${t(p.oneLiner)}</p>
      ${p.pictures ? `</div>
      ${demoStage(p)}
      ${pictureCards(p)}
      <div class="project-rest">
        ${points}` : ""}
        <dl class="facts">
          <div><dt>When</dt><dd>${t(p.date)}</dd></div>
          <div><dt>Where</dt><dd>${t(p.context)}${p.team === p.context ? "" : `, ${t(p.team.toLowerCase())}`}</dd></div>
          ${p.myPart ? `<div><dt>My part</dt><dd>${t(p.myPart)}</dd></div>` : ""}
          <div><dt>Built with</dt><dd>${p.tech.map(t).join(", ")}</dd></div>
        </dl>
        ${projectLinks(p)}
      ${p.pictures ? "" : `</div>
      <div class="project-body">
        ${points}`}
        <details class="more"><summary>How I built it, and what I learned</summary>
          <p>${t(p.built)}</p>
          <p>${t(p.learned)}</p>
        </details>
      </div>
    </li>`;
}

function projectsSection() {
  const ordered = [featured, ...data.projects.filter((p) => p !== featured)];
  const more = data.moreProjects.filter((m) => !m.hidden);
  const moreHtml = more.length
    ? `<div class="split reveal"><h3 class="eyebrow">(More projects)</h3><ul class="lines">${more
        .map((m) => `<li><span class="mono">${t(m.year)}</span> ${t(m.name)} — ${t(m.oneLiner)} <span class="muted">(${t(m.context)})</span></li>`)
        .join("")}</ul></div>`
    : "";
  return `<section id="projects" class="section" aria-labelledby="h-projects">
    ${secHead("projects", zoneTag("#projects"), "Projects")}
    <div class="project-picker js-only" role="group" aria-label="Projects">${ordered
      .map((p) => `<button type="button" aria-controls="project-${p.id}" aria-pressed="false">${t(p.name)}</button>`)
      .join("")}</div>
    <ol class="projects">${ordered.map(projectRow).join("")}</ol>
    ${moreHtml}
  </section>`;
}

function skillsSection() {
  const sk = data.skills;
  return `<section id="skills" class="section skills" aria-labelledby="h-skills">
    <header class="sec-head reveal">
      <p class="eyebrow">(${esc(zoneTag("#skills"))})</p>
      <h2 id="h-skills" class="display" tabindex="-1">Skills</h2>
    </header>
    <ul class="skill-list reveal">${sk.lines
      .map((s) => `<li><h3 class="skill-name">${t(s.label)}</h3><p class="skill-note">${s.note.split(" · ").map(t).join(", ")}</p></li>`)
      .join("")}</ul>
    <p class="skill-foot reveal">Learning now: ${sk.learning.map(t).join(", ")}. Curious about: ${sk.curious.map(t).join(", ")}.${sk.aiNote ? ` ${t(sk.aiNote)}` : ""}</p>
  </section>`;
}

// "Oct 2025 – May 2026" → { month: "Oct", year: "2025" }; "Next" → { year: "Next" }
function timelineStamp(date) {
  const year = date.match(/\d{4}/)?.[0];
  const month = date.match(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)/)?.[0];
  return year ? { month, year } : { year: date };
}

function timelineSection() {
  const list = data.timeline;
  const n = String(list.length).padStart(2, "0");
  const dots = list
    .map((e, i) => {
      const { month, year } = timelineStamp(e.date);
      const face = month ? `<span>${esc(month)}</span><span>'${esc(year.slice(2))}</span>` : `<span>${t(year)}</span>`;
      return `<li><button class="tl-step${e.future ? " is-future" : ""}" type="button" data-i="${i}" aria-label="${t(e.date)}: ${t(e.label)}">${face}</button></li>`;
    })
    .join("");
  const items = list
    .map((e, i) => {
      const { year } = timelineStamp(e.date);
      const card = e.link
        ? `<a class="tl-card" href="${t(e.link)}">
            <span class="tl-card-top mono"><span>${pad(i)} / ${n}</span><span>${e.future ? "Upcoming" : t(year)}</span></span>
            <span class="tl-card-num" aria-hidden="true">${pad(i)}</span>
            <span class="tl-card-cta">Learn more <span aria-hidden="true">→</span><span class="visually-hidden">: ${t(e.label)}</span></span>
          </a>`
        : "";
      return `<li class="tl-item${e.future ? " is-future" : ""}" data-i="${i}">
        <div class="tl-copy">
          <p class="tl-pill mono" aria-hidden="true">${e.future ? "Upcoming" : "Timeline"}</p>
          <p class="tl-year" aria-hidden="true">${t(year)}</p>
          <p class="tl-date${year === e.date ? " is-year" : ""}">${t(e.date)}</p>
          <h3 class="tl-title">${t(e.label)}${e.future ? ` <span class="visually-hidden">(upcoming)</span>` : ""}</h3>
          ${e.note ? `<p class="tl-note">${t(e.note)}</p>` : ""}
        </div>
        ${card}
      </li>`;
    })
    .join("");
  return `<section id="timeline" class="section" aria-labelledby="h-timeline">
    ${secHead("timeline", zoneTag("#timeline"), "Timeline")}
    <div class="tl" style="--n: ${list.length}">
      <div class="tl-stage">
        <div class="tl-panel">
          <div class="tl-rail js-only">
            <span class="tl-bar" aria-hidden="true"><span class="tl-bar-fill"></span></span>
            <ol class="tl-steps" aria-label="Jump to a year">${dots}</ol>
          </div>
          <ol class="tl-list">${items}</ol>
        </div>
      </div>
    </div>
  </section>`;
}

function aboutSection() {
  const a = data.about;
  return `<section id="about" class="section" aria-labelledby="h-about">
    ${secHead("about", zoneTag("#about"), "About")}
    <p class="about-lead reveal">${a.tenSeconds.map(t).join(" ")}</p>
    <div class="split reveal">
      <h3 class="eyebrow">(Community)</h3>
      <ul class="lines">${a.community.map((x) => `<li>${t(x)}</li>`).join("")}</ul>
    </div>
  </section>`;
}

function faqSection() {
  return `<section id="faq" class="section" aria-labelledby="h-faq">
    <div class="split split-faq">
      <header class="reveal">
        <p class="eyebrow">(Recruiter FAQ)</p>
        <h2 id="h-faq" class="display display-sm" tabindex="-1">Four quick answers.</h2>
      </header>
      <div class="faq reveal">${data.faq
        .slice(0, 4)
        .map((f) => `<details><summary><span>${t(f.q)}</span><span class="faq-icon" aria-hidden="true"></span></summary><p>${t(f.a)}</p></details>`)
        .join("")}</div>
    </div>
  </section>`;
}

// ---------- recruiter view ----------
// One flat grid: a list of rows, each followed by its detail. On wide screens every detail sits in the second
// column and one is always open; on phones it opens under its row. main.js does the opening.
function briefSection() {
  const when = (range) => range.split(" · ")[0];
  const facts = (rows) => `<dl class="facts">${rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("")}</dl>`;
  const points = (list) => `<ul class="points">${list.map((x) => `<li>${t(x)}</li>`).join("")}</ul>`;
  const ordered = [featured, ...data.projects.filter((p) => p !== featured)];
  const s = data.school[0];
  const groups = [
    ["Work", data.work.map((w) => ({
      id: w.id,
      name: w.org,
      sub: t(w.role.split(" (")[0]),
      date: when(w.range),
      body: `<p class="muted">${t(w.role)}, ${t(w.range.split(" · ").slice(1).join(", "))}</p><p class="brief-lede">${t(w.summary)}</p>${points(w.points)}${w.note ? `<p class="muted">${t(w.note)}</p>` : ""}`,
    }))],
    ["Projects", ordered.map((p) => ({
      id: p.id,
      name: p.name,
      sub: p.tech.slice(0, 3).map(t).join(", "),
      date: p.date,
      body: `<p class="brief-lede">${t(p.oneLiner)}</p>${demoStage(p)}${pictureCards(p)}${points(p.highlights)}${facts([
        ...(p.myPart ? [["My part", t(p.myPart)]] : []),
        ["Built with", p.tech.map(t).join(", ")],
      ])}${projectLinks(p)}`,
    }))],
    ["School and community", [
      {
        id: s.id,
        name: s.org,
        sub: t(s.role.split(",")[0]),
        date: when(s.range),
        body: `${s.showGpa === true ? `<p class="brief-lede">${t(s.gpa)}</p>` : ""}<p>${t(s.role)}</p>
          <h4>Courses, ${t(s.thisTerm.label)}</h4><ul class="points">${s.thisTerm.courses.map((c) => `<li>${t(c.name)}</li>`).join("")}</ul>`,
      },
      {
        id: "community",
        name: "Clubs and volunteering",
        sub: data.affiliations.filter((a) => data.about.community.some((c) => c.startsWith(a.name))).map((a) => esc(a.name)).join(", "),
        date: "",
        body: points(data.about.community),
      },
    ]],
  ];
  const cells = groups.flatMap(([title, items]) => [
    `<h3 class="brief-group">${title}</h3>`,
    ...items.flatMap((i) => [
      `<button class="brief-row" type="button" aria-expanded="false" aria-controls="brief-${i.id}"><span class="brief-name">${t(i.name)}</span><span class="brief-sub">${i.sub}</span><span class="brief-date">${t(i.date)}</span></button>`,
      `<article class="brief-detail" id="brief-${i.id}" hidden><h4 class="brief-title">${t(i.name)}</h4>${i.body}</article>`,
    ]),
  ]);
  const skills = `<div class="brief-skills"><h3 class="brief-group">Skills</h3><dl>${data.skills.lines
    .map((l) => `<div><dt>${t(l.label)}</dt><dd>${l.note.split(" · ").map(t).join(", ")}</dd></div>`)
    .join("")}</dl></div>`;
  return `<section id="brief" class="brief" tabindex="-1" aria-label="Overview" style="--cells:${cells.length}">${cells.join("")}${skills}</section>`;
}

function footer() {
  const nav = [
    ["Work", "#work"],
    ["Projects", "#projects"],
    ["Timeline", "#timeline"],
    ["About", "#about"],
  ];
  return `<footer id="contact" class="site-footer" aria-labelledby="h-contact">
    <p class="eyebrow">(${t(person.lookingFor)})</p>
    <div class="footer-cta-wrap">
      <canvas class="footer-court js-only" width="362" height="240" aria-hidden="true"></canvas>
      <h2 id="h-contact" class="footer-cta" tabindex="-1" aria-label="Let's build something real"><a href="${esc(mailto)}" aria-label="Let's build something real"><span>Let's build</span> <span>something</span> <span class="cta-pull">${[..."real"].map((c) => `<span class="cta-ch">${c}</span>`).join("")} <span class="cta-arrow" aria-hidden="true">→</span></span></a></h2>
    </div>
    <div class="footer-contact">
      <p class="footer-email">${link(L.email, mailto, "email-link")} ${copyBtn()}</p>
      <div class="footer-socials">${socialBtns()}</div>
    </div>
    <div class="footer-bar">
      <nav class="footer-nav" aria-label="Footer">${nav.map(([l, h]) => `<a href="${h}">${l}</a>`).join("")}<a href="#work" class="view-toggle-inline" data-view-toggle>Recruiter view</a></nav>
      <div class="footer-util mono">
        <span>${esc(person.location)} — <time class="clock-time" data-tz="${esc(person.timeZone)}" data-seconds>ET</time></span>
        <button class="theme-toggle text-btn js-only" type="button">Toggle dark mode</button>
        <a href="#top">Back to top ↑</a>
      </div>
    </div>
    <p class="footer-meta mono">© ${year} ${esc(person.fullName)} · Built with ${t(site.builtWith)} · Hosted on ${t(site.hostedOn)} · Set in ${t(site.fonts)}</p>
  </footer>`;
}

// ---------- assets ----------
// Everything here ships as assets/<name>.<content hash>.<ext>, so vercel.json can cache it forever.
// Scripts are hashed after the modules they import, because the import paths are rewritten to hashed names first.
const assets = new Map();
async function addAsset(file) {
  let body = await readFile(join(src, file));
  if (file.endsWith(".js")) {
    body = body.toString().replace(/((?:from |import\()")\.\/([^"]+)"/g, (_, pre, dep) => {
      if (!assets.has(dep)) throw new Error(`${file} imports ${dep}, which has not been added yet`);
      return `${pre}./${basename(assets.get(dep).path)}"`;
    });
  }
  const hash = createHash("sha256").update(body).digest("hex").slice(0, 10);
  const ext = extname(file);
  assets.set(file, { body, path: `assets/${basename(file, ext)}.${hash}${ext}` });
}
const imageFiles = (await Promise.all(["logos", "shots", "demos"].map(async (d) => (await readdir(join(src, d))).map((f) => `${d}/${f}`)))).flat();
for (const f of ["vendor/three.module.min.js", "court3d.js", "court.js", "pickup.js", "main.js", "styles.css", "portrait.png", ...imageFiles]) {
  await addAsset(f);
}
function asset(file) {
  if (!assets.has(file)) throw new Error(`unknown asset ${file}`);
  return assets.get(file).path;
}

// ---------- page ----------
const FONTS = "https://fonts.googleapis.com/css2?family=Inter+Tight:wght@400;500;600;700;800;900&amp;family=Instrument+Serif:ital@1&amp;display=swap";
const desc = esc(person.metaDescription);
const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#eae8e1" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#131312" media="(prefers-color-scheme: dark)">
<title>${esc(site.title)}</title>
<meta name="description" content="${desc}">
<meta property="og:type" content="website">
<meta property="og:title" content="${esc(site.title)}">
<meta property="og:description" content="${desc}">
<meta name="twitter:card" content="summary">
<meta name="color-scheme" content="light dark">
<link rel="icon" href="favicon.svg" type="image/svg+xml">
<script>(function(){var d=document.documentElement;d.classList.add("js");try{var t=localStorage.getItem("theme");if(t)d.dataset.theme=t;if(localStorage.getItem("view")==="recruiter")d.classList.add("recruiter")}catch(e){}
if(!d.classList.contains("recruiter"))["${asset("court3d.js")}","${asset("vendor/three.module.min.js")}"].forEach(function(h){var l=document.createElement("link");l.rel="modulepreload";l.fetchPriority="low";l.href=h;document.head.append(l)})})()</script>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="${FONTS}" media="print" onload="this.media='all'">
<noscript><link rel="stylesheet" href="${FONTS}"></noscript>
<link rel="stylesheet" href="${asset("styles.css")}">
<script type="module" src="${asset("main.js")}"></script>
<script>window.va=window.va||function(){(window.vaq=window.vaq||[]).push(arguments)}</script>
<script defer src="/_vercel/insights/script.js"></script>
</head>
<body>
<a class="skip-link" href="#work">Skip to content</a>
${header()}
<main id="main">
${hero()}
${affiliations()}
${courtSection()}
<div class="content">
${workSection()}
${projectsSection()}
${skillsSection()}
${schoolSection()}
${timelineSection()}
${aboutSection()}
${faqSection()}
</div>
${briefSection()}
</main>
${footer()}
${pictureViewer()}
</body>
</html>
`;

// ---------- write ----------
await rm(dist, { recursive: true, force: true });
await mkdir(join(dist, "assets"), { recursive: true });
await writeFile(join(dist, "index.html"), html);
for (const { path, body } of assets.values()) await writeFile(join(dist, path), body);
for (const f of ["favicon.svg", L.resumePdf]) await copyFile(join(src, f), join(dist, f));
await writeFile(join(dist, ".nojekyll"), "");

// Every internal anchor and local file must resolve — a dead link is worse than no link.
const ids = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
const broken = [];
for (const [, href] of html.matchAll(/href="([^"]+)"/g)) {
  if (href.startsWith("#")) {
    if (!ids.has(href.slice(1))) broken.push(href);
  } else if (!/^(https?:|mailto:)/.test(href)) {
    try {
      await readFile(join(dist, href));
    } catch {
      broken.push(href);
    }
  }
}
if (broken.length) {
  console.error(`broken links: ${[...new Set(broken)].join(", ")}`);
  process.exit(1);
}

// No draft notes or placeholders may reach the page.
const visible = html.replace(/<script[\s\S]*?<\/script>/g, "").replace(/<[^>]+>/g, " ");
const leaks = visible.match(/ask asil|ASK_ASIL|\bdraft\b|\bplaceholder\b|coming soon|\bdevpost\b/gi);
if (leaks) {
  console.error(`draft text on the page: ${[...new Set(leaks)].join(", ")}`);
  process.exit(1);
}

console.log(`built dist/ — ${data._todo.length - 1} open questions in data._todo (not rendered):`);
for (const q of data._todo.slice(1)) console.log(`  - ${q}`);
