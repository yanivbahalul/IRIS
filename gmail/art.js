/** The card's pictures, drawn in plain JS (Gmail has no canvas): an animated gauge and small status dots, as GIF data URLs. */
const ZONES = [[0, 30, [36, 199, 145]], [30, 50, [245, 158, 66]], [50, 100, [235, 87, 87]]];
const INK = [31, 42, 68];
const TICK = [176, 186, 200];
const WHITE = [255, 255, 255];
const LEVELS = 16; // anti-aliasing steps per color

// seven-segment digits: which strokes light up for 0-9 (top, top-right, bottom-right, bottom, bottom-left, top-left, middle)
const SEGMENTS = ['1111110', '0110000', '1101101', '1111001', '0110011', '1011011', '1011111', '1110000', '1111111', '1111011'];

/** A frame of palette indexes. Index 0 is white; each base color then has LEVELS steps from faint to solid. */
class Raster {
  constructor(w, h, colors, px) {
    Object.assign(this, { w, h, colors, px: px ? px.slice() : new Uint8Array(w * h) });
  }

  palette() {
    const out = [WHITE];
    for (const c of this.colors) for (let l = 1; l <= LEVELS; l++) out.push(c.map((v, i) => Math.round(WHITE[i] + ((v - WHITE[i]) * l) / LEVELS)));
    return out;
  }

  /** Puts color k on pixel i with coverage 0..1: blends over white, and takes over another color only when mostly covered. */
  set(i, k, cover) {
    if (cover <= 0) return;
    cover = Math.min(1, cover);
    if (this.px[i] === 0) this.px[i] = 1 + k * LEVELS + Math.max(0, Math.round(cover * LEVELS) - 1);
    else if (cover > 0.5) this.px[i] = 1 + k * LEVELS + LEVELS - 1;
  }

  /** Paints color k where the signed distance sd(x, y) < 0, with a one-pixel soft edge. */
  paint(k, box, sd) {
    const [x0, y0, x1, y1] = box.map(Math.round);
    for (let y = Math.max(0, y0); y < Math.min(this.h, y1); y++) {
      for (let x = Math.max(0, x0); x < Math.min(this.w, x1); x++) this.set(y * this.w + x, k, 0.5 - sd(x + 0.5, y + 0.5));
    }
  }

  circle(k, cx, cy, r) {
    this.paint(k, [cx - r - 1, cy - r - 1, cx + r + 2, cy + r + 2], (x, y) => Math.hypot(x - cx, y - cy) - r);
  }

  /** A line whose half-width goes from r0 at (ax, ay) to r1 at (bx, by): ticks, digit strokes and the needle. */
  line(k, ax, ay, bx, by, r0, r1 = r0) {
    const m = Math.max(r0, r1) + 1;
    const len2 = (bx - ax) ** 2 + (by - ay) ** 2 || 1;
    this.paint(k, [Math.min(ax, bx) - m, Math.min(ay, by) - m, Math.max(ax, bx) + m + 1, Math.max(ay, by) + m + 1], (x, y) => {
      const s = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / len2));
      return Math.hypot(x - ax - s * (bx - ax), y - ay - s * (by - ay)) - (r0 + (r1 - r0) * s);
    });
  }

  /** Cuts a white hole: turns colored pixels back toward white by coverage. */
  hole(cx, cy, r) {
    for (let y = Math.floor(cy - r - 1); y <= cy + r + 1; y++) {
      for (let x = Math.floor(cx - r - 1); x <= cx + r + 1; x++) {
        const cover = Math.max(0, Math.min(1, 0.5 - (Math.hypot(x + 0.5 - cx, y + 0.5 - cy) - r)));
        const i = y * this.w + x;
        if (!cover || !this.px[i]) continue;
        const k = Math.floor((this.px[i] - 1) / LEVELS);
        this.px[i] = cover >= 1 ? 0 : 1 + k * LEVELS + Math.max(0, Math.round((1 - cover) * LEVELS) - 1);
      }
    }
  }

  /** Big rounded seven-segment number, centered on cx. */
  number(k, value, cx, top, DW, DH, T) {
    const digits = String(value).split('').map(Number);
    const SP = Math.round(DW * 0.38);
    let x = cx - (digits.length * DW + (digits.length - 1) * SP) / 2;
    for (const d of digits) {
      const [a, b, c, dd, e, f, g] = SEGMENTS[d].split('').map((v) => v === '1');
      const L = x + T, R = x + DW - T, mid = top + DH / 2, bot = top + DH, t = T * 0.55;
      if (a) this.line(k, L, top, R, top, t);
      if (b) this.line(k, R, top, R, mid, t);
      if (c) this.line(k, R, mid, R, bot, t);
      if (dd) this.line(k, L, bot, R, bot, t);
      if (e) this.line(k, L, mid, L, bot, t);
      if (f) this.line(k, L, top, L, mid, t);
      if (g) this.line(k, L, mid, R, mid, t);
      x += DW + SP;
    }
  }
}

