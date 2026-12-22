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
// the dive ends beyond the top of the arc, square to the left hoop, with the sun going down behind it
const START = { x: -6, z: 13, yaw: Math.atan2(35.75, 13), pitch: 0.03 };
const ACCENT = 0xd9520f;
const HILITE = 0xfff1d6; // zone highlights: cream, because half the floor is already orange
const INK = 0x1d1420;
const HAND_COLOR = 0xb9784c;
const LINE = "#fbf6ec";
const SANS = '"Inter Tight", "Inter", system-ui, sans-serif';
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
const CANVAS_FONTS = [500, 600, 700, 800, 900].map((w) => `${w} 40px ${SANS}`);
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

  // evening haze: the fog and sky start near night at the top of the dive and warm up as the lights come on
  const HAZE = new THREE.Color(0xd97350);
  // The dive opens on the page's own background colour (--page-bg of the current theme), and dusk fades in from there.
  const OPENING = { dark: new THREE.Color(0x131312), light: new THREE.Color(0xeae8e1) };
  const duskUniform = { value: 0 };
  const groundUniform = { value: 1 }; // 0 = the ground is still blank page, 1 = drawn (light theme only)
  const openingUniform = { value: new THREE.Vector3() }; // the same colour as sRGB, for the unlit sky
  const darkQuery = matchMedia("(prefers-color-scheme: dark)");
  let theme;
  const syncTheme = () => {
    theme = document.documentElement.dataset.theme || (darkQuery.matches ? "dark" : "light");
    const c = OPENING[theme].getHex();
    openingUniform.value.set((c >> 16) & 255, (c >> 8) & 255, c & 255).divideScalar(255);
  };
  syncTheme();
  darkQuery.addEventListener("change", syncTheme);
  new MutationObserver(syncTheme).observe(document.documentElement, { attributeFilter: ["data-theme"] });
  const scene = new THREE.Scene();
  scene.background = HAZE.clone();
  scene.fog = new THREE.Fog(HAZE, 90, 700);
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

  // ---------- cartoon look ----------
  // Snaps a lit material's brightness to a few flat steps. `mix` < 1 keeps some of the smooth shading.
  const toon = (mat, steps = 3.5, mix = 1) => {
    const inner = mat.onBeforeCompile;
    const key = `toon ${steps} ${mix} ${mat.customProgramCacheKey()}`;
    mat.onBeforeCompile = (sh, r) => {
      inner.call(mat, sh, r);
      sh.fragmentShader = sh.fragmentShader.replace(
        "#include <opaque_fragment>",
        `{
          const vec3 LUM = vec3(0.3, 0.6, 0.1);
          float i = dot(outgoingLight, LUM) / max(dot(diffuseColor.rgb, LUM), 0.004);
          float q = i * float(${steps});
          float k = (floor(q) + smoothstep(1.0 - max(fwidth(q), 0.02), 1.0, fract(q)) + 0.45) / float(${steps});
          outgoingLight *= mix(1.0, k / max(i, 0.001), float(${mix}));
        }
        #include <opaque_fragment>`
      );
    };
    mat.customProgramCacheKey = () => key;
    return mat;
  };
  // Ink outline: the same mesh again, pushed outwards and drawn inside-out. Boxes grow from their corners, everything
  // else along its normals, and the line thickens with distance so it stays about as wide on screen.
  const inks = [];
  const inkMat = (grow, vertex = "") => {
    const m = new THREE.MeshBasicMaterial({ color: INK, side: 1 /* BackSide */ });
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, crowdUniforms);
      sh.vertexShader =
        "uniform float uTime;\nuniform float uCheer;\n" +
        sh.vertexShader.replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>
          ${vertex}
          vec4 inkAt = vec4(0.0, 0.0, 0.0, 1.0);
          #ifdef USE_INSTANCING
            inkAt = instanceMatrix * inkAt;
          #endif
          transformed += ${grow} * (0.012 + 0.0011 * length((modelViewMatrix * inkAt).xyz));`
        );
    };
    m.customProgramCacheKey = () => `ink ${grow} ${vertex}`;
    return m;
  };
  const crowdUniforms = { uTime: { value: 0 }, uCheer: { value: 0 } };
  const CROWD_BOB = `float ph = instanceMatrix[3].x * 0.37 + instanceMatrix[3].z * 0.23;
          transformed.y += sin(uTime * 1.7 + ph) * 0.05 + max(0.0, sin(uTime * 10.0 + ph * 3.0)) * uCheer * 1.2;`;
  const inkBox = inkMat("sign(position)");
  const inkRound = inkMat("normalize(normal)");
  const inkFan = inkMat("normalize(normal)", CROWD_BOB);
  const ink = (mesh, mat = mesh.geometry.type === "BoxGeometry" ? inkBox : inkRound) => {
    let o;
    if (mesh.isInstancedMesh) {
      o = new THREE.InstancedMesh(mesh.geometry, mat, mesh.count);
      o.instanceMatrix = mesh.instanceMatrix;
      if (mesh.boundingSphere) o.boundingSphere = mesh.boundingSphere.clone();
    } else o = new THREE.Mesh(mesh.geometry, mat);
    inks.push(o);
    mesh.add(o);
    return mesh;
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
    // painted blacktop: big flat shapes that follow the arcs, with the lines on top
    g.fillStyle = "#3b3a44";
    g.fillRect(0, 0, W, H);
    const disc = (x, rad, color) => {
      g.fillStyle = color;
      g.beginPath();
      g.arc(X(x), Z(0), rad * k, 0, Math.PI * 2);
      g.fill();
    };
    g.save();
    g.beginPath();
    g.rect(X(-47), Z(-25), 94 * k, 50 * k);
    g.clip();
    g.fillStyle = "#24506b";
    g.fillRect(0, 0, W, H);
    disc(-47, 33, "#e8a23a");
    disc(-47, 25.5, "#d9541e");
    disc(47, 33, "#e9dcc3");
    disc(47, 25.5, "#d9541e");
    disc(0, 13, "#e8a23a");
    disc(0, 9, "#e9dcc3");
    disc(0, 6, "#e39a63");
    g.restore();
    for (let i = 0; i < 26000; i++) {
      g.fillStyle = r() < 0.5 ? "rgba(0,0,0,0.1)" : "rgba(255,255,255,0.07)";
      const grit = (1 + r() * 3) * (W / 4096);
      g.fillRect(r() * W, r() * H, grit, grit);
    }

    g.fillStyle = "rgba(36, 40, 58, 0.9)";
    g.fillRect(X(-47), Z(-8), 19 * k, 16 * k);
    g.fillRect(X(28), Z(-8), 19 * k, 16 * k);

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
    g.font = `600 ${0.62 * k}px ${SANS}`;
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
  toon(floorMat, 5, 0.35);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(FW, FD).rotateX(-Math.PI / 2), floorMat);
  floor.receiveShadow = true;
  scene.add(pick(floor, { type: "floor" }));

  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(700, 700).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: 0x4a3340, roughness: 0.95 })
  );
  ground.position.y = -0.03;
  ground.material.onBeforeCompile = (sh) => {
    sh.uniforms.uDrawn = groundUniform;
    sh.uniforms.uOpening = openingUniform;
    sh.fragmentShader =
      "uniform float uDrawn;\nuniform vec3 uOpening;\n" +
      sh.fragmentShader.replace("#include <dithering_fragment>", "#include <dithering_fragment>\ngl_FragColor.rgb = mix(uOpening, gl_FragColor.rgb, uDrawn);");
  };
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
      new THREE.MeshBasicMaterial({ color: HILITE, transparent: true, opacity: 0, depthWrite: false, toneMapped: false })
    );
    const pts = L.poly.map(([x, z]) => V(x, 0.01, z));
    const edge = new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints(pts),
      new THREE.LineBasicMaterial({ color: HILITE, transparent: true, opacity: 0, toneMapped: false })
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
      new THREE.MeshBasicMaterial({ color: HILITE, transparent: true, opacity: 0, depthWrite: false, toneMapped: false })
    );
    for (const m of [ring, dot, fill]) m.position.set(x, 0.015, z);
    decalGroup.add(ring, dot, pick(fill, { type: "shot", id }));
    decals[`shot:${id}`] = { fill, ring, level: 0 };
  });

  // ---------- lights ----------
  const hemi = new THREE.HemisphereLight(0xd8b0b8, 0x5a3440, 0);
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

  // light banks: floodlight panels on the overhead frame; they switch on one by one during the dive
  const BANKS = [
    [-30, -14],
    [0, -14],
    [30, -14],
    [-30, 14],
    [0, 14],
    [30, 14],
  ];
  const banks = BANKS.map(([x, z], i) => {
    const mat = new THREE.MeshBasicMaterial({ color: 0x000000 });
    const panel = new THREE.Mesh(new THREE.BoxGeometry(9, 0.6, 5), mat);
    panel.position.set(x, 78, z);
    scene.add(panel);
    return { mat, at: 0.05 + i * 0.04, level: 0 };
  });
  // open-air steel frame: four masts in the corners between the stands, carrying the lights, scoreboard and banners
  const truss = toon(new THREE.MeshLambertMaterial({ color: 0x5b4460 }));
  for (const [w, h, d, x, y, z] of [
    ...[-38, -14, 14].map((z) => [180, 1.2, 1.2, 0, 79.2, z]),
    ...[-1, 1].flatMap((s) => [
      [1.4, 1.4, 146, s * 90, 79.2, 0],
      [1.8, 80, 1.8, s * 90, 40, -72],
      [1.8, 80, 1.8, s * 90, 40, 72],
      [0.7, 0.7, 28, s * 5, 79.2, 0],
    ]),
  ]) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), truss);
    m.position.set(x, y, z);
    scene.add(ink(m));
  }

  // ---------- sky, sun and skyline ----------
  const sky = new THREE.Group();
  const skyParts = [];
  {
    const [c, g] = makeCanvas(4, 1024);
    const grad = g.createLinearGradient(0, 0, 0, 1024);
    for (const [at, color] of [
      [0, "#1b2350"],
      [0.24, "#40305f"],
      [0.36, "#7a3f68"],
      [0.43, "#c25a58"],
      [0.475, "#ee8a50"],
      [0.5, "#f7b861"],
      [1, "#f7b861"],
    ])
      grad.addColorStop(at, color);
    g.fillStyle = grad;
    g.fillRect(0, 0, 4, 1024);
    const flat = (opts) => {
      const m = new THREE.MeshBasicMaterial({ fog: false, toneMapped: false, ...opts });
      m.onBeforeCompile = (sh) => {
        sh.uniforms.uDusk = duskUniform;
        sh.uniforms.uOpening = openingUniform;
        sh.fragmentShader =
          "uniform float uDusk;\nuniform vec3 uOpening;\n" +
          sh.fragmentShader.replace("#include <colorspace_fragment>", "#include <colorspace_fragment>\ngl_FragColor.rgb = mix(uOpening, gl_FragColor.rgb, uDusk);");
      };
      skyParts.push({ mat: m, base: m.color.clone() });
      return m;
    };
    const dome = new THREE.Mesh(new THREE.SphereGeometry(400, 32, 24), flat({ map: texOf(c), side: 1, depthWrite: false }));
    dome.renderOrder = 4; // after everything opaque, so covered sky is never shaded
    sky.add(dome);
    // the sun sits just right of the left hoop as seen from where the dive ends
    const at = V(-370, 78, -92);
    const sun = new THREE.Mesh(new THREE.CircleGeometry(38, 48), flat({ color: 0xffdf9a, depthWrite: false }));
    sun.position.copy(at);
    sun.lookAt(0, 20, 0);
    sun.renderOrder = 5;
    sky.add(sun);
    scene.add(sky);

    const r = rng(21);
    const box = new THREE.BoxGeometry(1, 1, 1);
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const windows = [];
    const layer = (n, dist, low, vary, color, lit) => {
      const mesh = new THREE.InstancedMesh(box, flat({ color }), n);
      for (let i = 0; i < n; i++) {
        const a = ((i + r() * 0.5) / n) * Math.PI * 2;
        const h = low + r() * vary;
        const wide = 11 + r() * 13;
        q.setFromAxisAngle(V(0, 1, 0), -a);
        const p = V(Math.cos(a) * dist, h / 2 - 1, Math.sin(a) * dist);
        mesh.setMatrixAt(i, m4.compose(p, q, V(wide, h, wide)));
        if (!lit) continue;
        for (let y = 5; y < h - 4; y += 4.6)
          for (let z = -wide / 2 + 2.4; z < wide / 2 - 1.4; z += 3.4)
            if (r() < 0.2) windows.push(new THREE.Matrix4().compose(V(-wide / 2 - 0.1, y - h / 2, z).applyQuaternion(q).add(p), q, V(0.2, 2, 1.5)));
      }
      mesh.renderOrder = 3;
      scene.add(mesh);
    };
    layer(44, 235, 42, 52, 0x7d4058);
    layer(48, 178, 20, 40, 0x35213f, true);
    const lights = new THREE.InstancedMesh(box, flat({ color: 0xffcb74 }), windows.length);
    windows.forEach((m, i) => lights.setMatrixAt(i, m));
    lights.renderOrder = 3;
    scene.add(lights);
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
    const stepMesh = new THREE.InstancedMesh(box, toon(new THREE.MeshLambertMaterial({ color: 0x4a3040 })), steps.length);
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
    const seatMat = toon(new THREE.MeshLambertMaterial({ color: 0x7a3020 }));
    for (const list of sections(seats)) {
      const mesh = new THREE.InstancedMesh(seatGeo, seatMat, list.length);
      list.forEach(([x, h, z], i) => mesh.setMatrixAt(i, m4.makeTranslation(x, h + 0.45, z)));
      mesh.renderOrder = 1;
      scene.add(mesh);
    }
    // Fans are one capsule each; skin, hair and a face are painted on in the shader from where the pixel sits on it.
    const fanMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    fanMat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, crowdUniforms);
      sh.vertexShader =
        "uniform float uTime;\nuniform float uCheer;\nvarying vec3 vFan;\nvarying float vWho;\n" +
        sh.vertexShader.replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>
          ${CROWD_BOB}
          vFan = position;
          vWho = fract(sin(ph * 91.7) * 4375.5);`
        );
      sh.fragmentShader =
        "varying vec3 vFan;\nvarying float vWho;\n" +
        sh.fragmentShader
          .replace(
            "#include <color_fragment>",
            `#include <color_fragment>
          vec3 skin = vWho < 0.25 ? vec3(0.26, 0.12, 0.06) : vWho < 0.5 ? vec3(0.5, 0.25, 0.12) : vWho < 0.75 ? vec3(0.72, 0.42, 0.24) : vec3(0.86, 0.58, 0.4);
          float h = fract(vWho * 13.0);
          vec3 hair = h < 0.2 ? vec3(0.62, 0.13, 0.02) : h < 0.32 ? vec3(0.8, 0.76, 0.66) : vec3(0.03, 0.02, 0.02);
          if (vFan.y > 0.12) diffuseColor.rgb = skin;
          if (vFan.y > 0.82 || (vFan.z < -0.02 && vFan.y > 0.3)) diffuseColor.rgb = hair;
          if (vFan.z > 0.0) {
            vec2 eye = vec2(abs(vFan.x) - 0.19, (vFan.y - 0.52) * 0.75);
            float smile = abs(length(vec2(vFan.x, vFan.y - 0.4)) - 0.17);
            if (dot(eye, eye) < 0.0062 || (smile < 0.028 && vFan.y < 0.33)) diffuseColor.rgb = vec3(0.02, 0.01, 0.01);
          }`
          )
          .replace("#include <opaque_fragment>", "outgoingLight *= 1.35;\n#include <opaque_fragment>");
    };
    fanMat.customProgramCacheKey = () => "fan";
    toon(fanMat);
    const fanGeo = new THREE.CapsuleGeometry(0.55, 1.1, small ? 3 : 5, small ? 10 : 14);
    const palette = ["#c2410c", "#d9541e", "#eae8e1", "#eae8e1", "#e8a23a", "#2f6685", "#4a2b4a", "#8b2f0c"].map(
      (c) => new THREE.Color(c)
    );
    const up = V(0, 1, 0);
    const turn = new THREE.Quaternion(); // everyone faces the court
    for (const list of sections(fanSpots)) {
      const mesh = new THREE.InstancedMesh(fanGeo, fanMat, list.length);
      list.forEach(([x, y, z, t], i) => {
        const sc = 0.9 + t * 0.2;
        const onX = Math.abs(z) > 47 && Math.abs(x) < 63;
        turn.setFromAxisAngle(up, onX ? (z > 0 ? Math.PI : 0) : x > 0 ? -Math.PI / 2 : Math.PI / 2);
        m4.compose(V(x, y, z), turn, V(sc, sc, sc));
        mesh.setMatrixAt(i, m4);
        mesh.setColorAt(i, palette[Math.floor(t * 997) % palette.length]);
      });
      mesh.computeBoundingSphere();
      mesh.boundingSphere.radius += 1.5; // the shader makes them jump
      scene.add(small ? mesh : ink(mesh, inkFan));
    }
    stepMesh.renderOrder = 2;
    scene.add(stepMesh);
  }

  const ribbonItems = D.ribbon.map((s) => String(s).toUpperCase());
  const ribbonTex = (() => {
    const [mc, mg] = makeCanvas(8, 8);
    mg.font = `700 100px ${SANS}`;
    const unit = `${ribbonItems.join("   ●   ")}   ●   `;
    const size = Math.min(64, Math.floor((4000 / mg.measureText(unit).width) * 100));
    mc.remove?.();
    const ch = Math.round(size * 1.75);
    mg.font = `700 ${size}px ${SANS}`;
    const cw = Math.ceil(mg.measureText(unit).width);
    const t = drawn(cw, ch, (g, w, h) => {
      g.fillStyle = "#070707";
      g.fillRect(0, 0, w, h);
      g.font = `700 ${size}px ${SANS}`;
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
    g.font = `700 128px ${SANS}`;
    g.fillText(clockFmt.format(new Date()), w / 2, 232);
    g.fillStyle = "#9d9a91";
    g.font = `600 24px ${SANS}`;
    g.fillText(`${city} TIME`, w / 2, 320);
    const cols = [
      ["MAKES", String(makes).padStart(2, "0")],
      ["SHOTS", String(shots).padStart(2, "0")],
      ["FG", shots ? `${Math.round((makes / shots) * 100)}%` : "--"],
    ];
    cols.forEach(([label, val], i) => {
      const x = (w / 3) * (i + 0.5);
      g.fillStyle = "#9d9a91";
      g.font = `600 24px ${SANS}`;
      g.fillText(label, x, 400);
      g.fillStyle = i === 0 ? "#ff7a3a" : LINE;
      g.font = `700 76px ${SANS}`;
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
    const shell = toon(new THREE.MeshLambertMaterial({ color: 0x2c2032 }));
    sb.add(ink(new THREE.Mesh(new THREE.BoxGeometry(16, 9, 16), [screen, screen, shell, shell, screen, screen])));
    const cap = new THREE.Mesh(new THREE.BoxGeometry(12, 3, 12), shell);
    cap.position.y = 6;
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xe0571a, toneMapped: false });
    const ring = new THREE.Mesh(new THREE.BoxGeometry(16.6, 0.7, 16.6), ringMat);
    ring.position.y = -4.9;
    const ring2 = ring.clone();
    ring2.position.y = 4.9;
    for (const m of [cap, ring, ring2]) sb.add(ink(m));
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
      g.font = `600 30px ${SANS}`;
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
      g.font = `500 28px ${SANS}`;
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
    for (const side of [-1, 1]) {
      const wire = new THREE.Mesh(new THREE.BoxGeometry(0.12, 17, 0.12), truss);
      wire.position.set(side * (w / 2), 8.5, 0);
      holder.add(wire);
    }
    holder.add(ink(rod), pick(mesh, { type: "project", id: p.id }));
    scene.add(holder);
    return { holder, phase: i * 1.3 };
  });

  // ---------- hoops ----------
  const darkMetal = toon(new THREE.MeshStandardMaterial({ color: 0x3a2c40, roughness: 0.9 }));
  const padMat = toon(new THREE.MeshStandardMaterial({ color: 0xc2410c, roughness: 0.9 }));
  const white = toon(new THREE.MeshStandardMaterial({ color: 0xf4f1ea, roughness: 0.9 }));
  const glass = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.16, envMapIntensity: 1.6 });
  const rimMat = () => toon(new THREE.MeshStandardMaterial({ color: 0xe0571a, roughness: 0.9 }));
  const netTex = drawn(512, 256, (g, w, h) => {
    g.strokeStyle = g.fillStyle = "#fff";
    g.lineWidth = 11;
    g.lineCap = "round";
    const cell = w / 8;
    for (let i = -2; i < 10; i++)
      for (const lean of [2, -2]) {
        g.beginPath();
        g.moveTo(i * cell, 0);
        g.lineTo((i + lean) * cell, h);
        g.stroke();
      }
    g.fillRect(0, 0, w, 10);
    g.fillRect(0, h - 10, w, 10);
  });
  const netMat = new THREE.MeshBasicMaterial({ map: netTex, color: 0xf6f1e6, transparent: true, side: THREE.DoubleSide, depthWrite: false });
  const hoops = {};
  for (const s of [-1, 1]) {
    const g = new THREE.Group();
    const info = { type: "hoop", side: s };
    const add = (geo, mat, x, y, z, shadow = true) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x * s, y, z);
      m.castShadow = shadow;
      g.add(mat === glass ? m : ink(m));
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
    add(new THREE.BoxGeometry(0.7, 0.15, 0.45), rimMat(), BOARD.x - 0.55, RIM.y, 0);
    const rim = add(new THREE.TorusGeometry(RIM.r, 0.075, 10, 40).rotateX(Math.PI / 2), rimMat(), RIM.x, RIM.y, 0);
    const net = new THREE.Mesh(new THREE.CylinderGeometry(RIM.r, 0.45, 1.5, 24, 1, true), netMat);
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
    const cushion = new THREE.InstancedMesh(new THREE.BoxGeometry(2.1, 0.35, 2), toon(new THREE.MeshStandardMaterial({ color: 0xa8380f, roughness: 0.9 })), n);
    const back = new THREE.InstancedMesh(new THREE.BoxGeometry(2.1, 2.4, 0.3), toon(new THREE.MeshStandardMaterial({ color: 0xa8380f, roughness: 0.9 })), n);
    const m4 = new THREE.Matrix4();
    for (let i = 0; i < n; i++) {
      const x = -16.5 + i * 3;
      frame.setMatrixAt(i, m4.makeTranslation(x, 0.75, -31));
      cushion.setMatrixAt(i, m4.makeTranslation(x, 1.68, -31));
      back.setMatrixAt(i, m4.makeTranslation(x, 3, -32));
    }
    for (const m of [frame, cushion, back]) {
      m.castShadow = true;
      scene.add(pick(ink(m), { type: "zone", id: "bench" }));
    }
    const cooler = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 2.2, 24), padMat);
    cooler.position.set(20, 3.6, -31);
    const table = new THREE.Mesh(new THREE.BoxGeometry(3, 2.5, 2.4), darkMetal);
    table.position.set(20, 1.25, -31);
    cooler.castShadow = table.castShadow = true;
    scene.add(pick(ink(cooler), { type: "zone", id: "bench" }), pick(ink(table), { type: "zone", id: "bench" }));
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
  const ballMat = toon(new THREE.MeshStandardMaterial({ map: ballTex, roughness: 0.9 }));
  const balls = [];
  const addBall = (x, y, z, kind = "loose") => {
    const m = new THREE.Mesh(ballGeo, ballMat);
    m.castShadow = true;
    m.position.set(x, y, z);
    scene.add(ink(m));
    const b = { m, p: V(x, y, z), v: V(), shot: null, kind, prevY: y };
    balls.push(b);
    return b;
  };
  const tipBall = addBall(0, BALL_R, 0, "tip");
  let tipFree = false;
  addBall(44, BALL_R, 23);
  addBall(40.5, BALL_R, 21.5);

  // ---------- the visitor's hands ----------
  // Two cartoon hands in hoodie sleeves plus the ball they hold, posed in camera space every frame.
  const rig = (() => {
    const group = new THREE.Group();
    scene.add(group);
    const parts = [];
    const add = (mesh) => {
      parts.push(ink(mesh));
      group.add(mesh);
      return mesh;
    };
    const merge = (geos) => {
      const flat = geos.map((g) => g.toNonIndexed());
      const out = new THREE.BufferGeometry();
      for (const name of ["position", "normal"]) {
        const arrays = flat.map((g) => g.attributes[name].array);
        const all = new Float32Array(arrays.reduce((n, a) => n + a.length, 0));
        arrays.reduce((at, a) => (all.set(a, at), at + a.length), 0);
        out.setAttribute(name, new THREE.BufferAttribute(all, 3));
      }
      return out;
    };
    // Hand space: wrist at the origin, fingers along +y, palm facing +z, moulded round a ball centred on GRIP.
    const handGeo = (thumbSide) => {
      const bones = [];
      const on = (reach, fan, lift = 0.055) => {
        const k = BALL_R + lift;
        return V(GRIP.x + k * Math.sin(reach) * Math.sin(fan), GRIP.y + k * Math.sin(reach) * Math.cos(fan), GRIP.z - k * Math.cos(reach));
      };
      const bone = (a, b, radius) => {
        const g = new THREE.CapsuleGeometry(radius, a.distanceTo(b), 4, 10);
        g.applyMatrix4(new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), b.clone().sub(a).normalize()), V(1, 1, 1)));
        bones.push(g);
      };
      const palm = new THREE.SphereGeometry(1, 18, 12);
      palm.applyMatrix4(new THREE.Matrix4().makeScale(0.185, 0.2, 0.09).setPosition(0, 0.19, 0.01));
      bones.push(palm);
      bone(V(0, -0.12, 0), V(0, 0.1, 0), 0.1);
      [-0.62, -0.2, 0.2, 0.6].forEach((fan, i) => {
        const long = [0.9, 1, 0.97, 0.8][thumbSide > 0 ? 3 - i : i];
        const p = [0.42, 0.86 * long + 0.05, 1.3 * long].map((reach) => on(reach, fan));
        bone(V(fan * 0.13, 0.12, 0), p[0], 0.078); // back of the hand
        bone(p[0], p[1], 0.062);
        bone(p[1], p[2], 0.056);
      });
      const t = [on(0.5, thumbSide * 2.1), on(0.72, thumbSide * 1.65), on(1.02, thumbSide * 1.42)];
      bone(t[0], t[1], 0.072);
      bone(t[1], t[2], 0.062);
      return merge(bones);
    };
    const GRIP = V(0, 0.3, BALL_R + 0.09);
    // mostly flat colour: the fingers are separate shapes, and full shading would show where they meet
    const skin = new THREE.MeshLambertMaterial({ color: HAND_COLOR, emissive: HAND_COLOR, emissiveIntensity: 0.8 });
    skin.color.multiplyScalar(0.16);
    const sleeve = toon(new THREE.MeshLambertMaterial({ color: 0x8f8a86, emissive: 0x8f8a86, emissiveIntensity: 0.12 }));
    const armGeo = new THREE.CylinderGeometry(0.135, 0.225, 2.4, 20).translate(0, -1.2 - 0.12, 0);
    const cuffGeo = new THREE.CylinderGeometry(0.155, 0.16, 0.2, 20).translate(0, -0.2, 0);
    const side = (x) => {
      const hand = add(new THREE.Mesh(handGeo(-x), skin));
      const arm = add(new THREE.Mesh(merge([armGeo, cuffGeo]), sleeve));
      return { hand, arm, p: V(x, -4, -1.6), q: new THREE.Quaternion(), elbow: V(x * 0.9, -5, -0.4) };
    };
    const ball = add(new THREE.Mesh(ballGeo, ballMat));
    ball.position.set(0.9, -4, -2.4);
    return { group, parts, ball, right: side(1), left: side(-1), GRIP, back: V(0, 0, 0), held: true };
  })();

  // Poses. A hand either cups the ball (`cup`: which side of the ball the palm is on) or floats free (`at` + `palm`).
  // Directions are in camera space: +x right, +y up, -z away from the eyes.
  const POSES = {
    // ready position, low and to the right so it stays clear of the court
    hold: {
      ball: [0.95, -1.42, -2.55],
      right: { cup: [0.8, -0.3, 0.52], fingers: [0.1, 0.35, -1], elbow: [1.7, -2.7, -0.7] },
      left: { cup: [-0.86, -0.2, 0.45], fingers: [0.05, 0.3, -1], elbow: [-0.5, -2.9, -0.7] },
    },
    dribble: {
      ball: [1.1, -1.75, -2.5],
      right: { cup: [0.1, 1, 0.25], fingers: [-0.1, -0.1, -1], elbow: [1.9, -2.2, -0.6] },
      left: { at: [-1.5, -2.6, -1.8], palm: [0.6, -0.5, -0.3], fingers: [0.2, 0.2, -1], elbow: [-1.7, -3.4, -0.4] },
    },
    // set point: ball above the brow, shooting hand behind and under it, guide hand on the side.
    // Everything stays right of centre so the rim is never covered while aiming.
    set: {
      ball: [0.78, 0.72, -2],
      right: { cup: [0.18, -0.6, 0.78], fingers: [0, 1, 0.3], elbow: [1.2, -1.35, -1.2] },
      left: { cup: [-1, -0.12, 0.2], fingers: [0.1, 1, 0.05], elbow: [0.12, -1.8, -1.2] },
    },
    // follow-through: arm long, wrist snapped over, guide hand left behind
    follow: {
      right: { at: [0.56, 0.92, -2.6], palm: [0, -0.86, 0.5], fingers: [-0.12, -0.5, -0.86], elbow: [1.15, -1, -1.3] },
      left: { at: [-0.72, -0.1, -2.1], palm: [1, 0, -0.1], fingers: [0.1, 1, -0.35], elbow: [-1.1, -1.9, -1] },
    },
    // layup: gather on the hip, then one long arm with the ball sitting on the palm
    gather: {
      ball: [0.5, -1.02, -2.1],
      right: { cup: [0.8, -0.5, 0.35], fingers: [-0.1, 0.5, -1], elbow: [1.35, -2.4, -0.6] },
      left: { cup: [-0.9, 0.15, 0.4], fingers: [0.2, 0.4, -1], elbow: [-0.95, -2.3, -0.6] },
    },
    reach: {
      ball: [0.5, 0.8, -2.15],
      right: { cup: [0.1, -1, 0.3], fingers: [-0.05, 0.35, -1], elbow: [0.95, -1.4, -0.9] },
      left: { at: [-1.2, -1.15, -1.9], palm: [0.5, -0.6, -0.5], fingers: [0.3, 0.5, -1], elbow: [-1.6, -2.6, -0.5] },
    },
    finish: {
      right: { at: [0.42, 1.0, -2.35], palm: [-0.05, 0.45, -0.9], fingers: [-0.08, 0.95, 0.42], elbow: [0.95, -1.1, -1] },
      left: { at: [-1.25, -1.35, -1.8], palm: [0.5, -0.6, -0.5], fingers: [0.3, 0.4, -1], elbow: [-1.6, -2.8, -0.5] },
    },
  };
  const mirrorVec = ([x, y, z]) => [-x, y, z];
  const mirrorHand = (h) => Object.fromEntries(Object.entries(h).map(([k, v]) => [k, mirrorVec(v)]));
  const mirrorPose = (P) => ({ ...(P.ball && { ball: mirrorVec(P.ball) }), right: mirrorHand(P.left), left: mirrorHand(P.right) });

  const basis = new THREE.Matrix4();
  const wantQ = new THREE.Quaternion();
  const UP = V(0, 1, 0);
  function poseHand(side, h, ballAt, k, squeeze) {
    const palm = h.cup ? V(-h.cup[0], -h.cup[1], -h.cup[2]).normalize() : V(...h.palm).normalize();
    const fingers = V(...h.fingers);
    fingers.addScaledVector(palm, -fingers.dot(palm)).normalize();
    const across = fingers.clone().cross(palm);
    wantQ.setFromRotationMatrix(basis.makeBasis(across, fingers, palm));
    const at = h.cup ? ballAt.clone().sub(rig.GRIP.clone().applyQuaternion(wantQ)) : V(h.at[0] * squeeze, h.at[1], h.at[2]);
    side.q.slerp(wantQ, k);
    side.p.lerp(at, k);
    side.elbow.lerp(V(h.elbow[0] * squeeze, h.elbow[1], h.elbow[2]), k);
    side.hand.position.copy(side.p);
    side.hand.quaternion.copy(side.q);
    side.arm.position.copy(side.p);
    side.arm.quaternion.setFromUnitVectors(UP, side.p.clone().sub(side.elbow).normalize());
  }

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
      rack.add(ink(m));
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
        rack.add(ink(m));
      }
    rack.position.set(52.5, 0, 21);
    rack.children.forEach((o) => pick(o, { type: "zone", id: "corner" }));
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
      g.font = `700 32px ${SANS}`;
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
    scene.add(pick(sprite, { type: "zone", id: "sideline" }), ink(post), ink(cap));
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
  track.dataset.chapter = "";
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
    ? "Swipe to turn, tap the floor to walk. Tap Shoot, then tap again in the green."
    : "Drag to look, WASD to walk. Space to shoot, Space again in the green. Get close for a layup.";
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
  let lift = 0; // feet off the floor
  let liftV = 0;
  let drive = null; // a layup in progress
  let form = "hold"; // what the hands are doing: hold, shot, follow, layup, finish
  let formT = 0;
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
    if (drive) return stepDrive(dt, f || r || turn);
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

  // ---------- layups ----------
  const LAYUP = { still: 12, running: 21, leap: 2.7 };
  // Close to the hoop, or running at it from a little further out, a shot becomes a layup.
  function layupSide(side = facingSide()) {
    const dx = side * RIM.x - player.x;
    const d = Math.hypot(dx, player.z);
    if (d > LAYUP.running || side * player.x > RIM.x + 6) return 0;
    const closing = d > 1 ? (player.vx * dx - player.vz * player.z) / d : 0;
    return d < LAYUP.still || closing > 9 ? side : 0;
  }
  function startDrive(side) {
    glide = null;
    pinned = null;
    movedSinceSpawn = true;
    // finish on whichever side of the rim the visitor is already on; that decides the hand too
    const lane = Math.abs(player.z) > 0.6 ? Math.sign(player.z) : side;
    const x = side * (RIM.x - 2.9);
    const z = lane * 2.1;
    const aim = lookAngles(x, z, [side * (RIM.x + 0.6), RIM.y - 1.2, 0]);
    drive = {
      side,
      lefty: lane * side < 0,
      from: { x: player.x, z: player.z, yaw: player.yaw, pitch: player.pitch },
      to: reduce ? { x: player.x, z: player.z, yaw: player.yaw, pitch: player.pitch } : { x, z, yaw: player.yaw + wrapAngle(aim.yaw - player.yaw), pitch: aim.pitch },
      q: 0,
      after: 0,
    };
  }
  function stepDrive(dt, input) {
    const D2 = drive;
    const px = player.x;
    const pz = player.z;
    if (meter) {
      D2.q = clamp(meterPos(meter, performance.now()), 0, 1 + HOLD);
      const run = Math.min(1, D2.q / 0.95);
      const turn = smooth(0, 0.8, D2.q);
      player.x = lerp(D2.from.x, D2.to.x, run);
      player.z = lerp(D2.from.z, D2.to.z, run);
      player.yaw = lerp(D2.from.yaw, D2.to.yaw, turn);
      player.pitch = lerp(D2.from.pitch, D2.to.pitch, turn);
    } else {
      // carry a little momentum through the landing, watch the ball drop, then bring the eyes back down
      D2.after += dt;
      const drift = 3 * Math.exp(-4 * D2.after) * dt * (D2.q > 0.5 && !reduce ? 1 : 0);
      player.x -= Math.sin(player.yaw) * drift;
      player.z -= Math.cos(player.yaw) * drift;
      collidePlayer(player);
      if (D2.after > 0.85) player.pitch += (0.12 - player.pitch) * (1 - Math.exp(-5 * dt));
      if ((D2.after > 0.45 && input) || D2.after > 1.7) drive = null;
    }
    player.vx = dt ? (player.x - px) / dt : 0;
    player.vz = dt ? (player.z - pz) / dt : 0;
  }

  // Height off the floor: driven by the meter on the way up, by gravity on the way down.
  function stepLift(dt) {
    if (reduce) return;
    if (meter) {
      const q = clamp(meterPos(meter, performance.now()), 0, 1);
      lift = drive ? LAYUP.leap * Math.sin((clamp((q - 0.5) / 0.45, 0, 1) * Math.PI) / 2) : 1.15 * smooth(0.45, 0.95, q) - 0.35 * Math.sin(Math.PI * clamp(q / 0.45, 0, 1));
      liftV = 0;
    } else if (lift) {
      liftV += G * 0.8 * dt;
      const next = lift + liftV * dt;
      lift = lift < 0 ? Math.min(0, lift + 2 * dt) : Math.max(0, next);
    }
  }

  // ---------- hands ----------
  function stepRig(dt, speed) {
    const on = live && progressU >= 1;
    for (const m of rig.parts) m.visible = on;
    if (!on) {
      // wait below the frame, so the hands come up when the dive lands
      rig.right.p.y = rig.left.p.y = rig.ball.position.y = -4;
      return;
    }
    formT += dt;
    let name = "hold";
    let rate = 9;
    if (meter) {
      const q = meterPos(meter, performance.now());
      if (drive) {
        name = q < 0.45 ? "gather" : "reach";
        rate = q < 0.45 ? 14 : 13;
      } else {
        name = q < 0.12 ? "hold" : "set";
        rate = 11;
      }
    } else if (form === "follow" || form === "finish") {
      name = form;
      rate = 24;
      if (formT > (form === "follow" ? 0.62 : 0.5)) {
        // the next ball comes up from below
        form = "hold";
        rig.held = true;
        rig.ball.position.set(0.7, -3.6, -2.2);
        name = "hold";
      }
    } else if (speed > 4) name = "dribble";
    const lefty = !!drive?.lefty && name !== "hold";
    const P = lefty ? mirrorPose(POSES[name]) : POSES[name];
    const k = reduce ? 1 : 1 - Math.exp(-rate * dt);
    const squeeze = clamp(camera.aspect / 1.15, 0.42, 1); // narrow screens: bring the hands in
    const ballAt = rig.ball.position;
    if (P.ball) {
      const breathe = reduce ? 0 : Math.sin(time * 1.6) * 0.02;
      const want = V(P.ball[0] * squeeze, P.ball[1] + breathe, P.ball[2]);
      if (name === "dribble" && !reduce) {
        // pushed down hard, back up under gravity; it leaves the frame and returns to the hand
        const beat = (player.bob * 0.42) % 1;
        const fall = 1 - Math.abs(2 * beat - 1);
        want.y -= 3.6 * fall * (0.45 + 0.55 * fall);
        rig.ball.position.set(lerp(ballAt.x, want.x, k), want.y, lerp(ballAt.z, want.z, k));
        want.y = P.ball[1] - 0.12 * Math.min(1, fall * 5);
        poseHand(rig.right, P.right, want, k, squeeze);
        poseHand(rig.left, P.left, want, k, squeeze);
      } else {
        ballAt.lerp(want, k);
        poseHand(rig.right, P.right, ballAt, Math.min(1, k * 1.5), squeeze);
        poseHand(rig.left, P.left, ballAt, Math.min(1, k * 1.5), squeeze);
      }
      if (!reduce) rig.ball.rotateX((speed * dt) / 3);
    } else {
      poseHand(rig.right, P.right, ballAt, k, squeeze);
      poseHand(rig.left, P.left, ballAt, k, squeeze);
    }
    rig.ball.visible = rig.held;
    // upright phones: hold everything further off, and shoot from below the rim instead of beside it
    const tall = smooth(0, 1, (1 - camera.aspect) / 0.4);
    const aiming = (meter && !drive) || form === "follow";
    const lower = cardKey && name === "hold" ? 1.1 : 0; // out of the way of an open card
    rig.back.lerp(V(0, (aiming ? -1.5 : -0.35) * tall - lower, -1.4 * tall), k);
    rig.group.quaternion.copy(camera.quaternion);
    rig.group.position.copy(rig.back).applyQuaternion(camera.quaternion).add(camera.position);
  }

  // ---------- ball physics ----------
  function stepBall(b, dt) {
    const { p, v } = b;
    // a green release (or a layup that was rolled as good) is guaranteed: it ignores rim and glass until it has dropped through
    const ghost = b.shot?.sure && !b.shot.made;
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
      const bank = b.shot?.bank;
      if (bank && !b.shot.made && s === b.shot.side && ax > face - BALL_R) {
        // a good layup kisses the glass and drops straight through
        const t = 0.4;
        b.shot.bank = false;
        b.shot.board = true;
        p.x = s * (face - BALL_R);
        v.set((cx - p.x) / t, (RIM.y - p.y) / t - 0.5 * G * t, -p.z / t);
      } else if (!ghost && Math.abs(p.z) < BOARD.z + BALL_R * 0.5 && p.y > BOARD.y0 - BALL_R * 0.5 && p.y < BOARD.y1 + BALL_R * 0.5 && ax > face - BALL_R && ax < BOARD.x + 0.4) {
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
      say(s.layup ? "Perfect layup" : `Perfect release, ${Math.round(s.dist)} ft`, "green");
      return;
    }
    if (s.layup) return say("Layup");
    const what = s.board ? "Bank shot" : s.rim ? "Bucket" : "Swish";
    say(`${what}, ${Math.round(s.dist)} ft`);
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
    if (!live || drive || form !== "hold") return;
    side ??= facingSide();
    const S = releasePoint();
    const d = Math.hypot(side * RIM.x - S.x, S.z);
    const layup = layupSide(side);
    if (layup) startDrive(layup);
    const green = layup ? 0.1 : lerp(0.08, 0.035, clamp((d - 6) / 30, 0, 1));
    meter = { side, t0: performance.now(), green, good: green + (layup ? 0.13 : 0.09) };
    form = layup ? "layup" : "shot";
    rig.held = true;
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
    if (!result) form = "hold";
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

  // the ball leaves from wherever the hands have it
  const ballInHand = () => rig.ball.position.clone().add(rig.back).applyQuaternion(camera.quaternion).add(camera.position);

  function layUp(side, grade, off) {
    const green = grade === "green";
    const good = green || rand() < (grade === "good" ? 0.94 : 0.3);
    const S = ballInHand();
    const T = V(side * (BOARD.x - 0.08 - BALL_R), RIM.y + 1.45, S.z * 0.32);
    // early comes up short on the front of the rim, late slams off the glass
    if (!good) T.add(off < 0 ? V(-side * 1.5, -1, 0) : V(0, 1.2 + rand(), Math.sign(S.z || 1) * 1.1));
    launch(S, T, 0.3 + S.distanceTo(T) * 0.032, { side, green, sure: good, bank: good, layup: true, dist: 0 });
    form = "finish";
  }

  function launch(S, T, t, shot) {
    const b = nextShotBall();
    b.p.copy(S);
    b.prevY = S.y;
    b.v.set((T.x - S.x) / t, (T.y - S.y) / t - 0.5 * G * t, (T.z - S.z) / t);
    b.shot = { made: false, rim: false, board: false, age: 0, told: false, ...shot };
    b.born = performance.now();
    formT = 0;
    rig.held = false;
    shots++;
    boardTex.redraw();
  }

  function shoot(side, grade, off, excess) {
    if (!live) return;
    if (drive) return layUp(side, grade, off);
    const S = ballInHand();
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
    launch(S, T, 0.8 + d * 0.026, { side, green, sure: green, dist: d });
    form = "follow";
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
      return { eyebrow: z.label, title: cap(z.section), hint: z.hint, href: z.target, go: `Open ${z.section}`, extra };
    }
    const p = projectsById[id];
    const i = shotIds.indexOf(id);
    const eyebrow = kind === "shot" ? `shot ${i + 1} on the arc` : p.date;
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
      // going somewhere else calls off a shot in progress
      if (meter) endMeter(null);
      drive = null;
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
    document.dispatchEvent(new CustomEvent("section:open", { detail: node }));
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
    if (drive) return;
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
      if (meter) endMeter(null);
      drive = null;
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
    // outlines and the visitor's own hands are left out of the faint mirror image
    const skipped = [floor, decalGroup, ...inks, ...rig.parts];
    const shown = skipped.map((o) => o.visible);
    for (const o of skipped) o.visible = false;
    renderer.setRenderTarget(reflRT);
    renderer.render(scene, mirrorCam);
    renderer.setRenderTarget(null);
    skipped.forEach((o, i) => (o.visible = shown[i]));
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

  // the header and the vignette follow the sky: page colours at the top of the dive, dark once dusk is in
  let toneDusk = -1;
  function setTone(dusk) {
    if (dusk === toneDusk) return;
    if (dusk > 0.5 !== toneDusk > 0.5 || toneDusk < 0) {
      track.classList.toggle("is-dusk", dusk > 0.5);
      document.dispatchEvent(new Event("court:tone"));
    }
    toneDusk = dusk;
    track.style.setProperty("--dusk", dusk.toFixed(3));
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
      drive = null;
      lift = liftV = 0;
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
    }
    const dusk = smooth(0.03, 0.42, e);
    duskUniform.value = dusk;
    const day = theme === "light" ? 1 - dusk : 0; // on the light page the arena starts in daylight instead
    key.intensity = 0.55 * dusk + 0.7 * lit + 0.9 * day;
    for (const f of fills) f.intensity = 0.4 * lit;
    standLight.intensity = 0.8 * dusk + 0.7 * lit + 1.2 * day;
    hemi.intensity = lerp(0.12, 1.1, dusk) + 0.4 * lit + 2 * day;
    const glow = 0.4 + 0.6 * lit;
    for (const p of skyParts) p.mat.color.copy(p.base).multiplyScalar(glow);
    scene.fog.color.copy(HAZE).multiplyScalar(glow * glow);
    scene.fog.color.lerp(OPENING[theme], 1 - dusk);
    scene.background.copy(scene.fog.color);
    groundUniform.value = 1 - day;
    ballSpot.intensity = 7 * (1 - 0.9 * lit) * (1 - day);
    scene.environmentIntensity = lerp(0.06, 0.35, dusk) + 0.65 * lit + 0.8 * day;
    for (const d of dimmable) d.mat.color.copy(d.base).multiplyScalar(lerp(0.14, 0.45, dusk) + 0.55 * lit + 0.8 * day);
    scene.fog.near = lerp(lerp(260, 90, e), 120, day);
    scene.fog.far = lerp(lerp(1100, 700, e), 520, day);
    setTone(dusk);
    reflUniform.value = 0.3 * lit;
    dust.material.opacity = 0.25 * lit;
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
    stepLift(dt);
    const eye = V(player.x, EYE + bob + lift, player.z);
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
    sky.position.set(camera.position.x, 0, camera.position.z);
    stepRig(dt, speed);
    if (live && !meter) {
      const label = layupSide() ? "Lay it up" : "Shoot";
      if (shootBtn.textContent !== label) shootBtn.textContent = label;
    }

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
          say(b.shot.rim ? "Off the rim" : b.shot.board ? "Off the glass" : b.shot.layup ? "Missed the layup" : "Airball");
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
      if (meter || drive || form !== "hold") setCard(null); // nothing between the visitor and the rim
      else setCard(pinned ? pinned.key : movedSinceSpawn ? here : null);
    } else setCard(null);
    sticky.classList.toggle("has-played", movedSinceSpawn || shots > 0);
    sticky.classList.toggle("is-shooting", !!meter);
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
  // someone already reading below the court keeps their place when it grows to full height
  const strip = band.querySelector(".zone-legend");
  const stripTop = strip.getBoundingClientRect().top;
  const wasAbove = stripTop < innerHeight * 0.3;
  band.classList.add("is-webgl");
  if (reduce) band.classList.add("is-calm");
  if (head) {
    head.classList.add("is-in");
    intro.append(head);
  }
  sticky.append(canvas, el("div", "c3-vignette"), tagsEl, intro, cue, cross, meterEl, toast, card, hud);
  track.append(sticky);
  band.querySelector(".court-stage").after(track);
  if (wasAbove) scrollBy({ top: strip.getBoundingClientRect().top - stripTop, behavior: "instant" });

  // resizing clears the canvas after this frame has been drawn, so draw it again at once
  new ResizeObserver(() => {
    resize();
    if (ready && running) render();
  }).observe(sticky);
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
