// Renders data.json into a static, JS-optional dist/index.html.
// Usage: node build.mjs
import { readFile, writeFile, mkdir, copyFile, rm, cp } from "node:fs/promises";
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = dirname(fileURLToPath(import.meta.url));
const src = join(root, "src");
const dist = join(root, "dist");
const data = JSON.parse(await readFile(join(root, "data.json"), "utf8"));

const ASK_RE = /\{\{ASK_ASIL:\s*([\s\S]*?)\}\}/g;
const isAsk = (v) => typeof v === "string" && v.includes("{{ASK_ASIL");

const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// Escapes text and turns {{ASK_ASIL: ...}} into a visible placeholder chip.
const t = (s) =>
  esc(s).replace(ASK_RE, (_, q) => `<mark class="ask" title="placeholder — waiting on Asil">ask asil: ${q}</mark>`);

const ext = (href) => (/^https?:/.test(href) ? ` target="_blank" rel="noopener"` : "");

// A link that is either real, a visible placeholder, or nothing at all (never a dead link).
function link(label, href, cls = "") {
  if (!href) return "";
  if (isAsk(href)) return `<span class="ask-link ${cls}">${esc(label)} ${t(href)}</span>`;
  return `<a class="${cls}" href="${esc(href)}"${ext(href)}>${esc(label)}</a>`;
}

const emailHref = (e) => (isAsk(e) ? e : `mailto:${e}`);
const { person, site } = data;
const L = person.links;

function emailBlock(extraCls = "") {
  const mail = link(isAsk(L.email) ? "email" : L.email, emailHref(L.email), extraCls);
  if (!L.copyEmailButton) return mail;
  const disabled = isAsk(L.email) ? " disabled" : "";
  const val = isAsk(L.email) ? "" : esc(L.email);
  return `${mail} <button class="copy-email js-only" type="button" data-email="${val}"${disabled}>copy email</button>`;
}

const sep = ` <span class="sep" aria-hidden="true">·</span> `;
const joinLinks = (arr) => arr.filter(Boolean).join(sep);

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

// Org logo (decorative, org name sits beside it) or the text badge fallback. Logos must be PNG.
function badge(item) {
  if (!item.logo) return `<span class="badge" aria-hidden="true">${esc(item.badge)}</span>`;
  const png = readFileSync(join(src, item.logo));
  const [w, h] = [png.readUInt32BE(16), png.readUInt32BE(20)];
  return `<span class="badge has-logo"><img src="${esc(item.logo)}" alt="" width="${w}" height="${h}" loading="lazy" decoding="async"></span>`;
}

// ---------- sections ----------
function workSection() {
  const items = data.work
    .map(
      (w) => `<li class="card" id="work-${w.id}">
      ${badge(w)}
      <div class="card-body">
        <p class="card-head"><strong>${esc(w.org)}</strong> — ${esc(w.role)} — <span class="mono date">${esc(w.range)}</span></p>
        <p>${t(w.oneLiner)}</p>
        <p>My part: ${t(w.myPart)} <span class="muted">(${t(w.note)})</span></p>
      </div>
    </li>`
    )
    .join("");
  return `<section id="work" class="section" aria-labelledby="h-work">
    <h2 id="h-work" tabindex="-1">work</h2>
    <ul class="cards">${items}</ul>
    ${data.workTodo ? `<p class="todo">${t(data.workTodo)}</p>` : ""}
  </section>`;
}

