// first-note-badge-20261205 — FIRST NOTE: Badge Presentation Sprint
//
// A program that draws ONE image (a presentation of the FIRST NOTE badge)
// entirely from code and writes it to /output/entry.png.
//
// The image is an ORIGINAL ILLUSTRATION rendered programmatically: a
// "Detail Passport" card showing the FIRST NOTE stamp, the entrant's name,
// Prelude Pass number and personal 8-note melody. It is NOT a screenshot
// and NOT a downloaded image — we hold no genuine Soundcheck badge, so
// nothing here claims to be one. Every pixel is produced by the rasterizer
// below (rects, circles, lines, a 5x7 bitmap font and a hand-rolled PNG
// encoder using only Node built-ins). No network, no files read, no
// randomness: the output is byte-identical on every run.
//
// Gate: PNG, <= 1 MiB, <= 1024 x 1024 px. Output here is 1024 x 1024.

import { deflateSync } from "node:zlib";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";

// ---------------------------------------------------------------------------
// Pixel canvas
// ---------------------------------------------------------------------------

type RGB = [number, number, number];

const W = 1024;
const H = 1024;

class Canvas {
  readonly w = W;
  readonly h = H;
  readonly data = Buffer.alloc(W * H * 3);

  set(x: number, y: number, c: RGB): void {
    const xi = Math.round(x);
    const yi = Math.round(y);
    if (xi < 0 || yi < 0 || xi >= W || yi >= H) return;
    const i = (yi * W + xi) * 3;
    this.data[i] = c[0];
    this.data[i + 1] = c[1];
    this.data[i + 2] = c[2];
  }

  fillRect(x: number, y: number, w: number, h: number, c: RGB): void {
    const x0 = Math.max(0, Math.floor(x));
    const y0 = Math.max(0, Math.floor(y));
    const x1 = Math.min(W, Math.ceil(x + w));
    const y1 = Math.min(H, Math.ceil(y + h));
    for (let yy = y0; yy < y1; yy++) {
      for (let xx = x0; xx < x1; xx++) {
        const i = (yy * W + xx) * 3;
        this.data[i] = c[0];
        this.data[i + 1] = c[1];
        this.data[i + 2] = c[2];
      }
    }
  }

  hline(x0: number, x1: number, y: number, c: RGB, t = 1): void {
    for (let k = 0; k < t; k++) this.fillRect(x0, y + k, x1 - x0, 1, c);
  }

  vline(x: number, y0: number, y1: number, c: RGB, t = 1): void {
    for (let k = 0; k < t; k++) this.fillRect(x + k, y0, 1, y1 - y0, c);
  }

  rect(x: number, y: number, w: number, h: number, c: RGB, t = 1): void {
    this.hline(x, x + w, y, c, t);
    this.hline(x, x + w, y + h - t, c, t);
    this.vline(x, y, y + h, c, t);
    this.vline(x + w - t, y, y + h, c, t);
  }

  line(x0: number, y0: number, x1: number, y1: number, c: RGB, t = 1): void {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const steps = Math.max(Math.abs(dx), Math.abs(dy));
    for (let s = 0; s <= steps; s++) {
      const px = x0 + (dx * s) / steps;
      const py = y0 + (dy * s) / steps;
      for (let a = 0; a < t; a++) {
        for (let b = 0; b < t; b++) this.set(px + a, py + b, c);
      }
    }
  }

  fillCircle(cx: number, cy: number, r: number, c: RGB): void {
    for (let yy = Math.floor(cy - r); yy <= Math.ceil(cy + r); yy++) {
      for (let xx = Math.floor(cx - r); xx <= Math.ceil(cx + r); xx++) {
        const dx = xx - cx;
        const dy = yy - cy;
        if (dx * dx + dy * dy <= r * r) this.set(xx, yy, c);
      }
    }
  }

  circle(cx: number, cy: number, r: number, c: RGB, t = 1): void {
    for (let k = 0; k < t; k++) {
      const rr = r - k;
      for (let a = 0; a < 360; a += 0.35) {
        const rad = (a * Math.PI) / 180;
        this.set(cx + rr * Math.cos(rad), cy + rr * Math.sin(rad), c);
      }
    }
  }

