const root = document.documentElement;
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");
const store = {
  get(k) {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem(k, v);
    } catch {}
  },
};

// ---------- live clocks (America/Toronto, no API); data-seconds ticks every second ----------
const clocks = [...document.querySelectorAll(".clock-time")].map((el) => ({
  el,
  fmt: new Intl.DateTimeFormat("en-US", {
    timeZone: el.dataset.tz,
    hour: "numeric",
    minute: "2-digit",
    ...("seconds" in el.dataset ? { second: "2-digit" } : {}),
  }),
}));
function tick() {
  const now = new Date();
  for (const { el, fmt } of clocks) {
    el.textContent = fmt.format(now);
    el.dateTime = now.toISOString();
  }
}
if (clocks.length) {
  tick();
  setTimeout(() => {
    tick();
    setInterval(tick, 1000);
  }, 1000 - (Date.now() % 1000) + 20);
  document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && tick());
}

// ---------- theme ----------
const themeBtns = document.querySelectorAll(".theme-toggle");
const darkQuery = matchMedia("(prefers-color-scheme: dark)");
const currentTheme = () => root.dataset.theme || (darkQuery.matches ? "dark" : "light");
const themeColors = document.querySelectorAll('meta[name="theme-color"]');
function syncThemeBtns() {
  // the browser bar follows the chosen theme, not only the system one
  themeColors.forEach((m) => (m.content = currentTheme() === "dark" ? "#131312" : "#eae8e1"));
  const next = currentTheme() === "dark" ? "light" : "dark";
  themeBtns.forEach((btn) => {
    btn.setAttribute("aria-label", `Switch to ${next} theme`);
    btn.title = `Switch to ${next} theme`;
    if (btn.classList.contains("text-btn")) btn.textContent = `Switch to ${next} theme`;
  });
}
syncThemeBtns();
themeBtns.forEach((btn) =>
  btn.addEventListener("click", () => {
    const next = currentTheme() === "dark" ? "light" : "dark";
    root.dataset.theme = next;
    store.set("theme", next);
    syncThemeBtns();
    syncHeader();
  })
);
darkQuery.addEventListener("change", syncThemeBtns);

// ---------- header: links and scrim invert over black chapters ----------
const header = document.querySelector(".site-header");
let headerQueued = false;
function syncHeader() {
  headerQueued = false;
  if (!header) return;
  const box = header.getBoundingClientRect();
  const y = box.top + box.height / 2;
  const over = [...document.querySelectorAll("[data-chapter]")].find((el) => {
    const r = el.getBoundingClientRect();
    return r.height > 0 && r.top <= y && r.bottom > y;
  });
  const dark = !!over && getComputedStyle(over).getPropertyValue("--chapter").trim() === "dark";
  const tone = dark ? "dark" : "light";
  if (header.dataset.tone !== tone) header.dataset.tone = tone;
}
const queueHeader = () => {
  if (headerQueued) return;
  headerQueued = true;
  requestAnimationFrame(syncHeader);
};
addEventListener("scroll", queueHeader, { passive: true });
addEventListener("resize", queueHeader);
document.addEventListener("court:tone", queueHeader);
syncHeader();

// ---------- scroll reveal (skipped entirely with reduced motion) ----------
const reveals = document.querySelectorAll(".reveal");
if ("IntersectionObserver" in window && !reduceMotion.matches && reveals.length) {
  const revealIO = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        e.target.classList.add("is-in");
        revealIO.unobserve(e.target);
      }
    },
    { rootMargin: "0px 0px -8% 0px", threshold: 0.08 }
  );
  reveals.forEach((el) => {
    const r = el.getBoundingClientRect();
    if (r.top < innerHeight && r.bottom > 0) el.classList.add("is-in");
    else revealIO.observe(el);
  });
  root.classList.add("motion");
  reduceMotion.addEventListener("change", () => {
    reveals.forEach((el) => el.classList.add("is-in"));
    root.classList.remove("motion");
  });
}

