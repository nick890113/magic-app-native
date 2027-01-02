// wall.js — 臉牆／牌牆引擎核心（純邏輯，無 DOM，可在 Node 測試）
// 機制：觀眾捲動無限牆 → 鎖定/搖晃瞬間偷換：畫面內特殊磚（名人/翻開的牌）
// 全變普通磚，只剩最靠近中心的大磚變成目標；畫面外特殊磚保留，
// 畫面外若有目標磚則換成別人，保證目標全牆唯一。磚幾何永遠不變。
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.WallCore = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const BIG_SCROLL_RATIO = 1.2;   // 捲超過 1.2 個螢幕高才武裝
  const SAFE_RATIO = 0.25;        // 清理範圍：畫面上下各 0.25 螢幕緩衝
  const SPECIAL_EVERY = 6;        // 約每 6 張一張特殊磚
  const ASPECTS = [[0.7, 3], [0.8, 3], [1, 3], [1.25, 1]]; // [長寬比, 權重]
  const LARGE_AR = 0.8;           // ar <= 0.8 視為大磚（高磚）

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function shuffle(arr, rng) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  function randomAR(rng) {
    let r = rng() * 10;
    for (let i = 0; i < ASPECTS.length; i++) { r -= ASPECTS[i][1]; if (r < 0) return ASPECTS[i][0]; }
    return 1;
  }

  // 循環取用器：洗牌後輪流拿，拿完重洗；excludeId 永遠跳過（目標唯一性第一道防線）
  function makeCycler(items, rng) {
    let pool = shuffle(items, rng), idx = 0;
    return {
      next(excludeId) {
        if (!pool.length) return null;
        for (let n = 0; n < pool.length; n++) {
          if (idx >= pool.length) { pool = shuffle(items, rng); idx = 0; }
          const it = pool[idx++];
          if (excludeId == null || it.id !== excludeId) return it;
        }
        return null; // 池裡只有被排除的那一個
      },
      size: items.length
    };
  }

  // 磚：{ kind:'plain'|'special', id:特殊磚 id 或 null, ar, large, col, top, height }
  function createTiles(opts) {
    const rng = opts.rng, count = opts.count;
    const specials = opts.specials;   // cycler
    const targetId = opts.targetId || null;
    const tiles = [];
    for (let i = 0; i < count; i++) {
      const ar = randomAR(rng);
      const tile = { kind: 'plain', id: null, ar, large: ar <= LARGE_AR, col: 0, top: 0, height: 0 };
      if (rng() < 1 / SPECIAL_EVERY) {
        const s = specials.next(targetId);
        if (s) { tile.kind = 'special'; tile.id = s.id; }
      }
      tiles.push(tile);
    }
    return tiles;
  }

  // 瀑布流排版：最短欄優先。只寫 col/top/height，不動 kind/id。
  function layout(tiles, colCount, colWidth, gap) {
    const colH = new Array(colCount).fill(0);
    tiles.forEach(t => {
      let m = 0;
      for (let i = 1; i < colCount; i++) if (colH[i] < colH[m]) m = i;
      t.col = m;
      t.height = colWidth / t.ar;
      t.top = colH[m];
      colH[m] += t.height + gap;
    });
    return Math.max.apply(null, colH);
  }

  // view: { scrollTop, viewportH, viewportW, colWidth, gap }
  function tileRect(t, view) {
    return {
      left: t.col * (view.colWidth + view.gap),
      top: t.top,
      width: view.colWidth,
      height: t.height
    };
  }

  function inSwapRange(t, view) {
    const safe = view.viewportH * SAFE_RATIO;
    const r = tileRect(t, view);
    return (r.top + r.height) > (view.scrollTop - safe)
      && r.top < (view.scrollTop + view.viewportH + safe)
      && (r.left + r.width) > 0 && r.left < view.viewportW;
  }

  function inViewport(t, view) {
    const r = tileRect(t, view);
    return (r.top + r.height) > view.scrollTop
      && r.top < (view.scrollTop + view.viewportH)
      && (r.left + r.width) > 0 && r.left < view.viewportW;
  }

  // 挑目標磚：swap 範圍內優先大磚、取最靠近畫面中心者；無大磚則取最靠近中心者。
  function chooseTargetTile(tiles, view) {
    const cx = view.viewportW / 2, cy = view.scrollTop + view.viewportH / 2;
    let bestLarge = -1, bestLargeD = Infinity, bestAny = -1, bestAnyD = Infinity;
    tiles.forEach((t, i) => {
      if (!inSwapRange(t, view)) return;
      const r = tileRect(t, view);
      const d = Math.hypot(r.left + r.width / 2 - cx, r.top + r.height / 2 - cy);
      if (d < bestAnyD) { bestAnyD = d; bestAny = i; }
      if (t.large && d < bestLargeD) { bestLargeD = d; bestLarge = i; }
    });
    return bestLarge >= 0 ? bestLarge : bestAny;
  }

  // 偷換。helpers.nextSpecial(excludeId) 回傳特殊磚資料 {id} 或 null。
  // 只改 kind/id，幾何（col/top/height/ar/large）永遠不動。
  function performSwap(tiles, targetId, view, helpers) {
    if (!targetId) return { ok: false, reason: 'no-target' };
    const ti = chooseTargetTile(tiles, view);
    if (ti < 0) return { ok: false, reason: 'no-visible-tile' };
    let cleared = 0, replacedOffscreen = 0;
    tiles.forEach((t, i) => {
      if (i === ti) return;
      if (inSwapRange(t, view)) {
        if (t.kind === 'special') { t.kind = 'plain'; t.id = null; cleared++; }
      } else if (t.kind === 'special' && t.id === targetId) {
        const s = helpers.nextSpecial(targetId);
        if (s) { t.id = s.id; replacedOffscreen++; }
        else { t.kind = 'plain'; t.id = null; replacedOffscreen++; }
      }
    });
    tiles[ti].kind = 'special';
    tiles[ti].id = targetId;
    return { ok: true, targetIndex: ti, cleared, replacedOffscreen };
  }

  function zoneFromY(y, h) {
    if (y < h / 3) return 0;
    if (y < (2 * h) / 3) return 1;
    return 2;
  }

  // 演出狀態機：armed（歡迎畫面已點開）→ bigScrolled（捲夠）→ swapped（已揭曉，只觸發一次）
  function createSession() {
    return {
      targetId: null,
      preset: false,      // 目標由 relay/URL 預先指定（三區點擊不覆蓋）
      armed: false,
      bigScrolled: false,
      swapped: false,
      setTarget(id, preset) {
        this.targetId = id || null;
        if (preset) this.preset = true;
      },
      dismissVeil(zone, zoneTargets, zoneEnabled) {
        if (this.armed) return false;
        if (zoneEnabled && !this.preset && zoneTargets && zoneTargets[zone]) {
          this.targetId = zoneTargets[zone];
        }
        this.armed = true;
        return true;
      },
      onScroll(scrollTop, viewportH) {
        if (scrollTop > BIG_SCROLL_RATIO * viewportH) this.bigScrolled = true;
        return this.bigScrolled;
      },
      canSwap() {
        return !!(this.armed && this.bigScrolled && !this.swapped && this.targetId);
      },
      trySwap(tiles, view, helpers) {
        if (this.swapped) return { ok: false, reason: 'already-swapped' };
        if (!this.armed) return { ok: false, reason: 'not-armed' };
        if (!this.bigScrolled) return { ok: false, reason: 'not-scrolled' };
        if (!this.targetId) return { ok: false, reason: 'no-target' };
        const r = performSwap(tiles, this.targetId, view, helpers);
        if (r.ok) this.swapped = true;
        return r;
      },
      status() {
        if (this.swapped) return 'revealed';
        if (!this.armed) return 'veil';
        if (!this.bigScrolled) return 'armed-not-scrolled';
        return 'ready';
      },
      reset() {
        this.armed = false; this.bigScrolled = false; this.swapped = false; this.preset = false;
      }
    };
  }

  return {
    BIG_SCROLL_RATIO, SAFE_RATIO, SPECIAL_EVERY,
    mulberry32, shuffle, randomAR, makeCycler,
    createTiles, layout, tileRect, inSwapRange, inViewport,
    chooseTargetTile, performSwap, zoneFromY, createSession
  };
});
