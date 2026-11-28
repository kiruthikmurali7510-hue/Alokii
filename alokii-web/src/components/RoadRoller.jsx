// src/components/RoadRoller.jsx
// Looping canvas animation of a vibratory road roller compacting rough fill into a road (blue palette, 1.7 m/s).
// The drawing, physics and soil simulation below are the original animation code, unchanged;
// only the wrapper (mount/unmount, start-when-visible) is new.
import React, { useEffect, useRef } from 'react';
import './RoadRoller.css';

// Runs the animation on `canvas`. Returns a cleanup function.
function startRoadRoller(canvas) {
const W = 1400, H = 420;
const cv = canvas;
const ctx = cv.getContext('2d');
const TAU = Math.PI * 2;

/* ================= real-world scale =================
   Drum Ø ≈ 1.5 m → 1 m ≈ 81 px.  Working speed 4.3 km/h (1.2 m/s).
   Drum vibration: 30 Hz, ~1.5 mm — far too small and fast to see at this scale,
   so it shows only as a faint shimmer of the drum.
   Loose lift compacts ≈ 25 %, so the loose surface sits ≈ 7 px above grade.     */
const PX_PER_M = 81;
const SPEED = 1.7 * PX_PER_M;
const G = 9.81 * PX_PER_M;
const VIB = 0.28;                 // on-screen drum shimmer, px
const LOOSE = 7;

// machine is drawn in photo-reference units and mapped onto the screen
const S = 0.9, GROUND = 340, MID = 700, REF_MID = 336, REF_GROUND = 368;
const sx = xr => MID + (xr - REF_MID) * S;
const TIRE = {x: sx(232), cy: 302, r: 68};        // ref units for cy, r
const DRUM = {x: sx(540), cy: 300, r: 68};
const TR = TIRE.r * S, DR = DRUM.r * S;           // screen radii
const WHEELBASE = DRUM.x - TIRE.x;
const ROAD_L = 40, ROAD_R = 1360;

// ================= ground: loose lift profile (periodic) =================
const P = 2400;
let seed = 11;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const prof = new Float32Array(P);
{
  const step = 8, n = P / step, c = [];
  for (let i = 0; i < n; i++) c.push((rnd() - 0.5) * 6);
  for (let x = 0; x < P; x++) { const i = Math.floor(x / step), t = (x % step) / step; prof[x] = c[i] * (1 - t) + c[(i + 1) % n] * t; }
  for (let x = 80; x < P - 40; x += 90 + rnd() * 170) {
    const sgn = rnd() < 0.65 ? 1 : -0.45, amp = sgn * (6 + rnd() * 10), w = (sgn > 0 ? 5 : 9) + rnd() * 9;
    for (let k = -40; k <= 40; k++) prof[(Math.round(x) + k + P) % P] += amp * Math.exp(-(k * k) / (2 * w * w));
  }
}
const hBase = wx => { const m = ((wx % P) + P) % P, i = Math.floor(m), t = m - i; return prof[i] * (1 - t) + prof[(i + 1) % P] * t; };

/* Opening stretch: the ground the roller crosses in roughly its first 13 s on screen is a
   badly churned patch: rolling humps, deep ruts, frequent clods. It then eases off over
   ~3 s into the normal rough lift, so a 20–40 s viewing opens busy and settles down.    */
const ROUGH_END = 864 + 13 * SPEED, EASE = 3 * SPEED, XL = Math.ceil(ROUGH_END + EASE + 50);
const extra = new Float32Array(XL);
{
  // long humps and hollows of varying length
  let x = 0;
  while (x < XL) {
    const up = rnd() < 0.55, len = 90 + rnd() * 220, amp = up ? (3 + rnd() * 6) : -(2 + rnd() * 3);
    for (let k = 0; k < len && x + k < XL; k++) extra[Math.floor(x + k)] += amp * Math.sin(Math.PI * k / len);
    x += len;
  }
  // tyre ruts: sharp-edged dips
  for (let x2 = 60 + rnd() * 80; x2 < XL; x2 += 140 + rnd() * 260) {
    const w = 14 + rnd() * 16, d = 2.5 + rnd() * 3;      // shallow, rounded ruts
    for (let k = 0; k < w && x2 + k < XL; k++) extra[Math.floor(x2 + k)] -= d * Math.sin(Math.PI * k / w) ** 2;
  }
  // clods and stones: frequent, varied
  for (let x3 = 20; x3 < XL; x3 += 28 + rnd() * 70) {
    const up = rnd() < 0.8, amp = up ? (5 + rnd() * 12) : -(2 + rnd() * 3), w = up ? 3 + rnd() * 7 : 6 + rnd() * 6;
    for (let k = -25; k <= 25; k++) { const i = Math.floor(x3) + k; if (i >= 0 && i < XL) extra[i] += amp * Math.exp(-(k * k) / (2 * w * w)); }
  }
  for (let i = 0; i < XL; i++) {
    const t = clamp01Pre((i - ROUGH_END) / EASE);
    extra[i] *= 1 - t * t * (3 - 2 * t);
  }
}
function clamp01Pre(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
const hl = wx => {
  let v = hBase(wx);
  if (wx >= 0 && wx < XL - 1) { const i = Math.floor(wx), t = wx - i; v += extra[i] * (1 - t) + extra[i + 1] * t; }
  return v;
};
// hard lumps (stones, clods) only partly give way under the drum: what's left lifts it
const hard = wx => Math.max(0, hl(wx) - 8) * 0.55;

// Stones jolt the drum only once they are actually under it (not while they are still
// buried in the pile of soil ahead). The drum is a rigid circle resting on what's left of them.
function drumLift(off) {
  let best = 0;
  for (let dx = -DR * 0.15; dx <= DR * 0.22; dx += 1) {
    const v = hard(DRUM.x + dx + off) - (DR - Math.sqrt(DR * DR - dx * dx));
    if (v > best) best = v;
  }
  return Math.min(best, 9);
}

const clamp01 = v => v < 0 ? 0 : v > 1 ? 1 : v;
const TIRE_PATCH = 18;

/* ================= the soil pile pushed ahead of the drum =================
   Pushed soil is kept as its own layer B (thickness, px) on top of the ground, stored per
   world-pixel cell so it travels with the ground.
   - Supply: the drum shaves the tops of the highs it runs into and rolls loose soil forward.
     Pile soil that ends up under the drum is mostly shoved forward again; a little is pressed in.
   - Slumping: pushed soil is loose and shaken by the drum, so wherever the surface is steeper
     than its angle of repose it slides downhill. A dip arriving at the pile fills up with
     soil sliding into it, and the pile shrinks by exactly that much.                     */
const NB = 4096, B = new Float32Array(NB);
const bi = i => ((i % NB) + NB) % NB;
const ZONE = 120;                  // how far ahead of the drum the loose pile can spread, px
const REPOSE = 0.5;                // max stable slope of loose soil (~27°)
const PUSH_HIGH = 0.3, PUSH_BASE = 0.5, REPUSH = 0.9, UNDER = 1.8;

const rawH = wx => LOOSE + hl(wx);                       // untouched ground height above grade
const arcH = (x, drumCY) => {                            // drum underside height above grade at screen x
  const d = x - DRUM.x;
  return Math.abs(d) < DR ? GROUND - (drumCY + Math.sqrt(DR * DR - d * d)) : Infinity;
};
const baseH = (x, wx, drumCY) => Math.min(rawH(wx), arcH(x, drumCY));
const Bat = wx => { const i = Math.floor(wx), t = wx - i; return B[bi(i)] * (1 - t) + B[bi(i + 1)] * t; };

let pileArea = 0;
function updateSoil(off, dt, drumCY) {
  const i0 = Math.floor(DRUM.x + off), i1 = i0 + Math.ceil(DR) + ZONE;
  // soil that has passed the drum's bottom is compacted into the road
  for (let i = i0 - Math.ceil(DR) - 4; i <= i0; i++) B[bi(i)] = 0;
  // fresh cells beyond the zone start clean
  for (let i = i1 + 1; i <= i1 + 6; i++) B[bi(i)] = 0;

  // 1) pile soil now inside the drum's outline is shoved forward
  let carry = 0;
  for (let i = i0 + 1; i <= i0 + Math.ceil(DR); i++) {
    const x = i - off, room = Math.max(0, arcH(x, drumCY) - rawH(i));
    const k = bi(i);
    if (B[k] > room) { carry += (B[k] - room) * REPUSH; B[k] = room; }
  }
  // 1b) the drum keeps rolling onto the foot of the pile and presses that soil into the road
  for (let i = i0 + 1; i <= i0 + Math.ceil(DR * 0.7); i++) B[bi(i)] *= Math.max(0, 1 - UNDER * dt);
  // 2) newly shaved highs + loosened top layer
  const meet = DRUM.x + Math.sqrt(DR * DR - (DR - LOOSE) ** 2);
  carry += (PUSH_HIGH * Math.max(0, hl(meet + off)) + PUSH_BASE) * SPEED * dt;

  // 3) drop it against the drum face, filling upward along the face where there is room
  for (let i = i0 + 1; i <= i1 && carry > 1e-4; i++) {
    const x = i - off, top = arcH(x, drumCY), k = bi(i);
    const room = (top === Infinity ? 1e9 : top - rawH(i)) - B[k];
    if (room <= 0.05) continue;
    const put = Math.min(room, carry, 2.5);
    B[k] += put; carry -= put;
  }

  // 4) slumping: loose soil slides down any slope steeper than its angle of repose
  for (let it = 0; it < 14; it++) {
    const fwd = it % 2 === 0;
    for (let n = 0; n < i1 - i0; n++) {
      const i = fwd ? i0 + 1 + n : i1 - 1 - n;
      const ka = bi(i), kb = bi(i + 1);
      const xa = i - off, xb = i + 1 - off;
      const ha = baseH(xa, i, drumCY) + B[ka], hb = baseH(xb, i + 1, drumCY) + B[kb];
      const d = ha - hb;
      if (Math.abs(d) <= REPOSE) continue;
      let m = (Math.abs(d) - REPOSE) * 0.35;
      if (d > 0) {                                     // a → b
        m = Math.min(m, B[ka]);
        const capB = arcH(xb, drumCY) - baseH(xb, i + 1, drumCY) - B[kb];
        m = Math.min(m, Math.max(0, capB));
        B[ka] -= m; B[kb] += m;
      } else {                                         // b → a
        m = Math.min(m, B[kb]);
        const capA = arcH(xa, drumCY) - baseH(xa, i, drumCY) - B[ka];
        m = Math.min(m, Math.max(0, capA));
        B[kb] -= m; B[ka] += m;
      }
    }
  }
  let a2 = 0; for (let i = i0; i <= i1; i++) a2 += B[bi(i)];
  pileArea = a2;
  for (let i = i0; i <= i1; i++) if (!Number.isFinite(B[bi(i)])) B[bi(i)] = 0;
}

// ground height (canvas y) at screen x, given current drum centre height
function surface(x, off, drumCY) {
  const wx = x + off;
  let y;
  if (x > DRUM.x) {
    y = GROUND - (baseH(x, wx, drumCY) + Bat(wx));
  } else {
    y = GROUND - 0.1 * hl(wx);                                                     // after one drum pass
    const t = clamp01((x - (TIRE.x - TIRE_PATCH)) / (2 * TIRE_PATCH));            // tyre irons the rest
    y = GROUND + (y - GROUND) * t;
  }
  const d = x - DRUM.x;
  if (Math.abs(d) < DR) y = Math.max(y, drumCY + Math.sqrt(DR * DR - d * d));    // nothing inside the drum
  return Number.isFinite(y) ? y : GROUND - (x > DRUM.x ? LOOSE : 0);
}

// ================= sizing =================
function resize() {
  const r = cv.getBoundingClientRect(), d = Math.min(window.devicePixelRatio || 1, 2);
  cv.width = Math.round(r.width * d); cv.height = Math.round(r.height * d);
}
const ro = new ResizeObserver(resize);
ro.observe(cv);
let raf = 0;

// ================= drawing helpers (reference units) =================
const LW = 4.6, LW2 = 2.6;
const BLACK = '#0F172A', WHITE = '#fff';
const BODY = '#2563EB', BODY_D = '#1D4ED8', PALE = '#DBEAFE', GLASS = '#BFDBFE', STEEL = '#CBD5E1', ACCENT = '#16A34A';
const poly = pts => { ctx.beginPath(); pts.forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])); ctx.closePath(); };
const rr = (x, y, w, h, r) => { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); };
const circle = (x, y, r) => { ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); };
const paint = (fill = WHITE, w = LW) => { ctx.fillStyle = fill; ctx.fill(); ctx.lineWidth = w; ctx.strokeStyle = BLACK; ctx.stroke(); };
const solid = () => { ctx.fillStyle = BLACK; ctx.fill(); };
const line = (x1, y1, x2, y2, w = LW2, c = BLACK) => { ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.lineWidth = w; ctx.strokeStyle = c; ctx.stroke(); };
const dot = (x, y, r, c = BLACK) => { circle(x, y, r); ctx.fillStyle = c; ctx.fill(); };
function mesh(pts, gap) {           // louvre mesh clipped to a panel
  poly(pts); paint(PALE, LW2);
  ctx.save(); poly(pts); ctx.clip();
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  for (let x = Math.min(...xs) - 60; x < Math.max(...xs) + 60; x += gap) {
    line(x, Math.min(...ys), x + 40, Math.max(...ys), 1.1);
    line(x + 40, Math.min(...ys), x, Math.max(...ys), 1.1);
  }
  ctx.restore();
}