// ---------- hero portrait: built up block by block from the bottom, each block dropping into place ----------
const portrait = document.querySelector(".hero-portrait");
let heroSettled = Promise.resolve();
if (portrait && !reduceMotion.matches) {
  const img = portrait.querySelector("img");
  portrait.classList.add("is-building");
  let settle;
  heroSettled = new Promise((r) => (settle = r));
  const finish = () => {
    portrait.classList.replace("is-building", "is-done");
    settle();
  };
  const build = () => {
    const { naturalWidth: w, naturalHeight: h } = img;
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    canvas.setAttribute("aria-hidden", "true");
    portrait.append(canvas);
    const g = canvas.getContext("2d");
    g.imageSmoothingEnabled = false;

    // only blocks that hold some of the figure; transparent ones are never "built"
    const CELL = Math.round(w / 29); // ~29 blocks across, whatever the source resolution
    const SNAP = Math.max(1, Math.round(CELL / 4));
    const ROW_DELAY = 34; // ms between rows, bottom row first
    const JITTER = 160; // ms of random lag inside a row so it fills unevenly, brick by brick
    const DROP = 170; // ms for one block to fall into place
    const probe = document.createElement("canvas");
    probe.width = w;
    probe.height = h;
    const pg = probe.getContext("2d", { willReadFrequently: true });
    pg.drawImage(img, 0, 0);
    const alpha = pg.getImageData(0, 0, w, h).data;
    const rows = Math.ceil(h / CELL);
    const cells = [];
    for (let r = 0; r < rows; r++) {
      for (let x = 0; x < w; x += CELL) {
        const y = r * CELL;
        let solid = false;
        for (let yy = y; yy < Math.min(h, y + CELL) && !solid; yy += 2) {
          for (let xx = x; xx < Math.min(w, x + CELL); xx += 2) {
            if (alpha[(yy * w + xx) * 4 + 3] > 40) {
              solid = true;
              break;
            }
          }
        }
        if (solid) cells.push({ x, y, at: (rows - 1 - r) * ROW_DELAY + Math.random() * JITTER });
      }
    }
    const total = Math.max(...cells.map((c) => c.at)) + DROP;
    const ease = (t) => 1 - (1 - t) ** 3;
    const t0 = performance.now();
    const frame = (now) => {
      const t = now - t0;
      g.clearRect(0, 0, w, h);
      for (const c of cells) {
        const p = (t - c.at) / DROP;
        if (p <= 0) continue;
        const k = ease(Math.min(1, p));
        const lift = Math.round(((1 - k) * CELL * 2.5) / SNAP) * SNAP;
        g.globalAlpha = Math.min(1, p * 2.5);
        g.drawImage(img, c.x, c.y, CELL, CELL, c.x, c.y - lift, CELL, CELL);
      }
      g.globalAlpha = 1;
      if (t < total) return requestAnimationFrame(frame);
      finish();
      canvas.remove();
    };
    requestAnimationFrame(frame);
  };
  const start = () => setTimeout(build, 250);
  if (img.complete && img.naturalWidth) start();
  else {
    img.addEventListener("load", start, { once: true });
    img.addEventListener("error", finish, { once: true });
  }
}

// ---------- recruiter view ----------
const viewToggles = document.querySelectorAll("[data-view-toggle]");
const isRecruiter = () => root.classList.contains("recruiter");

const viewSwitches = document.querySelectorAll(".view-switch [data-view]");

function syncViewToggles(on) {
  viewSwitches.forEach((el) => el.setAttribute("aria-pressed", String((el.dataset.view === "recruiter") === on)));
  viewToggles.forEach((el) => {
    el.setAttribute("role", "button");
    el.setAttribute("aria-pressed", String(on));
    el.textContent = on ? "Court view" : "Recruiter view";
    el.setAttribute("href", on ? "#court" : "#work");
  });
  document.querySelector(".skip-link")?.setAttribute("href", on ? "#brief" : "#work");
}

