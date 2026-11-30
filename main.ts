// Cutest Dog Picture Showdown — chibi puppy peeking from a cardboard box.
// Pure stdlib: own rasterizer + manual PNG encoder (node:zlib + CRC32).
import { deflateSync } from "node:zlib";
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";

const W = 800;
const H = 800;

// ---------- deterministic PRNG ----------
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(20261201);

// ---------- framebuffer ----------
const px = new Uint8Array(W * H * 4);

type RGBA = [number, number, number, number];

function blend(x: number, y: number, c: RGBA) {
  if (x < 0 || y < 0 || x >= W || y >= H) return;
  const i = (y * W + x) * 4;
  const a = c[3] / 255;
  px[i] = Math.round(c[0] * a + px[i] * (1 - a));
  px[i + 1] = Math.round(c[1] * a + px[i + 1] * (1 - a));
  px[i + 2] = Math.round(c[2] * a + px[i + 2] * (1 - a));
  px[i + 3] = 255;
}
function smoothstep(e0: number, e1: number, v: number) {
  const t = Math.min(1, Math.max(0, (v - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}
// soft ellipse (cx,cy,rx,ry), rot in radians
function ellipse(cx: number, cy: number, rx: number, ry: number, rot: number, c: RGBA, soft = 2.5) {
  const R = Math.max(rx, ry) + soft + 2;
  const cos = Math.cos(-rot), sin = Math.sin(-rot);
  for (let y = Math.floor(cy - R); y <= cy + R; y++) {
    for (let x = Math.floor(cx - R); x <= cx + R; x++) {
      const dx = x - cx, dy = y - cy;
      const lx = dx * cos - dy * sin;
      const ly = dx * sin + dy * cos;
      const d = Math.sqrt((lx / rx) ** 2 + (ly / ry) ** 2);
      const cov = 1 - smoothstep(1 - soft / Math.max(rx, ry), 1 + soft / Math.max(rx, ry), d);
      if (cov > 0) blend(x, y, [c[0], c[1], c[2], Math.round(c[3] * cov)]);
    }
  }
}
function circle(cx: number, cy: number, r: number, c: RGBA, soft = 2) {
  ellipse(cx, cy, r, r, 0, c, soft);
}
function roundedRect(x0: number, y0: number, x1: number, y1: number, rad: number, c: RGBA, soft = 2) {
  for (let y = Math.floor(y0 - soft - 1); y <= y1 + soft + 1; y++) {
    for (let x = Math.floor(x0 - soft - 1); x <= x1 + soft + 1; x++) {
      const qx = Math.max(x0 + rad - x, 0, x - (x1 - rad));
      const qy = Math.max(y0 + rad - y, 0, y - (y1 - rad));
      const d = Math.sqrt(qx * qx + qy * qy);
      const inside = x >= x0 && x <= x1 && y >= y0 && y <= y1;
      const cov = inside ? 1 - smoothstep(rad - soft, rad + soft, d) : 0;
      if (cov > 0) blend(x, y, [c[0], c[1], c[2], Math.round(c[3] * cov)]);
    }
  }
}
function quad(p: [number, number][], c: RGBA) {
  const minY = Math.floor(Math.min(...p.map((q) => q[1])));
  const maxY = Math.ceil(Math.max(...p.map((q) => q[1])));
  for (let y = minY; y <= maxY; y++) {
    const xs: number[] = [];
    for (let i = 0; i < p.length; i++) {
      const [ax, ay] = p[i];
      const [bx, by] = p[(i + 1) % p.length];
      if ((ay <= y && by > y) || (by <= y && ay > y)) xs.push(ax + ((y - ay) / (by - ay)) * (bx - ax));
    }
    if (xs.length >= 2) {
      xs.sort((a, b) => a - b);
      for (let x = Math.round(xs[0]); x <= Math.round(xs[xs.length - 1]); x++) blend(x, y, c);
    }
  }
}
function thickLine(x0: number, y0: number, x1: number, y1: number, w: number, c: RGBA) {
  const len = Math.hypot(x1 - x0, y1 - y0);
  const steps = Math.max(2, Math.floor(len));
  for (let s = 0; s <= steps; s++) {
    const t = s / steps;
    circle(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, w / 2, c, 1.2);
  }
}
function heart(cx: number, cy: number, s: number, c: RGBA) {
  circle(cx - s * 0.32, cy - s * 0.18, s * 0.34, c, 1.5);
  circle(cx + s * 0.32, cy - s * 0.18, s * 0.34, c, 1.5);
  quad([[cx - s * 0.62, cy - s * 0.05], [cx + s * 0.62, cy - s * 0.05], [cx, cy + s * 0.75]], c);
}

// ---------- palette ----------
const CREAM: RGBA = [255, 243, 224, 255];
const CREAM_SH: RGBA = [247, 222, 190, 255];
const BROWN: RGBA = [176, 116, 72, 255];
const BROWN_D: RGBA = [138, 84, 48, 255];
const BROWN_L: RGBA = [206, 154, 105, 255];
const PINK: RGBA = [255, 150, 168, 255];
const PINK_D: RGBA = [240, 110, 138, 255];
const BLUSH: RGBA = [255, 170, 170, 120];
const DARK: RGBA = [52, 36, 30, 255];
const TEAL: RGBA = [64, 178, 172, 255];
const TEAL_D: RGBA = [42, 140, 136, 255];
const BOX: RGBA = [214, 164, 110, 255];
const BOX_D: RGBA = [186, 134, 84, 255];
const BOX_L: RGBA = [230, 188, 136, 255];

// ---------- background: soft gradient + bokeh ----------
for (let y = 0; y < H; y++) {
  const t = y / H;
  const r = Math.round(255 * (1 - t) + 205 * t);
  const g = Math.round(236 * (1 - t) + 238 * t);
  const b = Math.round(214 * (1 - t) + 222 * t);
  for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4;
    px[i] = r; px[i + 1] = g; px[i + 2] = b; px[i + 3] = 255;
  }
}
for (let k = 0; k < 26; k++) {
  const bx = rand() * W, by = rand() * H * 0.7, br = 12 + rand() * 42;
  circle(bx, by, br, [255, 255, 255, 26], 10);
}
circle(120, 110, 46, [255, 214, 150, 70], 12);
circle(680, 130, 34, [255, 255, 255, 60], 10);

// ground shadow
ellipse(400, 742, 270, 34, 0, [150, 120, 90, 90], 14);

// ---------- puppy body behind box (head first, box drawn over lower part) ----------
// floppy ears
ellipse(238, 330, 78, 150, 0.32, BROWN_D, 4);
ellipse(562, 330, 78, 150, -0.32, BROWN_D, 4);
ellipse(248, 340, 52, 118, 0.32, BROWN, 4);
ellipse(552, 340, 52, 118, -0.32, BROWN, 4);
ellipse(258, 352, 28, 78, 0.32, BROWN_L, 4);
ellipse(542, 352, 28, 78, -0.32, BROWN_L, 4);

// head
circle(400, 360, 196, CREAM, 3);
// soft shading on head sides
ellipse(250, 400, 70, 130, 0.2, [247, 222, 190, 110], 16);
ellipse(550, 400, 70, 130, -0.2, [247, 222, 190, 110], 16);
// forehead patch + tuft
ellipse(400, 205, 86, 46, 0, BROWN_L, 8);
ellipse(372, 168, 26, 20, -0.5, BROWN_L, 3);
ellipse(404, 158, 28, 22, 0.1, BROWN_L, 3);
ellipse(434, 170, 24, 18, 0.5, BROWN_L, 3);

// muzzle
ellipse(400, 452, 108, 74, 0, [255, 250, 240, 255], 4);
// nose
ellipse(400, 420, 34, 24, 0, DARK, 2);
ellipse(389, 412, 11, 7, -0.4, [255, 255, 255, 200], 1.5);
// mouth: smile + little tongue
thickLine(400, 444, 400, 462, 5, DARK);
thickLine(400, 462, 368, 474, 5, DARK);
thickLine(400, 462, 432, 474, 5, DARK);
roundedRect(378, 470, 422, 516, 18, PINK, 2);
thickLine(400, 478, 400, 504, 4, PINK_D);

// eyes: big & shiny, with a warm brown iris ring for extra charm
for (const ex of [318, 482]) {
  ellipse(ex, 352, 38, 48, 0, [92, 58, 40, 255], 2);
  ellipse(ex, 354, 33, 43, 0, DARK, 2);
  circle(ex - 11, 334, 12, [255, 255, 255, 255], 1.2);
  circle(ex + 12, 368, 6, [255, 255, 255, 220], 1.2);
  circle(ex + 4, 344, 3.5, [255, 255, 255, 180], 1);
  // upper lash hint
  thickLine(ex - 32, 318, ex + 32, 312, 6, DARK);
}
// eyebrows (gentle happy arcs)
thickLine(288, 292, 318, 280, 7, BROWN_D);
thickLine(318, 280, 350, 288, 7, BROWN_D);
thickLine(512, 292, 482, 280, 7, BROWN_D);
thickLine(482, 280, 450, 288, 7, BROWN_D);
// blush + freckles
ellipse(272, 430, 42, 24, 0, BLUSH, 10);
ellipse(528, 430, 42, 24, 0, BLUSH, 10);
for (const [fx, fy] of [[330, 436], [346, 446], [454, 446], [470, 436]] as [number, number][]) {
  circle(fx, fy, 3.2, [196, 140, 100, 200], 1);
}

// ---------- scarf ----------
roundedRect(296, 536, 504, 584, 22, TEAL, 3);
roundedRect(296, 552, 504, 566, 8, TEAL_D, 2);
roundedRect(452, 576, 500, 646, 12, TEAL, 3);
roundedRect(452, 620, 500, 634, 6, [255, 214, 120, 255], 2);
for (let i = 0; i < 5; i++) thickLine(460 + i * 9, 646, 460 + i * 9, 660, 4, TEAL_D);

// ---------- cardboard box (front) ----------
quad([[196, 596], [604, 596], [576, 748], [224, 748]], BOX);
quad([[196, 596], [604, 596], [588, 636], [212, 636]], BOX_D); // inner shadow band
// side flaps open
quad([[196, 596], [118, 548], [150, 512], [240, 572]], BOX_L);
quad([[604, 596], [682, 548], [650, 512], [560, 572]], BOX_L);
// tape stripe + label
quad([[388, 636], [412, 636], [408, 748], [392, 748]], [196, 150, 96, 255]);
roundedRect(300, 660, 388, 712, 8, [255, 248, 230, 255], 2);
heart(344, 684, 26, PINK_D);

// paws over the box edge
for (const pawX of [288, 512]) {
  ellipse(pawX, 600, 52, 38, 0, CREAM, 3);
  ellipse(pawX, 612, 30, 18, 0, CREAM_SH, 4);
  for (const off of [-22, 0, 22]) thickLine(pawX + off, 578, pawX + off, 596, 4, [214, 170, 128, 255]);
}

// small floating hearts (original touch, kept minimal)
heart(150, 300, 30, [255, 150, 168, 190]);
heart(656, 330, 22, [255, 170, 120, 180]);
heart(628, 236, 16, [255, 150, 168, 160]);

// ---------- PNG encoder (manual) ----------
const crcTable = new Int32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  crcTable[n] = c;
}
function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}
function encodePNG(): Buffer {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const raw = Buffer.alloc(H * (1 + W * 4));
  for (let y = 0; y < H; y++) {
    raw[y * (1 + W * 4)] = 0; // filter: none
    Buffer.from(px.buffer, y * W * 4, W * 4).copy(raw, y * (1 + W * 4) + 1);
  }
  const idat = deflateSync(raw, { level: 9 });
  return Buffer.concat([sig, chunk("IHDR", ihdr), chunk("IDAT", idat), chunk("IEND", Buffer.alloc(0))]);
}

const outPath = process.env.OUTPUT_PATH ?? "/output/entry.png";
mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, encodePNG());
console.log(`wrote ${outPath} (${W}x${H})`);
