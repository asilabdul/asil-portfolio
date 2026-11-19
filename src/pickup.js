// Isometric pixel-art pickup game. The half court is drawn pixel by pixel on a 362 × 240 canvas and scaled up
// with image-rendering: pixelated. Three players loop a 19 s run of shots and rebounds; the pointer tears,
// pushes and splits the pixels around it (harder the faster it moves) and the scene springs back.
// The art is painted in colour and every frame is mapped to a muted grey ramp so it sits behind the footer type.
const W = 362;
const H = 240;
const T = 19; // loop length in seconds; the choreography has one key per second
const L = 130; // baseline length (world x)
const D = 122; // court depth away from the baseline (world y)
const OX = 177;
const OY = 66;
const SUN = [0.55, 0.25]; // ground offset per unit of height: shadows fall to the lower right
const RIM = [65, 1.8, 51];

// world (x along the baseline, y into the court, z up) → screen, 2:1 isometric
const iso = (x, y, z = 0) => [Math.round(OX + x - y), Math.round(OY + (x + y) / 2 - z)];
const ground = (sx, sy) => {
  const a = sx - OX;
  const b = 2 * (sy - OY);
  return [(a + b) / 2, (b - a) / 2];
};

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const rgb = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  return (0xff000000 | ((n & 0xff) << 16) | (n & 0xff00) | (n >> 16)) >>> 0;
};
const shadowOf = (c) =>
  (0xff000000 | (Math.round(((c >> 16) & 0xff) * 0.62) << 16) | (Math.round(((c >> 8) & 0xff) * 0.54) << 8) | Math.round((c & 0xff) * 0.5)) >>> 0;

