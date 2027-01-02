// morph.js — pure morph math for the doodle-morph PWA.
// Works in browser (window.Morph) and Node (module.exports) for tests.
(function (root) {
  'use strict';

  function dist(a, b) { const dx = a.x - b.x, dy = a.y - b.y; return Math.hypot(dx, dy); }

  // Resample a polyline to exactly n points spaced by arc length.
  function resamplePath(points, n) {
    if (!points || points.length === 0) return [];
    if (n <= 1) return [points[0]];
    const segs = [];
    let total = 0;
    for (let i = 1; i < points.length; i++) {
      const d = dist(points[i - 1], points[i]);
      segs.push(d); total += d;
    }
    if (total === 0) return Array.from({ length: n }, () => ({ x: points[0].x, y: points[0].y }));
    const out = [];
    const step = total / (n - 1);
    let acc = 0, segIdx = 0, segStart = points[0];
    for (let k = 0; k < n; k++) {
      const target = k * step;
      while (segIdx < segs.length && acc + segs[segIdx] < target) {
        acc += segs[segIdx]; segStart = points[segIdx + 1]; segIdx++;
      }
      if (segIdx >= segs.length) { out.push({ x: points[points.length - 1].x, y: points[points.length - 1].y }); continue; }
      const segLen = segs[segIdx] || 1;
      const t = (target - acc) / segLen;
      const a = segStart, b = points[segIdx + 1];
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    }
    return out;
  }

  // Resample multiple strokes to n points total, preserving breaks.
  // Returns [{x,y,breakBefore}] where breakBefore marks a new stroke start.
  function resampleStrokes(strokes, n) {
    const clean = (strokes || []).filter(s => s && s.length > 0);
    if (clean.length === 0) return [];
    const lengths = clean.map(s => {
      let L = 0; for (let i = 1; i < s.length; i++) L += dist(s[i - 1], s[i]); return L;
    });
    const total = lengths.reduce((a, b) => a + b, 0) || 1;
    // Exact-count allocation (largest remainder, min 2/stroke) so the total is
    // always n and no stroke tail is ever truncated.
    const counts = clean.map((s, si) => Math.max(2, Math.floor(n * (lengths[si] / total))));
    let sum = counts.reduce((a, b) => a + b, 0);
    const frac = clean.map((s, si) => (n * (lengths[si] / total)) - Math.floor(n * (lengths[si] / total)));
    const order = clean.map((s, si) => si).sort((a, b) => frac[b] - frac[a]);
    let oi = 0;
    while (sum < n && order.length) { counts[order[oi % order.length]]++; sum++; oi++; }
    while (sum > n) {
      let big = 0;
      counts.forEach((c, si) => { if (c > counts[big]) big = si; });
      if (counts[big] <= 2) break;
      counts[big]--; sum--;
    }
    const out = [];
    clean.forEach((s, si) => {
      const pts = resamplePath(s, counts[si]);
      pts.forEach((p, i) => out.push({ x: p.x, y: p.y, breakBefore: i === 0 && si > 0 }));
    });
    return out;
  }

  function ellipse(cx, cy, rx, ry, n, start, end) {
    const pts = [];
    const a0 = start == null ? 0 : start, a1 = end == null ? Math.PI * 2 : end;
    for (let i = 0; i < n; i++) {
      const a = a0 + (a1 - a0) * (i / Math.max(1, n - 1));
      pts.push({ x: cx + Math.cos(a) * rx, y: cy + Math.sin(a) * ry });
    }
    return pts;
  }

  // --- Handwritten feel: smooth deterministic perpendicular wobble along a stroke,
  // so outlines read as finger-drawn, not vector-perfect. Amp in unit-box coords. ---
  function handify(pts, amp, phase) {
    if (!pts || pts.length < 3) return pts;
    const a = amp == null ? 0.008 : amp;
    const ph = phase || 0;
    let acc = 0;
    return pts.map((p, i) => {
      if (i > 0) acc += dist(pts[i - 1], p);
      const prev = pts[Math.max(0, i - 1)], next = pts[Math.min(pts.length - 1, i + 1)];
      const dx = next.x - prev.x, dy = next.y - prev.y;
      const len = Math.hypot(dx, dy) || 1;
      const wob = a * (Math.sin(acc * 22 + ph) * 0.7 + Math.sin(acc * 47 + ph * 1.7) * 0.3);
      // taper wobble at stroke ends so joins stay clean
      const taper = Math.min(1, Math.min(i, pts.length - 1 - i) / 3);
      return { x: p.x + (-dy / len) * wob * taper, y: p.y + (dx / len) * wob * taper };
    });
  }
  function handifyAll(strokes, amp) {
    return strokes.map((s, i) => handify(s, amp, i * 1.93 + 0.7));
  }
  // Catmull-Rom smoothing through control points -> n sampled points.
  function smooth(ctrl, n) {
    if (ctrl.length < 3) return resamplePath(ctrl, n || 30);
    const pts = [ctrl[0], ...ctrl, ctrl[ctrl.length - 1]];
    const out = [];
    const per = Math.max(2, Math.round((n || 36) / (ctrl.length - 1)));
    for (let i = 1; i < pts.length - 2; i++) {
      const p0 = pts[i - 1], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2];
      for (let j = 0; j < per; j++) {
        const t = j / per, t2 = t * t, t3 = t2 * t;
        out.push({
          x: 0.5 * ((2 * p1.x) + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
          y: 0.5 * ((2 * p1.y) + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3)
        });
      }
    }
    out.push(ctrl[ctrl.length - 1]);
    return out;
  }

  // --- Suit strokes in a unit box (0..1), y down. Hand-drawn single-stroke style. ---
  function heartOutline() {
    // One stroke: start at top dip, left lobe -> bottom tip -> right lobe -> back to dip.
    // Left lobe slightly larger (hand asymmetry), tiny overshoot past the start.
    const pts = [];
    const N = 110;
    for (let i = 0; i < N; i++) {
      const t = Math.PI + (i / (N - 1)) * Math.PI * 2.04; // start near top dip, slight overshoot
      const x = 16 * Math.pow(Math.sin(t), 3);
      const y = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
      const asym = x < 0 ? 1.05 : 0.97;
      pts.push({ x: 0.5 + (x * asym) / 36, y: 0.52 - y / 36 });
    }
    return handifyAll([pts], 0.007);
  }
  function diamondOutline() {
    // Hand diamond: corners slightly uneven, edges bowed a touch, closed with overshoot.
    const c = [
      { x: 0.52, y: 0.03 }, { x: 0.7, y: 0.27 }, { x: 0.87, y: 0.52 },
      { x: 0.69, y: 0.76 }, { x: 0.49, y: 0.98 }, { x: 0.3, y: 0.75 },
      { x: 0.13, y: 0.5 }, { x: 0.31, y: 0.26 }, { x: 0.52, y: 0.03 }, { x: 0.58, y: 0.09 }
    ];
    return handifyAll([resamplePath(c, 90)], 0.008);
  }
  function spadeOutline() {
    // One-stroke spade body (tip -> left bulge -> bottom-left -> bottom-right -> right bulge -> tip), plus stem.
    const heart = heartOutline()[0].map(p => ({ x: p.x, y: 1 - p.y }));
    const body = heart.map(p => ({ x: p.x, y: p.y * 0.8 }));
    const stem = [{ x: 0.5, y: 0.64 }, { x: 0.47, y: 0.85 }, { x: 0.43, y: 1.0 }, { x: 0.57, y: 1.0 }, { x: 0.53, y: 0.85 }, { x: 0.5, y: 0.64 }];
    return handifyAll([body, resamplePath(stem, 40)], 0.007);
  }
  function clubOutline() {
    // Hand club: three overlapping circle strokes + stem, like drawing it with a finger.
    const top = ellipse(0.5, 0.3, 0.2, 0.2, 44, Math.PI * 0.5, Math.PI * 0.5 + Math.PI * 1.92);
    const left = ellipse(0.3, 0.56, 0.2, 0.2, 44, Math.PI * 0.15, Math.PI * 0.15 + Math.PI * 1.92);
    const right = ellipse(0.7, 0.56, 0.2, 0.2, 44, Math.PI * 0.85, Math.PI * 0.85 + Math.PI * 1.92);
    const stem = [{ x: 0.5, y: 0.62 }, { x: 0.47, y: 0.84 }, { x: 0.43, y: 1.0 }, { x: 0.57, y: 1.0 }, { x: 0.53, y: 0.84 }, { x: 0.5, y: 0.62 }];
    return handifyAll([top, left, right, resamplePath(stem, 40)], 0.007);
  }
  function suitStrokes(suit) {
    switch (suit) {
      case 'hearts': return heartOutline();
      case 'diamonds': return diamondOutline();
      case 'spades': return spadeOutline();
      case 'clubs': return clubOutline();
      default: return heartOutline();
    }
  }

  // --- Rank glyphs in unit box (0..1), y down. Handwritten finger strokes:
  // natural arcs and slight unevenness, never font outlines. ---
  function rankStrokes(rank) {
    const line = (...pts) => pts.map(p => ({ x: p[0], y: p[1] }));
    const arc = (cx, cy, rx, ry, a0, a1, n) => ellipse(cx, cy, rx, ry, n || 26, a0, a1);
    let strokes;
    switch (String(rank)) {
      case 'A': strokes = [
        smooth([{ x: 0.08, y: 1 }, { x: 0.26, y: 0.55 }, { x: 0.48, y: 0.04 }, { x: 0.52, y: 0.02 }, { x: 0.74, y: 0.55 }, { x: 0.92, y: 1 }], 44),
        smooth([{ x: 0.22, y: 0.66 }, { x: 0.5, y: 0.62 }, { x: 0.78, y: 0.66 }], 16)
      ]; break;
      case '2': strokes = [[
        ...arc(0.5, 0.27, 0.33, 0.24, Math.PI * 0.95, Math.PI * 2.3, 26),
        { x: 0.34, y: 0.72 }, { x: 0.15, y: 0.96 }, { x: 0.5, y: 0.99 }, { x: 0.86, y: 0.96 }
      ]]; break;
      case '3': strokes = [[
        { x: 0.18, y: 0.1 }, ...arc(0.47, 0.25, 0.3, 0.23, Math.PI * 1.05, Math.PI * 2.35, 22),
        ...arc(0.47, 0.71, 0.33, 0.26, Math.PI * 1.7, Math.PI * 3.05, 24)
      ]]; break;
      case '4': strokes = [
        line([0.6, 0.02], [0.56, 0.5], [0.6, 1.0]),
        line([0.58, 0.06], [0.3, 0.38], [0.1, 0.66], [0.5, 0.66], [0.9, 0.64])
      ]; break;
      case '5': strokes = [[
        { x: 0.84, y: 0.04 }, { x: 0.24, y: 0.02 }, { x: 0.2, y: 0.4 },
        ...arc(0.47, 0.68, 0.31, 0.27, Math.PI * 1.3, Math.PI * 3.05, 26)
      ]]; break;
      case '6': strokes = [[
        ...arc(0.55, 0.3, 0.28, 0.26, Math.PI * 1.75, Math.PI * 0.75, 16),
        ...arc(0.48, 0.7, 0.31, 0.27, Math.PI * 0.95, Math.PI * 0.95 + Math.PI * 1.95, 32)
      ]]; break;
      case '7': strokes = [[
        { x: 0.1, y: 0.05 }, { x: 0.5, y: 0.02 }, { x: 0.88, y: 0.05 },
        { x: 0.66, y: 0.42 }, { x: 0.44, y: 0.78 }, { x: 0.34, y: 1.0 }
      ]]; break;
      case '8': strokes = [[
        ...arc(0.5, 0.26, 0.25, 0.23, Math.PI * 0.5, Math.PI * 0.5 + Math.PI * 1.9, 26),
        ...arc(0.5, 0.72, 0.3, 0.26, Math.PI * 1.5, Math.PI * 1.5 - Math.PI * 1.9, 28)
      ]]; break;
      case '9': strokes = [[
        ...arc(0.5, 0.3, 0.31, 0.27, Math.PI * 0.1, Math.PI * 0.1 + Math.PI * 1.95, 32),
        ...arc(0.45, 0.68, 0.28, 0.26, Math.PI * 0.05, Math.PI * 1.15, 16)
      ]]; break;
      case '10': strokes = [
        line([0.06, 0.22], [0.17, 0.06], [0.19, 0.5], [0.18, 1.0]),
        arc(0.63, 0.5, 0.24, 0.46, Math.PI * 0.5, Math.PI * 0.5 + Math.PI * 1.96, 36)
      ]; break;
      case 'J': strokes = [
        line([0.28, 0.04], [0.55, 0.02], [0.8, 0.05]),
        [{ x: 0.56, y: 0.03 }, { x: 0.58, y: 0.5 }, ...arc(0.4, 0.72, 0.2, 0.24, 0, Math.PI * 0.95, 18)]
      ]; break;
      case 'Q': strokes = [
        arc(0.47, 0.45, 0.35, 0.43, Math.PI * 0.45, Math.PI * 0.45 + Math.PI * 1.97, 40),
        line([0.56, 0.66], [0.72, 0.84], [0.92, 1.02])
      ]; break;
      case 'K': strokes = [
        line([0.18, 0.02], [0.16, 0.5], [0.18, 1.0]),
        line([0.82, 0.03], [0.52, 0.3], [0.24, 0.52]),
        line([0.36, 0.42], [0.58, 0.68], [0.86, 1.0])
      ]; break;
      default: strokes = [arc(0.5, 0.5, 0.33, 0.44, 0, Math.PI * 1.96, 32)];
    }
    return handifyAll(strokes, 0.009);
  }

  // Build target point set for a card, handwritten side-by-side layout like the
  // Flap Sheet demo: rank on the left, suit on the right, total width ~56% of
  // canvas width, vertically centered around 42% height. Suit forms first,
  // rank slightly later (delay stagger).
  function cardTarget(suit, rank, W, H, n) {
    const unit = Math.min(W, H);
    let rankH = unit * 0.42;
    let rankW = rankH * (String(rank) === '10' ? 1.12 : 0.74);
    let suitH = unit * 0.44;
    let suitW = suitH * 0.92;
    let gap = unit * 0.06;
    const maxW = W * 0.78;
    const total0 = rankW + gap + suitW;
    if (total0 > maxW) {
      const s = maxW / total0;
      rankW *= s; rankH *= s; suitW *= s; suitH *= s; gap *= s;
    }
    const totalW = rankW + gap + suitW;
    const cy = H * 0.47;
    const rankBox = { x: W / 2 - totalW / 2 + rankW / 2, y: cy, w: rankW, h: rankH };
    const suitBox = { x: W / 2 + totalW / 2 - suitW / 2, y: cy, w: suitW, h: suitH };
    function mapStrokes(strokes, box) {
      return strokes.map(s => s.map(p => ({ x: box.x + (p.x - 0.5) * box.w, y: box.y + (p.y - 0.5) * box.h })));
    }
    const suitPx = mapStrokes(suitStrokes(suit), suitBox);
    const rankPx = mapStrokes(rankStrokes(rank), rankBox);
    const nSuit = Math.round(n * 0.5);
    const suitPts = resampleStrokes(suitPx, nSuit);
    const rankPts = resampleStrokes(rankPx, n - nSuit);
    suitPts.forEach((p, i) => { p.delay = 0.18 * (i / Math.max(1, suitPts.length)); p.group = 'suit'; });
    rankPts.forEach((p, i) => { p.delay = 0.22 + 0.18 * (i / Math.max(1, rankPts.length)); p.group = 'rank'; });
    if (rankPts.length) rankPts[0].breakBefore = true; // suit->rank jump must lift the pen
    return { points: suitPts.concat(rankPts), strokesPx: suitPx.concat(rankPx) };
  }

  function easeInOut(t) { return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; }

  // Interpolate doodle->target at global t (0..1). Each point has own delay window.
  function morphFrame(fromPts, toPts, t, timeMs) {
    const n = Math.min(fromPts.length, toPts.length);
    const out = [];
    for (let i = 0; i < n; i++) {
      const f = fromPts[i], to = toPts[i];
      const delay = to.delay || 0;
      const span = 1 - delay;
      let lt = span <= 0 ? 1 : (t - delay) / span;
      lt = Math.max(0, Math.min(1, lt));
      const e = easeInOut(lt);
      // perpendicular wobble, strongest mid-morph, zero at ends
      const dx = to.x - f.x, dy = to.y - f.y;
      const len = Math.hypot(dx, dy) || 1;
      const wob = Math.sin(lt * Math.PI) * Math.sin(timeMs / 140 + i * 0.07) * Math.min(7, len * 0.05);
      const px = -dy / len, py = dx / len;
      out.push({
        x: f.x + dx * e + px * wob,
        y: f.y + dy * e + py * wob,
        // Pen-lift structure follows the source while a point is still
        // travelling and the target once it has arrived, so the first frame
        // matches the idle doodle and the last frame matches the reveal.
        breakBefore: lt >= 1 ? !!to.breakBefore : (lt < 0.5 ? !!f.breakBefore : !!to.breakBefore),
        lt
      });
    }
    return out;
  }

  // Shake detection: window peak method. Feed magnitudes with timestamps;
  // returns true when (max-min) in window exceeds threshold and cooldown passed.
  function createShakeDetector(opts) {
    const o = Object.assign({ windowMs: 400, cooldownMs: 1200, threshold: 26 }, opts || {});
    let buf = [], lastFire = -Infinity;
    return {
      setThreshold(v) { o.threshold = v; },
      feed(mag, now) {
        buf.push({ mag, now });
        buf = buf.filter(s => now - s.now <= o.windowMs);
        if (buf.length < 3) return false;
        let mn = Infinity, mx = -Infinity;
        buf.forEach(s => { if (s.mag < mn) mn = s.mag; if (s.mag > mx) mx = s.mag; });
        if (mx - mn > o.threshold && now - lastFire > o.cooldownMs) {
          lastFire = now; buf = [];
          return true;
        }
        return false;
      },
      reset() { buf = []; lastFire = -Infinity; }
    };
  }

  const api = { dist, resamplePath, resampleStrokes, ellipse, suitStrokes, rankStrokes, cardTarget, morphFrame, easeInOut, createShakeDetector };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.Morph = api;
})(typeof window !== 'undefined' ? window : globalThis);