// ---------------- rear engine body ----------------
function drawRear() {
  // exhaust stack
  rr(203, 110, 11, 48, [5, 5, 0, 0]); solid();
  // engine hood with wheel arch
  const ar = 80, cy = TIRE.cy, a = Math.asin((262 - cy) / ar);
  ctx.beginPath();
  ctx.moveTo(62, 262); ctx.lineTo(64, 214);
  ctx.quadraticCurveTo(66, 190, 92, 181);
  ctx.quadraticCurveTo(172, 157, 270, 151);
  ctx.lineTo(290, 151); ctx.lineTo(290, 262);
  ctx.lineTo(232 + ar * Math.cos(a), 262);
  ctx.arc(232, cy, ar, a, Math.PI - a, true);
  ctx.closePath(); paint(BODY);
  // fender liner
  ctx.beginPath(); ctx.arc(232, cy, ar - 4, a - 0.02, Math.PI - a + 0.02, true);
  ctx.lineWidth = 8; ctx.strokeStyle = BLACK; ctx.stroke();
  // body crease + panel seams
  ctx.beginPath(); ctx.moveTo(146, 238); ctx.quadraticCurveTo(160, 196, 268, 186); ctx.lineWidth = LW2; ctx.stroke();
  line(120, 168, 124, 256, 1.6);
  // louvres
  mesh([[76, 208], [110, 199], [110, 248], [76, 255]], 7);
  mesh([[156, 176], [198, 167], [198, 212], [156, 220]], 7);
  // rear bumper / counterweight
  rr(52, 262, 92, 36, 3); paint(BODY_D);
  line(56, 280, 140, 280, 1.6);
  rr(55, 266, 10, 8, 1.5); solid();                        // tail light
  poly([[60, 298], [124, 298], [118, 312], [64, 312]]); paint(WHITE, LW2);
  poly([[144, 262], [162, 262], [162, 318], [144, 318]]); solid();   // dark fender wall
}