function schoolSection() {
  const items = data.school
    .map((s) => {
      let gpa = "";
      if (s.showGpa === true) gpa = `<p>${t(s.gpa)}</p>`;
      else if (isAsk(s.showGpa)) gpa = `<p class="todo">${t(s.showGpa)}</p>`;
      return `<li class="card" id="school-${s.id}">
      ${badge(s)}
      <div class="card-body">
        <p class="card-head"><strong>${esc(s.org)}</strong> — ${esc(s.role)} — <span class="mono date">${esc(s.range)}</span></p>
        ${gpa}
        <p><span class="label">coursework highlights</span> ${s.coursework.map(t).join(sep)}</p>
        <p><span class="label">${esc(s.thisTerm.label)}</span> ${s.thisTerm.courses.map(t).join(sep)}</p>
        <p><span class="label">campus</span> ${s.campus.map(t).join(sep)}</p>
      </div>
    </li>`;
    })
    .join("");
  return `<section id="school" class="section" aria-labelledby="h-school">
    <h2 id="h-school" tabindex="-1">school</h2>
    <ul class="cards">${items}</ul>
  </section>`;
}

function projectLinks(p) {
  const l = p.links ?? {};
  const out = [link("github", l.github), link("live", l.live), link("devpost", l.devpost), link("demo", l.demo)].filter(Boolean);
  if (p.privateNote) out.unshift(`<span class="muted">${t(p.privateNote)}</span>`);
  return out.join(sep);
}

function projectDetail(p) {
  return `<p class="meta mono">${t(p.context)} · Team: ${t(p.team)}</p>
    <p class="tech"><span class="label">tech</span> ${p.tech.slice(0, 5).map((x) => `<span class="tag">${t(x)}</span>`).join(" ")}</p>
    <ul class="bullets">
      <li><span class="label">what I built</span> ${t(p.built)}</li>
      <li><span class="label">what broke / learned</span> ${t(p.learned)}</li>
    </ul>
    <p class="links">${projectLinks(p)}</p>`;
}

function projectsSection() {
  const shots = data.projects
    .filter((p) => p !== featured)
    .map(
      (p) => `<li id="project-${p.id}"><details>
      <summary><strong>${esc(p.name)}</strong> — ${t(p.oneLiner)}</summary>
      <div class="detail">${projectDetail(p)}</div>
    </details></li>`
    )
    .join("");
  const more = data.moreProjects.filter((m) => !m.hidden);
  const moreHtml = more.length
    ? `<ul class="plain-list">${more
        .map((m) => `<li><span class="mono date">${t(m.year)}</span> <strong>${esc(m.name)}</strong> — ${t(m.oneLiner)} <span class="muted">[${t(m.context)}]</span></li>`)
        .join("")}</ul>`
    : "";
  return `<section id="projects" class="section" aria-labelledby="h-projects">
    <h2 id="h-projects" tabindex="-1">projects</h2>
    <article class="featured card-lg" id="project-${featured.id}">
      <p class="eyebrow mono">featured</p>
      <h3>${esc(featured.name)}</h3>
      <p>${t(featured.oneLiner)}</p>
      ${projectDetail(featured)}
    </article>
    <ul class="shots">${shots}</ul>
    <h3 class="sub">more projects</h3>
    ${moreHtml}
    ${data.moreProjectsTodo ? `<p class="todo">${t(data.moreProjectsTodo)}</p>` : ""}
  </section>`;
}

function experimentsSection() {
  const ex = data.experiments.slice(0, 3);
  const body = ex.length
    ? `<ul class="plain-list">${ex.map((e) => `<li>${link(e.name, e.href)} — ${t(e.oneLiner)}</li>`).join("")}</ul>`
    : `<p>${t(data.experimentsEmpty)}</p>
       <p class="muted">currently learning: ${data.currently.learning.map(t).join(sep)}</p>`;
  return `<section id="experiments" class="section" aria-labelledby="h-experiments">
    <h2 id="h-experiments" tabindex="-1">experiments</h2>
    ${body}
  </section>`;
}

function timelineSection() {
  return `<section id="timeline" class="section" aria-labelledby="h-timeline">
    <h2 id="h-timeline" tabindex="-1">timeline</h2>
    <ol class="timeline">${data.timeline
      .map((e) => `<li class="${e.future ? "is-future" : ""}"><span class="mono date">${esc(e.date)}</span><span>${t(e.label)}</span></li>`)
      .join("")}</ol>
  </section>`;
}

