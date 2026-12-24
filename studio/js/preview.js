// A faithful copy of how the website shows art.json: the port's sampling
// (src/art/port.ts) and the frame's drawing (src/art/frame.ts), adapted to draw
// into a "stage" sized like a real browser window instead of the window itself.
// If the website's port or frame changes, change this to match.

import { clamp, fbm, hash, lerp, smooth } from './util.js';

const CHARS = ' .:-=+*xX#%@';
const BG = [249, 248, 245]; // the website's background (--bg in its global.css)
const COOL = [[31, 58, 95], [42, 127, 143]];
const WARM = [[217, 138, 61], [179, 69, 44]];
const TB = 6, VB = 4, AB = 8;
const COLORS = [];
for (let ti = 0; ti < TB; ti++)
  for (let vi = 0; vi < VB; vi++)
    for (let ai = 0; ai < AB; ai++) {
      const s = ti / (TB - 1), v = vi / (VB - 1), a = (ai + 1) / AB;
      const c = [0, 1, 2].map((k) => Math.round(lerp(BG[k], lerp(lerp(COOL[0][k], COOL[1][k], v), lerp(WARM[0][k], WARM[1][k], v), s), a)));
      COLORS.push(`rgb(${c[0]},${c[1]},${c[2]})`);
    }

/** The website's port: grid → field(x, y, t, aspect, out). */
export function fieldFromGrid(grid) {
  const { w, h, density: vals, tone: tones } = grid;
  const at = (arr, gx, gy) => {
    const x0 = Math.max(0, Math.min(w - 1, Math.floor(gx))), y0 = Math.max(0, Math.min(h - 1, Math.floor(gy)));
    const x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1);
    const fx = clamp(gx - x0), fy = clamp(gy - y0);
    const a = arr[y0 * w + x0], b = arr[y0 * w + x1], c = arr[y1 * w + x0], d = arr[y1 * w + x1];
    return ((a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy) / 255;
  };
  const gridAspect = h / w;
  return (x, y, t, aspect, out) => {
    let u = x, v = y;
    if (aspect > gridAspect) u = 0.5 + (x - 0.5) * (gridAspect / aspect);
    else v = 0.5 + (y - 0.5) * (aspect / gridAspect);
    const wob = fbm(u * 3 + t * 0.05, v * 3) - 0.5;
    const gx = (u + wob * 0.012) * (w - 1), gy = (v + wob * 0.012) * (h - 1);
    const breathe = 0.85 + 0.15 * Math.sin(t * 0.6 + fbm(u * 4, v * 4) * 6);
    out.v = clamp(at(vals, gx, gy) * breathe);
    out.tone = tones ? at(tones, gx, gy) : smooth((x - 0.3) / 0.4);
  };
}

// position of an element inside the stage, in stage pixels (ignores the stage's CSS scaling)
function box(el, stage) {
  let x = 0, y = 0, n = el;
  while (n && n !== stage) { x += n.offsetLeft; y += n.offsetTop; n = n.offsetParent; }
  return { left: x, top: y, width: el.offsetWidth, height: el.offsetHeight };
}