// ---------------- cab ----------------
function drawCab() {
  poly([[262, 76], [398, 70], [412, 86], [419, 170], [421, 240], [272, 240], [272, 151], [262, 151]]); solid();
  rr(258, 66, 146, 9, 2); solid();                         // roof
  rr(392, 58, 12, 10, 2); ctx.fillStyle = ACCENT; ctx.fill();                         // beacon
  // glass
  const panes = [
    [[277, 87], [298, 87], [298, 167], [277, 167]],
    [[306, 85], [378, 83], [378, 167], [306, 169]],
    [[386, 85], [403, 88], [412, 167], [386, 167]],
    [[306, 182], [378, 182], [378, 213], [306, 213]],
  ];
  const roundPoly = (pts, r) => {
    ctx.beginPath();
    const n = pts.length, mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const s = mid(pts[n - 1], pts[0]); ctx.moveTo(s[0], s[1]);
    for (let i = 0; i < n; i++) { const p = pts[i], q = pts[(i + 1) % n]; ctx.arcTo(p[0], p[1], q[0], q[1], r); }
    ctx.closePath();
  };
  // plain glass with one clean glare streak (same angle everywhere, reads well small)
  for (const p of panes) {
    roundPoly(p, 4); ctx.fillStyle = GLASS; ctx.fill();
    ctx.save(); roundPoly(p, 4); ctx.clip();
    for (const c of [605, 619]) line(250, -1.4 * 250 + c, 430, -1.4 * 430 + c, 2.2);
    for (const c of [722]) line(250, -1.4 * 250 + c, 430, -1.4 * 430 + c, 2.2);
    ctx.restore();
  }
  // door handle, mirror
  line(366, 196, 374, 196, 2.2, WHITE);
  line(405, 74, 414, 88, 2.4); rr(410, 88, 8, 30, 2); solid();
}

