// Court enhancement. The court is already a working, flat SVG of links in the HTML;
// this module only upgrades it (CSS-3D diorama on desktop, rotated SVG on phones).
// If anything here throws, main.js catches it and the flat court stays.

const OX = 60;
const OY = 140;
const HOME = { tilt: 56, az: 0, zoom: 1, fx: 530, fy: 390 };
const ZOOM = { center: 1.35, paint: 1.55, arc: 1.3, sideline: 1.2, bench: 1.35, hoop: 1.55, corner: 1.55, shot: 1.6 };
const RIM = { left: "938em", top: "390em" };

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export function initCourt() {
  const stage = document.querySelector(".court-stage");
  if (!stage) return null;
  if (stage.dataset.ready) return stage._court;

  try {
    const court = setup(stage);
    stage.dataset.ready = "1";
    stage._court = court;
    return court;
  } catch (err) {
    stage.dataset.mode = "auto";
    stage.removeAttribute("style");
    throw err;
  }
}

function setup(stage) {
  const band = stage.closest(".court-band");
  const plane = stage.querySelector(".court-plane");
  const resetBtn = band.querySelector(".reset-view");
  const ballLift = plane.querySelector(".ball-lift");
  const ballAnchor = plane.querySelector(".ball-anchor");
  const shadow = plane.querySelector(".ball-shadow");
  const rim = plane.querySelector(".rim-target");
  const zoneLinks = [...stage.querySelectorAll("a.zone")];
  const chips = [...plane.querySelectorAll("[data-chip]")];
  const legend = [...band.querySelectorAll("[data-zone-legend]")];
  const mainZone = (id) => zoneLinks.find((a) => a.dataset.zone === id && !a.dataset.shot);
  const keyToZone = Object.fromEntries(legend.map((a) => [a.querySelector("kbd").textContent.trim(), a.dataset.zoneLegend]));

  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  const narrow = matchMedia("(max-width: 760px)");
  const forced = new URLSearchParams(location.search).get("court");

  let mode = "flat";
  let cam = { ...HOME };
  let revealed = false;
  let revealAnim = null;

  const supports3d = () =>
    CSS.supports("transform-style", "preserve-3d") && CSS.supports("width", "1cqw") && CSS.supports("color", "color-mix(in srgb, red, blue)");

  function pickMode() {
    if (forced === "flat" || forced === "portrait" || forced === "3d") return forced;
    if (narrow.matches) return "portrait";
    return supports3d() ? "3d" : "flat";
  }

  function apply() {
    const s = stage.style;
    s.setProperty("--tilt", `${cam.tilt}deg`);
    s.setProperty("--az", `${cam.az}deg`);
    s.setProperty("--zoom", cam.zoom);
    s.setProperty("--fx", cam.fx);
    s.setProperty("--fy", cam.fy);
  }

  function setMode(next) {
    mode = next;
    stage.classList.add("no-anim");
    requestAnimationFrame(() => requestAnimationFrame(() => stage.classList.remove("no-anim")));
    stage.dataset.mode = next;
    band.classList.toggle("is-3d", next === "3d");
    resetBtn.hidden = next !== "3d";
    stage.removeAttribute("style");
    if (next === "3d") {
      apply();
      if (reduce.matches) revealed = true;
      if (!revealed) plane.classList.add("is-pre");
    } else {
      plane.classList.remove("is-pre", "is-revealing");
    }
  }

  // ---------- reveal (tip-off) ----------
  function reveal() {
    if (revealed) return;
    revealed = true;
    if (mode !== "3d") return;
    plane.getBoundingClientRect();
    stage.classList.remove("no-anim");
    plane.classList.add("is-revealing");
    plane.getBoundingClientRect();
    plane.classList.remove("is-pre");
    revealAnim = ballLift.animate(
      [
        { transform: "translateZ(260em)", easing: "ease-in" },
        { transform: "translateZ(0em)", offset: 0.5, easing: "ease-out" },
        { transform: "translateZ(70em)", offset: 0.72, easing: "ease-in" },
        { transform: "translateZ(0em)" },
      ],
      { duration: 1000, delay: 150, fill: "backwards" }
    );
    revealAnim.finished.then(endReveal, endReveal);
    addEventListener("pointerdown", skipReveal, { once: true, capture: true });
    addEventListener("keydown", skipReveal, { once: true, capture: true });
  }

  function endReveal() {
    plane.classList.remove("is-revealing");
    revealAnim = null;
    removeEventListener("pointerdown", skipReveal, { capture: true });
    removeEventListener("keydown", skipReveal, { capture: true });
  }

  function skipReveal() {
    if (!revealAnim) return;
    stage.classList.add("no-anim");
    revealAnim.finish();
    endReveal();
    requestAnimationFrame(() => requestAnimationFrame(() => stage.classList.remove("no-anim")));
  }

  function bounce() {
    if (mode !== "3d" || reduce.matches) return;
    ballLift.animate(
      [
        { transform: "translateZ(0em)", easing: "ease-out" },
        { transform: "translateZ(90em)", easing: "ease-in" },
        { transform: "translateZ(0em)" },
      ],
      { duration: 600 }
    );
  }

  const io = new IntersectionObserver(
    (entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        io.disconnect();
        reveal();
      }
    },
    { threshold: 0.35 }
  );

  // ---------- hover / active ----------
  function zoneOf(el) {
    const a = el.closest?.("a.zone");
    if (a) return { id: a.dataset.zone, shot: a.dataset.shot || null, link: a };
    const p = el.closest?.("[data-proxy]");
    if (p) return { id: p.dataset.proxy, shot: null, link: mainZone(p.dataset.proxy) };
    return null;
  }

  function setHot(z) {
    stage.dataset.hot = z?.id ?? "";
    for (const c of chips) {
      const id = c.dataset.chip;
      c.classList.toggle("is-hot", !!z && (z.shot ? id === `shot-${z.shot}` : id === z.id));
    }
    for (const a of zoneLinks) a.classList.toggle("is-hot", !!z && a === z.link);
  }

  function setActive(z) {
    for (const a of zoneLinks) a.classList.toggle("is-active", a.dataset.zone === z.id && (!a.dataset.shot || a.dataset.shot === z.shot));
    for (const c of chips) c.classList.toggle("is-active", c.dataset.chip === z.id);
    for (const a of legend) a.classList.toggle("is-active", a.dataset.zoneLegend === z.id);
  }

  stage.addEventListener("pointerover", (e) => setHot(zoneOf(e.target)));
  stage.addEventListener("pointerleave", () => setHot(null));
  stage.addEventListener("focusin", (e) => setHot(zoneOf(e.target)));
  stage.addEventListener("focusout", () => setHot(null));

  // ---------- camera ----------
  function focusFor(z) {
    if (z.shot) {
      const ring = z.link.querySelector(".shot-ring");
      return { fx: +ring.getAttribute("cx") + OX, fy: +ring.getAttribute("cy") + OY, zoom: ZOOM.shot };
    }
    const bb = z.link.querySelector(".zone-shape").getBBox();
    return { fx: bb.x + bb.width / 2 + OX, fy: bb.y + bb.height / 2 + OY, zoom: ZOOM[z.id] ?? 1.3 };
  }

  function moveCamera(z) {
    cam = { ...cam, ...focusFor(z), tilt: Math.min(cam.tilt, 52) };
    apply();
  }

  function resetCamera() {
    cam = { ...HOME };
    apply();
    for (const el of [...zoneLinks, ...chips, ...legend]) el.classList.remove("is-active");
  }

  async function shoot() {
    const timing = { duration: 420, fill: "forwards" };
    const from = { left: ballAnchor.style.left, top: ballAnchor.style.top };
    const travel = [from, { ...RIM, offset: 0.75 }, RIM];
    const moves = [
      ballAnchor.animate(travel, { ...timing, easing: "cubic-bezier(.3,.1,.6,1)" }),
      shadow.animate(travel, { ...timing, easing: "cubic-bezier(.3,.1,.6,1)" }),
      ballLift.animate(
        [
          { transform: "translateZ(0em)", easing: "ease-out" },
          { transform: "translateZ(230em)", offset: 0.55, easing: "ease-in" },
          { transform: "translateZ(100em)", offset: 0.82 },
          { transform: "translateZ(30em)" },
        ],
        timing
      ),
    ];
    await moves[2].finished;
    rim?.classList.add("is-swish");
    setTimeout(() => rim?.classList.remove("is-swish"), 220);
    setTimeout(() => moves.forEach((m) => m.cancel()), 1600);
  }

  function jump(target) {
    const el = document.querySelector(target);
    if (!el) return;
    history.pushState(null, "", target);
    const details = el.matches("li") ? el.querySelector("details") : null;
    if (details) details.open = true;
    el.scrollIntoView({ behavior: reduce.matches ? "auto" : "smooth", block: "start" });
    let f = el.querySelector("h2[tabindex], summary");
    if (!f) {
      el.setAttribute("tabindex", "-1");
      f = el;
    }
    f.focus({ preventScroll: true });
  }

  let busy = false;
  async function go(z) {
    if (!z?.link || busy) return;
    busy = true;
    const target = z.link.getAttribute("href");
    setActive(z);
    try {
      if (mode === "3d" && !reduce.matches) {
        skipReveal();
        moveCamera(z);
        await (z.id === "hoop" ? Promise.all([shoot(), wait(620)]) : wait(620));
      }
      jump(target);
    } finally {
      busy = false;
    }
  }

  // ---------- input ----------
  let drag = null;
  let suppressClick = false;

  stage.addEventListener("pointerdown", (e) => {
    if (mode !== "3d" || e.button !== 0) return;
    drag = { x: e.clientX, y: e.clientY, az: cam.az, tilt: cam.tilt, moved: false, id: e.pointerId };
  });

  stage.addEventListener("pointermove", (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    if (!drag.moved) {
      if (Math.hypot(dx, dy) < 6) return;
      drag.moved = true;
      try {
        stage.setPointerCapture(drag.id);
      } catch {}
      stage.classList.add("is-dragging");
    }
    cam.az = clamp(drag.az + dx * 0.08, -20, 20);
    cam.tilt = clamp(drag.tilt - dy * 0.08, 38, 66);
    apply();
  });

  const endDrag = () => {
    if (!drag) return;
    if (drag.moved) {
      suppressClick = true;
      setTimeout(() => (suppressClick = false), 0);
    }
    stage.classList.remove("is-dragging");
    drag = null;
  };
  stage.addEventListener("pointerup", endDrag);
  stage.addEventListener("pointercancel", endDrag);

  stage.addEventListener("click", (e) => {
    if (suppressClick) {
      e.preventDefault();
      e.stopPropagation();
      suppressClick = false;
      return;
    }
    const z = zoneOf(e.target);
    if (!z) return;
    e.preventDefault();
    go(z);
  });

  for (const a of legend) {
    a.addEventListener("click", (e) => {
      e.preventDefault();
      go({ id: a.dataset.zoneLegend, shot: null, link: mainZone(a.dataset.zoneLegend) });
    });
  }

  band.addEventListener("keydown", (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === "Escape") {
      document.dispatchEvent(new CustomEvent("court:escape"));
      return;
    }
    const id = keyToZone[e.key];
    if (!id) return;
    e.preventDefault();
    const link = mainZone(id);
    link.focus({ preventScroll: true });
    go({ id, shot: null, link });
  });

  resetBtn.addEventListener("click", resetCamera);

  const remode = () => setMode(pickMode());
  narrow.addEventListener("change", remode);
  reduce.addEventListener("change", remode);

  setMode(pickMode());
  io.observe(stage);

  return {
    tipOff() {
      if (revealed) bounce();
      else if (mode === "3d") {
        const r = stage.getBoundingClientRect();
        if (r.top < innerHeight && r.bottom > 0) reveal();
      }
    },
  };
}
