// ai.js — AI 讀心核心（純邏輯，無 DOM，可在 Node 測試）
// 原則：AI 只加料，核心揭曉由確定性機制保證；AI 逾時或失敗一律走本地備援，絕不空白。
// 照片只即時判讀、不落地儲存（KV 只存結構化結果，不存照片）。
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.AiCore = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const WEEKDAYS = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
  // [起始月日, 星座]
  const ZODIAC = [
    [1222, '摩羯座'], [1123, '射手座'], [1024, '天蠍座'], [923, '天秤座'],
    [823, '處女座'], [723, '獅子座'], [622, '巨蟹座'], [521, '雙子座'],
    [420, '金牛座'], [321, '牡羊座'], [219, '雙魚座'], [120, '水瓶座'], [101, '摩羯座']
  ];

  function validBirthday(month, day) {
    return Number.isInteger(month) && Number.isInteger(day) && month >= 1 && month <= 12 && day >= 1 && day <= 31;
  }
  function zodiacSign(month, day) {
    if (!validBirthday(month, day)) return null;
    const md = month * 100 + day;
    for (const [start, name] of ZODIAC) if (md >= start) return name;
    return '摩羯座';
  }
  function weekdayOfBirthdayThisYear(month, day, now) {
    if (!validBirthday(month, day)) return null;
    const base = now ? new Date(now) : new Date();
    const d = new Date(base.getFullYear(), month - 1, day);
    return WEEKDAYS[d.getDay()];
  }
  function daysUntilBirthday(month, day, now) {
    if (!validBirthday(month, day)) return null;
    const base = now ? new Date(now) : new Date();
    const today = new Date(base.getFullYear(), base.getMonth(), base.getDate());
    let next = new Date(base.getFullYear(), month - 1, day);
    if (next < today) next = new Date(base.getFullYear() + 1, month - 1, day);
    return Math.round((next - today) / 86400000);
  }
  function lifeNumber(month, day) {
    if (!validBirthday(month, day)) return null;
    let sum = String(month).padStart(2, '0').split('').concat(String(day).padStart(2, '0').split(''))
      .reduce((a, c) => a + Number(c), 0);
    while (sum > 9) sum = String(sum).split('').reduce((a, c) => a + Number(c), 0);
    return sum;
  }
  function birthdayFacts(month, day, now) {
    if (!validBirthday(month, day)) return null;
    return {
      month, day,
      zodiac: zodiacSign(month, day),
      weekday: weekdayOfBirthdayThisYear(month, day, now),
      daysUntil: daysUntilBirthday(month, day, now),
      lifeNumber: lifeNumber(month, day)
    };
  }
  // 本地備援文案（AI 失敗時使用；只用確定性事實）
  function templateCopy(facts) {
    if (!facts) return '';
    const lines = [
      '你是' + facts.zodiac + '，今年的生日落在' + facts.weekday + '。',
      facts.daysUntil === 0 ? '而且就是今天——生日快樂。' : '距離下一次生日還有 ' + facts.daysUntil + ' 天。',
      '你的生命靈數是 ' + facts.lifeNumber + '，這是屬於你的幸運數字。'
    ];
    return lines.join('');
  }

  // 照片判讀結果清洗（Worker 回傳後再驗一次才顯示）
  function cleanText(v, limit) {
    return String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, limit || 80);
  }
  function sanitizePhotoResult(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const people = Number(raw.people);
    const objects = Array.isArray(raw.objects) ? raw.objects.map(o => cleanText(o, 24)).filter(Boolean).slice(0, 6) : [];
    const colors = Array.isArray(raw.colors) ? raw.colors.map(o => cleanText(o, 16)).filter(Boolean).slice(0, 5) : [];
    const result = {
      people: Number.isFinite(people) ? Math.max(0, Math.min(50, Math.round(people))) : null,
      scene: cleanText(raw.scene, 40),
      objects,
      colors,
      mood: cleanText(raw.mood, 40),
      summary: cleanText(raw.summary, 120)
    };
    if (!result.summary && !result.scene && !objects.length) return null;
    return result;
  }
  // AI 失敗備援：通用判讀（表演者照著念也成立，不空白）
  function fallbackPhotoReading() {
    return {
      fallback: true,
      lines: [
        '這張照片對你有特別的意義，不是隨手拍的。',
        '照片裡的氣氛是放鬆的，那一刻你心情不錯。',
        '畫面中有一個你很在意的人或物，位置不在正中央。',
        '這張照片跟一段回憶有關，你偶爾會翻出來看。'
      ]
    };
  }
  function photoResultLines(result) {
    const r = sanitizePhotoResult(result);
    if (!r) return fallbackPhotoReading().lines;
    const lines = [];
    if (r.people != null) lines.push('照片裡有 ' + r.people + ' 個人。');
    if (r.scene) lines.push('場景是' + r.scene + '。');
    if (r.objects.length) lines.push('我看到' + r.objects.join('、') + '。');
    if (r.colors.length) lines.push('主要顏色是' + r.colors.join('、') + '。');
    if (r.mood) lines.push('整體氛圍是' + r.mood + '。');
    if (r.summary) lines.push(r.summary);
    return lines.length ? lines : fallbackPhotoReading().lines;
  }

  function sanitizeDoodleResult(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const label = cleanText(raw.label, 20);
    if (!label) return null;
    const conf = Number(raw.confidence);
    return {
      label,
      confidence: Number.isFinite(conf) ? Math.max(0, Math.min(1, conf)) : null,
      alternatives: Array.isArray(raw.alternatives) ? raw.alternatives.map(o => cleanText(o, 20)).filter(Boolean).slice(0, 3) : []
    };
  }
  function fallbackDoodleResult() {
    return { label: '一幅塗鴉', confidence: null, alternatives: [], fallback: true };
  }

  return {
    WEEKDAYS, validBirthday, zodiacSign, weekdayOfBirthdayThisYear, daysUntilBirthday, lifeNumber,
    birthdayFacts, templateCopy,
    sanitizePhotoResult, fallbackPhotoReading, photoResultLines,
    sanitizeDoodleResult, fallbackDoodleResult
  };
});
