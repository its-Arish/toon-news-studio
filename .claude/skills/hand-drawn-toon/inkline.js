/*
 * inkline.js: hand-drawn toon ink engine (no dependencies).
 *
 * Turns clean geometry into lines that look drawn by hand: wobble, pencil
 * pressure, overshoot, double passes, line boil between frames, and fills
 * printed slightly off the outline. Read SKILL.md for the rules.
 *
 * Works three ways:
 *   1. Canvas 2D (browser canvas renderers, e.g. the "yeah" repo):
 *        const ink = Inkline.canvas(ctx, { seed: 7 });
 *        ink.frame(f);                      // once per video frame (sets the boil)
 *        ink.shape(points, '#E8B896');      // filled, inked closed shape
 *        ink.line(points, 2.4);             // open ink stroke
 *        ink.limb([shoulder, elbow, wrist], [14, 11, 9], '#3F6FB5');
 *   2. SVG / React (e.g. the "naah" repo): Inkline.svg(opts) has the same
 *      methods; each call returns [{ d, fill, opacity, fillRule }] to map into
 *      <path> elements. Nothing is drawn by the engine itself.
 *   3. Geometry only: Inkline.geom(opts) returns raw polygons for any backend.
 *
 * Loads as a classic <script> (sets globalThis.Inkline) or via import
 * (`import './inkline.js'` then use globalThis.Inkline, or the default export
 * when bundled as CommonJS/ESM interop).
 */