function aboutSection() {
  const a = data.about;
  const c = data.currently;
  const sk = a.skills;
  return `<section id="about" class="section" aria-labelledby="h-about">
    <h2 id="h-about" tabindex="-1">about</h2>
    <h3 class="sub">me in 10 seconds${a.tenSecondsDraft ? ` <mark class="ask">draft — asil to approve</mark>` : ""}</h3>
    <p class="ten">${a.tenSeconds.map(t).join(" ")}</p>
    <dl class="kv">
      <dt>currently</dt><dd>${t(c.currentlyTerm)}</dd>
      <dt>recently</dt><dd>${t(c.recently)}</dd>
      <dt>learning</dt><dd>${c.learning.map(t).join(sep)}</dd>
      <dt>building</dt><dd>${t(c.building)}</dd>
    </dl>
    <h3 class="sub">skills, honestly</h3>
    <dl class="kv">
      <dt>comfortable</dt><dd>${sk.comfortable.map(t).join(sep)} ${isAsk(sk.comfortableConfirmed) ? t(sk.comfortableConfirmed) : ""}</dd>
      <dt>learning</dt><dd>${c.learning.map(t).join(sep)}</dd>
      <dt>curious</dt><dd>${sk.curious.map(t).join(sep)}</dd>
    </dl>
    <h3 class="sub">community</h3>
    <ul class="plain-list">${a.community.map((x) => `<li>${t(x)}</li>`).join("")}</ul>
  </section>`;
}

function faqSection() {
  return `<section id="faq" class="section" aria-labelledby="h-faq">
    <h2 id="h-faq" tabindex="-1">recruiter faq</h2>
    <div class="faq">${data.faq
      .slice(0, 4)
      .map((f) => `<details><summary>${esc(f.q)}</summary><p>${t(f.a)}</p></details>`)
      .join("")}</div>
  </section>`;
}

const updated = new Intl.DateTimeFormat("en-US", { month: "short", year: "numeric", timeZone: person.timeZone })
  .format(new Date())
  .toLowerCase();

function contactFooter() {
  return `<footer id="contact" class="section contact" aria-labelledby="h-contact">
    <h2 id="h-contact" tabindex="-1">contact</h2>
    <p class="cta">${esc(person.lookingFor)} — best reach: ${emailBlock("email-link")}</p>
    ${isAsk(person.replyTime) ? `<p class="todo">${t(person.replyTime)}</p>` : person.replyTime ? `<p>${t(person.replyTime)}</p>` : ""}
    <p class="links">${joinLinks([
      `<a href="${esc(L.resumePdf)}" target="_blank" rel="noopener" class="resume-link">resume (pdf, updated ${esc(L.resumeUpdated)})</a>`,
      link("github", L.github),
      link("linkedin", L.linkedin),
      link("devpost", L.devpost),
    ])}</p>
    <p class="colophon mono">Built with ${t(site.builtWith)} · Hosted on ${t(site.hostedOn)} · Set in ${esc(site.fonts)} · Updated ${esc(updated)}</p>
  </footer>`;
}

function topbar() {
  return `<header class="topbar">
    <a class="brand" href="#top"><span class="brand-name">${esc(person.name.toLowerCase())}</span><span class="brand-rest"> · ${esc(person.shortTitle)}</span></a>
    <nav class="topnav" aria-label="Primary">
      <a class="nav-wide" href="#work">work</a>
      <a class="nav-wide" href="#projects">projects</a>
      <a class="nav-wide" href="#timeline">timeline</a>
      <a href="${esc(L.resumePdf)}" target="_blank" rel="noopener">resume <span class="nav-wide-inline">(pdf)</span></a>
      <a href="#work" class="view-toggle" data-view-toggle>recruiter view</a>
      <button class="theme-toggle js-only" type="button" aria-label="Toggle dark mode"><span aria-hidden="true">◐</span></button>
    </nav>
    <p class="clock mono"><span class="visually-hidden">Asil's location and local time: </span><span class="live-dot" aria-hidden="true"></span><span class="loc-long">${esc(person.location)}</span><span class="loc-short">${esc(person.locationShort)}</span><span class="clock-sep"> — </span><time class="clock-time" data-tz="${esc(person.timeZone)}">ET</time></p>
  </header>`;
}

