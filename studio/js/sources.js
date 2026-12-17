// Where the art comes from (pattern styles, images, data) and the shared
// finishing every source goes through, so all posts belong to one family.

import { clamp, fbm, lerp, rng, smooth } from './util.js';

export const GW = 160, GH = 90;          // the art.json grid
const SW = GW * 2, SH = GH * 2;          // worked at twice the size, then averaged down

// ---------- pattern styles ----------
// Each returns a raw density function (x, y) → 0..1 on a 16:9 canvas,
// plus an optional "anchor" that keeps the clouds around its focal points.

export const STYLES = {
  ripples: {
    label: 'Ripples',
    note: 'Rings spreading from a few sources',
    params: {
      sources: { label: 'Sources', min: 1, max: 4, step: 1, value: 2 },
      frequency: { label: 'Ring density', min: 20, max: 90, step: 1, value: 52 },
      reach: { label: 'Fade-out', min: 1.5, max: 5, step: 0.1, value: 2.9 },
    },
    make(p, rand) {
      const n = p.sources | 0;
      const src = [];
      for (let i = 0; i < n; i++) {
        const lane = n === 1 ? 0.5 : 0.14 + (0.72 * i) / (n - 1);
        src.push([lane + (rand() - 0.5) * 0.12, 0.2 + rand() * 0.25, p.frequency * (0.92 + rand() * 0.16)]);
      }
      const aspect = GH / GW;
      const dists = (x, y) => src.map(([sx, sy]) => Math.hypot(x - sx, (y - sy) * aspect));
      return {
        density(x, y) {
          let v = 0, g = 0;
          dists(x, y).forEach((d, i) => {
            v += (0.5 + 0.5 * Math.sin(d * src[i][2])) * Math.exp(-d * p.reach);
            g += Math.exp(-d * d * 80);
          });
          return clamp(0.55 * v + 0.28 * g);
        },
        anchor(x, y) {
          return Math.min(1, 1.15 * dists(x, y).reduce((s, d) => s + Math.exp(-d * 3.4), 0));
        },
      };
    },
  },

  contours: {
    label: 'Contours',
    note: 'Topographic lines over hills and valleys',
    params: {
      levels: { label: 'Lines', min: 4, max: 30, step: 1, value: 14 },
      sharpness: { label: 'Line sharpness', min: 1, max: 8, step: 0.5, value: 2.5 },
      scale: { label: 'Detail', min: 0.8, max: 5, step: 0.1, value: 2.2 },
      warp: { label: 'Twist', min: 0, max: 1.5, step: 0.05, value: 0.5 },
    },
    make(p, rand) {
      const ox = rand() * 40, oy = rand() * 40;
      return {
        density(x, y) {
          const wx = x + p.warp * (fbm(x * 2 + ox, y * 2) - 0.5);
          const wy = y + p.warp * (fbm(x * 2, y * 2 + oy) - 0.5);
          const h = fbm(wx * p.scale + ox, wy * p.scale * 0.56 + oy);
          const lines = Math.pow(0.5 + 0.5 * Math.cos(h * p.levels * Math.PI * 2), p.sharpness);
          return clamp(lines * (0.45 + 0.75 * h) + 0.3 * h * h);
        },
      };
    },
  },

  marble: {
    label: 'Marble',
    note: 'Flowing bands, like ink folded through water',
    params: {
      bands: { label: 'Bands', min: 2, max: 20, step: 0.5, value: 8 },
      warp: { label: 'Swirl', min: 0, max: 4, step: 0.1, value: 1.8 },
      scale: { label: 'Detail', min: 0.8, max: 4, step: 0.1, value: 1.8 },
    },
    make(p, rand) {
      const ox = rand() * 40, oy = rand() * 40;
      return {
        density(x, y) {
          const qx = fbm(x * p.scale + ox, y * p.scale * 0.56 + oy);
          const qy = fbm(x * p.scale + oy + 5.2, y * p.scale * 0.56 + ox + 1.3);
          const h = fbm(x * p.scale + p.warp * qx + ox, y * p.scale * 0.56 + p.warp * qy + oy);
          return clamp(Math.pow(0.5 + 0.5 * Math.sin(h * p.bands * Math.PI * 2 + x * 3), 2) * (0.5 + 0.7 * h) + 0.15 * h);
        },
      };
    },
  },
};

// ---------- shared finishing: what makes every source part of one family ----------

export const FINISH = {
  coverage: { label: 'Coverage', min: 0, max: 1, step: 0.01, value: 0.72, note: 'How much of the page the clouds fill' },
  cloudSize: { label: 'Cloud detail', min: 0.6, max: 4, step: 0.05, value: 2.1, note: 'Left: a few big clouds · Right: many small ones' },
  cloudMask: { label: 'Cloud shaping', min: 0, max: 1, step: 0.01, value: 1, note: 'How strongly the clouds carve the source' },
  contrast: { label: 'Contrast', min: 0.5, max: 2.5, step: 0.05, value: 1 },
  gamma: { label: 'Thin out', min: 0.4, max: 2.5, step: 0.05, value: 1, note: 'Left: fuller · Right: sparser' },
  toneMode: { label: 'Colour', options: { sweep: 'Cool left, warm right', source: 'From the image', cool: 'Cool', warm: 'Warm' }, value: 'sweep' },
  balance: { label: 'Cool / warm balance', min: -0.4, max: 0.4, step: 0.01, value: 0 },
};