/** The website's frame, drawing into `stage` (W × H "window" pixels). */
export function createPreview(stage) {
  const canvas = stage.querySelector('canvas');
  const cx = canvas.getContext('2d');
  const links = [...stage.querySelectorAll('.p-header a')];
  const title = stage.querySelector('.p-title');
  const header = stage.querySelector('.p-header');

  let field = null, W = 0, H = 0, cw = 9, ch = 16, cols = 0, rows = 0;
  let hk, melt0, edge, nz, gv, gt, gcols = 0, grows = 0, blank = [];
  let hOp = 1, tOp = 1, fade = 1, melt = 0, shift = 0, tBox = [0.5, 0.82, 0.34, 0.13];
  let animate = true, raf = 0, last = 0;
  const t0 = performance.now();
  const out = { v: 0, tone: 0 };

  function layout() {
    W = stage.offsetWidth; H = stage.offsetHeight;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    cx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const fontPx = W < 600 ? 13 : 15;
    cx.font = `${fontPx}px "Latin Modern Mono", ui-monospace, monospace`;
    cx.textBaseline = 'top';
    cw = cx.measureText('M').width || fontPx * 0.6;
    ch = fontPx * 1.07;
    cols = Math.ceil(W / cw) + 1; rows = Math.ceil(H / ch) + 1;
    blank = new Array(cols).fill(' ');
    gcols = (cols >> 1) + 2; grows = (rows >> 1) + 2;
    gv = new Float32Array(gcols * grows); gt = new Float32Array(gcols * grows);
    const n = cols * rows;
    hk = new Float32Array(n); melt0 = new Float32Array(n); edge = new Float32Array(n); nz = new Float32Array(n);
    const holes = links.map((a) => {
      const b = box(a, stage);
      return [b.left + b.width / 2, b.top + b.height / 2, b.width / 2 + 16, b.height / 2 + 12];
    });
    for (let r = 0; r < rows; r++) {
      const y = r / rows, py = r * ch + ch / 2;
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c, x = c / cols, px = c * cw + cw / 2;
        const noiseV = fbm(x * 3 + 11, y * 3 + 5);
        nz[i] = noiseV;
        edge[i] = 0.35 + 0.65 * smooth((1 - y) / 0.22 + (noiseV - 0.5) * 0.6);
        melt0[i] = hash(c * 1.7 + 3, r * 2.3 + 1) + 0.5 * (1 - y);
        let k = 1;
        for (const [hx, hy, rx, ry] of holes) {
          const d = Math.hypot((px - hx) / rx, (py - hy) / ry);
          if (d > 2.2) continue;
          k *= smooth((d - 0.72 - 0.42 * fbm(px / 38 + hx, py / 38 + 3)) / 0.5);
        }
        hk[i] = k;
      }
    }
    measureTitle();
  }

  function measureTitle() {
    const b = box(title, stage);
    tBox = [
      (b.left + b.width / 2) / W,
      (b.top - shift + b.height / 2) / H,
      Math.min(0.34, (b.width / 2 + 60) / W / 0.9),
      (b.height / 2 + 40) / H / 0.9,
    ];
  }

  function draw(now) {
    if (!field) { cx.clearRect(0, 0, W, H); return; }
    const t = animate ? (now - t0) / 2600 : 0;
    const aspect = H / W;
    cx.clearRect(0, 0, W, H);
    const [tx0, ty0, trx, try_] = tBox;
    for (let gr = 0; gr < grows; gr++) {
      const y = (gr * 2) / rows;
      for (let gc = 0; gc < gcols; gc++) {
        field((gc * 2) / cols, y, t, aspect, out);
        const j = gr * gcols + gc; gv[j] = out.v; gt[j] = out.tone;
      }
    }
    for (let r = 0; r < rows; r++) {
      const y = r / rows, top = smooth((0.17 - y) / 0.13), gr = r >> 1, fy = (r & 1) * 0.5;
      const lines = new Map();
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        if (melt > 0 && melt0[i] < melt * 1.5) continue;
        const x = c / cols;
        const clear = smooth((Math.hypot((x - tx0) / trx, (y - ty0) / try_) - 0.55 - 0.45 * nz[i]) / 0.7);
        let m = (1 - (1 - clear) * tOp) * edge[i];
        if (hOp > 0.01 && hk[i] < 1) m *= 1 - (1 - hk[i]) * hOp;
        if (m <= 0.02) continue;
        const gc = c >> 1, fx = (c & 1) * 0.5, j = gr * gcols + gc;
        const v0 = gv[j] + (gv[j + 1] - gv[j]) * fx, v1 = gv[j + gcols] + (gv[j + gcols + 1] - gv[j + gcols]) * fx;
        let v = v0 + (v1 - v0) * fy;
        const a0 = gt[j] + (gt[j + 1] - gt[j]) * fx, a1 = gt[j + gcols] + (gt[j + gcols + 1] - gt[j + gcols]) * fx;
        const tone = a0 + (a1 - a0) * fy;
        if (top > 0) v = Math.max(v, 0.32 * top * (0.5 + 0.5 * Math.sin(x * 9 + y * 6 + nz[i] * 5 - t * 0.4)));
        v = clamp(v) * m;
        const k = Math.round(Math.pow(v, 1.2) * (CHARS.length - 1));
        if (k <= 0) continue;
        const low = 1 - 0.55 * smooth(melt * 1.3 - 0.4 * (1 - y));
        const a = (0.3 + 0.6 * m) * (0.55 + 0.45 * v) * low;
        const b = (Math.round(clamp(tone) * (TB - 1)) * VB + Math.round(v * (VB - 1))) * AB + Math.max(0, Math.min(AB - 1, Math.round(a * AB) - 1));
        let line = lines.get(b);
        if (!line) { line = blank.slice(); lines.set(b, line); }
        line[c] = CHARS[k];
      }
      for (const [b, line] of lines) { cx.fillStyle = COLORS[b]; cx.fillText(line.join(''), 0, r * ch); }
    }
  }

  function loop(now) {
    raf = 0;
    if (now - last >= 100) { draw(now); last = now; }
    if (animate) raf = requestAnimationFrame(loop);
  }

  return {
    setGrid(grid) { field = grid ? fieldFromGrid(grid) : null; draw(performance.now()); },
    relayout() { layout(); draw(performance.now()); },
    setAnimate(on) { animate = on; if (on && !raf) raf = requestAnimationFrame(loop); if (!on) draw(performance.now()); },
    /** q: 0 = top of the post, 1 = the text has reached the top of the window (same timing as the site). */
    setScroll(q) {
      const qs = (a, b) => 1 - smooth((q - a) / (b - a));
      hOp = qs(0, 0.2); tOp = qs(0.2, 0.7); melt = clamp(q * 0.75); fade = qs(0.4, 1);
      const textTop = H + 40;
      shift = q * (textTop - H * 0.1);
      canvas.style.opacity = fade.toFixed(3);
      header.style.opacity = hOp.toFixed(3);
      title.style.opacity = tOp.toFixed(3);
      title.style.transform = `translateY(${-shift}px)`;
      const at = textTop - shift;
      const mk = `linear-gradient(to bottom, #000 ${Math.round(at - 160)}px, transparent ${Math.round(at - 10)}px)`;
      canvas.style.webkitMaskImage = mk; canvas.style.maskImage = mk;
      measureTitle();
      if (!animate) draw(performance.now());
    },
    start() { layout(); raf = requestAnimationFrame(loop); },
  };
}