  fillEllipse(cx: number, cy: number, rx: number, ry: number, c: RGB): void {
    for (let yy = Math.floor(cy - ry); yy <= Math.ceil(cy + ry); yy++) {
      for (let xx = Math.floor(cx - rx); xx <= Math.ceil(cx + rx); xx++) {
        const dx = (xx - cx) / rx;
        const dy = (yy - cy) / ry;
        if (dx * dx + dy * dy <= 1) this.set(xx, yy, c);
      }
    }
  }

  fillRoundRect(x: number, y: number, w: number, h: number, r: number, c: RGB): void {
    this.fillRect(x + r, y, w - 2 * r, h, c);
    this.fillRect(x, y + r, w, h - 2 * r, c);
    this.fillCircle(x + r, y + r, r, c);
    this.fillCircle(x + w - r, y + r, r, c);
    this.fillCircle(x + r, y + h - r, r, c);
    this.fillCircle(x + w - r, y + h - r, r, c);
  }

  roundRect(x: number, y: number, w: number, h: number, r: number, c: RGB, t = 1): void {
    // Border by drawing a filled round rect, then the inner area in the
    // colour underneath is NOT known here, so draw the outline manually:
    // four straight runs plus four quarter-circle arcs.
    this.hline(x + r, x + w - r, y, c, t);
    this.hline(x + r, x + w - r, y + h - t, c, t);
    this.vline(x, y + r, y + h - r, c, t);
    this.vline(x + w - t, y + r, y + h - r, c, t);
    const corners: Array<[number, number, number, number]> = [
      [x + r, y + r, 180, 270],
      [x + w - r, y + r, 270, 360],
      [x + r, y + h - r, 90, 180],
      [x + w - r, y + h - r, 0, 90],
    ];
    for (const [cx, cy, a0, a1] of corners) {
      for (let k = 0; k < t; k++) {
        const rr = r - k;
        for (let a = a0; a <= a1; a += 0.5) {
          const rad = (a * Math.PI) / 180;
          this.set(cx + rr * Math.cos(rad), cy + rr * Math.sin(rad), c);
        }
      }
    }
  }

  // Small 5-pointed star, drawn from code.
  star(cx: number, cy: number, r: number, c: RGB): void {
    const pts: Array<[number, number]> = [];
    for (let i = 0; i < 10; i++) {
      const rad = (i % 2 === 0 ? r : r * 0.45) * 1;
      const ang = (Math.PI / 2) * -1 + (i * Math.PI) / 5;
      pts.push([cx + rad * Math.cos(ang), cy + rad * Math.sin(ang)]);
    }
    for (let i = 0; i < 10; i++) {
      const [x0, y0] = pts[i];
      const [x1, y1] = pts[(i + 1) % 10];
      this.line(x0, y0, x1, y1, c, 2);
    }
    this.fillCircle(cx, cy, Math.max(1, Math.round(r * 0.28)), c);
  }
}

// ---------------------------------------------------------------------------
// 5x7 bitmap font (rows of 5 cells, "#" = on). Uppercase, digits, a few
// lowercase glyphs (for the handle) and punctuation.
// ---------------------------------------------------------------------------