/** Build the 160×90 grid from a source and the finishing settings. */
export function buildGrid(source, finish, seed) {
  const rand = rng(seed);
  const ox = rand() * 60, oy = rand() * 60, tx = rand() * 60;
  const dens = new Float32Array(SW * SH), tone = new Float32Array(SW * SH);

  for (let j = 0; j < SH; j++) {
    const y = j / (SH - 1);
    for (let i = 0; i < SW; i++) {
      const x = i / (SW - 1), k = j * SW + i;
      let d = source.density(x, y);

      // the clouds: soft, uneven patches with open page between them
      const cloud = smooth((fbm(x * finish.cloudSize + ox, y * finish.cloudSize * 0.7 + oy) - (0.55 - 0.5 * finish.coverage)) / 0.35);
      const keep = Math.max(cloud, source.anchor ? 0.9 * source.anchor(x, y) : 0);
      d *= lerp(1, keep, finish.cloudMask);

      d = clamp((d - 0.5) * finish.contrast + 0.5);
      dens[k] = Math.pow(d, finish.gamma);

      // tone: 0 cool … 1 warm
      let t;
      if (finish.toneMode === 'source' && source.tone) t = source.tone(x, y);
      else if (finish.toneMode === 'cool') t = 0.08;
      else if (finish.toneMode === 'warm') t = 0.92;
      else t = smooth((x - 0.3 - finish.balance + 0.15 * (fbm(x * 2 + tx, y * 2 + 9) - 0.5)) / 0.4);
      tone[k] = clamp(finish.toneMode === 'source' ? t + finish.balance : t);
    }
  }

  // average 2×2 down to the grid and pack as bytes
  const D = new Uint8Array(GW * GH), T = new Uint8Array(GW * GH);
  for (let j = 0; j < GH; j++)
    for (let i = 0; i < GW; i++) {
      const a = (2 * j) * SW + 2 * i, b = a + SW;
      D[j * GW + i] = Math.round(((dens[a] + dens[a + 1] + dens[b] + dens[b + 1]) / 4) * 255);
      T[j * GW + i] = Math.round(((tone[a] + tone[a + 1] + tone[b] + tone[b + 1]) / 4) * 255);
    }
  return { w: GW, h: GH, density: D, tone: T };
}

export function styleSource(name, params, seed) {
  return STYLES[name].make(params, rng(seed * 7919 + 13));
}

// ---------- images ----------

/** Turns an image into a source. Darker = denser unless `invert`. Zoom ≥ 1, pan −1..1. */
export function imageSource(bitmap, { invert = false, zoom = 1, panX = 0, panY = 0 } = {}) {
  const cv = document.createElement('canvas');
  cv.width = SW; cv.height = SH;
  const g = cv.getContext('2d', { willReadFrequently: true });
  g.fillStyle = '#fff'; g.fillRect(0, 0, SW, SH);
  // cover-fit into 16:9, then zoom and pan
  const s = Math.max(SW / bitmap.width, SH / bitmap.height) * zoom;
  const dw = bitmap.width * s, dh = bitmap.height * s;
  g.drawImage(bitmap, (SW - dw) / 2 + (panX * (dw - SW)) / 2, (SH - dh) / 2 + (panY * (dh - SH)) / 2, dw, dh);
  const px = g.getImageData(0, 0, SW, SH).data;
  const lum = new Float32Array(SW * SH), warm = new Float32Array(SW * SH);
  for (let k = 0; k < SW * SH; k++) {
    const r = px[k * 4] / 255, gg = px[k * 4 + 1] / 255, b = px[k * 4 + 2] / 255;
    const l = 0.2126 * r + 0.7152 * gg + 0.0722 * b;
    lum[k] = invert ? l : 1 - l;
    warm[k] = clamp(0.5 + (r - b) * 1.2);
  }
  const at = (arr, x, y) => arr[Math.min(SH - 1, Math.round(y * (SH - 1))) * SW + Math.min(SW - 1, Math.round(x * (SW - 1)))];
  return { density: (x, y) => at(lum, x, y), tone: (x, y) => at(warm, x, y) };
}

// ---------- data: .npy, .csv, or an existing art.json ----------