// The list and its details. Wide screens always show one; on narrow ones they fold open under their row.
const briefRows = [...document.querySelectorAll(".brief-row")];
const briefWide = matchMedia("(min-width: 1100px)");
const detailOf = (row) => document.getElementById(row.getAttribute("aria-controls"));
function openBrief(row) {
  briefRows.forEach((r) => {
    r.setAttribute("aria-expanded", String(r === row));
    detailOf(r).hidden = r !== row;
  });
}
const openRow = () => briefRows.find((r) => r.getAttribute("aria-expanded") === "true");
const keepOneOpen = () => briefWide.matches && !openRow() && openBrief(briefRows[0]);
briefWide.addEventListener("change", keepOneOpen);
// "#project-blazeways" and "#work-lawson" open the matching row
function openFromHash() {
  const row = briefRows.find((r) => location.hash.endsWith("-" + r.getAttribute("aria-controls").slice(6)));
  if (row) openBrief(row);
}
briefRows.forEach((row, i) => {
  row.addEventListener("click", () => {
    const top = row.getBoundingClientRect().top;
    openBrief(row === openRow() && !briefWide.matches ? null : row);
    // closing a detail further up must not move the row that was just tapped
    if (!briefWide.matches) scrollBy({ top: row.getBoundingClientRect().top - top, behavior: "instant" });
    // beside the list, the detail starts at the top
    else if (detailOf(row).getBoundingClientRect().top < 0) scrollTo({ top: 0, behavior: reduceMotion.matches ? "instant" : "smooth" });
  });
  row.addEventListener("keydown", (e) => {
    const next = { ArrowDown: briefRows[i + 1], ArrowUp: briefRows[i - 1] }[e.key];
    if (!next) return;
    e.preventDefault();
    next.focus();
    if (briefWide.matches) openBrief(next);
  });
});
// fetched ahead of the click, so a picture is there when its detail opens
const loadBriefShots = () => document.querySelectorAll(".brief img").forEach((img) => (img.loading = "eager"));
if (isRecruiter()) addEventListener("load", loadBriefShots, { once: true });
addEventListener("hashchange", openFromHash);
openFromHash();
keepOneOpen();

function setRecruiter(on) {
  root.classList.toggle("recruiter", on);
  if (on) {
    loadBriefShots();
    scrollTo({ top: 0, behavior: "instant" });
  }
  store.set("view", on ? "recruiter" : "court");
  syncViewToggles(on);
  if (!on) loadCourt();
  queueHeader();
}
syncViewToggles(isRecruiter());

viewToggles.forEach((el) =>
  el.addEventListener("click", (e) => {
    e.preventDefault();
    const on = !isRecruiter();
    setRecruiter(on);
    if (!on) document.getElementById("court")?.scrollIntoView({ behavior: "smooth" });
  })
);

viewSwitches.forEach((el) =>
  el.addEventListener("click", () => {
    const on = el.dataset.view === "recruiter";
    if (on === isRecruiter()) return;
    setRecruiter(on);
    if (!on) document.getElementById("court")?.scrollIntoView({ behavior: "smooth" });
  })
);

document.querySelectorAll("[data-recruiter-on]").forEach((el) => el.addEventListener("click", (e) => {
    e.preventDefault();
    setRecruiter(true);
    document.getElementById("brief")?.focus({ preventScroll: true });
  }));
document.addEventListener("court:escape", () => {
  setRecruiter(true);
  document.getElementById("brief")?.focus({ preventScroll: true });
});

// ---------- court view: the strip under the court is the menu, and one section shows at a time ----------
const sections = [...document.querySelectorAll(".content > .section")];
const zoneLinks = [...document.querySelectorAll("[data-zone-legend]")];
const projectBtns = [...document.querySelectorAll(".project-picker button")];

function openProject(id) {
  projectBtns.forEach((b) => {
    const on = b.getAttribute("aria-controls") === id;
    b.setAttribute("aria-pressed", String(on));
    document.getElementById(b.getAttribute("aria-controls")).classList.toggle("is-open", on);
  });
}

// Shows the section that holds el. False when el is not in one, such as the footer.
function openSection(el) {
  const section = el?.closest?.(".content > .section");
  if (!section) return false;
  const id = section.id === "faq" ? "about" : section.id; // the quick answers share the About tab
  sections.forEach((s) => s.classList.toggle("is-open", s.id === id || (s.id === "faq" && id === "about")));
  zoneLinks.forEach((a) => {
    if (a.getAttribute("href") !== `#${id}`) return a.removeAttribute("aria-current");
    a.setAttribute("aria-current", "true");
    // on phones the strip scrolls sideways: keep the current name in view
    const strip = a.closest(".zone-legend");
    const box = a.getBoundingClientRect();
    strip.scrollBy({ left: box.left - (strip.clientWidth - box.width) / 2, behavior: "instant" });
  });
  const project = el.closest(".project");
  if (project) openProject(project.id);
  return true;
}
const hashTarget = (hash) => (hash.length > 1 ? document.getElementById(decodeURIComponent(hash.slice(1))) : null);

