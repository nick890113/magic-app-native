// qr.js — QR Code 本機產生（純邏輯，無 DOM，可在 Node 測試）
// Byte mode、ECC level M、版本 1–6 自動選版（足夠容納觀眾連結）。
// 標準 QR 規格實作：GF(256) Reed-Solomon、區塊交錯、遮罩評估、格式資訊 BCH。
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.QrCore = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // GF(256) 運算表（primitive polynomial 0x11D）
  const EXP = new Array(512), LOG = new Array(256);
  (() => {
    let x = 1;
    for (let i = 0; i < 255; i++) {
      EXP[i] = x; LOG[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11D;
    }
    for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
  })();
  function gfMul(a, b) { return a === 0 || b === 0 ? 0 : EXP[LOG[a] + LOG[b]]; }

  function rsGenerator(degree) {
    let poly = [1];
    for (let i = 0; i < degree; i++) {
      const next = new Array(poly.length + 1).fill(0);
      for (let j = 0; j < poly.length; j++) {
        next[j] ^= gfMul(poly[j], EXP[i]);
        next[j + 1] ^= poly[j];
      }
      poly = next;
    }
    return poly; // 最高次在尾端（poly[degree]=1）
  }
  function rsEncode(data, ecLen) {
    const gen = rsGenerator(ecLen);
    const res = new Array(ecLen).fill(0);
    for (const b of data) {
      const factor = b ^ res.shift();
      res.push(0);
      for (let i = 0; i < ecLen; i++) res[i] ^= gfMul(gen[ecLen - 1 - i], factor);
    }
    return res;
  }

  // 版本表（ECC M）：總碼字、每區塊 EC 長度、區塊資料長度分組、Byte 容量、對齊圖案中心、餘數位元
  const VERSIONS = {
    1: { total: 26, ec: 10, groups: [[1, 16]], byteCap: 14, align: [], rem: 0 },
    2: { total: 44, ec: 16, groups: [[1, 28]], byteCap: 26, align: [6, 18], rem: 7 },
    3: { total: 70, ec: 26, groups: [[1, 44]], byteCap: 42, align: [6, 22], rem: 7 },
    4: { total: 100, ec: 18, groups: [[2, 32]], byteCap: 62, align: [6, 26], rem: 7 },
    5: { total: 134, ec: 24, groups: [[2, 43]], byteCap: 84, align: [6, 30], rem: 7 },
    6: { total: 172, ec: 16, groups: [[4, 27]], byteCap: 106, align: [6, 34], rem: 7 }
  };

  function utf8Bytes(text) {
    const out = [];
    const s = String(text == null ? '' : text);
    for (let i = 0; i < s.length; i++) {
      let c = s.charCodeAt(i);
      if (c < 0x80) out.push(c);
      else if (c < 0x800) out.push(0xC0 | (c >> 6), 0x80 | (c & 0x3F));
      else if (c >= 0xD800 && c <= 0xDBFF && i + 1 < s.length) {
        const c2 = s.charCodeAt(i + 1);
        if (c2 >= 0xDC00 && c2 <= 0xDFFF) {
          c = 0x10000 + ((c - 0xD800) << 10) + (c2 - 0xDC00);
          i++;
          out.push(0xF0 | (c >> 18), 0x80 | ((c >> 12) & 0x3F), 0x80 | ((c >> 6) & 0x3F), 0x80 | (c & 0x3F));
        } else out.push(0xEF, 0xBF, 0xBD);
      } else out.push(0xE0 | (c >> 12), 0x80 | ((c >> 6) & 0x3F), 0x80 | (c & 0x3F));
    }
    return out;
  }

  function pickVersion(byteLen) {
    for (let v = 1; v <= 6; v++) if (byteLen <= VERSIONS[v].byteCap) return v;
    return null;
  }

  function encodeDataCodewords(bytes, version) {
    const info = VERSIONS[version];
    const dataCapBits = info.groups.reduce((a, g) => a + g[0] * g[1], 0) * 8;
    const bits = [];
    const push = (val, len) => { for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1); };
    push(0b0100, 4); // byte mode
    push(bytes.length, 8);
    bytes.forEach(b => push(b, 8));
    const term = Math.min(4, dataCapBits - bits.length);
    for (let i = 0; i < term; i++) bits.push(0);
    while (bits.length % 8) bits.push(0);
    const pads = [0xEC, 0x11];
    let pi = 0;
    while (bits.length < dataCapBits) { push(pads[pi % 2], 8); pi++; }
    const codewords = [];
    for (let i = 0; i < bits.length; i += 8) {
      let v = 0;
      for (let j = 0; j < 8; j++) v = (v << 1) | bits[i + j];
      codewords.push(v);
    }
    return codewords;
  }

  function interleave(codewords, version) {
    const info = VERSIONS[version];
    const blocks = [];
    let off = 0;
    info.groups.forEach(([count, len]) => {
      for (let i = 0; i < count; i++) {
        const data = codewords.slice(off, off + len);
        off += len;
        blocks.push({ data, ec: rsEncode(data, info.ec) });
      }
    });
    const out = [];
    const maxData = Math.max(...blocks.map(b => b.data.length));
    for (let i = 0; i < maxData; i++) blocks.forEach(b => { if (i < b.data.length) out.push(b.data[i]); });
    for (let i = 0; i < info.ec; i++) blocks.forEach(b => out.push(b.ec[i]));
    return out;
  }

  function formatBits(mask) {
    const data = (0b00 << 3) | mask; // ECC M = 00
    let rem = data;
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ (((rem >> 9) & 1) ? 0x537 : 0);
    return ((data << 10) | rem) ^ 0x5412;
  }

  function buildMatrix(version, finalCodewords) {
    const size = version * 4 + 17;
    const m = Array.from({ length: size }, () => new Array(size).fill(null));
    const reserved = Array.from({ length: size }, () => new Array(size).fill(false));
    const set = (x, y, v, res) => { m[y][x] = v; if (res) reserved[y][x] = true; };

    function finder(x0, y0) {
      for (let dy = -1; dy <= 7; dy++) for (let dx = -1; dx <= 7; dx++) {
        const x = x0 + dx, y = y0 + dy;
        if (x < 0 || y < 0 || x >= size || y >= size) continue;
        const inOuter = dx >= 0 && dx <= 6 && dy >= 0 && dy <= 6;
        const ring = inOuter && (dx === 0 || dx === 6 || dy === 0 || dy === 6);
        const core = dx >= 2 && dx <= 4 && dy >= 2 && dy <= 4;
        set(x, y, ring || core ? 1 : 0, true);
      }
    }
    finder(0, 0); finder(size - 7, 0); finder(0, size - 7);

    // 對齊圖案
    const centers = VERSIONS[version].align;
    centers.forEach(cy => centers.forEach(cx => {
      const overlapsFinder = (cx <= 8 && cy <= 8) || (cx >= size - 9 && cy <= 8) || (cx <= 8 && cy >= size - 9);
      if (overlapsFinder) return;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        const ring = Math.max(Math.abs(dx), Math.abs(dy)) === 2;
        const core = dx === 0 && dy === 0;
        set(cx + dx, cy + dy, ring || core ? 1 : 0, true);
      }
    }));

    // 時序圖案
    for (let i = 8; i < size - 8; i++) {
      if (!reserved[6][i]) set(i, 6, i % 2 === 0 ? 1 : 0, true);
      if (!reserved[i][6]) set(6, i, i % 2 === 0 ? 1 : 0, true);
    }

    // 格式資訊保留區 + 暗模組
    for (let i = 0; i <= 8; i++) {
      if (i !== 6) { reserved[8][i] = true; reserved[i][8] = true; }
    }
    for (let i = 0; i < 8; i++) { reserved[8][size - 1 - i] = true; reserved[size - 1 - i][8] = true; }
    set(8, size - 8, 1, true);

    // 資料位元串流（含餘數位元）
    const bits = [];
    finalCodewords.forEach(cw => { for (let i = 7; i >= 0; i--) bits.push((cw >> i) & 1); });
    for (let i = 0; i < VERSIONS[version].rem; i++) bits.push(0);

    let bi = 0;
    let upward = true;
    for (let col = size - 1; col > 0; col -= 2) {
      if (col === 6) col = 5;
      for (let i = 0; i < size; i++) {
        const y = upward ? size - 1 - i : i;
        for (let dx = 0; dx < 2; dx++) {
          const x = col - dx;
          if (reserved[y][x]) continue;
          m[y][x] = bi < bits.length ? bits[bi++] : 0;
        }
      }
      upward = !upward;
    }
    return { m, reserved, size };
  }

  function applyMask(m, reserved, mask) {
    const size = m.length;
    const out = m.map(row => row.slice());
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      if (reserved[y][x]) continue;
      let flip = false;
      switch (mask) {
        case 0: flip = (x + y) % 2 === 0; break;
        case 1: flip = y % 2 === 0; break;
        case 2: flip = x % 3 === 0; break;
        case 3: flip = (x + y) % 3 === 0; break;
        case 4: flip = (Math.floor(y / 2) + Math.floor(x / 3)) % 2 === 0; break;
        case 5: flip = ((x * y) % 2) + ((x * y) % 3) === 0; break;
        case 6: flip = (((x * y) % 2) + ((x * y) % 3)) % 2 === 0; break;
        case 7: flip = (((x + y) % 2) + ((x * y) % 3)) % 2 === 0; break;
      }
      if (flip) out[y][x] ^= 1;
    }
    return out;
  }

  function placeFormat(m, mask) {
    const size = m.length;
    const bits = formatBits(mask);
    const bit = i => (bits >> i) & 1;
    // 左上格式資訊（bit0 在 (8,0)，依序繞過時序圖案）
    for (let i = 0; i <= 5; i++) m[i][8] = bit(i);
    m[7][8] = bit(6);
    m[8][8] = bit(7);
    m[8][7] = bit(8);
    for (let i = 9; i <= 14; i++) m[8][14 - i] = bit(i);
    // 右上 + 左下第二份
    for (let i = 0; i <= 7; i++) m[8][size - 1 - i] = bit(i);
    for (let i = 8; i <= 14; i++) m[size - 15 + i][8] = bit(i);
    m[size - 8][8] = 1; // 暗模組
    return m;
  }

  function penalty(m) {
    const size = m.length;
    let score = 0;
    // Rule 1：連續同色 5+
    const runScore = line => {
      let s = 0, run = 1;
      for (let i = 1; i <= line.length; i++) {
        if (i < line.length && line[i] === line[i - 1]) run++;
        else { if (run >= 5) s += 3 + (run - 5); run = 1; }
      }
      return s;
    };
    for (let y = 0; y < size; y++) {
      score += runScore(m[y]);
      score += runScore(m.map(r => r[y]));
    }
    // Rule 2：2x2 同色區塊
    for (let y = 0; y < size - 1; y++) for (let x = 0; x < size - 1; x++) {
      if (m[y][x] === m[y][x + 1] && m[y][x] === m[y + 1][x] && m[y][x] === m[y + 1][x + 1]) score += 3;
    }
    // Rule 3：finder 式圖案 1011101 前後四白
    const pat = [1, 0, 1, 1, 1, 0, 1];
    const checkLine = line => {
      let s = 0;
      for (let i = 0; i + 11 <= line.length; i++) {
        const seg = line.slice(i, i + 11);
        const a = seg.slice(0, 7).every((v, j) => v === pat[j]) && seg.slice(7).every(v => v === 0);
        const b = seg.slice(0, 4).every(v => v === 0) && seg.slice(4).every((v, j) => v === pat[j]);
        if (a || b) s += 40;
      }
      return s;
    };
    for (let y = 0; y < size; y++) {
      score += checkLine(m[y]);
      score += checkLine(m.map(r => r[y]));
    }
    // Rule 4：黑模組比例
    let dark = 0;
    m.forEach(row => row.forEach(v => { if (v) dark++; }));
    const pct = (dark * 100) / (size * size);
    score += Math.floor(Math.abs(pct - 50) / 5) * 10;
    return score;
  }

  function makeQr(text) {
    const bytes = utf8Bytes(text);
    if (!bytes.length) return null;
    const version = pickVersion(bytes.length);
    if (!version) return null;
    const dataCw = encodeDataCodewords(bytes, version);
    const finalCw = interleave(dataCw, version);
    const { m, reserved, size } = buildMatrix(version, finalCw);
    let best = null;
    for (let mask = 0; mask < 8; mask++) {
      const cand = placeFormat(applyMask(m, reserved, mask), mask);
      const score = penalty(cand);
      if (!best || score < best.score) best = { mask, score, modules: cand };
    }
    return { version, size, mask: best.mask, modules: best.modules, text: String(text) };
  }

  // 產生 SVG 字串（quiet zone 4 模組）
  function qrSvg(text, opts) {
    const qr = makeQr(text);
    if (!qr) return null;
    const qz = 4;
    const dim = qr.size + qz * 2;
    let rects = '';
    qr.modules.forEach((row, y) => row.forEach((v, x) => {
      if (v) rects += '<rect x="' + (x + qz) + '" y="' + (y + qz) + '" width="1" height="1"/>';
    }));
    const px = (opts && opts.px) || 264;
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + dim + ' ' + dim + '" width="' + px + '" height="' + px + '" shape-rendering="crispEdges"><rect width="' + dim + '" height="' + dim + '" fill="#fff"/><g fill="#000">' + rects + '</g></svg>';
  }

  return { makeQr, qrSvg, pickVersion, utf8Bytes, VERSIONS };
});