export function parseNpy(buf) {
  const u8 = new Uint8Array(buf);
  if (u8[0] !== 0x93 || String.fromCharCode(...u8.slice(1, 6)) !== 'NUMPY') throw new Error('not a .npy file');
  const major = u8[6];
  const dv = new DataView(buf);
  const hlen = major === 1 ? dv.getUint16(8, true) : dv.getUint32(8, true);
  const hstart = major === 1 ? 10 : 12;
  const header = new TextDecoder().decode(u8.slice(hstart, hstart + hlen));
  const descr = header.match(/'descr':\s*'([^']+)'/)[1];
  const fortran = /'fortran_order':\s*True/.test(header);
  const shape = header.match(/'shape':\s*\(([^)]*)\)/)[1].split(',').map((s) => s.trim()).filter(Boolean).map(Number);
  const dims = shape.filter((n) => n > 1);
  if (dims.length !== 2) throw new Error(`expected a 2D array, got shape (${shape.join(', ')})`);
  const [rows, cols] = dims;
  const off = hstart + hlen;
  const little = descr[0] !== '>';
  const kind = descr.slice(1);
  const readers = {
    f4: [4, (o) => dv.getFloat32(o, little)], f8: [8, (o) => dv.getFloat64(o, little)],
    i1: [1, (o) => dv.getInt8(o)], u1: [1, (o) => dv.getUint8(o)], b1: [1, (o) => dv.getUint8(o)],
    i2: [2, (o) => dv.getInt16(o, little)], u2: [2, (o) => dv.getUint16(o, little)],
    i4: [4, (o) => dv.getInt32(o, little)], u4: [4, (o) => dv.getUint32(o, little)],
    i8: [8, (o) => Number(dv.getBigInt64(o, little))], u8: [8, (o) => Number(dv.getBigUint64(o, little))],
  };
  const r = readers[kind];
  if (!r) throw new Error(`unsupported number type ${descr}`);
  const out = new Float32Array(rows * cols);
  for (let i = 0; i < rows; i++)
    for (let j = 0; j < cols; j++) {
      const src = fortran ? j * rows + i : i * cols + j;
      out[i * cols + j] = r[1](off + src * r[0]);
    }
  return { rows, cols, data: out };
}

export function parseCsv(text) {
  const rows = text.trim().split(/\r?\n/).filter((l) => l.trim() && !l.startsWith('#'))
    .map((l) => l.split(/[,\s;]+/).filter(Boolean).map(Number));
  const cols = Math.min(...rows.map((r) => r.length));
  if (rows.length < 2 || cols < 2 || rows.some((r) => r.slice(0, cols).some(Number.isNaN)))
    throw new Error('expected a grid of numbers');
  const data = new Float32Array(rows.length * cols);
  rows.forEach((r, i) => r.slice(0, cols).forEach((v, j) => (data[i * cols + j] = v)));
  return { rows: rows.length, cols, data };
}

/** Turns a 2D array into a source: values rescaled (1st–99th percentile), cover-fit to 16:9. */
export function dataSource({ rows, cols, data }, { invert = false, zoom = 1, panX = 0, panY = 0 } = {}) {
  const finite = Array.from(data).filter(Number.isFinite).sort((a, b) => a - b);
  const lo = finite[Math.floor(finite.length * 0.01)] ?? 0, hi = finite[Math.floor(finite.length * 0.99)] ?? 1;
  const span = hi - lo || 1;
  const val = (i, j) => {
    const v = data[Math.max(0, Math.min(rows - 1, i)) * cols + Math.max(0, Math.min(cols - 1, j))];
    const n = Number.isFinite(v) ? clamp((v - lo) / span) : 0;
    return invert ? 1 - n : n;
  };
  const target = SH / SW, own = rows / cols;
  return {
    density(x, y) {
      let u = x, v = y;
      if (own > target) v = 0.5 + (y - 0.5) * (target / own);
      else u = 0.5 + (x - 0.5) * (own / target);
      u = 0.5 + (u - 0.5) / zoom + (panX * (1 - 1 / zoom)) / 2;
      v = 0.5 + (v - 0.5) / zoom + (panY * (1 - 1 / zoom)) / 2;
      const gx = clamp(u) * (cols - 1), gy = clamp(v) * (rows - 1);
      const j0 = Math.floor(gx), i0 = Math.floor(gy), fx = gx - j0, fy = gy - i0;
      return lerp(lerp(val(i0, j0), val(i0, j0 + 1), fx), lerp(val(i0 + 1, j0), val(i0 + 1, j0 + 1), fx), fy);
    },
  };
}

// ---------- art.json ----------

const b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export function toArtJson(grid, recipe) {
  return { format: 'ascii-art', version: 1, width: grid.w, height: grid.h, density: b64(grid.density), tone: b64(grid.tone), recipe };
}

export function fromArtJson(art) {
  if (art.format !== 'ascii-art' || art.version !== 1) throw new Error('not a version 1 art.json');
  const density = unb64(art.density), tone = art.tone ? unb64(art.tone) : null;
  if (density.length !== art.width * art.height) throw new Error('art.json size mismatch');
  return { w: art.width, h: art.height, density, tone };
}

/** Which edges of the page the art barely reaches. */
export function emptyEdges(grid) {
  const { w, h, density: d } = grid;
  const bc = Math.max(2, Math.floor(w / 10)), br = Math.max(2, Math.floor(h / 10));
  const frac = (x0, x1, y0, y1) => { let n = 0, on = 0; for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { n++; if (d[y * w + x] > 50) on++; } return on / n; };
  const out = [];
  if (frac(0, bc, 0, h) < 0.05) out.push('left');
  if (frac(w - bc, w, 0, h) < 0.05) out.push('right');
  if (frac(0, w, 0, br) < 0.05) out.push('top');
  return out;
}
