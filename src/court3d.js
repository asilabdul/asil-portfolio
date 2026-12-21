// First-person WebGL court. Turns the court band into a pinned scroll track: scrolling dives the
// camera from the rafters to courtside, then the visitor walks the court in first person.
// Returns null when WebGL is unusable or a CSS-court mode is forced (?court=3d|portrait|flat);
// main.js then falls back to court.js, and the flat SVG court in the HTML stays as the no-JS path.
import * as THREE from "./vendor/three.module.min.js";

// World units are feet. Court is 94 × 50, centred on the origin, length along x.
const EYE = 5.8;
const BALL_R = 0.39;
const RIM = { x: 41.75, y: 10, r: 0.75, tube: 0.045 };
const BOARD = { x: 43, y0: 9.5, y1: 13, z: 3 };
const BOUNDS = { x: 59, z: 43 };
const G = -32;
const DIVE = 0.72; // share of the scroll track spent diving; the rest is free roam while pinned
const START = { x: 0, z: 31, yaw: 0, pitch: -0.03 };
const ACCENT = 0xd9520f;
const LINE = "#fbf6ec";
const SANS = '"Inter Tight", "Inter", system-ui, sans-serif';
const MONO = '"Xanh Mono", ui-monospace, Consolas, monospace';
// 2K-style shot meter: thin at the bottom, curving right into a rounded cap at the top
const METER_PATH = "M13 198C6 140 10 66 28 14C34 0 64 2 59 24C40 68 24 136 17 198Q15 201 13 198Z";

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, v) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function rng(seed) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- zone geometry (x, z) ----------
const arcPts = (cx, cz, r, a0, a1, n = 32) =>
  Array.from({ length: n + 1 }, (_, i) => {
    const a = a0 + ((a1 - a0) * i) / n;
    return [cx + r * Math.cos(a), cz + r * Math.sin(a)];
  });
const rect = (x0, z0, x1, z1) => [
  [x0, z0],
  [x1, z0],
  [x1, z1],
  [x0, z1],
];
const circle = (cx, cz, r) => arcPts(cx, cz, r, 0, Math.PI * 2, 48).slice(0, -1);
const A3 = Math.atan2(22, Math.sqrt(23.75 ** 2 - 22 ** 2));
const PAINT = [[-47, -8], [-28, -8], ...arcPts(-28, 0, 6, -Math.PI / 2, Math.PI / 2), [-28, 8], [-47, 8]];
const ARC = [
  [-47, -22],
  ...arcPts(-RIM.x, 0, 23.75, -A3, A3),
  [-47, 22],
  [-47, 8],
  [-28, 8],
  ...arcPts(-28, 0, 6, Math.PI / 2, -Math.PI / 2),
  [-28, -8],
  [-47, -8],
];

const LAYOUT = {
  center: { poly: circle(0, 0, 7.2), stand: [0, 5], look: [0, 6, -40], tag: [0, 3, 0] },
  paint: { poly: PAINT, stand: [-29, 4], look: [-RIM.x, 9, 0], tag: [-36, 7.5, -5] },
  arc: { poly: ARC, stand: [-21, 10], look: [-RIM.x, 7, 0], tag: [-22, 9, -13] },
  hoop: { poly: rect(36, -7, 50, 7), stand: [35.5, 5], look: [RIM.x, 10.4, 0], tag: [RIM.x, 15.4, 0] },
  corner: { poly: rect(32, 14, 47, 25), stand: [37, 17], look: [52, 2.5, 21], tag: [40, 5.5, 20.5] },
  bench: { poly: rect(-21, -34, 21, -26.5), stand: [0, -27.4], look: [0, 3.5, -40], tag: [0, 6.8, -31] },
  sideline: { poly: rect(-46, 35, 46, 42.5), stand: [-34, 36], look: [12, 4.4, 38.5], tag: [0, 7.4, 38.5] },
};
const SHOT_SPOTS = [
  [-17, 0],
  [-25.53, -18.19],
  [-25.53, 18.19],
];
const SHOT_R = 2.6;

function inPoly(x, z, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i];
    const [xj, zj] = poly[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

// ---------- 2D canvas helpers ----------
function makeCanvas(w, h) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return [c, c.getContext("2d")];
}

function wrapLines(g, text, maxW, maxLines) {
  const words = String(text).split(/\s+/);
  const lines = [];
  let line = "";
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (g.measureText(next).width > maxW && line) {
      lines.push(line);
      line = w;
    } else line = next;
  }
  if (line) lines.push(line);
  if (lines.length > maxLines) {
    lines.length = maxLines;
    let last = lines[maxLines - 1];
    while (g.measureText(`${last}…`).width > maxW && last.includes(" ")) last = last.slice(0, last.lastIndexOf(" "));
    lines[maxLines - 1] = `${last}…`;
  }
  return lines;
}

function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.roundRect ? g.roundRect(x, y, w, h, r) : g.rect(x, y, w, h);
}

// The court's canvases need these faces; painting before they arrive means painting (and uploading) everything twice.
const CANVAS_FONTS = [`600 40px ${SANS}`, `800 40px ${SANS}`, `900 40px ${SANS}`, `500 40px ${MONO}`, `600 40px ${MONO}`, `700 40px ${MONO}`];
async function loadFonts(text) {
  if (!document.fonts?.load) return false;
  const sheet = document.querySelector('link[rel="stylesheet"][href*="fonts.googleapis"][media="print"]');
  if (sheet) await new Promise((r) => ["load", "error"].forEach((t) => sheet.addEventListener(t, r, { once: true })));
  const faces = await Promise.all(CANVAS_FONTS.map((f) => document.fonts.load(f, text)));
  return faces.every((f) => f.length);
}

export async function initCourt3d() {
  const band = document.getElementById("court");
  const dataEl = document.getElementById("court-data");
  if (!band || !dataEl) return null;
  if (band._court3d) return band._court3d;
  const forced = new URLSearchParams(location.search).get("court");
  if (forced && forced !== "webgl") return null;

  const fontsReady = await Promise.race([loadFonts(`${dataEl.textContent}${dataEl.textContent.toUpperCase()}0123456789:%★●…`).catch(() => false), wait(1500).then(() => false)]);

  let renderer;
  try {
    // MSAA only pays off on 1x screens; on HiDPI the extra pixels already smooth the edges
    renderer = new THREE.WebGLRenderer({ antialias: (devicePixelRatio || 1) < 1.25, powerPreference: "high-performance" });
  } catch {
    return null;
  }
  try {
    band._court3d = build(band, JSON.parse(dataEl.textContent), renderer, fontsReady);
    return band._court3d;
  } catch (err) {
    renderer.dispose();
    throw err;
  }
}