// ---------------- chassis between cab and drum frame ----------------
function drawChassis() {
  rr(276, 238, 130, 18, 3); paint(BODY_D);                       // deck
  rr(292, 256, 98, 72, 4); paint(BODY);                        // centre frame
  rr(300, 284, 30, 38, 2); paint(WHITE, LW2);              // step
  line(303, 302, 327, 302, 2);
  rr(337, 256, 9, 46, 3); paint(WHITE, LW2);               // steering cylinder
  circle(341, 312, 6); paint(WHITE, LW2);
  rr(356, 268, 38, 54, 5); paint(BODY_D);                        // articulation joint
  circle(375, 295, 9); paint(WHITE, LW2); dot(375, 295, 3);
}

// ---------------- tyre: smooth-shouldered compaction tyre on a steel rim ----------------
function drawTire(ang) {
  const cx = 232, cy = TIRE.cy, r = TIRE.r, N = 180;
  // rubber, flattened slightly where it carries the load
  ctx.beginPath();
  for (let i = 0; i <= N; i++) {
    const a = i / N * TAU, rr2 = r + (Math.sin(a) > 0.9 ? 0.8 : 0);    // tiny sidewall bulge at the bottom
    const x = cx + rr2 * Math.cos(a), y = Math.min(cy + rr2 * Math.sin(a), REF_GROUND);
    i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
  }
  ctx.closePath(); solid();
  // tread grooves on the shoulder, turning with the wheel
  for (let i = 0; i < 30; i++) {
    const a = ang + i * TAU / 30, c = Math.cos(a), s = Math.sin(a);
    const y1 = cy + (r - 7) * s, y2 = cy + (r - 1) * s;
    if (y2 > REF_GROUND - 1) continue;
    line(cx + (r - 7) * c, y1, cx + (r - 1) * c, y2, 1.6, WHITE);
  }
  // sidewall highlight
  ctx.beginPath(); ctx.arc(cx, cy, r - 13, Math.PI * 1.05, Math.PI * 1.45); ctx.lineWidth = 1.3; ctx.strokeStyle = WHITE; ctx.stroke();
  // rim
  circle(cx, cy, 42); paint(STEEL, 3);
  circle(cx, cy, 37); ctx.lineWidth = 1.6; ctx.stroke();
  circle(cx, cy, 25); ctx.lineWidth = 2.2; ctx.stroke();
  circle(cx, cy, 11); paint(WHITE, 2.6);
  dot(cx, cy, 3.5);
  for (let i = 0; i < 10; i++) { const a = ang + i * TAU / 10; dot(cx + 18 * Math.cos(a), cy + 18 * Math.sin(a), 2); }
  for (let i = 0; i < 6; i++) { const a = ang + 0.3 + i * TAU / 6; dot(cx + 31 * Math.cos(a), cy + 31 * Math.sin(a), 3); }
}