if (sections.length && zoneLinks.length) {
  root.classList.add("tabs");
  // with only one section showing there is room for the job details, and the courses, so wide screens start with them open
  if (matchMedia("(min-width: 1001px)").matches) document.querySelectorAll("#work .more, #school .more").forEach((d) => (d.open = true));
  openProject(projectBtns[0]?.getAttribute("aria-controls"));
  openSection(sections[0]);
  // links anywhere on the page: open the section first, so the browser has something to scroll to
  document.addEventListener(
    "click",
    (e) => {
      const a = e.target.closest?.('a[href^="#"]');
      if (a) openSection(hashTarget(a.getAttribute("href")));
    },
    true
  );
  document.addEventListener("section:open", (e) => openSection(e.detail));
  addEventListener("hashchange", () => openSection(hashTarget(location.hash)));
  const linked = hashTarget(location.hash);
  if (openSection(linked) && !isRecruiter()) linked.scrollIntoView({ behavior: "instant" });

  // the menu sits right above the section, so picking from it changes the section without moving the page
  zoneLinks.forEach((a) =>
    a.addEventListener("click", (e) => {
      if (!a.hasAttribute("aria-current")) return; // Contact goes to the footer
      const strip = a.closest(".zone-legend");
      if (strip.getBoundingClientRect().bottom > innerHeight * 0.6) return;
      e.preventDefault();
      history.replaceState(null, "", a.getAttribute("href"));
    })
  );
  projectBtns.forEach((b) => b.addEventListener("click", () => openProject(b.getAttribute("aria-controls"))));
}

// ---------- project pictures, full size: one at a time, with the rest of the project's a step away ----------
const viewer = document.querySelector(".viewer");
let openPicture;
if (viewer?.showModal) {
  const [img, name, text, count] = ["img", "strong", "span", ".viewer-count"].map((s) => viewer.querySelector(`figure ${s}`));
  let cards = [];
  let at = 0;
  const show = (i) => {
    at = (i + cards.length) % cards.length;
    const card = cards[at];
    const small = card.querySelector("img");
    [img.width, img.height] = card.dataset.size.split(" ");
    img.style.setProperty("--ratio", img.width / img.height);
    img.style.backgroundImage = `url("${small.currentSrc || small.src}")`; // stands in until the full picture is here
    img.src = card.href;
    img.alt = small.alt;
    name.textContent = card.querySelector(".pic-name").textContent;
    text.textContent = card.querySelector(".pic-text").textContent;
    count.textContent = `${at + 1} of ${cards.length}`;
  };
  openPicture = (list, i) => {
    cards = list;
    show(i);
    viewer.showModal();
  };
  viewer.addEventListener("click", (e) => {
    if (e.target.closest(".viewer-prev")) show(at - 1);
    else if (e.target.closest(".viewer-next")) show(at + 1);
    else if (!e.target.closest("figure > *")) viewer.close();
  });
  viewer.addEventListener("keydown", (e) => {
    e.stopPropagation(); // the court listens for keys too
    const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (by) show(at + by);
  });
  viewer.addEventListener("wheel", (e) => e.ctrlKey || e.preventDefault(), { passive: false });
  let from = null;
  viewer.addEventListener("touchstart", (e) => (from = e.touches.length === 1 ? e.touches[0].clientX : null), { passive: true });
  viewer.addEventListener("touchend", (e) => {
    const by = from === null ? 0 : e.changedTouches[0].clientX - from;
    if (Math.abs(by) > 48) show(at - Math.sign(by));
  });
}