const zoneOf = (score) => ZONES.findIndex(([from, to]) => score >= from && (score < to || to === 100));

/** The gauge: a half circle from 0 (left) to 100 (right). Pixels of the arc are found once and reused by every frame. */
class Gauge {
  constructor() {
    const scale = 0.8; // 560 x 400 design units, drawn at this scale
    Object.assign(this, { S: scale, W: Math.round(560 * scale), H: Math.round(400 * scale), CX: 280 * scale, CY: 262 * scale, R: 214 * scale, BAND: 34 * scale, GAP_DEG: 1.6 });
    // colors: 0-2 faint zones, 3-5 solid zones, 6 ink, 7 ticks
    this.colors = [...ZONES.map(([, , c]) => c.map((v, i) => Math.round(WHITE[i] + (v - WHITE[i]) * 0.2))), ...ZONES.map(([, , c]) => c), INK, TICK];
    this.band = []; // [pixel, value 0..100, cover, zone] for every pixel of the arc
    const { S, W, CX, CY, R, BAND } = this;
    for (let y = Math.floor(CY - R - BAND); y <= CY + 2; y++) {
      for (let x = Math.floor(CX - R - BAND); x <= CX + R + BAND; x++) {
        const dx = x + 0.5 - CX, dy = CY - (y + 0.5);
        const ring = 0.5 - (Math.abs(Math.hypot(dx, dy) - R) - BAND / 2);
        if (ring <= 0 || dy < -1) continue;
        const v = 100 * (1 - Math.atan2(Math.max(dy, 0), dx) / Math.PI);
        const z = zoneOf(Math.min(99.999, v));
        const [from, to] = ZONES[z];
        // a thin gap between zones, measured as an angle so it stays even across the band
        const gap = (this.GAP_DEG / 180) * 100;
        const edge = Math.min(from ? v - from - gap / 2 : 99, to < 100 ? to - v - gap / 2 : 99);
        const cover = Math.min(1, ring, 0.5 + (edge / 100) * Math.PI * Math.hypot(dx, dy)); // edge in pixels along the arc
        if (cover > 0) this.band.push([y * W + x, v, cover, z]);
      }
    }
    // the still parts: faint track and ticks
    const base = new Raster(this.W, this.H, this.colors);
    for (const [i, , cover, z] of this.band) base.set(i, z, cover);
    for (let v = 0; v <= 100; v += 5) {
      const a = Math.PI * (1 - v / 100), major = v % 10 === 0;
      const r0 = R + BAND / 2 + 8 * S, r1 = r0 + (major ? 18 : 10) * S;
      base.line(7, CX + r0 * Math.cos(a), CY - r0 * Math.sin(a), CX + r1 * Math.cos(a), CY - r1 * Math.sin(a), (major ? 2.4 : 1.6) * S);
    }
    this.base = base.px;
  }

  frame(value, shown) {
    const { S, W, H, CX, CY, R, BAND } = this;
    const r = new Raster(W, H, this.colors, this.base);
    const lit = zoneOf(Math.max(0, Math.min(100, shown)));
    for (const [i, v, cover, z] of this.band) if (v <= value) { r.px[i] = 0; r.set(i, 3 + z, cover); }
    // the needle: a tapered pointer from the hub to just inside the arc
    const a = Math.PI * (1 - Math.max(-2, Math.min(102, value)) / 100);
    const tip = R - BAND / 2 - 10 * S;
    r.line(6, CX - 22 * S * Math.cos(a), CY + 22 * S * Math.sin(a), CX + tip * Math.cos(a), CY - tip * Math.sin(a), 7 * S, 2 * S);
    r.circle(6, CX, CY, 17 * S);
    r.hole(CX, CY, 6 * S);
    r.number(3 + lit, shown, CX, CY + 40 * S, 44 * S, 82 * S, 12 * S);
    return r;
  }
}

/** The animated gauge: the needle swings to the score, overshoots a little and settles; the number counts up. Plays once. */
function meterGif(score) {
  const gauge = new Gauge();
  const STEPS = 18;
  const frames = [];
  for (let i = 0; i <= STEPS; i++) {
    const t = i / STEPS;
    const ease = 1 + 2.2 * (t - 1) ** 3 + 1.2 * (t - 1) ** 2; // ease-out with a small overshoot
    const shown = Math.round(Math.max(0, Math.min(score, score * ease))); // the number follows the needle, without the overshoot
    frames.push({ raster: gauge.frame(i === STEPS ? score : score * ease, shown), delay: i === STEPS ? 0 : 3 });
  }
  return 'data:image/gif;base64,' + base64Of(gif(frames));
}

/** A small round status dot. */
function dotGif(rgb) {
  const r = new Raster(48, 48, [rgb]);
  r.circle(0, 24, 24, 13);
  return 'data:image/gif;base64,' + base64Of(gif([{ raster: r, delay: 0 }]));
}

