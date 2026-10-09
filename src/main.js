const root = document.documentElement;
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

// ---------- live clock (America/Toronto, no API) ----------
const timeEl = document.querySelector(".clock-time");
if (timeEl) {
  const fmt = new Intl.DateTimeFormat("en-US", { timeZone: timeEl.dataset.tz, hour: "numeric", minute: "2-digit" });
  const tick = () => {
    const now = new Date();
    timeEl.textContent = fmt.format(now);
    timeEl.dateTime = now.toISOString();
  };
  tick();
  setTimeout(() => {
    tick();
    setInterval(tick, 60_000);
  }, 60_000 - (Date.now() % 60_000) + 50);
  document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && tick());
}

// ---------- theme ----------
const themeBtn = document.querySelector(".theme-toggle");
const darkQuery = matchMedia("(prefers-color-scheme: dark)");
const currentTheme = () => root.dataset.theme || (darkQuery.matches ? "dark" : "light");
function syncThemeBtn() {
  if (!themeBtn) return;
  const next = currentTheme() === "dark" ? "light" : "dark";
  themeBtn.setAttribute("aria-label", `Switch to ${next} theme`);
  themeBtn.title = `Switch to ${next} theme`;
}
if (themeBtn) {
  syncThemeBtn();
  themeBtn.addEventListener("click", () => {
    const next = currentTheme() === "dark" ? "light" : "dark";
    root.dataset.theme = next;
    store.set("theme", next);
    syncThemeBtn();
  });
  darkQuery.addEventListener("change", syncThemeBtn);
}

// ---------- typeface (cycle 7 clean and editorial pairings; pick stays in localStorage) ----------
const FONTS = [
  { id: "editorial", label: "Newsreader copy + DM Sans UI + IBM Plex Mono" },
  { id: "dm-sans", label: "DM Sans + IBM Plex Mono" },
  { id: "figtree", label: "Figtree + IBM Plex Mono" },
  { id: "manrope", label: "Manrope + IBM Plex Mono" },
  { id: "inter", label: "Inter + IBM Plex Mono" },
  { id: "plex", label: "IBM Plex Sans + IBM Plex Mono" },
  { id: "jakarta", label: "Plus Jakarta Sans + IBM Plex Mono" },
];
const fontBtn = document.querySelector("[data-font-toggle]");
const fontLabel = document.querySelector("[data-font-label]");
const currentFont = () => FONTS.find((f) => f.id === root.dataset.font) ?? FONTS[0];
function syncFont() {
  const { id, label } = currentFont();
  root.dataset.font = id;
  if (fontLabel) fontLabel.textContent = label;
  if (!fontBtn) return;
  const next = FONTS[(FONTS.findIndex((f) => f.id === id) + 1) % FONTS.length];
  fontBtn.setAttribute("aria-label", `Typeface: ${label}. Switch to ${next.label}`);
  fontBtn.title = `Typeface: ${label}`;
}
if (fontBtn) {
  syncFont();
  fontBtn.addEventListener("click", () => {
    const i = FONTS.findIndex((f) => f.id === currentFont().id);
    const next = FONTS[(i + 1) % FONTS.length];
    root.dataset.font = next.id;
    store.set("font", next.id);
    syncFont();
  });
}

// ---------- recruiter view ----------
const viewToggles = document.querySelectorAll("[data-view-toggle]");
const isRecruiter = () => root.classList.contains("recruiter");

function syncViewToggles(on) {
  viewToggles.forEach((el) => {
    el.setAttribute("role", "button");
    el.setAttribute("aria-pressed", String(on));
    el.textContent = on ? "court view" : "recruiter view";
    el.setAttribute("href", on ? "#court" : "#work");
  });
}

function setRecruiter(on) {
  root.classList.toggle("recruiter", on);
  store.set("view", on ? "recruiter" : "court");
  syncViewToggles(on);
  if (!on) loadCourt();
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

document.querySelectorAll("[data-recruiter-on]").forEach((el) => el.addEventListener("click", () => setRecruiter(true)));
document.addEventListener("court:escape", () => {
  setRecruiter(true);
  viewToggles[0]?.focus();
});

// ---------- court (lazy, isolated; flat SVG stays if it fails) ----------
let courtPromise;
function loadCourt() {
  courtPromise ??= import("./court.js")
    .then((m) => m.initCourt())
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
    document.getElementById("court")?.scrollIntoView({ behavior: "smooth", block: "start" });
  })
);

const band = document.getElementById("court");
if (band && "IntersectionObserver" in window) {
  const io = new IntersectionObserver(
    (entries) => {
      if (entries.some((e) => e.isIntersecting) && !isRecruiter()) {
        io.disconnect();
        loadCourt();
      }
    },
    { rootMargin: "600px 0px" }
  );
  io.observe(band);
}

// ---------- copy email ----------
document.querySelectorAll(".copy-email").forEach((btn) => {
  btn.setAttribute("aria-live", "polite");
  if (btn.disabled) {
    btn.title = "email not added yet";
    return;
  }
  btn.addEventListener("click", async () => {
    const email = btn.dataset.email;
    try {
      await navigator.clipboard.writeText(email);
      btn.textContent = "copied ✓";
    } catch {
      btn.textContent = email;
    }
    setTimeout(() => (btn.textContent = "copy email"), 1800);
  });
});

// ---------- print: open collapsed details ----------
let opened = [];
addEventListener("beforeprint", () => {
  opened = [...document.querySelectorAll("details:not([open])")];
  opened.forEach((d) => (d.open = true));
});
addEventListener("afterprint", () => opened.forEach((d) => (d.open = false)));