// ---------- project demos: a silent recording that plays while it's on screen; the picture cards are its chapters ----------
const stages = document.querySelectorAll(".demo");
if (stages.length && "IntersectionObserver" in window) {
  // the visitor's settings decide whether a demo starts by itself; the play button always works
  const startsAlone = () => !reduceMotion.matches && !navigator.connection?.saveData;
  const seen = new IntersectionObserver((entries) => entries.forEach((e) => e.target.demo.onScreen(e.isIntersecting)), { threshold: 0.45 });
  stages.forEach((stage) => {
    const video = stage.querySelector("video");
    const playBtn = stage.querySelector(".demo-play");
    const cards = [...stage.nextElementSibling.querySelectorAll(".pic")];
    const strip = cards[0].closest("ul");
    const marks = stage.dataset.marks.split(" ").map(Number);
    const sides = ["prev", "next"].map((s) => stage.querySelector(`.is-${s}`));
    let at = -1;
    let paused = false; // by the visitor
    let frame = 0;
    const load = () => video.src || (video.src = stage.dataset.video);
    const play = () => {
      load();
      video.play().catch(() => {}); // blocked: the still picture and the play button stay
    };
    const paint = () => {
      const t = video.currentTime;
      const i = Math.max(0, marks.findLastIndex((m) => t >= m - 0.01));
      if (i !== at) {
        at = i;
        cards.forEach((c, k) => (k === i ? c.setAttribute("aria-current", "true") : c.removeAttribute("aria-current")));
        if (sides[0]) {
          const small = (k) => cards[(k + cards.length) % cards.length].querySelector("img").src;
          sides[0].src = small(i - 1);
          sides[1].src = small(i + 1);
        }
        // on phones the cards scroll sideways: follow along, unless they're being swiped
        if (strip.scrollWidth > strip.clientWidth + 4 && !strip.matches(":active")) {
          strip.scrollTo({ left: cards[i].offsetLeft - cards[0].offsetLeft, behavior: reduceMotion.matches ? "instant" : "smooth" });
        }
      }
      const end = marks[i + 1] ?? video.duration;
      cards[i].style.setProperty("--p", end > marks[i] ? Math.min(1, (t - marks[i]) / (end - marks[i])) : 0);
    };
    const loop = () => {
      paint();
      frame = requestAnimationFrame(loop);
    };
    const sync = () => {
      const on = !video.paused;
      stage.classList.toggle("is-playing", on);
      playBtn.setAttribute("aria-label", on ? "Pause demo" : "Play demo");
      cancelAnimationFrame(frame);
      if (on) loop();
    };
    video.addEventListener("play", sync);
    video.addEventListener("pause", sync);
    video.addEventListener("seeked", paint);
    video.addEventListener("loadeddata", () => stage.classList.add("is-ready"), { once: true });
    const toggle = () => {
      paused = !video.paused;
      if (paused) video.pause();
      else play();
    };
    playBtn.addEventListener("click", toggle);
    stage.querySelector(".demo-screen").addEventListener("click", toggle);
    stage.querySelector(".demo-open").addEventListener("click", () => {
      video.pause();
      openPicture?.(cards, Math.max(at, 0));
    });
    viewer?.addEventListener("close", () => stage.demo.onScreen(stage.checkVisibility() && stage.demo.visible));
    cards.forEach((card, i) =>
      card.addEventListener("click", (e) => {
        if (e.ctrlKey || e.metaKey || e.shiftKey) return; // opens the picture in a new tab as usual
        e.preventDefault();
        load();
        paused = false;
        const go = () => (video.currentTime = marks[i] + 0.01);
        if (video.readyState) go();
        else video.addEventListener("loadedmetadata", go, { once: true });
        play();
        stage.scrollIntoView({ block: "nearest", behavior: reduceMotion.matches ? "instant" : "smooth" });
      })
    );
    stage.demo = {
      visible: false,
      onScreen(on) {
        this.visible = on;
        if (!on) video.pause();
        else if (!paused && startsAlone()) play();
      },
    };
    seen.observe(stage);
  });
}

// ---------- court (lazy, isolated): WebGL court → CSS-3D court → flat SVG ----------
let courtPromise;
function loadCourt() {
  courtPromise ??= import("./court3d.js")
    .then((m) => m.initCourt3d())
    .catch((err) => {
      console.warn("court: WebGL court unavailable, using the CSS court", err);
      return null;
    })
    .then((court) => court ?? import("./court.js").then((m) => m.initCourt()))
    .catch((err) => {
      console.warn("court: staying on the flat SVG court", err);
      return null;
    });
  return courtPromise;
}