/** A status light: a solid core with a soft glow. blink: the glow pulses, over and over, like a LED that is on. */
function ledGif(rgb, blink) {
  const S = 48, C = 24, CORE = 8, GLOW = 9;
  const frame = (t, halo = true) => { // t: 0 = dim, 1 = full glow
    const r = new Raster(S, S, [rgb]);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const d = Math.hypot(x + 0.5 - C, y + 0.5 - C);
      const glow = halo && d > CORE && d < CORE + GLOW ? t * 0.5 * (1 - (d - CORE) / GLOW) ** 2 : 0;
      const core = (0.6 + 0.4 * t) * Math.min(1, Math.max(0, CORE + 0.5 - d));
      const cover = Math.max(glow, core);
      if (cover > 0.04) r.set(y * S + x, 0, cover); // below that it would print as a faint ring
    }
    return r;
  };
  if (!blink) return 'data:image/gif;base64,' + base64Of(gif([{ raster: frame(0.6, false), delay: 0 }]));
  const STEPS = 12;
  const frames = Array.from({ length: STEPS }, (_, i) => ({ raster: frame((1 - Math.cos((2 * Math.PI * i) / STEPS)) / 2), delay: 8 }));
  return 'data:image/gif;base64,' + base64Of(gif(frames, true));
}

// --- a small GIF89a writer: LZW-compressed frames; later frames store only the pixels that changed ---
function gif(frames, loop = false) {
  const { w, h } = frames[0].raster;
  const palette = frames[0].raster.palette();
  let bits = 1;
  while (1 << bits < palette.length + 1) bits++; // + 1: a spare index marks "unchanged" pixels
  const size = 1 << bits;
  const SAME = size - 1;
  const out = [...'GIF89a'].map((c) => c.charCodeAt(0));
  const u16 = (n) => [n & 255, n >> 8];
  out.push(...u16(w), ...u16(h), 0xf0 | (bits - 1), 0, 0);
  for (let i = 0; i < size; i++) out.push(...(palette[i] || [0, 0, 0]));
  if (loop) out.push(0x21, 0xff, 11, ...[...'NETSCAPE2.0'].map((c) => c.charCodeAt(0)), 3, 1, 0, 0, 0); // play forever
  let prev = null;
  for (const { raster, delay } of frames) {
    let [x0, y0, x1, y1] = [0, 0, w, h];
    if (prev) { // crop to the changed area
      [x0, y0, x1, y1] = [w, h, 0, 0];
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        if (raster.px[y * w + x] !== prev[y * w + x]) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x + 1); y1 = Math.max(y1, y + 1); }
      }
      if (x1 <= x0) { x0 = 0; y0 = 0; x1 = 1; y1 = 1; }
    }
    const fw = x1 - x0, fh = y1 - y0;
    const idx = new Uint8Array(fw * fh);
    for (let y = 0; y < fh; y++) for (let x = 0; x < fw; x++) {
      const i = (y + y0) * w + x + x0;
      idx[y * fw + x] = prev && raster.px[i] === prev[i] ? SAME : raster.px[i];
    }
    out.push(0x21, 0xf9, 4, (1 << 2) | (prev ? 1 : 0), ...u16(delay), prev ? SAME : 0, 0);
    out.push(0x2c, ...u16(x0), ...u16(y0), ...u16(fw), ...u16(fh), 0);
    const minCode = Math.max(2, bits);
    out.push(minCode);
    const data = lzw(idx, minCode);
    for (let i = 0; i < data.length; i += 255) out.push(Math.min(255, data.length - i), ...data.slice(i, i + 255));
    out.push(0);
    prev = raster.px;
  }
  out.push(0x3b);
  return Uint8Array.from(out);
}

function lzw(pixels, minCode) {
  const clear = 1 << minCode, end = clear + 1;
  const out = [];
  let codeSize = minCode + 1, next = end + 1, acc = 0, nbits = 0;
  const emit = (code) => {
    acc |= code << nbits;
    nbits += codeSize;
    while (nbits >= 8) { out.push(acc & 255); acc >>>= 8; nbits -= 8; }
  };
  let dict = new Map();
  emit(clear);
  let cur = pixels[0];
  for (let i = 1; i < pixels.length; i++) {
    const p = pixels[i];
    const key = cur * 256 + p;
    const known = dict.get(key);
    if (known !== undefined) { cur = known; continue; }
    emit(cur);
    if (next < 4096) {
      dict.set(key, next++);
      if (next > 1 << codeSize && codeSize < 12) codeSize++;
    } else {
      emit(clear);
      dict = new Map();
      codeSize = minCode + 1;
      next = end + 1;
    }
    cur = p;
  }
  emit(cur);
  emit(end);
  if (nbits) out.push(acc & 255);
  return out;
}

function base64Of(bytes) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] || 0) << 8) | (bytes[i + 2] || 0);
    out += B64[n >> 18] + B64[(n >> 12) & 63] + (i + 1 < bytes.length ? B64[(n >> 6) & 63] : '=') + (i + 2 < bytes.length ? B64[n & 63] : '=');
  }
  return out;
}