const FONT: Record<string, string[]> = {
  A: ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
  B: ["11110", "10001", "10001", "11110", "10001", "10001", "11110"],
  C: ["01110", "10001", "10000", "10000", "10000", "10001", "01110"],
  D: ["11110", "10001", "10001", "10001", "10001", "10001", "11110"],
  E: ["11111", "10000", "10000", "11110", "10000", "10000", "11111"],
  F: ["11111", "10000", "10000", "11110", "10000", "10000", "10000"],
  G: ["01110", "10001", "10000", "10111", "10001", "10001", "01111"],
  H: ["10001", "10001", "10001", "11111", "10001", "10001", "10001"],
  I: ["01110", "00100", "00100", "00100", "00100", "00100", "01110"],
  J: ["00111", "00010", "00010", "00010", "00010", "10010", "01100"],
  K: ["10001", "10010", "10100", "11000", "10100", "10010", "10001"],
  L: ["10000", "10000", "10000", "10000", "10000", "10000", "11111"],
  M: ["10001", "11011", "10101", "10101", "10001", "10001", "10001"],
  N: ["10001", "11001", "10101", "10011", "10001", "10001", "10001"],
  O: ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
  P: ["11110", "10001", "10001", "11110", "10000", "10000", "10000"],
  Q: ["01110", "10001", "10001", "10001", "10101", "10010", "01101"],
  R: ["11110", "10001", "10001", "11110", "10100", "10010", "10001"],
  S: ["01111", "10000", "10000", "01110", "00001", "00001", "11110"],
  T: ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
  U: ["10001", "10001", "10001", "10001", "10001", "10001", "01110"],
  V: ["10001", "10001", "10001", "10001", "10001", "01010", "00100"],
  W: ["10001", "10001", "10001", "10101", "10101", "11011", "10001"],
  X: ["10001", "10001", "01010", "00100", "01010", "10001", "10001"],
  Y: ["10001", "10001", "01010", "00100", "00100", "00100", "00100"],
  Z: ["11111", "00001", "00010", "00100", "01000", "10000", "11111"],
  "0": ["01110", "10001", "10011", "10101", "11001", "10001", "01110"],
  "1": ["00100", "01100", "00100", "00100", "00100", "00100", "01110"],
  "2": ["01110", "10001", "00001", "00110", "01000", "10000", "11111"],
  "3": ["11111", "00010", "00100", "00010", "00001", "10001", "01110"],
  "4": ["00010", "00110", "01010", "10010", "11111", "00010", "00010"],
  "5": ["11111", "10000", "11110", "00001", "00001", "10001", "01110"],
  "6": ["00110", "01000", "10000", "11110", "10001", "10001", "01110"],
  "7": ["11111", "00001", "00010", "00100", "01000", "01000", "01000"],
  "8": ["01110", "10001", "10001", "01110", "10001", "10001", "01110"],
  "9": ["01110", "10001", "10001", "01111", "00001", "00010", "01100"],
  " ": ["00000", "00000", "00000", "00000", "00000", "00000", "00000"],
  "-": ["00000", "00000", "00000", "01110", "00000", "00000", "00000"],
  ".": ["00000", "00000", "00000", "00000", "00000", "01100", "01100"],
  ":": ["00000", "01100", "01100", "00000", "01100", "01100", "00000"],
  ",": ["00000", "00000", "00000", "00000", "01100", "01100", "01000"],
  "(": ["00010", "00100", "01000", "01000", "01000", "00100", "00010"],
  ")": ["01000", "00100", "00010", "00010", "00010", "00100", "01000"],
  "/": ["00001", "00010", "00010", "00100", "01000", "01000", "10000"],
  "'": ["00100", "00100", "01000", "00000", "00000", "00000", "00000"],
  b: ["10000", "10000", "11110", "10001", "10001", "10001", "11110"],
  i: ["00000", "00100", "00000", "01100", "00100", "00100", "01110"],
  j: ["00010", "00000", "00110", "00010", "00010", "10010", "01100"],
  l: ["01100", "00100", "00100", "00100", "00100", "00100", "01110"],
  o: ["00000", "00000", "01110", "10001", "10001", "10001", "01110"],
  s: ["00000", "00000", "01111", "10000", "01110", "00001", "11110"],
  y: ["00000", "00000", "10001", "10001", "01010", "00100", "00100"],
  a: ["00000", "00000", "01110", "00001", "01111", "10001", "01111"],
  c: ["00000", "00000", "01110", "10000", "10000", "10001", "01110"],
  d: ["00001", "00001", "01111", "10001", "10001", "10001", "01111"],
  e: ["00000", "00000", "01110", "10001", "11111", "10000", "01110"],
  f: ["00110", "01001", "01000", "11110", "01000", "01000", "01000"],
  g: ["00000", "01111", "10001", "10001", "01111", "00001", "01110"],
  h: ["10000", "10000", "11110", "10001", "10001", "10001", "10001"],
  k: ["10000", "10000", "10010", "10100", "11000", "10100", "10010"],
  m: ["00000", "00000", "11010", "10101", "10101", "10101", "10101"],
  n: ["00000", "00000", "11110", "10001", "10001", "10001", "10001"],
  p: ["00000", "00000", "11110", "10001", "10001", "11110", "10000"],
  q: ["00000", "00000", "01111", "10001", "10001", "01111", "00001"],
  r: ["00000", "00000", "10110", "11001", "10000", "10000", "10000"],
  t: ["01000", "01000", "11110", "01000", "01000", "01000", "00110"],
  u: ["00000", "00000", "10001", "10001", "10001", "10011", "01101"],
  v: ["00000", "00000", "10001", "10001", "10001", "01010", "00100"],
  w: ["00000", "00000", "10001", "10101", "10101", "10101", "01010"],
  x: ["00000", "00000", "10001", "01010", "00100", "01010", "10001"],
  z: ["00000", "00000", "11111", "00010", "00100", "01000", "11111"],
};