// Hero avatar (PNG, plus an optional same-name .webp beside it in src/). Above the fold, so not lazy.
const AVATAR_PX = 112;
const avatarWebp = person.avatar && !isAsk(person.avatar) ? person.avatar.replace(/\.png$/i, ".webp") : "";
const hasAvatarWebp = avatarWebp && avatarWebp !== person.avatar && existsSync(join(src, avatarWebp));

function avatar() {
  if (!person.avatar || isAsk(person.avatar)) return "";
  const png = readFileSync(join(src, person.avatar));
  const [w, h] = [png.readUInt32BE(16), png.readUInt32BE(20)];
  const img = `<img src="${esc(person.avatar)}" alt="${esc(person.avatarAlt ?? "")}" width="${AVATAR_PX}" height="${Math.round((AVATAR_PX * h) / w)}" decoding="async">`;
  const source = hasAvatarWebp ? `<source srcset="${esc(avatarWebp)}" type="image/webp">` : "";
  return `<picture class="avatar">${source}${img}</picture>`;
}

function hero() {
  return `<section id="top" class="hero" aria-labelledby="h-hero">
    ${avatar()}
    <h1 id="h-hero">hey, i'm ${esc(person.name.toLowerCase())}</h1>
    <p class="identity">${t(person.identity)}</p>
    <div class="hero-actions">
      <a class="btn btn-primary" href="#court" data-tipoff>tip-off → see the court</a>
      <a class="btn" href="#work" data-recruiter-on>recruiter view → plain list</a>
    </div>
    <p class="hero-links">${joinLinks([link("github", L.github), link("linkedin", L.linkedin), link("devpost", L.devpost), emailBlock()])}</p>
    ${isAsk(person.avatar) ? `<p class="todo">${t(person.avatar)}</p>` : ""}
  </section>`;
}

function courtSection() {
  return `<section id="court" class="court-band" aria-labelledby="h-court">
    <h2 id="h-court" class="visually-hidden">the court — visual navigation</h2>
    <p class="court-hint mono">click a zone to jump <span class="hint-3d">· drag to look around</span> · <a href="#work" data-recruiter-on>skip to the list</a> <button class="reset-view" type="button" hidden>reset view</button></p>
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

// ---------- page ----------
const FONTS = "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;700&amp;family=JetBrains+Mono:wght@400;600&amp;display=optional";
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
<a class="skip-link" href="#work">skip to content</a>
${topbar()}
<main id="main">
${hero()}
${courtSection()}
<div class="content">
${workSection()}
${schoolSection()}
${projectsSection()}
${experimentsSection()}
${timelineSection()}
${aboutSection()}
${faqSection()}
</div>
</main>
${contactFooter()}
</body>
</html>
`;

// ---------- write ----------
await rm(dist, { recursive: true, force: true });
await mkdir(dist, { recursive: true });
await writeFile(join(dist, "index.html"), html);
const avatarFiles = person.avatar && !isAsk(person.avatar) ? [person.avatar, ...(hasAvatarWebp ? [avatarWebp] : [])] : [];
for (const f of ["styles.css", "main.js", "court.js", "favicon.svg", L.resumePdf, ...avatarFiles]) {
  await copyFile(join(src, f), join(dist, f));
}
await cp(join(src, "logos"), join(dist, "logos"), { recursive: true });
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

const asks = new Set();
JSON.stringify(data).replace(/\{\{ASK_ASIL:\s*(.*?)\}\}/g, (_, q) => asks.add(q.replace(/\\"/g, '"')));
console.log(`built dist/ — ${asks.size} ASK_ASIL placeholders still open:`);
for (const q of asks) console.log(`  - ${q}`);