// ---------------- drum + its frame ----------------
function drawDrumFrame(ang, dyDrum, vx, vy) {
  // the steel drum (sits on rubber buffers, so it can move relative to its frame)
  ctx.save(); ctx.translate(vx, dyDrum + vy);
  const cx = 540, cy = DRUM.cy, r = DRUM.r;
  circle(cx, cy, r); paint(STEEL);
  circle(cx, cy, r - 7); ctx.lineWidth = 1.8; ctx.stroke();
  for (let i = 0; i < 4; i++) {                      // kidney cut-outs in the end plate
    const a = ang + i * TAU / 4;
    ctx.save(); ctx.translate(cx + 38 * Math.cos(a), cy + 38 * Math.sin(a)); ctx.rotate(a + Math.PI / 2);
    ctx.beginPath(); ctx.ellipse(0, 0, 15, 9, 0, 0, TAU); solid(); ctx.restore();
  }
  ctx.restore();

  // slim drum guard following the drum's curve, then the side plate (both part of the frame)
  {
    const gx = 540, gy = DRUM.cy, ro = 80, ri = 74;
    const aF = Math.asin((262 - gy) / ro), aR = Math.PI - aF;          // where it meets the plate top
    ctx.beginPath();
    ctx.arc(gx, gy, ro, aR, aF + TAU);
    ctx.arc(gx, gy, ri, Math.asin((262 - gy) / ri) + TAU, Math.PI - Math.asin((262 - gy) / ri), true);
    ctx.closePath(); paint(PALE, LW2 + 0.6);
    // stiffening ribs
    for (const a of [-2.2, -1.57, -0.95]) line(gx + ri * Math.cos(a), gy + ri * Math.sin(a), gx + ro * Math.cos(a), gy + ro * Math.sin(a), 1.8);
  }
  rr(386, 261, 236, 64, 4); paint(BODY);
  rr(424, 270, 58, 20, 2); paint(WHITE, LW2);
  rr(506, 283, 38, 40, 4); paint(WHITE, LW2);         // vibration motor cover
  circle(525, 303, 9); paint(WHITE, LW2);
  for (const [x, y] of [[398, 272], [398, 314], [496, 272], [556, 272], [610, 272], [610, 314], [556, 314], [496, 314], [440, 314], [584, 293]]) dot(x, y, 2.2);
  // rubber buffer studs + rear scraper
  for (const x of [452, 470, 592]) { rr(x - 6, 325, 12, 6, 1.5); solid(); }
  poly([[438, 325], [452, 325], [474, 352], [468, 356]]); paint(WHITE, LW2);
}