function textWidth(text: string, scale: number): number {
  return text.length * 6 * scale - scale;
}

function drawText(cv: Canvas, x: number, y: number, text: string, scale: number, c: RGB): void {
  let cx = x;
  for (const ch of text) {
    const glyph = FONT[ch] ?? FONT[" "]!;
    for (let row = 0; row < 7; row++) {
      for (let col = 0; col < 5; col++) {
        if (glyph[row]![col] === "1") {
          cv.fillRect(cx + col * scale, y + row * scale, scale, scale, c);
        }
      }
    }
    cx += 6 * scale;
  }
}

function drawTextCentered(cv: Canvas, cx: number, y: number, text: string, scale: number, c: RGB): void {
  drawText(cv, cx - Math.floor(textWidth(text, scale) / 2), y, text, scale, c);
}

// ---------------------------------------------------------------------------
// PNG encoder (pure Node built-ins: zlib deflate + hand-rolled CRC32)
// ---------------------------------------------------------------------------

const CRC_TABLE: Uint32Array = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]!) & 0xff]! ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td), 0);
  return Buffer.concat([len, td, crc]);
}

function encodePNG(cv: Canvas): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(cv.w, 0);
  ihdr.writeUInt32BE(cv.h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type RGB
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace
  // Raw scanlines: filter byte 0 + RGB triplets. No timestamps anywhere,
  // and deflate is deterministic, so the output is byte-identical per run.
  const raw = Buffer.alloc(cv.h * (1 + cv.w * 3));
  for (let y = 0; y < cv.h; y++) {
    const off = y * (1 + cv.w * 3);
    raw[off] = 0;
    cv.data.copy(raw, off + 1, y * cv.w * 3, (y + 1) * cv.w * 3);
  }
  const idat = deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", idat),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

// ---------------------------------------------------------------------------
// The badge presentation
// ---------------------------------------------------------------------------

const NAVY_TOP: RGB = [12, 18, 38];
const NAVY_BOT: RGB = [27, 37, 71];
const GOLD: RGB = [201, 162, 39];
const GOLD_LIGHT: RGB = [226, 196, 110];
const CREAM: RGB = [247, 242, 228];
const CREAM_DARK: RGB = [233, 224, 200];
const INK: RGB = [22, 33, 58];
const RED: RGB = [155, 27, 48];
const RED_DARK: RGB = [110, 16, 32];
const MUTED: RGB = [148, 158, 190];
const LABEL_GOLD: RGB = [150, 116, 28];

const HANDLE = "jolly-ibis-10-1107";
const PASS_NO = "01107";
const MELODY = ["C", "D", "E", "G", "A", "G", "E", "C"];

function lerp(a: number, b: number, t: number): number {
  return Math.round(a + (b - a) * t);
}

function mix(c1: RGB, c2: RGB, t: number): RGB {
  return [lerp(c1[0], c2[0], t), lerp(c1[1], c2[1], t), lerp(c1[2], c2[2], t)];
}

function draw(): Canvas {
  const cv = new Canvas();

  // Background: vertical gradient + faint dot grid.
  for (let y = 0; y < H; y++) {
    const row = mix(NAVY_TOP, NAVY_BOT, y / (H - 1));
    cv.fillRect(0, y, W, 1, row);
  }
  for (let gy = 64; gy < H; gy += 64) {
    for (let gx = 64; gx < W; gx += 64) {
      cv.fillRect(gx, gy, 2, 2, [38, 50, 88]);
    }
  }

  // Outer gold frame.
  cv.rect(20, 20, 984, 984, GOLD, 3);
  cv.rect(30, 30, 964, 964, [120, 96, 30], 1);

  // Header.
  drawTextCentered(cv, 512, 56, "SYMPHONY  PRELUDE", 3, GOLD_LIGHT);
  drawTextCentered(cv, 512, 92, "DETAIL PASSPORT", 5, [245, 244, 238]);
  cv.hline(352, 672, 138, GOLD, 2);

  // Passport card.
  const cardX = 96;
  const cardY = 156;
  const cardW = 832;
  const cardH = 734;
  cv.fillRoundRect(cardX, cardY, cardW, cardH, 26, CREAM);
  cv.roundRect(cardX, cardY, cardW, cardH, 26, INK, 4);
  cv.roundRect(cardX + 10, cardY + 10, cardW - 20, cardH - 20, 18, GOLD, 2);

  // Card top row.
  drawText(cv, 136, 188, "SOUNDCHECK", 2, RED);
  drawText(cv, 928 - textWidth("PRELUDE", 2), 188, "PRELUDE", 2, LABEL_GOLD);

  // --- The FIRST NOTE stamp (drawn from code: rings + note + text) ---
  const sx = 512;
  const sy = 372;
  cv.circle(sx, sy, 148, RED, 7);
  cv.circle(sx, sy, 134, RED, 2);
  cv.circle(sx, sy, 96, RED, 2);
  cv.star(sx - 116, sy, 10, RED);
  cv.star(sx + 116, sy, 10, RED);
  drawTextCentered(cv, sx, sy - 84, "FIRST", 5, RED_DARK);
  drawTextCentered(cv, sx, sy + 52, "NOTE", 5, RED_DARK);
  // Big eighth-note in the middle of the stamp.
  const nx = sx - 8;
  const ny = sy + 8;
  cv.fillEllipse(nx, ny, 22, 15, RED_DARK);
  cv.fillRect(nx + 16, ny - 56, 6, 60, RED_DARK);
  cv.line(nx + 22, ny - 56, nx + 52, ny - 34, RED_DARK, 5);
  cv.line(nx + 22, ny - 56, nx + 52, ny - 27, RED_DARK, 3);

  // Divider.
  cv.hline(136, 888, 548, [201, 191, 165], 2);

  // --- Name (annotated) ---
  drawText(cv, 136, 572, "NAME", 2, LABEL_GOLD);
  drawText(cv, 136, 596, HANDLE, 5, INK);
  cv.hline(136, 136 + textWidth(HANDLE, 5), 640, GOLD, 2);

  // --- Prelude Pass number (annotated) ---
  drawText(cv, 136, 664, "PRELUDE PASS No.", 2, LABEL_GOLD);
  drawText(cv, 136, 688, PASS_NO, 6, INK);
  cv.hline(136, 136 + textWidth(PASS_NO, 6), 738, GOLD, 2);

  // --- 8-note melody (annotated) ---
  drawText(cv, 136, 752, "MELODY  -  8 NOTES", 2, LABEL_GOLD);
  const staffTop = 778;
  const staffX0 = 136;
  const staffX1 = 888;
  for (let i = 0; i < 5; i++) {
    cv.hline(staffX0, staffX1, staffTop + i * 14, INK, 2);
  }
  // Diatonic steps from C4: C=0 D=1 E=2 G=4 A=5.
  const steps = [0, 1, 2, 4, 5, 4, 2, 0];
  const bottomLine = staffTop + 4 * 14; // E4 sits on the bottom line.
  for (let i = 0; i < 8; i++) {
    const px = 196 + i * 92;
    const py = bottomLine - (steps[i]! - 2) * 7;
    if (steps[i] === 0) {
      // Ledger line for low C.
      cv.hline(px - 20, px + 20, py, INK, 2);
    }
    cv.fillEllipse(px, py, 13, 9, INK);
    cv.fillRect(px + 10, py - 44, 4, 46, INK);
    drawTextCentered(cv, px, bottomLine + 22, MELODY[i]!, 3, RED_DARK);
  }

  // Footer: honest caption + bounty line.
  drawTextCentered(
    cv, 512, 918,
    "Rendered entirely from code - an original illustration, not a screenshot.",
    2, GOLD_LIGHT,
  );
  drawTextCentered(
    cv, 512, 950,
    "make.fun - FIRST NOTE Badge Presentation Sprint",
    2, MUTED,
  );

  return cv;
}

function main(): void {
  const png = encodePNG(draw());
  const outDir = existsSync("/output") ? "/output" : "output";
  mkdirSync(outDir, { recursive: true });
  const out = `${outDir}/entry.png`;
  writeFileSync(out, png);
  console.log(`wrote ${out} (${png.length} bytes, ${W}x${H})`);
}

main();
