// number.js — 數字讀心核心（純邏輯，無 DOM，可在 Node 測試）
// CRT 機制靈感來自 MindCipher (MIT)。原作 Copyright (c) 2025 Görkem Taha Çanakcı。
// 本檔為獨立實作：觀眾依序回答數字除以 3、5、7 的餘數，
// x = (70a + 21b + 15c) mod 105，候選由 105 → 35 → 7 → 1 唯一收窄。
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.NumberCore = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const MODULI = [3, 5, 7];
  const MULTIPLIERS = [70, 21, 15];
  const MODULUS_PRODUCT = 105;
  const CANDIDATE_COUNTS = [105, 35, 7, 1];
  const DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

  function isInteger(value) {
    return Number.isInteger(Number(value)) && String(value).trim() !== '';
  }

  function solve(rems) {
    if (!Array.isArray(rems) || rems.length !== MODULI.length) return null;
    let x = 0;
    for (let i = 0; i < MODULI.length; i++) {
      const r = Number(rems[i]);
      if (!Number.isInteger(r) || r < 0 || r >= MODULI[i]) return null;
      x += MULTIPLIERS[i] * r;
    }
    return ((x % MODULUS_PRODUCT) + MODULUS_PRODUCT) % MODULUS_PRODUCT;
  }

  function remaindersFor(value) {
    const n = Number(value);
    if (!Number.isInteger(n)) return null;
    return MODULI.map(m => ((n % m) + m) % m);
  }

  function candidateCount(rems) {
    const n = Array.isArray(rems) ? Math.min(rems.length, MODULI.length) : 0;
    return CANDIDATE_COUNTS[n];
  }

  // 回傳 0..104 中符合已給餘數的候選索引；動畫用它把 105 個點收窄到 1 個。
  function candidateIndices(rems) {
    const given = Array.isArray(rems) ? rems.slice(0, MODULI.length) : [];
    const out = [];
    for (let n = 0; n < MODULUS_PRODUCT; n++) {
      let ok = true;
      for (let i = 0; i < given.length; i++) {
        if (n % MODULI[i] !== Number(given[i])) { ok = false; break; }
      }
      if (ok) out.push(n);
    }
    return out;
  }

  function validBirthday(month, day) {
    const m = Number(month), d = Number(day);
    return Number.isInteger(m) && Number.isInteger(d) && m >= 1 && m <= 12 && d >= 1 && d <= DAYS_IN_MONTH[m - 1];
  }

  function parseBirthday(input) {
    if (input && typeof input === 'object') {
      const month = Number(input.month), day = Number(input.day);
      return validBirthday(month, day) ? { month, day } : null;
    }
    const s = String(input || '').trim();
    let m = /^(\d{1,2})[\/\-月](\d{1,2})日?$/.exec(s);
    if (!m && /^\d{4}$/.test(s)) m = [s, s.slice(0, 2), s.slice(2, 4)];
    if (!m && /^\d{3}$/.test(s)) m = [s, s.slice(0, 1), s.slice(1, 3)];
    if (!m) return null;
    const month = Number(m[1]), day = Number(m[2]);
    return validBirthday(month, day) ? { month, day } : null;
  }

  function normalizeTarget(input) {
    if (!input || typeof input !== 'object') return null;
    if (input.mode === 'birthday' || input.type === 'birthday') {
      const b = parseBirthday(input.birthday != null ? input.birthday : input);
      return b ? { mode: 'birthday', month: b.month, day: b.day } : null;
    }
    if (input.mode && input.mode !== 'number') return null;
    const value = Number(input.value != null ? input.value : input.number);
    if (!Number.isInteger(value) || value < 1 || value > 100) return null;
    return { mode: 'number', value };
  }

  function segmentsFor(mode) {
    return mode === 'birthday'
      ? [
          { key: 'month', label: '月份', prompt: '先想你的生日月份', min: 1, max: 12 },
          { key: 'day', label: '日期', prompt: '接著想你的生日日期', min: 1, max: 31 }
        ]
      : [{ key: 'number', label: '數字', prompt: '心裡想一個 1 到 100 的數字', min: 1, max: 100 }];
  }

  function createSession(opts) {
    opts = opts || {};
    const mode = opts.mode === 'birthday' ? 'birthday' : 'number';
    const forced = normalizeTarget(opts.forced && opts.forced.mode ? opts.forced : Object.assign({ mode }, opts.forced || {}));
    const segments = segmentsFor(mode);

    return {
      mode,
      forced: forced && forced.mode === mode ? forced : null,
      segments,
      segmentIndex: 0,
      step: 0,
      remsBySegment: segments.map(() => []),
      phase: 'intro', // intro | playing | reading | revealed

      currentSegment() { return this.segments[this.segmentIndex]; },
      currentModulus() { return MODULI[this.step]; },
      currentRems() { return this.remsBySegment[this.segmentIndex].slice(); },
      totalSteps() { return this.segments.length * MODULI.length; },
      completedSteps() { return this.segmentIndex * MODULI.length + this.currentRems().length; },
      candidateCount() { return candidateCount(this.currentRems()); },

      solvedSegment(index) {
        const rems = this.remsBySegment[index];
        return rems.length === MODULI.length ? solve(rems) : null;
      },

      forcedSegmentValue(index) {
        if (!this.forced) return null;
        if (this.mode === 'number') return this.forced.value;
        return index === 0 ? this.forced.month : this.forced.day;
      },

      // 揭曉動畫用的候選：force 時依強制答案的餘數收窄，否則依觀眾實際點選收窄。
      revealCandidateIndices(stage) {
        const upto = Math.max(0, Math.min(MODULI.length, Number(stage) || 0));
        const forcedValue = this.forcedSegmentValue(this.segmentIndex);
        const rems = forcedValue == null
          ? this.currentRems().slice(0, upto)
          : remaindersFor(forcedValue).slice(0, upto);
        return candidateIndices(rems);
      },

      result() {
        const solved = this.segments.map((_, i) => this.solvedSegment(i));
        if (solved.some(v => v == null)) return null;
        if (this.mode === 'birthday') {
          const honest = { mode: 'birthday', month: solved[0], day: solved[1] };
          const final = this.forced ? { mode: 'birthday', month: this.forced.month, day: this.forced.day } : honest;
          return Object.assign(final, {
            honest,
            forced: !!this.forced,
            text: final.month + '月' + final.day + '日',
            code: String(final.month).padStart(2, '0') + String(final.day).padStart(2, '0')
          });
        }
        const honest = { mode: 'number', value: solved[0] };
        const final = this.forced ? { mode: 'number', value: this.forced.value } : honest;
        return Object.assign(final, { honest, forced: !!this.forced, text: String(final.value) });
      },

      start() {
        this.phase = 'playing';
        this.segmentIndex = 0;
        this.step = 0;
        this.remsBySegment = this.segments.map(() => []);
        return true;
      },

      pick(rem) {
        if (this.phase === 'intro') this.start();
        if (this.phase !== 'playing') return { ok: false, reason: 'not-playing' };
        const d = this.currentModulus();
        const r = Number(rem);
        if (!Number.isInteger(r) || r < 0 || r >= d) return { ok: false, reason: 'bad-remainder' };

        const rems = this.remsBySegment[this.segmentIndex].slice(0, this.step);
        rems[this.step] = r;
        this.remsBySegment[this.segmentIndex] = rems;

        if (this.step < MODULI.length - 1) {
          this.step++;
          return { ok: true, segmentComplete: false, candidateCount: this.candidateCount() };
        }

        const solved = this.solvedSegment(this.segmentIndex);
        if (this.segmentIndex < this.segments.length - 1) {
          this.segmentIndex++;
          this.step = 0;
          return { ok: true, segmentComplete: true, solved, candidateCount: this.candidateCount() };
        }

        this.phase = 'reading';
        return { ok: true, segmentComplete: true, solved, candidateCount: 1, result: this.result() };
      },

      finishReading() {
        if (this.phase !== 'reading') return false;
        this.phase = 'revealed';
        return true;
      },

      back() {
        if (this.phase === 'reading' || this.phase === 'revealed') {
          this.phase = 'playing';
          this.step = MODULI.length - 1;
          this.remsBySegment[this.segmentIndex] = this.currentRems().slice(0, this.step);
          return true;
        }
        if (this.phase !== 'playing') return false;
        if (this.step > 0) {
          this.step--;
          this.remsBySegment[this.segmentIndex] = this.currentRems().slice(0, this.step);
          return true;
        }
        if (this.segmentIndex > 0) {
          this.segmentIndex--;
          this.step = MODULI.length - 1;
          this.remsBySegment[this.segmentIndex] = this.currentRems().slice(0, this.step);
          return true;
        }
        this.phase = 'intro';
        this.remsBySegment = this.segments.map(() => []);
        return true;
      },

      reset() {
        this.phase = 'intro';
        this.segmentIndex = 0;
        this.step = 0;
        this.remsBySegment = this.segments.map(() => []);
      },

      status() {
        if (this.phase === 'intro') return 'number-intro';
        if (this.phase === 'reading') return 'number-reading';
        if (this.phase === 'revealed') return 'number-revealed';
        return 'number-playing';
      }
    };
  }

  return {
    MODULI, MULTIPLIERS, MODULUS_PRODUCT, CANDIDATE_COUNTS,
    solve, remaindersFor, candidateCount, candidateIndices,
    validBirthday, parseBirthday, normalizeTarget, segmentsFor, createSession
  };
});
