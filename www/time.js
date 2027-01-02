// time.js — 時間預言核心（純邏輯，無 DOM，可在 Node 測試）
// 效果：觀眾任意說一個時間（或生日），表演者翻開手機，
// 假鎖定畫面正好停在那個時間。輸入：助手推送 / 暗號鍵盤 / 設定預設。
// 生日模式：4 碼以 MMDD 解讀並顯示為 MM:DD（月 1–12 = 時、日 1–31 = 分）。
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.TimeCore = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];

  function isValidTime(hour, minute) {
    return Number.isInteger(hour) && Number.isInteger(minute) &&
      hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59;
  }

  // 生日顯示恆合法：月 1–12 當時、日 1–31 當分（2/31 也顯示 2:31，不查該月天數）
  function isValidBirthday(month, day) {
    return Number.isInteger(month) && Number.isInteger(day) &&
      month >= 1 && month <= 12 && day >= 1 && day <= 31;
  }

  // 解析時間輸入：'0742' / '7:42' / '19:05' / {hour, minute} / {time:'0742'}
  // 回傳 { hour, minute }（24 小時制）或 null（24:00、7:60 等非法一律 null）
  function parseTime(input) {
    if (input && typeof input === 'object') {
      if (input.time != null) return parseTime(input.time);
      const h = Number(input.hour), m = Number(input.minute);
      return isValidTime(h, m) ? { hour: h, minute: m } : null;
    }
    const s = String(input == null ? '' : input).trim();
    let m = /^(\d{2})(\d{2})$/.exec(s);
    if (!m) m = /^(\d{1,2}):(\d{2})$/.exec(s);
    if (!m) return null;
    const hour = Number(m[1]), minute = Number(m[2]);
    return isValidTime(hour, minute) ? { hour, minute } : null;
  }

  // 解析生日輸入：'1221' / '12/21' / {month, day} / {birthday:'1221'}
  // 回傳 { month, day, hour: month, minute: day } 或 null
  function parseBirthdayTime(input) {
    if (input && typeof input === 'object') {
      if (input.birthday != null) return parseBirthdayTime(input.birthday);
      const month = Number(input.month), day = Number(input.day);
      return isValidBirthday(month, day) ? { month, day, hour: month, minute: day } : null;
    }
    const s = String(input == null ? '' : input).trim();
    let m = /^(\d{2})(\d{2})$/.exec(s);
    if (!m) m = /^(\d{1,2})[\/\-月](\d{1,2})日?$/.exec(s);
    if (!m) return null;
    const month = Number(m[1]), day = Number(m[2]);
    return isValidBirthday(month, day) ? { month, day, hour: month, minute: day } : null;
  }

  // 12 小時制顯示（無前導零）：0→12、12→12、13→1、23→11；分鐘補兩位
  function format12(hour24, minute) {
    const h = Number(hour24), m = Number(minute);
    if (!isValidTime(h, m)) return null;
    const h12 = h % 12 === 0 ? 12 : h % 12;
    return h12 + ':' + String(m).padStart(2, '0');
  }

  // 24 小時制顯示（設定標籤用）：07:42
  function format24(hour24, minute) {
    const h = Number(hour24), m = Number(minute);
    if (!isValidTime(h, m)) return null;
    return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
  }

  // 鎖定畫面日期行：12月21日星期一（用真實今天日期）
  function dateLine(date) {
    const d = date instanceof Date ? date : new Date(date == null ? Date.now() : date);
    if (isNaN(d.getTime())) return '';
    return (d.getMonth() + 1) + '月' + d.getDate() + '日星期' + WEEKDAYS[d.getDay()];
  }

  // 正規化 relay / 深連結目標：
  // {type:'time', hour, minute} / {type:'time', time:'0742'} /
  // {type:'time', mode:'birthday', month, day} / {type:'time', birthday:'1221'} /
  // {type:'time', mode}（無值＝只切模式、待機）
  // 回傳 { mode:'time'|'birthday', hour, minute, month?, day? } 或 { mode } 或 null
  function normalizeTarget(input) {
    if (!input || typeof input !== 'object') return null;
    const mode = input.mode === 'birthday' || input.birthday != null ? 'birthday'
      : input.mode === 'time' || input.mode == null ? 'time' : null;
    if (!mode) return null;
    if (mode === 'birthday') {
      const has = input.birthday != null || input.month != null || input.day != null;
      if (!has) return { mode: 'birthday' };
      const b = parseBirthdayTime(input);
      return b ? { mode: 'birthday', month: b.month, day: b.day, hour: b.hour, minute: b.minute } : null;
    }
    const has = input.time != null || input.hour != null || input.minute != null;
    if (!has) return { mode: 'time' };
    const t = parseTime(input);
    return t ? { mode: 'time', hour: t.hour, minute: t.minute } : null;
  }

  // 依模式解讀 4 碼輸入（暗號鍵盤用）：time→HHMM、birthday→MMDD
  function parseEntry(entry, mode) {
    const s = String(entry || '');
    if (!/^\d{4}$/.test(s)) return null;
    return mode === 'birthday' ? parseBirthdayTime(s) : parseTime(s);
  }

  function displayOf(target) {
    if (!target || target.hour == null) return null;
    return format12(target.hour, target.minute);
  }

  // 演出 session：standby（待機假鎖定畫面）→ revealed（凍結預言時間）
  function createSession(opts) {
    opts = opts || {};
    const mode = opts.mode === 'birthday' ? 'birthday' : 'time';
    const preset = normalizeTarget(opts.preset && opts.preset.mode ? opts.preset : Object.assign({ mode }, opts.preset || {}));
    return {
      mode,
      preset: preset && preset.hour != null ? preset : null,
      target: null,
      entry: '',
      phase: 'standby', // standby | revealed

      setMode(m) {
        this.mode = m === 'birthday' ? 'birthday' : 'time';
        this.entry = '';
        return this.mode;
      },
      setPreset(p) {
        const n = normalizeTarget(p && p.mode ? p : Object.assign({ mode: this.mode }, p || {}));
        this.preset = n && n.hour != null ? n : null;
        return this.preset;
      },
      // 直接以目標揭曉（助手推送 / 深連結 / 設定預設）
      revealWith(target) {
        const n = normalizeTarget(target && target.mode ? target : Object.assign({ mode: this.mode }, target || {}));
        if (!n || n.hour == null) return { ok: false, reason: 'bad-target' };
        this.target = n;
        this.mode = n.mode;
        this.entry = '';
        this.phase = 'revealed';
        return { ok: true, display: displayOf(n) };
      },
      revealPreset() {
        if (!this.preset) return { ok: false, reason: 'no-preset' };
        return this.revealWith(this.preset);
      },
      // 暗號鍵盤：逐碼輸入，滿 4 碼自動判定；非法（24:60 等）清空重來
      pushDigit(d) {
        if (this.phase !== 'standby') return { ok: false, reason: 'not-standby' };
        const digit = String(d == null ? '' : d);
        if (!/^\d$/.test(digit)) return { ok: false, reason: 'bad-digit' };
        this.entry += digit;
        if (this.entry.length < 4) return { ok: true, complete: false, entry: this.entry };
        const parsed = parseEntry(this.entry, this.mode);
        this.entry = '';
        if (!parsed) return { ok: false, complete: true, reason: 'invalid' };
        const target = this.mode === 'birthday'
          ? { mode: 'birthday', month: parsed.month, day: parsed.day, hour: parsed.hour, minute: parsed.minute }
          : { mode: 'time', hour: parsed.hour, minute: parsed.minute };
        return Object.assign(this.revealWith(target), { complete: true });
      },
      backspace() {
        this.entry = this.entry.slice(0, -1);
        return this.entry;
      },
      clearEntry() {
        this.entry = '';
        return this.entry;
      },
      reset() {
        this.phase = 'standby';
        this.target = null;
        this.entry = '';
      },
      status() {
        return this.phase === 'revealed' ? 'time-revealed' : 'time-standby';
      }
    };
  }

  return {
    WEEKDAYS,
    isValidTime, isValidBirthday,
    parseTime, parseBirthdayTime, parseEntry,
    format12, format24, dateLine,
    normalizeTarget, displayOf, createSession
  };
});