function build(band, D, renderer, fontsReady) {
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const coarse = matchMedia("(pointer: coarse)").matches;
  const small = coarse || Math.min(screen.width, screen.height) < 700;
  const zonesById = Object.fromEntries(D.zones.map((z) => [z.id, z]));
  const projectsById = Object.fromEntries(D.projects.map((p) => [p.id, p]));
  const shotIds = D.shots.filter((id) => projectsById[id]).slice(0, SHOT_SPOTS.length);
  const redraws = [];
  const textures = [];
  const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

  // ---------- renderer / scene ----------
  const dprCap = small ? 1.25 : 1.5;
  let dpr = Math.min(devicePixelRatio || 1, dprCap);
  renderer.setPixelRatio(dpr);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.92;
  renderer.shadowMap.enabled = !small;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  const maxAniso = renderer.capabilities.getMaxAnisotropy();

  const BG = 0x050505;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(BG);
  scene.fog = new THREE.Fog(BG, 90, 260);
  const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.2, 700);
  camera.rotation.order = "YXZ";

  const texOf = (c) => {
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = maxAniso;
    return t;
  };
  // A canvas texture that redraws itself once web fonts arrive.
  const drawn = (w, h, draw) => {
    const [c, g] = makeCanvas(w, h);
    const t = texOf(c);
    const run = () => {
      g.clearRect(0, 0, w, h);
      draw(g, w, h);
      t.needsUpdate = true;
    };
    run();
    redraws.push(run);
    textures.push(t);
    t.redraw = run;
    return t;
  };

  // Unlit materials that should stay dark until the arena lights come up.
  const dimmable = [];
  const dim = (mat) => {
    dimmable.push({ mat, base: mat.color.clone() });
    return mat;
  };

  const pickables = [];
  const pick = (obj, info) => {
    obj.userData.pick = info;
    pickables.push(obj);
    return obj;
  };

  // ---------- environment (specular highlights for the floor and glass) ----------
  {
    const pm = new THREE.PMREMGenerator(renderer);
    const env = new THREE.Scene();
    env.background = new THREE.Color(0x040404);
    const hot = new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.95, 0.88).multiplyScalar(12), side: THREE.DoubleSide });
    for (const x of [-30, 0, 30])
      for (const z of [-14, 14]) {
        const m = new THREE.Mesh(new THREE.PlaneGeometry(9, 14), hot);
        m.position.set(x, 60, z);
        m.rotation.x = Math.PI / 2;
        env.add(m);
      }
    const glow = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.9, 0.35, 0.1).multiplyScalar(0.6), side: THREE.DoubleSide });
    for (const s of [-1, 1]) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(120, 3), glow);
      m.position.set(0, 2, s * 47);
      env.add(m);
    }
    scene.environment = pm.fromScene(env, 0.03).texture;
    pm.dispose();
  }

  // ---------- floor ----------
  const FW = 116;
  const FD = 88;
  const floorTex = drawn(small ? 2048 : 4096, Math.round(((small ? 2048 : 4096) * FD) / FW), (g, W, H) => {
    const k = W / FW;
    const X = (x) => (x + FW / 2) * k;
    const Z = (z) => (z + FD / 2) * k;
    const r = rng(7);
    const planks = (x0, z0, x1, z1, hue, sat, light) => {
      g.save();
      g.beginPath();
      g.rect(X(x0), Z(z0), (x1 - x0) * k, (z1 - z0) * k);
      g.clip();
      const pw = 0.25 * k;
      for (let y = Z(z0); y < Z(z1); y += pw) {
        let x = X(x0) - r() * 8 * k;
        while (x < X(x1)) {
          const len = (3 + r() * 9) * k;
          g.fillStyle = `hsl(${hue + (r() - 0.5) * 5} ${sat}% ${light + (r() - 0.5) * 7}%)`;
          g.fillRect(x, y, len, pw + 0.5);
          g.fillStyle = "rgba(40,20,5,0.25)";
          g.fillRect(x, y, Math.max(1, k * 0.03), pw);
          x += len;
        }
        g.fillStyle = "rgba(40,20,5,0.14)";
        g.fillRect(X(x0), y, (x1 - x0) * k, Math.max(1, k * 0.02));
      }
      g.globalAlpha = 0.06;
      g.fillStyle = "#2a1404";
      for (let i = 0; i < (x1 - x0) * (z1 - z0) * 0.6; i++) {
        g.fillRect(X(x0 + r() * (x1 - x0)), Z(z0 + r() * (z1 - z0)), (0.6 + r() * 2.5) * k, Math.max(1, k * 0.015));
      }
      g.restore();
    };
    planks(-FW / 2, -FD / 2, FW / 2, FD / 2, 24, 42, 27);
    planks(-47, -25, 47, 25, 31, 56, 58);

    const paint = "rgba(198, 70, 14, 0.82)";
    g.fillStyle = paint;
    g.fillRect(X(-47), Z(-8), 19 * k, 16 * k);
    g.fillRect(X(28), Z(-8), 19 * k, 16 * k);
    g.fillStyle = "rgba(198, 70, 14, 0.45)";
    g.beginPath();
    g.arc(X(0), Z(0), 6 * k, 0, Math.PI * 2);
    g.fill();

    g.strokeStyle = LINE;
    g.lineWidth = 0.17 * k;
    const arcLine = (cx, cz, rad, a0, a1, dash) => {
      g.setLineDash(dash ? [0.9 * k, 0.75 * k] : []);
      g.beginPath();
      g.arc(X(cx), Z(cz), rad * k, a0, a1);
      g.stroke();
      g.setLineDash([]);
    };
    g.strokeRect(X(-47), Z(-25), 94 * k, 50 * k);
    g.beginPath();
    g.moveTo(X(0), Z(-25));
    g.lineTo(X(0), Z(25));
    g.stroke();
    arcLine(0, 0, 6, 0, Math.PI * 2);
    for (const s of [-1, 1]) {
      const base = 47 * s;
      g.strokeRect(Math.min(X(base), X(28 * s)), Z(-8), 19 * k, 16 * k);
      const out = s < 0 ? [-Math.PI / 2, Math.PI / 2] : [Math.PI / 2, (Math.PI * 3) / 2];
      const inn = s < 0 ? [Math.PI / 2, (Math.PI * 3) / 2] : [-Math.PI / 2, Math.PI / 2];
      arcLine(28 * s, 0, 6, out[0], out[1]);
      arcLine(28 * s, 0, 6, inn[0], inn[1], true);
      const hx = RIM.x * s;
      const ix = (47 - 14.2) * s;
      g.beginPath();
      g.moveTo(X(base), Z(-22));
      g.lineTo(X(ix), Z(-22));
      g.moveTo(X(base), Z(22));
      g.lineTo(X(ix), Z(22));
      g.stroke();
      if (s < 0) arcLine(hx, 0, 23.75, -A3, A3);
      else arcLine(hx, 0, 23.75, Math.PI - A3, Math.PI + A3);
      if (s < 0) arcLine(hx, 0, 4, -Math.PI / 2, Math.PI / 2);
      else arcLine(hx, 0, 4, Math.PI / 2, (Math.PI * 3) / 2);
      for (const z of [-8, 8])
        for (const d of [7, 8, 11, 14]) {
          g.beginPath();
          g.moveTo(X(base - s * d), Z(z));
          g.lineTo(X(base - s * d), Z(z + Math.sign(z) * 0.6));
          g.stroke();
        }
    }
    // centre monogram
    g.fillStyle = "#c2410c";
    g.beginPath();
    g.arc(X(0), Z(0), 2.2 * k, 0, Math.PI * 2);
    g.fill();
    g.stroke();
    g.fillStyle = LINE;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.font = `900 ${2.6 * k}px ${SANS}`;
    g.fillText(D.name.charAt(0).toUpperCase(), X(0), Z(0) + 0.15 * k);

    // baseline aprons
    g.font = `900 ${5.2 * k}px ${SANS}`;
    g.fillStyle = "rgba(251,246,236,0.78)";
    for (const [s, word] of [
      [-1, D.floor[0]],
      [1, D.floor[1]],
    ]) {
      g.save();
      g.translate(X(52.5 * s), Z(0));
      g.rotate(s < 0 ? -Math.PI / 2 : Math.PI / 2);
      g.fillText(String(word).toUpperCase(), 0, 0);
      g.restore();
    }

    // timeline strip along the near apron
    const n = D.timeline.length;
    g.fillStyle = "rgba(0,0,0,0.28)";
    roundRect(g, X(-44), Z(36), 88 * k, 5 * k, 0.8 * k);
    g.fill();
    g.strokeStyle = "rgba(251,246,236,0.7)";
    g.lineWidth = 0.12 * k;
    g.beginPath();
    g.moveTo(X(-39), Z(38.5));
    g.lineTo(X(39), Z(38.5));
    g.stroke();
    g.font = `600 ${0.62 * k}px ${MONO}`;
    D.timeline.forEach((e, i) => {
      const x = -39 + (78 * i) / Math.max(1, n - 1);
      g.beginPath();
      g.arc(X(x), Z(38.5), 0.55 * k, 0, Math.PI * 2);
      g.fillStyle = e.future ? "#6b4a2a" : "#c2410c";
      g.fill();
      g.lineWidth = 0.12 * k;
      g.strokeStyle = e.future ? "#c2410c" : LINE;
      g.stroke();
      g.fillStyle = "rgba(251,246,236,0.85)";
      g.fillText(String(e.date).toUpperCase(), X(x), Z(40.2));
    });
  });
  floorTex.anisotropy = maxAniso;

  const reflect = !small;
  const reflRT = reflect ? new THREE.WebGLRenderTarget(2, 2, { samples: 0 }) : null;
  const reflMatrix = new THREE.Matrix4();
  const floorMat = new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.36, metalness: 0, envMapIntensity: 0.55 });
  const reflUniform = { value: 0 };
  if (reflect) {
    floorMat.onBeforeCompile = (sh) => {
      sh.uniforms.tReflect = { value: reflRT.texture };
      sh.uniforms.reflMatrix = { value: reflMatrix };
      sh.uniforms.reflStrength = reflUniform;
      sh.vertexShader =
        "uniform mat4 reflMatrix;\nvarying vec4 vReflUv;\n" +
        sh.vertexShader.replace("#include <project_vertex>", "#include <project_vertex>\nvReflUv = reflMatrix * vec4(transformed, 1.0);");
      sh.fragmentShader =
        "uniform sampler2D tReflect;\nuniform float reflStrength;\nvarying vec4 vReflUv;\n" +
        sh.fragmentShader.replace(
          "#include <opaque_fragment>",
          `float fres = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 3.0);
          outgoingLight += texture2DProj(tReflect, vReflUv).rgb * reflStrength * mix(0.22, 1.0, fres);
          #include <opaque_fragment>`
        );
    };
  }
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(FW, FD).rotateX(-Math.PI / 2), floorMat);
  floor.receiveShadow = true;
  scene.add(pick(floor, { type: "floor" }));

  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(700, 700).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: 0x0b0b0b, roughness: 0.95 })
  );
  ground.position.y = -0.03;
  // Opaque things draw nearest-first (small objects and fans, then seats and floor, steps, ground), so pixels
  // that end up covered are rejected by depth before they run the lighting shader.
  floor.renderOrder = 1;
  ground.renderOrder = 3;
  scene.add(ground);

  // ---------- zone decals ----------
  const decals = {};
  const shapeGeo = (poly) => new THREE.ShapeGeometry(new THREE.Shape(poly.map(([x, z]) => new THREE.Vector2(x, -z)))).rotateX(-Math.PI / 2);
  const decalGroup = new THREE.Group();
  decalGroup.position.y = 0.04;
  scene.add(decalGroup);
  for (const [id, L] of Object.entries(LAYOUT)) {
    if (!zonesById[id]) continue;
    const fill = new THREE.Mesh(
      shapeGeo(L.poly),
      new THREE.MeshBasicMaterial({ color: ACCENT, transparent: true, opacity: 0, depthWrite: false, toneMapped: false })
    );
    const pts = L.poly.map(([x, z]) => V(x, 0.01, z));
    const edge = new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints(pts),
      new THREE.LineBasicMaterial({ color: ACCENT, transparent: true, opacity: 0, toneMapped: false })
    );
    decalGroup.add(pick(fill, { type: "zone", id }), edge);
    decals[`zone:${id}`] = { fill, edge, level: 0 };
  }
  shotIds.forEach((id, i) => {
    const [x, z] = SHOT_SPOTS[i];
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(1.9, 2.25, 48).rotateX(-Math.PI / 2),
      dim(new THREE.MeshBasicMaterial({ color: LINE, transparent: true, opacity: 0.75, depthWrite: false }))
    );
    const dot = new THREE.Mesh(
      new THREE.CircleGeometry(0.5, 24).rotateX(-Math.PI / 2),
      dim(new THREE.MeshBasicMaterial({ color: projectsById[id].featured ? ACCENT : LINE, toneMapped: false }))
    );
    const fill = new THREE.Mesh(
      new THREE.CircleGeometry(SHOT_R, 40).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: ACCENT, transparent: true, opacity: 0, depthWrite: false, toneMapped: false })
    );
    for (const m of [ring, dot, fill]) m.position.set(x, 0.015, z);
    decalGroup.add(ring, dot, pick(fill, { type: "shot", id }));
    decals[`shot:${id}`] = { fill, ring, level: 0 };
  });

  // ---------- lights ----------
  const hemi = new THREE.HemisphereLight(0x9aa3b5, 0x3a2414, 0);
  scene.add(hemi);
  const key = new THREE.SpotLight(0xfff3e2, 0, 0, 0.62, 0.55, 0);
  key.position.set(0, 95, 4);
  key.castShadow = renderer.shadowMap.enabled;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.camera.near = 40;
  key.shadow.camera.far = 140;
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.03;
  scene.add(key, key.target);
  const fills = [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ].map(([sx, sz]) => {
    const s = new THREE.SpotLight(0xffeedd, 0, 0, 0.6, 0.85, 0);
    s.position.set(sx * 55, 72, sz * 40);
    s.target.position.set(sx * 22, 0, sz * 8);
    scene.add(s, s.target);
    return s;
  });
  const standLight = new THREE.SpotLight(0xd8c8b8, 0, 0, 1.2, 1, 0);
  standLight.position.set(0, 90, 0);
  scene.add(standLight, standLight.target);
  const ballSpot = new THREE.SpotLight(0xffdcb4, 0, 0, 0.11, 0.45, 0);
  ballSpot.position.set(0, 72, 2);
  scene.add(ballSpot, ballSpot.target);

  // light banks: panels in the rafters + soft beams; they switch on one by one during the dive
  const BANKS = [
    [-30, -14],
    [0, -14],
    [30, -14],
    [-30, 14],
    [0, 14],
    [30, 14],
  ];
  const coneMat = new THREE.ShaderMaterial({
    uniforms: { uOpacity: { value: 0 }, uColor: { value: new THREE.Color(1, 0.93, 0.82) } },
    vertexShader: `varying float vH; varying vec3 vN; varying vec3 vV;
      void main() {
        vH = position.y / 78.0 + 0.5;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal);
        vV = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `uniform float uOpacity; uniform vec3 uColor; varying float vH; varying vec3 vN; varying vec3 vV;
      void main() {
        float edge = pow(abs(dot(vN, vV)), 2.2);
        gl_FragColor = vec4(uColor, uOpacity * pow(vH, 1.6) * edge);
      }`,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const banks = BANKS.map(([x, z], i) => {
    const mat = new THREE.MeshBasicMaterial({ color: 0x000000 });
    const panel = new THREE.Mesh(new THREE.BoxGeometry(9, 0.6, 5), mat);
    panel.position.set(x, 78, z);
    const cone = new THREE.Mesh(new THREE.ConeGeometry(17, 78, 40, 1, true), coneMat.clone());
    cone.position.set(x, 39, z);
    scene.add(panel, cone);
    return { mat, cone, at: 0.05 + i * 0.04, level: 0 };
  });
  const truss = new THREE.MeshLambertMaterial({ color: 0x1a1a1a });
  for (const z of [-14, 14]) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(90, 1.2, 1.2), truss);
    m.position.set(0, 79.2, z);
    scene.add(m);
  }

  // dust in the beams
  const dust = (() => {
    const n = small ? 300 : 700;
    const r = rng(3);
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      pos[i * 3] = (r() - 0.5) * 100;
      pos[i * 3 + 1] = 2 + r() * 62;
      pos[i * 3 + 2] = (r() - 0.5) * 60;
    }
    const [c, g] = makeCanvas(64, 64);
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, "rgba(255,255,255,1)");
    grad.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const pts = new THREE.Points(
      geo,
      new THREE.PointsMaterial({
        size: 0.35,
        map: new THREE.CanvasTexture(c),
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        color: 0xffeedd,
      })
    );
    scene.add(pts);
    return pts;
  })();

  // ---------- stands, crowd, LED ribbon ----------
  const fanSpots = [];
  const crowdUniforms = { uTime: { value: 0 }, uCheer: { value: 0 } };
  {
    const rows = small ? 10 : 16;
    const r = rng(5);
    const sides = [
      { along: "x", s: 1, len: 124, start: 48 },
      { along: "x", s: -1, len: 124, start: 48 },
      { along: "z", s: 1, len: 92, start: 66 },
      { along: "z", s: -1, len: 92, start: 66 },
    ];
    const steps = [];
    const seats = [];
    for (const side of sides) {
      for (let row = 0; row < rows; row++) {
        const h = 2.2 + row * 1.5;
        const d = side.s * (side.start + row * 2.8 + 1.4);
        steps.push({ side, h, d });
        for (let a = -side.len / 2 + 1.2; a < side.len / 2 - 1; a += 1.9) {
          const occupied = r() < 0.64 - row * 0.012;
          const [x, z] = side.along === "x" ? [a, d - side.s * 0.3] : [d - side.s * 0.3, a];
          seats.push([x, h, z]);
          if (occupied) fanSpots.push([x + (r() - 0.5) * 0.3, h + 1.25 + r() * 0.25, z, r()]);
        }
      }
    }
    const box = new THREE.BoxGeometry(1, 1, 1);
    const stepMesh = new THREE.InstancedMesh(box, new THREE.MeshLambertMaterial({ color: 0x141414 }), steps.length);
    const m4 = new THREE.Matrix4();
    steps.forEach(({ side, h, d }, i) => {
      const [sx, sz, px, pz] = side.along === "x" ? [side.len, 2.8, 0, d] : [2.8, side.len, d, 0];
      m4.compose(V(px, h / 2, pz), new THREE.Quaternion(), V(sx, h, sz));
      stepMesh.setMatrixAt(i, m4);
    });
    // seats and fans are split into sections so the ones out of view are culled, in the reflection pass too
    const sections = (list) => {
      const out = new Map();
      for (const s of list) {
        const onX = Math.abs(s[2]) > 47 && Math.abs(s[0]) < 63;
        const [along, across, len] = onX ? [s[0], s[2], 124] : [s[2], s[0], 92];
        const key = `${onX}${across > 0}${clamp(Math.floor((along / len + 0.5) * 3), 0, 2)}`;
        out.has(key) ? out.get(key).push(s) : out.set(key, [s]);
      }
      return [...out.values()];
    };
    const seatGeo = new THREE.BoxGeometry(1.45, 0.9, 0.5);
    const seatMat = new THREE.MeshLambertMaterial({ color: 0x24201d });
    for (const list of sections(seats)) {
      const mesh = new THREE.InstancedMesh(seatGeo, seatMat, list.length);
      list.forEach(([x, h, z], i) => mesh.setMatrixAt(i, m4.makeTranslation(x, h + 0.45, z)));
      mesh.renderOrder = 1;
      scene.add(mesh);
    }
    const fanMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    fanMat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, crowdUniforms);
      sh.vertexShader =
        "uniform float uTime;\nuniform float uCheer;\n" +
        sh.vertexShader.replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>
          float ph = instanceMatrix[3].x * 0.37 + instanceMatrix[3].z * 0.23;
          transformed.y += sin(uTime * 1.7 + ph) * 0.05 + max(0.0, sin(uTime * 10.0 + ph * 3.0)) * uCheer * 1.2;`
        );
    };
    const fanGeo = new THREE.CapsuleGeometry(0.55, 1.1, 3, 8);
    const palette = ["#2b2b2b", "#3c3a37", "#57524c", "#1f2a3a", "#7a2a10", "#c2410c", "#e6e1d6", "#3d4a2e", "#6b5a45", "#8a8378"].map(
      (c) => new THREE.Color(c)
    );
    for (const list of sections(fanSpots)) {
      const mesh = new THREE.InstancedMesh(fanGeo, fanMat, list.length);
      list.forEach(([x, y, z, t], i) => {
        const sc = 0.9 + t * 0.2;
        m4.compose(V(x, y, z), new THREE.Quaternion(), V(sc, sc, sc));
        mesh.setMatrixAt(i, m4);
        mesh.setColorAt(i, palette[Math.floor(t * 997) % palette.length]);
      });
      mesh.computeBoundingSphere();
      mesh.boundingSphere.radius += 1.5; // the shader makes them jump
      scene.add(mesh);
    }
    stepMesh.renderOrder = 2;
    scene.add(stepMesh);
  }

  const ribbonItems = D.ribbon.map((s) => String(s).toUpperCase());
  const ribbonTex = (() => {
    const [mc, mg] = makeCanvas(8, 8);
    mg.font = `700 100px ${MONO}`;
    const unit = `${ribbonItems.join("   ●   ")}   ●   `;
    const size = Math.min(64, Math.floor((4000 / mg.measureText(unit).width) * 100));
    mc.remove?.();
    const ch = Math.round(size * 1.75);
    mg.font = `700 ${size}px ${MONO}`;
    const cw = Math.ceil(mg.measureText(unit).width);
    const t = drawn(cw, ch, (g, w, h) => {
      g.fillStyle = "#070707";
      g.fillRect(0, 0, w, h);
      g.font = `700 ${size}px ${MONO}`;
      g.textBaseline = "middle";
      let x = 0;
      ribbonItems.forEach((item) => {
        g.fillStyle = LINE;
        g.fillText(item, x, h / 2 + 2);
        x += g.measureText(`${item}   `).width;
        g.fillStyle = "#e0571a";
        g.fillText("●", x, h / 2 + 2);
        x += g.measureText("●   ").width;
      });
      g.fillStyle = "rgba(0,0,0,0.35)";
      for (let i = 0; i < w; i += 3) g.fillRect(i, 0, 1, h);
    });
    t.wrapS = THREE.RepeatWrapping;
    t.aspect = cw / ch;
    return t;
  })();
  const ribbons = [];
  redraws.push(() => ribbons.forEach((t) => (t.needsUpdate = true)));
  const addRibbon = (len, h, pos, rotY) => {
    const t = ribbonTex.clone();
    t.repeat.x = len / h / ribbonTex.aspect;
    t.needsUpdate = true;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(len, h), new THREE.MeshBasicMaterial({ map: t, toneMapped: false, color: 0xbdbdbd }));
    m.position.copy(pos);
    m.rotation.y = rotY;
    scene.add(m);
    ribbons.push(t);
  };
  addRibbon(124, 2.6, V(0, 1.6, 46.7), Math.PI);
  addRibbon(124, 2.6, V(0, 1.6, -46.7), 0);
  addRibbon(92, 2.6, V(64.7, 1.6, 0), -Math.PI / 2);
  addRibbon(92, 2.6, V(-64.7, 1.6, 0), Math.PI / 2);

  // ---------- scoreboard ----------
  let makes = 0;
  let shots = 0;
  const clockFmt = new Intl.DateTimeFormat("en-US", { timeZone: D.timeZone, hour: "numeric", minute: "2-digit", second: "2-digit" });
  const city = D.timeZone.split("/").pop().replace(/_/g, " ").toUpperCase();
  const boardTex = drawn(1024, 576, (g, w, h) => {
    g.fillStyle = "#050505";
    g.fillRect(0, 0, w, h);
    g.strokeStyle = "#e0571a";
    g.lineWidth = 6;
    g.strokeRect(14, 14, w - 28, h - 28);
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillStyle = LINE;
    g.font = `800 60px ${SANS}`;
    g.fillText(D.name.toUpperCase(), w / 2, 84);
    g.fillStyle = "#ffb06a";
    g.font = `700 128px ${MONO}`;
    g.fillText(clockFmt.format(new Date()), w / 2, 232);
    g.fillStyle = "#9d9a91";
    g.font = `600 24px ${MONO}`;
    g.fillText(`${city} TIME`, w / 2, 320);
    const cols = [
      ["MAKES", String(makes).padStart(2, "0")],
      ["SHOTS", String(shots).padStart(2, "0")],
      ["FG", shots ? `${Math.round((makes / shots) * 100)}%` : "--"],
    ];
    cols.forEach(([label, val], i) => {
      const x = (w / 3) * (i + 0.5);
      g.fillStyle = "#9d9a91";
      g.font = `600 24px ${MONO}`;
      g.fillText(label, x, 400);
      g.fillStyle = i === 0 ? "#ff7a3a" : LINE;
      g.font = `700 76px ${MONO}`;
      g.fillText(val, x, 468);
    });
    g.fillStyle = "rgba(0,0,0,0.4)";
    for (let x = 0; x < w; x += 4) g.fillRect(x, 0, 1, h);
    for (let y = 0; y < h; y += 4) g.fillRect(0, y, w, 1);
  });
  {
    const sb = new THREE.Group();
    sb.position.set(0, 38, 0);
    const screen = new THREE.MeshBasicMaterial({ map: boardTex, toneMapped: false });
    const shell = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.5, metalness: 0.6 });
    sb.add(new THREE.Mesh(new THREE.BoxGeometry(16, 9, 16), [screen, screen, shell, shell, screen, screen]));
    const cap = new THREE.Mesh(new THREE.BoxGeometry(12, 3, 12), shell);
    cap.position.y = 6;
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xe0571a, toneMapped: false });
    const ring = new THREE.Mesh(new THREE.BoxGeometry(16.6, 0.7, 16.6), ringMat);
    ring.position.y = -4.9;
    const ring2 = ring.clone();
    ring2.position.y = 4.9;
    sb.add(cap, ring, ring2);
    for (const [x, z] of [
      [-5, -5],
      [5, -5],
      [-5, 5],
      [5, 5],
    ]) {
      const c = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 34, 6), shell);
      c.position.set(x, 24, z);
      sb.add(c);
    }
    scene.add(sb);
  }

  // ---------- banners (one per project) ----------
  const banners = D.projects.slice(0, 4).map((p, i, all) => {
    const w = 8;
    const h = 14;
    const tex = drawn(512, 896, (g, W, H) => {
      g.fillStyle = "#121212";
      g.fillRect(0, 0, W, H);
      g.fillStyle = "#c2410c";
      g.fillRect(0, 0, W, 26);
      g.fillRect(0, H - 150, W, 10);
      g.fillStyle = "#9d9a91";
      g.font = `600 30px ${MONO}`;
      g.textBaseline = "alphabetic";
      g.fillText(String(i + 1).padStart(2, "0"), 40, 100);
      if (p.featured) {
        g.fillStyle = "#ff7a3a";
        g.textAlign = "right";
        g.fillText("★ FEATURED", W - 40, 100);
        g.textAlign = "left";
      }
      g.fillStyle = LINE;
      g.font = `800 68px ${SANS}`;
      wrapLines(g, p.name.toUpperCase(), W - 80, 5).forEach((l, j) => g.fillText(l, 40, 220 + j * 74));
      g.fillStyle = "#9d9a91";
      g.font = `500 28px ${MONO}`;
      g.fillText(String(p.date).toUpperCase(), 40, H - 200);
    });
    const shape = new THREE.Shape([V(-w / 2, 0), V(w / 2, 0), V(w / 2, -h), V(0, -h + 1.7), V(-w / 2, -h)].map((v) => new THREE.Vector2(v.x, v.y)));
    const geo = new THREE.ShapeGeometry(shape);
    const uv = geo.attributes.uv;
    const pos = geo.attributes.position;
    for (let k = 0; k < uv.count; k++) uv.setXY(k, (pos.getX(k) + w / 2) / w, (pos.getY(k) + h) / h);
    const mesh = new THREE.Mesh(geo, dim(new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide, color: 0xcfcfcf })));
    const holder = new THREE.Group();
    holder.position.set((i - (all.length - 1) / 2) * 17, 62, -38);
    const rod = new THREE.Mesh(new THREE.BoxGeometry(w + 1, 0.3, 0.3), truss);
    holder.add(rod, pick(mesh, { type: "project", id: p.id }));
    scene.add(holder);
    return { holder, phase: i * 1.3 };
  });

  // ---------- hoops ----------
  const darkMetal = new THREE.MeshStandardMaterial({ color: 0x1b1b1b, roughness: 0.55, metalness: 0.4 });
  const padMat = new THREE.MeshStandardMaterial({ color: 0xc2410c, roughness: 0.85 });
  const white = new THREE.MeshStandardMaterial({ color: 0xf4f1ea, roughness: 0.5 });
  const glass = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.16, envMapIntensity: 1.6 });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0xe0571a, roughness: 0.35, metalness: 0.5 });
  const netMat = new THREE.MeshBasicMaterial({ color: 0xf2efe8, wireframe: true, transparent: true, opacity: 0.9 });
  const hoops = {};
  for (const s of [-1, 1]) {
    const g = new THREE.Group();
    const info = { type: "hoop", side: s };
    const add = (geo, mat, x, y, z, shadow = true) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x * s, y, z);
      m.castShadow = shadow;
      g.add(m);
      return m;
    };
    const parts = [
      add(new THREE.BoxGeometry(5.5, 3.6, 4), darkMetal, 53.75, 1.8, 0),
      add(new THREE.BoxGeometry(0.5, 3.4, 4.1), padMat, 50.9, 1.8, 0),
      add(new THREE.BoxGeometry(0.9, 10, 0.9), darkMetal, 53, 8.6, 0),
      add(new THREE.BoxGeometry(10.2, 0.8, 0.8), darkMetal, 48.3, 12.6, 0),
      add(new THREE.BoxGeometry(0.15, 3.5, 6), glass, BOARD.x, 11.25, 0, false),
    ];
    const brace = add(new THREE.BoxGeometry(0.45, 7.6, 0.45), darkMetal, 50, 10.2, 0);
    brace.rotation.z = s * 0.95;
    for (const [w, h, d, y, z] of [
      [0.2, 0.16, 6, 13, 0],
      [0.2, 0.16, 6, 9.5, 0],
      [0.2, 3.5, 0.16, 11.25, 3],
      [0.2, 3.5, 0.16, 11.25, -3],
    ])
      add(new THREE.BoxGeometry(w, h, d), white, BOARD.x, y, z, false);
    for (const [h, d, y, z] of [
      [0.14, 2, 11.5, 0],
      [1.5, 0.14, 10.75, 1],
      [1.5, 0.14, 10.75, -1],
    ])
      add(new THREE.BoxGeometry(0.03, h, d), white, BOARD.x - 0.09, y, z, false);
    add(new THREE.BoxGeometry(0.7, 0.15, 0.45), rimMat, BOARD.x - 0.55, RIM.y, 0);
    const rim = add(new THREE.TorusGeometry(RIM.r, RIM.tube, 10, 40).rotateX(Math.PI / 2), rimMat.clone(), RIM.x, RIM.y, 0);
    const net = new THREE.Mesh(new THREE.CylinderGeometry(RIM.r, 0.45, 1.5, 12, 3, true), netMat);
    net.position.set(RIM.x * s, RIM.y - 0.75, 0);
    g.add(net);
    for (const m of [...parts, rim, net]) pick(m, info);
    scene.add(g);
    hoops[s] = { rim, net, shake: 0, swish: 0 };
  }

  // ---------- bench ----------
  {
    const n = 12;
    const frame = new THREE.InstancedMesh(new THREE.BoxGeometry(1.8, 1.5, 1.7), darkMetal, n);
    const cushion = new THREE.InstancedMesh(new THREE.BoxGeometry(2.1, 0.35, 2), new THREE.MeshStandardMaterial({ color: 0x8a2f0c, roughness: 0.9 }), n);
    const back = new THREE.InstancedMesh(new THREE.BoxGeometry(2.1, 2.4, 0.3), new THREE.MeshStandardMaterial({ color: 0x8a2f0c, roughness: 0.9 }), n);
    const m4 = new THREE.Matrix4();
    for (let i = 0; i < n; i++) {
      const x = -16.5 + i * 3;
      frame.setMatrixAt(i, m4.makeTranslation(x, 0.75, -31));
      cushion.setMatrixAt(i, m4.makeTranslation(x, 1.68, -31));
      back.setMatrixAt(i, m4.makeTranslation(x, 3, -32));
    }
    for (const m of [frame, cushion, back]) {
      m.castShadow = true;
      scene.add(pick(m, { type: "zone", id: "bench" }));
    }
    const cooler = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 2.2, 24), padMat);
    cooler.position.set(20, 3.6, -31);
    const table = new THREE.Mesh(new THREE.BoxGeometry(3, 2.5, 2.4), darkMetal);
    table.position.set(20, 1.25, -31);
    cooler.castShadow = table.castShadow = true;
    scene.add(pick(cooler, { type: "zone", id: "bench" }), pick(table, { type: "zone", id: "bench" }));
  }

  // ---------- balls ----------
  const ballTex = drawn(512, 256, (g, w, h) => {
    g.fillStyle = "#d4621f";
    g.fillRect(0, 0, w, h);
    const r = rng(9);
    g.fillStyle = "rgba(90,30,5,0.25)";
    for (let i = 0; i < 2500; i++) g.fillRect(r() * w, r() * h, 2, 2);
    g.strokeStyle = "#1e0d04";
    g.lineWidth = 5;
    g.beginPath();
    g.moveTo(0, h / 2);
    g.lineTo(w, h / 2);
    for (const x of [w * 0.25, w * 0.75]) {
      g.moveTo(x, 0);
      g.lineTo(x, h);
    }
    g.stroke();
    for (const c of [0, w / 2]) {
      g.beginPath();
      for (let y = 0; y <= h; y += 4) {
        const x = c + Math.sin((y / h) * Math.PI) * w * 0.17;
        y ? g.lineTo(x, y) : g.moveTo(x, y);
      }
      g.stroke();
      g.beginPath();
      for (let y = 0; y <= h; y += 4) {
        const x = c + w / 2 - Math.sin((y / h) * Math.PI) * w * 0.17;
        y ? g.lineTo(x, y) : g.moveTo(x, y);
      }
      g.stroke();
    }
  });
  const ballGeo = new THREE.SphereGeometry(BALL_R, 32, 18);
  const ballMat = new THREE.MeshStandardMaterial({ map: ballTex, roughness: 0.72 });
  const balls = [];
  const addBall = (x, y, z, kind = "loose") => {
    const m = new THREE.Mesh(ballGeo, ballMat);
    m.castShadow = true;
    m.position.set(x, y, z);
    scene.add(m);
    const b = { m, p: V(x, y, z), v: V(), shot: null, kind, prevY: y };
    balls.push(b);
    return b;
  };
  const tipBall = addBall(0, BALL_R, 0, "tip");
  let tipFree = false;
  addBall(44, BALL_R, 23);
  addBall(40.5, BALL_R, 21.5);

  // practice corner ball rack
  {
    const rack = new THREE.Group();
    const leg = new THREE.BoxGeometry(0.18, 3.4, 0.18);
    for (const [x, z] of [
      [-0.7, -1.8],
      [0.7, -1.8],
      [-0.7, 1.8],
      [0.7, 1.8],
    ]) {
      const m = new THREE.Mesh(leg, darkMetal);
      m.position.set(x, 1.7, z);
      rack.add(m);
    }
    for (const [x, y] of [
      [0.55, 1.1],
      [-0.55, 1.1],
      [0.3, 2.3],
      [-0.3, 2.3],
    ]) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 3.8), darkMetal);
      m.position.set(x, y, 0);
      rack.add(m);
    }
    for (const [x, y] of [
      [0, 1.1 + BALL_R],
      [0, 2.3 + BALL_R],
    ])
      for (const z of [-1.2, 0, 1.2]) {
        const m = new THREE.Mesh(ballGeo, ballMat);
        m.position.set(x, y, z);
        m.rotation.set(z * 2, y, x);
        m.castShadow = true;
        rack.add(m);
      }
    rack.position.set(52.5, 0, 21);
    rack.traverse((o) => o.isMesh && pick(o, { type: "zone", id: "corner" }));
    scene.add(rack);
  }

  // ---------- timeline signs (billboards along the near sideline) ----------
  D.timeline.forEach((e, i, all) => {
    const x = -39 + (78 * i) / Math.max(1, all.length - 1);
    const tex = drawn(512, 224, (g, w, h) => {
      roundRect(g, 3, 3, w - 6, h - 6, 10);
      g.fillStyle = "rgba(11,11,11,0.92)";
      g.fill();
      g.lineWidth = 3;
      g.strokeStyle = e.future ? "#e0571a" : "rgba(236,235,230,0.35)";
      if (e.future) g.setLineDash([14, 10]);
      g.stroke();
      g.setLineDash([]);
      g.textBaseline = "alphabetic";
      g.fillStyle = e.future ? "#9d9a91" : "#ff7a3a";
      g.font = `700 32px ${MONO}`;
      g.fillText(String(e.date).toUpperCase(), 28, 58);
      g.fillStyle = LINE;
      g.font = `600 30px ${SANS}`;
      wrapLines(g, e.label, w - 56, 3).forEach((l, j) => g.fillText(l, 28, 106 + j * 36));
    });
    const sprite = new THREE.Sprite(dim(new THREE.SpriteMaterial({ map: tex, toneMapped: false, depthWrite: false })));
    sprite.scale.set(6.4, 2.8, 1);
    sprite.position.set(x, 4.7, 38.5);
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 3.3, 8), darkMetal);
    post.position.set(x, 1.65, 38.5);
    const cap = new THREE.Mesh(
      new THREE.SphereGeometry(0.22, 12, 8),
      new THREE.MeshBasicMaterial({ color: e.future ? 0x6b4a2a : ACCENT, toneMapped: false })
    );
    cap.position.set(x, 0.2, 38.5);
    scene.add(pick(sprite, { type: "zone", id: "sideline" }), post, cap);
  });

  // camera-flash sparkles in the crowd after a make
  const flashes = (() => {
    const n = 50;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    const pts = new THREE.Points(
      geo,
      new THREE.PointsMaterial({ size: 1.6, color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, map: dust.material.map })
    );
    scene.add(pts);
    return { pts, t: 0, tick: 0 };
  })();

  // green release: expanding rings, sparks and a glow over the rim
  const GREEN = 0x3ee07a;
  const splash = (() => {
    const n = 90;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    const glowy = { color: GREEN, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending };
    const sparks = new THREE.Points(geo, new THREE.PointsMaterial({ ...glowy, size: 0.9, map: dust.material.map }));
    sparks.frustumCulled = false;
    const rings = [0, 1].map(() => new THREE.Mesh(new THREE.RingGeometry(0.8, 1, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ ...glowy, side: THREE.DoubleSide })));
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ ...glowy, map: dust.material.map }));
    const parts = [sparks, glow, ...rings];
    for (const m of parts) m.visible = false;
    scene.add(...parts);
    return { sparks, rings, glow, parts, vel: new Float32Array(n * 3), t: 0, side: 1 };
  })();

  // ---------- blockers (player collision, x0 z0 x1 z1) ----------
  const blockers = [
    [50.6, -2.3, 57, 2.3],
    [-57, -2.3, -50.6, 2.3],
    [-18, -32.4, 18, -29.8],
    [18.4, -32.3, 21.6, -29.7],
    [51.6, 18.8, 53.4, 23.2],
  ];
  const PLAYER_R = 1.1;
  function collidePlayer(p) {
    p.x = clamp(p.x, -BOUNDS.x, BOUNDS.x);
    p.z = clamp(p.z, -BOUNDS.z, BOUNDS.z);
    for (const [x0, z0, x1, z1] of blockers) {
      if (p.x < x0 - PLAYER_R || p.x > x1 + PLAYER_R || p.z < z0 - PLAYER_R || p.z > z1 + PLAYER_R) continue;
      const pen = [p.x - (x0 - PLAYER_R), x1 + PLAYER_R - p.x, p.z - (z0 - PLAYER_R), z1 + PLAYER_R - p.z];
      const m = Math.min(...pen);
      if (m === pen[0]) p.x = x0 - PLAYER_R;
      else if (m === pen[1]) p.x = x1 + PLAYER_R;
      else if (m === pen[2]) p.z = z0 - PLAYER_R;
      else p.z = z1 + PLAYER_R;
    }
  }

  // ---------- DOM ----------
  const el = (tag, cls, html) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (html != null) n.innerHTML = html;
    return n;
  };
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

  const track = el("div", "c3-track");
  const sticky = el("div", "c3-sticky");
  const canvas = renderer.domElement;
  canvas.className = "c3-canvas";
  canvas.tabIndex = 0;
  canvas.setAttribute("role", "application");
  canvas.setAttribute("aria-roledescription", "3D basketball court");
  canvas.setAttribute("aria-label", "Basketball court you can walk around. Each zone is a link to a section of the page.");
  const intro = el("div", "c3-intro");
  const cue = el("p", "c3-cue mono", `<span>Scroll to step onto the court</span><span class="c3-bar" aria-hidden="true"></span>`);
  const tagsEl = el("div", "c3-tags");
  const cross = el("div", "c3-cross");
  cross.setAttribute("aria-hidden", "true");
  const toast = el("p", "c3-toast mono");
  toast.setAttribute("aria-live", "polite");
  const card = el("div", "c3-card");
  card.setAttribute("aria-live", "polite");
  const meterEl = el(
    "div",
    "c3-meter",
    `<svg class="c3-meter-svg" viewBox="0 0 64 200">
      <defs>
        <clipPath id="c3-meter-clip"><path d="${METER_PATH}"/></clipPath>
        <linearGradient id="c3-meter-glow" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8dffb6"/><stop offset="1" stop-color="#1c9a49"/></linearGradient>
      </defs>
      <g clip-path="url(#c3-meter-clip)">
        <rect class="c3-meter-track" width="64" height="200"/>
        <rect class="c3-meter-good" width="64" height="200"/>
        <rect class="c3-meter-fill" width="64" height="200"/>
        <rect class="c3-meter-green" width="64" height="200" fill="url(#c3-meter-glow)"/>
      </g>
      <path class="c3-meter-edge" d="${METER_PATH}"/>
    </svg><p class="c3-meter-label mono"></p>`
  );
  meterEl.setAttribute("aria-hidden", "true");
  const meterLabel = meterEl.querySelector(".c3-meter-label");
  const help = coarse
    ? "Swipe to turn · tap the floor to walk · tap a tag to visit · Shoot, then tap in the green"
    : "Drag to look · WASD to walk · Shift to run · click the floor to walk there · Space to shoot, Space again in the green · 1–7 zones";
  const hud = el(
    "div",
    "c3-hud mono",
    `<p class="c3-help" id="c3-help">${help}</p>
    <div class="c3-actions"><button type="button" class="c3-btn" data-act="shoot">Shoot</button><button type="button" class="c3-btn" data-act="reset">Reset</button></div>`
  );
  canvas.setAttribute("aria-describedby", "c3-help");
  const skip = band.querySelector(".court-hint [data-recruiter-on]");
  if (skip) {
    skip.classList.add("c3-skip");
    hud.querySelector(".c3-actions").append(skip);
  }

  const tags = [];
  const addTag = (key, html, pos, cls = "") => {
    const a = el("a", `c3-tag is-off ${cls}`, html);
    a.href = key.startsWith("zone:") ? zonesById[key.slice(5)].target : `#project-${key.slice(5)}`;
    a.dataset.key = key;
    tagsEl.append(a);
    tags.push({ key, el: a, pos, shot: key.startsWith("shot:"), shown: false });
  };
  for (const z of D.zones) {
    const L = LAYOUT[z.id];
    if (L) addTag(`zone:${z.id}`, `<kbd>${esc(z.key)}</kbd><span>${esc(z.label)}</span><b>${esc(z.section)}</b>`, V(...L.tag));
  }
  shotIds.forEach((id, i) => {
    const p = projectsById[id];
    addTag(`shot:${id}`, `<span>${esc(p.name)}${p.featured ? " ★" : ""}</span>`, V(SHOT_SPOTS[i][0], 4, SHOT_SPOTS[i][1]), "c3-tag-shot");
  });

  // ---------- player / camera state ----------
  const player = { x: START.x, z: START.z, yaw: START.yaw, pitch: START.pitch, vx: 0, vz: 0, bob: 0 };
  let glide = null;
  const held = new Set();
  let live = false;
  let progressU = 0;
  let movedSinceSpawn = false;

  const forward = () => V(-Math.sin(player.yaw), 0, -Math.cos(player.yaw));
  const lookAngles = (x, z, look) => {
    const dx = look[0] - x;
    const dz = look[2] - z;
    return { yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(look[1] - EYE, Math.hypot(dx, dz)) };
  };

  function glideTo(x, z, yaw = player.yaw, pitch = player.pitch, key = null) {
    const dist = Math.hypot(x - player.x, z - player.z);
    const turn = Math.abs(wrapAngle(yaw - player.yaw));
    const dur = reduce ? 0 : clamp(dist / 22 + turn * 0.35, 0.45, 2.2);
    glide = { fx: player.x, fz: player.z, fyaw: player.yaw, fpitch: player.pitch, x, z, yaw: player.yaw + wrapAngle(yaw - player.yaw), pitch, t: 0, dur, key };
    movedSinceSpawn = true;
  }

  function stepGlide(dt) {
    if (!glide) return;
    glide.t = glide.dur ? Math.min(1, glide.t + dt / glide.dur) : 1;
    const k = ease(glide.t);
    const px = player.x;
    const pz = player.z;
    player.x = lerp(glide.fx, glide.x, k);
    player.z = lerp(glide.fz, glide.z, k);
    player.yaw = lerp(glide.fyaw, glide.yaw, k);
    player.pitch = lerp(glide.fpitch, glide.pitch, k);
    player.vx = dt && glide.dur ? (player.x - px) / dt : 0;
    player.vz = dt && glide.dur ? (player.z - pz) / dt : 0;
    if (glide.t >= 1) {
      const done = glide;
      glide = null;
      done.then?.();
    }
  }

  function stepPlayer(dt) {
    const f = (held.has("KeyW") || held.has("ArrowUp") ? 1 : 0) - (held.has("KeyS") || held.has("ArrowDown") ? 1 : 0);
    const r = (held.has("KeyD") ? 1 : 0) - (held.has("KeyA") ? 1 : 0);
    const turn = (held.has("ArrowLeft") || held.has("KeyQ") ? 1 : 0) - (held.has("ArrowRight") || held.has("KeyE") ? 1 : 0);
    if (f || r || turn) {
      glide = null;
      movedSinceSpawn = true;
    }
    if (glide) return stepGlide(dt);
    player.yaw += turn * 1.9 * dt;
    const speed = held.has("ShiftLeft") || held.has("ShiftRight") ? 26 : 14;
    const fw = forward();
    const len = Math.hypot(f, r) || 1;
    const rx = Math.cos(player.yaw);
    const rz = -Math.sin(player.yaw);
    const want = [((fw.x * f + rx * r) / len) * speed, ((fw.z * f + rz * r) / len) * speed];
    const k = 1 - Math.exp(-10 * dt);
    player.vx += (want[0] - player.vx) * k;
    player.vz += (want[1] - player.vz) * k;
    player.x += player.vx * dt;
    player.z += player.vz * dt;
    collidePlayer(player);
  }

  // ---------- ball physics ----------
  function stepBall(b, dt) {
    const { p, v } = b;
    // a green release is guaranteed: it ignores rim and glass until it has dropped through
    const ghost = b.shot?.green && !b.shot.made;
    b.prevY = p.y;
    v.y += G * dt;
    p.addScaledVector(v, dt);
    if (p.y < BALL_R) {
      p.y = BALL_R;
      if (v.y < 0) {
        v.y = -v.y * 0.66;
        v.x *= 0.92;
        v.z *= 0.92;
        if (v.y < 1.4) v.y = 0;
      }
    }
    if (p.y <= BALL_R + 1e-3) {
      const fr = Math.exp(-0.8 * dt);
      v.x *= fr;
      v.z *= fr;
    }
    const lim = [BOUNDS.x + 3, BOUNDS.z + 2.5];
    if (Math.abs(p.x) > lim[0]) {
      p.x = Math.sign(p.x) * lim[0];
      v.x *= -0.5;
    }
    if (Math.abs(p.z) > lim[1]) {
      p.z = Math.sign(p.z) * lim[1];
      v.z *= -0.5;
    }
    for (const s of [-1, 1]) {
      const cx = s * RIM.x;
      const dx = p.x - cx;
      const dy = p.y - RIM.y;
      const hd = Math.hypot(dx, p.z) || 1e-5;
      const qx = cx + (dx / hd) * RIM.r;
      const qz = (p.z / hd) * RIM.r;
      const nx = p.x - qx;
      const nz = p.z - qz;
      const nd = Math.hypot(nx, dy, nz);
      const min = BALL_R + RIM.tube;
      if (nd < min && !ghost) {
        const ux = nx / nd;
        const uy = dy / nd;
        const uz = nz / nd;
        p.set(qx + ux * min, RIM.y + uy * min, qz + uz * min);
        const vn = v.x * ux + v.y * uy + v.z * uz;
        if (vn < 0) {
          v.x -= 1.55 * vn * ux;
          v.y -= 1.55 * vn * uy;
          v.z -= 1.55 * vn * uz;
          v.multiplyScalar(0.86);
          if (b.shot) b.shot.rim = true;
          hoops[s].shake = Math.min(1, hoops[s].shake + Math.abs(vn) / 20);
        }
      }
      if (hd < RIM.r && dy < 0 && dy > -1.6) {
        const fr = Math.exp(-5 * dt);
        v.x *= fr;
        v.z *= fr;
      }
      const ax = s * p.x;
      const face = BOARD.x - 0.08;
      if (!ghost && Math.abs(p.z) < BOARD.z + BALL_R * 0.5 && p.y > BOARD.y0 - BALL_R * 0.5 && p.y < BOARD.y1 + BALL_R * 0.5 && ax > face - BALL_R && ax < BOARD.x + 0.4) {
        p.x = s * (face - BALL_R);
        if (s * v.x > 0) v.x = -v.x * 0.62;
        if (b.shot) b.shot.board = true;
      }
      if (p.y < 3.6 + BALL_R && Math.abs(p.z) < 2 + BALL_R && ax > 50.6 - BALL_R && ax < 57) {
        p.x = s * (50.6 - BALL_R);
        if (s * v.x > 0) v.x = -v.x * 0.5;
      }
      if (b.shot && !b.shot.made && b.shot.side === s && b.prevY > RIM.y && p.y <= RIM.y && hd < RIM.r - 0.08) made(b);
    }
  }

  function made(b) {
    const s = b.shot;
    s.made = true;
    makes++;
    boardTex.redraw();
    hoops[s.side].swish = 1;
    crowdUniforms.uCheer.value = 1;
    flashes.t = 1.4;
    if (s.green) {
      greenSplash(s.side);
      say(`Green · Swish · ${Math.round(s.dist)} ft`, "green");
      return;
    }
    const what = s.board ? "Bank shot" : s.rim ? "Bucket" : "Swish";
    say(`${what} · ${Math.round(s.dist)} ft`);
  }

  function greenSplash(side) {
    const cx = side * RIM.x;
    splash.t = 1;
    splash.side = side;
    const a = splash.sparks.geometry.attributes.position;
    for (let i = 0; i < a.count; i++) {
      const ang = rand() * Math.PI * 2;
      const out = 2.5 + rand() * 5;
      a.setXYZ(i, cx + Math.cos(ang) * RIM.r, RIM.y + 0.1, Math.sin(ang) * RIM.r);
      splash.vel.set([Math.cos(ang) * out, 8 + rand() * 12, Math.sin(ang) * out], i * 3);
    }
    a.needsUpdate = true;
  }

  function stepSplash(dt) {
    if (splash.t <= 0) return;
    splash.t = Math.max(0, splash.t - dt / 1.3);
    const k = 1 - splash.t;
    const cx = splash.side * RIM.x;
    const a = splash.sparks.geometry.attributes.position;
    const v = splash.vel;
    for (let i = 0; i < a.count; i++) {
      v[i * 3 + 1] += G * 0.45 * dt;
      a.setXYZ(i, a.getX(i) + v[i * 3] * dt, a.getY(i) + v[i * 3 + 1] * dt, a.getZ(i) + v[i * 3 + 2] * dt);
    }
    a.needsUpdate = true;
    splash.sparks.material.opacity = Math.min(1, splash.t * 2);
    splash.rings.forEach((r, i) => {
      const q = clamp(k * 1.7 - i * 0.3, 0, 1);
      r.position.set(cx, RIM.y + 0.05 + q * 0.5, 0);
      r.scale.setScalar(1 + q * 4.5);
      r.material.opacity = q > 0 ? 0.9 * (1 - q) : 0;
    });
    splash.glow.position.set(cx, RIM.y + 0.6, 0);
    splash.glow.scale.setScalar(5 + k * 7);
    splash.glow.material.opacity = 0.75 * splash.t;
    hoops[splash.side].rim.material.emissive.setHex(GREEN).multiplyScalar(1.4 * splash.t);
    for (const m of splash.parts) m.visible = splash.t > 0;
  }

  function nextShotBall() {
    const thrown = balls.filter((b) => b.kind === "shot");
    if (thrown.length < 6) return addBall(0, 0, 0, "shot");
    return thrown.sort((a, b) => a.born - b.born)[0];
  }

  const rand = rng(Date.now() & 0xffff);
  function facingSide() {
    let side = 1;
    let best = Infinity;
    for (const s of [-1, 1]) {
      const a = Math.abs(wrapAngle(Math.atan2(-(s * RIM.x - player.x), -(0 - player.z)) - player.yaw));
      if (a < best) {
        best = a;
        side = s;
      }
    }
    return side;
  }
  const releasePoint = () => {
    const fw = forward();
    return V(player.x + fw.x * 1.1, EYE - 0.6, player.z + fw.z * 1.1);
  };

  // ---------- shot meter: first press starts the fill, second press releases; the green zone caps the top ----------
  const FILL = 0.85; // seconds for the bar to fill to the top
  const HOLD = 0.25; // how far past full (in bar lengths) before the shot is forced out late
  let meter = null;
  let meterTimer = 0;
  const shootBtn = hud.querySelector('[data-act="shoot"]');
  const meterPos = (m, now) => (now - m.t0) / 1000 / FILL;
  function startMeter(side) {
    if (!live) return;
    side ??= facingSide();
    const S = releasePoint();
    const d = Math.hypot(side * RIM.x - S.x, S.z);
    const green = lerp(0.08, 0.035, clamp((d - 6) / 30, 0, 1));
    meter = { side, t0: performance.now(), green, good: green + 0.09 };
    clearTimeout(meterTimer);
    meterEl.className = "c3-meter is-on";
    meterEl.style.setProperty("--green", green.toFixed(4));
    meterEl.style.setProperty("--good", meter.good.toFixed(4));
    meterEl.style.setProperty("--x", "0");
    meterLabel.textContent = coarse ? "Tap in the green" : "Space in the green";
    shootBtn.textContent = "Release";
  }
  function endMeter(result, label) {
    meter = null;
    shootBtn.textContent = "Shoot";
    meterEl.className = result ? `c3-meter is-on is-${result}` : "c3-meter";
    if (label) meterLabel.textContent = label;
    clearTimeout(meterTimer);
    if (result) meterTimer = setTimeout(() => meterEl.classList.remove("is-on"), 900);
  }
  function release() {
    const m = meter;
    if (!m) return;
    const x = meterPos(m, performance.now());
    meterEl.style.setProperty("--x", Math.min(1, x).toFixed(4));
    const off = x - (1 - m.green);
    const a = Math.abs(off);
    const grade = a <= m.green ? "green" : a <= m.good ? "good" : "off";
    endMeter(grade, grade === "green" ? "Green" : grade === "good" ? "Good" : off < 0 ? "Early" : "Late");
    shoot(m.side, grade, off, Math.max(0, a - m.good));
  }
  function press(side) {
    if (meter) release();
    else startMeter(side);
  }

  function shoot(side, grade, off, excess) {
    if (!live) return;
    const S = releasePoint();
    const C = V(side * RIM.x, RIM.y, 0);
    const d = Math.hypot(C.x - S.x, C.z - S.z);
    const pMake = d < 6 ? 0.93 : d < 23.75 ? 0.88 - (d - 6) * 0.012 : Math.max(0.05, 0.64 - (d - 23.75) * 0.022);
    const green = grade === "green";
    const T = C.clone();
    if (green) {
      // dead centre
    } else if (rand() < (grade === "good" ? pMake : pMake * 0.15)) {
      T.x += (rand() - 0.5) * 0.12;
      T.z += (rand() - 0.5) * 0.12;
    } else {
      // early falls short, late goes long; the further outside the window, the bigger the miss
      const to = V(C.x - S.x, 0, C.z - S.z).normalize();
      const miss = 0.55 + rand() * 0.35 + Math.min(1.6, excess * 5);
      T.add(rand() < 0.75 ? to.multiplyScalar(Math.sign(off) * miss) : V(-to.z, 0, to.x).multiplyScalar((rand() < 0.5 ? -1 : 1) * miss));
    }
    const t = 0.8 + d * 0.026;
    const b = nextShotBall();
    b.p.copy(S);
    b.prevY = S.y;
    b.v.set((T.x - S.x) / t, (T.y - S.y) / t - 0.5 * G * t, (T.z - S.z) / t);
    b.shot = { side, green, made: false, rim: false, board: false, dist: d, age: 0, told: false };
    b.born = performance.now();
    shots++;
    boardTex.redraw();
  }

  let toastTimer = 0;
  function say(text, tone) {
    toast.textContent = text;
    toast.classList.add("is-on");
    toast.classList.toggle("is-green", tone === "green");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove("is-on"), 1800);
  }

  // ---------- card ----------
  let cardKey = null;
  let pinned = null;
  function cardHtml(key) {
    const [kind, id] = [key.slice(0, key.indexOf(":")), key.slice(key.indexOf(":") + 1)];
    if (kind === "zone") {
      const z = zonesById[id];
      let extra = "";
      if (id === "hoop")
        extra = `<a class="c3-link" href="${esc(D.resume)}" target="_blank" rel="noopener">Resume PDF ↗</a><a class="c3-link" href="mailto:${esc(D.email)}">Email ↗</a>`;
      if (id === "arc")
        extra = shotIds.map((s, i) => `<button type="button" class="c3-link" data-select="shot:${s}">Shot ${i + 1}: ${esc(projectsById[s].name)}</button>`).join("");
      return { eyebrow: `Zone ${z.key} — ${z.label}`, title: cap(z.section), hint: z.hint, href: z.target, go: `Open ${z.section}`, extra };
    }
    const p = projectsById[id];
    const i = shotIds.indexOf(id);
    const eyebrow = kind === "shot" ? `Shot ${i + 1} — three-point arc` : `Banner — ${p.date}`;
    return { eyebrow, title: p.name, hint: p.oneLiner, href: `#project-${p.id}`, go: "Open project", extra: "" };
  }

  function setCard(key) {
    if (key === cardKey) return;
    cardKey = key;
    if (!key) {
      card.classList.remove("is-on");
      return;
    }
    const c = cardHtml(key);
    card.innerHTML = `<p class="eyebrow">(${esc(c.eyebrow)})</p>
      <p class="c3-card-title">${esc(c.title)}</p>
      <p class="c3-card-hint">${esc(c.hint)}</p>
      <div class="c3-card-actions"><a class="c3-go" href="${esc(c.href)}">${esc(c.go)} <span aria-hidden="true">↓</span></a>${c.extra}${
        coarse ? "" : `<span class="c3-enter">or press Enter</span>`
      }</div>`;
    card.classList.add("is-on");
  }

  function zoneAt(x, z) {
    for (let i = 0; i < shotIds.length; i++) if (Math.hypot(x - SHOT_SPOTS[i][0], z - SHOT_SPOTS[i][1]) < SHOT_R) return `shot:${shotIds[i]}`;
    for (const [id, L] of Object.entries(LAYOUT)) if (zonesById[id] && inPoly(x, z, L.poly)) return `zone:${id}`;
    return null;
  }

  function select(key) {
    const go = () => {
      const [kind, id] = [key.slice(0, key.indexOf(":")), key.slice(key.indexOf(":") + 1)];
      if (kind === "project") {
        pinned = { key, x: player.x, z: player.z };
        setCard(key);
        return;
      }
      let stand;
      let look;
      if (kind === "zone") ({ stand, look } = LAYOUT[id]);
      else {
        const [x, z] = SHOT_SPOTS[shotIds.indexOf(id)];
        stand = [x + 0.6, z];
        look = [-RIM.x, RIM.y, 0];
      }
      const a = lookAngles(stand[0], stand[1], look);
      glideTo(stand[0], stand[1], a.yaw, a.pitch, key);
      pinned = { key, x: stand[0], z: stand[1] };
      setCard(key);
      if (kind === "zone" && id === "hoop") glide.then = () => meter || startMeter(1);
    };
    if (live) go();
    else enter().then(go);
  }

  // ---------- section jump ----------
  function jump(target) {
    const node = document.querySelector(target);
    if (!node) return;
    history.pushState(null, "", target);
    const details = node.matches("li") ? node.querySelector("details") : null;
    if (details) details.open = true;
    node.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    let f = node.querySelector("h2[tabindex], summary");
    if (!f) {
      node.setAttribute("tabindex", "-1");
      f = node;
    }
    f.focus({ preventScroll: true });
  }

  // ---------- scroll ----------
  const range = () => track.offsetHeight - sticky.offsetHeight;
  const progress = () => {
    const r = range();
    return r > 0 ? clamp(-track.getBoundingClientRect().top / r, 0, 1) : 1;
  };
  let scrollAnim = null;
  function enter() {
    const target = scrollY + track.getBoundingClientRect().top + range() * (DIVE + 0.04);
    if (reduce) {
      scrollTo({ top: target, behavior: "instant" });
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      if (scrollAnim) scrollAnim.cancel();
      const from = scrollY;
      const dur = clamp(Math.abs(target - from) / 1.1, 700, 3000);
      const t0 = performance.now();
      const cancel = () => {
        removeEventListener("wheel", cancel);
        removeEventListener("touchstart", cancel);
        scrollAnim = null;
        resolve();
      };
      scrollAnim = { cancel };
      addEventListener("wheel", cancel, { passive: true, once: true });
      addEventListener("touchstart", cancel, { passive: true, once: true });
      const step = (now) => {
        if (!scrollAnim) return;
        const k = Math.min(1, (now - t0) / dur);
        scrollTo({ top: lerp(from, target, k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2), behavior: "instant" });
        if (k < 1) requestAnimationFrame(step);
        else cancel();
      };
      requestAnimationFrame(step);
    });
  }

  // ---------- input ----------
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  function hitAt(clientX, clientY) {
    const r = canvas.getBoundingClientRect();
    ndc.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    const hit = raycaster.intersectObjects(pickables, false)[0];
    return hit ? { info: hit.object.userData.pick, point: hit.point } : null;
  }

  let hot = null;
  function setHot(key) {
    hot = key;
    for (const t of tags) t.el.classList.toggle("is-hot", t.key === key);
  }

  function activate(hit) {
    if (!hit) return;
    const { info, point } = hit;
    if (info.type === "zone") select(`zone:${info.id}`);
    else if (info.type === "shot") select(`shot:${info.id}`);
    else if (info.type === "project") select(`project:${info.id}`);
    else if (info.type === "hoop") press(info.side);
    else if (info.type === "floor") {
      const fw = forward();
      const x = clamp(point.x, -BOUNDS.x, BOUNDS.x);
      const z = clamp(point.z, -BOUNDS.z, BOUNDS.z);
      const d = Math.hypot(x - player.x, z - player.z);
      if (d < 1) return;
      pinned = null;
      glideTo(x - fw.x * 0.5, z - fw.z * 0.5);
      glide.dur = reduce ? 0 : clamp(d / 16, 0.35, 2.6);
    }
  }

  let drag = null;
  canvas.addEventListener("pointerdown", (e) => {
    if (!live || (e.pointerType === "mouse" && e.button !== 0)) return;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, lx: e.clientX, ly: e.clientY, moved: false, touch: e.pointerType !== "mouse" };
    canvas.focus({ preventScroll: true });
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!drag) {
      if (!live || e.pointerType !== "mouse") return;
      const hit = hitAt(e.clientX, e.clientY);
      const info = hit?.info;
      const key = info && (info.type === "zone" || info.type === "shot" || info.type === "project") ? `${info.type}:${info.id}` : null;
      if (key !== hot) setHot(key);
      canvas.dataset.cursor = !info ? "" : info.type === "floor" ? "walk" : "pointer";
      return;
    }
    if (e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.lx;
    const dy = e.clientY - drag.ly;
    drag.lx = e.clientX;
    drag.ly = e.clientY;
    if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 5) {
      drag.moved = true;
      if (!drag.touch)
        try {
          canvas.setPointerCapture(drag.id);
        } catch {}
      canvas.classList.add("is-dragging");
    }
    if (!drag.moved) return;
    glide = null;
    const k = drag.touch ? 0.0065 : 0.0045;
    player.yaw += dx * k;
    if (!drag.touch) player.pitch = clamp(player.pitch + dy * k, -1.1, 1.2);
  });
  const endDrag = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const wasClick = !drag.moved && e.type === "pointerup";
    drag = null;
    canvas.classList.remove("is-dragging");
    if (!wasClick) return;
    if (meter) release();
    else activate(hitAt(e.clientX, e.clientY));
  };
  canvas.addEventListener("pointerup", endDrag);
  canvas.addEventListener("pointercancel", endDrag);
  canvas.addEventListener("pointerleave", () => !drag && setHot(null));

  tagsEl.addEventListener("click", (e) => {
    const a = e.target.closest(".c3-tag");
    if (!a) return;
    e.preventDefault();
    select(a.dataset.key);
  });
  tagsEl.addEventListener("pointerover", (e) => setHot(e.target.closest(".c3-tag")?.dataset.key ?? null));
  tagsEl.addEventListener("pointerout", () => setHot(null));

  card.addEventListener("click", (e) => {
    const go = e.target.closest(".c3-go");
    if (go) {
      e.preventDefault();
      jump(go.getAttribute("href"));
      return;
    }
    const sel = e.target.closest("[data-select]");
    if (sel) select(sel.dataset.select);
  });

  hud.addEventListener("click", (e) => {
    const act = e.target.closest("[data-act]")?.dataset.act;
    if (act === "shoot") {
      if (!live) enter().then(() => press());
      else press();
    }
    if (act === "reset") {
      pinned = null;
      held.clear();
      glideTo(START.x, START.z, START.yaw, START.pitch);
    }
  });

  const MOVE_KEYS = new Set(["KeyW", "KeyA", "KeyS", "KeyD", "KeyQ", "KeyE", "ShiftLeft", "ShiftRight"]);
  const FOCUS_KEYS = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"]);
  const onScreen = () => {
    const r = sticky.getBoundingClientRect();
    return r.bottom > innerHeight * 0.4 && r.top < innerHeight * 0.6 && band.offsetParent !== null;
  };
  addEventListener("keydown", (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.target.closest?.("input, textarea, select, [contenteditable]")) return;
    const active = document.activeElement;
    const inBand = band.contains(active);
    const free = inBand || active === document.body || !active;
    if (!onScreen()) return;
    const zone = D.zones.find((z) => z.key === e.key);
    if (zone && free && LAYOUT[zone.id]) {
      e.preventDefault();
      select(`zone:${zone.id}`);
      return;
    }
    if (e.key === "Escape" && meter) {
      e.preventDefault();
      endMeter(null);
      return;
    }
    if (e.key === "Escape" && inBand) {
      if (pinned || cardKey) {
        pinned = null;
        setCard(null);
      } else document.dispatchEvent(new CustomEvent("court:escape"));
      return;
    }
    if (!live) return;
    const onCanvas = active === canvas;
    if (e.code === "Space" && (onCanvas || active === document.body || !active)) {
      e.preventDefault();
      if (!e.repeat) press();
      return;
    }
    if (e.key === "Enter" && onCanvas && cardKey) {
      e.preventDefault();
      jump(cardHtml(cardKey).href);
      return;
    }
    if ((MOVE_KEYS.has(e.code) && free) || (FOCUS_KEYS.has(e.code) && onCanvas)) {
      e.preventDefault();
      held.add(e.code);
    }
  });
  addEventListener("keyup", (e) => held.delete(e.code));
  addEventListener("blur", () => held.clear());

  // ---------- reflection camera ----------
  const mirrorCam = new THREE.PerspectiveCamera();
  const tmpV = V();
  const tmpT = V();
  const rotM = new THREE.Matrix4();
  const BIAS = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
  function renderReflection() {
    camera.updateMatrixWorld();
    rotM.extractRotation(camera.matrixWorld);
    tmpV.setFromMatrixPosition(camera.matrixWorld);
    tmpT.set(0, 0, -1).applyMatrix4(rotM).add(tmpV);
    mirrorCam.position.set(tmpV.x, -tmpV.y, tmpV.z);
    mirrorCam.up.set(0, 1, 0).applyMatrix4(rotM);
    mirrorCam.up.y *= -1;
    mirrorCam.lookAt(tmpT.x, -tmpT.y, tmpT.z);
    mirrorCam.projectionMatrix.copy(camera.projectionMatrix);
    mirrorCam.updateMatrixWorld();
    reflMatrix.copy(BIAS).multiply(mirrorCam.projectionMatrix).multiply(mirrorCam.matrixWorldInverse).multiply(floor.matrixWorld);
    floor.visible = false;
    decalGroup.visible = false;
    renderer.setRenderTarget(reflRT);
    renderer.render(scene, mirrorCam);
    renderer.setRenderTarget(null);
    floor.visible = true;
    decalGroup.visible = true;
  }

  // ---------- frame ----------
  // Reduced motion still scrolls in, but along a short straight descent with no sweep and no zoom.
  const posCurve = new THREE.CatmullRomCurve3(
    reduce
      ? [V(0, 64, 112), V(-4, 46, 88), V(-6, 29, 66), V(-4, 15, 46), V()]
      : [V(0, 230, 280), V(-100, 120, 150), V(-64, 42, 80), V(-22, 14, 47), V()],
    false,
    "centripetal"
  );
  const lookCurve = new THREE.CatmullRomCurve3(
    reduce
      ? [V(0, 0, -6), V(0, 0, -4), V(0, 1, -2), V(0, 3, 0), V()]
      : [V(0, 0, -10), V(0, 0, 0), V(0, 2, 0), V(0, 5, 0), V()],
    false,
    "centripetal"
  );
  const tmpP = V();
  let time = 0;
  let clockTick = 0;
  let w = 0;
  let h = 0;
  let slow = 0;
  // the shadow map only changes when a caster moves (balls, hoops); everything else that casts is static
  let shadowDirty = true;

  function resize() {
    w = sticky.clientWidth;
    h = sticky.clientHeight;
    if (!w || !h) return;
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    // the reflection is faint and fresnel-weighted, so a third of the resolution reads the same
    reflRT?.setSize(Math.round((w * dpr) / 3), Math.round((h * dpr) / 3));
    shadowDirty = true;
  }

  function update(dt) {
    time += dt;
    const p = progress();
    const u = clamp(p / DIVE, 0, 1);
    const e = ease(u);
    progressU = u;
    live = u >= 0.97 && onScreen();
    if (!live) {
      held.clear();
      drag = null;
      if (meter) endMeter(null);
    }
    if (meter) {
      const x = meterPos(meter, performance.now());
      if (x > 1 + HOLD) release();
      else meterEl.style.setProperty("--x", Math.min(1, x).toFixed(4));
    }

    // lights
    let lit = 0;
    for (const b of banks) {
      b.level = smooth(b.at, b.at + 0.05, e);
      lit += b.level / banks.length;
      b.mat.color.setRGB(1, 0.95, 0.86).multiplyScalar(0.05 + b.level * 5);
      b.cone.material.uniforms.uOpacity.value = b.level * (small ? 0.05 : 0.07);
      b.cone.visible = b.level > 0;
    }
    key.intensity = 1.25 * lit;
    for (const f of fills) f.intensity = 0.4 * lit;
    standLight.intensity = 0.3 * lit;
    hemi.intensity = 0.06 + 0.3 * lit;
    ballSpot.intensity = 7 * (1 - 0.9 * lit);
    scene.environmentIntensity = 0.06 + 0.94 * lit;
    for (const d of dimmable) d.mat.color.copy(d.base).multiplyScalar(0.12 + 0.88 * lit);
    scene.fog.near = lerp(260, 90, e);
    scene.fog.far = lerp(620, 260, e);
    reflUniform.value = 0.3 * lit;
    dust.material.opacity = 0.55 * lit;
    dust.visible = lit > 0;
    dust.rotation.y = time * 0.01;
    dust.position.y = Math.sin(time * 0.15) * 0.8;

    // player + camera
    if (live) stepPlayer(dt);
    else stepGlide(dt);
    const speed = Math.hypot(player.vx, player.vz);
    if (!reduce) player.bob += speed * dt * 0.55;
    const bob = reduce ? 0 : Math.sin(player.bob * 2) * 0.07 * Math.min(1, speed / 14);
    const cp = Math.cos(player.pitch);
    const eye = V(player.x, EYE + bob, player.z);
    const look = V(player.x - Math.sin(player.yaw) * cp * 30, EYE + Math.sin(player.pitch) * 30, player.z - Math.cos(player.yaw) * cp * 30);
    const baseFov = camera.aspect < 1 ? 78 : 66;
    if (u < 1) {
      posCurve.points[4].copy(eye);
      lookCurve.points[4].copy(look);
      camera.position.copy(posCurve.getPoint(e));
      camera.lookAt(lookCurve.getPoint(e, tmpP));
      camera.fov = reduce ? baseFov : lerp(34, baseFov, smooth(0.25, 1, e));
    } else {
      camera.position.copy(eye);
      camera.rotation.set(player.pitch, player.yaw, 0);
      camera.fov = baseFov;
    }
    camera.updateProjectionMatrix();

    // tip-off: the centre ball is tossed up as the camera comes down
    if (!tipFree) {
      tipBall.p.set(0, BALL_R + 15 * Math.sin(Math.PI * smooth(0.48, 0.8, e)), 0);
      tipBall.v.set(0, 0, 0);
      if (live) tipFree = true;
    }

    // balls
    const sub = Math.max(1, Math.ceil(dt / (1 / 240)));
    for (const b of balls) {
      if (b.kind === "tip" && !tipFree) {
        if (!b.m.position.equals(b.p)) shadowDirty = true;
        b.m.position.copy(b.p);
        continue;
      }
      const dx = b.p.x - player.x;
      const dz = b.p.z - player.z;
      const dd = Math.hypot(dx, dz);
      if (live && dd < 1.5 && b.p.y < 1.5 && speed > 2) {
        b.v.x += (dx / dd) * speed * 0.12;
        b.v.z += (dz / dd) * speed * 0.12;
        b.v.y += 0.6;
      }
      const before = b.p.clone();
      for (let i = 0; i < sub; i++) stepBall(b, dt / sub);
      const mv = b.p.clone().sub(before);
      const roll = Math.hypot(mv.x, mv.z);
      if (roll > 1e-5) b.m.rotateOnWorldAxis(V(mv.z, 0, -mv.x).normalize(), roll / BALL_R);
      if (mv.lengthSq() > 1e-8 || !b.m.position.equals(b.p)) shadowDirty = true;
      b.m.position.copy(b.p);
      if (b.shot && !b.shot.made && !b.shot.told) {
        b.shot.age += dt;
        if ((b.p.y < RIM.y - 4 && b.v.y < 0 && b.shot.age > 0.4) || b.shot.age > 4) {
          b.shot.told = true;
          say(b.shot.rim ? "Off the rim" : b.shot.board ? "Off the glass" : "Airball");
        }
      }
    }
    ballSpot.target.position.copy(tipBall.p).setY(0);

    // hoops: rim shake + net swish
    for (const s of [-1, 1]) {
      const hp = hoops[s];
      if (hp.shake > 0 || hp.swish > 0) shadowDirty = true;
      hp.shake = Math.max(0, hp.shake - dt * 3);
      hp.swish = Math.max(0, hp.swish - dt * 2.2);
      hp.rim.position.y = RIM.y + Math.sin(time * 60) * 0.03 * hp.shake;
      const k = Math.sin((1 - hp.swish) * Math.PI) * hp.swish;
      hp.net.scale.set(1 - k * 0.15, 1 + k * 0.35, 1 - k * 0.15);
      hp.net.position.y = RIM.y - 0.75 * (1 + k * 0.35);
    }
    stepSplash(dt);

    // ambience
    if (!reduce) {
      crowdUniforms.uTime.value = time;
      for (const r of ribbons) r.offset.x = (r.offset.x + dt * 0.018 * r.repeat.x) % 1;
      for (const b of banners) b.holder.rotation.z = Math.sin(time * 0.6 + b.phase) * 0.015;
    }
    crowdUniforms.uCheer.value = Math.max(0, crowdUniforms.uCheer.value - dt * 0.6);
    if (flashes.t > 0) {
      flashes.t -= dt;
      flashes.tick -= dt;
      if (flashes.tick <= 0 && fanSpots.length) {
        flashes.tick = 0.07;
        const a = flashes.pts.geometry.attributes.position;
        for (let i = 0; i < a.count; i++) {
          const f = fanSpots[Math.floor(Math.random() * fanSpots.length)];
          a.setXYZ(i, f[0], f[1] + 0.6, f[2]);
        }
        a.needsUpdate = true;
      }
      flashes.pts.material.opacity = Math.min(1, flashes.t) * (0.5 + Math.random() * 0.5);
    } else flashes.pts.material.opacity = 0;
    flashes.pts.visible = flashes.pts.material.opacity > 0;

    clockTick -= dt;
    if (clockTick <= 0) {
      clockTick = 1;
      boardTex.redraw();
    }

    // card + decals
    if (live) {
      const here = zoneAt(player.x, player.z);
      if (pinned && !glide && Math.hypot(player.x - pinned.x, player.z - pinned.z) > 5) pinned = null;
      if (!movedSinceSpawn && Math.hypot(player.x - START.x, player.z - START.z) > 2) movedSinceSpawn = true;
      setCard(pinned ? pinned.key : movedSinceSpawn ? here : null);
    } else setCard(null);
    for (const [k, d] of Object.entries(decals)) {
      const target = k === hot ? 1 : k === cardKey ? 0.75 : 0;
      d.level += (target - d.level) * (1 - Math.exp(-10 * dt));
      const pulse = 0.5 + 0.5 * Math.sin(time * 2.4);
      const base = lit * smooth(0.8, 1, u);
      d.fill.visible = base > 0;
      if (d.edge) d.edge.visible = base > 0;
      d.fill.material.opacity = base * (0.03 + 0.02 * pulse + d.level * 0.22);
      if (d.edge) d.edge.material.opacity = base * (0.15 + 0.1 * pulse + d.level * 0.85);
    }

    // DOM overlays
    intro.style.opacity = String(1 - smooth(0.04, 0.3, u));
    intro.style.transform = `translate3d(0, ${-u * 60}px, 0) scale(${1 + u * 0.35})`;
    intro.style.visibility = u > 0.32 ? "hidden" : "";
    cue.style.opacity = String(u >= 0.97 ? 0 : 1 - smooth(0.85, 0.97, u));
    cue.style.setProperty("--p", u.toFixed(3));
    sticky.classList.toggle("is-live", live);
    const tagAlpha = smooth(0.8, 1, u);
    const v = V();
    for (const t of tags) {
      v.copy(t.pos).project(camera);
      const dist = camera.position.distanceTo(t.pos);
      const focused = document.activeElement === t.el;
      let o = v.z > 1 || Math.abs(v.x) > 1.2 || Math.abs(v.y) > 1.2 ? 0 : tagAlpha * smooth(3, 9, dist) * (1 - smooth(120, 180, dist));
      if (t.shot) o *= hot === "zone:arc" || cardKey === "zone:arc" || cardKey === t.key || hot === t.key || dist < 34 ? 1 : 0;
      if (focused) o = Math.max(o, 1);
      const show = o > 0.02;
      if (show !== t.shown) {
        t.shown = show;
        t.el.classList.toggle("is-off", !show);
      }
      if (!show) continue;
      t.el.style.opacity = o.toFixed(3);
      t.el.style.transform = `translate3d(${((v.x * 0.5 + 0.5) * w).toFixed(1)}px, ${((-v.y * 0.5 + 0.5) * h).toFixed(1)}px, 0)`;
    }
  }

  // The floor can only be on screen if some corner of the view points below the horizon.
  function floorInView() {
    camera.updateMatrixWorld();
    const e = camera.matrixWorld.elements;
    const t = Math.tan((camera.fov * Math.PI) / 360);
    return -e[9] - Math.abs(e[5]) * t - Math.abs(e[1]) * t * camera.aspect < 0;
  }

  function render() {
    const mirrored = reflect && reflUniform.value > 0.01 && floorInView();
    if (mirrored) renderReflection();
    if (shadowDirty) {
      renderer.shadowMap.needsUpdate = true;
      shadowDirty = false;
    }
    // the reflection pass has just updated every world matrix
    scene.matrixWorldAutoUpdate = !mirrored;
    renderer.render(scene, camera);
    scene.matrixWorldAutoUpdate = true;
  }

  // Compile shaders off the main thread and upload textures a few at a time, so the first frame doesn't freeze the page.
  let ready = false;
  const nextFrame = () => new Promise((r) => requestAnimationFrame(r));
  // Resolves once the GPU has worked through everything queued so far; the next draw would otherwise block on it.
  async function gpuIdle() {
    const gl = renderer.getContext();
    const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    if (!fence) return;
    gl.flush();
    const t0 = performance.now();
    do await wait(8);
    while (gl.getSyncParameter(fence, gl.SYNC_STATUS) !== gl.SIGNALED && performance.now() - t0 < 1500);
    gl.deleteSync(fence);
  }
  async function warmUp() {
    if (reflect) {
      renderer.setRenderTarget(reflRT);
      const mirrorPrograms = renderer.compileAsync(scene, mirrorCam);
      renderer.setRenderTarget(null);
      await mirrorPrograms;
      await nextFrame();
    }
    await renderer.compileAsync(scene, camera);
    await nextFrame();
    renderer.initTexture(floorTex);
    await gpuIdle();
    for (const t of textures) if (t !== floorTex) renderer.initTexture(t);
    await gpuIdle();
    if (reflect) await firstDraws(renderReflection);
    await firstDraws(() => {
      renderer.shadowMap.needsUpdate = true;
      renderer.render(scene, camera);
    });
    shadowDirty = true;
  }

  // An object's first draw is slow (program setup, buffer upload). Do them all in short slices into a single pixel,
  // including effects that are hidden for now, so nothing hitches when the lights or the reflection come on.
  async function firstDraws(draw) {
    const all = [];
    scene.traverse((o) => (o.isMesh || o.isPoints || o.isLine || o.isSprite) && all.push(o));
    for (let i = 0; i < all.length; ) {
      const t0 = performance.now();
      const saved = all.map((o) => [o.visible, o.frustumCulled]);
      for (const o of all) {
        o.layers.disableAll();
        o.visible = true;
        o.frustumCulled = false;
      }
      renderer.setScissor(0, 0, 1, 1);
      renderer.setScissorTest(true);
      reflRT?.scissor.set(0, 0, 1, 1);
      if (reflRT) reflRT.scissorTest = true;
      try {
        while (i < all.length && performance.now() - t0 < 8) {
          const batch = all.slice(i, (i += 4));
          for (const o of batch) o.layers.enable(0);
          draw();
          for (const o of batch) o.layers.disableAll();
        }
      } finally {
        renderer.setScissorTest(false);
        if (reflRT) reflRT.scissorTest = false;
        all.forEach((o, k) => {
          o.layers.set(0);
          [o.visible, o.frustumCulled] = saved[k];
        });
      }
      await nextFrame();
    }
  }

  let running = false;
  let last = 0;
  let raf = 0;
  function frame(now) {
    if (!running) return;
    raf = requestAnimationFrame(frame);
    // ~60fps ceiling: 120/144Hz screens would otherwise render the whole arena twice as often
    if (now - last < 12) return;
    const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
    last = now;
    // drop resolution on slow machines rather than stutter
    slow = ready && dt > 1 / 38 ? slow + 1 : Math.max(0, slow - 2);
    if (slow > 45 && dpr > 1) {
      dpr = Math.max(1, dpr - 0.25);
      slow = 0;
      resize();
    }
    try {
      update(dt);
      if (ready) render();
    } catch (err) {
      running = false;
      console.warn("court3d: render loop stopped", err);
    }
  }
  const start = () => {
    if (running) return;
    running = true;
    last = performance.now();
    raf = requestAnimationFrame(frame);
  };
  const stop = () => {
    running = false;
    cancelAnimationFrame(raf);
  };

  // ---------- mount (last, so a failure above leaves the CSS court untouched) ----------
  const head = band.querySelector(".sec-head");
  const oldH = band.offsetHeight;
  const wasAbove = band.getBoundingClientRect().bottom < 0;
  band.classList.add("is-webgl");
  if (reduce) band.classList.add("is-calm");
  if (head) {
    head.classList.add("is-in");
    intro.append(head);
  }
  sticky.append(canvas, el("div", "c3-vignette"), tagsEl, intro, cue, cross, meterEl, toast, card, hud);
  track.append(sticky);
  band.querySelector(".court-stage").after(track);
  if (wasAbove) scrollBy({ top: band.offsetHeight - oldH, behavior: "instant" });

  new ResizeObserver(resize).observe(sticky);
  resize();
  new IntersectionObserver((entries) => (entries.some((x) => x.isIntersecting) ? start() : stop())).observe(track);
  Promise.race([warmUp(), wait(4000)])
    .catch((err) => console.warn("court3d: warm-up skipped", err))
    .then(() => (ready = true));
  if (document.fonts && !fontsReady) {
    const repaint = () => redraws.forEach((r) => r());
    document.fonts.addEventListener?.("loadingdone", repaint);
    Promise.race([document.fonts.ready, wait(3000)]).then(repaint);
  }

  return {
    tipOff() {
      enter();
    },
  };
}