// ================= particles: stones flicked by the drum =================
const grit = [];
function updateGrit(dt, off, drumCY) {
  const meet = DRUM.x + Math.sqrt(DR * DR - (DR - LOOSE) ** 2);
  if (hl(meet + off) > 7 && Math.random() < 0.25) {
    grit.push({x: meet, y: GROUND - LOOSE - hl(meet + off), vx: 20 + Math.random() * 50, vy: -(40 + Math.random() * 70), r: 1.1 + Math.random() * 1.2});
  }
  for (const g of grit) { g.vy += G * dt; g.x += (g.vx - SPEED) * dt; g.y += g.vy * dt; }
  for (let i = grit.length - 1; i >= 0; i--) {
    const g = grit[i];
    if (g.vy > 0 && g.y >= surface(g.x, off, drumCY)) grit.splice(i, 1);
  }
}
function drawGrit() { ctx.fillStyle = BLACK; for (const g of grit) { circle(g.x, g.y, g.r); ctx.fill(); } }

// ================= road =================
function drawRoad(off, drumCY) {
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  // soft ground fill under the surface line
  ctx.beginPath();
  for (let x = ROAD_L; x <= ROAD_R; x += 1) { const y = surface(x, off, drumCY); x === ROAD_L ? ctx.moveTo(x, y) : ctx.lineTo(x, y); }
  ctx.lineTo(ROAD_R, H); ctx.lineTo(ROAD_L, H); ctx.closePath();
  const gr = ctx.createLinearGradient(0, GROUND - 20, 0, H); gr.addColorStop(0, '#DBEAFE'); gr.addColorStop(1, '#FFFFFF');
  ctx.fillStyle = gr; ctx.fill();
  ctx.strokeStyle = BLACK; ctx.lineWidth = 4;
  ctx.beginPath();
  for (let x = ROAD_L; x <= ROAD_R; x += 1) { const y = surface(x, off, drumCY); x === ROAD_L ? ctx.moveTo(x, y) : ctx.lineTo(x, y); }
  ctx.stroke();
}