document.querySelectorAll("[data-tipoff]").forEach((el) =>
  el.addEventListener("click", (e) => {
    e.preventDefault();
    if (isRecruiter()) setRecruiter(false);
    loadCourt().then((court) => court?.tipOff());
    if (document.querySelector(".court-band.is-webgl")) return;
    const target = document.querySelector(".court-stage") ?? document.getElementById("court");
    target?.scrollIntoView({ behavior: reduceMotion.matches ? "auto" : "smooth", block: "center" });
  })
);

const band = document.getElementById("court");
if (band && "IntersectionObserver" in window) {
  const io = new IntersectionObserver(
    (entries) => {
      if (!entries.some((e) => e.isIntersecting) || isRecruiter()) return;
      io.disconnect();
      // building the arena is main-thread work, so let the portrait finish first unless the visitor is already moving
      const moving = new Promise((r) => addEventListener("scroll", r, { once: true, passive: true }));
      const cap = new Promise((r) => setTimeout(r, 2500));
      const visible = scrollY > 0 || band.getBoundingClientRect().top < innerHeight * 0.75;
      (visible ? Promise.resolve() : Promise.race([heroSettled, moving, cap])).then(() => isRecruiter() || loadCourt());
    },
    { rootMargin: "600px 0px" }
  );
  io.observe(band);
}

// ---------- pickup game (lazy): grey isometric pixel court behind the footer CTA ----------
const pickup = document.querySelector(".footer-court");
if (pickup && "IntersectionObserver" in window) {
  const io = new IntersectionObserver(
    (entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      io.disconnect();
      import("./pickup.js")
        .then((m) => m.initPickup(pickup, { target: pickup.closest(".site-footer") }))
        .catch((err) => console.warn("pickup: canvas unavailable", err));
    },
    { rootMargin: "400px 0px" }
  );
  io.observe(pickup);
}

// ---------- copy email ----------
document.querySelectorAll(".copy-email").forEach((btn) => {
  const status = btn.querySelector(".copy-status");
  const label = status.textContent;
  status.setAttribute("aria-live", "polite");
  btn.addEventListener("click", async () => {
    const email = btn.dataset.email;
    try {
      await navigator.clipboard.writeText(email);
      status.textContent = "Copied";
      btn.title = "Copied";
      btn.classList.add("is-copied");
    } catch {
      status.textContent = email;
      btn.title = email;
    }
    setTimeout(() => {
      status.textContent = label;
      btn.title = label;
      btn.classList.remove("is-copied");
    }, 1800);
  });
});

// ---------- footer CTA: the arrow pulls "real" apart as the pointer (or, on touch, the scroll) closes in ----------
const pullLine = document.querySelector(".cta-pull");
if (pullLine) {
  const parts = [...pullLine.querySelectorAll(".cta-ch"), pullLine.querySelector(".cta-arrow")];
  const GAP = 0.2; // em opened between neighbouring letters at full pull
  const LEAD = 0.35; // extra em the arrow runs ahead
  const reach = parts.map((_, i) => i * GAP + (i === parts.length - 1 ? LEAD : 0));
  const cur = parts.map(() => 0);
  const fine = matchMedia("(hover: hover) and (pointer: fine)");
  const smooth = (t) => t * t * (3 - 2 * t);
  let target = 0;
  let frame = 0;
  let last = 0;
  let near = false;
  let pointer = null;

  // the arrow reacts fastest and each letter further back lags more, so the word stretches like it's being dragged
  function step(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    let moving = false;
    parts.forEach((el, i) => {
      cur[i] += (target - cur[i]) * (1 - Math.exp(-(5 + i * 3) * dt));
      if (Math.abs(target - cur[i]) < 0.001) cur[i] = target;
      else moving = true;
      el.style.translate = `${(cur[i] * reach[i]).toFixed(4)}em 0`;
    });
    frame = moving ? requestAnimationFrame(step) : 0;
  }
  function pullTo(t) {
    target = t;
    if (frame) return;
    last = performance.now();
    frame = requestAnimationFrame(step);
  }
  function measure() {
    if (!near) return;
    const r = pullLine.getBoundingClientRect();
    if (fine.matches) {
      if (!pointer) return pullTo(0);
      const dx = Math.max(r.left - pointer.x, 0, pointer.x - r.right);
      const dy = Math.max(r.top - pointer.y, 0, pointer.y - r.bottom);
      pullTo(smooth(1 - Math.min(1, Math.hypot(dx, dy) / (r.height * 2.5))));
    } else {
      pullTo(smooth(Math.min(1, Math.max(0, (innerHeight - r.bottom) / (innerHeight * 0.4)))));
    }
  }

  addEventListener(
    "pointermove",
    (e) => {
      if (e.pointerType !== "mouse" && e.pointerType !== "pen") return;
      pointer = { x: e.clientX, y: e.clientY };
      measure();
    },
    { passive: true }
  );
  document.addEventListener("pointerout", (e) => {
    if (e.relatedTarget) return;
    pointer = null;
    measure();
  });
  addEventListener("scroll", measure, { passive: true });
  new IntersectionObserver(([e]) => {
    near = e.isIntersecting;
    if (!near) pullTo(0);
    else measure();
  }).observe(pullLine);
}

