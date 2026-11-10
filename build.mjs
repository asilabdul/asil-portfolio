// Renders data.json into a static, JS-optional dist/index.html.
// Usage: node build.mjs
import { readFile, writeFile, mkdir, copyFile, rm, cp } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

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

const copyBtn = () =>
  L.copyEmailButton ? `<button class="copy-email js-only" type="button" data-email="${esc(L.email)}">Copy email</button>` : "";

const sep = ` <span class="sep" aria-hidden="true">·</span> `;
const pad = (i) => String(i + 1).padStart(2, "0");

// "(Zone 2 — the paint)" eyebrow for any section the court points at.
function zoneTag(target) {
  const z = data.court.zones.find((x) => x.target === target);
  return z ? `Zone ${z.key} — ${z.label}` : "";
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
function logo(item) {
  if (!item.logo) return "";
  const png = readFileSync(join(src, item.logo));
  const [w, h] = [png.readUInt32BE(16), png.readUInt32BE(20)];
  return `<span class="row-logo"><img src="${esc(item.logo)}" alt="" width="${w}" height="${h}" loading="lazy" decoding="async"></span>`;
}

// ---------- header / hero ----------
function header() {
  return `<header class="site-header" data-tone="light">
    <nav class="primary-nav" aria-label="Primary">
      <a href="#about">About</a>
      <a href="#work">Work</a>
      <a href="#projects">Projects</a>
      <a href="#timeline">Timeline</a>
    </nav>
  </header>`;
}

function hero() {
  const [first, ...rest] = person.fullName.split(" ");
  const names = [first, ...rest].map((n) => `<span>${esc(n)}</span>`).join(" ");
  const resume = L.resumePdf
    ? `<a href="${esc(L.resumePdf)}" target="_blank" rel="noopener">Resume ↗<span class="visually-hidden"> (PDF, opens in a new tab)</span></a>`
    : "";
  return `<section id="top" class="hero" aria-labelledby="h-hero">
    <h1 id="h-hero" class="hero-name">${names}</h1>
    <div class="hero-side">
      <p class="hero-intro">${t(person.intro)}</p>
      <div class="hero-actions">
        <a class="btn" href="#court" data-tipoff><span class="btn-label">See the court</span><span class="btn-tile" aria-hidden="true">↓</span></a>
        <a class="text-link" href="#work" data-recruiter-on>Recruiter view → plain list</a>
      </div>
      <p class="hero-links mono">${[link("GitHub ↗", L.github), link("LinkedIn ↗", L.linkedin), resume].filter(Boolean).join(sep)}<br>${link(L.email, mailto, "email-link")} ${copyBtn()}</p>
    </div>
    <p class="eyebrow hero-eyebrow">(${t(person.eyebrow)})</p>
  </section>`;
}

function marquee() {
  const items = data.affiliations.map((a) => `<li>${esc(a)}</li>`).join("");
  return `<div class="marquee" role="region" aria-label="Where I've been">
    <p class="eyebrow marquee-label" aria-hidden="true">(Where I've been)</p>
    <div class="marquee-viewport">
      <div class="marquee-inner">
        <ul class="marquee-track">${items}</ul>
        <ul class="marquee-track" aria-hidden="true">${items}</ul>
      </div>
    </div>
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
    ribbon: [person.fullName, person.eyebrow, person.lookingFor, ...data.affiliations],
    floor: [person.fullName.split(" ")[0], "Western"],
    zones: data.court.zones,
    shots: arcProjects.map((p) => p.id),
    projects: ordered.map(({ id, name, date, featured: f, oneLiner }) => ({ id, name, date, featured: !!f, oneLiner })),
    timeline: data.timeline,
  });
  return `<script type="application/json" id="court-data">${json.replace(/</g, "\\u003c")}</script>`;
}

function courtSection() {
  return `<section id="court" class="court-band ink" data-chapter="dark" aria-labelledby="h-court">
    ${courtData()}
    <header class="sec-head reveal">
      <p class="eyebrow">(The court — visual navigation)</p>
      <h2 id="h-court" class="display court-title"><span class="solid">The court</span> <span class="outline">is the menu.</span></h2>
    </header>
    <p class="court-hint mono">Click a zone to jump <span class="hint-3d">· drag to look around</span> · <a href="#work" data-recruiter-on>skip to the list</a> <button class="reset-view" type="button" hidden>Reset view</button></p>
    <div class="court-stage" data-mode="auto">
      <div class="court-plane" style="--pw:${PW};--ph:${PH}">
        ${courtSvg()}
        ${courtExtras()}
      </div>
    </div>
    <ol class="zone-legend mono" aria-label="Court zones">${data.court.zones
      .map((z) => `<li><a href="${z.target}" data-zone-legend="${z.id}"><kbd>${esc(z.key)}</kbd> ${esc(z.label)} → ${esc(z.section)}</a></li>`)
      .join("")}</ol>
  </section>`;
}

// ---------- sections ----------
function workSection() {
  const items = data.work
    .map(
      (w, i) => `<li class="row reveal" id="work-${w.id}">
        <span class="row-index mono">${pad(i)}</span>
        <div class="row-main">
          <h3 class="row-title">${t(w.org)}</h3>
          <p class="row-scope">${t(shortText(w.scope, 150))}</p>
          <details class="work-details"><summary>More about this role</summary><p>${t(w.scope)}</p></details>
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
        <span class="row-index mono">01</span>
        <div class="row-main">
          <h3 class="row-title">${t(s.org)}</h3>
          ${s.showGpa === true ? `<p class="row-scope">${t(s.gpa)}</p>` : ""}
        </div>
        <p class="row-meta mono"><span>${t(s.role)}</span><span>${t(s.range)}</span></p>
      </li>
    </ol>
    <div class="split reveal">
      <h3 class="eyebrow">(Coursework highlights)</h3>
      <ul class="lines">${s.coursework.map((c) => `<li>${t(c)}</li>`).join("")}</ul>
    </div>
    <div class="split reveal">
      <h3 class="eyebrow">(${t(s.thisTerm.label)})</h3>
      <ul class="course-grid mono">${courses}</ul>
    </div>
    <div class="split reveal">
      <h3 class="eyebrow">(Campus)</h3>
      <ul class="lines">${s.campus.map((c) => `<li>${t(c)}</li>`).join("")}</ul>
    </div>
  </section>`;
}

function projectLinks(p) {
  const l = p.links ?? {};
  const out = [link("GitHub ↗", l.github), link("Live ↗", l.live), link("Devpost ↗", l.devpost), link("Demo ↗", l.demo)].filter(Boolean);
  if (p.privateNote) out.unshift(`<span>${t(p.privateNote)}</span>`);
  return out.length ? `<p class="project-links mono">${out.join(sep)}</p>` : "";
}

function projectRow(p, i) {
  const team = p.myPart ? `${t(p.team)} — my part: ${t(p.myPart)}` : t(p.team);
  return `<li class="project reveal${p === featured ? " is-featured" : ""}" id="project-${p.id}">
      <div class="project-lead">
        <span class="row-index mono">${pad(i)}</span>
        <h3 class="project-name">${t(p.name)}</h3>
        <p class="project-oneliner">${t(p.oneLiner)}</p>
      </div>
      <div class="project-facts">
        <p class="project-date">${t(p.date)}</p>
        <details class="project-details">
          <summary>Project details</summary>
        <dl class="facts mono">
          <div><dt>Context</dt><dd>${t(p.context)}</dd></div>
          <div><dt>Team</dt><dd>${team}</dd></div>
          <div><dt>Tech</dt><dd>${p.tech.map(t).join(sep)}</dd></div>
        </dl>
        <dl class="facts lessons">
          <div><dt class="mono">What I built</dt><dd>${t(p.built)}</dd></div>
          <div><dt class="mono">What broke / learned</dt><dd>${t(p.learned)}</dd></div>
        </dl>
        ${projectLinks(p)}
        </details>
      </div>
    </li>`;
}

function shortText(value, max = 150) {
  const text = String(value ?? "").trim();
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1).replace(/\s+\S*$/, "").replace(/[.,;:]$/, "");
  return `${cut}…`;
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
    <ol class="projects">${ordered.map(projectRow).join("")}</ol>
    ${moreHtml}
  </section>`;
}

function experimentsSection() {
  const ex = data.experiments.slice(0, 3);
  const body = ex.length
    ? `<ul class="lines">${ex.map((e) => `<li>${link(e.name, e.href)} — ${t(e.oneLiner)}</li>`).join("")}</ul>`
    : `<div><p class="lead">${t(data.experimentsEmpty)}</p>
       <p class="mono muted">Currently learning: ${data.currently.learning.map(t).join(sep)}</p></div>`;
  return `<section id="experiments" class="section section-sm" aria-labelledby="h-experiments">
    <div class="split reveal">
      <header>
        <p class="eyebrow">(${esc(zoneTag("#experiments"))})</p>
        <h2 id="h-experiments" class="display display-sm" tabindex="-1">Experiments</h2>
      </header>
      ${body}
    </div>
  </section>`;
}

function skillsSection() {
  const sk = data.skills;
  return `<section id="skills" class="section ink skills" data-chapter="dark" aria-labelledby="h-skills">
    <header class="sec-head reveal">
      <p class="eyebrow">(What I work with)</p>
      <h2 id="h-skills" class="visually-hidden" tabindex="-1">Skills, honestly</h2>
    </header>
    <ul class="skill-list reveal">${sk.lines
      .map((s) => `<li tabindex="0"><span class="skill-name">${t(s.label)}</span><span class="skill-note mono">${t(s.note)}</span></li>`)
      .join("")}</ul>
    <p class="skill-foot mono reveal">Learning: ${sk.learning.map(t).join(sep)} — Curious: ${sk.curious.map(t).join(sep)}${sk.aiNote ? ` — ${t(sk.aiNote)}` : ""}</p>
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
  const c = data.currently;
  const defs = [
    ["Currently", c.term],
    ["Recently", c.recently],
    ["Learning", c.learning?.join(" · ")],
    ["Building", c.building],
  ].filter(([, v]) => v);
  return `<section id="about" class="section" aria-labelledby="h-about">
    ${secHead("about", zoneTag("#about"), "About")}
    <p class="about-lead reveal">${a.tenSeconds.map(t).join(" ")}</p>
    <dl class="defs mono reveal" style="--cols:${defs.length}">${defs
      .map(([k, v]) => `<div><dt>(${esc(k)})</dt><dd>${t(v)}</dd></div>`)
      .join("")}</dl>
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

function footer() {
  const nav = [
    ["Work", "#work"],
    ["Projects", "#projects"],
    ["Timeline", "#timeline"],
    ["About", "#about"],
  ];
  return `<footer id="contact" class="site-footer ink" data-chapter="dark" aria-labelledby="h-contact">
    <p class="eyebrow">(${t(person.lookingFor)})</p>
    <div class="footer-cta-wrap">
      <canvas class="footer-court js-only" width="362" height="240" aria-hidden="true"></canvas>
      <h2 id="h-contact" class="footer-cta" tabindex="-1" aria-label="Let's build something real"><a href="${esc(mailto)}" aria-label="Let's build something real"><span>Let's build</span> <span>something</span> <span class="cta-pull">${[..."real"].map((c) => `<span class="cta-ch">${c}</span>`).join("")} <span class="cta-arrow" aria-hidden="true">→</span></span></a></h2>
    </div>
    <p class="footer-email mono">${link(L.email, mailto, "email-link")} ${copyBtn()}</p>
    <div class="footer-cols">
      <div>
        <h3 class="eyebrow">(Nav)</h3>
        <ul>${nav.map(([l, h]) => `<li><a href="${h}">${l} →</a></li>`).join("")}
          <li><a href="${esc(L.resumePdf)}" target="_blank" rel="noopener">Resume (PDF) ↗</a></li>
          <li><a href="#work" class="view-toggle-inline" data-view-toggle>Recruiter view</a></li>
        </ul>
      </div>
      <div>
        <h3 class="eyebrow">(Details)</h3>
        <ul>
          <li class="mono">${esc(person.location)} — <time class="clock-time" data-tz="${esc(person.timeZone)}" data-seconds>ET</time></li>
          ${person.details.map((d) => `<li>${t(d)}</li>`).join("")}
          <li><button class="theme-toggle text-btn js-only" type="button">Toggle dark mode</button></li>
        </ul>
      </div>
      <div>
        <h3 class="eyebrow">(Socials)</h3>
        <ul>
          <li>${link("GitHub ↗", L.github)}</li>
          <li>${link("LinkedIn ↗", L.linkedin)}</li>
          <li>${link("Email ↗", mailto)}</li>
        </ul>
      </div>
    </div>
    <div class="footer-bar mono">
      <a href="#top">Back to top ↑</a>
      <span>© ${year} ${esc(person.fullName)}</span>
      <span class="colophon">Built with ${t(site.builtWith)} · Hosted on ${t(site.hostedOn)} · Set in ${t(site.fonts)}</span>
    </div>
  </footer>`;
}

// ---------- page ----------
const FONTS = "https://fonts.googleapis.com/css2?family=Inter+Tight:wght@400;500;600;700;800;900&amp;family=JetBrains+Mono:wght@400;500&amp;display=swap";
const desc = esc(person.metaDescription);
const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(site.title)}</title>
<meta name="description" content="${desc}">
<meta property="og:type" content="website">
<meta property="og:title" content="${esc(site.title)}">
<meta property="og:description" content="${desc}">
<meta name="twitter:card" content="summary">
<meta name="color-scheme" content="light dark">
<link rel="icon" href="favicon.svg" type="image/svg+xml">
<script>(function(){var d=document.documentElement;d.classList.add("js");try{var t=localStorage.getItem("theme");if(t)d.dataset.theme=t;if(localStorage.getItem("view")==="recruiter")d.classList.add("recruiter")}catch(e){}})()</script>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="${FONTS}" media="print" onload="this.media='all'">
<noscript><link rel="stylesheet" href="${FONTS}"></noscript>
<link rel="stylesheet" href="styles.css">
<script type="module" src="main.js"></script>
</head>
<body>
<a class="skip-link" href="#work">Skip to content</a>
${header()}
<main id="main">
${hero()}
${marquee()}
${courtSection()}
<div class="content">
${workSection()}
${schoolSection()}
${projectsSection()}
${experimentsSection()}
${skillsSection()}
${timelineSection()}
${aboutSection()}
${faqSection()}
</div>
</main>
${footer()}
</body>
</html>
`;

// ---------- write ----------
await rm(dist, { recursive: true, force: true });
await mkdir(dist, { recursive: true });
await writeFile(join(dist, "index.html"), html);
for (const f of ["styles.css", "main.js", "court.js", "court3d.js", "pickup.js", "favicon.svg", L.resumePdf]) {
  await copyFile(join(src, f), join(dist, f));
}
await cp(join(src, "logos"), join(dist, "logos"), { recursive: true });
await cp(join(src, "vendor"), join(dist, "vendor"), { recursive: true });
await cp(join(src, "sounds"), join(dist, "sounds"), { recursive: true });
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