(function (root) {
  'use strict';
  const TAU = Math.PI * 2;

  // ---------- small maths ----------
  const add = (a, b) => [a[0] + b[0], a[1] + b[1]];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
  const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  const dist = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
  /** point `len` away from `base` at angle `ang` measured from straight down (0 = down, +ve = towards +x) */
  const pol = (base, len, ang) => [base[0] + len * Math.sin(ang), base[1] + len * Math.cos(ang)];
  /** 10-point ellipse outline (an organic "circle"; jitter does the rest) */
  function ell(cx, cy, rx, ry, n = 10) {
    const o = [];
    for (let i = 0; i < n; i++) { const a = i / n * TAU; o.push([cx + rx * Math.cos(a), cy + ry * Math.sin(a)]); }
    return o;
  }
  /** deterministic PRNG (mulberry32) so renders are repeatable frame by frame */
  function rng(seed) {
    let a = seed | 0;
    return function () {
      a = a + 0x6D2B79F5 | 0;
      let t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  /** Catmull-Rom through control points. 2 points -> straight line resampled every ~5px. */
  function smooth(P, seg = 7, closed = false) {
    if (closed) P = [...P, P[0]];
    if (P.length === 2) {
      const n = Math.max(5, (dist(P[0], P[1]) / 5) | 0), o = [];
      for (let i = 0; i <= n; i++) o.push(lerp(P[0], P[1], i / n));
      return o;
    }
    const o = [];
    for (let i = 0; i < P.length - 1; i++) {
      const p0 = P[i - 1] || (closed ? P[P.length - 2] : P[i]), p1 = P[i], p2 = P[i + 1],
        p3 = P[i + 2] || (closed ? P[1] : P[i + 1]);
      for (let s = 0; s < seg; s++) {
        const t = s / seg, t2 = t * t, t3 = t2 * t;
        o.push([0, 1].map(k => .5 * (2 * p1[k] + (-p0[k] + p2[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 +
          (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t3)));
      }
    }
    o.push(P[P.length - 1]);
    return o;
  }

  function normalAt(P, i) {
    const a0 = P[Math.max(0, i - 1)], a1 = P[Math.min(P.length - 1, i + 1)];
    const nx = -(a1[1] - a0[1]), ny = a1[0] - a0[0], m = Math.hypot(nx, ny) || 1;
    return [nx / m, ny / m];
  }

  // ---------- the engine ----------
  const DEFAULTS = {
    seed: 1,
    clean: false,        // true = the "math" look (for comparison/debug only)
    ink: '#261C16',      // warm near-black, never pure #000
    wobble: 1,           // multiplier on line wobble (0.7 = tidier, 1.4 = scrappier)
    boilEvery: 2,        // new wobble every N video frames (2 at 24 fps = boil "on twos")
    fillOffset: [1.6, 1.1], // colour printed slightly off the line (px at 680-wide; scale up for 1080p)
    scale: 1,            // multiply widths/offsets/wobble for big canvases (e.g. 1.6 at 1080p, 2.4 at 4K-ish)
    passes: 2,           // second, lighter pass = retraced-sketch look
  };

  function geom(opts) {
    const o = Object.assign({}, DEFAULTS, opts || {});
    let rand = rng(o.seed);
    const api = { opts: o };

    api.frame = function (f) {
      const held = Math.floor((f | 0) / Math.max(1, o.boilEvery));
      rand = rng(o.clean ? o.seed : o.seed * 1000003 + held * 7919 + 3);
    };
    api.rand = () => rand();

    function wobbleFn() {
      const a = [rand() * 6.3, rand() * 6.3, rand() * 6.3], f = [.02 + rand() * .05, .06 + rand() * .12, .2 + rand() * .3];
      return s => Math.sin(s * f[0] + a[0]) * .9 + Math.sin(s * f[1] + a[1]) * .5 + Math.sin(s * f[2] + a[2]) * .25;
    }

    /**
     * An ink stroke as filled ribbons (variable width = pencil pressure).
     * ctrl: control points (smoothed unless dense:true). Returns [{poly, alpha, closed}].
     * opts: w (width px), closed, dense, alpha, jitter (wobble multiplier), taper (default true for open lines)
     */
    api.stroke = function (ctrl, w = 2, so = {}) {
      const S0 = o.scale;
      let P = so.dense ? ctrl.slice() : smooth(ctrl, 7, !!so.closed);
      if (P.length < 2) return [];
      const alpha = so.alpha ?? .95, out = [];
      if (!o.clean && !so.closed && P.length > 2) {   // overshoot past both ends
        const ov = () => (1 + rand() * 2.5) * S0;
        const e = (a, b, d) => { const v = sub(b, a), m = Math.hypot(v[0], v[1]) || 1; return [b[0] + v[0] / m * d, b[1] + v[1] / m * d]; };
        P = [e(P[1], P[0], ov()), ...P, e(P[P.length - 2], P[P.length - 1], ov())];
      }
      const S = [0];
      for (let i = 1; i < P.length; i++) S.push(S[i - 1] + dist(P[i - 1], P[i]));
      const L = S[S.length - 1] || 1, passes = o.clean ? 1 : o.passes;
      for (let ps = 0; ps < passes; ps++) {
        const jf = wobbleFn(), amp = o.clean ? 0 : (ps ? 1.1 : .7) * (so.jitter ?? 1) * o.wobble * S0, ph = rand() * 6;
        const dx = ps ? (rand() - .5) * S0 : 0, dy = ps ? (rand() - .5) * S0 : 0;
        const Q = P.map((p, i) => { const n = normalAt(P, i), d = jf(S[i] / S0) * amp; return [p[0] + n[0] * d + dx, p[1] + n[1] * d + dy]; });
        const left = [], right = [];
        for (let i = 0; i < Q.length; i++) {
          const t = S[i] / L;
          let pr;
          if (o.clean) pr = 1;
          else if (so.closed || so.taper === false) pr = .9 * (.8 + .2 * Math.sin(S[i] * .08 / S0 + ph));
          else pr = Math.pow(Math.sin(Math.PI * Math.min(.98, Math.max(.03, t))), .45) * (.8 + .2 * Math.sin(S[i] * .08 / S0 + ph));
          const width = Math.max(.3 * S0, (o.clean ? 2 * S0 : w * S0) * pr * (ps ? .5 : 1)) / 2;
          const n = normalAt(Q, i);
          left.push([Q[i][0] + n[0] * width, Q[i][1] + n[1] * width]);
          right.push([Q[i][0] - n[0] * width, Q[i][1] - n[1] * width]);
        }
        const a = alpha * (ps ? .3 : 1);
        if (so.closed) { out.push({ poly: left, hole: right, alpha: a, closed: true }); }
        else out.push({ poly: [...left, ...right.reverse()], alpha: a, closed: false });
      }
      return out;
    };

    /** Fill polygon (smoothed closed shape), shifted by fillOffset unless clean. */
    api.fillPoly = function (ctrl, so = {}) {
      const P = so.dense ? ctrl : smooth(ctrl, 7, true);
      const off = o.clean || so.noOffset ? [0, 0] : [o.fillOffset[0] * o.scale, o.fillOffset[1] * o.scale];
      return P.map(p => [p[0] + off[0], p[1] + off[1]]);
    };

    /** Limb outline through joints with a width per joint. Returns {fill, left, right}. */
    api.limbOutline = function (pts, ws) {
      const sm = smooth(pts, 8), n = pts.length - 1, Lf = [], Rt = [];
      sm.forEach((p, i) => {
        const sg = Math.min(n - 1, Math.floor(i / 8)), f = Math.min(1, i / 8 - sg), w = (ws[sg] + (ws[sg + 1] - ws[sg]) * f) * o.scale;
        const nn = normalAt(sm, i);
        Lf.push([p[0] + nn[0] * w / 2, p[1] + nn[1] * w / 2]);
        Rt.push([p[0] - nn[0] * w / 2, p[1] - nn[1] * w / 2]);
      });
      return { fill: [...Lf, ...Rt.slice().reverse()], left: Lf, right: Rt };
    };
    return api;
  }

  // ---------- shared high-level API over a "sink" ----------
  function highLevel(g, sink) {
    const o = g.opts;
    const api = {
      opts: o, frame: g.frame, rand: g.rand,
      /** open ink line */
      line(ctrl, w = 2, so = {}) { return sink.ink(g.stroke(ctrl, w, so)); },
      /** closed outline without fill */
      outline(ctrl, w = 2, so = {}) { return sink.ink(g.stroke(ctrl, w, { ...so, closed: true })); },
      /** filled colour shape with ink outline; w = 0 for fill only */
      shape(ctrl, fill, w = 2.2, so = {}) {
        const r = [];
        if (fill) r.push(...sink.fill(g.fillPoly(ctrl, so), fill, so.fillAlpha ?? 1));
        if (w) r.push(...sink.ink(g.stroke(ctrl, w, { ...so, closed: true })));
        return r;
      },
      /** tapered limb (arm, leg, sword blade, tail) through joints, widths per joint */
      limb(pts, ws, fill, so = {}) {
        const lo = g.limbOutline(pts, ws), r = [];
        if (fill) {
          const off = o.clean ? [0, 0] : [o.fillOffset[0] * o.scale, o.fillOffset[1] * o.scale];
          r.push(...sink.fill(lo.fill.map(p => [p[0] + off[0], p[1] + off[1]]), fill, 1));
        }
        const lw = so.lw ?? 2.2;
        r.push(...sink.ink(g.stroke(lo.left, lw, { dense: true, alpha: so.alpha })));
        r.push(...sink.ink(g.stroke(lo.right, lw, { dense: true, alpha: so.alpha })));
        return r;
      },
      /** short shading strokes; skipped in clean mode */
      hatch(points, len = 8, ang = -1, alpha = .4, w = .8) {
        if (o.clean) return [];
        const r = [];
        points.forEach(p => r.push(...sink.ink(g.stroke([p, [p[0] + Math.cos(ang) * len * o.scale, p[1] + Math.sin(ang) * len * o.scale]], w, { alpha, jitter: .5 }))));
        return r;
      },
      /** cartoon starburst (impacts, "CLANG!") */
      burst(cx, cy, rIn, rOut, fill = '#FFD54A', spikes = 8, w = 2) {
        const pts = [];
        for (let i = 0; i < spikes * 2; i++) {
          const a = i / (spikes * 2) * TAU, r = i % 2 ? rIn : rOut + g.rand() * rOut * .15;
          pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
        }
        return api.shape(pts, fill, w);
      },
      /** pupil / dot: fill only, no offset */
      dot(cx, cy, rx, ry, fill) { return sink.fill(g.fillPoly(ell(cx, cy, rx, ry ?? rx), { noOffset: true }), fill || o.ink, 1); },
    };
    return api;
  }

  function hexToRgb(h) { h = h.replace('#', ''); if (h.length === 3) h = h.split('').map(c => c + c).join(''); const n = parseInt(h, 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; }

  /** Canvas 2D backend. Draws immediately. */
  function canvas(ctx, opts) {
    const g = geom(opts), o = g.opts, [ir, ig, ib] = hexToRgb(o.clean ? '#1E1E1E' : o.ink);
    const trace = (poly) => { ctx.moveTo(poly[0][0], poly[0][1]); for (let i = 1; i < poly.length; i++) ctx.lineTo(poly[i][0], poly[i][1]); ctx.closePath(); };
    const sink = {
      ink(ribbons) {
        ribbons.forEach(r => {
          ctx.fillStyle = `rgba(${ir},${ig},${ib},${r.alpha})`;
          ctx.beginPath(); trace(r.poly);
          if (r.closed) { trace(r.hole.slice().reverse()); ctx.fill('evenodd'); } else ctx.fill();
        });
        return [];
      },
      fill(poly, col, a) { ctx.globalAlpha = a; ctx.fillStyle = col; ctx.beginPath(); trace(poly); ctx.fill(); ctx.globalAlpha = 1; return []; },
    };
    const api = highLevel(g, sink);
    /** paper grain overlay; call last each frame. Cached per canvas size. */
    let grain = null;
    api.grain = function (alpha = .7, density = 1) {
      if (o.clean) return;
      const W = ctx.canvas.width, H = ctx.canvas.height;
      if (!grain || grain.width !== W || grain.height !== H) {
        grain = (typeof OffscreenCanvas !== 'undefined') ? new OffscreenCanvas(W, H) : Object.assign(document.createElement('canvas'), { width: W, height: H });
        const p = grain.getContext('2d'), r = rng(9), n = Math.round(W * H / 130 * density);
        for (let i = 0; i < n; i++) { p.fillStyle = `rgba(80,65,45,${.04 + r() * .08})`; p.fillRect(r() * W, r() * H, (.5 + r()) * o.scale, (.5 + r()) * o.scale); }
      }
      ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = alpha; ctx.drawImage(grain, 0, 0); ctx.restore();
    };
    return api;
  }

  /** SVG backend. Every call returns [{d, fill, opacity, fillRule}] path specs. */
  function svg(opts) {
    const g = geom(opts), o = g.opts, inkCol = o.clean ? '#1E1E1E' : o.ink;
    const D = poly => 'M' + poly.map(p => p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join('L') + 'Z';
    const sink = {
      ink(ribbons) { return ribbons.map(r => ({ d: r.closed ? D(r.poly) + D(r.hole.slice().reverse()) : D(r.poly), fill: inkCol, opacity: r.alpha, fillRule: r.closed ? 'evenodd' : 'nonzero' })); },
      fill(poly, col, a) { return [{ d: D(poly), fill: col, opacity: a, fillRule: 'nonzero' }]; },
    };
    const api = highLevel(g, sink);
    /** helper: path specs -> SVG markup string */
    api.toMarkup = specs => specs.map(s => `<path d="${s.d}" fill="${s.fill}" fill-opacity="${s.opacity}" fill-rule="${s.fillRule}"/>`).join('');
    return api;
  }

  const Inkline = { geom, canvas, svg, smooth, rng, ell, pol, add, sub, lerp, dist, TAU, DEFAULTS };
  root.Inkline = Inkline;
  if (typeof module !== 'undefined' && module.exports) module.exports = Inkline;
})(typeof globalThis !== 'undefined' ? globalThis : this);