function hash(x, y, s = 0) {
  let h = (x * 374761393 + y * 668265263 + s * 982451653) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function vnoise(x, y, s) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = x - xi;
  const fy = y - yi;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const a = hash(xi, yi, s);
  const b = hash(xi + 1, yi, s);
  const c = hash(xi, yi + 1, s);
  const d = hash(xi + 1, yi + 1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function segDist(px, py, ax, ay, bx, by) {
  const vx = bx - ax;
  const vy = by - ay;
  const t = clamp(((px - ax) * vx + (py - ay) * vy) / (vx * vx + vy * vy || 1), 0, 1);
  return Math.hypot(px - ax - vx * t, py - ay - vy * t);
}
const rectDist = (x, y, x0, x1, y0, y1) => Math.max(x0 - x, x - x1, y0 - y, y - y1);

const C = Object.fromEntries(
  Object.entries({
    grass: "#5f8f3a",
    grassLight: "#7aa648",
    grassDark: "#4b7631",
    grassTuft: "#8fbb57",
    dirt: "#7a5238",
    dirtDark: "#684430",
    dirtLight: "#8b6347",
    crack: "#2a2a2c",
    speckDark: "#2f2f32",
    speckLight: "#636367",
    key: "#2b556b",
    keyLight: "#3d6c82",
    keyDark: "#234759",
    keyWorn: "#31607a",
    keyCrack: "#1d3a49",
    line: "#d9d6c8",
    lineDim: "#c2bfb1",
    lineFaded: "#8f8d85",
    pole: "#14171f",
    poleLight: "#2a3040",
    poleDark: "#0b0d12",
    board: "#d8d4c6",
    boardShade: "#c3bfb0",
    boardEdge: "#a8a497",
    red: "#b8302f",
    rim: "#e0702a",
    rimBack: "#a54c1c",
    net: "#e9e7e0",
    netBack: "#b3b0a6",
    bench: "#8a5a3c",
    benchLight: "#9b6a48",
    benchFront: "#6f4630",
    benchSide: "#5e3b28",
    benchLeg: "#4f3322",
    bag: "#28438c",
    bagTop: "#3a58a8",
    bagSide: "#1d3168",
    bagStrap: "#8ea2d6",
    ball: "#e07a2e",
    ballLight: "#f2a35e",
    ballDark: "#9a4a1c",
    ballSide: "#b5561f",
    eye: "#0e0b09",
  }).map(([k, v]) => [k, rgb(v)])
);
const ASPHALT = ["#3a3a3d", "#424245", "#4a4a4e", "#555558"].map(rgb);

// ---------- static scene ----------
function lineAt(x, y) {
  const t = 0.62;
  const near = (v, c) => Math.abs(v - c) < t;
  const inX = (a, b) => x > a - t && x < b + t;
  const inY = (a, b) => y > a - t && y < b + t;
  for (const m of [3, 8]) {
    if ((near(x, m) || near(x, L - m)) && inY(m, D - m)) return true;
    if ((near(y, m) || near(y, D - m)) && inX(m, L - m)) return true;
  }
  if ((near(x, 44) || near(x, 86)) && inY(3, 50)) return true;
  if (near(y, 50) && inX(44, 86)) return true;
  if (Math.abs(Math.hypot(x - 65, y - 50) - 14) < t) return true;
  if (y >= 12 && Math.abs(Math.hypot(x - 65, y - 12) - 50) < t) return true;
  if ((near(x, 15) || near(x, 115)) && inY(3, 12)) return true;
  if (y < D - 3 && Math.abs(Math.hypot(x - 65, y - (D - 3)) - 15) < t) return true;
  return false;
}

function groundColor(x, y, sx, sy) {
  const h = hash(sx, sy, 1);
  const out = Math.max(-x, x - L, -y, y - D);
  if (out > 0) {
    const ragged = (vnoise(x * 0.35, y * 0.35, 5) - 0.5) * 5 + (h - 0.5) * 2;
    if (out > 9 + ragged) return 0;
    if (out < 2 + (hash(sx, sy, 2) - 0.5) * 1.4) return h < 0.3 ? C.dirtDark : h > 0.82 ? C.dirtLight : C.dirt;
    if (h < 0.07) return C.grassDark;
    if (h > 0.965) return C.grassTuft;
    return vnoise(x * 0.16, y * 0.16, 3) + (h - 0.5) * 0.45 > 0.55 ? C.grassLight : C.grass;
  }
  if (lineAt(x, y)) {
    const wear = vnoise(x * 0.22, y * 0.22, 9);
    if (wear > 0.22 && h > 0.1) return wear < 0.36 || h < 0.2 ? C.lineFaded : h > 0.92 ? C.lineDim : C.line;
  }
  const crack = Math.abs(vnoise(x * 0.07, y * 0.07, 2) - 0.5) < 0.011 || Math.abs(vnoise(x * 0.12 + 40, y * 0.12, 8) - 0.5) < 0.008;
  if (x >= 44 && x <= 86 && y <= 50) {
    if (crack) return C.keyCrack;
    if (h > 0.86) return C.keyLight;
    if (h < 0.1) return C.keyDark;
    return vnoise(x * 0.1, y * 0.1, 4) > 0.7 ? C.keyWorn : C.key;
  }
  if (crack) return C.crack;
  if (h < 0.04) return C.speckDark;
  if (h > 0.975) return C.speckLight;
  const v = vnoise(x * 0.09, y * 0.09, 1) + (h - 0.5) * 0.4 + (vnoise(x * 0.04, y * 0.04, 7) > 0.68 ? 0.25 : 0);
  return ASPHALT[clamp(Math.floor(v * 4), 0, 3)];
}

// signed distance (in ground units) to the baked shadows of the pole, backboard, bench and bag
function propShadow(x, y) {
  let d = segDist(x, y, 65, -7, 65 + 64 * SUN[0], -7 + 64 * SUN[1]) - 1.1;
  const z = clamp((y + 2) / SUN[1], 42, 64);
  const bx = x - z * SUN[0];
  d = Math.min(d, Math.max(56 - bx, bx - 74, -2 + 42 * SUN[1] - y, y - (-2 + 64 * SUN[1])));
  for (let s = 0.65; s <= 1.001; s += 0.05) d = Math.min(d, rectDist(x - 6.5 * SUN[0] * s, y - 6.5 * SUN[1] * s, 30, 48, -10, -7));
  for (let s = 0; s <= 1.001; s += 0.1) d = Math.min(d, rectDist(x - 4 * SUN[0] * s, y - 4 * SUN[1] * s, 50, 55, -9.5, -6.5));
  return d;
}

function paintGround() {
  const base = new Uint32Array(W * H);
  const shade = new Uint32Array(W * H);
  for (let sy = 0; sy < H; sy++) {
    for (let sx = 0; sx < W; sx++) {
      const [x, y] = ground(sx + 0.5, sy + 0.5);
      const c = groundColor(x, y, sx, sy);
      if (!c) continue;
      const i = sy * W + sx;
      shade[i] = shadowOf(c);
      const d = propShadow(x, y);
      base[i] = d < 0 || (d < 0.7 && !((sx + sy) & 1)) ? shade[i] : c;
    }
  }
  return { base, shade };
}

// paints a face lying in the plane axis = at; paint(u, v, sx, sy) gets the two in-plane world coordinates
function plane(buf, axis, at, paint) {
  for (let sy = 0; sy < H; sy++) {
    for (let sx = 0; sx < W; sx++) {
      const px = sx + 0.5 - OX;
      const py = sy + 0.5;
      let c;
      if (axis === "y") {
        const x = px + at;
        c = paint(x, OY + (x + at) / 2 - py, sx, sy);
      } else if (axis === "x") {
        const y = at - px;
        c = paint(y, OY + (at + y) / 2 - py, sx, sy);
      } else {
        const [x, y] = ground(sx + 0.5, py + at);
        c = paint(x, y, sx, sy);
      }
      if (c) buf[sy * W + sx] = c;
    }
  }
}
const within = (v, a, b) => v >= a && v <= b;
function box(buf, [x0, x1], [y0, y1], [z0, z1], { front, side, top }) {
  plane(buf, "y", y1, (x, z) => (within(x, x0, x1) && within(z, z0, z1) ? front : 0));
  plane(buf, "x", x1, (y, z) => (within(y, y0, y1) && within(z, z0, z1) ? side : 0));
  plane(buf, "z", z1, typeof top === "function" ? top : (x, y) => (within(x, x0, x1) && within(y, y0, y1) ? top : 0));
}
function plot(buf, x, y, c) {
  if (x >= 0 && x < W && y >= 0 && y < H) buf[y * W + x] = c;
}

function paintProps() {
  const buf = new Uint32Array(W * H);
  for (const [x, y] of [[31, -9.5], [47, -9.5], [31, -7.5], [47, -7.5]]) {
    for (let z = 0; z < 5; z++) {
      const [sx, sy] = iso(x, y, z);
      plot(buf, sx, sy, C.benchLeg);
    }
  }
  box(buf, [30, 48], [-10, -7], [5, 6.5], {
    front: C.benchFront,
    side: C.benchSide,
    top: (x, y, sx, sy) => (within(x, 30, 48) && within(y, -10, -7) ? (Math.floor((y + 10) * 1.3) % 2 || hash(sx, sy, 31) < 0.08 ? C.bench : C.benchLight) : 0),
  });
  box(buf, [50, 55], [-9.5, -6.5], [0, 4], {
    front: C.bag,
    side: C.bagSide,
    top: (x, y) => (within(x, 50, 55) && within(y, -9.5, -6.5) ? (Math.abs(y + 8) < 0.5 ? C.bagStrap : C.bagTop) : 0),
  });

  for (let z = 0; z <= 64; z++) {
    const [sx, sy] = iso(65, -7, z);
    plot(buf, sx - 1, sy, C.poleLight);
    plot(buf, sx, sy, C.pole);
    plot(buf, sx + 1, sy, C.poleDark);
  }
  plane(buf, "x", 65, (y, z) => (within(y, -7, -2) && within(z, 57.5, 60) ? C.pole : 0));
  plane(buf, "y", -2, (x, z, sx, sy) => {
    if (!within(x, 56, 74) || !within(z, 42, 64)) return 0;
    if (x < 56.9 || x > 73.1 || z < 42.9 || z > 63.1) return C.boardEdge;
    const inTarget = within(x, 60.4, 69.6) && within(z, 45.5, 52.5);
    if (inTarget && (x < 61.3 || x > 68.7 || z < 46.4 || z > 51.6)) return C.red;
    if (z < 47.5 && (sx + sy) & 1) return C.boardShade;
    return hash(sx, sy, 21) < 0.06 ? C.boardShade : C.board;
  });

  const [rx, ry, rz] = RIM;
  for (let k = 1; k <= 5; k++) {
    const r = 3.2 - k * 0.32;
    for (let j = 0; j < 16; j++) {
      if ((j + k) % 2) continue;
      const a = (j / 16) * Math.PI * 2;
      const [sx, sy] = iso(rx + Math.cos(a) * r, ry + Math.sin(a) * r, rz - k * 1.4);
      plot(buf, sx, sy, Math.cos(a) + Math.sin(a) > 0 ? C.net : C.netBack);
    }
  }
  for (let a = 0; a < Math.PI * 2; a += 0.04) {
    const [sx, sy] = iso(rx + Math.cos(a) * 3.4, ry + Math.sin(a) * 3.4, rz);
    plot(buf, sx, sy, Math.cos(a) + Math.sin(a) > 0 ? C.rim : C.rimBack);
  }
  return buf;
}

// ---------- choreography ----------
// One [x, y] key per second for t = 0..18; t = 19 wraps to t = 0. Repeated keys are holds.
const PLAYERS = {
  red: {
    keys: [[74, 12], [76, 26], [92, 36], [100, 40], [100, 40], [100, 40], [96, 50], [90, 60], [60, 56], [42, 46],
      [46, 14], [58, 10], [44, 34], [36, 50], [34, 56], [30, 62], [24, 70], [50, 20], [48, 14]],
    look: { jersey: "#b8302f", jerseyShade: "#8c2222", shorts: "#17171a", shortsShade: "#0e0e10", skin: "#5b3a28", skinShade: "#47291b", hair: "#17120f", shoes: "#e9e5da" },
  },
  yellow: {
    keys: [[52, 40], [40, 48], [32, 60], [30, 66], [40, 56], [65, 28], [48, 22], [34, 20], [32, 18], [32, 16],
      [38, 2], [52, 6], [78, 20], [82, 24], [98, 46], [100, 50], [104, 54], [100, 50], [80, 64]],
    look: { jersey: "#d6a425", jerseyShade: "#a87d16", shorts: "#2a2b33", shortsShade: "#1d1e24", skin: "#e2b58c", skinShade: "#c4946b", hair: "#efd77e", shoes: "#2a2a2e" },
  },
  white: {
    keys: [[56, 36], [50, 12], [34, 22], [30, 24], [40, 18], [72, 10], [90, 20], [98, 34], [104, 44], [104, 44],
      [70, 56], [70, 50], [86, 30], [80, 22], [56, 12], [52, 12], [44, 16], [60, 10], [62, 30]],
    look: { jersey: "#e3e1d8", jerseyShade: "#b5b3aa", shorts: "#3e7a3a", shortsShade: "#2e5e2b", skin: "#b9805a", skinShade: "#9a6644", hair: "#2b1d14", cap: "#28438c", shoes: "#b8302f" },
  },
};
const NAMES = Object.keys(PLAYERS);

// arm poses that aren't implied by holding the ball: follow-through after a shot, calling for the ball
const POSES = {
  red: [[4.0, 5.6, "up"], [13.8, 15.6, "call"]],
  yellow: [],
  white: [[9.3, 9.75, "up"], [16.9, 17.3, "up"]],
};

const hold = (who, mode) => ({ who, mode });
const fly = (from, to, arc) => ({ from, to, arc });
const BALL = [
  [0, 0.6, hold("red", "chest")],
  [0.6, 3.1, hold("red", "dribble")],
  [3.1, 3.85, hold("red", "chest")],
  [3.85, 4.0, hold("red", "up")],
  [4.0, 5.0, fly(hold("red", "up"), RIM, 30)],
  [5.0, 5.6, fly(RIM, [82, 16, 1], 9)],
  [5.6, 5.9, fly([82, 16, 1], hold("white", "chest"), 5)],
  [5.9, 6.4, hold("white", "chest")],
  [6.4, 8.4, hold("white", "dribble")],
  [8.4, 9.05, hold("white", "chest")],
  [9.05, 9.3, hold("white", "up")],
  [9.3, 10.9, fly(hold("white", "up"), RIM, 58)],
  [10.9, 11.6, fly(RIM, [72, 14, 1], 8)],
  [11.6, 12.2, fly([72, 14, 1], hold("yellow", "chest"), 5)],
  [12.2, 12.6, hold("yellow", "chest")],
  [12.6, 13.1, hold("yellow", "dribble")],
  [13.1, 13.75, fly(hold("yellow", "chest"), hold("white", "chest"), 4)],
  [13.75, 13.9, hold("white", "chest")],
  [13.9, 15.5, hold("white", "up")],
  [15.5, 16.0, fly(hold("white", "up"), [62, 26, 1], 2)],
  [16.0, 16.4, fly([62, 26, 1], hold("white", "chest"), 4)],
  [16.4, 16.75, hold("white", "chest")],
  [16.75, 16.9, hold("white", "up")],
  [16.9, 17.4, fly(hold("white", "up"), RIM, 16)],
  [17.4, 17.9, fly(RIM, [56, 18, 1], 9)],
  [17.9, 18.4, fly([56, 18, 1], hold("red", "chest"), 5)],
  [18.4, 19, hold("red", "chest")],
];

// cubic Hermite through the per-second keys; a repeated key gets a zero tangent so holds stay put
function track(keys) {
  const n = keys.length;
  const same = (a, b) => a[0] === b[0] && a[1] === b[1];
  const tan = (a, b, c) => (same(a, b) || same(b, c) ? [0, 0] : [(c[0] - a[0]) / 2, (c[1] - a[1]) / 2]);
  return (t) => {
    t = ((t % n) + n) % n;
    const i = Math.floor(t);
    const s = t - i;
    const p0 = keys[(i + n - 1) % n];
    const p1 = keys[i];
    const p2 = keys[(i + 1) % n];
    const p3 = keys[(i + 2) % n];
    const m1 = tan(p0, p1, p2);
    const m2 = tan(p1, p2, p3);
    const s2 = s * s;
    const s3 = s2 * s;
    const h00 = 2 * s3 - 3 * s2 + 1;
    const h10 = s3 - 2 * s2 + s;
    const h01 = 3 * s2 - 2 * s3;
    const h11 = s3 - s2;
    return [h00 * p1[0] + h10 * m1[0] + h01 * p2[0] + h11 * m2[0], h00 * p1[1] + h10 * m1[1] + h01 * p2[1] + h11 * m2[1]];
  };
}
for (const p of Object.values(PLAYERS)) {
  p.at = track(p.keys);
  p.dist = 0;
  p.look = Object.fromEntries(Object.entries(p.look).map(([k, v]) => [k, rgb(v)]));
}

const wrap = (t) => ((t % T) + T) % T;
const ballSeg = (t) => BALL.find(([a, b]) => t >= a && t < b) ?? BALL[0];
const screenVel = (p, t) => {
  const a = p.at(t - 0.05);
  const b = p.at(t + 0.05);
  return (b[0] - a[0] - (b[1] - a[1])) / 0.1;
};

function poseOf(name, t) {
  for (const [a, b, pose] of POSES[name]) if (t >= a && t < b) return pose;
  const [, , seg] = ballSeg(t);
  if (seg.who === name) return seg.mode === "chest" ? "hold" : seg.mode;
  return null;
}

function state(name, t) {
  t = wrap(t);
  const p = PLAYERS[name];
  const [x, y] = p.at(t);
  const a = p.at(t - 0.05);
  const b = p.at(t + 0.05);
  const speed = Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.1;
  const pose = poseOf(name, t);
  const toHoop = Math.sign(RIM[0] - RIM[1] - (x - y)) || 1;
  let face = toHoop;
  if (pose !== "up") {
    for (let k = 0; k < 30; k++) {
      const v = screenVel(p, t - k * 0.1);
      if (Math.abs(v) > 6) {
        face = Math.sign(v);
        break;
      }
    }
  }
  return { x, y, speed, pose, face };
}

// where the ball sits in a player's hands, in world space (screen offsets folded back into x/y)
function hand(name, t, mode, since = t) {
  const s = state(name, t);
  const [dx, z] = mode === "up" ? [0, 35] : mode === "dribble" ? [7, 1 + 11 * Math.abs(Math.cos((Math.PI * (t - since)) / 0.5))] : [8, 17];
  return [s.x + (s.face * dx) / 2, s.y - (s.face * dx) / 2, z];
}

function ballAt(t) {
  const [a, b, seg] = ballSeg(t);
  if (seg.who) return { pos: hand(seg.who, t, seg.mode, a), holder: seg.who };
  const end = (e, at) => (Array.isArray(e) ? e : hand(e.who, at, e.mode));
  const p0 = end(seg.from, a);
  const p1 = end(seg.to, b);
  const s = (t - a) / (b - a);
  return {
    pos: [p0[0] + (p1[0] - p0[0]) * s, p0[1] + (p1[1] - p0[1]) * s, p0[2] + (p1[2] - p0[2]) * s + seg.arc * 4 * s * (1 - s)],
    holder: null,
  };
}

// ---------- sprites ----------
function drawPlayer(buf, p, s) {
  const [fx, fy] = iso(s.x, s.y);
  const f = s.face;
  const c = p.look;
  const put = (dx, dy, w, h, col) => {
    const x0 = f > 0 ? fx + dx : fx - dx - w + 1;
    for (let y = fy + dy; y < fy + dy + h; y++) {
      if (y < 0 || y >= H) continue;
      for (let x = x0; x < x0 + w; x++) if (x >= 0 && x < W) buf[y * W + x] = col;
    }
  };
  const moving = s.speed > 3;
  const phase = Math.floor(p.dist / 3) % 4;
  const off = moving ? [0, 2, 0, -2][phase] : 0;
  const swing = moving ? [0, 1, 0, -1][phase] : 0;
  const bob = moving && phase % 2 ? -1 : 0;
  const leg = (dx, o, col) => {
    const lift = o < 0 ? 1 : 0;
    put(dx + Math.round(o / 2), -9 + bob, 2, 4 - bob, col);
    put(dx + o, -5 - lift, 2, 3, col);
    put(dx + o, -2 - lift, 3, 2, c.shoes);
  };
  const armDown = (dx, sw, col) => {
    put(dx, -21 + bob, 2, 4, col);
    put(dx + sw, -17 + bob, 2, 4, col);
  };
  const pose = s.pose;

  if (pose === "up") put(-4, -34 + bob, 2, 13, c.skinShade);
  else if (pose === "hold") put(-5, -21 + bob, 2, 3, c.skinShade);
  else armDown(-5, -swing, c.skinShade);
  leg(-2, -off, c.skinShade);

  put(-3, -14 + bob, 7, 5, c.shorts);
  put(-3, -14 + bob, 1, 5, c.shortsShade);
  put(-3, -22 + bob, 7, 8, c.jersey);
  put(-3, -22 + bob, 2, 8, c.jerseyShade);
  put(0, -23 + bob, 2, 1, c.skin);
  put(-2, -28 + bob, 5, 5, c.skin);
  if (c.cap) {
    put(-2, -29 + bob, 5, 2, c.cap);
    put(3, -28 + bob, 2, 1, c.cap);
    put(-2, -27 + bob, 1, 2, c.hair);
  } else {
    put(-2, -28 + bob, 5, 2, c.hair);
    put(-2, -26 + bob, 1, 2, c.hair);
  }
  put(2, -26 + bob, 1, 1, C.eye);

  leg(1, off, c.skin);
  if (pose === "up" || pose === "call") put(3, -34 + bob, 2, 13, c.skin);
  else if (pose === "hold") {
    put(4, -21 + bob, 2, 3, c.skin);
    put(4, -18 + bob, 4, 2, c.skin);
  } else if (pose === "dribble") {
    put(4, -21 + bob, 2, 5, c.skin);
    put(5, -16 + bob, 2, 4, c.skin);
  } else armDown(4, swing, c.skin);
}

function drawBall(buf, [x, y, z]) {
  const [sx, sy] = iso(x, y, z);
  plot(buf, sx, sy, C.ball);
  plot(buf, sx, sy - 1, C.ballLight);
  plot(buf, sx - 1, sy, C.ball);
  plot(buf, sx + 1, sy, C.ballSide);
  plot(buf, sx, sy + 1, C.ballDark);
}

function castShadow(buf, base, shade, x, y, height, radius) {
  const ex = x + height * SUN[0];
  const ey = y + height * SUN[1];
  const [ax, ay] = iso(x, y);
  const [bx, by] = iso(ex, ey);
  const pad = Math.ceil(radius * 2) + 2;
  for (let sy = Math.max(0, Math.min(ay, by) - pad); sy <= Math.min(H - 1, Math.max(ay, by) + pad); sy++) {
    for (let sx = Math.max(0, Math.min(ax, bx) - pad); sx <= Math.min(W - 1, Math.max(ax, bx) + pad); sx++) {
      const i = sy * W + sx;
      if (!base[i]) continue;
      const [gx, gy] = ground(sx + 0.5, sy + 0.5);
      const d = segDist(gx, gy, x, y, ex, ey) - radius;
      if (d < 0 || (d < 0.7 && !((sx + sy) & 1))) buf[i] = shade[i];
    }
  }
}

// ---------- disruption: slice tearing + outward push + scatter + RGB split, all snapped to the art grid ----------
function disrupt(src, dst, fx, t, bg) {
  dst.set(src);
  const k0 = fx.power;
  if (k0 < 0.01) return;
  const R = fx.radius;
  const cx = fx.x;
  const cy = fx.y;
  const tick = Math.floor(t * 24);
  const sample = (x, y) => {
    if (x < 0 || x >= W || y < 0 || y >= H) return 0;
    return src[y * W + x];
  };
  for (let y = Math.max(0, Math.floor(cy - R)); y <= Math.min(H - 1, Math.ceil(cy + R)); y++) {
    const band = Math.floor((y + Math.floor(hash(tick, 0, 13) * 4)) / 3);
    const tear = hash(band, tick, 11) < 0.5 ? (hash(band, tick, 12) - 0.5) * 2 : 0;
    for (let x = Math.max(0, Math.floor(cx - R)); x <= Math.min(W - 1, Math.ceil(cx + R)); x++) {
      const dx = x - cx;
      const dy = y - cy;
      const d = Math.hypot(dx, dy);
      if (d >= R) continue;
      let f = 1 - d / R;
      f = f * f * (3 - 2 * f);
      const k = f * k0;
      const push = (k * 9) / Math.max(d, 1);
      let sx = x - dx * push + tear * k * 24;
      let sy = y - dy * push;
      if (hash(x, y, tick) < k * 0.45) {
        sx += (hash(x, y, tick + 1) - 0.5) * 12 * k;
        sy += (hash(x, y, tick + 2) - 0.5) * 12 * k;
      }
      sx = Math.round(sx);
      sy = Math.round(sy);
      const split = Math.round(k * 4);
      const g = sample(sx, sy);
      const r = split ? sample(sx + split, sy) : g;
      const b = split ? sample(sx - split, sy) : g;
      if (!(r | g | b)) {
        dst[y * W + x] = 0;
        continue;
      }
      dst[y * W + x] = (0xff000000 | ((b || bg) & 0xff0000) | ((g || bg) & 0xff00) | ((r || bg) & 0xff)) >>> 0;
    }
  }
}

// luma → grey-white on black: asphalt stays near the ink ground, lines and figures lift toward off-white
const GREY = Uint32Array.from({ length: 256 }, (_, l) => {
  const g = Math.round(12 + (l / 255) ** 1.08 * 228);
  return (0xff000000 | (g << 16) | (g << 8) | g) >>> 0;
});
function toGrey(px) {
  for (let i = 0; i < px.length; i++) {
    const c = px[i];
    if (c) px[i] = GREY[((c & 0xff) * 77 + ((c >> 8) & 0xff) * 150 + ((c >> 16) & 0xff) * 29) >> 8];
  }
}

// the colour behind the canvas, used to fill the channels an RGB split pulls in from empty pixels
function pageBg(el) {
  for (let node = el; node; node = node.parentElement) {
    const v = getComputedStyle(node).backgroundColor.match(/[\d.]+/g);
    if (v && (v.length < 4 || Number(v[3]) > 0)) return (0xff000000 | (+v[2] << 16) | (+v[1] << 8) | +v[0]) >>> 0;
  }
  return 0xffe1e8ea;
}

// ---------- mount ----------
// target is the element that receives the pointer (the canvas itself can sit under other content)
export function initPickup(canvas, { still = false, target = canvas } = {}) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  canvas.width = W;
  canvas.height = H;
  const { base, shade } = paintGround();
  const props = paintProps();
  const propIdx = [];
  for (let i = 0; i < props.length; i++) if (props[i]) propIdx.push(i);
  const image = ctx.createImageData(W, H);
  const out = new Uint32Array(image.data.buffer);
  const buf = new Uint32Array(W * H);
  const fx = { x: 0, y: 0, power: 0, radius: 50, lastT: 0 };
  let bg = pageBg(canvas);

  // larger than the type so it reads as a backdrop; snap to whole device pixels per art pixel when that still fills
  function size() {
    const dpr = devicePixelRatio || 1;
    const avail = Math.min(canvas.parentElement.clientWidth * 1.25, 1200) * dpr;
    let s = Math.floor(avail / W);
    if (s < 1 || s * W < avail * 0.85) s = avail / W;
    canvas.style.width = `${(W * s) / dpr}px`;
  }
  size();
  new ResizeObserver(size).observe(canvas.parentElement);

  function render(t, dt) {
    buf.set(base);
    const states = NAMES.map((name) => {
      const s = state(name, t);
      PLAYERS[name].dist += s.speed * dt;
      return [name, s];
    });
    const ball = ballAt(t);
    for (const [, s] of states) castShadow(buf, base, shade, s.x, s.y, s.pose === "up" || s.pose === "call" ? 34 : 28, 1.7);
    const [bx, by, bz] = ball.pos;
    if (bz < 20) castShadow(buf, base, shade, bx + bz * SUN[0], by + bz * SUN[1], 0, 1);
    for (const i of propIdx) buf[i] = props[i];
    const order = states.map(([name, s]) => ({ depth: s.x + s.y, draw: () => drawPlayer(buf, PLAYERS[name], s) }));
    const holder = ball.holder && states.find(([name]) => name === ball.holder)[1];
    order.push({ depth: holder ? holder.x + holder.y + 0.01 : bz > 20 ? Infinity : bx + by, draw: () => drawBall(buf, ball.pos) });
    order.sort((a, b) => a.depth - b.depth).forEach((o) => o.draw());
    disrupt(buf, out, fx, t, bg);
    toGrey(out);
    ctx.putImageData(image, 0, 0);
  }

  if (still) {
    render(0, 0);
    return { canvas };
  }

  target.addEventListener("pointerenter", () => (bg = pageBg(canvas)));
  target.addEventListener("pointermove", (e) => {
    const r = canvas.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * W;
    const y = ((e.clientY - r.top) / r.height) * H;
    const scale = r.width / W;
    const dt = Math.max(8, e.timeStamp - fx.lastT) / 1000;
    const speed = fx.lastT ? Math.hypot(x - fx.x, y - fx.y) / dt : 0;
    fx.power = Math.max(fx.power, Math.min(1.4, 0.2 + speed / 420));
    fx.radius = clamp(150 / scale, 28, 64);
    fx.x = x;
    fx.y = y;
    fx.lastT = e.timeStamp;
  });
  const lift = () => (fx.lastT = 0);
  target.addEventListener("pointerleave", lift);
  target.addEventListener("pointercancel", lift);

  const start = performance.now();
  let last = start;
  let frame = 0;
  let visible = false;
  // idle pixel art reads the same at 30fps (a full putImageData per frame); the pointer glitch needs every frame
  function loop(now) {
    frame = requestAnimationFrame(loop);
    if (!fx.power && now - last < 1000 / 31) return;
    const elapsed = (now - last) / 1000;
    const dt = Math.min(0.05, elapsed);
    last = now;
    fx.power *= Math.exp(-elapsed / 0.14);
    if (fx.power < 0.01) fx.power = 0;
    render(wrap((now - start) / 1000), dt);
  }
  function sync() {
    const run = visible && document.visibilityState === "visible";
    if (run && !frame) {
      last = performance.now();
      frame = requestAnimationFrame(loop);
    } else if (!run && frame) {
      cancelAnimationFrame(frame);
      frame = 0;
    }
  }
  new IntersectionObserver(([e]) => {
    visible = e.isIntersecting;
    sync();
  }).observe(canvas);
  document.addEventListener("visibilitychange", sync);
  render(0, 0);
  return { canvas };
}