// ================= machine dynamics =================
// The drum frame rides on the drum through rubber buffers: a spring-damper (~3.5 Hz, lightly damped).
// The frame is pinned to the rear body by the articulation joint, which steers and lets the halves
// roll but does not bend in pitch, so when the frame rises the whole machine tips about the rear tyre.
let zF = 0, vF = 0;
const K = (TAU * 3.5) ** 2, C = 2 * 0.3 * TAU * 3.5;
function step(lift, dt) {
  const n = 8, h = dt / n;
  for (let i = 0; i < n; i++) { const a = K * (lift - zF) - C * vF; vF += a * h; zF += vF * h; }
  if (!Number.isFinite(zF) || !Number.isFinite(vF)) { zF = lift; vF = 0; }
}

function drawMachine(off, lift) {
  const pitch = -Math.atan2(zF, WHEELBASE);
  const ph = Math.random() * TAU;                       // 30 Hz is faster than the screen
  const vx = Math.cos(ph) * VIB / S, vy = Math.sin(ph) * VIB / S;

  ctx.save();
  ctx.translate(TIRE.x, GROUND); ctx.rotate(pitch); ctx.translate(-TIRE.x, -GROUND);
  ctx.translate(MID - REF_MID * S, GROUND - REF_GROUND * S); ctx.scale(S, S);
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  drawRear(); drawCab(); drawChassis();
  // drum sits at its own lift; the frame (already moved by the pitch) lags behind on its buffers
  drawDrumFrame(off / DR, -(lift - zF) / S, vx, vy);
  drawTire(off / TR);
  ctx.restore();
}

// ================= loop =================
let start = null, last = null;
function frame(now) {
  if (start === null) start = last = now;
  let dt = (now - last) / 1000; last = now;
  if (!(dt > 0)) dt = 0; else if (dt > 0.05) dt = 0.05;   // guard against odd timestamps
  const off = (now - start) / 1000 * SPEED;
  const lift = drumLift(off);
  step(lift, dt);
  const drumCY = GROUND - DR - lift;
  updateSoil(off, dt, drumCY);

  const s = cv.width / W;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = WHITE; ctx.fillRect(0, 0, cv.width, cv.height);
  ctx.setTransform(s, 0, 0, s, 0, 0);
  drawRoad(off, drumCY);
  updateGrit(dt, off, drumCY);
  drawMachine(off, lift);
  drawGrit();
  raf = requestAnimationFrame(frame);
}
resize();
raf = requestAnimationFrame(frame);
return () => { cancelAnimationFrame(raf); ro.disconnect(); };
}

export default function RoadRoller() {
  const stageRef = useRef(null);
  const canvasRef = useRef(null);

  useEffect(() => {
    const stage = stageRef.current;
    const canvas = canvasRef.current;
    let stop = null;
    let io = null;
    const begin = () => { if (!stop) stop = startRoadRoller(canvas); };
    // Start the clock only once the stage is actually on screen (the rough opening
    // stretch is timed from the start), and tear everything down on unmount.
    if (typeof IntersectionObserver === 'function') {
      io = new IntersectionObserver((entries) => {
        if (entries.some((e) => e.isIntersecting)) { begin(); io.disconnect(); io = null; }
      });
      io.observe(stage);
    } else {
      begin();
    }
    return () => { if (io) io.disconnect(); if (stop) stop(); };
  }, []);

  return (
    <div className="road-roller">
      <div className="road-roller__stage" ref={stageRef}>
        <canvas
          ref={canvasRef}
          aria-label="Looping animation of a vibratory road roller compacting a rough, loose layer into a smooth road"
        />
      </div>
    </div>
  );
}