// ---------- timeline: the panel pins and steps through one entry per slice of scroll ----------
const tl = document.querySelector(".tl");
if (tl) {
  const stage = tl.querySelector(".tl-stage");
  const items = [...tl.querySelectorAll(".tl-item")];
  const dots = [...tl.querySelectorAll(".tl-step")];
  const dotRow = tl.querySelector(".tl-steps");
  const n = items.length;
  const clamp01 = (v) => Math.min(1, Math.max(0, v));
  let active = -1;
  let queued = false;

  // run = how far the page scrolls while the stage is pinned
  const geometry = () => {
    const top = tl.getBoundingClientRect().top + scrollY - (header?.offsetHeight ?? 0);
    return { top, run: Math.max(1, tl.offsetHeight - stage.offsetHeight) };
  };

  function show(i) {
    if (i === active) return;
    active = i;
    items.forEach((el, j) => {
      el.classList.toggle("is-active", j === i);
      el.classList.toggle("is-past", j < i);
    });
    dots.forEach((el, j) => {
      el.classList.toggle("is-active", j === i);
      el.classList.toggle("is-past", j < i);
      if (j === i) el.setAttribute("aria-current", "step");
      else el.removeAttribute("aria-current");
    });
    const dot = dots[i];
    if (dot && dotRow.scrollWidth > dotRow.clientWidth) {
      const left = dot.offsetLeft - (dotRow.clientWidth - dot.offsetWidth) / 2;
      dotRow.scrollTo({ left, behavior: reduceMotion.matches ? "instant" : "smooth" });
    }
  }

  function update() {
    queued = false;
    if (!tl.offsetHeight) return; // its section is not open
    const { top, run } = geometry();
    const p = clamp01((scrollY - top) / run);
    tl.style.setProperty("--fill", n > 1 ? clamp01((p * n - 0.5) / (n - 1)).toFixed(4) : "1");
    show(Math.min(n - 1, Math.floor(p * n)));
  }
  const queue = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(update);
  };

  function jumpTo(i, behavior) {
    const { top, run } = geometry();
    scrollTo({ top: top + ((i + 0.5) / n) * run, behavior });
  }

  dots.forEach((el, i) => el.addEventListener("click", () => jumpTo(i, reduceMotion.matches ? "instant" : "smooth")));
  // tabbing onto an entry's link brings that entry up
  items.forEach((el, i) =>
    el.addEventListener("focusin", () => {
      if (i !== active && !isRecruiter()) jumpTo(i, "instant");
    })
  );

  tl.classList.add("is-live");
  show(0);
  addEventListener("scroll", queue, { passive: true });
  addEventListener("resize", queue);
  new ResizeObserver(queue).observe(tl); // it has no size until its section is opened
  update();
}

// ---------- print: open collapsed details, show everything ----------
let opened = [];
addEventListener("beforeprint", () => {
  opened = [...document.querySelectorAll("details:not([open])")];
  opened.forEach((d) => (d.open = true));
  reveals.forEach((el) => el.classList.add("is-in"));
});
addEventListener("afterprint", () => opened.forEach((d) => (d.open = false)));
