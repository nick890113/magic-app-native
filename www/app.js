// app.js — 塗鴉變形 PWA 主程式
// 模式：performer（預設，備忘錄畫布）/ assist（助手遠端控制）/ spectator（觀眾手機同步）
// Relay：Cloudflare Worker /api/session|push|pull（KV），每 800ms poll。
(function () {
  'use strict';
  const M = window.Morph;
  const N = 900;
  const $ = id => document.getElementById(id);
  const canvas = $('stage'), ctx = canvas.getContext('2d');
  const settingsEl = $('settings');

  const SUITS = [['hearts', '♥'], ['diamonds', '♦'], ['clubs', '♣'], ['spades', '♠']];
  const SUIT_NAMES = { hearts: '紅心', diamonds: '方塊', clubs: '梅花', spades: '黑桃' };
  const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
  const THRESHOLDS = { light: 18, normal: 26, hard: 36 };
  const CUSTOM_LIMIT = 100;

  // ---------- URL 參數 / 模式 ----------
  const params = new URLSearchParams(location.search);
  function normalizeRelayCode(v) {
    const s = String(v == null ? '' : v).toUpperCase().replace(/[^0-9A-Z]/g, '');
    return /^[0-9A-Z]{6}$/.test(s) ? s : null;
  }
  const GUEST_CODE = normalizeRelayCode(params.get('guest'));
  // 觀眾入口網域（g.guanxing.workers.dev 與未來短網域）的根目錄直接是觀眾模式；
  // 表演者只用 doodle-morph 網域與本機測試網址開 App。
  const PERFORMER_HOSTS = ['doodle-morph.guanxing.workers.dev', 'localhost', '127.0.0.1', ''];
  const GUEST_AUTO = !GUEST_CODE && (location.pathname === '/g' || params.get('guest') === 'auto' || !PERFORMER_HOSTS.includes(location.hostname));
  const MODE = (GUEST_CODE || GUEST_AUTO) ? 'guest' : ['assist', 'spectator'].includes(params.get('mode')) ? params.get('mode') : 'performer';
  const IS_PERFORMER = MODE === 'performer';
  const IS_ASSIST = MODE === 'assist';
  const IS_SPECTATOR = MODE === 'spectator';
  const IS_GUEST = MODE === 'guest';

  const defaults = {
    suit: 'hearts', rank: 'Q',
    b2Enabled: false, b2Suit: 'spades', b2Rank: 'K',
    speedMs: 3600, sensitivity: 'normal',
    cornerFallback: true, edgeInput: true,
    pinEnabled: false, pin: '',
    resetMode: 'keep', targetType: 'card', textTarget: '', customId: '', haptic: 10, penWidth: 14,
    customs: [],
    magic: 'doodle',            // doodle | number | time | flip | guest | cards
    numberMode: 'number',       // number（1–100）| birthday（月、日兩段 CRT）| pin（多人 PIN 群體流程）
    pinPeople: 4,               // 多人 PIN 人數 2–6
    pinOffset: false,           // 多人 PIN 偏移法（公開調整、真知道順序）
    numberForced: null,         // 助手/深連結強制數字 1–100；null = 誠實 CRT
    birthdayForced: null,       // {month, day}；null = 誠實 CRT
    flipPresetWord: 'MAGIC',    // 翻轉預言預設單字（雙擊上半部顯示）
    flipMode: 'name',           // name（名字模式）| reverse（反向選字）
    flipChain: true,            // 翻轉後顯示時間開關（翻出合法時間時畫面內揭曉）
    guestExperience: 'think',  // 心電感應觀眾體驗
    guestRevealMode: 'oral',    // 搜尋揭曉：oral（口頭說出）| page（預言出現在觀眾頁面）
    guestConvincer: true,       // 先失敗一次：page 揭曉時第一次搜尋不揭曉，第二次才出現預言（預設開）
    guestPulse: true,
    fakeNotif: true, fakeNotifDelay: 0, perfMode: false, // 假通知偷看開關/延遲秒           // 編碼提示：電影點選以兩段脈衝編碼排名（震動＋嗶聲，預設開）
    guestTrendingText: '',      // 電影清單（一行一部；空 = 用預設 50 部）
    guestTrendingProphecy: '',  // 電影讀心預言模板（{詞} 佔位；空 = 預設「你會選『{詞}』」）
    guestThinkCategory: 'song', // 想任何東西類別 song|card|name|place|custom
    guestThinkText: '',         // 想任何東西自訂清單（一行一個；空 = 類別預設）
    guestThinkProphecy: '',     // 想任何東西預言模板（{詞} 佔位）
    guestAlbumCard: '',         // 數字相冊目標牌（例如 紅心7）
    guestStopwatchTarget: 9,    // 秒表目標毫秒尾數 0–99
    guestLockOffset: 5,         // 假鎖定畫面慢幾分鐘 1–10
    guestGroupForce: '紅心K',   // 團體預言強迫牌
    guestVoiceMode: false,      // 搜尋預言語音模式
    guestMailStyle: 'clock',    // email 預言款式 clock|calc|selfie|box（自訂圖已移除，舊存檔遷移預言箱）
    guestMailBoxTpl: 'paper',   // 預言箱模板 paper（紙條清單）| board（黑板清單）
    guestMailBoxItems: [        // 預言箱項目（標籤可改、值可填）
      { label: '生日', value: '' }, { label: '星座', value: '' }, { label: '撲克牌', value: '' },
    ],
    chargeEffect: 'up',         // 充電幻象效果 up|down|super|target
    chargeStart: 20,            // 充電幻象起始電量 0–100
    chargeTarget: 88,           // 充電幻象指定數字 0–100
    chargeGoalMode: 'real',     // 充電目標 real|100|custom
    chargeSpeed: 2,             // 充電幻象速度 %/秒 1|2|5|10
    chargeWall: 0,              // 充電幻象桌布 0–3
    chargeStyle: 'lock',        // 充電幻象款式 lock|magsafe
    timenowOffset: 0, tnTrigger: 'volume', // 當下時刻觸發 volume|tap           // 當下時刻時間偏移分鐘 -30..30
    timenow12h: false,          // 當下時刻 12 小時制
    apItems: { card: true, birthday: true, food: true, color: true, custom: false }, // AI 電話答案項目
    apName: '小美', apVoice: 'female', apCustomLabel: '', apCustomText: '', // AI 電話對方/聲音/自訂
    dragOut: false,             // 螢幕取物：揭曉圖案可一指拖出螢幕消失
    guestProphecyText: '',      // 心電感應預言文字（頁面揭曉用）
    guestProphecyImage: '',     // 心電感應預言圖片網址（選填）
    aiBirthdayCopy: true,       // AI 讀心：生日個人化揭曉文案開關
    people: [],                 // 自訂人物 {id, name, emoji, photo?}
    wallPersonId: '',           // 臉牆目標人物 id
    wallZoneForce: false,       // 三區點擊 force（預設關）
    faceMode: 'photo',          // 臉牆外觀：photo（AI 臉包）| emoji
    zoneFaces: ['celeb:周杰倫', 'celeb:蔡依林', 'celeb:劉德華'],
    zoneCards: ['AS', 'KH', 'QD']
  };
  const PEOPLE_LIMIT = 30;
  const MAGICS = ['doodle', 'guest', 'mail', 'charge', 'timenow', 'aiphone']; // 數字讀心/AI 讀心/牌牆入口已移除，舊存檔/深連結回塗鴉變形
  const NC = window.NumberCore || null;
  const FC = window.FlipCore || null;
  const GC = window.GuestCore || null;
  const QRC = window.QrCore || null;
  const AC = window.AiCore || null;
  const CP = window.CelebPack || null;
  const BUILTIN_PEOPLE = (CP && CP.CELEBS && CP.CELEBS.length)
    ? CP.CELEBS.map(c => ({ id: c.id, name: c.name, emoji: c.emoji || '🌟', builtin: true, celeb: true }))
    : [
    ['👸', '公主'], ['🤴', '王子'], ['🦸‍♀️', '女超人'], ['🦸‍♂️', '男超人'],
    ['🧙‍♂️', '巫師'], ['🧙‍♀️', '女巫'], ['🎅', '聖誕老人'], ['🤶', '聖誕婆婆'],
    ['🧛‍♂️', '吸血鬼'], ['🧛‍♀️', '女吸血鬼'], ['🕵️‍♂️', '偵探'], ['🕵️‍♀️', '女偵探'],
    ['👩‍🚀', '女太空人'], ['👨‍🚀', '太空人'], ['👩‍🎤', '女歌手'], ['👨‍🎤', '歌手'],
    ['🧟‍♂️', '殭屍'], ['🧞‍♂️', '精靈'], ['🧚‍♀️', '仙女'], ['👰‍♀️', '新娘'],
    ['🤵‍♂️', '新郎'], ['🥷', '忍者'], ['👩‍✈️', '機長'], ['🧑‍🍳', '廚師']
  ].map(([emoji, name]) => ({ id: 'builtin:' + name, name, emoji, builtin: true }));
  const STRANGER_GLYPHS = (() => {
    const base = ['🧑', '👨', '👩', '👱', '🧔', '👴', '👵', '🧓', '👦', '👧'];
    const tones = ['', '🏻', '🏼', '🏽', '🏾', '🏿'];
    const out = [];
    base.forEach(b => tones.forEach(t => out.push(b + t)));
    return out;
  })();
  const SUIT_CODES = { hearts: 'H', diamonds: 'D', clubs: 'C', spades: 'S' };
  let S = load();
  function load() {
    let out;
    try { out = Object.assign({}, defaults, JSON.parse(localStorage.getItem('doodle-morph-settings') || '{}')); }
    catch (e) { out = Object.assign({}, defaults); }
    // 名人包遷移：舊版虛構角色 id（builtin:*）已不存在 → 目標與三區回到名人預設
    const ids = new Set(BUILTIN_PEOPLE.concat(out.people || []).map(x => x.id));
    if (out.wallPersonId && !ids.has(out.wallPersonId)) out.wallPersonId = '';
    out.zoneFaces = (out.zoneFaces || []).map((z, i) => ids.has(z) ? z : defaults.zoneFaces[i]);
    if (out.magic === 'faces' || out.magic === 'time' || out.magic === 'flip') out.magic = 'doodle'; // 臉牆、時間預言、翻轉預言已移除
    if (!MAGICS.includes(out.magic)) out.magic = 'doodle';
    out.numberMode = ['birthday', 'pin'].includes(out.numberMode) ? out.numberMode : 'number';
    out.pinPeople = GC ? GC.normalizePinPeople(out.pinPeople) : 4;
    out.pinOffset = out.pinOffset === true;
    const nf = Number(out.numberForced);
    out.numberForced = Number.isInteger(nf) && nf >= 1 && nf <= 100 ? nf : null;
    out.birthdayForced = NC ? NC.parseBirthday(out.birthdayForced) : null;
    out.flipPresetWord = (FC && FC.normalizeWord(out.flipPresetWord)) || 'MAGIC';
    out.flipMode = out.flipMode === 'reverse' ? 'reverse' : 'name';
    out.flipChain = out.flipChain !== false;
    out.guestExperience = GC ? GC.normalizeExperience(out.guestExperience) : 'think';
    if (['mail','photo','album','memory','stopwatch','group'].includes(out.guestExperience)) out.guestExperience = 'think'; // v50 已刪效果回搜尋預言 // email 預言已拉到主畫面獨立卡
    out.guestRevealMode = GC ? GC.normalizeRevealMode(out.guestRevealMode) : 'oral';
    out.guestConvincer = out.guestConvincer !== false;
    out.guestPulse = out.guestPulse !== false;
    out.guestTrendingText = String(out.guestTrendingText || '').slice(0, 2000);
    // 電影讀心遷移（2026-12-23）：舊版熱搜預設清單存檔 → 清空改用預設 50 部電影
    if (GC && out.guestTrendingText) {
      const oldWords = ['今日天氣','地震','台積電股價','演唱會門票','夜市美食','捷運路線圖','電影時刻表','咖啡廳推薦','旅遊景點','油價','匯率','熱門手遊'];
      const saved = GC.parseTrendingList(out.guestTrendingText);
      if (saved.length && saved.every(w => oldWords.includes(w))) out.guestTrendingText = '';
    }
    out.guestTrendingProphecy = String(out.guestTrendingProphecy || '').slice(0, 160);
    out.guestThinkCategory = GC ? GC.normalizeThinkCategory(out.guestThinkCategory) : 'song';
    out.guestThinkText = String(out.guestThinkText || '').slice(0, 2000);
    // v52 遷移：舊自訂殘留 1-5 清掉，不再蓋掉類別預設
    if (GC) { const tl = GC.parseThinkList(out.guestThinkText); if (tl.join(',') === '1,2,3,4,5' || out.guestThinkText.trim() === '12345') out.guestThinkText = ''; }
    out.guestThinkProphecy = String(out.guestThinkProphecy || '').slice(0, 160);
    // v46 遷移：舊搜尋預言的撲克牌模板殘留（你會選擇方塊10 等）重置為預設
    if (/^你會選擇(黑桃|紅心|方塊|梅花)(A|K|Q|J|10|[2-9])$/.test(out.guestThinkProphecy.trim())) out.guestThinkProphecy = '';
    out.guestAlbumCard = String(out.guestAlbumCard || '').slice(0, 20);
    out.guestStopwatchTarget = Number.isInteger(out.guestStopwatchTarget) && out.guestStopwatchTarget >= 0 && out.guestStopwatchTarget <= 99 ? out.guestStopwatchTarget : 9;
    out.guestLockOffset = Number.isInteger(out.guestLockOffset) && out.guestLockOffset >= 1 && out.guestLockOffset <= 60 ? out.guestLockOffset : 5;
    out.timeMode = out.timeMode === 'fast' ? 'fast' : 'rewind';
    out.guestGroupForce = String(out.guestGroupForce || '紅心K').slice(0, 20);
    out.guestVoiceMode = out.guestVoiceMode === true;
    if (out.guestMailStyle === 'custom') out.guestMailStyle = 'box'; // 自訂圖移除，舊存檔遷移預言箱
    out.guestMailBoxTpl = 'paper'; // v50 黑板清單移除，舊存檔自動轉紙條
    out.guestMailBoxItems = (Array.isArray(out.guestMailBoxItems) && out.guestMailBoxItems.length
      ? out.guestMailBoxItems : defaults.guestMailBoxItems)
      .slice(0, 8).map(it => ({ label: String((it && it.label) || '').slice(0, 20), value: String((it && it.value) || '').slice(0, 40) }));
    out.chargeGoalMode = ['real', '100', 'custom'].includes(out.chargeGoalMode) ? out.chargeGoalMode : (out.chargeEffect === 'target' ? 'custom' : 'real');
    out.chargeEffect = ['up', 'super'].includes(out.chargeEffect) ? out.chargeEffect : 'up';
    out.chargeStart = Number.isInteger(out.chargeStart) && out.chargeStart >= 0 && out.chargeStart <= 100 ? out.chargeStart : 20;
    out.chargeTarget = Number.isInteger(out.chargeTarget) && out.chargeTarget >= 0 && out.chargeTarget <= 100 ? out.chargeTarget : 88;
    out.chargeSpeed = [1, 2, 5, 10].includes(out.chargeSpeed) ? out.chargeSpeed : 2;
    out.chargeWall = Number.isInteger(out.chargeWall) && out.chargeWall >= 0 && out.chargeWall <= 3 ? out.chargeWall : 0;
    out.chargeStyle = ['lock', 'magsafe'].includes(out.chargeStyle) ? out.chargeStyle : 'lock';
    out.timenowOffset = Number.isInteger(out.timenowOffset) ? Math.max(-30, Math.min(30, out.timenowOffset)) : 0;
    out.timenow12h = out.timenow12h === true;
    out.dragOut = out.dragOut === true;
    out.guestProphecyText = String(out.guestProphecyText || '').slice(0, 160);
    out.guestProphecyImage = /^https:\/\//i.test(String(out.guestProphecyImage || '')) ? String(out.guestProphecyImage).slice(0, 500) : '';
    out.aiBirthdayCopy = out.aiBirthdayCopy !== false;
    return out;
  }
  function save() { try { localStorage.setItem('doodle-morph-settings', JSON.stringify(S)); } catch (e) {} }

  // 深連結：?card=7H / ?text=生日快樂 直接設定目標
  function parseCardCode(card) {
    const m = /^([A2-9]|10|J|Q|K)([HDCS])$/i.exec(String(card || '').trim());
    if (!m) return null;
    const suit = { H: 'hearts', D: 'diamonds', C: 'clubs', S: 'spades' }[m[2].toUpperCase()];
    return { suit, rank: m[1].toUpperCase() };
  }
  let pendingWallPreset = false; // URL/relay 預先指定目標：三區點擊不覆蓋
  let deepLinkDirect = false;    // 深連結指定魔術/目標：開啟直接進演出，不停主畫面
  let pendingFlip = null;        // 深連結 ?flip= / ?flipnum= 指定：進翻轉預言後直接顯示
  function findOrCreatePerson(name, emoji) {
    const all = BUILTIN_PEOPLE.concat(S.people);
    const found = all.find(p => p.name === name);
    if (found) return found;
    if (S.people.length >= PEOPLE_LIMIT) return BUILTIN_PEOPLE[0];
    const p = { id: 'p' + Date.now().toString(36) + Math.floor(Math.random() * 999), name, emoji: emoji || '🧑' };
    S.people.push(p);
    return p;
  }
  (function applyDeepLink() {
    const mg = params.get('magic');
    if (MAGICS.includes(mg)) { S.magic = mg; deepLinkDirect = true; }
    const numberParam = params.get('number');
    if (numberParam != null) {
      const n = Number(numberParam);
      if (Number.isInteger(n) && n >= 1 && n <= 100) {
        S.numberForced = n; S.numberMode = 'number'; S.magic = 'number'; deepLinkDirect = true;
      }
    }
    const birthdayParam = params.get('birthday');
    if (birthdayParam != null && NC) {
      const b = NC.parseBirthday(birthdayParam);
      if (b) { S.birthdayForced = b; S.numberMode = 'birthday'; S.magic = 'number'; deepLinkDirect = true; }
    }
    const c = parseCardCode(params.get('card'));
    if (c) { S.suit = c.suit; S.rank = c.rank; S.targetType = 'card'; deepLinkDirect = true; }
    const t = params.get('text');
    if (t) { S.textTarget = t; S.targetType = 'text'; deepLinkDirect = true; }
    // 翻轉預言已移除：?flip= / ?flipnum= 深連結只抹除參數、停在主畫面
    const flipParam = params.get('flip');
    const flipnumParam = params.get('flipnum');
    // 牌牆：?force=AS（指定後抹除參數）
    const force = params.get('force');
    if (force) {
      const fc = parseCardCode(force);
      if (fc) { // 牌碼（如 AS、KH）→ 牌牆目標
        deepLinkDirect = true;
        S.suit = fc.suit; S.rank = fc.rank; S.magic = 'cards'; pendingWallPreset = true;
      }
    }
    if (force || numberParam != null || birthdayParam != null || params.get('time') != null || flipParam != null || flipnumParam != null) {
      const keep = new URLSearchParams(location.search);
      ['person', 'force', 'emoji', 'number', 'birthday', 'time', 'flip', 'flipnum'].forEach(k => keep.delete(k));
      const qs = keep.toString();
      history.replaceState(null, '', location.pathname + (qs ? '?' + qs : ''));
    }
    save();
  })();

  // ---------- canvas sizing ----------
  let W = 0, H = 0, DPR = 1;
  function resize() {
    DPR = Math.min(2, window.devicePixelRatio || 1);
    W = window.innerWidth; H = window.innerHeight;
    canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
    canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    drawIdle();
    if (typeof wallActive !== 'undefined' && wallActive && wallTiles.length) {
      measureWallGeom();
      WC.layout(wallTiles, wallGeom.colCount, wallGeom.colWidth, wallGeom.gap);
      renderWallTiles();
    }
  }
  window.addEventListener('resize', resize);

  // ---------- performance state ----------
  let strokes = [];           // spectator doodle: array of point arrays (px)
  let current = null;
  let phase = 'doodle';       // doodle | morphing | revealed | returning
  let morphStart = 0, morphFrom = [], morphTo = [], targetStrokesPx = [], morphTargetType = 'card';
  let revealCount = 0;
  let settingsOpen = false;
  let homeOpen = false;       // 主畫面（魔術選擇）：performer 開啟先到這裡
  let wakeLock = null;

  async function keepAwake() {
    try { if (navigator.wakeLock) wakeLock = await navigator.wakeLock.request('screen'); } catch (e) {}
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') keepAwake(); });

  function clearCanvas() { ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, W, H); }

  function drawStrokes(list, alpha, width) {
    ctx.save();
    ctx.globalAlpha = alpha == null ? 1 : alpha;
    ctx.strokeStyle = '#1c1c1e';
    ctx.lineWidth = width || S.penWidth || 14;
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    list.forEach(s => {
      if (!s || s.length === 0) return;
      ctx.beginPath();
      ctx.moveTo(s[0].x, s[0].y);
      if (s.length === 1) ctx.lineTo(s[0].x + 0.1, s[0].y + 0.1);
      for (let i = 1; i < s.length; i++) ctx.lineTo(s[i].x, s[i].y);
      ctx.stroke();
    });
    ctx.restore();
  }

  // One renderer for every state (doodle / morph / revealed / returning):
  // points are split into pen-lift groups and each group stroked separately,
  // exactly like the morph frames, so state switches never change pixels.
  function drawPointsGrouped(pts, alpha, width) {
    if (!pts || pts.length === 0) return;
    ctx.save();
    ctx.globalAlpha = alpha == null ? 1 : alpha;
    ctx.strokeStyle = '#1c1c1e';
    ctx.lineWidth = width || S.penWidth || 14; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    let group = [];
    const flush = () => {
      if (group.length === 0) return;
      ctx.beginPath();
      ctx.moveTo(group[0].x, group[0].y);
      if (group.length === 1) ctx.lineTo(group[0].x + 0.1, group[0].y + 0.1);
      for (let i = 1; i < group.length; i++) ctx.lineTo(group[i].x, group[i].y);
      ctx.stroke();
      group = [];
    };
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      if (i > 0 && (p.breakBefore || Math.hypot(p.x - pts[i - 1].x, p.y - pts[i - 1].y) > 26)) flush();
      group.push(p);
    }
    flush();
    ctx.restore();
  }

  function drawIdle() {
    clearCanvas();
    if (phase === 'revealed') {
      if (morphTargetType === 'text') drawCleanTarget(1);
      else drawPointsGrouped(morphTo, 1, S.penWidth);
    } else {
      drawPointsGrouped(M.resampleStrokes(strokes, N), 1, S.penWidth);
    }
  }

  // ---------- target building ----------
  function currentTarget() {
    const useB2 = S.b2Enabled && (revealCount % 2 === 1);
    if (S.targetType === 'custom' && S.customId) {
      const c = S.customs.find(x => x.id === S.customId);
      if (c) return { type: 'custom', strokes: c.strokes, ar: c.ar };
    }
    if (S.targetType === 'text' && S.textTarget.trim()) return { type: 'text', text: S.textTarget.trim() };
    return { type: 'card', suit: useB2 ? S.b2Suit : S.suit, rank: useB2 ? S.b2Rank : S.rank };
  }

  function textTargetPoints(text) {
    const oc = document.createElement('canvas');
    oc.width = 600; oc.height = 300;
    const o = oc.getContext('2d');
    o.fillStyle = '#ffffff'; o.fillRect(0, 0, 600, 300);
    o.fillStyle = '#1c1c1e';
    o.font = 'bold 150px -apple-system, "PingFang TC", sans-serif';
    o.textAlign = 'center'; o.textBaseline = 'middle';
    o.fillText(text, 300, 155, 560);
    const img = o.getImageData(0, 0, 600, 300).data;
    const pts = [];
    const step = 4;
    for (let y = 0; y < 300; y += step) {
      const row = [];
      for (let x = 0; x < 600; x += step) {
        if (img[(y * 600 + x) * 4] < 120) row.push({ x, y }); // dark text pixels on white
      }
      if ((y / step) % 2 === 1) row.reverse();
      row.forEach(p => pts.push(p));
    }
    const boxW = Math.min(W, H) * 0.85, boxH = boxW * 0.5;
    const mapped = pts.map(p => ({ x: W / 2 + (p.x - 300) / 600 * boxW, y: H / 2 + (p.y - 150) / 300 * boxH }));
    const sampled = M.resamplePath(mapped, N).map((p, i, arr) => ({ x: p.x, y: p.y, breakBefore: i > 0 && Math.hypot(p.x - arr[i - 1].x, p.y - arr[i - 1].y) > 30, delay: 0.25 * (i / N) }));
    return { points: sampled, strokesPx: [], text };
  }

  function buildTarget() {
    const t = currentTarget();
    if (t.type === 'card') {
      const built = M.cardTarget(t.suit, t.rank, W, H, N);
      return { points: built.points, strokesPx: built.strokesPx, text: null };
    }
    if (t.type === 'custom') {
      const ar = t.ar || (640 / 440);
      const vw = ar * 1000, vh = 1000, sc = Math.min(W / vw, H / vh);
      const scaled = t.strokes.map(s => s.map(p => ({ x: W / 2 + (p.x - 0.5) * vw * sc, y: H / 2 + (p.y - 0.5) * vh * sc })));
      const pts = M.resampleStrokes(scaled, N);
      pts.forEach((p, i) => { p.delay = 0.25 * (i / Math.max(1, pts.length)); });
      return { points: pts, strokesPx: scaled, text: null };
    }
    return textTargetPoints(t.text);
  }

  // ---------- morph ----------
  function startMorph(toReveal) {
    if (phase === 'morphing' || phase === 'returning') return;
    if (toReveal) {
      if (strokes.length === 0) return;
      const built = buildTarget();
      morphTo = built.points; targetStrokesPx = built.strokesPx;
      morphTargetType = currentTarget().type;
      morphFrom = M.resampleStrokes(strokes, morphTo.length || N);
      phase = 'morphing';
    } else {
      if (phase !== 'revealed') return;
      morphFrom = morphTo;
      morphTo = M.resampleStrokes(strokes, morphFrom.length || N);
      phase = 'returning';
    }
    morphStart = performance.now();
    requestAnimationFrame(frame);
  }

  function drawCleanTarget(alpha) {
    const t = currentTarget();
    if (t.type === 'text') {
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = '#1c1c1e';
      let fs = Math.round(Math.min(W, H) * 0.24);
      ctx.font = 'bold ' + fs + 'px -apple-system, "PingFang TC", sans-serif';
      const tw = ctx.measureText(t.text).width;
      if (tw > W * 0.85) { fs = Math.floor(fs * (W * 0.85) / tw); ctx.font = 'bold ' + fs + 'px -apple-system, "PingFang TC", sans-serif'; }
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(t.text, W / 2, H * 0.47);
      ctx.restore();
      return;
    }
    drawStrokes(targetStrokesPx, alpha, S.penWidth);
  }

  function frame(now) {
    const t = Math.min(1, (now - morphStart) / S.speedMs);
    const pts = M.morphFrame(morphFrom, morphTo, t, now);
    clearCanvas();
    const ss = x => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };
    if (morphTargetType === 'text') {
      // Text only: morph points converge inside the glyphs, thin down to a
      // glyph-filling texture, the clean text fades in underneath, then the
      // points fade out on top of the now-opaque text. Ink coverage stays
      // at glyph level throughout — no brightness dip, no snap.
      const r = phase === 'morphing' ? t : 1 - t; // reveal amount 0..1
      const cleanA = ss((r - 0.85) / 0.1);
      const morphA = 1 - ss((r - 0.93) / 0.07);
      const w = (S.penWidth || 14) + (3.5 - (S.penWidth || 14)) * ss((r - 0.75) / 0.2);
      if (cleanA > 0) drawCleanTarget(cleanA);
      if (morphA > 0) drawPointsGrouped(pts, morphA, w);
    } else {
      // Card / custom: no crossfade and no second renderer. The morph points
      // themselves become the revealed drawing (drawIdle draws morphTo with
      // this same function), so the final frame and the revealed state are
      // the same pixels.
      drawPointsGrouped(pts, 1, S.penWidth);
    }
    if (t < 1) { requestAnimationFrame(frame); return; }
    if (phase === 'morphing') { phase = 'revealed'; revealCount++; drawIdle(); }
    else { phase = 'doodle'; drawIdle(); }
    relayPushState();
  }

  function toggleMorph() {
    if (settingsOpen) { closeSettings(); return; }
    if (homeOpen) return; // 主畫面不觸發變形
    if (phase === 'doodle') startMorph(true);
    else if (phase === 'revealed') startMorph(false);
  }

  function applyTrigger(action) {
    if (homeOpen) return; // 主畫面不接受演出觸發（助手先推送目標會離開主畫面）
    if (action === 'numberreset') { if (numberActive) resetNumber(); return; }
    if (numberActive) {
      if (action === 'reset') resetNumber();
      return; // 數字讀心進行中不接受塗鴉/牆觸發，避免誤觸其他魔術
    }
    if (guestActive) return; // 心電感應進行中不接受塗鴉/牆觸發
    if (action === 'reveal') startMorph(true);
    else if (action === 'return') startMorph(false);
    else if (action === 'toggle') toggleMorph();
    else if (action === 'reset') resetDoodle();
    else if (action === 'wallswap') tryWallSwap('relay');
    else if (action === 'wallreset') { if (wallActive) resetWall(); }
  }

  // ---------- pointer handling ----------
  const pointers = new Map();
  let twoFinger = null;
  let cornerTimer = null;
  let lastStrokeStartedAt = 0;

  function pos(e) { return { x: e.clientX, y: e.clientY }; }

  canvas.addEventListener('pointerdown', e => {
    if (settingsOpen || homeOpen || IS_ASSIST) return;
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, pos(e));
    if (pointers.size === 1) {
      lastStrokeStartedAt = performance.now();
      if (phase === 'doodle') { current = [pos(e)]; strokes.push(current); }
      const p = pos(e);
      if (IS_PERFORMER) {
        if (p.x < 90 && p.y > H - 90 && (S.cornerFallback && !shakeReady || S.cornerAlways)) {
          cornerTimer = setTimeout(() => { toggleMorph(); buzz(); }, 600);
        }
        if (S.edgeInput && phase !== 'morphing') {
          if (p.y < 120 && p.x > W - 70) cycleSuit();
          else if (p.y < 120 && p.x < 70) cycleRank();
        }
      }
    } else if (pointers.size === 2) {
      const pts = Array.from(pointers.values());
      twoFinger = {
        startY: (pts[0].y + pts[1].y) / 2,
        secondDownAt: performance.now(),
        strokeCountAtSecond: strokes.length,
        lastStrokeAge: performance.now() - lastStrokeStartedAt
      };
      if (cornerTimer) { clearTimeout(cornerTimer); cornerTimer = null; }
    } else if (pointers.size === 3) {
      if (IS_PERFORMER) resetDoodle();
    }
  });

  canvas.addEventListener('pointermove', e => {
    if (settingsOpen || homeOpen || IS_ASSIST || !pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, pos(e));
    if (twoFinger && pointers.size >= 2) {
      const pts = Array.from(pointers.values());
      const cy = (pts[0].y + pts[1].y) / 2;
      const elapsed = performance.now() - twoFinger.secondDownAt;
      const dy = cy - twoFinger.startY;
      if (IS_PERFORMER && elapsed < 1500 && (dy > 50 || dy < -50)) {
        if (twoFinger.lastStrokeAge < 1500 && strokes.length >= twoFinger.strokeCountAtSecond && current) {
          strokes = strokes.slice(0, Math.max(0, twoFinger.strokeCountAtSecond - 1));
          current = null;
        }
        twoFinger = null;
        if (dy > 50) openSettings();          // 雙指下滑：進設定
        else showTargetPreview();             // 雙指上滑：目標快速預覽
        return;
      }
      return; // two fingers down: don't draw
    }
    if (current && phase === 'doodle' && pointers.size === 1) {
      current.push(pos(e));
      drawIdle();
      relayPushStrokesThrottled();
    }
  });

  function endPointer(e) {
    pointers.delete(e.pointerId);
    if (pointers.size < 2) twoFinger = null;
    if (pointers.size === 0) { current = null; relayPushStrokes(); }
    if (cornerTimer) { clearTimeout(cornerTimer); cornerTimer = null; }
  }
  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', endPointer);

  function resetDoodle() {
    strokes = []; current = null; phase = 'doodle';
    if (IS_PERFORMER && S.resetMode === 'random') {
      S.suit = SUITS[Math.floor(Math.random() * 4)][0];
      S.rank = RANKS[Math.floor(Math.random() * 13)];
      save(); syncSettingsUI(); relayPushTarget();
    }
    drawIdle();
    relayPushStrokes(); relayPushState();
  }

  function cycleSuit() {
    const i = SUITS.findIndex(s => s[0] === S.suit);
    S.suit = SUITS[(i + 1) % 4][0]; S.targetType = 'card'; save(); syncSettingsUI(); buzz(); relayPushTarget();
  }
  function cycleRank() {
    const i = RANKS.indexOf(S.rank);
    S.rank = RANKS[(i + 1) % 13]; S.targetType = 'card'; save(); syncSettingsUI(); buzz(); relayPushTarget();
  }
  function buzz() { try { if (navigator.vibrate && S.haptic > 0) navigator.vibrate(5 + S.haptic * 3); } catch (e) {} }

  // ---------- 金色箭頭 + 目標預覽 ----------
  let goldTimer = null;
  function flashGoldArrow() {
    if (!IS_PERFORMER) return;
    const el = $('goldArrow');
    el.classList.add('show');
    clearTimeout(goldTimer);
    goldTimer = setTimeout(() => el.classList.remove('show'), 2000);
  }

  let previewTimer = null;
  function showTargetPreview() {
    const t = currentTarget();
    const pc = $('targetPreviewCanvas'), pctx = pc.getContext('2d');
    pctx.clearRect(0, 0, pc.width, pc.height);
    pctx.strokeStyle = '#1c1c1e'; pctx.lineWidth = 5; pctx.lineCap = 'round'; pctx.lineJoin = 'round';
    if (t.type === 'card') {
      const built = M.cardTarget(t.suit, t.rank, pc.width, pc.height, 300);
      built.strokesPx.forEach(s => {
        pctx.beginPath();
        s.forEach((p, i) => i ? pctx.lineTo(p.x, p.y) : pctx.moveTo(p.x, p.y));
        pctx.stroke();
      });
      $('targetPreviewLabel').textContent = SUIT_NAMES[t.suit] + ' ' + t.rank;
    } else if (t.type === 'text') {
      pctx.font = 'bold 40px -apple-system, "PingFang TC", sans-serif';
      pctx.textAlign = 'center'; pctx.textBaseline = 'middle';
      pctx.strokeText(t.text, pc.width / 2, pc.height / 2, pc.width - 16);
      $('targetPreviewLabel').textContent = '文字預言';
    } else {
      t.strokes.forEach(s => {
        pctx.beginPath();
        s.forEach((p, i) => { const x = p.x * pc.width, y = p.y * pc.height; i ? pctx.lineTo(x, y) : pctx.moveTo(x, y); });
        pctx.stroke();
      });
      $('targetPreviewLabel').textContent = '自繪預言';
    }
    $('targetPreview').classList.add('show');
    clearTimeout(previewTimer);
    previewTimer = setTimeout(() => $('targetPreview').classList.remove('show'), 1500);
  }

  // ---------- shake ----------
  const detector = M.createShakeDetector({ threshold: THRESHOLDS[S.sensitivity] || 26 });
  let shakeReady = false, motionSeen = false;
  function onMotion(e) {
    if (!IS_PERFORMER) return; // 觀眾/助手搖晃不觸發（由表演者或助手控制）
    const a = e.accelerationIncludingGravity;
    if (!a || a.x == null) return;
    if (!motionSeen) { motionSeen = true; shakeReady = true; updateShakeStatus(); }
    const mag = Math.hypot(a.x || 0, a.y || 0, a.z || 0);
    if (detector.feed(mag, performance.now())) {
      if (homeOpen && !settingsOpen) return; // 主畫面搖晃不觸發
      if (numberActive) return; // 數字讀心靠點選餘數，搖晃不觸發
      if (wallActive) { // 牆模式：搖晃是鎖定的備援觸發
        if (tryWallSwap('shake')) relayPushTrigger('wallswap');
        return;
      }
      const wasRevealed = phase === 'revealed';
      toggleMorph();
      relayPushTrigger(wasRevealed ? 'return' : 'reveal');
    }
  }
  async function enableShake() {
    try {
      if (typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function') {
        const r = await DeviceMotionEvent.requestPermission();
        if (r !== 'granted') { updateShakeStatus('未授權，請到設定允許動作感應'); return; }
      }
      window.addEventListener('devicemotion', onMotion);
      updateShakeStatus('已啟用，等第一個感應訊號…');
    } catch (err) { updateShakeStatus('啟用失敗：' + err.message); }
  }
  function updateShakeStatus(msg) {
    const el = $('shakeStatus');
    if (el) el.textContent = msg || (shakeReady ? '搖晃已啟用 ✓' : '搖晃未啟用（可用左下角長按備用）');
  }

  // ---------- 臉牆 / 牌牆 ----------
  const WC = window.WallCore;
  const STRANGER_BG = ['#e8e6e1', '#e3e8ec', '#ece5da', '#e6ebe4', '#eee6ea', '#e9e4ef'];
  const SPECIAL_BG = ['#f3e9d2', '#e2ecf7', '#f7e2e2', '#e4f2e4', '#efe2f7', '#fdf3d8'];
  let wallActive = false;
  let wallSession = WC ? WC.createSession() : null;
  let wallTiles = [], wallTileEls = [], wallColEls = [];
  let wallCycler = null, wallRng = null, wallStrangerIdx = 0, wallStrangerPool = [];
  let wallFacePool = [], wallFaceIdx = 0;
  const FP = window.FacePack || null;
  function usePhotoFaces() { return S.faceMode !== 'emoji' && !!FP; }
  function builtinIdxOf(p) { return BUILTIN_PEOPLE.findIndex(b => b.id === p.id); }
  function celebPhotoOf(p) { return (p && p.celeb && CP) ? CP.photoOf(p.id) : ''; }
  function personPhotoSrc(p) {
    if (p && p.photo) return p.photo;
    const cp = celebPhotoOf(p);
    if (cp) return cp;
    return FP ? FP.photoFor(p, builtinIdxOf(p)) : '';
  }
  function nextStrangerFace() {
    if (!wallFacePool.length) wallFacePool = WC.shuffle(FP.strangerIndices(), wallRng || Math.random);
    return FP.FACES[wallFacePool[wallFaceIdx++ % wallFacePool.length]];
  }
  let wallGeom = { colCount: 2, colWidth: 186, gap: 7 };
  let wallTargetReady = false;
  let pendingPersonPhoto = '';

  function peopleAll() { return BUILTIN_PEOPLE.concat(S.people); }
  function personById(id) { return peopleAll().find(p => p.id === id) || BUILTIN_PEOPLE[0]; }
  function currentPerson() { return personById(S.wallPersonId || BUILTIN_PEOPLE[0].id); }
  function cardCodeOf(suit, rank) { return rank + SUIT_CODES[suit]; }
  function currentWallTargetId() {
    return S.magic === 'cards' ? cardCodeOf(S.suit, S.rank) : currentPerson().id;
  }
  function wallSpecialsPool() {
    if (S.magic === 'cards') {
      const deck = [];
      SUITS.forEach(([suit]) => RANKS.forEach(rank => deck.push({ id: cardCodeOf(suit, rank), suit, rank })));
      return deck;
    }
    return peopleAll().map(p => ({ id: p.id }));
  }
  function nextStrangerGlyph() {
    if (!wallStrangerPool.length) wallStrangerPool = WC.shuffle(STRANGER_GLYPHS, wallRng || Math.random);
    return wallStrangerPool[wallStrangerIdx++ % wallStrangerPool.length];
  }
  function wallViewGeom() {
    const sc = $('wallScroll');
    const gridOffset = $('wallGrid').offsetTop;
    return {
      scrollTop: sc.scrollTop - gridOffset,
      viewportH: sc.clientHeight,
      viewportW: sc.clientWidth,
      colWidth: wallGeom.colWidth,
      gap: wallGeom.gap
    };
  }
  function measureWallGeom() {
    const sc = $('wallScroll');
    const w = sc.clientWidth || window.innerWidth;
    const colCount = Math.max(2, Math.floor(w / 250));
    const gridPad = 20; // #wallGrid 左右 padding 各 10
    const colWidth = (w - gridPad - wallGeom.gap * (colCount - 1)) / colCount;
    wallGeom = { colCount, colWidth, gap: 7 };
  }
  function wallTileContent(el, tile, index) {
    const isTarget = tile.kind === 'special' && wallSession && tile.id === wallSession.targetId && wallSession.swapped;
    el.className = 'wallTile' + (tile.kind === 'special' ? ' special' : '') + (isTarget ? ' targetTile' : '');
    if (S.magic === 'cards') {
      el.style.background = '#dcd8cf';
      if (tile.kind === 'special') {
        const c = parseCardCode(tile.id);
        const sym = SUITS.find(s => s[0] === c.suit)[1];
        const red = c.suit === 'hearts' || c.suit === 'diamonds';
        el.innerHTML = '<div class="wallCardFace ' + (red ? 'red' : 'black') + '"><div class="rank">' + c.rank + '</div><div class="suit">' + sym + '</div></div>';
      } else {
        el.innerHTML = '<div class="wallCardBack"></div>';
      }
      return;
    }
    if (tile.kind === 'special') {
      const p = personById(tile.id);
      el.style.background = SPECIAL_BG[index % SPECIAL_BG.length];
      const celebSrc = celebPhotoOf(p);
      if (usePhotoFaces() || celebSrc || p.photo) {
        let src = personPhotoSrc(p);
        // 唯一性防線：非目標特殊磚不得與目標共用臉包照片（自訂人物 hash 碰撞時；名人照片互不重疊不需防線）
        if (!p.photo && !celebSrc && FP && wallSession && wallSession.targetId && tile.id !== wallSession.targetId) {
          const tp = personById(wallSession.targetId);
          if (!tp.photo && !celebPhotoOf(tp) && FP.photoIndexForPerson(p, builtinIdxOf(p)) === FP.photoIndexForPerson(tp, builtinIdxOf(tp))) {
            const si = FP.strangerIndices();
            src = FP.FACES[si[index % si.length]];
          }
        }
        el.innerHTML = '<img class="ph" alt="">';
        el.querySelector('img').src = src;
      } else {
        el.innerHTML = '<span class="glyph"></span>';
        el.querySelector('.glyph').textContent = p.emoji || '🧑';
      }
    } else {
      el.style.background = STRANGER_BG[index % STRANGER_BG.length];
      if (usePhotoFaces()) {
        if (!tile._face) tile._face = nextStrangerFace();
        el.innerHTML = '<img class="ph" alt="">';
        el.querySelector('img').src = tile._face;
      } else {
        if (!tile._glyph) tile._glyph = nextStrangerGlyph();
        el.innerHTML = '<span class="glyph"></span>';
        el.querySelector('.glyph').textContent = tile._glyph;
      }
    }
  }
  function renderWallTiles() {
    const grid = $('wallGrid');
    grid.innerHTML = '';
    wallColEls = []; wallTileEls = [];
    for (let i = 0; i < wallGeom.colCount; i++) {
      const c = document.createElement('div');
      c.className = 'wallCol';
      grid.appendChild(c);
      wallColEls.push(c);
    }
    wallTiles.forEach((tile, i) => {
      const el = document.createElement('div');
      el.style.aspectRatio = String(tile.ar);
      wallTileContent(el, tile, i);
      wallColEls[tile.col].appendChild(el);
      wallTileEls[i] = el;
    });
  }
  function refreshWallTileContents() {
    wallTiles.forEach((tile, i) => { if (wallTileEls[i]) wallTileContent(wallTileEls[i], tile, i); });
  }
  function addWallBatch(count) {
    const targetId = (wallSession && wallSession.targetId) || currentWallTargetId();
    const batch = WC.createTiles({ rng: wallRng, count, specials: wallCycler, targetId });
    const start = wallTiles.length;
    wallTiles = wallTiles.concat(batch);
    WC.layout(wallTiles, wallGeom.colCount, wallGeom.colWidth, wallGeom.gap);
    batch.forEach((tile, k) => {
      const i = start + k;
      const el = document.createElement('div');
      el.style.aspectRatio = String(tile.ar);
      wallTileContent(el, tile, i);
      wallColEls[tile.col].appendChild(el);
      wallTileEls[i] = el;
    });
  }
  function preloadWallTarget() {
    wallTargetReady = false;
    updateWallSignal();
    if (S.magic === 'cards') { wallTargetReady = true; updateWallSignal(); return; }
    const p = currentPerson();
    const src = usePhotoFaces() ? personPhotoSrc(p) : p.photo;
    if (!src) { wallTargetReady = true; updateWallSignal(); return; }
    const img = new Image();
    img.onload = () => { wallTargetReady = true; updateWallSignal(); };
    img.onerror = () => { wallTargetReady = false; updateWallSignal(); };
    img.src = src;
  }
  function wallSignalReady() {
    if (!wallTargetReady) return false;
    if (S.wallZoneForce && wallSession && !wallSession.preset && !wallSession.armed) return false; // 等三區點擊決定
    return true;
  }
  function updateWallSignal() {
    const ready = wallSignalReady();
    const ring = $('wallRing'); if (ring) ring.classList.toggle('ready', ready);
    const sig = $('wallSignal'); if (sig) sig.classList.toggle('ready', ready);
    const lab = $('wallReadyLabel');
    if (lab) lab.textContent = ready ? '已就緒 ✓' : (S.wallZoneForce && wallSession && !wallSession.preset && !wallSession.armed ? '等三區點擊' : '載入中…');
    const veilIcon = $('wallVeilIcon');
    if (veilIcon) {
      if (S.magic === 'cards') veilIcon.textContent = '🃏';
      else {
        const p = currentPerson();
        const vsrc = usePhotoFaces() ? personPhotoSrc(p) : p.photo;
        veilIcon.innerHTML = vsrc ? '<img alt="">' : '';
        if (vsrc) veilIcon.querySelector('img').src = vsrc;
        else veilIcon.textContent = p.emoji || '🧑';
      }
    }
  }
  function wallStatusText() {
    if (!wallSession) return '';
    const st = wallSession.status();
    const tgt = S.magic === 'cards' ? cardLabel(S.suit, S.rank) : currentPerson().name;
    const map = {
      'veil': '歡迎畫面（目標：' + tgt + '）',
      'armed-not-scrolled': '已開始，未捲夠（目標：' + tgt + '）',
      'ready': '可觸發（目標：' + tgt + '）',
      'revealed': '已揭曉（目標：' + tgt + '）'
    };
    return map[st] || st;
  }
  function resetWall() {
    if (!WC) return;
    wallSession.reset();
    wallSession.setTarget(currentWallTargetId(), pendingWallPreset);
    pendingWallPreset = false;
    wallRng = WC.mulberry32((Date.now() % 2147483647) || 1);
    wallCycler = WC.makeCycler(wallSpecialsPool(), wallRng);
    wallStrangerPool = WC.shuffle(STRANGER_GLYPHS, wallRng);
    wallStrangerIdx = 0;
    wallFacePool = FP ? WC.shuffle(FP.strangerIndices(), wallRng) : [];
    wallFaceIdx = 0;
    measureWallGeom();
    wallTiles = WC.createTiles({ rng: wallRng, count: 72, specials: wallCycler, targetId: wallSession.targetId });
    WC.layout(wallTiles, wallGeom.colCount, wallGeom.colWidth, wallGeom.gap);
    renderWallTiles();
    const sc = $('wallScroll');
    sc.scrollTop = 0;
    sc.classList.add('locked');
    const veil = $('wallVeil');
    veil.classList.remove('dismiss');
    veil.style.display = '';
    updateWallTexts();
    preloadWallTarget();
    relayPushState();
  }
  function updateWallTexts() {
    const cards = S.magic === 'cards';
    $('wallTitle').textContent = cards ? '牌牆測驗' : '臉孔測驗';
    $('wallSubtitle').textContent = cards ? '滑過整副牌，心裡停在一張…' : '你認識幾張臉？一直往下滑…';
    $('wallVeilTitle').textContent = cards ? '歡迎來到牌牆測驗' : '歡迎來到臉孔測驗';
    $('wallVeilText').textContent = cards ? '滑過這些牌，心裡想一張。' : '這些人，你認識幾個？';
    $('wallFooter').textContent = cards ? '往下滑，心裡停在一張' : '往下滑，數數看';
  }
  function enterWall() {
    
    exitFlip();
    exitGuest();
    wallActive = true;
    setThemeColor('#ffffff');
    $('wallView').classList.add('open');
    resetWall();
  }
  function exitWall() {
    wallActive = false;
    $('wallView').classList.remove('open');
    drawIdle();
  }
  // ---------- 數字讀心 ----------
  let numberActive = false;
  let numberSession = null;
  let numberTimers = [];
  let numberReadingScheduled = false;

  function numberForcedTarget() {
    if (S.numberMode === 'birthday') {
      return S.birthdayForced ? { mode: 'birthday', month: S.birthdayForced.month, day: S.birthdayForced.day } : null;
    }
    return S.numberForced ? { mode: 'number', value: S.numberForced } : null;
  }
  function numberForcedLabel() {
    const f = numberForcedTarget();
    if (!f) return '誠實模式';
    return f.mode === 'birthday' ? ('強制 ' + f.month + '月' + f.day + '日') : ('強制 ' + f.value);
  }
  function makeNumberSession() {
    return NC ? NC.createSession({ mode: S.numberMode, forced: numberForcedTarget() }) : null;
  }
  function clearNumberTimers() {
    numberTimers.forEach(t => clearTimeout(t));
    numberTimers = [];
    numberReadingScheduled = false;
  }
  function numberStatusText() {
    if (S.numberMode === 'pin') return '多人 PIN · ' + (pinState ? pinState.people + ' 人' : '群體流程');
    if (!numberSession) return '未載入';
    const seg = numberSession.currentSegment();
    const phaseMap = { intro: '待開始', playing: '進行中', reading: '讀取中', revealed: '已揭曉' };
    return (S.numberMode === 'birthday' ? '生日四碼' : '一般數字') + ' · ' + phaseMap[numberSession.phase] +
      (numberSession.phase === 'playing' ? '（' + seg.label + ' ÷ ' + numberSession.currentModulus() + '）' : '') +
      ' · ' + numberForcedLabel();
  }
  function enterNumber() {
    if (!NC) return;
    exitWall();
    
    exitFlip();
    exitGuest();
    numberActive = true;
    setThemeColor('#f2f2f7');
    clearNumberTimers();
    numberSession = makeNumberSession();
    pinState = newPinState();
    $('numberView').classList.add('open');
    renderNumber();
    relayPushState();
  }
  function exitNumber() {
    clearNumberTimers();
    numberActive = false;
    const el = $('numberView');
    if (el) el.classList.remove('open');
  }
  function resetNumber() {
    clearNumberTimers();
    numberSession = makeNumberSession();
    pinState = newPinState();
    renderNumber();
    relayPushState();
  }
  function numberEl(tag, className, text) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text != null) el.textContent = text;
    return el;
  }
  function renderCandidateDots(container, stage) {
    container.innerHTML = '';
    const active = new Set(numberSession.revealCandidateIndices(stage));
    for (let i = 0; i < NC.MODULUS_PRODUCT; i++) {
      const dot = document.createElement('span');
      if (active.has(i)) dot.className = stage === NC.MODULI.length ? 'active final' : 'active';
      container.appendChild(dot);
    }
    const count = $('numberCandidateCount');
    if (count) count.textContent = String(NC.CANDIDATE_COUNTS[stage]);
  }
  function scheduleNumberReading() {
    if (numberReadingScheduled) return;
    numberReadingScheduled = true;
    [1, 2, 3].forEach(stage => {
      numberTimers.push(setTimeout(() => {
        if (!numberActive || !numberSession || numberSession.phase !== 'reading') return;
        const dots = $('candidateDots');
        if (dots) renderCandidateDots(dots, stage);
        buzz();
      }, stage * 520));
    });
    numberTimers.push(setTimeout(() => {
      if (!numberActive || !numberSession || numberSession.phase !== 'reading') return;
      numberReadingScheduled = false;
      numberSession.finishReading();
      renderNumber();
      buzz();
      relayPushState();
      if (settingsOpen) syncSettingsUI();
    }, 2250));
  }
  function renderNumber() {
    const main = $('numberMain');
    if (!main) return;
    $('numberModeLabel').textContent = S.numberMode === 'birthday' ? '數字讀心 · 生日四碼' : S.numberMode === 'pin' ? '數字讀心 · 多人 PIN' : '數字讀心 · 1–100';
    $('numberReadyDot').classList.toggle('ready', !!NC);
    main.innerHTML = '';
    renderPinModeSeg(main);
    if (S.numberMode === 'pin') { renderPin(main); return; }
    if (!numberSession) return;
    const seg = numberSession.currentSegment();

    if (numberSession.phase === 'intro') {
      const display = numberEl('div', 'calcDisplay');
      display.appendChild(numberEl('div', 'calcExpr', S.numberMode === 'birthday' ? '生日四碼' : '1 – 100'));
      display.appendChild(numberEl('div', 'calcValue', '?'));
      display.appendChild(numberEl('div', 'calcHint', S.numberMode === 'birthday'
        ? '想你的生日。等一下先問月份、再問日期，全程不用說出來。'
        : '心裡想一個 1 到 100 的數字，不要說出來。'));
      main.appendChild(display);
      main.appendChild(numberEl('p', 'numberAsk', seg.prompt));
      main.appendChild(numberEl('p', 'numberSub', '接下來只要點選餘數，手機會自己把答案收窄到只剩一個。'));
      const start = numberEl('button', 'numberPrimary', '開始');
      start.dataset.numberAction = 'start';
      main.appendChild(start);
      return;
    }

    if (numberSession.phase === 'playing') {
      const d = numberSession.currentModulus();
      const display = numberEl('div', 'calcDisplay');
      display.appendChild(numberEl('div', 'calcExpr', seg.label + ' ÷ ' + d + ' = ?'));
      display.appendChild(numberEl('div', 'calcValue', '?'));
      display.appendChild(numberEl('div', 'calcHint', '點選餘數就好，不用說出你的' + seg.label + '。'));
      main.appendChild(display);

      const progress = numberEl('div', 'numberProgress');
      const completed = numberSession.completedSteps();
      for (let i = 0; i < numberSession.totalSteps(); i++) {
        progress.appendChild(numberEl('span', 'numberDot' + (i < completed ? ' done' : i === completed ? ' on' : '')));
      }
      main.appendChild(progress);
      if (S.numberMode === 'birthday' && numberSession.segmentIndex === 1 && numberSession.step === 0) {
        main.appendChild(numberEl('div', 'numberSegmentDone', '第一段完成，接著想你的生日日期。'));
      }
      main.appendChild(numberEl('p', 'numberAsk', '你的' + seg.label + '除以 ' + d + '，餘數是多少？'));
      const cand = numberEl('p', 'numberCandidate');
      cand.innerHTML = '可能性 <b>' + numberSession.candidateCount() + '</b>';
      main.appendChild(cand);

      const grid = numberEl('div', 'remainderGrid cols' + d);
      for (let r = 0; r < d; r++) {
        const btn = numberEl('button', 'remainderBtn', String(r));
        btn.dataset.numberRem = String(r);
        btn.setAttribute('aria-label', '餘數 ' + r);
        grid.appendChild(btn);
      }
      main.appendChild(grid);

      const actions = numberEl('div', 'numberActions');
      const back = numberEl('button', 'iosBtnGray', '← 上一步');
      back.dataset.numberAction = 'back';
      const reset = numberEl('button', 'iosBtnGray', '重來');
      reset.dataset.numberAction = 'reset';
      actions.appendChild(back); actions.appendChild(reset);
      main.appendChild(actions);
      return;
    }

    if (numberSession.phase === 'reading') {
      const display = numberEl('div', 'calcDisplay');
      display.appendChild(numberEl('div', 'calcExpr', '正在讀取'));
      const value = numberEl('div', 'calcValue');
      value.id = 'numberCandidateCount';
      value.textContent = '105';
      display.appendChild(value);
      display.appendChild(numberEl('div', 'calcHint', '可能性正在收窄…'));
      main.appendChild(display);
      const dots = numberEl('div', 'candidateDots');
      dots.id = 'candidateDots';
      main.appendChild(dots);
      renderCandidateDots(dots, 0);
      const actions = numberEl('div', 'numberActions');
      const back = numberEl('button', 'iosBtnGray', '← 上一步修正');
      back.dataset.numberAction = 'back';
      const reset = numberEl('button', 'iosBtnGray', '重來');
      reset.dataset.numberAction = 'reset';
      actions.appendChild(back); actions.appendChild(reset);
      main.appendChild(actions);
      scheduleNumberReading();
      return;
    }

    const result = numberSession.result();
    const wrap = numberEl('div', 'numberReveal');
    wrap.appendChild(numberEl('div', 'label', S.numberMode === 'birthday' ? '你的生日是' : '你想的數字是'));
    wrap.appendChild(numberEl('div', 'big' + (S.numberMode === 'birthday' ? ' birthday' : ''), result ? result.text : '?'));
    if (result && result.code) wrap.appendChild(numberEl('div', 'code', result.code));
    if (S.numberMode === 'birthday' && result && S.aiBirthdayCopy && AC) {
      const aiCopy = numberEl('div', 'numberAiCopy');
      aiCopy.id = 'numberAiCopy';
      wrap.appendChild(aiCopy);
      setTimeout(() => fillBirthdayAiCopy(result), 0);
    }
    const again = numberEl('button', 'numberPrimary', '再玩一次');
    again.dataset.numberAction = 'again';
    wrap.appendChild(again);
    const actions = numberEl('div', 'numberActions');
    const back = numberEl('button', 'iosBtnGray', '← 上一步修正');
    back.dataset.numberAction = 'back';
    const reset = numberEl('button', 'iosBtnGray', '清除');
    reset.dataset.numberAction = 'reset';
    actions.appendChild(back); actions.appendChild(reset);
    wrap.appendChild(actions);
    main.appendChild(wrap);
  }
  function numberPick(rem) {
    if (!numberSession) return;
    const r = numberSession.pick(rem);
    if (!r.ok) return;
    buzz();
    renderNumber();
    relayPushState();
    if (settingsOpen) syncSettingsUI();
  }
  function numberBack() {
    if (!numberSession) return;
    clearNumberTimers();
    numberSession.back();
    renderNumber();
    relayPushState();
  }
  function numberTest() {
    if (!NC) return;
    closeSettingsToPerformance();
    if (S.magic !== 'number') setMagic('number');
    resetNumber();
    numberSession.start();
    renderNumber();
    const picks = S.numberMode === 'birthday'
      ? NC.remaindersFor(7).concat(NC.remaindersFor(9))
      : NC.remaindersFor(42);
    picks.forEach((r, i) => {
      numberTimers.push(setTimeout(() => numberPick(r), 420 * (i + 1)));
    });
  }
  function applyNumberTarget(t) {
    if (!NC || !t) return;
    const mode = t.mode === 'birthday' ? 'birthday' : 'number';
    S.numberMode = mode;
    const forced = NC.normalizeTarget(t);
    if (mode === 'birthday') S.birthdayForced = forced ? { month: forced.month, day: forced.day } : null;
    else S.numberForced = forced ? forced.value : null;
    S.magic = 'number';
    save();
    hideHome();
    enterNumber();
    syncSettingsUI();
    flashGoldArrow();
    buzz();
  }
  // ---------- 多人 PIN 群體流程（Numerator，數字讀心新模式） ----------
  // 觀眾用自己真計算機連乘、數字加總到個位（幾乎必為 9）；表演者端只做引導話術與揭曉，
  // 觀眾不用加入、不用連線。兩人版停在兩位數（18/27），偏移法公開調整真知道順序，
  // 差額法逐一讀出每個人記住的數字。
  let pinState = null;
  function newPinState() {
    return {
      phase: 'setup', // setup | guide | reveal
      step: 0,
      people: GC ? GC.normalizePinPeople(S.pinPeople) : 4,
      offset: !!S.pinOffset,
      pin: null, offsets: null, crossed: [], rescued: false,
      deficit: []
    };
  }
  function pinGuideSteps() {
    const p = pinState;
    const steps = [
      { say: '請大家拿出自己手機，開計算機，螢幕朝自己，不要讓我看到。', hint: '全程不用碰觀眾手機，也不用連線。' },
      { say: '隨機按一個數字，乘以另一個隨機數字——用整個鍵盤、跳來跳去按，不要只按 1、2、3。連乘五六次，想多乘一次也可以。', hint: '「用整個鍵盤跳著按」是保險，提高按到 3 或 9 的機率，不要省。' },
      { say: '按等號。先互相看一下，確認大家的數字都不一樣。', hint: '讓他們自己確認數字不同，之後全舉手才震撼。' },
      p.people === 2
        ? { say: '把總數的每一位數字加起來，停在兩位數就好，不要再加。記住它，不要說出來，手機蓋在桌上。', hint: '兩人版：每個人停在 18 或 27。先寫 18＋假數，沒人舉手就改 27。' }
        : { say: '把總數的每一位數字加起來；如果是兩位數，再加一次，加到個位數為止。記住你的數字，不要說出來，手機蓋在桌上。', hint: '每個人加到個位都是 9，PIN 只要含一個 9 就全舉手。' }
    ];
    if (p.offset && p.people > 2) {
      steps.push({ say: '最後，請每個人照我說的調整自己的數字。', hint: '偏移法：公開調整後你真知道完整 PIN 順序，觀眾交談也不穿幫。', offsetList: true });
    }
    steps.push({ say: '在心裡告訴我你的數字，不要有反應。', hint: '逐一停頓看每個人，再揭曉。' });
    return steps;
  }
  function pinStartGuide() {
    if (!GC) return;
    pinState.pin = GC.generatePin(pinState.people);
    pinState.offsets = (pinState.offset && pinState.people > 2) ? GC.generatePinOffsets(pinState.people) : null;
    pinState.crossed = [];
    pinState.rescued = false;
    pinState.step = 0;
    pinState.phase = 'guide';
  }
  function pinRevealDigits() {
    if (!pinState || !pinState.pin) return [];
    if (pinState.offsets) return pinState.offsets.pin.split('');
    if (pinState.pin.mode === 'pair') return pinState.rescued ? ['18', '27'] : pinState.pin.pairs.slice();
    return pinState.pin.digits.slice();
  }
  function renderPinModeSeg(main) {
    const seg = numberEl('div', 'pinModeSeg');
    [['number', '一般數字'], ['birthday', '生日四碼'], ['pin', '多人 PIN']].forEach(([mode, label]) => {
      const b = numberEl('button', S.numberMode === mode ? 'sel' : '', label);
      b.dataset.numberModeSwitch = mode;
      seg.appendChild(b);
    });
    main.appendChild(seg);
  }
  function renderPin(main) {
    if (!pinState) pinState = newPinState();
    const p = pinState;
    if (p.phase === 'setup') {
      const card = numberEl('div', 'pinCard');
      card.appendChild(numberEl('div', 't', '幾個人一起演？'));
      const row = numberEl('div', 'pinPeopleRow');
      for (let n = 2; n <= 6; n++) {
        const b = numberEl('button', p.people === n ? 'sel' : '', n + ' 人');
        b.dataset.pinPeople = String(n);
        row.appendChild(b);
      }
      card.appendChild(row);
      card.appendChild(numberEl('p', 'numberSub', p.people === 2
        ? '兩人版：各自加總停在兩位數，你寫下四位數，兩人各認領一半。'
        : p.people + ' 人版：各自加總到個位，你寫下 ' + p.people + ' 位 PIN，有被寫到的全舉手。'));
      const tRow = numberEl('div', 'pinToggleRow');
      const grow = numberEl('div', 'grow');
      grow.appendChild(document.createTextNode('偏移法'));
      grow.appendChild(numberEl('div', 'sub', p.people === 2
        ? '兩人版不適用偏移法'
        : '公開請每人減 1／減 3／變 1／不變，你真知道 PIN 順序，交談不穿幫'));
      tRow.appendChild(grow);
      const sw = document.createElement('label');
      sw.className = 'iosSwitch';
      const cb = document.createElement('input');
      cb.type = 'checkbox'; cb.id = 'pinOffsetToggle';
      cb.checked = p.offset && p.people > 2;
      cb.disabled = p.people === 2;
      const track = document.createElement('span'); track.className = 'track';
      sw.appendChild(cb); sw.appendChild(track);
      tRow.appendChild(sw);
      card.appendChild(tRow);
      main.appendChild(card);
      const start = numberEl('button', 'numberPrimary', '開始引導');
      start.dataset.pinAction = 'start-guide';
      main.appendChild(start);

      // 差額法小工具：觀眾唸出不要的數字，逐一輸入即顯示他記住的數字
      const dCard = numberEl('div', 'pinCard');
      dCard.style.marginTop = '18px';
      dCard.appendChild(numberEl('div', 't', '差額法小工具'));
      dCard.appendChild(numberEl('p', 'numberSub', '觀眾停在數字和、選一個數字記住、唸出其他數字（重複也唸）。把他唸的數字逐一按進來，下面就是他記住的數字。'));
      const spoken = numberEl('div', 'pinDeficitSpoken', p.deficit.length ? p.deficit.join(' ') : '—');
      spoken.id = 'pinDeficitSpoken';
      dCard.appendChild(spoken);
      const ans = GC ? GC.deficitAnswer(p.deficit) : null;
      const ansEl = numberEl('div', 'pinDeficitAnswer', ans == null ? '?' : String(ans));
      ansEl.id = 'pinDeficitAnswer';
      dCard.appendChild(ansEl);
      const pad = numberEl('div', 'pinDigitPad');
      for (let d = 1; d <= 9; d++) {
        const b = numberEl('button', '', String(d));
        b.dataset.pinDeficit = String(d);
        pad.appendChild(b);
      }
      const zero = numberEl('button', '', '0');
      zero.dataset.pinDeficit = '0';
      pad.appendChild(zero);
      const clear = numberEl('button', '', '清除');
      clear.dataset.pinAction = 'deficit-clear';
      clear.style.fontSize = '15px';
      pad.appendChild(clear);
      dCard.appendChild(pad);
      main.appendChild(dCard);
      return;
    }
    if (p.phase === 'guide') {
      const steps = pinGuideSteps();
      const step = steps[Math.min(p.step, steps.length - 1)];
      const progress = numberEl('div', 'numberProgress');
      steps.forEach((_, i) => progress.appendChild(numberEl('span', 'numberDot' + (i < p.step ? ' done' : i === p.step ? ' on' : ''))));
      main.appendChild(progress);
      main.appendChild(numberEl('p', 'pinGuideStep', step.say));
      if (step.offsetList && p.offsets) {
        const list = numberEl('div', 'pinOffsetList');
        p.offsets.ops.forEach((op, i) => {
          const item = numberEl('div', 'pinOffsetItem');
          const who = numberEl('span', 'who', '第 ' + (i + 1) + ' 位：');
          item.appendChild(who);
          item.appendChild(document.createTextNode(op.say));
          list.appendChild(item);
        });
        main.appendChild(list);
      }
      if (step.hint) main.appendChild(numberEl('div', 'pinGuideHint', '表演者提示：' + step.hint));
      const last = p.step >= steps.length - 1;
      const next = numberEl('button', 'numberPrimary', last ? '揭曉 PIN' : '下一步');
      next.dataset.pinAction = last ? 'reveal' : 'next-step';
      main.appendChild(next);
      const actions = numberEl('div', 'numberActions');
      const back = numberEl('button', 'iosBtnGray', '← 上一步');
      back.dataset.pinAction = 'prev-step';
      const reset = numberEl('button', 'iosBtnGray', '回設定');
      reset.dataset.pinAction = 'setup';
      actions.appendChild(back); actions.appendChild(reset);
      main.appendChild(actions);
      return;
    }
    // reveal
    const wrap = numberEl('div', 'pinReveal');
    wrap.appendChild(numberEl('div', 'label', '你們組出的 PIN 是'));
    const digits = pinRevealDigits();
    const row = numberEl('div', 'pinDigits');
    row.id = 'pinDigits';
    digits.forEach((d, i) => {
      const b = numberEl('button', 'pinDigit' + (d.length > 1 ? ' pair' : '') + (p.crossed.includes(i) ? ' crossed' : ''), d);
      b.dataset.pinDigit = String(i);
      row.appendChild(b);
    });
    wrap.appendChild(row);
    wrap.appendChild(numberEl('p', 'numberSub', p.pin && p.pin.mode === 'pair'
      ? '「有被我寫到的舉手」——兩人各認領一半。有人沒舉手，按下方把後半改成 27。'
      : '「我不一定照順序抓到你們的數字，有被我寫到的舉手。」逐一問「這是你的嗎」，每問一個劃掉一位。'));
    main.appendChild(wrap);
    if (p.pin && p.pin.mode === 'pair' && !p.rescued) {
      const rescue = numberEl('button', 'numberPrimary', '有人沒舉手？後半改成 27');
      rescue.dataset.pinAction = 'rescue';
      main.appendChild(rescue);
    }
    const cross = numberEl('button', 'numberPrimary', '劃掉下一位');
    cross.dataset.pinAction = 'cross-next';
    main.appendChild(cross);
    const actions = numberEl('div', 'numberActions');
    const again = numberEl('button', 'iosBtnGray', '再演一次');
    again.dataset.pinAction = 'again';
    const setup = numberEl('button', 'iosBtnGray', '回設定');
    setup.dataset.pinAction = 'setup';
    actions.appendChild(again); actions.appendChild(setup);
    main.appendChild(actions);
  }
  function pinAction(action) {
    if (!pinState) pinState = newPinState();
    const p = pinState;
    if (action === 'start-guide') pinStartGuide();
    else if (action === 'next-step') p.step = Math.min(p.step + 1, pinGuideSteps().length - 1);
    else if (action === 'prev-step') { if (p.step > 0) p.step--; else p.phase = 'setup'; }
    else if (action === 'reveal') p.phase = 'reveal';
    else if (action === 'setup') { p.phase = 'setup'; p.step = 0; p.crossed = []; }
    else if (action === 'again') pinStartGuide();
    else if (action === 'rescue') p.rescued = true;
    else if (action === 'deficit-clear') p.deficit = [];
    else if (action === 'cross-next') {
      const digits = pinRevealDigits();
      // 逐位劃掉：先劃煙霧彈、9 最後（指著 9 劃別位，每個人都覺得自己被認領）
      const order = digits.map((d, i) => i).sort((a, b) => (digits[a] === '9' ? 1 : 0) - (digits[b] === '9' ? 1 : 0));
      const nextIdx = order.find(i => !p.crossed.includes(i));
      if (nextIdx != null) p.crossed.push(nextIdx);
    }
    renderNumber();
    relayPushState();
  }
  function bindNumber() {
    const view = $('numberView');
    if (!view) return;
    $('numberBack').addEventListener('click', () => { resetNumber(); showHome(); buzz(); });
    $('numberMain').addEventListener('click', e => {
      const modeBtn = e.target.closest('[data-number-mode-switch]');
      if (modeBtn) {
        S.numberMode = modeBtn.dataset.numberModeSwitch;
        save();
        if (S.numberMode === 'pin' && !pinState) pinState = newPinState();
        renderNumber(); syncSettingsUI(); buzz(); relayPushTarget();
        return;
      }
      const peopleBtn = e.target.closest('[data-pin-people]');
      if (peopleBtn && pinState) {
        pinState.people = GC ? GC.normalizePinPeople(peopleBtn.dataset.pinPeople) : Number(peopleBtn.dataset.pinPeople);
        S.pinPeople = pinState.people; save();
        renderNumber(); buzz();
        return;
      }
      const deficitBtn = e.target.closest('[data-pin-deficit]');
      if (deficitBtn && pinState) {
        if (pinState.deficit.length < 12) pinState.deficit.push(Number(deficitBtn.dataset.pinDeficit));
        renderNumber(); buzz();
        return;
      }
      const digitBtn = e.target.closest('[data-pin-digit]');
      if (digitBtn && pinState) {
        const i = Number(digitBtn.dataset.pinDigit);
        pinState.crossed = pinState.crossed.includes(i) ? pinState.crossed.filter(x => x !== i) : pinState.crossed.concat(i);
        renderNumber(); buzz();
        return;
      }
      const pinBtn = e.target.closest('[data-pin-action]');
      if (pinBtn) { pinAction(pinBtn.dataset.pinAction); buzz(); return; }
      const remBtn = e.target.closest('[data-number-rem]');
      if (remBtn) { numberPick(Number(remBtn.dataset.numberRem)); return; }
      const actionBtn = e.target.closest('[data-number-action]');
      if (!actionBtn || !numberSession) return;
      const action = actionBtn.dataset.numberAction;
      if (action === 'start') { numberSession.start(); renderNumber(); relayPushState(); }
      else if (action === 'back') numberBack();
      else if (action === 'reset') resetNumber();
      else if (action === 'again') { resetNumber(); numberSession.start(); renderNumber(); relayPushState(); }
      buzz();
    });
    $('numberMain').addEventListener('change', e => {
      if (e.target && e.target.id === 'pinOffsetToggle' && pinState) {
        pinState.offset = e.target.checked;
        S.pinOffset = pinState.offset; save();
        buzz();
      }
    });
    let twoTouch = null;
    view.addEventListener('touchstart', e => {
      if (e.touches.length === 3) { resetNumber(); buzz(); twoTouch = null; return; }
      if (e.touches.length === 2) twoTouch = { y: (e.touches[0].clientY + e.touches[1].clientY) / 2, at: performance.now() };
    }, { passive: true });
    view.addEventListener('touchmove', e => {
      if (!twoTouch || e.touches.length < 2) return;
      const cy = (e.touches[0].clientY + e.touches[1].clientY) / 2;
      if (performance.now() - twoTouch.at < 1500 && cy - twoTouch.y > 50) {
        twoTouch = null;
        openSettings();
      }
    }, { passive: true });
    view.addEventListener('touchend', () => { twoTouch = null; }, { passive: true });
  }

  // ---------- 狀態列（theme-color 同步 + 假狀態列去重） ----------
  function setThemeColor(c) {
    const m = document.querySelector('meta[name="theme-color"]');
    if (m) m.setAttribute('content', c);
    document.documentElement.style.setProperty('--fsb-bg', c);
  }
  function updateFakeStatusClock() {
    const bar = $('fakeStatusBar');
    const nc = $('notesChrome');
    if (bar && nc) bar.style.visibility = nc.style.display === 'none' ? '' : 'hidden';
    const el = $('fsbClock');
    if (!el) return;
    const d = new Date();
    el.textContent = d.getHours() + ':' + String(d.getMinutes()).padStart(2, '0');
  }
  // black-translucent 生效時 safe-area-inset-top > 0：假狀態列以不透明底色覆蓋真狀態列，
  // 只顯示一組黑色時鐘/圖示；未生效（舊主畫面捷徑/Safari/Android）inset = 0：整條隱藏，
  // 由真狀態列顯示時間。任何狀態下都不會出現兩個時間。
  function syncFakeStatusBar() {
    const bar = $('fakeStatusBar');
    if (!bar) return;
    const probe = document.createElement('div');
    probe.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:env(safe-area-inset-top, 0px);visibility:hidden;pointer-events:none;';
    document.body.appendChild(probe);
    const inset = probe.getBoundingClientRect().height;
    probe.remove();
    bar.classList.toggle('on', inset > 0 || !!(window.Capacitor && (typeof window.Capacitor.isNativePlatform !== 'function' || window.Capacitor.isNativePlatform())));
    updateFakeStatusClock();
  }

  // ---------- 翻轉預言 ----------
  let flipActive = false;
  let flipSession = null;
  let flipPadOpen = false;
  let flipBaseAlpha = null;
  let flipOrientationArmed = false;

  function flipStatusText() {
    if (!flipSession) return '未載入';
    if (flipSession.phase === 'flipped') return '已揭曉 ' + flipSession.digits;
    if (flipSession.phase === 'word') return '單字 ' + flipSession.word + '（待翻轉）';
    return '待輸入 · ' + (S.flipMode === 'reverse' ? '反向選字' : '名字模式');
  }
  function makeFlipSession() {
    if (!FC) return null;
    return FC.createSession({ presetWord: S.flipPresetWord, mode: S.flipMode, chainEnabled: S.flipChain });
  }
  function renderFlipWord() {
    const wrap = $('flipWordWrap');
    if (!wrap || !flipSession) return;
    if (!flipSession.word) { wrap.innerHTML = ''; return; }
    const glyphs = FC.glyphPaths(flipSession.word);
    const w = glyphs.length * FC.GLYPH_W;
    let paths = '';
    glyphs.forEach((g, i) => {
      g.paths.forEach(d => { paths += '<path d="' + d + '" transform="translate(' + (i * FC.GLYPH_W) + ',0)"/>'; });
    });
    wrap.innerHTML = '<svg viewBox="0 0 ' + w + ' ' + FC.GLYPH_H + '" role="img" aria-label="' + flipSession.word + '">' + paths + '</svg>';
  }
  function renderFlipEntry() {
    const dots = $('flipEntryDots');
    if (!dots || !flipSession) return;
    const n = flipSession.entry.length;
    dots.textContent = '●'.repeat(n) + '○'.repeat(Math.max(0, 6 - n));
  }
  function renderFlip() {
    if (!flipSession) return;
    const wrap = $('flipWordWrap');
    wrap.classList.toggle('flipped', flipSession.phase === 'flipped');
    $('flipNameBar').classList.toggle('open', flipSession.phase === 'entry' && flipSession.mode === 'name' && !flipPadOpen);
    $('flipPad').classList.toggle('open', flipPadOpen && flipSession.phase !== 'flipped');
    $('flipHint').style.display = flipSession.phase === 'word' ? '' : 'none';
    $('flipHint').textContent = flipSession.phase === 'word' ? '把手機轉過來' : '';
    const chain = flipSession.chainTime();
    const ftr = $('flipTimeReveal');
    if (ftr) { ftr.classList.toggle('open', !!chain); if (chain) $('flipTimeText').textContent = chain.hour + ':' + String(chain.minute).padStart(2, '0'); }
    $('flipSignal').classList.toggle('ready', flipSession.phase !== 'entry');
    renderFlipWord();
    renderFlipEntry();
  }
  function doFlip() {
    if (!flipSession || flipSession.phase !== 'word') return;
    const r = flipSession.flip();
    if (!r.ok) return;
    flipPadOpen = false;
    renderFlip();
    buzz();
    relayPushState();
    if (settingsOpen) syncSettingsUI();
  }
  function onFlipOrientation(e) {
    if (!flipActive || !flipSession || flipSession.phase !== 'word') return;
    if (e.alpha == null) return;
    if (flipBaseAlpha == null) { flipBaseAlpha = e.alpha; return; }
    if (FC.shouldFlipByAlpha(flipBaseAlpha, e.alpha)) {
      flipBaseAlpha = null;
      doFlip();
    }
  }
  function onFlipScreenOrientation() {
    if (!flipActive || !flipSession || flipSession.phase !== 'word') return;
    const angle = (screen.orientation && screen.orientation.angle) || window.orientation || 0;
    if (Math.abs(angle) === 180) doFlip();
  }
  function armFlipOrientation() {
    flipBaseAlpha = null;
    if (flipOrientationArmed) return;
    flipOrientationArmed = true;
    const start = () => {
      window.addEventListener('deviceorientation', onFlipOrientation);
      window.addEventListener('orientationchange', onFlipScreenOrientation);
      if (screen.orientation && screen.orientation.addEventListener) screen.orientation.addEventListener('change', onFlipScreenOrientation);
    };
    if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
      DeviceOrientationEvent.requestPermission().then(r => { if (r === 'granted') start(); }).catch(() => {});
    } else start();
  }
  function enterFlip() {
    if (!FC) return;
    exitWall();
    exitNumber();
    
    exitGuest();
    flipActive = true;
    setThemeColor('#faf5ea');
    flipPadOpen = false;
    flipSession = makeFlipSession();
    $('flipView').classList.add('open');
    armFlipOrientation();
    if (pendingFlip) {
      const t = pendingFlip;
      pendingFlip = null;
      flipSession.applyTarget(t);
    }
    renderFlip();
    relayPushState();
  }
  function exitFlip() {
    flipActive = false;
    flipPadOpen = false;
    flipBaseAlpha = null;
    const el = $('flipView');
    if (el) el.classList.remove('open');
  }
  function resetFlip() {
    if (!flipSession) flipSession = makeFlipSession();
    if (!flipSession) return;
    flipSession.setMode(S.flipMode);
    flipSession.setPresetWord(S.flipPresetWord);
    flipSession.chainEnabled = S.flipChain;
    flipSession.reset();
    flipPadOpen = false;
    flipBaseAlpha = null;
    renderFlip();
    relayPushState();
    if (settingsOpen) syncSettingsUI();
  }
  function applyFlipTarget(t) {
    if (!FC || !t) return;
    const n = FC.normalizeTarget(t);
    if (!n) return;
    S.flipMode = n.mode;
    S.magic = 'flip';
    save();
    hideHome();
    if (!flipActive) enterFlip();
    else { flipSession.setMode(n.mode); flipSession.setPresetWord(S.flipPresetWord); flipSession.chainEnabled = S.flipChain; }
    flipSession.applyTarget(n);
    flipPadOpen = false;
    renderFlip();
    syncSettingsUI();
    flashGoldArrow();
    buzz();
  }
  function flipTest() {
    if (!FC) return;
    closeSettingsToPerformance();
    if (S.magic !== 'flip') setMagic('flip');
    if (!flipActive) enterFlip();
    flipSession.showPreset();
    renderFlip();
    setTimeout(() => { if (flipActive) doFlip(); }, 900);
  }
  function bindFlip() {
    const view = $('flipView');
    if (!view) return;
    $('flipBack').addEventListener('click', e => { e.stopPropagation(); resetFlip(); showHome(); buzz(); });
    $('flipNameBtn').addEventListener('click', () => {
      if (!flipSession) return;
      const r = flipSession.showWord($('flipNameInput').value);
      if (!r.ok) { alert('請輸入英文名字（只用英文字母）'); return; }
      $('flipNameInput').value = '';
      renderFlip(); buzz(); relayPushState();
    });
    $('flipNameInput').addEventListener('keydown', e => { if (e.key === 'Enter') $('flipNameBtn').click(); });
    $('flipWordWrap').addEventListener('click', () => {
      if (!flipSession) return;
      if (flipSession.phase === 'word') doFlip();
      else if (flipSession.phase === 'flipped') { flipSession.unflip(); renderFlip(); relayPushState(); }
    });
    $('flipPad').addEventListener('click', e => {
      const digitBtn = e.target.closest('[data-fdigit]');
      const actionBtn = e.target.closest('[data-faction]');
      if (!flipSession) return;
      if (digitBtn) {
        const r = flipSession.pushDigit(digitBtn.dataset.fdigit);
        if (!r.ok) buzz();
        renderFlipEntry();
        return;
      }
      if (actionBtn) {
        if (actionBtn.dataset.faction === 'clear') { flipSession.clearEntry(); renderFlipEntry(); }
        else if (actionBtn.dataset.faction === 'confirm') {
          const r = flipSession.confirmEntry();
          if (!r.ok) { buzz(); return; }
          flipPadOpen = false;
          renderFlip(); buzz(); relayPushState();
          if (settingsOpen) syncSettingsUI();
        }
      }
    });
    let lastTap = null;
    view.addEventListener('click', e => {
      if (!flipActive || !flipSession || flipSession.phase === 'flipped') return;
      if (e.target.closest('[data-fdigit],[data-faction],#flipNameBar,#flipWordWrap,#flipBack')) return;
      const now = performance.now();
      const lower = e.clientY > window.innerHeight * 0.45;
      if (lastTap && now - lastTap.at < 350 && lastTap.lower === lower) {
        lastTap = null;
        if (lower) { flipPadOpen = !flipPadOpen; if (!flipPadOpen) flipSession.clearEntry(); renderFlip(); }
        else { flipSession.showPreset(); flipPadOpen = false; renderFlip(); buzz(); relayPushState(); }
        return;
      }
      lastTap = { at: now, lower };
    });
    let twoTouch = null;
    view.addEventListener('touchstart', e => {
      if (e.touches.length === 3) { resetFlip(); buzz(); twoTouch = null; return; }
      if (e.touches.length === 2) twoTouch = { y: (e.touches[0].clientY + e.touches[1].clientY) / 2, at: performance.now() };
    }, { passive: true });
    view.addEventListener('touchmove', e => {
      if (!twoTouch || e.touches.length < 2) return;
      const cy = (e.touches[0].clientY + e.touches[1].clientY) / 2;
      if (performance.now() - twoTouch.at < 1500 && cy - twoTouch.y > 50) {
        twoTouch = null;
        openSettings();
      }
    }, { passive: true });
    view.addEventListener('touchend', () => { twoTouch = null; }, { passive: true });
  }

  // ---------- 心電感應（表演者端） ----------
  let guestActive = false;
  let guestSession = null;
  let guestDrawStrokes = [];
  let guestLastInputSeq = 0;
  let guestLastDrawSeq = 0;
  let guestConvincerReleased = false;
  let guestPullExtra = {};      // pull 帶回的秘密欄位（clients/voiceText/groupAnswers…，只表演者）
  let memoryTargetSel = null;   // 記憶竄改選定的目標觀眾 clientId // 本場已按「立即揭曉」放行（與伺服器旗標同步，開新場/結束重置）
  // 心電感應分頁（2026-12-22 使用者要求三體驗分開）：home 首頁三卡 / search / draw / photo 子頁
  let guestPage = 'home';
  function syncGuestSubStatus() {
    const on = !!guestSession && (guestSession.phase === 'connected' || guestSession.phase === 'received');
    document.querySelectorAll('.guestSubStatus').forEach(el => {
      el.textContent = guestStatusText();
      el.classList.toggle('on', on);
    });
  }
  function showGuestPage(page) {
    guestPage = page;
    const map = { home: 'guestHomePage', search: 'guestPageSearch', draw: 'guestPageDraw', photo: 'guestPagePhoto', trending: 'guestPageTrending', album: 'guestPageAlbum', memory: 'guestPageMemory', stopwatch: 'guestPageStopwatch', locktime: 'guestPageLocktime', group: 'guestPageGroup', mail: 'guestPageMail', think: 'guestPageThink' };
    Object.keys(map).forEach(k => { const el = $(map[k]); if (el) el.classList.toggle('open', k === page); });
    const back = $('guestBack');
    if (back) back.style.display = (page === 'home') ? '' : 'none';
    const view = $('guestView');
    if (view) view.scrollTop = 0;
    syncGuestSubStatus();
    if (page === 'draw') renderGuestDraw();
    if (page === 'mail') { renderMail(); refreshMailStatus(); }
  }

  let timeLockTimer = null, timeLockOffsetMin = 0;
  function renderTimeLock() {
    const d = new Date(Date.now() + timeLockOffsetMin * 60000);
    const wk = ['日','一','二','三','四','五','六'][d.getDay()];
    const de = $('timeLockDate'); if (de) de.textContent = (d.getMonth()+1) + '月' + d.getDate() + '日週' + wk;
    const te = $('timeLockTime'); const ts = d.getHours() + ':' + String(d.getMinutes()).padStart(2,'0'); if (te) te.textContent = ts; const sb = $('timeLockSBTime'); if (sb) sb.textContent = ts;
  }
  function openTimeLock(minutes) {
    const el = $('timeLock'); if (!el) return;
    // 倒轉先調快（現在＋設定分鐘）再倒回真實時間停；快進先調慢（現在－設定分鐘）再快進回真實時間停
    const off0 = Math.max(1, Math.min(60, minutes || S.guestLockOffset || 5));
    timeLockOffsetMin = S.timeMode === 'fast' ? -off0 : off0;
    el.style.display = 'block'; el.setAttribute('aria-hidden','false');
    buildFakeSB(el); syncFakeSBTime();
    renderTimeLock();
    if (el.dataset.bound) return; el.dataset.bound = '1';
    let downY = 0;
    el.addEventListener('contextmenu', e => e.preventDefault());
    el.addEventListener('pointerdown', e => {
      downY = e.clientY;
      const dir = S.timeMode === 'fast' ? 1 : -1;
      const limit = S.guestLockOffset;
      clearInterval(timeLockTimer);
      timeLockTimer = setInterval(() => {
        // 兩種模式都只往 0（真實現在）走，到 0 就停，最後顯示一律真實時間
        if (timeLockOffsetMin !== 0) {
          timeLockOffsetMin += timeLockOffsetMin > 0 ? -1 : 1;
          renderTimeLock();
        }
        if (timeLockOffsetMin === 0) { clearInterval(timeLockTimer); timeLockTimer = null; }
      }, 220);
    });
    const stop = e => {
      clearInterval(timeLockTimer); timeLockTimer = null;
      if (e && downY - e.clientY > 70) { el.style.display = 'none'; el.setAttribute('aria-hidden','true'); }
    };
    el.addEventListener('pointerup', stop);
    el.addEventListener('pointercancel', stop);
  }
  function guestProphecyPayload() {
    if (S.guestExperience === 'trending') return null; // v50 只推榜單，選的直接傳回
    if (S.guestExperience === 'think') {
      return GC ? GC.sanitizeProphecy({ text: '你想的是{詞}' }) : null;
    }
    return GC ? GC.sanitizeProphecy({ text: S.guestProphecyText, image: S.guestProphecyImage }) : null;
  }
  function guestThinkPayload() {
    if (!GC) return null;
    return { category: GC.normalizeThinkCategory(S.guestThinkCategory), items: GC.thinkListFor(S.guestThinkCategory, S.guestThinkText) };
  }
  function guestTrendingList() {
    if (!GC) return [];
    const list = GC.parseTrendingList(S.guestTrendingText);
    return list.length >= GC.TRENDING_MIN ? list : GC.DEFAULT_TRENDING.slice();
  }
  // 編碼提示（DEViOS 兩段揭曉）：排名 1–50 兩段式——十位數長脈衝、個位數短脈衝，
  // 中間停頓（第 37 名＝3 下長＋7 下短；個位 0 不播短、十位 0 不播長）。
  // 雙軌：navigator.vibrate（Android）＋ WebAudio 嗶聲（iPhone Safari 無 Vibration API，
  // 戴耳機聽嗶聲；長脈衝低音、短脈衝高音，音量低）。
  let pulseAudioCtx = null;
  function primePulseAudio() {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      if (!pulseAudioCtx) pulseAudioCtx = new AC();
      if (pulseAudioCtx.state === 'suspended') pulseAudioCtx.resume();
      return pulseAudioCtx;
    } catch (e) { return null; }
  }
  function playPulse(rank) {
    const n = Math.max(1, Math.min(52, Math.round(Number(rank) || 0)));
    if (!n) return;
    const tens = Math.floor(n / 10), ones = n % 10;
    // 脈衝序列：[長/短, ...]，長=380ms、短=120ms，同段間隔 180ms、段間停頓 450ms
    const seq = [];
    for (let i = 0; i < tens; i++) seq.push(true);
    for (let i = 0; i < ones; i++) seq.push(false);
    try {
      if (navigator.vibrate) {
        const pattern = [];
        seq.forEach((long, i) => {
          pattern.push(long ? 380 : 120);
          if (i < seq.length - 1) pattern.push(long && !seq[i + 1] ? 450 : 180);
        });
        navigator.vibrate(pattern);
      }
    } catch (e) {}
    const ctx = primePulseAudio();
    if (!ctx) return;
    try {
      let t = ctx.currentTime + 0.02;
      seq.forEach((long, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = long ? 660 : 990;
        const dur = long ? 0.34 : 0.1;
        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.exponentialRampToValueAtTime(0.05, t + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        osc.connect(gain); gain.connect(ctx.destination);
        osc.start(t); osc.stop(t + dur + 0.02);
        t += dur + (long && seq[i + 1] === false ? 0.45 : 0.18);
      });
    } catch (e) {}
  }
  function guestStatusText() {
    if (!guestSession) return '未開場';
    if (guestSession.phase === 'ended') return '本場已結束';
    if (guestSession.phase === 'received') return '已收到觀眾內容';
    if (guestSession.phase === 'connected') return '觀眾已連線';
    if (guestSession.phase === 'waiting') return '等待觀眾進場';
    return '未開場';
  }
  function renderGuestQr() {
    const box = $('guestQr');
    if (!box) return;
    if (!relayCode || !GC) { box.innerHTML = ''; $('guestCode').textContent = '------'; $('guestLink').textContent = ''; return; }
    const link = GC.buildGuestLink('https://g.guanxing.workers.dev', relayCode);
    $('guestCode').textContent = relayCode;
    $('guestLink').textContent = link;
    box.innerHTML = QRC ? (QRC.qrSvg(link, { px: 232 }) || '') : '';
  }
  function renderGuestDraw() {
    const cv = $('guestDrawCanvas');
    if (!cv) return;
    const c = cv.getContext('2d');
    c.fillStyle = '#fff';
    c.fillRect(0, 0, cv.width, cv.height);
    c.strokeStyle = '#1c1c1e';
    c.lineWidth = 5;
    c.lineCap = 'round';
    c.lineJoin = 'round';
    guestDrawStrokes.forEach(s => {
      if (!s.length) return;
      c.beginPath();
      s.forEach((p, i) => { const x = p.x * cv.width, y = p.y * cv.height; i ? c.lineTo(x, y) : c.moveTo(x, y); });
      c.stroke();
    });
  }
  function renderGuest() {
    if (!guestSession) return;
    const st = $('guestStatus');
    st.textContent = guestStatusText();
    syncGuestSubStatus();
    st.classList.toggle('on', guestSession.phase === 'connected' || guestSession.phase === 'received');
    document.querySelectorAll('[data-gexp]').forEach(b => b.classList.toggle('sel', b.dataset.gexp === S.guestExperience));
    document.querySelectorAll('[data-greveal]').forEach(b => b.classList.toggle('sel', b.dataset.greveal === S.guestRevealMode));
    // convincer 開關：只在 page 揭曉有效；口頭模式停用並註明不適用
    const convToggle = $('guestConvincerToggle');
    if (convToggle) {
      const pageMode = S.guestRevealMode === 'page';
      convToggle.checked = S.guestConvincer !== false;
      convToggle.disabled = !pageMode;
      const row = $('guestConvincerRow');
      if (row) row.classList.toggle('off', !pageMode);
      const hint = $('guestConvincerHint');
      if (hint) hint.textContent = !pageMode
        ? '口頭說出模式不適用（預言不會出現在觀眾頁面）'
        : (S.guestConvincer !== false
          ? '觀眾第一次搜尋不會揭曉，請他換個詞再搜一次，第二次才出現預言'
          : '觀眾第一次搜尋就揭曉預言');
    }
    // 第一次搜尋被擋下：搜尋詞照常大字顯示（下方），另提示換詞＋救場按鈕
    const convincerBlocked = S.guestRevealMode === 'page' && S.guestConvincer !== false
      && !guestConvincerReleased && guestLastInputSeq === 1
      && guestSession.phase !== 'ended' && guestSession.phase !== 'idle';
    const blockedHint = $('guestConvincerBlocked');
    if (blockedHint) blockedHint.style.display = convincerBlocked ? '' : 'none';
    const releaseBtn = $('guestReleaseBtn');
    if (releaseBtn) releaseBtn.style.display = convincerBlocked ? '' : 'none';
    const mask = $('guestMaskText');
    const secret = $('guestSecretText');
    const area = $('guestRevealArea');
    const veil = $('guestDrawVeil');
    if (mask && secret && area) {
      if (guestSession.receivedWord) { mask.textContent = '觀眾想的是'; secret.textContent = guestSession.receivedWord; area.classList.add('showing'); }
      else if (guestDrawStrokes.length) { mask.textContent = '已收到塗鴉'; secret.textContent = '觀眾的塗鴉在下方'; area.classList.add('showing'); }
      else { mask.textContent = guestSession.phase === 'waiting' ? '等待觀眾進場…' : '尚未收到內容'; secret.textContent = ''; area.classList.remove('showing'); }
    }
    if (veil) {
      veil.textContent = guestDrawStrokes.length ? '' : '尚未收到塗鴉';
      veil.classList.toggle('showing', guestDrawStrokes.length > 0);
    }
    keepAwake(); syncPerfChecklist(); const fnT=$('fakeNotifToggle'); if(fnT){ fnT.checked=S.fakeNotif!==false; if(!fnT.dataset.bound){fnT.dataset.bound='1'; fnT.addEventListener('change',()=>{S.fakeNotif=fnT.checked;save();});} }
    document.querySelectorAll('[data-fndelay]').forEach(b=>{ b.classList.toggle('sel',Number(b.dataset.fndelay)===(Number(S.fakeNotifDelay)||0)); if(!b.dataset.bound){b.dataset.bound='1'; b.addEventListener('click',()=>{S.fakeNotifDelay=Number(b.dataset.fndelay);save();renderGuest();});} });
    const pulseToggle = $('guestPulseToggle');
    if (pulseToggle) pulseToggle.checked = S.guestPulse !== false;
    document.querySelectorAll('[data-gthink]').forEach(b => b.addEventListener('click', async () => {
      S.guestThinkCategory = b.dataset.gthink; save(); primePulseAudio();
      renderGuest(); buzz();
      if (S.guestExperience === 'think') await guestPush('experience', { experience: 'think', revealMode: 'page' });
    }));
    const thinkInputEl = $('guestThinkInput');
    if (thinkInputEl) thinkInputEl.addEventListener('input', () => { if (S.guestThinkCategory !== 'custom') return; S.guestThinkText = thinkInputEl.value.slice(0, 2000); save(); syncThinkHint(); });
    const thinkPushBtn = $('guestThinkPushBtn');
    if (thinkPushBtn) thinkPushBtn.addEventListener('click', async () => {
      if (S.guestThinkCategory === 'custom') S.guestThinkText = $('guestThinkInput').value.slice(0, 2000);
      save();
      if (guestSession) guestSession.setProphecy(null);
      const r = await guestPush('experience', { experience: 'think', revealMode: 'page', think: guestThinkPayload(), clearProphecy: true });
      if (r && r.ok) buzz();
      renderGuest(); syncSettingsUI();
    });
    const thinkOverlay = $('guestThinkImgOverlay');
    if (thinkOverlay) thinkOverlay.addEventListener('click', () => thinkOverlay.classList.remove('open'));
    const trendInput = $('guestTrendingInput');
    if (trendInput && document.activeElement !== trendInput) {
      trendInput.value = S.guestTrendingText || (GC ? GC.DEFAULT_TRENDING.join('\n') : '');
    }
    const trendProphecy = $('guestTrendingProphecyInput');
    if (trendProphecy && document.activeElement !== trendProphecy) {
      trendProphecy.value = S.guestTrendingProphecy || (GC ? GC.DEFAULT_TRENDING_PROPHECY : '');
    }
    syncTrendingHint();
    const tMask = $('guestTrendingMaskText');
    const tSecret = $('guestTrendingSecretText');
    const tArea = $('guestTrendingRevealArea');
    if (tMask && tSecret && tArea) {
      if (guestSession.receivedWord && guestSession.receivedRank && S.guestExperience === 'trending') {
        tMask.textContent = '觀眾選的電影';
        tSecret.textContent = '第 ' + guestSession.receivedRank + ' 名 · ' + guestSession.receivedWord;
        tArea.classList.add('showing');
      } else {
        tMask.textContent = guestSession.phase === 'waiting' ? '等待觀眾進場…' : '尚未收到選片';
        tSecret.textContent = '';
        tArea.classList.remove('showing');
      }
    }
    const albumInput = $('guestAlbumCardInput');
    if (albumInput && document.activeElement !== albumInput) albumInput.value = S.guestAlbumCard || '';
    syncAlbumPos();
    const aMask = $('guestAlbumMaskText');
    const aSecret = $('guestAlbumSecretText');
    const aArea = $('guestAlbumRevealArea');
    if (aMask && aSecret && aArea) {
      if (guestSession.receivedWord && guestSession.receivedRank && S.guestExperience === 'album') {
        aMask.textContent = '觀眾停下的數字';
        aSecret.textContent = '停在 ' + guestSession.receivedRank + (S.guestAlbumCard ? ' · ' + S.guestAlbumCard : '');
        aArea.classList.add('showing');
      } else {
        aMask.textContent = guestSession.phase === 'waiting' ? '等待觀眾進場…' : '尚未停下';
        aSecret.textContent = '';
        aArea.classList.remove('showing');
      }
    }
    // 想任何東西
    document.querySelectorAll('[data-gthink]').forEach(b => b.classList.toggle('sel', b.dataset.gthink === S.guestThinkCategory));
    const thinkInput = $('guestThinkInput');
    if (thinkInput && GC) {
      const isCustom = S.guestThinkCategory === 'custom';
      thinkInput.readOnly = !isCustom;
      if (document.activeElement !== thinkInput || !isCustom) {
        thinkInput.value = isCustom ? (S.guestThinkText || '') : GC.thinkDefaultList(S.guestThinkCategory).join('\n');
      }
    }
    const thinkProphecy = $('guestThinkProphecyInput');
    if (thinkProphecy && document.activeElement !== thinkProphecy) thinkProphecy.value = S.guestThinkProphecy || (GC ? GC.DEFAULT_THINK_PROPHECY : '');
    syncThinkHint();
    const thMask = $('guestThinkMaskText'), thSecret = $('guestThinkSecretText'), thArea = $('guestThinkRevealArea');
    if (thMask && thSecret && thArea) {
      if (guestSession.receivedWord && S.guestExperience === 'think') {
        thMask.textContent = '觀眾想的是';
        thSecret.textContent = guestSession.receivedWord;
        thArea.classList.add('showing');
      } else {
        thMask.textContent = guestSession.phase === 'waiting' ? '等待觀眾進場…' : '尚未收到';
        thSecret.textContent = '';
        thArea.classList.remove('showing');
      }
    }
    renderGuestNew();
    renderGuestQr();
    renderGuestDraw();
  }
  // 六項新體驗表演者端渲染（記憶竄改/秒表/語音/時間/團體預言）
  function renderGuestNew() {
    const g = guestPullExtra || {};
    // 語音聽到的詞
    const heard = $('guestVoiceHeard');
    const freezeBtn = $('guestVoiceFreezeBtn');
    if (heard) {
      const show = S.guestVoiceMode || g.voiceMode;
      heard.style.display = show ? '' : 'none';
      if (freezeBtn) freezeBtn.style.display = show ? '' : 'none';
      if (show) heard.textContent = '語音聽到：' + (g.voiceText || '（還沒聽到，請觀眾點麥克風說話）') + (g.voiceFrozen ? '（已凍結）' : '');
    }
    const vt = $('guestVoiceToggle');
    if (vt && document.activeElement !== vt) vt.checked = S.guestVoiceMode === true || g.voiceMode === true;
    // 記憶竄改加入名單
    const list = $('guestMemoryClients');
    if (list) {
      const clients = g.clients && typeof g.clients === 'object' ? Object.keys(g.clients) : [];
      const target = memoryTargetSel || g.memoryTarget || null;
      list.innerHTML = clients.length ? '' : '<div class="guestSmall">等待觀眾進場…</div>';
      clients.forEach((id, i) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'guestClientBtn' + (id === target ? ' sel' : '');
        b.dataset.client = id;
        b.textContent = '觀眾 ' + (i + 1) + (id === target ? '（目標：少看星形）' : '（完整版 5 個）');
        b.addEventListener('click', () => { memoryTargetSel = id; renderGuest(); buzz(); });
        list.appendChild(b);
      });
      const ms = $('guestMemoryStatus');
      if (ms) ms.textContent = g.memoryRevealed ? '已揭曉：目標觀眾畫面補上星形。' : target ? '目標已指定，按推送後全場看符號。' : '先點一位目標觀眾。';
    }
    // 秒表
    const swIn = $('guestStopwatchTargetInput');
    if (swIn && document.activeElement !== swIn) swIn.value = String(S.guestStopwatchTarget).padStart(2, '0');
    const swMask = $('guestStopwatchMaskText'), swSecret = $('guestStopwatchSecretText'), swArea = $('guestStopwatchRevealArea');
    if (swMask && swSecret && swArea) {
      if (guestSession && guestSession.receivedWord && S.guestExperience === 'stopwatch') {
        swMask.textContent = '觀眾停下的尾數';
        swSecret.textContent = guestSession.receivedWord;
        swArea.classList.add('showing');
      } else {
        swMask.textContent = '尚未按停';
        swSecret.textContent = '';
        swArea.classList.remove('showing');
      }
    }
    // 時間
    const lockIn = $('guestLockOffsetInput');
    if (lockIn && document.activeElement !== lockIn) lockIn.value = S.guestLockOffset;
    const lockStatus = $('guestLockStatus');
    if (lockStatus) lockStatus.textContent = g.lockOffset ? '已推送：慢 ' + g.lockOffset + ' 分鐘，觀眾輕點後逐分鐘跳回。' : '';
    // 團體預言
    const gf = $('guestGroupForceInput');
    if (gf && document.activeElement !== gf) gf.value = S.guestGroupForce || '紅心K';
    const steps = $('guestGroupSteps');
    if (steps && GC) {
      const answers = Array.isArray(g.groupAnswers) ? g.groupAnswers : [];
      const force = g.groupForce || S.guestGroupForce || '紅心K';
      const guide = [
        '第 1 位：請他選一張牌（紅牌黑牌都可以）。預言 2 已在他選之前封存。',
        '第 2 位：請他選一張牌（單數雙數都可以）。預言 3 已封存。',
        '第 3 位：請他選一張人頭牌（叛逆選數字牌也行）。預言 1 開演前就封存了強迫牌 ' + force + '。'
      ];
      steps.innerHTML = '';
      guide.forEach((text, i) => {
        const div = document.createElement('div');
        div.className = 'guestGroupStep' + (answers[i] ? ' done' : '');
        div.innerHTML = text + (answers[i] ? '<br>他選了：<b>' + answers[i] + '</b>' : '');
        steps.appendChild(div);
      });
      const rt = $('guestGroupRevealText');
      if (rt) {
        if (g.groupRevealed && answers.length >= 3) {
          const props = GC.groupProphecyFor(answers, force);
          rt.innerHTML = props.map(p => '第 ' + p.audience + ' 位的預言（第 ' + p.sealedBefore + ' 位選之前封存）：<b>' + p.prophecy + '</b>').join('<br>');
        } else rt.textContent = answers.length >= 3 ? '三位都選好了，可以三段揭曉。' : '已收到 ' + answers.length + ' / 3 位。';
      }
    }
  }
  function syncAlbumPos() {
    const el = $('guestAlbumPos');
    const input = $('guestAlbumCardInput');
    if (!el || !input || !GC) return;
    const pos = GC.mnemonicaPosition(input.value);
    el.innerHTML = pos
      ? '這張牌在牌疊第 <b>' + pos + '</b> 張'
      : '選好牌，這裡顯示它在牌疊的位置';
  }
  function syncTrendingHint() {
    const hint = $('guestTrendingHint');
    const input = $('guestTrendingInput');
    if (!hint || !input || !GC) return;
    const list = GC.parseTrendingList(input.value);
    hint.textContent = list.length >= GC.TRENDING_MIN
      ? '目前 ' + list.length + ' 部（空行與重複自動略過，上限 ' + GC.TRENDING_LIMIT + ' 部）'
      : '至少要 ' + GC.TRENDING_MIN + ' 部，目前只有 ' + list.length + ' 部，不足時推送會用預設清單';
    hint.style.color = list.length >= GC.TRENDING_MIN ? '' : '#b25000';
  }
  function syncThinkHint() {
    const hint = $('guestThinkHint');
    if (!hint || !GC) return;
    const custom = GC.parseThinkList(S.guestThinkText);
    const list = GC.thinkListFor(S.guestThinkCategory, S.guestThinkText);
    hint.textContent = S.guestThinkCategory === 'custom'
      ? (custom.length >= GC.THINK_MIN
        ? '目前用自訂清單 ' + custom.length + ' 個（上限 ' + GC.THINK_LIMIT + ' 個）'
        : '自訂清單至少 ' + GC.THINK_MIN + ' 個，目前 ' + custom.length + ' 個')
      : '目前用「' + (GC.THINK_CATEGORY_LABELS[S.guestThinkCategory] || '') + '」預設清單 ' + list.length + ' 個';
  }
  async function guestPush(action, extra) {
    if (!relayCode) return null;
    const payload = Object.assign({ action }, extra || {});
    // convincer 旗標隨 start/experience/prophecy 一律帶上（伺服器端把關，觀眾端舊 JS 不受影響）
    if (['start', 'experience', 'prophecy'].includes(action) && payload.convincer == null) {
      payload.convincer = S.guestConvincer !== false;
    }
    // 電影讀心：清單隨 start/experience/prophecy 帶上；固定頁面揭曉、convincer 不適用
    if (['start', 'experience', 'prophecy'].includes(action)
      && (payload.experience === 'trending' || S.guestExperience === 'trending')) {
      if (payload.trending == null) payload.trending = guestTrendingList();
      payload.revealMode = 'page';
      payload.convincer = false;
    }
    if (['start', 'experience', 'prophecy'].includes(action)
      && (payload.experience === 'think' || S.guestExperience === 'think')) {
      if (payload.think == null) payload.think = guestThinkPayload();
      payload.revealMode = 'page';
      payload.convincer = false;
    }
    if (['start', 'experience', 'prophecy', 'album', 'memory', 'stopwatch', 'locktime', 'group'].includes(action)
      && (['album', 'memory', 'stopwatch', 'locktime', 'group'].includes(payload.experience) || ['album', 'memory', 'stopwatch', 'locktime', 'group'].includes(S.guestExperience))) {
      payload.revealMode = 'page';
      payload.convincer = false;
    }
    return relayPush('guest', payload);
  }
  async function startGuestRound() {
    if (!GC) return;
    if (!relayCode) {
      await createSession();
      if (!relayCode) return;
    }
    guestSession = GC.createPerformerSession({ code: relayCode, experience: S.guestExperience, revealMode: S.guestRevealMode, prophecy: guestProphecyPayload() });
    guestSession.start(relayCode);
    guestDrawStrokes = [];
    aiPhotoState = 'idle';
    renderAiPhoto();
    guestLastInputSeq = 0;
    guestConvincerReleased = false;
    guestLastDrawSeq = seqs.strokes || 0;
    await guestPush('start', { experience: S.guestExperience, revealMode: S.guestRevealMode, prophecy: guestProphecyPayload() });
    renderGuest();
    relayPushState();
  }
  async function endGuestRound() {
    await guestPush('end');
    if (guestSession) guestSession.end();
    guestDrawStrokes = [];
    guestConvincerReleased = false;
    renderGuest();
    relayPushState();
    if (settingsOpen) syncSettingsUI();
  }
  function enterGuest() {
    if (!GC) return;
    exitCharge(); exitAiPhone();
    exitWall();
    exitNumber();
    
    exitFlip();
    guestActive = true;
    setThemeColor('#f7f7f9');
    $('guestView').classList.add('open');
    showGuestPage('home');
    if (!guestSession || guestSession.phase === 'ended' || guestSession.phase === 'idle') {
      startGuestRound();
    } else {
      renderGuest();
    }
    relayPushState();
  }
  function exitGuest() {
    guestActive = false;
    aiActive = false;
    const el = $('guestView');
    if (el) el.classList.remove('open');
  }
  // email 預言（主畫面獨立卡）：沿用 guestView 內的 email 預言頁，不開心電感應場次
  function enterMail() {
    exitCharge(); exitAiPhone();
    exitWall();
    exitNumber();
    exitFlip();
    guestActive = true;
    aiActive = false;
    setThemeColor('#f7f7f9');
    $('guestView').classList.add('open');
    showGuestPage('mail');
    if (!relayCode || !relayToken) createSession();
    relayPushState();
  }
  function mailHomeStatusText() {
    if (!mailState) return '目前場次：未建立';
    const stats = (mailStatusData && mailStatusData.stats) || null;
    if (mailState.locked) return '目前場次：已送出' + (stats ? ' · 已寄出 ' + stats.sent + ' 人' : '');
    if (stats && stats.sent) return '目前場次：已寄出 ' + stats.sent + ' 人 · 未送出';
    if (stats && stats.registered) return '目前場次：已登記 ' + stats.registered + ' 人 · 未送出';
    return '目前場次：已建立 · 未送出';
  }

  // ---------- AI 讀心（沿用心電感應連線） ----------
  let aiActive = false;
  let aiPhotoSeq = 0;
  let aiPhotoState = 'idle';

  function aiStatusText() {
    if (aiPhotoState === 'processing') return '照片判讀中';
    if (aiPhotoState === 'done') return '照片判讀完成';
    if (aiPhotoState === 'fallback') return '備援判讀（AI 未連上）';
    return guestStatusText();
  }
  function enterAi() {
    if (!GC || !AC) return;
    S.guestExperience = 'photo';
    save();
    aiActive = true;
    enterGuest();
    aiActive = true; // enterGuest 內的 exit 路徑不影響；確保旗標
    showGuestPage('photo');
    guestPush('experience', { experience: 'photo', revealMode: S.guestRevealMode });
    renderGuest();
    renderAiPhoto();
  }
  function renderAiPhoto() {
    const mask = $('aiPhotoMask');
    const linesEl = $('aiPhotoLines');
    const statusEl = $('aiPhotoStatus');
    const area = $('aiPhotoArea');
    if (!mask || !linesEl) return;
    if (aiPhotoState === 'processing') {
      mask.textContent = '照片判讀中…';
      linesEl.innerHTML = '';
      if (area) area.classList.remove('showing');
      if (statusEl) statusEl.textContent = '觀眾已上傳照片，AI 判讀中';
      return;
    }
    if (aiPhotoState === 'done' || aiPhotoState === 'fallback') {
      mask.textContent = '照片判讀結果';
      if (area) area.classList.add('showing');
      return;
    }
    mask.textContent = '尚未收到照片判讀';
    linesEl.innerHTML = '';
    if (area) area.classList.remove('showing');
    if (statusEl) statusEl.textContent = '';
  }
  function applyAiPull(d) {
    if (!guestActive || !d || !d.ai) return;
    const photo = d.ai.photo || {};
    if (photo.seq && photo.seq !== aiPhotoSeq) {
      aiPhotoSeq = photo.seq;
      aiPhotoState = photo.status || 'idle';
      if (photo.status === 'done' || photo.status === 'fallback') {
        const lines = photo.fallback || !photo.result
          ? (AC ? AC.fallbackPhotoReading().lines : [])
          : (AC ? AC.photoResultLines(photo.result) : []);
        const linesEl = $('aiPhotoLines');
        linesEl.innerHTML = '';
        lines.forEach(line => {
          const div = document.createElement('div');
          div.textContent = line;
          linesEl.appendChild(div);
        });
        const statusEl = $('aiPhotoStatus');
        if (statusEl) statusEl.innerHTML = photo.fallback
          ? '<span class="aiFallbackTag">AI 未連上（' + (photo.reason === 'no-key' ? '缺 GEMINI_API_KEY' : photo.reason || '備援') + '），已改用備援判讀</span>'
          : 'AI 判讀完成，照片未儲存';
        buzz();
      }
      renderAiPhoto();
      if (settingsOpen) syncSettingsUI();
    }
  }
  function bindAi() {
    const area = $('aiPhotoArea');
    if (!area) return;
  }

  // 生日個人化揭曉文案：本地模板先行，AI 回來再換上（失敗維持模板，揭曉不受影響）
  let numberAiCopyKey = null;
  function fillBirthdayAiCopy(result) {
    const el = $('numberAiCopy');
    if (!el || !AC || !result || result.month == null) return;
    const key = result.month + '-' + result.day;
    const facts = AC.birthdayFacts(result.month, result.day);
    el.textContent = AC.templateCopy(facts);
    if (numberAiCopyKey === key) return;
    numberAiCopyKey = key;
    fetch('https://doodle-morph.guanxing.workers.dev/api/ai-birthday', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ month: result.month, day: result.day, facts })
    }).then(r => r.json()).then(d => {
      if (d && d.ok && d.copy && $('numberAiCopy')) $('numberAiCopy').textContent = d.copy;
    }).catch(() => {});
  }
  let fakeNotifTimer=null, fakeNotifDrawAt=0, fakeNotifSeq=0;
  function hideFakeNotif(){
    fakeNotifSeq++; // 作廢所有已排程的顯示/收回，避免切頁後又冒出來
    clearTimeout(fakeNotifTimer); fakeNotifTimer=null;
    const el=$('fakeNotif'); if(el) el.classList.remove('show');
  }
  function showFakeNotif(text){
    if (S.fakeNotif === false || !IS_PERFORMER) return;
    const el=$('fakeNotif'), body=$('fakeNotifBody'); if(!el||!body) return;
    const delay=Math.max(0,Number(S.fakeNotifDelay)||0)*1000;
    const seq=++fakeNotifSeq;
    clearTimeout(fakeNotifTimer);
    fakeNotifTimer=setTimeout(()=>{ if(seq!==fakeNotifSeq) return;
      body.textContent=text; el.classList.add('show');
      fakeNotifTimer=setTimeout(()=>{ if(seq===fakeNotifSeq) hideFakeNotif(); },3000); },delay);
  }
  document.addEventListener('visibilitychange',()=>{ if(document.visibilityState!=='visible') hideFakeNotif(); });
  window.addEventListener('pagehide',hideFakeNotif);
  let wakeLockObj=null;
  async function keepAwake(){ try{ if(navigator.wakeLock && !wakeLockObj){ wakeLockObj=await navigator.wakeLock.request('screen'); wakeLockObj.addEventListener('release',()=>{wakeLockObj=null;}); } }catch(e){} }
  document.addEventListener('visibilitychange',()=>{ if(document.visibilityState==='visible') keepAwake(); });
  window.addEventListener('online',()=>showFakeNotif('網路已恢復'));
  window.addEventListener('offline',()=>showFakeNotif('目前離線：本機效果可用，觀眾連線需網路'));
  function recordAnswer(text){ try{ const k='doodle-morph-ans-history'; const arr=JSON.parse(localStorage.getItem(k)||'[]'); arr.unshift({t:Date.now(),v:String(text)}); localStorage.setItem(k,JSON.stringify(arr.slice(0,30))); }catch(e){} }
  function syncPerfChecklist(){
    document.body.classList.toggle('perfMode', !!S.perfMode);
    const pm=$('perfModeToggle'); if(pm){ pm.checked=!!S.perfMode; if(!pm.dataset.bound){pm.dataset.bound='1'; pm.addEventListener('change',()=>{S.perfMode=pm.checked;save();syncPerfChecklist();});} }
    const net=$('chkNet'); if(net) net.textContent=navigator.onLine?'已連線':'離線（本機效果可用）';
    const bat=$('chkBatt'); if(bat) bat.textContent=(typeof realBatteryPct==='number'?realBatteryPct+'%':'—');
    const vol=$('chkVol'); if(vol) vol.textContent=(window.Capacitor)?'原生可用':'網頁版無音量鍵';
    const list=$('ansHistoryList');
    if(list){ let arr=[]; try{arr=JSON.parse(localStorage.getItem('doodle-morph-ans-history')||'[]');}catch(e){}
      list.innerHTML=arr.length?arr.map(x=>'<div class="iosRow"><span class="grow">'+String(x.v).replace(/</g,'&lt;')+'</span><span class="val">'+new Date(x.t).toLocaleTimeString('zh-TW',{hour:'2-digit',minute:'2-digit'})+'</span></div>').join(''):'<div class="iosRow"><span class="grow">尚無紀錄</span></div>'; }
    const clr=$('ansHistoryClear'); if(clr&&!clr.dataset.bound){clr.dataset.bound='1'; clr.addEventListener('click',()=>{try{localStorage.removeItem('doodle-morph-ans-history');}catch(e){} syncPerfChecklist();});}
  }
  function applyGuestPull(d) {
    if (!guestActive || !guestSession || !d) return;
    const g = d.guest || {};
    guestPullExtra = g;
    // 單向同步：本場放行後不被舊 pull 翻回（重置靠開新場/結束本場）
    if (g.convincerReleased === true) guestConvincerReleased = true;
    if (g.seenAt) guestSession.guestJoined(g.seenAt);
    if (g.input && g.inputSeq > guestLastInputSeq) {
      guestLastInputSeq = g.inputSeq;
      const r = guestSession.receiveSearch(g.input.word, g.inputSeq, g.seenAt, g.input.rank);
      if (r.ok) {
        if (guestSession.receivedWord) { showFakeNotif(guestSession.receivedWord); recordAnswer(guestSession.receivedWord); }
        if (g.experience === 'trending' || g.experience === 'think' || g.input.rank) {
          // 編碼提示開：脈衝次數編碼排名；關：不嗶不震（搜尋預言原有震動照舊，走下方 buzz）
          if (S.guestPulse !== false && guestSession.receivedRank) playPulse(guestSession.receivedRank);
        } else buzz();
      }
    }
    if (d.strokesSeq > guestLastDrawSeq && d.strokesBy !== CLIENT_ID) {
      guestLastDrawSeq = d.strokesSeq;
      guestDrawStrokes = d.strokes || [];
      if (guestDrawStrokes.length) { guestSession.receiveDraw(d.strokesSeq, g.seenAt); buzz(); if (Date.now()-fakeNotifDrawAt>15000){ fakeNotifDrawAt=Date.now(); showFakeNotif('觀眾開始畫圖了'); } }
    }
    renderGuest();
    if (settingsOpen) syncSettingsUI();
  }
  // 撲克牌快速選項（2026-12-22 使用者手機實測要求）：點花色＋點數自動把預言欄填成
  // 「你會選擇{花色}{點數}」，不用自己打字；再點別的即時更新，手改預言欄清除高亮。
  const CARD_QUICK_SUITS = [['♠', '黑桃', false], ['♥', '紅心', true], ['♦', '方塊', true], ['♣', '梅花', false]];
  const CARD_QUICK_RANKS = ['A', 'K', 'Q', 'J', '10', '9', '8', '7', '6', '5', '4', '3', '2'];
  function bindCardQuick(containerId, inputId, onPick) {
    const box = $(containerId);
    const input = $(inputId);
    if (!box || !input || box.dataset.bound) return;
    box.dataset.bound = '1';
    let suit = null, rank = null;
    const label = document.createElement('div');
    label.className = 'cqLabel';
    label.textContent = '撲克牌快速選項：點花色＋點數，預言自動填好';
    box.appendChild(label);
    const suitRow = document.createElement('div');
    suitRow.className = 'cqSuits';
    const suitBtns = CARD_QUICK_SUITS.map(([sym, name, red]) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = sym + ' ' + name;
      b.dataset.cqsuit = name;
      if (red) b.classList.add('red');
      b.addEventListener('click', () => { suit = name; apply(); buzz(); });
      suitRow.appendChild(b);
      return b;
    });
    box.appendChild(suitRow);
    const rankGrid = document.createElement('div');
    rankGrid.className = 'cqRanks';
    const rankBtns = CARD_QUICK_RANKS.map(r => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = r;
      b.dataset.cqrank = r;
      b.addEventListener('click', () => { rank = r; apply(); buzz(); });
      rankGrid.appendChild(b);
      return b;
    });
    box.appendChild(rankGrid);
    function generated() { return suit && rank ? '你會選擇' + suit + rank : null; }
    function renderSel() {
      suitBtns.forEach(b => b.classList.toggle('sel', b.dataset.cqsuit === suit));
      rankBtns.forEach(b => b.classList.toggle('sel', b.dataset.cqrank === rank));
    }
    function apply() {
      renderSel();
      const text = generated();
      if (text) {
        input.value = text;
        if (onPick) onPick(text);
      }
    }
    // 預言欄手改（與快速選項產生的文字不同）→ 清除高亮與選擇
    input.addEventListener('input', () => {
      if (input.value !== generated()) { suit = null; rank = null; renderSel(); }
    });
    // 欄位已是快速選項格式（例如上次存的預言）→ 對應按鈕先高亮
    const m = /^你會選擇(黑桃|紅心|方塊|梅花)(A|K|Q|J|10|[2-9])$/.exec((input.value || '').trim());
    if (m) { suit = m[1]; rank = m[2]; renderSel(); }
  }
  // ---------- email 預言（英杰郵件預言＋PES 全場登記） ----------
  // 圖片由本機 canvas 繪製 PNG 上傳伺服器（Worker 無字型，中文靠手機系統字）；
  // 伺服器管三態與鎖定。場次狀態存 localStorage，關掉 App 回來還在（1 小時效期）。
  const MAIL_STORE_KEY = 'doodle-morph-mail';
  const MAIL_SETTINGS_KEY = 'doodle-morph-mail-settings';
  let mailSettings = { senderName: 'Nick', senderEmail: '', replyTo: '', subject: '預言（不要提前點開）', body: '$Spectator 您好：\n\n這是預先準備的魔術預言。\n\n在魔術表演結束前，請務必保持密封，切勿提前開啟。' };
  try { mailSettings = Object.assign(mailSettings, JSON.parse(localStorage.getItem(MAIL_SETTINGS_KEY) || '{}')); } catch (e) {}
  let mailState = null;       // { campId, token, performerToken, style, createdAt, locked, answer }
  let mailStatusData = null;  // 伺服器名單/統計
  let mailPhotoImg = null;    // 手持自拍款背景照片（HTMLImageElement）
  let mailPollTimer = null;
  try { mailState = JSON.parse(localStorage.getItem(MAIL_STORE_KEY) || 'null'); } catch (e) { mailState = null; }
  function saveMailState() {
    try {
      if (mailState) localStorage.setItem(MAIL_STORE_KEY, JSON.stringify(mailState));
      else localStorage.removeItem(MAIL_STORE_KEY);
    } catch (e) {}
  }
  function mailLink(path) { return 'https://doodle-morph.guanxing.workers.dev' + path; }
  function mailFmtTime(ts) {
    if (!ts) return '';
    const d = new Date(ts);
    const p = n => String(n).padStart(2, '0');
    return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }
  // --- 圖片繪製（預言圖 720×900、救場圖 720×420 PNG） ---
  function mailWrapLines(c, text, maxWidth) {
    const lines = [];
    let line = '';
    for (const ch of String(text)) {
      if (c.measureText(line + ch).width > maxWidth && line) { lines.push(line); line = ch; }
      else line += ch;
    }
    if (line) lines.push(line);
    return lines;
  }
  function mailFitFont(c, text, maxWidth, startSize, weight) {
    let size = startSize;
    while (size > 28) {
      c.font = (weight || 800) + ' ' + size + 'px "PingFang TC","Microsoft JhengHei",sans-serif';
      if (mailWrapLines(c, text, maxWidth).length <= 3) break;
      size -= 8;
    }
    return size;
  }
  // 救場圖：純文字調皮版（提前點開的人之後一直只看到這段文字、看不到預言）
  function drawMailRescue(c, W, H) {
    c.fillStyle = '#ffffff'; c.fillRect(0, 0, W, H);
    c.fillStyle = '#1c1c1e'; c.textAlign = 'center';
    c.font = '800 56px "PingFang TC","Microsoft JhengHei",sans-serif';
    c.fillText('就跟你說不要提前打開了', W / 2, 150);
    c.font = '600 38px "PingFang TC","Microsoft JhengHei",sans-serif';
    c.fillText('偷看的人，看不到預言了', W / 2, 230);
  }
  // 時鐘款寫實底圖（720x900 無針鬧鐘床頭櫃場景，JPEG q80 內嵌，約 82KB）
  // 錶面量測：中心點 (367.5, 553.6)、內圈半徑約 162（數字圈約 137）
  const MAIL_CLOCK_BG = 'data:image/jpeg;base64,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';
  let mailClockBgImg = null;
  const mailClockBgReady = new Promise(resolve => {
    try {
      const img = new Image();
      img.onload = () => { mailClockBgImg = img; resolve(true); try { renderMailPreview(); } catch (e) {} };
      img.onerror = () => resolve(false);
      img.src = MAIL_CLOCK_BG;
    } catch (e) { resolve(false); }
  });
  function drawMailClockHand(c, cx, cy, angle, len, wBase) {
    const dx = Math.sin(angle), dy = -Math.cos(angle);
    const px = Math.cos(angle), py = Math.sin(angle);
    const tail = 20;
    c.beginPath();
    c.moveTo(cx - dx * tail, cy - dy * tail);
    c.lineTo(cx + px * wBase / 2, cy + py * wBase / 2);
    c.lineTo(cx + dx * len, cy + dy * len);
    c.lineTo(cx - px * wBase / 2, cy - py * wBase / 2);
    c.closePath(); c.fill();
  }
  function drawMailClock(c, W, H, answer) {
    const t = GC ? GC.parseClockAnswer(answer) : null;
    if (mailClockBgImg) c.drawImage(mailClockBgImg, 0, 0, W, H);
    else { c.fillStyle = '#f2ede2'; c.fillRect(0, 0, W, H); }
    const cx = 367.5, cy = 553.6; // 底圖錶面中心（實測）
    if (t) {
      const ha = ((t.h % 12) + t.m / 60) * Math.PI / 6;
      const ma = t.m * Math.PI / 30;
      c.save();
      c.shadowColor = 'rgba(0,0,0,.35)'; c.shadowBlur = 4; c.shadowOffsetX = 2; c.shadowOffsetY = 3;
      c.fillStyle = '#1a1712';
      drawMailClockHand(c, cx, cy, ha, 94, 17);   // 時針：短粗黑針
      drawMailClockHand(c, cx, cy, ma, 134, 12);  // 分針：長細黑針，針尖到數字圈內
      c.restore();
    }
    c.fillStyle = '#1a1712'; c.beginPath(); c.arc(cx, cy, 10, 0, Math.PI * 2); c.fill();
    c.fillStyle = 'rgba(255,255,255,.35)'; c.beginPath(); c.arc(cx - 3, cy - 3, 3.5, 0, Math.PI * 2); c.fill();
    // 底下不用時間數字膠囊，看針就懂
  }
  // 黑板數字款底圖（900x720 橫式簡單黑板、無膠帶，JPEG q80 內嵌）
  const MAIL_BOARD_BG = 'data:image/jpeg;base64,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';
  let mailBoardBgImg = null;
  const mailBoardBgReady = new Promise(resolve => {
    try {
      const img = new Image();
      img.onload = () => { mailBoardBgImg = img; resolve(true); try { renderMailPreview(); } catch (e) {} };
      img.onerror = () => resolve(false);
      img.src = MAIL_BOARD_BG;
    } catch (e) { resolve(false); }
  });
  // 預言箱紙條模板底圖（720x900 寫實空白橫線紙、桌面生活感，JPEG q80 內嵌）
  const MAIL_PAPER_BG = 'data:image/jpeg;base64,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';
  let mailPaperBgImg = null;
  const mailPaperBgReady = new Promise(resolve => {
    try {
      const img = new Image();
      img.onload = () => { mailPaperBgImg = img; resolve(true); try { renderMailPreview(); } catch (e) {} };
      img.onerror = () => resolve(false);
      img.src = MAIL_PAPER_BG;
    } catch (e) { resolve(false); }
  });
  // 黑板數字粉筆字體 Kalam Regular（SIL OFL 1.1，Indian Type Foundry／google/fonts ofl/kalam；中等粗細潦草手寫，數字與常用符號子集 woff2 內嵌；只用於黑板數字）
  const MAIL_CHALK_FONT = 'data:font/woff2;base64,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';
  let mailChalkFontReady = Promise.resolve(false);
  try {
    const ff = new FontFace('MailChalk', 'url(' + MAIL_CHALK_FONT + ')');
    mailChalkFontReady = ff.load().then(f => { document.fonts.add(f); try { renderMailPreview(); } catch (e) {} return true; }).catch(() => false);
  } catch (e) {}
  // 紙條手寫字體 辰宇落雁體 ChenYuluoyan 2.0 Thin（SIL OFL 1.1，Chenyu-otf/chenyuluoyan_thin；標籤＋快選值＋常用字子集 woff2 內嵌，缺字 fallback 系統字）
  const MAIL_HAND_FONT = 'data:font/woff2;base64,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';
  let mailHandFontReady = Promise.resolve(false);
  try {
    const hf = new FontFace('MailHand', 'url(' + MAIL_HAND_FONT + ')');
    mailHandFontReady = hf.load().then(f => { document.fonts.add(f); try { renderMailPreview(); } catch (e) {} return true; }).catch(() => false);
  } catch (e) {}

  // 粉筆字（亮白顆粒版，照使用者參考圖）：亮白核心＋筆畫顆粒侵蝕（噪點挖洞）＋粉塵飛散＋剪切斜體
  // clean=true 只給黑板數字：乾淨亮白、無顆粒侵蝕無粉塵點點；黑板清單不傳，維持原樣
  function chalkText(c, text, x, y, size, clean) {
    const w = c.measureText(text).width;
    const pad = Math.ceil(size * 0.38);
    const ow = Math.ceil(w + pad * 2 + size * 0.34), oh = Math.ceil(size * 1.5);
    const off = document.createElement('canvas'); off.width = ow; off.height = oh;
    const o = off.getContext('2d');
    o.font = c.font; o.textAlign = 'center'; o.textBaseline = 'alphabetic';
    o.lineJoin = 'round'; o.lineCap = 'round';
    o.translate(ow / 2, size * 1.08);
    o.transform(1, 0, -0.16, 1, 0, 0); // 剪切斜體：字頂往右傾
    // 亮白核心：描邊加粗筆畫＋多層微位移疊寫，邊緣不整齊
    o.lineWidth = clean ? Math.max(0.8, size * 0.008) : Math.max(1.2, size * 0.02);
    (clean ? [[0.8, 0.6, .35], [0, 0, .97]] : [[-2.4, 1.2, .26], [2.1, -1.6, .26], [1.2, 2.2, .30], [-1.1, -2, .30], [0, 0, .97]]).forEach(([dx, dy, a]) => {
      o.fillStyle = 'rgba(255,255,255,' + a + ')';
      o.strokeStyle = 'rgba(255,255,255,' + a + ')';
      o.strokeText(text, dx, dy); o.fillText(text, dx, dy);
    });
    // 顆粒侵蝕：噪點挖洞（固定種子，預覽與鎖定圖一致），筆畫內斑駁透出黑板
    let seed = 13;
    for (let i = 0; i < text.length; i++) seed = (seed * 31 + text.charCodeAt(i)) % 2147483647;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    o.setTransform(1, 0, 0, 1, 0, 0); // 挖洞用畫布座標，先還原剪切位移
    if (!clean) {
    o.globalCompositeOperation = 'destination-out';
    const holes = Math.floor(ow * oh / (size > 120 ? 45 : 140)); // 大字侵蝕加重，小字保可讀
    for (let i = 0; i < holes; i++) {
      o.fillStyle = 'rgba(0,0,0,' + (0.28 + rnd() * 0.42) + ')';
      const r = (0.6 + rnd() * 1.7) * Math.max(0.55, size / 150);
      o.beginPath(); o.arc(rnd() * ow, rnd() * oh, r, 0, Math.PI * 2); o.fill();
    }
    for (let i = 0; i < holes / 14; i++) { // 較大粉塊脫落
      o.fillStyle = 'rgba(0,0,0,' + (0.25 + rnd() * 0.4) + ')';
      const r = (2 + rnd() * 3) * Math.max(0.55, size / 200);
      o.beginPath(); o.arc(rnd() * ow, rnd() * oh, r, 0, Math.PI * 2); o.fill();
    }
    o.globalCompositeOperation = 'source-over';
    }
    c.save();
    c.shadowColor = 'rgba(255,255,255,.10)'; c.shadowBlur = 2;
    c.drawImage(off, x - ow / 2, y - size * 1.08);
    c.shadowBlur = 0;
    // 粉塵飛散：字周亮白小點，濃淡不均（clean 黑板數字不撒點）
    for (let i = 0; !clean && i < Math.min(420, w * 1.5); i++) {
      c.fillStyle = 'rgba(255,255,255,' + (0.06 + rnd() * 0.30) + ')';
      const px = x - w / 2 - pad * 0.5 + rnd() * (w + pad), py = y - size * 0.95 + rnd() * size * 1.15;
      c.fillRect(px, py, 1 + rnd() * 2.2, 1 + rnd() * 2.2);
    }
    c.restore();
  }
  // --- 預言箱（一對多）：項目清單模板（紙條/黑板），全場同一張預言圖 ---
  const MAIL_BOX_ZODIAC = ['牡羊座','金牛座','雙子座','巨蟹座','獅子座','處女座','天秤座','天蠍座','射手座','摩羯座','水瓶座','雙魚座'];
  const MAIL_BOX_QUICK = {
    color: ['紅色','橙色','黃色','綠色','藍色','紫色','粉紅色','黑色','白色','灰色','咖啡色','金色'],
    animal: ['狗','貓','兔子','老虎','獅子','大象','熊貓','猴子','馬','豬','牛','羊','雞','鴨','魚','鳥','蛇','烏龜','青蛙','蝴蝶'],
    fruit: ['蘋果','香蕉','西瓜','草莓','葡萄','芒果','鳳梨','橘子','檸檬','水蜜桃','櫻桃','藍莓','奇異果','木瓜','芭樂','蓮霧'],
    city: ['台北','新北','桃園','台中','台南','高雄','基隆','新竹','嘉義','宜蘭','花蓮','台東','屏東','南投','彰化','雲林','苗栗','澎湖','金門','東京','大阪','首爾','曼谷','新加坡','香港','上海','北京','紐約','倫敦','巴黎'],
  };
  const MAIL_BOX_CATS = [['生日','birthday'],['星座','zodiac'],['撲克牌','card'],['數字','number'],['顏色','color'],['動物','animal'],['水果','fruit'],['城市','city'],['自由文字','text']];
  function mailBoxKind(label) {
    const s = String(label || '');
    if (/生日|出生/.test(s)) return 'birthday';
    if (/星座/.test(s)) return 'zodiac';
    if (/撲克|牌/.test(s)) return 'card';
    if (/數字|號碼|金額|歲|年齡/.test(s)) return 'number';
    if (/顏色|色彩/.test(s)) return 'color';
    if (/動物/.test(s)) return 'animal';
    if (/水果/.test(s)) return 'fruit';
    if (/城市|地點|國家|去哪/.test(s)) return 'city';
    return 'text';
  }
  function mailBoxItems() {
    return (S.guestMailBoxItems || []).map(it => ({ label: String(it.label || '').trim(), value: String(it.value || '').trim() }))
      .filter(it => it.label || it.value);
  }
  function mailBoxSummary() {
    return mailBoxItems().filter(it => it.value).map(it => it.label + '：' + it.value).join('、').slice(0, 120);
  }
  function drawMailBoxPaper(c, W, H) {
    // 寫實紙條：空白橫線紙底圖＋深藍黑墨水手寫清單，文字跟紙面傾角（實測中心 (352,488)、傾 -10.6°）
    if (mailPaperBgImg) c.drawImage(mailPaperBgImg, 0, 0, W, H);
    else { c.fillStyle = '#f4efe3'; c.fillRect(0, 0, W, H); }
    const items = mailBoxItems();
    c.save();
    c.translate(352, 488); c.rotate(-0.185); // 跟紙面同角度 -10.6°，逐行平行橫線
    const ink = 'rgba(28,36,74,.90)';
    const lineH = Math.min(94, 470 / Math.max(1, items.length + 1));
    const blockH = lineH * (items.length + 1);
    const titleY = -blockH / 2 + lineH * 0.72;
    c.textAlign = 'center'; c.fillStyle = ink;
    c.font = '400 60px MailHand,"PingFang TC","Microsoft JhengHei",sans-serif';
    c.fillText('預 言', 0, titleY);
    c.fillText('預 言', 0.7, titleY + 0.5); // 墨水微疊，手寫濃淡
    c.textAlign = 'left';
    items.forEach((it, i) => {
      const line = it.label + '：' + (it.value || '＿＿＿＿');
      let size = 50;
      while (size > 28) {
        c.font = '400 ' + size + 'px MailHand,"PingFang TC","Microsoft JhengHei",sans-serif';
        if (c.measureText(line).width <= 398) break; // 紙面可用寬（實測紙寬約 470，留邊）
        size -= 4;
      }
      c.save();
      c.translate(-199, titleY + lineH * (i + 1)); c.rotate((i % 2 ? -1 : 1) * 0.007);
      c.fillStyle = ink;
      c.fillText(line, 0, 0);
      c.globalAlpha = 0.35;
      c.fillText(line, 0.8, 0.6); // 墨水暈邊，不要印刷感
      c.restore();
    });
    c.restore();
  }
  function drawMailBoxBoard(c, W, H) {
    // 黑板清單：現有黑板底圖＋亮白顆粒粉筆字逐行（中文手寫字體）
    if (mailBoardBgImg) c.drawImage(mailBoardBgImg, 0, 0, W, H);
    else { c.fillStyle = '#22252a'; c.fillRect(0, 0, W, H); }
    const items = mailBoxItems();
    c.textAlign = 'center';
    // 依黑板內框中心 (475,399) 置中：標題＋清單整塊垂直置中
    const bcx = 475, bcy = 399;
    const lineH = Math.min(96, 340 / Math.max(1, items.length + 1));
    const blockH = lineH * (items.length + 1);
    const titleY = bcy - blockH / 2 + lineH * 0.72;
    const startY = titleY + lineH;
    c.font = '400 76px MailHand,"PingFang TC","Microsoft JhengHei",sans-serif';
    chalkText(c, '預 言', bcx, titleY, 76);
    items.forEach((it, i) => {
      const line = it.label + '：' + (it.value || '＿＿＿＿');
      let size = 72;
      while (size > 36) {
        c.font = '400 ' + size + 'px MailHand,"PingFang TC","Microsoft JhengHei",sans-serif';
        if (c.measureText(line).width <= 460) break; // 依黑板內框寬度
        size -= 6;
      }
      c.save();
      c.translate(bcx, startY + i * lineH); c.rotate((i % 2 ? 1 : -1) * 0.008);
      chalkText(c, line, 0, 0, size);
      c.restore();
    });
  }
  function drawMailBox(c, W, H) {
    if (S.guestMailBoxTpl === 'board') drawMailBoxBoard(c, W, H); else drawMailBoxPaper(c, W, H);
  }
  function drawMailCalc(c, W, H, answer) {
    // 黑板數字（舊 calc 存檔相容，款式 id 不變）：寫實黑板底圖＋中等粗細乾淨亮白粉筆數字（Kalam Regular，無點點）
    if (mailBoardBgImg) c.drawImage(mailBoardBgImg, 0, 0, W, H);
    else { c.fillStyle = '#22252a'; c.fillRect(0, 0, W, H); }
    const label = String(answer || '0');
    let size = 300;
    c.textAlign = 'center';
    while (size > 60) {
      c.font = '400 ' + size + 'px MailChalk,"Segoe Print","Bradley Hand",cursive';
      if (c.measureText(label).width <= 460) break; // 依黑板內框寬度
      size -= 10;
    }
    const cx = 475, cy = 399; // 新黑板內框正中心（實測暗區 x222-728 y201-597），水平垂直都置中
    c.save();
    c.translate(cx, cy); c.rotate(-0.012); c.translate(-cx, -cy);
    // 粉筆質感：乾淨亮白＋斜體潦草，無顆粒無粉塵點點（只套數字，清單不動）
    chalkText(c, label, cx, cy + size * 0.34, size, true);
    c.restore();
  }
  function drawMailSelfie(c, W, H, answer, rescue) {
    c.fillStyle = '#26221c'; c.fillRect(0, 0, W, H);
    if (mailPhotoImg) {
      const scale = Math.max(W / mailPhotoImg.width, H / mailPhotoImg.height);
      const w = mailPhotoImg.width * scale, h = mailPhotoImg.height * scale;
      c.drawImage(mailPhotoImg, (W - w) / 2, (H - h) / 2, w, h);
    }
    if (rescue) { drawMailRescue(c, W, H); return; }
    // 答案疊字：底部預言紙條，現場實物揭曉對照
    c.save();
    c.translate(W / 2, H - 190); c.rotate(-0.015); c.translate(-W / 2, -(H - 190));
    c.shadowColor = 'rgba(0,0,0,.35)'; c.shadowBlur = 24; c.shadowOffsetY = 8;
    c.fillStyle = '#fff3a6'; c.fillRect(60, H - 330, W - 120, 280);
    c.shadowColor = 'transparent';
    c.fillStyle = '#26221c'; c.textAlign = 'center';
    const size = mailFitFont(c, answer, W - 200, 84, 800);
    c.font = '800 ' + size + 'px "PingFang TC","Microsoft JhengHei",sans-serif';
    // 答案在預言紙條（H-330 起、高 280）內垂直置中，不留空
    const lines = mailWrapLines(c, answer, W - 200);
    const lineH = size + 18;
    const firstBaseline = (H - 330 + 140) - ((lines.length - 1) * lineH) / 2 + size * 0.35;
    lines.forEach((ln, i) => c.fillText(ln, W / 2, firstBaseline + i * lineH));
    c.restore();
  }
  function renderMailImage(kind, style, answer) {
    // 救場圖 720x420 改矮；黑板數字/預言箱黑板橫式 900x720；其餘直式 720x900
    const wide = kind !== 'rescue' && (style === 'calc' || (style === 'box' && S.guestMailBoxTpl === 'board'));
    const W = wide ? 900 : 720;
    const H = kind === 'rescue' ? 420 : wide ? 720 : 900;
    const cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    const c = cv.getContext('2d');
    if (kind === 'rescue') drawMailRescue(c, W, H); else if (style === 'clock') drawMailClock(c, W, H, answer);
    else if (style === 'calc') drawMailCalc(c, W, H, answer);
    else if (style === 'box') drawMailBox(c, W, H);
    else if (style === 'selfie') drawMailSelfie(c, W, H, answer, false);
    else drawMailClock(c, W, H, answer);
    // 照片底圖款（時鐘/黑板）JPEG 輸出，檔案小、開信載入快；其餘 PNG
    return kind === 'prophecy' && (style === 'clock' || style === 'calc' || style === 'box') ? cv.toDataURL('image/jpeg', 0.85) : cv.toDataURL('image/png');
  }
  // --- 伺服器往來 ---
  async function mailFetch(path, opts) {
    opts = opts || {};
    const headers = { 'Content-Type': 'application/json' };
    const tok = opts.token || (mailState && mailState.performerToken) || relayToken;
    if (tok) headers['X-Relay-Token'] = tok;
    const r = await fetch('https://doodle-morph.guanxing.workers.dev' + path, { method: opts.method || 'POST', headers, body: opts.body ? JSON.stringify(opts.body) : undefined });
    return r.json();
  }
  async function createMailProphecy() {
    const style = GC ? GC.normalizeMailStyle(S.guestMailStyle) : 'clock';
    // 先建立場次：自拍照片建立後再上傳，建立時不擋
    const statusEl = $('guestMailStatus');
    const createBtn = $('guestMailCreateBtn');
    if (createBtn) createBtn.disabled = true;
    if (statusEl) statusEl.textContent = '建立場次中…';
    try {
    if (!relayCode || !relayToken) await createSession();
    if (!relayCode || !relayToken) { alert('尚未開場，無法建立預言場次'); return; }
    let rescueImage;
    try { rescueImage = renderMailImage('rescue', style, ''); }
    catch (e) { alert('圖片產生失敗，請再試一次'); return; }
    let d = await mailFetch('/api/mail-prophecy?code=' + relayCode, { body: { style, rescueImage, mailSettings: readMailSettingsInputs() }, token: relayToken });
    if (!d || !d.ok) {
      // 舊連線場次過期/結束：開新連線場次自動重試一次，不要按了沒反應
      if (d && ['no-session', 'session-expired', 'performer-only', 'bad-code'].includes(d.error)) {
        relayCode = null; relayToken = null;
        await createSession();
        if (relayCode && relayToken) d = await mailFetch('/api/mail-prophecy?code=' + relayCode, { body: { style, rescueImage, mailSettings: readMailSettingsInputs() }, token: relayToken });
      }
    }
    if (!d || !d.ok) {
      const msg = '建立失敗' + (d && d.error ? '（' + d.error + '）' : '') + '，請再按一次';
      if (statusEl) statusEl.textContent = msg;
      alert(msg); return;
    }
    mailState = { campId: d.campId, token: d.token, performerToken: relayToken, style, createdAt: d.createdAt, locked: false, answer: '' };
    mailStatusData = null;
    saveMailState();
    buzz();
    renderMail();
    refreshMailStatus();
    } catch (e) {
      const msg = '建立失敗（網路），請再按一次';
      if (statusEl) statusEl.textContent = msg;
      alert(msg);
    } finally {
      if (createBtn) createBtn.disabled = false;
    }
  }
  async function lockMailProphecy(fromNotes) {
    if (!mailState) { alert('先建立預言場次'); return; }
    if (mailState.locked) { alert('已經送出了，改答案要建新場次'); return; }
    const style = GC ? GC.normalizeMailStyle(S.guestMailStyle) : 'clock';
    let answer = style === 'box' ? mailBoxSummary()
      : ($('guestMailAnswerInput').value || '').trim().replace(/^你會選擇/, '');
    if (!answer) { alert(style === 'box' ? '先記錄至少一項' : '先填答案'); return; }
    if (style === 'clock') {
      const t = GC ? GC.parseClockAnswer(answer) : null;
      if (!t) { alert('時鐘款答案請填時間，例如 7:42'); return; }
      answer = t.text;
    }
    if (style === 'selfie' && !mailPhotoImg) { alert('手持自拍款要先上傳一張照片'); return; }
    // 不要雙重確認：按鎖定/打勾直接上傳鎖定
    if (style === 'clock' || style === 'calc' || style === 'box') await Promise.race([
      Promise.all([style === 'clock' ? mailClockBgReady : (style === 'box' && S.guestMailBoxTpl !== 'board') ? mailPaperBgReady : mailBoardBgReady, mailChalkFontReady, mailHandFontReady]),
      new Promise(r => setTimeout(r, 600))]);
    let image;
    try { image = renderMailImage('prophecy', style, answer); }
    catch (e) { alert('圖片產生失敗，請再試一次'); return; }
    const d = await mailFetch('/api/mail-prophecy/lock', { body: { campId: mailState.campId, answer, style, image } });
    if (!d || !d.ok) { alert(d && d.error === 'already-locked' ? '已經送出了' : '送出失敗，請再試一次'); return; }
    mailState.locked = true;
    mailState.answer = answer;
    mailState.style = style;
    mailStatusData = d;
    saveMailState();
    buzz();
    closeMailNotes();
    renderMail();
  }
  async function refreshMailStatus() {
    if (!mailState) return;
    try {
      const d = await mailFetch('/api/mail-prophecy/status?campId=' + mailState.campId, { method: 'GET' });
      if (d && d.ok) {
        mailStatusData = d;
        if (d.locked) { mailState.locked = true; mailState.answer = d.answer || mailState.answer; saveMailState(); }
        renderMail();
        if (homeOpen) syncHomeUI();
      }
    } catch (e) {}
  }
  async function markMailSent(spectatorId) {
    if (!mailState) return;
    const d = await mailFetch('/api/mail-prophecy/sent', { body: { campId: mailState.campId, spectatorId } });
    if (d && d.ok) { mailStatusData = d; renderMail(); buzz(); }
  }
  // 自動寄信設定：讀輸入框→存本機；已有場次同步到伺服器（場次＋全域預設）
  function readMailSettingsInputs() {
    const nameEl = $('guestMailSenderName'), emailEl = $('guestMailSenderEmail'), replyEl = $('guestMailReplyTo');
    const subjEl = $('guestMailSubject'), bodyEl = $('guestMailBody');
    const raw = {
      senderName: nameEl ? nameEl.value : mailSettings.senderName,
      senderEmail: emailEl ? emailEl.value : mailSettings.senderEmail,
      replyTo: replyEl ? replyEl.value : mailSettings.replyTo,
      subject: subjEl ? subjEl.value : mailSettings.subject,
      body: bodyEl ? bodyEl.value : mailSettings.body,
    };
    mailSettings = GC ? GC.sanitizeMailSettings(raw) : raw;
    try { localStorage.setItem(MAIL_SETTINGS_KEY, JSON.stringify(mailSettings)); } catch (e) {}
    ['guestMailSubject', 'guestMailBody'].forEach(id => { const el = $(id); if (el) delete el.dataset.dirty; });
    return mailSettings;
  }
  async function saveMailSettings() {
    const settings = readMailSettingsInputs();
    if (!mailState) { alert('設定已存這台手機，建立場次時會一起送出'); renderMail(); return; }
    const d = await mailFetch('/api/mail-prophecy/settings', { body: { campId: mailState.campId, mailSettings: settings } });
    if (d && d.ok) { mailStatusData = d; renderMail(); buzz(); }
    else alert('設定儲存失敗，請再試一次');
  }
  async function resendMail(spectatorId) {
    if (!mailState) return;
    const d = await mailFetch('/api/mail-prophecy/resend', { body: { campId: mailState.campId, spectatorId } });
    if (d && d.ok) { mailStatusData = d; renderMail(); buzz(); }
    else if (d && d.error === 'auto-send-off') alert('自動寄信還沒開：先確認 Gmail（或 Mailjet）已設定、寄件 email 已填');
    else if (d && d.error === 'nothing-to-resend') alert('沒有需要重寄的信（都已寄出）');
    else alert('重寄失敗，請再試一次');
  }
  function peekMailSettings() {
    const subjEl = $('guestMailSubject'), bodyEl = $('guestMailBody');
    const raw = Object.assign({}, mailSettings, {
      subject: subjEl ? subjEl.value : mailSettings.subject,
      body: bodyEl ? bodyEl.value : mailSettings.body,
    });
    return GC ? GC.sanitizeMailSettings(raw) : raw;
  }
  function mailTemplateText(link) {
    if (!GC) return link;
    const t = GC.mailTemplate(link, peekMailSettings());
    return '主旨：' + t.subject + '\n\n' + t.body;
  }
  function renderMailPreview() {
    const img = $('guestMailPreview');
    if (!img) return;
    const style = GC ? GC.normalizeMailStyle(S.guestMailStyle) : 'clock';
    const clockRow = $('guestMailClockQuick'), calcRow = $('guestMailCalcQuick');
    if (clockRow) clockRow.style.display = style === 'clock' ? '' : 'none';
    if (calcRow) calcRow.style.display = style === 'calc' ? '' : 'none';
    const boxRow = $('guestMailBoxRow');
    if (boxRow) boxRow.style.display = style === 'box' ? '' : 'none';
    const ansLabel = $('guestMailAnswerLabel'), ansInput = $('guestMailAnswerInput');
    if (ansLabel) ansLabel.style.display = style === 'box' ? 'none' : '';
    if (ansInput) {
      ansInput.style.display = style === 'box' ? 'none' : '';
      ansInput.readOnly = style === 'clock' || style === 'calc'; // 點選輸入，不跳鍵盤（自拍答案可選填保留）
    }
    if (style === 'clock') {
      const t = GC ? GC.parseClockAnswer(ansInput ? ansInput.value : '') : null;
      const hh = t ? (t.h % 12 || 12) : 7, mm = t ? t.m : 42;
      document.querySelectorAll('[data-clockhour]').forEach(b => b.classList.toggle('sel', +b.dataset.clockhour === hh));
      document.querySelectorAll('[data-clockminute]').forEach(b => b.classList.toggle('sel', +b.dataset.clockminute === mm));
    }
    if (style === 'selfie' && !mailPhotoImg) { img.style.display = 'none'; return; }
    let answer = (($('guestMailAnswerInput') || {}).value || '').trim();
    if (style === 'clock') { const t = GC ? GC.parseClockAnswer(answer) : null; answer = t ? t.text : '7:42'; }
    if (style === 'calc' && !answer) answer = '0';
    try { img.src = renderMailImage('prophecy', style, answer); img.style.display = 'block'; }
    catch (e) { img.style.display = 'none'; }
  }
  function renderMail() {
    const statusEl = $('guestMailStatus');
    if (!statusEl) return;
    const style = GC ? GC.normalizeMailStyle(S.guestMailStyle) : 'clock';
    document.querySelectorAll('[data-mailstyle]').forEach(b => b.classList.toggle('sel', b.dataset.mailstyle === style));
    document.querySelectorAll('[data-boxtpl]').forEach(b => b.classList.toggle('sel', b.dataset.boxtpl === S.guestMailBoxTpl));
    const photoRow = $('guestMailPhotoRow');
    if (photoRow) photoRow.style.display = style === 'selfie' ? '' : 'none';
    // 自動寄信狀態與設定欄位（伺服器回報為準；未建場次先顯示本機設定）
    const auto = (mailStatusData && mailStatusData.autoSend) || null;
    const autoEl = $('guestMailAutoStatus');
    if (autoEl) {
      const via = auto && auto.provider === 'gmail' ? 'Gmail'
        : auto && auto.provider === 'mailjet' ? 'Mailjet' : '';
      autoEl.textContent = !auto
        ? '建立場次後顯示狀態'
        : auto.enabled
          ? '開（' + via + '，' + auto.senderName + ' <' + auto.senderEmail + '>）'
          : auto.hasKey ? '關（還沒填寄件 email）' : '關（伺服器未設定 Gmail／Mailjet）';
      const autoToggle = $('guestMailAutoToggle');
      if (autoToggle) {
        const open = $('guestMailAutoBody') && $('guestMailAutoBody').style.display !== 'none';
        const sum = !auto ? '' : auto.enabled ? '（開・' + (auto.provider === 'gmail' ? 'Gmail' : 'Mailjet') + '）' : '（關）';
        autoToggle.textContent = '自動寄信設定' + sum + (open ? ' ▾' : ' ▸');
      }
    }
    const shown = auto || mailSettings;
    [['guestMailSenderName', shown.senderName], ['guestMailSenderEmail', shown.senderEmail], ['guestMailReplyTo', shown.replyTo], ['guestMailSubject', shown.subject], ['guestMailBody', shown.body]]
      .forEach(([id, v]) => { const el = $(id); if (el && document.activeElement !== el && !el.dataset.dirty) el.value = v || ''; });
    const mailExpired = !!(mailState && mailState.createdAt && Date.now() > mailState.createdAt + 60 * 60 * 1000);
    const has = !!mailState && !mailExpired;
    ['guestMailLinkCard', 'guestMailLockCard', 'guestMailListCard', 'guestMailAutoCard'].forEach(id => {
      const el = $(id); if (el) el.style.display = has ? '' : 'none';
    });
    if (photoRow) photoRow.style.display = has && style === 'selfie' ? '' : 'none';
    const photoLockBtn0 = $('guestMailPhotoLockBtn');
    if (photoLockBtn0 && !has) photoLockBtn0.style.display = 'none';
    const lockBtn0 = $('guestMailLockBtn');
    if (lockBtn0) lockBtn0.disabled = !has;
    const createBtn = $('guestMailCreateBtn');
    if (createBtn) createBtn.textContent = has ? '建立新場次' : '建立預言場次';
    if (!has) { statusEl.textContent = mailExpired ? '上一場已結束，先建立新場次' : '尚未建立場次，先選樣式按建立'; return; }
    const opened = mailStatusData && mailStatusData.stats ? mailStatusData.stats.opened : 0;
    statusEl.textContent = mailFmtTime(mailState.createdAt) + ' 建立・1 小時有效' + (mailState.locked ? '・已送出「' + mailState.answer + '」' : '・未送出');
    const regLink = mailLink('/r/' + mailState.campId);
    $('guestMailRegisterLink').textContent = regLink;
    const qrBox = $('guestMailQr');
    if (qrBox && QRC) qrBox.innerHTML = QRC.qrSvg(regLink, { px: 200 }) || '';
    const lockBtn = $('guestMailLockBtn');
    if (lockBtn) lockBtn.textContent = mailState.locked ? '已送出「' + mailState.answer + '」' : '送出預言';
    const lockStatus = $('guestMailLockStatus');
    if (lockStatus) lockStatus.textContent = mailState.locked ? '已送出，開信看預言圖' : '提前開信只看文字';
    renderMailPreview();
    // 名單與統計
    const stats = (mailStatusData && mailStatusData.stats) || { registered: 0, sent: 0, opened: 0 };
    $('guestMailStatReg').textContent = stats.registered;
    $('guestMailStatSent').textContent = stats.sent;
    $('guestMailStatOpened').textContent = stats.opened;
    const list = $('guestMailList');
    const spectators = (mailStatusData && mailStatusData.spectators) || [];
    list.innerHTML = '';
    if (!spectators.length) {
      list.innerHTML = '<div class="guestSmall">還沒有人登記，按重新整理更新</div>';
      return;
    }
    spectators.forEach(sp => {
      const row = document.createElement('div');
      row.className = 'guestMailRow';
      const link = mailLink(sp.path);
      const st = sp.rescueViews
        ? '<div class="st">提前點開 ' + sp.rescueViews + ' 次（只會一直看到文字、看不到預言）</div>'
        : sp.openedAt
        ? '<div class="st opened">已點開 · ' + mailFmtTime(sp.openedAt) + '</div>'
        : sp.sentAt ? '<div class="st">已寄出 · ' + mailFmtTime(sp.sentAt) + '，還沒點開</div>'
        : sp.sendError ? '<div class="st">自動寄信失敗（' + sp.sendError + '），可按重寄</div>'
        : '<div class="st">尚未寄出</div>';
      row.innerHTML = '<div class="nm"></div><div class="em"></div>' + st + '<div class="acts"></div>';
      row.querySelector('.nm').textContent = sp.name;
      row.querySelector('.em').textContent = sp.email || '（直接連結，未登記）';
      const acts = row.querySelector('.acts');
      const copyBtn = document.createElement('button');
      copyBtn.type = 'button'; copyBtn.className = 'guestBtn gray small';
      copyBtn.textContent = '複製個人化範本';
      copyBtn.addEventListener('click', () => {
        const text = GC ? GC.personalizeMail(mailTemplateText(link), sp.name) : mailTemplateText(link);
        copyText(text, copyBtn);
      });
      acts.appendChild(copyBtn);
      if (sp.email) {
        const mailBtn = document.createElement('button');
        mailBtn.type = 'button'; mailBtn.className = 'guestBtn gray small';
        mailBtn.textContent = '開信箱寄給他';
        mailBtn.addEventListener('click', () => {
          const t = GC ? GC.mailTemplate(link, peekMailSettings()) : { subject: '預言', body: link };
          const body = GC ? GC.personalizeMail(t.body, sp.name) : t.body;
          const subject = GC ? GC.personalizeMail(t.subject, sp.name) : t.subject;
          location.href = 'mailto:' + encodeURIComponent(sp.email)
            + '?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(body);
          markMailSent(sp.id);
        });
        acts.appendChild(mailBtn);
      }
      if (!sp.sentAt && sp.id !== 'direct') {
        const sentBtn = document.createElement('button');
        sentBtn.type = 'button'; sentBtn.className = 'guestBtn gray small';
        sentBtn.textContent = '標記已寄出';
        sentBtn.addEventListener('click', () => markMailSent(sp.id));
        acts.appendChild(sentBtn);
        if (sp.email) {
          const resendBtn = document.createElement('button');
          resendBtn.type = 'button'; resendBtn.className = 'guestBtn gray small';
          resendBtn.textContent = sp.sendError ? '重寄預言信' : '自動寄預言信';
          resendBtn.addEventListener('click', () => resendMail(sp.id));
          acts.appendChild(resendBtn);
        }
      }
      list.appendChild(row);
    });
  }

  // --- 預言箱項目 UI（設定頁清單＋記事本偽裝頁共用同一份本地記錄）---
  const mailBoxTemp = {}; // 快選暫存（花色/月日），不存檔
  function mailBoxSetValue(i, value) {
    if (!S.guestMailBoxItems[i]) return;
    S.guestMailBoxItems[i].value = String(value).slice(0, 40); save();
    document.querySelectorAll('[data-boxval="' + i + '"]').forEach(el => { if (el.value !== S.guestMailBoxItems[i].value) el.value = S.guestMailBoxItems[i].value; });
    renderMailPreview();
  }
  function mailBoxQuickHtml(i, kind) {
    // 快速輸入：每項點選完成不用打字（小膠囊宮格，像筆記工具列）
    if (kind === 'birthday') {
      const mo = Array.from({ length: 12 }, (_, k) => '<button type="button" data-boxmonth="' + i + '" data-v="' + (k + 1) + '">' + (k + 1) + '月</button>').join('');
      const dy = Array.from({ length: 31 }, (_, k) => '<button type="button" data-boxday="' + i + '" data-v="' + (k + 1) + '">' + (k + 1) + '</button>').join('');
      return mo + dy;
    }
    if (kind === 'zodiac') return MAIL_BOX_ZODIAC.map(z => '<button type="button" data-boxpick="' + i + '" data-v="' + z + '">' + z + '</button>').join('');
    if (kind === 'card') {
      const suits = CARD_QUICK_SUITS.map(([sym, name, red]) =>
        '<button type="button" class="' + (red ? 'red' : '') + '" data-boxsuit="' + i + '" data-v="' + name + '">' + sym + name + '</button>').join('');
      const ranks = CARD_QUICK_RANKS.map(r => '<button type="button" data-boxrank="' + i + '" data-v="' + r + '">' + r + '</button>').join('');
      return suits + ranks;
    }
    if (kind === 'number') {
      return ['1','2','3','4','5','6','7','8','9','C','0','⌫'].map(k =>
        '<button type="button" data-boxnum="' + i + '" data-v="' + k + '">' + k + '</button>').join('');
    }
    if (MAIL_BOX_QUICK[kind]) return MAIL_BOX_QUICK[kind].map(v =>
      '<button type="button" data-boxpick="' + i + '" data-v="' + v + '">' + v + '</button>').join('');
    return '';
  }
  function renderMailBoxUI() {
    const box = $('guestMailBoxItems'), notes = $('guestMailNotesList');
    if (!box && !notes) return;
    const items = S.guestMailBoxItems || [];
    if (box) {
      box.innerHTML = items.map((it, i) =>
        '<div class="mailBoxItem"><input class="guestInput lbl" data-boxlabel="' + i + '" value="" maxlength="20" placeholder="項目">'
        + '<input class="guestInput val" data-boxval="' + i + '" value="" maxlength="40" placeholder="值">'
        + '<button type="button" class="mailBoxDel" data-boxdel="' + i + '" aria-label="刪除項目">✕</button></div>').join('');
      items.forEach((it, i) => {
        box.querySelector('[data-boxlabel="' + i + '"]').value = it.label;
        box.querySelector('[data-boxval="' + i + '"]').value = it.value;
      });
    }
    if (notes) {
      notes.innerHTML = items.map((it, i) => {
        const kind = mailBoxKind(it.label);
        const quick = mailBoxQuickHtml(i, kind);
        return '<div class="mailNoteRow"><div class="mailNoteCircle"></div><div class="mailNoteFields">'
          + '<input class="mailNoteLbl" data-boxlabel="' + i + '" value="" maxlength="20" placeholder="項目">'
          + '<input class="mailNoteVal" data-boxval="' + i + '" value="" maxlength="40" placeholder="記錄…">'
          + (quick ? '<div class="mailNoteQuick">' + quick + '</div>' : '')
          + '</div></div>';
      }).join('');
      items.forEach((it, i) => {
        notes.querySelector('[data-boxlabel="' + i + '"]').value = it.label;
        notes.querySelector('[data-boxval="' + i + '"]').value = it.value;
      });
    }
  }
  function openMailNotes() {
    if (!mailState) { alert('先建立預言場次'); return; }
    if (mailState.locked) { alert('已經送出了，改答案要建新場次'); return; }
    const d = new Date();
    const dateEl = $('guestMailNotesDate');
    if (dateEl) dateEl.textContent = d.getFullYear() + '年' + (d.getMonth() + 1) + '月' + d.getDate() + '日';
    renderMailBoxUI();
    const el = $('guestMailNotes');
    if (el) el.classList.add('open');
  }
  function closeMailNotes() {
    const el = $('guestMailNotes');
    if (el) el.classList.remove('open');
  }
  function bindMailBox() {
    document.querySelectorAll('[data-boxtpl]').forEach(b => b.addEventListener('click', () => {
      S.guestMailBoxTpl = b.dataset.boxtpl; save(); renderMail(); buzz();
    }));
    const addItem = () => {
      if ((S.guestMailBoxItems || []).length >= 8) { alert('最多 8 項'); return; }
      S.guestMailBoxItems.push({ label: '', value: '' }); save(); renderMailBoxUI(); renderMailPreview(); buzz();
    };
    const catsEl = $('guestMailBoxCats');
    if (catsEl) catsEl.innerHTML = MAIL_BOX_CATS.map(([label]) =>
      '<button type="button" data-boxcat="1" data-v="' + label + '">＋' + label + '</button>').join('');
    const notesAdd = $('guestMailNotesAdd'); if (notesAdd) notesAdd.addEventListener('click', addItem);
    const notesBtn = $('guestMailNotesBtn'); if (notesBtn) notesBtn.addEventListener('click', openMailNotes);
    const backBtn = $('guestMailNotesBack');
    if (backBtn) backBtn.addEventListener('click', () => { closeMailNotes(); renderMail(); }); // 離開不送出，只留本地記錄
    const checkBtn = $('guestMailNotesCheck');
    if (checkBtn) checkBtn.addEventListener('click', () => lockMailProphecy(true)); // 打勾才上傳鎖定
    // 事件委派：標籤/值輸入、刪除、快選（設定頁與記事本共用）
    document.addEventListener('input', e => {
      const t = e.target;
      if (!t || !t.dataset) return;
      if (t.dataset.boxlabel != null) {
        const i = Number(t.dataset.boxlabel);
        if (S.guestMailBoxItems[i]) { S.guestMailBoxItems[i].label = t.value.slice(0, 20); save(); renderMailPreview(); }
        document.querySelectorAll('[data-boxlabel="' + i + '"]').forEach(el => { if (el !== t) el.value = t.value; });
      }
      if (t.dataset.boxval != null) mailBoxSetValue(Number(t.dataset.boxval), t.value);
    });
    document.addEventListener('click', e => {
      const t = e.target.closest ? e.target.closest('[data-boxdel],[data-boxpick],[data-boxsuit],[data-boxrank],[data-boxmonth],[data-boxday],[data-boxnum],[data-boxcat]') : null;
      if (!t) return;
      if (t.dataset.boxdel != null) {
        S.guestMailBoxItems.splice(Number(t.dataset.boxdel), 1); save(); renderMailBoxUI(); renderMailPreview(); buzz();
      } else if (t.dataset.boxcat != null) {
        if ((S.guestMailBoxItems || []).length >= 8) { alert('最多 8 項'); return; }
        S.guestMailBoxItems.push({ label: t.dataset.v === '自由文字' ? '' : t.dataset.v, value: '' });
        save(); renderMailBoxUI(); renderMailPreview(); buzz();
      } else if (t.dataset.boxpick != null) {
        mailBoxSetValue(Number(t.dataset.boxpick), t.dataset.v); buzz();
      } else if (t.dataset.boxmonth != null || t.dataset.boxday != null) {
        const i = Number(t.dataset.boxmonth != null ? t.dataset.boxmonth : t.dataset.boxday);
        mailBoxTemp[i] = mailBoxTemp[i] || {};
        if (t.dataset.boxmonth != null) mailBoxTemp[i].m = t.dataset.v; else mailBoxTemp[i].d = t.dataset.v;
        t.parentElement.querySelectorAll(t.dataset.boxmonth != null ? '[data-boxmonth]' : '[data-boxday]')
          .forEach(b => b.classList.toggle('sel', b === t));
        if (mailBoxTemp[i].m && mailBoxTemp[i].d) mailBoxSetValue(i, mailBoxTemp[i].m + '月' + mailBoxTemp[i].d + '日');
        buzz();
      } else if (t.dataset.boxnum != null) {
        const i = Number(t.dataset.boxnum);
        const cur = (S.guestMailBoxItems[i] && S.guestMailBoxItems[i].value) || '';
        mailBoxSetValue(i, t.dataset.v === 'C' ? '' : t.dataset.v === '⌫' ? cur.slice(0, -1) : cur + t.dataset.v);
        buzz();
      } else if (t.dataset.boxsuit != null) {
        const i = Number(t.dataset.boxsuit);
        mailBoxTemp[i] = Object.assign({}, mailBoxTemp[i], { suit: t.dataset.v });
        t.parentElement.querySelectorAll('[data-boxsuit]').forEach(b => b.classList.toggle('sel', b === t));
        if (mailBoxTemp[i].rank) mailBoxSetValue(i, mailBoxTemp[i].suit + mailBoxTemp[i].rank);
        buzz();
      } else if (t.dataset.boxrank != null) {
        const i = Number(t.dataset.boxrank);
        mailBoxTemp[i] = Object.assign({}, mailBoxTemp[i], { rank: t.dataset.v });
        t.parentElement.querySelectorAll('[data-boxrank]').forEach(b => b.classList.toggle('sel', b === t));
        if (mailBoxTemp[i].suit) mailBoxSetValue(i, mailBoxTemp[i].suit + mailBoxTemp[i].rank);
        buzz();
      }
    });
  }
  function bindMail() {
    const createBtn = $('guestMailCreateBtn');
    if (!createBtn || createBtn.dataset.bound) return;
    createBtn.dataset.bound = '1';
    document.querySelectorAll('[data-mailstyle]').forEach(b => b.addEventListener('click', () => {
      S.guestMailStyle = b.dataset.mailstyle;
      save(); renderMailBoxUI(); renderMail(); buzz();
    }));
    bindMailBox(); renderMailBoxUI();
    const photoInput = $('guestMailPhotoInput');
    if (photoInput) photoInput.addEventListener('change', () => {
      const file = photoInput.files && photoInput.files[0];
      if (!file) return;
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        mailPhotoImg = img;
        const prev = $('guestMailPhotoPreview');
        if (prev) { prev.src = url; prev.style.display = 'block'; }
        const plb = $('guestMailPhotoLockBtn');
        if (plb && mailState) { plb.style.display = 'block'; plb.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
        renderMailPreview();
        buzz();
      };
      img.src = url;
    });
    createBtn.addEventListener('click', createMailProphecy);
    $('guestMailLockBtn').addEventListener('click', () => lockMailProphecy(false));
    const photoLockBtn = $('guestMailPhotoLockBtn');
    if (photoLockBtn) photoLockBtn.addEventListener('click', () => {
      if (!mailState) { alert('先按「建立預言場次」，再送出預言'); return; }
      lockMailProphecy(false);
    });
    const ansInput = $('guestMailAnswerInput');
    if (ansInput) ansInput.addEventListener('input', renderMailPreview);
    // 時鐘快速點選：小時 1–12 宮格、分鐘 00/05/…/55 宮格＋±1分微調，不用鍵盤
    const setClockAnswer = (h, m) => {
      const total = ((h * 60 + m) % 720 + 720) % 720;
      const hh = Math.floor(total / 60) || 12, mm = total % 60;
      $('guestMailAnswerInput').value = hh + ':' + String(mm).padStart(2, '0');
      renderMailPreview(); buzz();
    };
    const clockParts = () => {
      const t = GC ? GC.parseClockAnswer(($('guestMailAnswerInput') || {}).value) : null;
      return t ? { h: t.h, m: t.m } : { h: 7, m: 42 };
    };
    const hourGrid = $('guestMailHourGrid'), minuteGrid = $('guestMailMinuteGrid');
    if (hourGrid) for (let h = 1; h <= 12; h++) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'guestBtn gray'; b.textContent = h; b.dataset.clockhour = h;
      b.addEventListener('click', () => setClockAnswer(h, clockParts().m));
      hourGrid.appendChild(b);
    }
    if (minuteGrid) for (let m = 0; m < 60; m += 5) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'guestBtn gray'; b.textContent = String(m).padStart(2, '0'); b.dataset.clockminute = m;
      b.addEventListener('click', () => setClockAnswer(clockParts().h, m));
      minuteGrid.appendChild(b);
    }
    document.querySelectorAll('[data-clockadj]').forEach(b => b.addEventListener('click', () => {
      const p = clockParts(); setClockAnswer(p.h, p.m + parseInt(b.dataset.clockadj, 10));
    }));
    document.querySelectorAll('[data-calckey]').forEach(b => b.addEventListener('click', () => {
      const inp = $('guestMailAnswerInput'), k = b.dataset.calckey;
      if (k === 'C') inp.value = '';
      else if (k === 'back') inp.value = inp.value.slice(0, -1);
      else inp.value = (inp.value.replace(/[^0-9]/g, '') + k).slice(0, 15);
      renderMailPreview(); buzz();
    }));
    $('guestMailCopyRegisterBtn').addEventListener('click', e => {
      if (mailState) copyText(mailLink('/r/' + mailState.campId), e.currentTarget);
    });
    $('guestMailRefreshBtn').addEventListener('click', () => { refreshMailStatus(); buzz(); });
    $('guestMailSettingsBtn').addEventListener('click', saveMailSettings);
    $('guestMailAutoToggle').addEventListener('click', () => {
      const body = $('guestMailAutoBody');
      body.style.display = body.style.display === 'none' ? '' : 'none';
      renderMail();
    });
    ['guestMailSubject', 'guestMailBody'].forEach(id => { const el = $(id); if (el) el.addEventListener('input', () => { el.dataset.dirty = '1'; }); });
    $('guestMailResendFailedBtn').addEventListener('click', () => resendMail('failed'));
    $('guestMailSentAllBtn').addEventListener('click', () => markMailSent('all'));
    // 名單即時顯示：停在 email 預言頁時每 5 秒更新一次
    if (!mailPollTimer) {
      mailPollTimer = setInterval(() => {
        if (guestActive && guestPage === 'mail' && mailState) refreshMailStatus();
      }, 5000);
    }
    renderMail();
  }

  function showThinkProphecyImage(word) {
    const cv = document.createElement('canvas');
    cv.width = 720; cv.height = 900;
    const c = cv.getContext('2d');
    c.fillStyle = '#26221c'; c.fillRect(0, 0, 720, 900);
    c.fillStyle = 'rgba(250,245,234,.65)';
    c.font = '600 34px -apple-system, "PingFang TC", sans-serif';
    c.textAlign = 'center';
    c.fillText('你心裡想的是', 360, 330);
    c.fillStyle = '#faf5ea';
    let size = 92;
    c.font = '800 ' + size + 'px -apple-system, "PingFang TC", sans-serif';
    while (c.measureText(word).width > 620 && size > 36) { size -= 6; c.font = '800 ' + size + 'px -apple-system, "PingFang TC", sans-serif'; }
    c.fillText(word, 360, 470);
    const img = $('guestThinkImg');
    const overlay = $('guestThinkImgOverlay');
    if (img && overlay) { img.src = cv.toDataURL('image/png'); overlay.classList.add('open'); }
  }
  function bindGuest() {
    $('guestBack').addEventListener('click', () => { if (guestPage !== 'mail' && guestSession) guestSession.end(); showHome(); buzz(); });
    const view = $('guestView');
    if (!view) return;
    document.querySelectorAll('[data-gexp]').forEach(b => b.addEventListener('click', async () => {
      if (b.dataset.gexp === 'trending') primePulseAudio();
      S.guestExperience = b.dataset.gexp;
      save();
      showGuestPage(S.guestExperience);
      if (!guestSession || guestSession.phase === 'ended' || guestSession.phase === 'idle') {
        await startGuestRound();
      } else {
        guestSession.setExperience(S.guestExperience);
        await guestPush('experience', { experience: S.guestExperience, revealMode: S.guestRevealMode });
      }
      renderGuest(); syncSettingsUI(); buzz();
    }));
    document.querySelectorAll('[data-gback]').forEach(b => b.addEventListener('click', () => { if (guestPage === 'mail') showHome(); else showGuestPage('home'); buzz(); }));
    document.querySelectorAll('[data-gend]').forEach(b => b.addEventListener('click', async () => { await endGuestRound(); buzz(); }));
    document.querySelectorAll('[data-greveal]').forEach(b => b.addEventListener('click', async () => {
      S.guestRevealMode = b.dataset.greveal;
      save();
      if (guestSession) guestSession.setRevealMode(S.guestRevealMode);
      await guestPush('experience', { experience: S.guestExperience, revealMode: S.guestRevealMode });
      renderGuest(); syncSettingsUI(); buzz();
    }));
    const convToggle = $('guestConvincerToggle');
    if (convToggle) convToggle.addEventListener('change', async () => {
      S.guestConvincer = convToggle.checked;
      save();
      await guestPush('experience', { experience: S.guestExperience, revealMode: S.guestRevealMode, convincer: S.guestConvincer });
      renderGuest(); buzz();
    });
    const releaseBtn = $('guestReleaseBtn');
    if (releaseBtn) releaseBtn.addEventListener('click', async () => {
      guestConvincerReleased = true;
      renderGuest();
      await guestPush('release');
      buzz();
    });
    const gpBtn = $('guestProphecyBtn'); if (gpBtn) gpBtn.addEventListener('click', async () => {
      S.guestProphecyText = $('guestProphecyInput').value.trim().slice(0, 160);
      S.guestProphecyImage = $('guestProphecyImgInput').value.trim().slice(0, 500);
      save();
      const p = guestProphecyPayload();
      if (!p) { alert('請先輸入預言文字或圖片網址'); return; }
      if (guestSession) guestSession.setProphecy(p);
      const r = await guestPush('prophecy', { prophecy: p, revealMode: S.guestRevealMode });
      if (r && r.ok) buzz();
      syncSettingsUI();
    });
    // 語音模式開關＋凍結
    const voiceToggle = $('guestVoiceToggle');
    if (voiceToggle) voiceToggle.addEventListener('change', async () => {
      S.guestVoiceMode = voiceToggle.checked;
      save();
      await guestPush('voice-mode', { enabled: S.guestVoiceMode });
      renderGuest(); buzz();
    });
    const voiceFreeze = $('guestVoiceFreezeBtn');
    if (voiceFreeze) voiceFreeze.addEventListener('click', async () => {
      await guestPush('voice-freeze');
      buzz();
    });
    // 記憶竄改
    const memPush = $('guestMemoryPushBtn');
    if (memPush) memPush.addEventListener('click', async () => {
      const target = memoryTargetSel || (guestPullExtra && guestPullExtra.memoryTarget);
      if (!target) { alert('先在加入名單點一位目標觀眾'); return; }
      const r = await guestPush('memory', { targetClientId: target, resetReveal: true });
      if (r && r.ok) buzz();
      renderGuest();
    });
    const memReveal = $('guestMemoryRevealBtn');
    if (memReveal) memReveal.addEventListener('click', async () => {
      await guestPush('memory-reveal');
      buzz(); renderGuest();
    });
    // 秒表
    const swPush = $('guestStopwatchPushBtn');
    if (swPush) swPush.addEventListener('click', async () => {
      const t = GC ? GC.normalizeStopwatchTarget($('guestStopwatchTargetInput').value) : null;
      if (t == null) { alert('請輸入 00–99 的目標尾數'); return; }
      S.guestStopwatchTarget = t; save();
      const r = await guestPush('stopwatch', { target: t });
      if (r && r.ok) buzz();
      renderGuest();
    });
    // 時間
    const lockPush = $('guestLockPushBtn');
    if (lockPush) {
      document.querySelectorAll('[data-timemode]').forEach(b => b.addEventListener('click', () => {
        S.timeMode = b.dataset.timemode; save();
        document.querySelectorAll('[data-timemode]').forEach(x => x.classList.toggle('sel', x === b));
        buzz();
      }));
      document.querySelectorAll('[data-timemode]').forEach(x => x.classList.toggle('sel', x.dataset.timemode === S.timeMode));
      lockPush.addEventListener('click', () => {
        const off = Math.max(1, Math.min(60, parseInt($('guestLockOffsetInput').value, 10) || 5));
        S.guestLockOffset = off; save();
        openTimeLock(off);
        buzz();
      });
    }
    // 團體預言
    bindCardQuick('guestCardQuickGroup', 'guestGroupForceInput', text => {
      S.guestGroupForce = text.replace(/^你會選擇/, '');
      save();
    });
    const groupPush = $('guestGroupPushBtn');
    if (groupPush) groupPush.addEventListener('click', async () => {
      const force = ($('guestGroupForceInput').value || '').trim().replace(/^你會選擇/, '') || '紅心K';
      S.guestGroupForce = force; save();
      const r = await guestPush('group', { forceCard: force, reset: true });
      if (r && r.ok) buzz();
      renderGuest();
    });
    const groupReveal = $('guestGroupRevealBtn');
    if (groupReveal) groupReveal.addEventListener('click', async () => {
      await guestPush('group-reveal');
      buzz(); renderGuest();
    });
    const pulseToggle = $('guestPulseToggle');
    if (pulseToggle) pulseToggle.addEventListener('change', () => {
      S.guestPulse = pulseToggle.checked;
      save();
      if (S.guestPulse) primePulseAudio();
      buzz();
    });
    const pulseTest = $('guestPulseTestBtn');
    if (pulseTest) pulseTest.addEventListener('click', () => { primePulseAudio(); playPulse(37); });
    // 撲克牌快速選項：選好即同步存進設定，避免 render 把欄位洗回舊值（推送仍讀欄位）
    bindCardQuick('guestCardQuickSearch', 'guestProphecyInput', text => { S.guestProphecyText = text; save(); });
    // 數字相冊：快速選項填「你會選擇紅心7」，位置換算認得出來；存檔只存牌名部分
    bindCardQuick('guestCardQuickAlbum', 'guestAlbumCardInput', text => {
      S.guestAlbumCard = text.replace(/^你會選擇/, '');
      save(); syncAlbumPos();
    });
    const albumInputEl = $('guestAlbumCardInput');
    if (albumInputEl) albumInputEl.addEventListener('input', () => {
      S.guestAlbumCard = albumInputEl.value.trim().slice(0, 20);
      save(); syncAlbumPos();
    });
    const albumBtn = $('guestAlbumPushBtn');
    if (albumBtn) albumBtn.addEventListener('click', async () => {
      const card = ($('guestAlbumCardInput').value || '').trim();
      const pos = GC ? GC.mnemonicaPosition(card) : null;
      if (!pos) { alert('請先選一張牌（點花色＋點數）'); return; }
      S.guestAlbumCard = card.replace(/^你會選擇/, '');
      save();
      const r = await guestPush('album', { card: S.guestAlbumCard, position: pos });
      if (r && r.ok) buzz();
      syncSettingsUI();
    });
    const trendInput = $('guestTrendingInput');
    if (trendInput) trendInput.addEventListener('input', syncTrendingHint);
    const trendBtn = $('guestTrendingProphecyBtn');
    if (trendBtn) trendBtn.addEventListener('click', async () => {
      S.guestTrendingText = $('guestTrendingInput').value.slice(0, 2000);
      save();
      const list = GC ? GC.parseTrendingList(S.guestTrendingText) : [];
      if (list.length < (GC ? GC.TRENDING_MIN : 4)) { alert('電影至少要 4 部，請補齊清單再推送'); syncTrendingHint(); return; }
      const p = guestProphecyPayload();
      if (guestSession) guestSession.setProphecy(p);
      const r = await guestPush('prophecy', { prophecy: p, revealMode: 'page', trending: list });
      if (r && r.ok) buzz();
      syncSettingsUI();
    });
    $('guestNewBtn').addEventListener('click', async () => {
      await endGuestRound();
      await endSessionRemote();
      relayCode = null; relayToken = null; assistToken = null; clearRelayLocal();
      stopPolling();
      await startGuestRound();
      syncSettingsUI(); buzz();
    });
    $('guestEndBtn').addEventListener('click', async () => { await endGuestRound(); buzz(); });
    const qrToggle = $('guestQrToggleBtn');
    if (qrToggle) qrToggle.addEventListener('click', () => {
      const wrap = $('guestQrWrap');
      const open = wrap.style.display !== 'none';
      wrap.style.display = open ? 'none' : '';
      qrToggle.textContent = open ? '備用：顯示 QR 與代碼' : '收起 QR 與代碼';
    });
    let twoTouch = null;
    view.addEventListener('touchstart', e => {
      if (e.touches.length === 2) twoTouch = { y: (e.touches[0].clientY + e.touches[1].clientY) / 2, at: performance.now() };
    }, { passive: true });
    view.addEventListener('touchmove', e => {
      if (!twoTouch || e.touches.length < 2) return;
      const cy = (e.touches[0].clientY + e.touches[1].clientY) / 2;
      if (performance.now() - twoTouch.at < 1500 && cy - twoTouch.y > 50) {
        twoTouch = null;
        openSettings();
      }
    }, { passive: true });
    view.addEventListener('touchend', () => { twoTouch = null; }, { passive: true });
    bindMail();
  }

  // ---------- 心電感應（觀眾端） ----------
  let gaState = null;
  let gaProphecySeq = 0;
  let gaProphecyShownSeq = 0;
  let gaSearched = false;
  let gaStrokes = [];
  let gaCurrent = null;
  let gaPollTimer = null;
  let gaFailCount = 0;
  let gaPushTimer = null;

  // 觀眾錯誤頁：仿瀏覽器連線錯誤，絕不露出魔術 App 痕跡（2026-12-22 使用者要求）
  function gaHideNewWraps() {
    ['gaAlbumWrap', 'gaEspWrap', 'gaSwWrap', 'gaLockWrap', 'gaGroupWrap', 'gaThinkWrap', 'gaMovieDetailWrap'].forEach(id => {
      const el = $(id);
      if (el) el.classList.remove('open');
    });
  }
  function gaShowError() {
    $('gaSearchWrap').style.display = 'none';
    $('gaArticle').classList.remove('open');
    $('gaPhotoWrap').classList.remove('open');
    $('gaDrawWrap').classList.remove('open');
    const tw = $('gaTrendingWrap'); if (tw) tw.classList.remove('open');
    gaHideNewWraps();
    const wrap = $('gaErrorWrap');
    const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent || '');
    if (isIOS) {
      wrap.classList.remove('chrome');
      $('gaErrorTitle').textContent = '無法開啟網頁';
      $('gaErrorSub').textContent = '因為伺服器停止回應。';
      $('gaErrCode').textContent = '';
    } else {
      wrap.classList.add('chrome');
      $('gaErrorTitle').textContent = '無法連上這個網站';
      $('gaErrorSub').textContent = location.hostname + ' 拒絕連線。請試試以下方法：檢查連線、檢查 Proxy 與防火牆。';
      $('gaErrCode').textContent = 'ERR_CONNECTION_REFUSED';
    }
    wrap.classList.add('open');
  }
  let gaCurrentWord = '';
  let gaCurrentResults = null;
  let gaMoreShown = false;
  const GA_GRADS = [
    'linear-gradient(135deg,#a8c7fa,#4285f4)', 'linear-gradient(135deg,#f9ab78,#ea4335)',
    'linear-gradient(135deg,#a8dab5,#34a853)', 'linear-gradient(135deg,#fdd663,#f9ab00)',
    'linear-gradient(135deg,#d3b8fd,#9334e6)', 'linear-gradient(135deg,#a1e3f9,#12a5af)'
  ];
  function gaGrad(seed) { return GA_GRADS[Math.abs(seed) % GA_GRADS.length]; }
  const GA_PALETTES = [
    ['#a8c7fa', '#e8f0fe', '#f9ab00', '#5f6368', '#3c4043'],
    ['#fdd663', '#fef7e0', '#ea4335', '#80868b', '#5f6368'],
    ['#a8dab5', '#e6f4ea', '#f9ab00', '#34a853', '#137333'],
    ['#d3b8fd', '#f3e8fd', '#fdd663', '#9334e6', '#681da8'],
    ['#a1e3f9', '#e0f7fa', '#f9ab00', '#12a5af', '#0b7285'],
    ['#f9ab78', '#fce8e6', '#fdd663', '#e8710a', '#b06000']
  ];
  function gaScene(seed) {
    const sd = Math.abs(seed);
    const pal = GA_PALETTES[(sd * 7 + 1) % GA_PALETTES.length];
    const sunX = 50 + (sd * 53) % 300;
    const sunY = 40 + (sd * 29) % 50;
    const peak1 = 80 + (sd * 17) % 70;
    const peak2 = 70 + (sd * 23) % 80;
    const midX = 90 + (sd * 31) % 60;
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="260">'
      + '<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + pal[0] + '"/><stop offset="1" stop-color="' + pal[1] + '"/></linearGradient></defs>'
      + '<rect width="400" height="260" fill="url(#g)"/>'
      + '<circle cx="' + sunX + '" cy="' + sunY + '" r="24" fill="' + pal[2] + '"/>'
      + '<polygon points="0,260 ' + midX + ',' + (260 - peak1) + ' 230,260" fill="' + pal[3] + '" opacity="0.75"/>'
      + '<polygon points="150,260 270,' + (260 - peak2) + ' 400,260" fill="' + pal[4] + '" opacity="0.85"/>'
      + '<polygon points="0,260 400,260 400,232 0,246" fill="' + pal[4] + '"/>'
      + '</svg>';
    return 'url("data:image/svg+xml,' + encodeURIComponent(svg) + '")';
  }
  function gaSetScene(el, seed) {
    el.style.backgroundImage = gaScene(seed);
    el.style.backgroundSize = 'cover';
    el.style.backgroundPosition = 'center';
  }
  function gaSeed(str) { return String(str).split('').reduce((a, c) => a + c.charCodeAt(0), 0); }
  function gaResultEl(item, word) {
    const div = document.createElement('div');
    div.className = 'gaResult';
    const row = document.createElement('div'); row.className = 'gaSiteRow';
    const fav = document.createElement('span'); fav.className = 'gaFavicon'; fav.textContent = item.favicon || (item.siteName || '?').slice(0, 1);
    fav.style.background = item.color || '#5f6368';
    const meta = document.createElement('div');
    const site = document.createElement('div'); site.className = 'gaSite'; site.textContent = item.siteName || item.site;
    const url = document.createElement('div'); url.className = 'gaUrl'; url.textContent = item.url || item.site;
    meta.appendChild(site); meta.appendChild(url);
    row.appendChild(fav); row.appendChild(meta);
    const title = document.createElement('div'); title.className = 'gaTitle'; title.textContent = item.title;
    const desc = document.createElement('div'); desc.className = 'gaDesc';
    if (item.date) { const d = document.createElement('span'); d.className = 'gaDate'; d.textContent = item.date + ' — '; desc.appendChild(d); }
    desc.appendChild(document.createTextNode(item.desc));
    div.appendChild(row); div.appendChild(title); div.appendChild(desc);
    div.addEventListener('click', () => gaOpenArticle(item, word));
    return div;
  }
  function gaRenderResults(word) {
    const box = $('gaResults');
    const r = GC.fakeResults(word);
    gaCurrentResults = r;
    gaMoreShown = false;
    box.innerHTML = '';
    const count = document.createElement('div');
    count.className = 'gaCount';
    count.textContent = r.countText;
    box.appendChild(count);
    // 相關問題
    if (r.alsoAsk && r.alsoAsk.length) {
      const card = document.createElement('div'); card.className = 'gaAskCard';
      const t = document.createElement('div'); t.className = 'gaAskTitle'; t.textContent = '相關問題'; card.appendChild(t);
      r.alsoAsk.forEach(qa => {
        const row = document.createElement('div'); row.className = 'gaAskRow';
        const q = document.createElement('button'); q.className = 'gaAskQ';
        const qt = document.createElement('span'); qt.textContent = qa.q;
        const chev = document.createElement('span'); chev.className = 'chev';
        chev.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M7.41 8.59 12 13.17l4.59-4.58L18 10l-6 6-6-6z"/></svg>';
        q.appendChild(qt); q.appendChild(chev);
        const a = document.createElement('div'); a.className = 'gaAskA'; a.textContent = qa.a;
        q.addEventListener('click', () => row.classList.toggle('open'));
        row.appendChild(q); row.appendChild(a); card.appendChild(row);
      });
      box.appendChild(card);
    }
    r.results.forEach(item => box.appendChild(gaResultEl(item, word)));
    // 其他人也搜尋了
    if (r.related && r.related.length) {
      const rel = document.createElement('div'); rel.className = 'gaRelated';
      const rt = document.createElement('div'); rt.className = 'gaRelatedTitle'; rt.textContent = '其他人也搜尋了'; rel.appendChild(rt);
      r.related.forEach(q => {
        const b = document.createElement('button'); b.className = 'gaRelRow';
        const ic = document.createElement('span'); ic.className = 'gaSearchIcon';
        ic.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M15.5 14h-.79l-.28-.27a6.5 6.5 0 1 0-.7.7l.27.28v.79l5 4.99L20.49 19zm-6 0A4.5 4.5 0 1 1 14 9.5 4.5 4.5 0 0 1 9.5 14z"/></svg>';
        const tx = document.createElement('span'); tx.textContent = q;
        b.appendChild(ic); b.appendChild(tx);
        b.addEventListener('click', () => { $('gaSearchInput').value = q; gaSubmitSearch(); });
        rel.appendChild(b);
      });
      box.appendChild(rel);
    }
    if (r.more && r.more.length) {
      const more = document.createElement('button'); more.className = 'gaMoreBtn'; more.textContent = '更多結果';
      more.addEventListener('click', () => {
        if (gaMoreShown) return;
        gaMoreShown = true;
        r.more.forEach(item => box.insertBefore(gaResultEl(item, word), more));
        more.style.display = 'none';
      });
      box.appendChild(more);
    }
    gaShowTab('all');
    box.classList.add('open');
  }
  function gaRenderImages(word) {
    const grid = $('gaImgGrid');
    grid.innerHTML = '';
    const caps = ['熱門圖片', '完整介紹', '實測分享', '現場照片', '懶人包整理', '相關推薦'];
    caps.forEach((c, idx) => {
      const tile = document.createElement('div'); tile.className = 'gaImgTile';
      const ph = document.createElement('div'); ph.className = 'ph'; gaSetScene(ph, gaSeed(word) + idx * 3);
      const cap = document.createElement('div'); cap.className = 'cap'; cap.textContent = word + ' ' + c;
      tile.appendChild(ph); tile.appendChild(cap);
      grid.appendChild(tile);
    });
  }
  function gaRenderVideos(word) {
    const list = $('gaVideoList');
    list.innerHTML = '';
    const vids = [
      { t: word + ' 完整介紹與實測分享', m: '熱門頻道 · 觀看次數 12 萬次 · 3 天前', d: '8:24' },
      { t: '大家都在看：' + word + ' 重點整理', m: '生活研究所 · 觀看次數 5.6 萬次 · 1 週前', d: '12:07' },
      { t: word + ' 新手必看懶人包', m: '日常分享 · 觀看次數 3.1 萬次 · 2 週前', d: '5:48' }
    ];
    vids.forEach((v, idx) => {
      const div = document.createElement('div'); div.className = 'gaVideo';
      const thumb = document.createElement('div'); thumb.className = 'thumb'; gaSetScene(thumb, gaSeed(word) + idx * 5 + 1);
      const dur = document.createElement('span'); dur.className = 'dur'; dur.textContent = v.d; thumb.appendChild(dur);
      const vt = document.createElement('div'); vt.className = 'vt'; vt.textContent = v.t;
      const vm = document.createElement('div'); vm.className = 'vm'; vm.textContent = v.m;
      div.appendChild(thumb); div.appendChild(vt); div.appendChild(vm);
      list.appendChild(div);
    });
  }
  function gaRenderMaps(word) {
    const box = $('gaMapBox');
    box.innerHTML = '';
    const ph = document.createElement('div'); ph.className = 'gaMapPh';
    ph.innerHTML = '<span class="pin"><svg width="36" height="36" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5z"/></svg></span>';
    box.appendChild(ph);
    [['台北市中心', '4.8 ★ · 營業中 · 距離 1.2 公里'], ['信義區', '4.6 ★ · 營業中 · 距離 3.4 公里'], ['中山區', '4.5 ★ · 營業至 22:00 · 距離 4.1 公里']].forEach(([n, m]) => {
      const row = document.createElement('div'); row.className = 'gaPlaceRow';
      const tx = document.createElement('div');
      const pn = document.createElement('div'); pn.className = 'pn'; pn.textContent = word + ' · ' + n;
      const pm = document.createElement('div'); pm.className = 'pm'; pm.textContent = m;
      tx.appendChild(pn); tx.appendChild(pm); row.appendChild(tx); box.appendChild(row);
    });
  }
  function gaRenderShopping(word) {
    const grid = $('gaShopGrid');
    grid.innerHTML = '';
    [['熱銷款', 'NT$1,290', '免運費'], ['精選推薦', 'NT$890', '蝦皮購物'], ['人氣組合', 'NT$2,490', '免運費'], ['入門款', 'NT$590', 'momo購物']].forEach(([t, pr, shop], idx) => {
      const card = document.createElement('div'); card.className = 'gaShopCard';
      const ph = document.createElement('div'); ph.className = 'ph'; gaSetScene(ph, gaSeed(word) + idx * 7 + 2);
      const sb = document.createElement('div'); sb.className = 'sb';
      const st = document.createElement('div'); st.className = 'st'; st.textContent = word + ' ' + t;
      const sp = document.createElement('div'); sp.className = 'sp'; sp.textContent = pr;
      const ss = document.createElement('div'); ss.className = 'ss'; ss.textContent = shop;
      sb.appendChild(st); sb.appendChild(sp); sb.appendChild(ss);
      card.appendChild(ph); card.appendChild(sb); grid.appendChild(card);
    });
  }
  function gaShowTab(tab) {
    document.querySelectorAll('[data-gatab]').forEach(b => b.classList.toggle('sel', b.dataset.gatab === tab));
    $('gaProphecy').style.display = tab === 'all' ? '' : 'none';
    const word = gaCurrentWord;
    $('gaResults').classList.toggle('open', tab === 'all' || tab === 'news');
    $('gaImgGrid').classList.toggle('open', tab === 'images');
    $('gaVideoList').classList.toggle('open', tab === 'videos');
    $('gaMapBox').classList.toggle('open', tab === 'maps');
    $('gaShopGrid').classList.toggle('open', tab === 'shopping');
    if (!word) return;
    if (tab === 'images') gaRenderImages(word);
    else if (tab === 'videos') gaRenderVideos(word);
    else if (tab === 'maps') gaRenderMaps(word);
    else if (tab === 'shopping') gaRenderShopping(word);
    else if (tab === 'news' && gaCurrentResults) {
      const box = $('gaResults');
      box.innerHTML = '';
      const count = document.createElement('div'); count.className = 'gaCount'; count.textContent = '新聞搜尋結果'; box.appendChild(count);
      gaCurrentResults.results.concat(gaCurrentResults.more || []).filter(x => /新聞|ettoday|yahoo/i.test((x.siteName || '') + (x.site || ''))).forEach(item => box.appendChild(gaResultEl(item, word)));
      if (box.children.length === 1) gaCurrentResults.results.forEach(item => box.appendChild(gaResultEl(item, word)));
    }
  }
  function gaOpenArticle(item, word) {
    $('gaArticleSite').textContent = item.siteName || item.site;
    $('gaArticleTitle').textContent = item.title;
    $('gaArticleMeta').textContent = (item.date ? item.date + ' · ' : '') + (item.siteName || item.site) + ' 整理報導';
    gaSetScene($('gaArticleImg'), gaSeed(word) + 4);
    $('gaArticleCap').textContent = '「' + word + '」相關圖片';
    const paras = $('gaArticleParas');
    paras.innerHTML = '';
    [
      '「' + word + '」近日成為熱門搜尋話題，許多人想進一步了解它的背景、用途與最新發展。本文整理目前公開資訊，帶你一次掌握重點。',
      item.desc,
      '專家建議，查詢「' + word + '」相關資訊時，應同時比較不同來源的說法，並留意資訊發布時間與實際條件，才能做出最適合自己的判斷。',
      '後續若有新的發展與公告，本文將持續更新。讀者也可透過上方搜尋，查看更多與「' + word + '」相關的圖片、影片與討論。'
    ].forEach(t => { const pEl = document.createElement('p'); pEl.textContent = t; paras.appendChild(pEl); });
    $('gaResultsWrap').classList.remove('open');
    $('gaArticle').classList.add('open');
    $('guestAudienceView').scrollTop = 0;
  }
  function gaCloseArticle() {
    $('gaArticle').classList.remove('open');
    $('gaResultsWrap').classList.add('open');
  }
  function gaGoHome() {
    if (gaState && gaState.experience === 'think') {
      $('gaThinkDetail').classList.remove('open');
      $('gaThinkListView').style.display = '';
      $('guestAudienceView').scrollTop = 0;
      return;
    }
    // 電影讀心：結果頁返回回到電影榜（可再選一次），不回搜尋首頁
    if (gaState && gaState.experience === 'trending') {
      $('gaArticle').classList.remove('open');
      $('gaResultsWrap').classList.remove('open');
      $('gaSearchWrap').style.display = 'none';
      $('gaTrendingWrap').classList.add('open');
      gaTrendingPicked = false;
      $('guestAudienceView').scrollTop = 0;
      return;
    }
    $('gaArticle').classList.remove('open');
    $('gaResultsWrap').classList.remove('open');
    $('gaHome').style.display = '';
    $('gaTopBar').style.display = '';
    $('gaFooter').style.display = '';
    $('guestAudienceView').scrollTop = 0;
    const input = $('gaSearchInput');
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  }
  function gaShowProphecy(p) {
    if (!p) return;
    $('gaProphecyText').textContent = GC ? GC.fillProphecy(p.text || '', gaCurrentWord) : (p.text || '');
    const img = $('gaProphecyImg');
    if (p.image) { img.src = p.image; img.style.display = ''; } else { img.removeAttribute('src'); img.style.display = 'none'; }
    $('gaProphecy').classList.add('open');
  }
  function gaShowResults(word) {
    gaSearched = true;
    gaCurrentWord = word;
    $('gaResQuery').textContent = word;
    $('gaHome').style.display = 'none';
    $('gaTopBar').style.display = 'none';
    $('gaFooter').style.display = 'none';
    $('gaTrendingWrap').classList.remove('open');
    $('gaMovieDetailWrap').classList.remove('open');
    $('gaSearchWrap').style.display = '';
    $('gaArticle').classList.remove('open');
    $('gaResultsWrap').classList.add('open');
    $('gaResults').classList.remove('open');
    $('gaImgGrid').classList.remove('open');
    $('gaVideoList').classList.remove('open');
    $('gaMapBox').classList.remove('open');
    $('gaShopGrid').classList.remove('open');
    $('gaProphecy').classList.remove('open');
    $('gaSearching').classList.add('open');
    $('guestAudienceView').scrollTop = 0;
    setTimeout(() => {
      $('gaSearching').classList.remove('open');
      if (gaState && gaState.revealMode === 'page' && gaState.prophecy && gaState.prophecySeq !== gaProphecyShownSeq) { gaProphecyShownSeq = gaState.prophecySeq; gaShowProphecy(gaState.prophecy); }
      gaRenderResults(word);
    }, 1100);
  }
  async function gaSubmitSearch() {
    const word = GC.sanitizeWord($('gaSearchInput').value);
    if (!word) return;
    if (relayCode) relayPush('guest', { action: 'search', word }); else gaPendingWord = word;
    gaShowResults(word);
  }
  // 電影讀心（觀眾端）：渲染仿 LINE TODAY 電影聲量榜，點卡片任一處送 pick（片名＋排名）
  // 並進該片結果頁；預言伺服器端把關（點選前 pull 不給 prophecy），沒推送預言時結果頁正常無 AI 摘要。
  // 封面/劇照為設計圖塊（漸層＋片名排版），不用海報原圖。
  let gaTrendingPicked = false;
  let gaAlbumStopped = null;    // 數字相冊停下的數字
  let gaAlbumSeed = null;
  let gaSw = { running: false, startAt: 0, elapsed: 0, raf: 0, laps: [], freezeAt: null };
  let gaLockStep = 0, gaLockTimer = 0, gaLockOffset = null;
  let gaGroupAnsweredStep = -1; // 本機已回答的團體預言步驟
  let gaGroupSeed = null;
  let gaVoiceRec = null, gaVoiceOn = false;
  let gaTrendingKey = '';
  let gaPendingPick = null;
  function gaReleaseDateText(weeks) {
    const d = new Date();
    d.setDate(d.getDate() - ((Math.max(1, weeks || 1) - 1) * 7 + 2));
    return d.getFullYear() + '年' + (d.getMonth() + 1) + '月' + d.getDate() + '日上映';
  }
  // 50 部真海報（2026-12-29 逐張驗證 200 image/*：維基 45＋開眼/官方新聞圖 5）；載入失敗才用乾淨漸層備援
  const GA_POSTER_URLS = {
    "復仇者聯盟：末日崛起":"https://upload.wikimedia.org/wikipedia/en/e/ee/Avengers_Doomsday_poster.jpg","沙丘：第三部":"https://upload.wikimedia.org/wikipedia/en/7/7b/Dune_Part_Three_poster.jpg",
    "陽光女子合唱團":"https://upload.wikimedia.org/wikipedia/zh/4/47/%E9%99%BD%E5%85%89%E5%A5%B3%E5%AD%90%E5%90%88%E5%94%B1%E5%9C%98%E6%B5%B7%E5%A0%B1.jpg","蜘蛛人：重生日":"https://upload.wikimedia.org/wikipedia/en/9/9a/Spider-Man_Brand_New_Day_poster.jpg",
    "阿凡達：火與燼":"https://upload.wikimedia.org/wikipedia/en/9/95/Avatar_Fire_and_Ash_poster.jpeg","奧德賽":"https://upload.wikimedia.org/wikipedia/en/9/90/The_Odyssey_%282026_film%29_poster.jpg",
    "超級瑪利歐銀河電影版":"https://upload.wikimedia.org/wikipedia/en/b/bf/The_Super_Mario_Galaxy_Movie_poster.jpeg","狸想世界":"https://upload.wikimedia.org/wikipedia/en/6/6c/Hoppers_film_poster.jpg",
    "玩具總動員5":"https://upload.wikimedia.org/wikipedia/en/0/08/Toy_Story_5_poster.jpg","穿著Prada的惡魔2":"https://upload.wikimedia.org/wikipedia/en/9/97/The_Devil_Wears_Prada_2_%28film_poster%29.png",
    "屍速禁區":"https://aws.photos.atmovies.com.tw/film/2026/C/fcko34385135/poster/pl_fcko34385135_0003.jpg","名偵探柯南 高速公路的墮天使":"https://upload.wikimedia.org/wikipedia/en/b/b1/Poster_Conan_Movie_29.jpg",
    "劇場版 吉伊卡哇 人魚島的秘密":"https://upload.wikimedia.org/wikipedia/en/5/5a/The_Secret_of_the_Mermaid_Island.jpg","極限返航":"https://upload.wikimedia.org/wikipedia/en/3/3b/Project_Hail_Mary_poster.jpg",
    "哥吉拉-0.0":"https://upload.wikimedia.org/wikipedia/en/0/09/Godzilla_Minus_Zero_poster.jpg","冠軍之路":"https://upload.wikimedia.org/wikipedia/zh/1/1e/HERO%EF%BC%81HITO%EF%BC%81.jpg",
    "網紅老爸":"https://www.atmovies.com.tw/photo101/fpcn46256167/pl_fpcn46256167.jpg","雙囍":"https://upload.wikimedia.org/wikipedia/zh/f/f3/%E9%9B%99%E5%9B%8D%E9%9B%BB%E5%BD%B1%E6%B5%B7%E5%A0%B1.jpg",
    "粽邪4：坤蒂拉娜":"https://pimg.1px.tw/blog/petermurphey/post/933323882959503633/933332524219793714.jpg","功夫":"https://upload.wikimedia.org/wikipedia/zh/6/66/%E5%8A%9F%E5%A4%AB2026%E5%B9%B4%E6%B5%B7%E5%A0%B1.jpg",
    "高寮大劫":"https://www.atmovies.com.tw/photo101/fkcn42040494/pl_fkcn42040494.jpg","星際大戰：曼達洛人與古古":"https://upload.wikimedia.org/wikipedia/en/4/4c/The_Mandalorian_and_Grogu_poster.jpg",
    "飢餓遊戲：黎明收割":"https://upload.wikimedia.org/wikipedia/en/d/da/The_Hunger_Games_-_Sunrise_on_the_Reaping_poster.jpg","動物方城市2":"https://upload.wikimedia.org/wikipedia/en/6/6a/Zootopia_2_%282025_film%29.jpg",
    "鬼滅之刃：無限城篇":"https://upload.wikimedia.org/wikipedia/en/a/ae/Kimetsu_No_Yaiba_Mugen_Jyo-hen_theatrical_poster.jpg","哪吒之魔童鬧海":"https://upload.wikimedia.org/wikipedia/en/b/b6/Ne_Zha_2_poster.jpg",
    "F1電影":"https://upload.wikimedia.org/wikipedia/en/3/38/F1_%282025_film%29.png","超人":"https://upload.wikimedia.org/wikipedia/en/3/32/Superman_%282025_film%29_poster.jpg",
    "侏羅紀世界：重生":"https://upload.wikimedia.org/wikipedia/en/a/a5/Jurassic_World_Rebirth_poster.jpg","不可能的任務：最終清算":"https://upload.wikimedia.org/wikipedia/en/1/1f/Mission_Impossible_%E2%80%93_The_Final_Reckoning_Poster.jpg",
    "麥塊電影":"https://upload.wikimedia.org/wikipedia/en/6/66/A_Minecraft_Movie_poster.jpg","星際寶貝：史迪奇":"https://upload.wikimedia.org/wikipedia/en/5/56/Lilo_%26_Stitch_2025_Theatrical_Poster.jpg",
    "馴龍高手":"https://upload.wikimedia.org/wikipedia/en/8/80/How_To_Train_Your_Dragon_2025_Poster.jpg","驚奇4超人：第一步":"https://upload.wikimedia.org/wikipedia/en/1/13/The_Fantastic_Four_First_Steps_poster.jpg",
    "魔法壞女巫：第二部":"https://upload.wikimedia.org/wikipedia/en/b/bf/Wicked_For_Good_poster.jpg","罪人":"https://upload.wikimedia.org/wikipedia/en/5/5f/Sinners_%282025_film%29_poster.jpg",
    "96分鐘":"https://upload.wikimedia.org/wikipedia/en/1/1a/96_Minutes_%282025_film%29_poster.jpg","大濛":"https://upload.wikimedia.org/wikipedia/en/d/d0/A_Foggy_Tale_poster.jpg",
    "左撇子女孩":"https://upload.wikimedia.org/wikipedia/zh/a/a2/Left-Handed_Girl.jpeg","劇場版 鏈鋸人：蕾潔篇":"https://upload.wikimedia.org/wikipedia/en/9/95/Chainsaw_Man_Reze_Arc_movie_poster.jpg",
    "泥娃娃":"https://upload.wikimedia.org/wikipedia/en/6/6a/Mudborn_film_poster.jpg","進行曲":"https://blogger.googleusercontent.com/img/b/R29vZ2xl/AVvXsEhvFAkA9IRqlBoIPv1WzSDaFkDkUCTeZoqNsRJFQbSYb8Roxj0RdM6MJYzqBWLu7dub6NS4ysmTcIN-NNDzVJO6r6dnHfWF2oOoAOZ4BLjTgO3DugfZUnzkJvjgPEB507P2X0tOVYRV0fcyhizPcS_RPlIY9fw3KkspaTo3Z6AMXz0Y5h43q8zl5HSS_jJE/s600/01-poster.jpg",
    "哆啦A夢：大雄的繪畫世界物語":"https://upload.wikimedia.org/wikipedia/en/4/44/Doraemon_Nobita%27s_Art_World_Tales_Poster.jpg","封神第二部：戰火西岐":"https://upload.wikimedia.org/wikipedia/en/e/ee/Creation_of_the_Gods_II_-_Demon_Force.jpg",
    "唐探1900":"https://upload.wikimedia.org/wikipedia/en/7/74/DetectiveChinatown1900_Poster.jpg","捕風追影":"https://upload.wikimedia.org/wikipedia/en/7/79/TheShadowsEdgePoster.jpg",
    "看不見的國家":"https://upload.wikimedia.org/wikipedia/en/f/fa/Invisible_Nation_poster.jpg","女孩":"https://upload.wikimedia.org/wikipedia/en/e/eb/Girl_2025_poster.jpeg",
    "一戰再戰":"https://upload.wikimedia.org/wikipedia/en/5/5d/One_Battle_After_Another.jpg","國寶":"https://upload.wikimedia.org/wikipedia/en/2/2e/Kokuho_poster.jpg",
  };
  function gaMovieGradient(hue, still) {
    const h = ((hue % 360) + 360) % 360;
    return still
      ? 'linear-gradient(115deg, hsl(' + h + ',62%,30%) 0%, hsl(' + ((h + 45) % 360) + ',68%,16%) 58%, hsl(' + ((h + 90) % 360) + ',55%,10%) 100%)'
      : 'linear-gradient(160deg, hsl(' + h + ',68%,42%) 0%, hsl(' + ((h + 35) % 360) + ',70%,22%) 62%, hsl(' + ((h + 70) % 360) + ',60%,12%) 100%)';
  }
  function gaRenderTrending(list) {
    const key = (list || []).join('\u0001');
    if (key === gaTrendingKey) return;
    gaTrendingKey = key;
    const box = $('gaTrendList');
    box.innerHTML = '';
    GC.trendingMeta(list).forEach(item => {
      const card = document.createElement('button');
      card.className = 'gaMovieCard';
      card.dataset.gaTrendWord = item.word;
      card.dataset.gaTrendRank = item.rank;
      const imgs = document.createElement('div'); imgs.className = 'gaMovieImgs';
      const poster = document.createElement('div'); poster.className = 'gaMoviePoster';
      poster.style.background = gaMovieGradient(item.hue, false);
      const pGenre = document.createElement('div'); pGenre.className = 'genre';
      pGenre.textContent = item.genres ? item.genres.split('・')[0] : '電影';
      const pTitle = document.createElement('div'); pTitle.className = 'ptitle'; pTitle.textContent = item.word;
      const pEn = document.createElement('div'); pEn.className = 'pen'; pEn.textContent = item.en || '';
      poster.appendChild(pGenre); poster.appendChild(pTitle); poster.appendChild(pEn);
      const posterUrl = GA_POSTER_URLS[item.word];
      if (posterUrl) {
        const pimg = document.createElement('img');
        pimg.className = 'posterImg'; pimg.alt = item.word; pimg.loading = 'lazy'; pimg.referrerPolicy = 'no-referrer';
        pimg.onload = () => poster.classList.add('hasImg');
        pimg.onerror = () => pimg.remove(); // 載入失敗才用乾淨漸層+片名備援，不空白不切邊
        pimg.src = posterUrl;
        poster.appendChild(pimg);
      }
      if (item.rank <= 3) {
        const hot = document.createElement('span'); hot.className = 'gaHotTag'; hot.textContent = '票房熱映';
        poster.appendChild(hot);
      }
      const still = document.createElement('div'); still.className = 'gaMovieStill';
      still.style.background = gaMovieGradient(item.hue, true);
      if (posterUrl) {
        const simg = document.createElement('img');
        simg.className = 'stillImg'; simg.alt = ''; simg.loading = 'lazy'; simg.referrerPolicy = 'no-referrer';
        simg.onerror = () => simg.remove();
        simg.src = posterUrl;
        still.appendChild(simg);
      } else {
        const sTitle = document.createElement('div'); sTitle.className = 'stitle'; sTitle.textContent = item.synopsis || item.word;
        still.appendChild(sTitle);
      }
      const trailer = document.createElement('span'); trailer.className = 'gaTrailerTag'; trailer.textContent = '▶ 預告片';
      still.appendChild(trailer);
      imgs.appendChild(poster); imgs.appendChild(still);
      card.appendChild(imgs);
      const info = document.createElement('div'); info.className = 'gaMovieInfo';
      const titleRow = document.createElement('div'); titleRow.className = 'gaMovieTitleRow';
      const title = document.createElement('span'); title.className = 'gaMovieTitle'; title.textContent = item.word;
      const rateBtn = document.createElement('span'); rateBtn.className = 'gaRateBtn'; rateBtn.textContent = '查看時刻表';
      titleRow.appendChild(title); titleRow.appendChild(rateBtn);
      info.appendChild(titleRow);
      if (item.en) {
        const en = document.createElement('div'); en.className = 'gaMovieEn';
        en.appendChild(document.createTextNode(item.en));
        info.appendChild(en);
      }
      const metaParts = [];
      if (item.runtime) metaParts.push(item.runtime);
      if (item.weeks != null) metaParts.push(gaReleaseDateText(item.weeks));
      if (item.rating != null || metaParts.length) {
        const meta = document.createElement('div'); meta.className = 'gaMovieMeta';
        if (item.rating != null) {
          const star = document.createElement('span'); star.className = 'star';
          star.textContent = '★';
          meta.appendChild(star);
          meta.appendChild(document.createTextNode(' ' + item.rating.toFixed(1) + (metaParts.length ? ' ・ ' : '')));
        }
        meta.appendChild(document.createTextNode(metaParts.join(' ・ ')));
        info.appendChild(meta);
      }
      if (item.cert || item.genres) {
        const tags = document.createElement('div'); tags.className = 'gaMovieTags';
        if (item.cert) {
          const cert = document.createElement('span'); cert.className = 'gaCertBadge'; cert.textContent = item.cert;
          tags.appendChild(cert);
        }
        if (item.genres) {
          const g = document.createElement('span'); g.textContent = item.genres;
          tags.appendChild(g);
        }
        info.appendChild(tags);
      }
      card.appendChild(info);
      card.addEventListener('click', () => gaPickTrending(item));
      box.appendChild(card);
    });
  }
  function gaPickTrending(item) {
    const word = typeof item === 'string' ? item : item.word;
    const rank = typeof item === 'string' ? 0 : item.rank;
    gaTrendingPicked = true;
    gaSearched = true;
    gaCurrentWord = word;
    if (relayCode) relayPush('guest', { action: 'pick', word, rank });
    else gaPendingPick = { word, rank };
    gaShowMovieDetail(typeof item === 'string' ? { word, rank } : item);
  }
  // 電影詳情頁（仿 LINE TODAY 院線電影：評分分級/片名英文/片長上映日類型/海報右/分頁/介紹/標籤/預告片）
  function gaShowMovieDetail(item) {
    $('gaSearchWrap').style.display = 'none';
    $('gaTrendingWrap').classList.remove('open');
    const box = $('gaMovieDetail');
    box.innerHTML = '';
    const posterUrl = GA_POSTER_URLS[item.word];
    const head = document.createElement('div'); head.className = 'gaDetailHead';
    const left = document.createElement('div'); left.className = 'gaDetailLeft';
    const rateRow = document.createElement('div'); rateRow.className = 'gaDetailRateRow';
    if (item.rating != null) {
      const st = document.createElement('span'); st.className = 'gaDetailStar'; st.textContent = '★';
      const rv = document.createElement('span'); rv.className = 'gaDetailRating'; rv.textContent = item.rating.toFixed(1);
      rateRow.appendChild(st); rateRow.appendChild(rv);
    }
    if (item.cert) {
      const cert = document.createElement('span'); cert.className = 'gaCertBadge'; cert.textContent = item.cert;
      rateRow.appendChild(cert);
    }
    left.appendChild(rateRow);
    const t = document.createElement('div'); t.className = 'gaDetailTitle'; t.textContent = item.word; left.appendChild(t);
    if (item.en) { const en = document.createElement('div'); en.className = 'gaDetailEn'; en.textContent = item.en; left.appendChild(en); }
    const lines = [];
    if (item.runtime) lines.push('片長：' + item.runtime);
    if (item.weeks != null) lines.push('上映日期：' + gaReleaseDateText(item.weeks).replace('上映', ''));
    if (item.genres) lines.push('類型：' + item.genres);
    lines.forEach(s => { const l = document.createElement('div'); l.className = 'gaDetailLine'; l.textContent = s; left.appendChild(l); });
    head.appendChild(left);
    const poster = document.createElement('div'); poster.className = 'gaDetailPoster';
    poster.style.background = gaMovieGradient(item.hue || 210, false);
    if (posterUrl) {
      const pimg = document.createElement('img');
      pimg.alt = item.word; pimg.referrerPolicy = 'no-referrer';
      pimg.onerror = () => pimg.remove();
      pimg.src = posterUrl;
      poster.appendChild(pimg);
    } else {
      const pt = document.createElement('div'); pt.className = 'ptitle'; pt.textContent = item.word; poster.appendChild(pt);
    }
    head.appendChild(poster);
    box.appendChild(head);
    const tabs = document.createElement('div'); tabs.className = 'gaDetailTabs';
    const reviews = 40 + ((item.jitter || 0) * 17) + (item.rank || 1) * 3;
    [['電影資訊', true], ['場次', false], ['網友短評(' + reviews + ')', false]].forEach(([label, sel]) => {
      const tab = document.createElement('span'); tab.className = 'gaDetailTab' + (sel ? ' sel' : ''); tab.textContent = label;
      tabs.appendChild(tab);
    });
    box.appendChild(tabs);
    const syn = document.createElement('div'); syn.className = 'gaDetailSyn';
    syn.textContent = (item.synopsis ? item.synopsis + '。' : '') + '本片上映後口碑持續發酵，觀眾熱議不斷，影評一致推薦進戲院感受大銀幕的震撼與感動，錯過可惜。';
    const more = document.createElement('span'); more.className = 'gaDetailMore'; more.textContent = ' 顯示更多';
    syn.appendChild(more);
    box.appendChild(syn);
    const tags = document.createElement('div'); tags.className = 'gaDetailTags';
    ['#' + item.word].concat((item.genres || '').split('・').filter(Boolean).map(g => '#' + g)).forEach(s => {
      const chip = document.createElement('span'); chip.className = 'gaDetailChip'; chip.textContent = s; tags.appendChild(chip);
    });
    box.appendChild(tags);
    const ph = document.createElement('div'); ph.className = 'gaDetailTrailerHead'; ph.textContent = '預告片'; box.appendChild(ph);
    const row = document.createElement('div'); row.className = 'gaDetailTrailerRow';
    for (let i = 0; i < 2; i++) {
      const still = document.createElement('div'); still.className = 'gaDetailStill';
      still.style.background = gaMovieGradient((item.hue || 210) + i * 40, true);
      if (posterUrl) {
        const simg = document.createElement('img');
        simg.alt = ''; simg.loading = 'lazy'; simg.referrerPolicy = 'no-referrer';
        simg.style.objectPosition = i ? 'center 65%' : 'center 30%';
        simg.onerror = () => simg.remove();
        simg.src = posterUrl;
        still.appendChild(simg);
      }
      const tag = document.createElement('span'); tag.className = 'gaTrailerTag'; tag.textContent = '▶ 預告片';
      still.appendChild(tag);
      row.appendChild(still);
    }
    box.appendChild(row);
    const bar = document.createElement('div'); bar.className = 'gaDetailBar';
    bar.innerHTML = '<span>☺ ' + (20 + (item.jitter || 0) * 9) + '</span><span>☆ ' + reviews + '</span><span class="gaDetailShare">⇪</span>';
    box.appendChild(bar);
    $('gaMovieDetailWrap').classList.add('open');
    $('guestAudienceView').scrollTop = 0;
  }
  // 想任何東西（觀眾端）：普通清單頁，點進去看介紹即送出；停留 2.5 秒也靜默送出候選
  let gaThinkKey = '';
  let gaThinkPickedWord = '';
  let gaThinkDwellTimer = null;
  let gaThinkDwellWord = '';
  function gaRenderThink(think) {
    const t = think || { category: 'song', items: [] };
    const key = t.category + '\u0001' + (t.items || []).join('\u0001');
    if (key === gaThinkKey) return;
    gaThinkKey = key;
    const label = GC.THINK_CATEGORY_LABELS[t.category] || '清單';
    $('gaThinkTitle').textContent = label + '清單';
    $('gaThinkSub').textContent = '慢慢看，點進去看介紹';
    const box = $('gaThinkList');
    box.innerHTML = '';
    (t.items || []).forEach((word, i) => {
      const row = document.createElement('button');
      row.className = 'gaThinkRow';
      row.dataset.gaThinkWord = word;
      row.dataset.gaThinkRank = i + 1;
      const n = document.createElement('span'); n.className = 'n'; n.textContent = word;
      const chev = document.createElement('span'); chev.className = 'chev'; chev.textContent = '›';
      row.appendChild(n); row.appendChild(chev);
      row.addEventListener('click', () => gaPickThink(word, i + 1, true));
      box.appendChild(row);
    });
    gaThinkObserveDwell();
  }
  function gaThinkObserveDwell() {
    const view = $('guestAudienceView');
    if (!view || view.dataset.thinkDwellBound) return;
    view.dataset.thinkDwellBound = '1';
    let ticking = false;
    view.addEventListener('scroll', () => {
      if (!gaState || gaState.experience !== 'think' || gaThinkPickedWord) return;
      if (ticking) return;
      ticking = true;
      setTimeout(() => {
        ticking = false;
        const mid = window.innerHeight / 2;
        let best = null, bestDist = 1e9;
        document.querySelectorAll('.gaThinkRow').forEach(row => {
          const r = row.getBoundingClientRect();
          const d = Math.abs((r.top + r.bottom) / 2 - mid);
          if (d < bestDist) { bestDist = d; best = row; }
        });
        const word = best ? best.dataset.gaThinkWord : '';
        if (!word || word === gaThinkDwellWord) return;
        gaThinkDwellWord = word;
        clearTimeout(gaThinkDwellTimer);
        gaThinkDwellTimer = setTimeout(() => {
          if (gaState && gaState.experience === 'think' && !gaThinkPickedWord && gaThinkDwellWord === word) {
            gaPickThink(word, Number(best.dataset.gaThinkRank), false);
          }
        }, 2500);
      }, 120);
    }, { passive: true });
  }
  function gaPickThink(word, rank, openDetail) {
    if (openDetail) gaThinkPickedWord = word;
    gaCurrentWord = word;
    if (relayCode) relayPush('guest', { action: 'think-pick', word, rank });
    else gaPendingPick = { word, rank, action: 'think-pick' };
    if (!openDetail) return;
    $('gaThinkDetailTitle').textContent = word;
    $('gaThinkDetailBody').textContent = '「' + word + '」是這份清單裡很受歡迎的一個選擇。很多人第一眼就會注意到它，也常被拿來當作討論與回憶的起點。慢慢看，不用急著決定。';
    $('gaThinkProphecy').classList.remove('open');
    $('gaThinkListView').style.display = 'none';
    $('gaThinkDetail').classList.add('open');
    $('guestAudienceView').scrollTop = 0;
    if (gaState && gaState.prophecy && gaState.thinkRevealed) gaShowThinkProphecy(gaState.prophecy);
  }
  function gaShowThinkProphecy(p) {
    if (!p) return;
    const el = $('gaThinkProphecy');
    el.textContent = GC.fillProphecy(p.text || '', gaCurrentWord);
    el.classList.add('open');
  }
  function gaDrawSetup() {
    const cv = $('gaCanvas');
    const resizeGa = () => {
      const r = cv.getBoundingClientRect();
      cv.width = Math.max(300, Math.round(r.width * 2));
      cv.height = Math.max(300, Math.round(r.height * 2));
      gaRedraw();
    };
    const pos = e => {
      const r = cv.getBoundingClientRect();
      return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
    };
    cv.addEventListener('pointerdown', e => {
      cv.setPointerCapture(e.pointerId);
      gaCurrent = [pos(e)];
      gaStrokes.push(gaCurrent);
      gaRedraw();
    });
    cv.addEventListener('pointermove', e => {
      if (!gaCurrent) return;
      gaCurrent.push(pos(e));
      gaRedraw();
      if (!gaPushTimer) {
        gaPushTimer = setTimeout(() => { gaPushTimer = null; relayPush('strokes', { strokes: gaStrokes }); }, 700);
      }
    });
    const endStroke = () => {
      if (!gaCurrent) return;
      gaCurrent = null;
      relayPush('strokes', { strokes: gaStrokes });
    };
    cv.addEventListener('pointerup', endStroke);
    cv.addEventListener('pointercancel', endStroke);
    const thinkBack=$('gaThinkBack'); if(thinkBack) thinkBack.addEventListener('click',()=>{gaThinkPickedWord='';gaGoHome();});
    $('gaClearBtn').addEventListener('click', () => {
      gaStrokes = [];
      gaCurrent = null;
      gaRedraw();
      relayPush('strokes', { strokes: [] });
    });
    window.addEventListener('resize', resizeGa);
    resizeGa();
  }
  function gaRedraw() {
    const cv = $('gaCanvas');
    if (!cv || !cv.width) return;
    const c = cv.getContext('2d');
    c.fillStyle = '#fff';
    c.fillRect(0, 0, cv.width, cv.height);
    c.strokeStyle = '#202124';
    c.lineWidth = 7;
    c.lineCap = 'round';
    c.lineJoin = 'round';
    gaStrokes.forEach(s => {
      if (!s.length) return;
      c.beginPath();
      s.forEach((p, i) => { const x = p.x * cv.width, y = p.y * cv.height; i ? c.lineTo(x, y) : c.moveTo(x, y); });
      c.stroke();
    });
  }
  async function gaPoll() {
    if (!relayCode) return;
    try {
      const r = await fetch('https://doodle-morph.guanxing.workers.dev/api/pull?code=' + relayCode + '&client=' + encodeURIComponent(CLIENT_ID) + '&since=' + Date.now(), { cache: 'no-store' });
      const d = await r.json();
      gaFailCount = 0;
      const view = GC.guestViewState(d);
      if (view.view === 'error' || view.view === 'ended') {
        gaShowError();
        return;
      }
      gaState = view;
      $('gaErrorWrap').classList.remove('open');
      if (view.experience === 'album') {
        $('gaSearchWrap').style.display = 'none';
        $('gaDrawWrap').classList.remove('open');
        $('gaPhotoWrap').classList.remove('open');
        $('gaTrendingWrap').classList.remove('open');
        gaHideNewWraps();
        $('gaAlbumWrap').classList.add('open');
        gaRenderAlbum(view);
      } else if (view.experience === 'memory') {
        $('gaSearchWrap').style.display = 'none';
        $('gaDrawWrap').classList.remove('open');
        $('gaPhotoWrap').classList.remove('open');
        $('gaTrendingWrap').classList.remove('open');
        gaHideNewWraps();
        $('gaEspWrap').classList.add('open');
        gaRenderEsp(view);
      } else if (view.experience === 'stopwatch') {
        $('gaSearchWrap').style.display = 'none';
        $('gaDrawWrap').classList.remove('open');
        $('gaPhotoWrap').classList.remove('open');
        $('gaTrendingWrap').classList.remove('open');
        gaHideNewWraps();
        $('gaSwWrap').classList.add('open');
      } else if (view.experience === 'locktime') {
        $('gaSearchWrap').style.display = 'none';
        $('gaDrawWrap').classList.remove('open');
        $('gaPhotoWrap').classList.remove('open');
        $('gaTrendingWrap').classList.remove('open');
        gaHideNewWraps();
        $('gaLockWrap').classList.add('open');
        gaRenderLock(view);
      } else if (view.experience === 'group') {
        $('gaSearchWrap').style.display = 'none';
        $('gaDrawWrap').classList.remove('open');
        $('gaPhotoWrap').classList.remove('open');
        $('gaTrendingWrap').classList.remove('open');
        gaHideNewWraps();
        $('gaGroupWrap').classList.add('open');
        gaRenderGroup(view);
      } else if (view.experience === 'think') {
        $('gaSearchWrap').style.display = 'none';
        $('gaDrawWrap').classList.remove('open');
        $('gaPhotoWrap').classList.remove('open');
        $('gaTrendingWrap').classList.remove('open');
        gaHideNewWraps();
        $('gaThinkWrap').classList.add('open');
        gaRenderThink(view.think);
        if (view.prophecy && view.thinkRevealed && gaThinkPickedWord) gaShowThinkProphecy(view.prophecy);
      } else if (view.experience === 'draw') {
        $('gaSearchWrap').style.display = 'none';
        $('gaPhotoWrap').classList.remove('open');
        $('gaTrendingWrap').classList.remove('open');
        gaHideNewWraps();
        $('gaDrawWrap').classList.add('open');
      } else if (view.experience === 'photo') {
        $('gaSearchWrap').style.display = 'none';
        $('gaDrawWrap').classList.remove('open');
        $('gaTrendingWrap').classList.remove('open');
        gaHideNewWraps();
        $('gaPhotoWrap').classList.add('open');
      } else if (view.experience === 'trending') {
        $('gaDrawWrap').classList.remove('open');
        $('gaPhotoWrap').classList.remove('open');
        gaRenderTrending(view.trending && view.trending.length ? view.trending : GC.DEFAULT_TRENDING);
        if (!gaTrendingPicked) {
          $('gaSearchWrap').style.display = 'none';
          $('gaMovieDetailWrap').classList.remove('open');
          $('gaTrendingWrap').classList.add('open');
        }
      } else {
        gaTrendingPicked = false;
        gaThinkPickedWord = '';
        gaAlbumStopped = null;
        $('gaDrawWrap').classList.remove('open');
        $('gaPhotoWrap').classList.remove('open');
        $('gaTrendingWrap').classList.remove('open');
        gaHideNewWraps();
        $('gaSearchWrap').style.display = '';
        if (view.voiceFrozen && gaVoiceOn) gaStopVoice();
      }
      gaProphecySeq = view.prophecySeq;
      // 預言顯示以「已顯示序號」判定，不用輪詢序號（先到的輪詢會吃掉序號導致搜尋後不揭曉，2026-12-22 實測抓到）
      if (gaSearched && view.revealMode === 'page' && view.prophecy && view.prophecySeq !== gaProphecyShownSeq) {
        gaProphecyShownSeq = view.prophecySeq;
        gaShowProphecy(view.prophecy);
      }
      relayPush('guest', { action: 'ping' });
    } catch (e) {
      gaFailCount++;
      if (gaFailCount >= 8) gaShowError();
    }
  }
  function gaDownscalePhoto(file) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      const url = URL.createObjectURL(file);
      img.onload = () => {
        try {
          const max = 1024;
          const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
          const cv = document.createElement('canvas');
          cv.width = Math.max(1, Math.round(img.naturalWidth * scale));
          cv.height = Math.max(1, Math.round(img.naturalHeight * scale));
          cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
          URL.revokeObjectURL(url);
          resolve(cv.toDataURL('image/jpeg', 0.82));
        } catch (e) { reject(e); }
      };
      img.onerror = reject;
      img.src = url;
    });
  }
  let gaPendingWord = null;
  let gaConnected = false;
  let gaConnectWaiters = [];
  function gaWaitConnected() {
    if (gaConnected) return Promise.resolve(true);
    return new Promise(res => gaConnectWaiters.push(res));
  }
  function gaConnect(code) {
    if (gaConnected || !code) return;
    gaConnected = true;
    relayCode = code;
    gaConnectWaiters.splice(0).forEach(r => r(true));
    relayPush('guest', { action: 'join' }).then(r => {
      if (r && r.ok === false && (r.error === 'guest-expired' || r.error === 'guest-ended')) gaShowError();
    });
    if (gaPendingWord) { const w = gaPendingWord; gaPendingWord = null; relayPush('guest', { action: 'search', word: w }); }
    if (gaPendingPick) { const p = gaPendingPick; gaPendingPick = null; relayPush('guest', { action: p.action || 'pick', word: p.word, rank: p.rank }); }
    if (gaStrokes.length) relayPush('strokes', { strokes: gaStrokes });
    gaPoll();
    gaPollTimer = setInterval(gaPoll, 1600);
  }
  async function gaAutoConnect() {
    while (!gaConnected) {
      try {
        const r = await fetch('https://doodle-morph.guanxing.workers.dev/api/guest-current', { cache: 'no-store' });
        const d = await r.json();
        if (d && d.ok && d.code) { gaConnect(d.code); return; }
      } catch (e) {}
      await new Promise(r => setTimeout(r, 1500));
    }
  }
  // ===== 觀眾端：數字相冊 =====
  function gaRenderAlbum(view) {
    const grid = $('gaAlbumGrid');
    if (!grid || !GC) return;
    if (gaAlbumSeed == null) gaAlbumSeed = Math.floor(Math.random() * 1e9);
    if (!grid.children.length) {
      GC.albumTiles(gaAlbumSeed).forEach(n => {
        const d = document.createElement('div');
        d.className = 'gaAlbumTile';
        d.dataset.n = n;
        d.textContent = n;
        grid.appendChild(d);
      });
    }
    const reveal = view && view.albumReveal;
    if (reveal && gaAlbumStopped == null) gaAlbumShowReveal(reveal);
  }
  function gaAlbumShowReveal(n) {
    gaAlbumStopped = n;
    const num = $('gaAlbumRevealNum');
    if (num) num.textContent = n;
    const rev = $('gaAlbumReveal');
    if (rev) rev.classList.add('open');
    document.querySelectorAll('.gaAlbumTile').forEach(t => t.classList.toggle('hit', Number(t.dataset.n) === n));
  }
  // ===== 觀眾端：記憶竄改 ESP =====
  function gaRenderEsp(view) {
    const grid = $('gaEspGrid');
    if (!grid || !GC) return;
    const isTarget = view.memoryVersion === 'target';
    const symbols = GC.memorySymbols(isTarget, view.memoryRevealed);
    const key = symbols.map(x => x.id).join(',') + (view.memoryRevealed ? ':r' : '');
    if (grid.dataset.key !== key) {
      grid.dataset.key = key;
      grid.innerHTML = '';
      symbols.forEach(sym => {
        const d = document.createElement('div');
        d.className = 'gaEspSym' + (view.memoryRevealed && sym.id === GC.ESP_MISSING.id ? ' missing' : '');
        d.innerHTML = '<div class="g">' + sym.glyph + '</div><div class="n">' + sym.name + '</div>';
        grid.appendChild(d);
      });
    }
    const note = $('gaEspNote');
    if (note) {
      note.style.display = view.memoryRevealed ? '' : 'none';
      if (view.memoryRevealed) note.textContent = isTarget ? '你剛才少看了一個——星形。' : '有人剛才少看了一個符號。';
    }
  }
  // ===== 觀眾端：秒表 =====
  function gaSwRender() {
    const el = $('gaSwTime');
    if (!el || !GC) return;
    const ms = gaSw.running ? gaSw.elapsed + (performance.now() - gaSw.startAt) : gaSw.elapsed;
    el.textContent = GC.formatStopwatch(ms);
    if (gaSw.freezeAt != null && ms >= gaSw.freezeAt) {
      gaSw.elapsed = gaSw.freezeAt;
      gaSw.running = false;
      gaSw.freezeAt = null;
      el.textContent = GC.formatStopwatch(gaSw.elapsed);
      const btn = $('gaSwStartBtn');
      if (btn) { btn.textContent = '開始'; btn.className = 'gaSwBtn start'; }
      return;
    }
    if (gaSw.running) gaSw.raf = requestAnimationFrame(gaSwRender);
  }
  async function gaSwToggle() {
    const btn = $('gaSwStartBtn');
    if (!gaSw.running) {
      gaSw.running = true;
      gaSw.startAt = performance.now();
      if (btn) { btn.textContent = '停止'; btn.className = 'gaSwBtn stop'; }
      gaSwRender();
      return;
    }
    // 按停：伺服器決定尾數，顯示自然遞增到尾數吻合才凍結（不跳秒）
    const elapsed = gaSw.elapsed + (performance.now() - gaSw.startAt);
    let delayMs = 0;
    try {
      const r = await relayPush('guest', { action: 'sw-stop', elapsedMs: Math.round(elapsed) });
      if (r && r.ok && Number.isFinite(r.delayMs)) delayMs = r.delayMs;
    } catch (e) {}
    gaSw.freezeAt = elapsed + delayMs;
    if (delayMs <= 0) gaSwRender();
  }
  // ===== 觀眾端：假鎖定畫面 =====
  function gaRenderLock(view) {
    if (!GC) return;
    const off = view.lockOffset || 5;
    if (gaLockOffset !== off) { gaLockOffset = off; gaLockStep = 0; }
    const d = GC.lockDisplayDate(Date.now(), off, gaLockStep);
    $('gaLockDate').textContent = GC.formatLockDate(d);
    $('gaLockTime').textContent = GC.formatLockTime(d);
    $('gaLockHint').textContent = gaLockStep >= off ? '時間回來了' : '輕點螢幕';
  }
  function gaLockTap() {
    if (!GC || gaLockTimer) return;
    const off = gaLockOffset || 5;
    if (gaLockStep >= off) return;
    relayPush('guest', { action: 'lock-tap' });
    // 逐分鐘跳回正確時間
    gaLockTimer = setInterval(() => {
      gaLockStep++;
      gaRenderLock(gaState || { lockOffset: off });
      if (gaLockStep >= off) { clearInterval(gaLockTimer); gaLockTimer = 0; }
    }, 650);
  }
  // ===== 觀眾端：團體預言 =====
  function gaRenderGroup(view) {
    if (!GC) return;
    const step = view.groupStep || 0;
    const grid = $('gaGroupGrid');
    const done = $('gaGroupDone');
    const title = $('gaGroupTitle');
    const sub = $('gaGroupSub');
    if (view.groupRevealed && view.groupAnswers && view.groupAnswers.length >= 3) {
      grid.style.display = 'none';
      done.style.display = '';
      title.textContent = '預言揭曉';
      sub.textContent = '';
      done.innerHTML = view.groupAnswers.map((a, i) => '第 ' + (i + 1) + ' 位選的牌：' + a).join('<br>');
      return;
    }
    if (step >= 3 || gaGroupAnsweredStep === step - 1 && step > 0 && gaGroupAnsweredStep >= 0 && step <= gaGroupAnsweredStep + 1 && gaGroupAnsweredStep === step - 1) {
      // 已回答本步或三位完成：等待
      if (step >= 3 || gaGroupAnsweredStep === step - 1) {
        grid.style.display = 'none';
        done.style.display = '';
        title.textContent = step >= 3 ? '三位都選好了' : '選好了';
        sub.textContent = '';
        done.textContent = '記住你選的牌，不要說出來。';
        return;
      }
    }
    grid.style.display = '';
    done.style.display = 'none';
    if (gaGroupSeed == null) gaGroupSeed = Math.floor(Math.random() * 1e9);
    const force = view.groupForce || GC.GROUP_FORCE_DEFAULT;
    const cards = step === 2 ? GC.groupThirdGrid(force, gaGroupSeed) : GC.groupFirstGrid(gaGroupSeed + step * 131);
    const key = step + ':' + cards.join(',');
    if (grid.dataset.key !== key) {
      grid.dataset.key = key;
      grid.innerHTML = '';
      cards.forEach(card => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'gaGroupCard' + (/紅心|方塊/.test(card) ? ' red' : '');
        b.textContent = card;
        b.addEventListener('click', async () => {
          gaGroupAnsweredStep = step;
          grid.style.display = 'none';
          done.style.display = '';
          title.textContent = '選好了';
          sub.textContent = '';
          done.textContent = '記住你選的牌：' + card + '，不要說出來。';
          await relayPush('guest', { action: 'group-answer', answer: card });
          gaPoll();
        });
        grid.appendChild(b);
      });
    }
    title.textContent = '第 ' + (step + 1) + ' 位，選一張牌';
    sub.textContent = step === 0 ? '紅牌黑牌都可以，選一張你有感覺的'
      : step === 1 ? '單數雙數都可以，選一張你有感覺的'
      : '請選一張人頭牌——但這是你的人生，該叛逆就叛逆';
  }
  // ===== 觀眾端：語音輸入（Web Speech API）=====
  function gaStopVoice() {
    gaVoiceOn = false;
    if (gaVoiceRec) { try { gaVoiceRec.stop(); } catch (e) {} gaVoiceRec = null; }
  }
  function gaStartVoice() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) return false; // 不支援：維持 Google 頁外觀不穿幫
    try {
      const rec = new SR();
      rec.lang = 'zh-TW';
      rec.interimResults = true;
      rec.continuous = true;
      let lastSent = 0;
      rec.onresult = e => {
        let text = '';
        for (let i = 0; i < e.results.length; i++) text += e.results[i][0].transcript;
        text = text.trim();
        if (!text) return;
        const stopWord = text.includes('見證');
        const now = Date.now();
        if (stopWord || now - lastSent > 700) {
          lastSent = now;
          relayPush('guest', { action: 'voice', text, stopWord });
        }
        if (stopWord) gaStopVoice();
      };
      rec.onerror = () => gaStopVoice(); // 權限被拒走備援：頁面不變
      rec.onend = () => { gaVoiceOn = false; };
      rec.start();
      gaVoiceRec = rec;
      gaVoiceOn = true;
      return true;
    } catch (e) { return false; }
  }
  async function initGuestAudience() {
    if (!GC) return;
    document.title = 'Google';
    try {
      const gIcon = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><path fill="#FFC107" d="M43.6 20.1H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.9 1.2 8 3l5.7-5.7C34.3 6.1 29.3 4 24 4 13 4 4 13 4 24s9 20 20 20 20-9 20-20c0-1.3-.1-2.6-.4-3.9z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.9 1.2 8 3l5.7-5.7C34.3 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.1H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C36.9 39.2 44 34 44 24c0-1.3-.1-2.6-.4-3.9z"/></svg>');
      document.querySelectorAll('link[rel="icon"], link[rel="apple-touch-icon"]').forEach(l => { l.href = gIcon; });
    } catch (e) {}
    $('gaErrReload').addEventListener('click', () => location.reload());
    $('guestAudienceView').classList.add('open');
    $('notesChrome').style.display = 'none';
    canvas.style.display = 'none';
    // 首頁搜尋膠囊（2026-12-22 依真 Google 截圖改版）：點膠囊任何位置聚焦輸入，AI 星芒圖示送出搜尋
    $('gaSearchBox').addEventListener('click', e => { if (e.target.closest('#gaClearBtn')) return; $('gaSearchInput').focus(); });
    $('gaAiSearchBtn').addEventListener('click', gaSubmitSearch);
    ['gaPlusBtn', 'gaLensBtn'].forEach(id => $(id).addEventListener('click', () => $('gaSearchInput').focus()));
    $('gaMicBtn').addEventListener('click', () => {
      // 語音模式開：麥克風收音傳表演者端；不支援/沒開：維持原行為聚焦搜尋框
      if (gaState && gaState.voiceMode && !gaState.voiceFrozen && gaStartVoice()) return;
      $('gaSearchInput').focus();
    });
    const albumStop = $('gaAlbumStopBtn');
    if (albumStop) albumStop.addEventListener('click', async () => {
      if (gaAlbumStopped != null) return;
      try {
        const r = await relayPush('guest', { action: 'stop' });
        if (r && r.ok && Number.isInteger(r.stopped)) gaAlbumShowReveal(r.stopped);
      } catch (e) {}
    });
    const swBtn = $('gaSwStartBtn');
    if (swBtn) swBtn.addEventListener('click', gaSwToggle);
    const swLap = $('gaSwLapBtn');
    if (swLap) swLap.addEventListener('click', () => {
      if (!gaSw.running && !gaSw.elapsed) return;
      const ms = gaSw.running ? gaSw.elapsed + (performance.now() - gaSw.startAt) : gaSw.elapsed;
      gaSw.laps.push(ms);
      const box = $('gaSwLaps');
      if (box) {
        const row = document.createElement('div');
        row.className = 'gaSwLap';
        row.innerHTML = '<span>圈數 ' + gaSw.laps.length + '</span><span>' + GC.formatStopwatch(ms) + '</span>';
        box.prepend(row);
      }
    });
    const lockWrap = $('gaLockWrap');
    if (lockWrap) lockWrap.addEventListener('click', gaLockTap);
    $('gaSearchInput').addEventListener('input', () => $('gaClearBtn').classList.toggle('open', $('gaSearchInput').value.length > 0));
    $('gaClearBtn').addEventListener('click', () => { $('gaSearchInput').value = ''; $('gaClearBtn').classList.remove('open'); $('gaSearchInput').focus(); });
    $('gaResPill').addEventListener('click', gaGoHome);
    $('gaResLogo').addEventListener('click', gaGoHome);
    $('gaArticleBack').addEventListener('click', gaCloseArticle);
    document.querySelectorAll('[data-gatab]').forEach(b => b.addEventListener('click', () => gaShowTab(b.dataset.gatab)));
    $('gaPhotoInput').addEventListener('change', () => {
      const file = $('gaPhotoInput').files && $('gaPhotoInput').files[0];
      if (!file) return;
      const img = $('gaPhotoPreview');
      img.src = URL.createObjectURL(file);
      img.style.display = 'block';
      $('gaPhotoBtn').style.display = 'block';
      $('gaPhotoStatus').classList.remove('open');
    });
    $('gaPhotoBtn').addEventListener('click', async () => {
      const file = $('gaPhotoInput').files && $('gaPhotoInput').files[0];
      if (!file) return;
      $('gaPhotoBtn').style.display = 'none';
      $('gaPhotoPick').style.display = 'none';
      $('gaLensMatches').classList.remove('open');
      $('gaPhotoStatus').classList.add('open');
      $('gaPhotoStatus').querySelector('.gaSpinner').style.display = '';
      $('gaPhotoStatusText').textContent = '搜尋中…';
      try {
        const connected = await Promise.race([gaWaitConnected(), new Promise(r => setTimeout(() => r(false), 60000))]);
        if (!connected) throw new Error('not-connected');
        const dataUrl = await gaDownscalePhoto(file);
        const r = await fetch('https://doodle-morph.guanxing.workers.dev/api/ai-photo?code=' + relayCode, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ image: dataUrl })
        });
        const d = await r.json();
        if (d && d.ok) {
          $('gaPhotoStatusText').textContent = '已找到相關結果';
          $('gaPhotoStatus').querySelector('.gaSpinner').style.display = 'none';
          const grid = $('gaLensGrid');
          grid.innerHTML = '';
          [['相似圖片', 0], ['相關地點', 2], ['相關物件', 3], ['更多結果', 5]].forEach(([cap, gi]) => {
            const tile = document.createElement('div'); tile.className = 'gaLensTile';
            const ph = document.createElement('div'); ph.className = 'ph'; gaSetScene(ph, gi * 3 + 1);
            const c = document.createElement('div'); c.className = 'cap'; c.textContent = cap;
            tile.appendChild(ph); tile.appendChild(c); grid.appendChild(tile);
          });
          $('gaLensMatches').classList.add('open');
        } else {
          $('gaPhotoStatusText').textContent = '搜尋失敗，請再試一次';
          $('gaPhotoBtn').style.display = 'block';
          $('gaPhotoPick').style.display = '';
        }
      } catch (e) {
        $('gaPhotoStatusText').textContent = '搜尋失敗，請再試一次';
        $('gaPhotoBtn').style.display = 'block';
        $('gaPhotoPick').style.display = '';
      }
    });
    $('gaSearchInput').addEventListener('keydown', e => { if (e.key === 'Enter') gaSubmitSearch(); });
    gaDrawSetup();
    if (GUEST_AUTO) gaAutoConnect(); else gaConnect(GUEST_CODE);
  }

  function setMagic(m) {
    if (!MAGICS.includes(m)) return;
    S.magic = m;
    save();
    if (IS_PERFORMER) {
      if (!homeOpen) { // 主畫面中只記選擇，點卡片才進演出
        if (m === 'doodle') { exitWall(); exitNumber(); exitFlip(); exitGuest(); exitCharge(); exitTimenow(); exitAiPhone(); drawIdle(); }
        else if (m === 'number') { exitFlip(); exitGuest(); enterNumber(); }
        else if (m === 'flip') enterFlip();
        else if (m === 'guest') enterGuest();
        else if (m === 'ai') enterAi();
        else if (m === 'mail') enterMail();
        else if (m === 'charge') enterCharge();
        else if (m === 'timenow') enterTimenow();
        else if (m === 'aiphone') enterAiPhone();
        else { exitNumber(); exitFlip(); exitGuest(); enterWall(); }
      }
      syncSettingsUI();
    }
    relayPushTarget();
  }


  // ---------- 充電幻象（v44） ----------
  let chargeActive = false;
  let chargeLockOpen = false;
  let chargeValue = 20;
  let chargeRunning = false;
  let chargeRaf = null;
  let chargeLastTs = 0;
  let chargeClockTimer = null;
  const CHARGE_WALL_KEY = 'doodle-morph-charge-wall';
  let chargeWallImg = '';
  try { const w = localStorage.getItem(CHARGE_WALL_KEY); if (w && /^data:image\//.test(w)) chargeWallImg = w; } catch (e) {}
  function setChargeWallImg(dataUrl) {
    chargeWallImg = dataUrl || '';
    try {
      if (chargeWallImg) localStorage.setItem(CHARGE_WALL_KEY, chargeWallImg);
      else localStorage.removeItem(CHARGE_WALL_KEY);
    } catch (e) { alert('儲存空間不足，桌布圖片太大。'); chargeWallImg = ''; }
    syncChargeSetup();
  }
  const CHARGE_EFFECT_LABEL = { up: '神奇充電', super: '超級充電' };
  const CHARGE_SPEED_LABEL = { 1: '慢', 2: '中', 5: '快', 10: '極快' };
  let realBatteryPct = null; // 神奇充電終點＝真實電量（原生 UIDevice / getBattery）；未讀到前 null，絕不預設 100
  function setRealBattery(level) {
    if (typeof level !== 'number' || !(level >= 0) || level > 1) return false;
    realBatteryPct = Math.round(level * 100);
    const f = $('fsbBattFill'); if (f) f.style.width = realBatteryPct + '%';
    const ch = $('homeTargetCharge'); if (ch) ch.textContent = '目前設定：' + chargeSummaryText();
    const sm = $('chargeSummary'); if (sm) sm.textContent = chargeSummaryText();
    return true;
  }
  async function refreshRealBattery() {
    try {
      const plugin = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.VolumeButtons;
      if (plugin && plugin.batteryLevel) {
        const r = await plugin.batteryLevel();
        if (r && setRealBattery(r.level)) return realBatteryPct;
      }
    } catch (e) {}
    try {
      if (navigator.getBattery) { const b = await navigator.getBattery(); setRealBattery(b.level); }
    } catch (e) {}
    return realBatteryPct;
  }
  function chargeGoal() {
    if (S.chargeGoalMode === 'custom') return S.chargeTarget;
    if (S.chargeGoalMode === '100') return 100;
    return S.chargeEffect === 'super' ? 300 : realBatteryPct; // 真實電量：停在手機實際電量，未讀到回 null（不跑）；超級充電衝 300
  }
  function chargeSummaryText() {
    const goal = chargeGoal();
    const goalText = goal == null ? '真實電量' : goal + '%';
    return CHARGE_EFFECT_LABEL[S.chargeEffect] + ' · ' + S.chargeStart + '% → ' + goalText + ' · ' + CHARGE_SPEED_LABEL[S.chargeSpeed] + '速';
  }
  function syncChargeSetup() {
    document.querySelectorAll('[data-ceffect]').forEach(b => b.classList.toggle('sel', b.dataset.ceffect === S.chargeEffect));
    document.querySelectorAll('[data-cspeed]').forEach(b => b.classList.toggle('sel', Number(b.dataset.cspeed) === S.chargeSpeed));
    document.querySelectorAll('[data-cstyle]').forEach(b => b.classList.toggle('sel', b.dataset.cstyle === S.chargeStyle));
    document.querySelectorAll('[data-cwp]').forEach(b => b.classList.toggle('sel', !chargeWallImg && Number(b.dataset.cwp) === S.chargeWall));
    const wpBtn = $('chargeWallPickBtn'); if (wpBtn) wpBtn.textContent = chargeWallImg ? '自訂桌布已設定（點按更換）' : '自訂桌布（選擇圖片）';
    const wpClear = $('chargeWallClearBtn'); if (wpClear) wpClear.style.display = chargeWallImg ? 'block' : 'none';
    document.querySelectorAll('[data-cstart]').forEach(b => b.classList.toggle('sel', Number(b.dataset.cstart) === S.chargeStart));
    document.querySelectorAll('[data-ctarget]').forEach(b => b.classList.toggle('sel', Number(b.dataset.ctarget) === S.chargeTarget));
    const sv = $('chargeStartVal'); if (sv) sv.textContent = S.chargeStart + '%';
    const tv = $('chargeTargetVal'); if (tv) tv.textContent = S.chargeTarget + '%';
    const tw = $('chargeTargetWrap'); if (tw) tw.style.display = S.chargeGoalMode === 'custom' ? '' : 'none';
    document.querySelectorAll('[data-cgoal]').forEach(b => b.classList.toggle('sel', b.dataset.cgoal === S.chargeGoalMode));
    const sm = $('chargeSummary'); if (sm) sm.textContent = chargeSummaryText();
  }
  function renderChargeLock() {
    const shown = Math.round(chargeValue);
    const sbFill = document.querySelector('#chargeLock .fsbBattFill');
    if (sbFill) { sbFill.style.width = Math.max(0, Math.min(100, shown)) + '%'; sbFill.style.background = '#30d158'; }
    const num = $('clPctNum'); if (num) num.textContent = shown;
    const lab = $('clLabelText');
    if (lab) lab.textContent = (!chargeRunning && chargeValue >= 100 && S.chargeEffect === 'up') ? '已充滿' : '正在充電';
    const fill = $('clBattFill');
    if (fill) { fill.style.width = Math.max(0, Math.min(100, shown)) + '%'; fill.style.background = '#30d158'; }
    const arc = $('clMagArc'), arc2 = $('clMagArc2'), mt = $('clMagText');
    if (arc) arc.style.strokeDashoffset = 553 * (1 - Math.max(0, Math.min(100, shown)) / 100);
    if (arc2) arc2.style.strokeDashoffset = 440 * (1 - Math.max(0, Math.min(200, shown - 100)) / 200);
    if (mt) mt.textContent = '已充電' + shown + '%';
  }
  function updateChargeClock() {
    const d = new Date();
    const wk = ['日', '一', '二', '三', '四', '五', '六'][d.getDay()];
    const de = $('clDate'); if (de) de.textContent = (d.getMonth() + 1) + '月' + d.getDate() + '日週' + wk;
    const te = $('clTime'); if (te) te.textContent = d.getHours() + ':' + String(d.getMinutes()).padStart(2, '0');
    syncFakeSBTime();
  }
  function chargeStep(ts) {
    if (!chargeRunning) return;
    const dt = Math.min(0.1, (ts - chargeLastTs) / 1000 || 0);
    chargeLastTs = ts;
    const goal = chargeGoal();
    if (goal == null) { chargeRunning = false; renderChargeLock(); return; }
    const dir = Math.sign(goal - chargeValue);
    if (dir === 0) { chargeRunning = false; renderChargeLock(); return; }
    chargeValue += dir * S.chargeSpeed * dt;
    if ((dir > 0 && chargeValue >= goal) || (dir < 0 && chargeValue <= goal)) {
      chargeValue = goal;
      chargeRunning = false;
      renderChargeLock();
      buzz();
      return;
    }
    renderChargeLock();
    chargeRaf = requestAnimationFrame(chargeStep);
  }
  let chargeHoldSeq = 0;
  async function startChargeHold() { // v50：按住才充電/放電，放開停在當前數字
    if (!chargeLockOpen || chargeRunning) return;
    const seq = ++chargeHoldSeq;
    if (S.chargeEffect !== 'super' && S.chargeGoalMode === 'real') await refreshRealBattery(); // 終點用當下真實電量
    if (seq !== chargeHoldSeq || !chargeLockOpen || chargeRunning) return; // 已放開/已離開
    const goal = chargeGoal();
    if (goal == null) return; // 讀不到真實電量就不衝（不預設 100）
    if (chargeValue >= goal) chargeValue = Math.min(S.chargeStart, goal); // 已到終點再按住：回起始重演
    chargeRunning = true;
    chargeLastTs = performance.now();
    renderChargeLock();
    chargeRaf = requestAnimationFrame(chargeStep);
  }
  function stopChargeHold() {
    chargeHoldSeq++; // 作廢還在等電量刷新的啟動
    if (!chargeRunning) return;
    chargeRunning = false;
    if (chargeRaf) cancelAnimationFrame(chargeRaf);
    renderChargeLock();
  }
  async function openChargeLock() {
    await refreshRealBattery();
    syncChargeSetup();
    const goal0 = chargeGoal();
    chargeValue = goal0 == null ? S.chargeStart : Math.min(S.chargeStart, goal0);
    chargeRunning = false;
    chargeLockOpen = true;
    const lock = $('chargeLock');
    lock.className = 'open wp' + S.chargeWall + (S.chargeStyle === 'magsafe' ? ' magsafe' : '') + (IS_NATIVE ? ' native' : '');
    if (S.chargeStyle === 'lock' && chargeWallImg) {
      lock.style.backgroundImage = 'url("' + chargeWallImg + '")';
      lock.style.backgroundSize = 'cover';
      lock.style.backgroundPosition = 'center';
    } else { lock.style.backgroundImage = ''; lock.style.backgroundSize = ''; lock.style.backgroundPosition = ''; }
    lock.setAttribute('aria-hidden', 'false');
    const wpBase = S.chargeStyle === 'magsafe' ? '#000000' : (['#0b0e26', '#06231c', '#260a16', '#101013'][S.chargeWall] || '#0b0e26');
    document.documentElement.style.background = wpBase;
    document.body.style.background = wpBase;
    setThemeColor(wpBase);
    updateChargeClock();
    renderChargeLock();
    if (chargeClockTimer) clearInterval(chargeClockTimer);
    chargeClockTimer = setInterval(updateChargeClock, 10000);
  }
  function closeChargeLock() {
    chargeRunning = false;
    chargeLockOpen = false;
    if (chargeRaf) cancelAnimationFrame(chargeRaf);
    if (chargeClockTimer) { clearInterval(chargeClockTimer); chargeClockTimer = null; }
    const lock = $('chargeLock');
    if (lock) { lock.classList.remove('open'); lock.setAttribute('aria-hidden', 'true'); }
    document.documentElement.style.background = '';
    document.body.style.background = '';
    setThemeColor('#f2f2f7');
    try { if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen(); } catch (e) {}
  }
  function enterCharge() {
    exitWall(); exitNumber(); exitFlip(); exitGuest(); exitTimenow(); exitAiPhone();
    chargeActive = true;
    setThemeColor('#f2f2f7');
    refreshRealBattery().then(syncChargeSetup);
    syncChargeSetup();
    $('chargePage').classList.add('open');
    relayPushState();
  }
  function exitCharge() {
    if (chargeLockOpen) closeChargeLock();
    chargeActive = false;
    const el = $('chargePage');
    if (el) el.classList.remove('open');
  }
  function bindCharge() {
    buildFakeSB($('chargeLock'));
    const mkChips = (wrapId, attr, apply) => {
      const wrap = $(wrapId);
      if (!wrap) return;
      for (let v = 0; v <= 100; v += 5) {
        const b = document.createElement('button');
        b.className = 'chargeChip';
        b.textContent = v;
        b.dataset[attr] = v;
        b.addEventListener('click', () => { apply(v); save(); syncChargeSetup(); buzz(); });
        wrap.appendChild(b);
      }
    };
    mkChips('chargeStartChips', 'cstart', v => { S.chargeStart = v; });
    mkChips('chargeTargetChips', 'ctarget', v => { S.chargeTarget = v; });
    document.querySelectorAll('[data-cgoal]').forEach(b => b.addEventListener('click', () => {
      S.chargeGoalMode = b.dataset.cgoal; save(); refreshRealBattery().then(syncChargeSetup); syncChargeSetup(); buzz();
    }));
    document.querySelectorAll('[data-ceffect]').forEach(b => b.addEventListener('click', () => {
      S.chargeEffect = b.dataset.ceffect; save(); syncChargeSetup(); buzz();
    }));
    document.querySelectorAll('[data-cspeed]').forEach(b => b.addEventListener('click', () => {
      S.chargeSpeed = Number(b.dataset.cspeed); save(); syncChargeSetup(); buzz();
    }));
    document.querySelectorAll('[data-cstyle]').forEach(b => b.classList.toggle('sel', b.dataset.cstyle === S.chargeStyle));
    document.querySelectorAll('[data-cwp]').forEach(b => b.addEventListener('click', () => {
      S.chargeWall = Number(b.dataset.cwp); save(); setChargeWallImg(''); buzz();
    }));
    $('chargeWallPickBtn')?.addEventListener('click', () => { $('chargeWallInput')?.click(); });
    $('chargeWallClearBtn')?.addEventListener('click', () => { setChargeWallImg(''); buzz(); });
    $('chargeWallInput')?.addEventListener('change', e => {
      const file = e.target.files && e.target.files[0];
      e.target.value = '';
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          const maxW = 880;
          const sc = Math.min(1, maxW / img.width);
          const cv = document.createElement('canvas');
          cv.width = Math.round(img.width * sc); cv.height = Math.round(img.height * sc);
          cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
          setChargeWallImg(cv.toDataURL('image/jpeg', 0.82));
          buzz();
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
    document.querySelectorAll('[data-cstyle]').forEach(b => b.addEventListener('click', () => {
      S.chargeStyle = b.dataset.cstyle; save(); syncChargeSetup(); buzz();
    }));
    document.querySelectorAll('[data-cfine]').forEach(b => b.addEventListener('click', () => {
      const [field, delta] = b.dataset.cfine.split(':');
      const key = field === 'start' ? 'chargeStart' : 'chargeTarget';
      S[key] = Math.max(0, Math.min(100, S[key] + Number(delta)));
      save(); syncChargeSetup(); buzz();
    }));
    $('chargeBack').addEventListener('click', () => { showHome(); buzz(); });
    $('chargeStartBtn').addEventListener('click', () => { openChargeLock(); buzz(); });
    // 鎖定畫面隱藏手勢（v50）：按住才跑、放開停；上滑/三指離開
    const lock = $('chargeLock');
    const pointers = new Map();
    let downY = 0;
    lock.addEventListener('contextmenu', e => e.preventDefault());
    lock.addEventListener('pointerdown', e => {
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size >= 3) { pointers.clear(); stopChargeHold(); closeChargeLock(); buzz(); return; }
      if (pointers.size === 1) { downY = e.clientY; startChargeHold(); }
    });
    lock.addEventListener('pointermove', e => {
      if (!pointers.has(e.pointerId)) return;
      if (downY - e.clientY > 70) { pointers.clear(); stopChargeHold(); closeChargeLock(); buzz(); } // 上滑離開
    });
    const onUp = e => {
      const swipeUp = pointers.has(e.pointerId) && downY - e.clientY > 70;
      pointers.delete(e.pointerId);
      stopChargeHold(); // 放開就停在當前數字
      if (swipeUp && !pointers.size) { closeChargeLock(); buzz(); }
    };
    lock.addEventListener('pointerup', onUp);
    lock.addEventListener('pointercancel', onUp);
  }


  // ---------- 假狀態列（v49：原生版狀態列被隱藏，充電/密碼/計算機補上；PWA 不顯示） ----------
  const IS_NATIVE = !!(window.Capacitor && (typeof window.Capacitor.isNativePlatform !== 'function' || window.Capacitor.isNativePlatform()));
  function fakeSBTimeText() {
    const d = new Date();
    return d.getHours() + ':' + String(d.getMinutes()).padStart(2, '0');
  }
  function buildFakeSB(parent, dark) {
    if (!parent || parent.querySelector('.fakeSB')) return;
    const el = document.createElement('div');
    el.className = 'fakeSB' + (IS_NATIVE ? ' on' : '') + (dark ? ' dark' : '');
    el.innerHTML = '<span class="fsbTime"><span class="fsbClockText">' + fakeSBTimeText() + '</span><svg width="16" height="14" viewBox="0 0 24 20" fill="currentColor"><path d="M3 7h4l6-5v16l-6-5H3z"/><path d="M16 6l6 8M22 6l-6 8" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" fill="none"/></svg></span>'
      + '<span class="fsbRight">'
      + '<svg width="19" height="12" viewBox="0 0 18 12" fill="currentColor"><rect x="0" y="7" width="3" height="5" rx="1"/><rect x="4.5" y="5" width="3" height="7" rx="1"/><rect x="9" y="2.5" width="3" height="9.5" rx="1"/><rect x="13.5" y="0" width="3" height="12" rx="1" opacity=".35"/></svg>'
      + '<span class="fsbNet">5G</span>'
      + '<svg width="18" height="13" viewBox="0 0 17 12" fill="currentColor"><path d="M8.5 10.6 5.9 7.9a3.7 3.7 0 0 1 5.2 0zM3.6 5.6a7 7 0 0 1 9.8 0l-1.7 1.7a4.7 4.7 0 0 0-6.4 0zM1.2 3.2a10.4 10.4 0 0 1 14.6 0L14.1 4.9a8 8 0 0 0-11.2 0z"/></svg>'
      + '<span class="fsbBattBody"><span class="fsbBattFill" style="display:block"></span></span><span class="fsbBattCap"></span>'
      + '</span>';
    parent.appendChild(el);
  }
  function syncFakeSBTime() {
    document.querySelectorAll('.fakeSB .fsbClockText').forEach(el => { el.textContent = fakeSBTimeText(); });
  }
  if (IS_NATIVE) {
    document.documentElement.classList.add('native');
    setInterval(syncFakeSBTime, 10000);
    // 非充電畫面電池用真電量（拿不到就固定 80%）
    const setBatt = lvl => document.querySelectorAll('.fakeSB .fsbBattFill').forEach(el => {
      if (!el.closest('#chargeLock')) { el.style.width = Math.round(lvl * 100) + '%'; }
    });
    if (navigator.getBattery) navigator.getBattery().then(b => {
      setBatt(b.level); b.addEventListener('levelchange', () => setBatt(b.level));
    }).catch(() => {});
  }
  // v50 補齊：塗鴉記事本（深色字）、預言箱記事本
  buildFakeSB($('notesChrome'), true);
  buildFakeSB($('guestMailNotes'), true);
  // 記事本日期置中灰字（仿 iOS 備忘錄）
  document.querySelectorAll('.ncDate').forEach(el => {
    const d = new Date();
    const ap = d.getHours() < 12 ? '上午' : '下午';
    const h = d.getHours() % 12 || 12;
    el.textContent = d.getFullYear() + '年' + (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + ap + h + ':' + String(d.getMinutes()).padStart(2, '0');
  });

  // ---------- 當下時刻（v49） ----------
  let timenowActive = false;
  let tnEntry = '0', tnAcc = null, tnOp = null, tnWaiting = false, tnJustEq = false;
  let tnAddends = [], tnMagicDone = false;
  function tnFormat(v) {
    if (!isFinite(v)) return '錯誤';
    let s = String(Math.round(v * 1e10) / 1e10);
    if (/e/i.test(s)) return s;
    const neg = s.startsWith('-'); if (neg) s = s.slice(1);
    const [int, dec] = s.split('.');
    const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return (neg ? '-' : '') + grouped + (dec != null ? '.' + dec : '');
  }
  function tnRender() {
    const d = $('tnDisplay');
    if (!d) return;
    const txt = tnEntry.includes('.') && tnEntry.endsWith('.') ? tnFormat(parseFloat(tnEntry)) + '.' : tnFormat(parseFloat(tnEntry) || 0);
    d.textContent = txt;
    const len = txt.replace(/,/g, '').length;
    d.style.fontSize = len <= 7 ? '92px' : len <= 9 ? '72px' : len <= 11 ? '58px' : '46px';
    document.querySelectorAll('[data-tnop]').forEach(b => b.classList.toggle('sel', tnWaiting && b.dataset.tnop === tnOp));
    const ac = $('tnAcBtn');
    if (ac) ac.textContent = (tnEntry !== '0' || tnAcc != null) ? 'C' : 'AC';
  }
  function tnCompute(a, op, b) {
    if (op === '+') return a + b;
    if (op === '−') return a - b;
    if (op === '×') return a * b;
    if (op === '÷') return b === 0 ? NaN : a / b;
    return b;
  }
  function tnReset() {
    tnEntry = '0'; tnAcc = null; tnOp = null; tnWaiting = false; tnJustEq = false;
    tnAddends = []; tnMagicDone = false;
    tnRender();
  }
  function tnPress(k) {
    if (/^[0-9]$/.test(k)) {
      if (tnWaiting || tnJustEq) { tnEntry = k; tnWaiting = false; tnJustEq = false; }
      else if (tnEntry.replace(/[-.]/g, '').length < 12) tnEntry = tnEntry === '0' ? k : tnEntry === '-0' ? '-' + k : tnEntry + k;
    } else if (k === '.') {
      if (tnWaiting || tnJustEq) { tnEntry = '0.'; tnWaiting = false; tnJustEq = false; }
      else if (!tnEntry.includes('.')) tnEntry += '.';
    } else if (k === '+/-') {
      tnEntry = String(-(parseFloat(tnEntry) || 0));
    } else if (k === '%') {
      tnEntry = String((parseFloat(tnEntry) || 0) / 100);
    } else if (['+', '−', '×', '÷'].includes(k)) {
      const cur = parseFloat(tnEntry) || 0;
      if (k === '+' && !tnWaiting && tnAddends.length < 2 && !tnMagicDone) tnAddends.push(cur);
      if (tnAcc != null && tnOp && !tnWaiting) {
        tnAcc = tnCompute(tnAcc, tnOp, cur);
        tnEntry = String(tnAcc);
      } else if (!tnWaiting || tnAcc == null) {
        tnAcc = cur;
      }
      tnOp = k; tnWaiting = true; tnJustEq = false;
    } else if (k === '=') {
      if (tnAcc != null && tnOp) {
        const cur = parseFloat(tnEntry) || 0;
        tnEntry = String(tnCompute(tnAcc, tnOp, cur));
        tnAcc = null; tnOp = null; tnWaiting = false; tnJustEq = true;
        tnAddends = []; tnMagicDone = false;
      }
    }
    tnRender();
  }
  function tnTargetValue() {
    const d = new Date(Date.now() + (S.timenowOffset || 0) * 60000);
    let h = d.getHours();
    if (S.timenow12h) h = h % 12 === 0 ? 12 : h % 12;
    return Number(String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0')
      + String(h).padStart(2, '0') + String(d.getMinutes()).padStart(2, '0'));
  }
  function tnSummaryText() {
    return '目前設定：偏移 ' + (S.timenowOffset > 0 ? '+' : '') + (S.timenowOffset || 0) + ' 分鐘 · ' + (S.timenow12h ? '12' : '24') + ' 小時制';
  }
  function syncTimenowSetup() {
    const v = $('tnOffsetVal');
    if (v) v.textContent = (S.timenowOffset >= 0 ? '+' : '') + (S.timenowOffset || 0) + ' 分鐘';
    document.querySelectorAll('[data-tnhour]').forEach(b => b.classList.toggle('sel', (b.dataset.tnhour === '12') === !!S.timenow12h));
  }
  function enterTimenow() {
    exitWall(); exitNumber(); exitFlip(); exitGuest(); exitCharge(); exitAiPhone();
    timenowActive = true;
    setThemeColor('#f2f2f7');
    syncTimenowSetup();
    $('timenowPage').classList.add('open');
    relayPushState();
  }
  function exitTimenow() {
    $('tnCalc').classList.remove('open');
    $('tnCalc').setAttribute('aria-hidden', 'true');
    timenowActive = false;
    const el = $('timenowPage');
    if (el) el.classList.remove('open');
    document.documentElement.style.background = '';
    document.body.style.background = '';
  }
  function bindTimenow() {
    buildFakeSB($('tnCalc'));
    $('timenowBack').addEventListener('click', () => { showHome(); buzz(); });
    document.querySelectorAll('[data-tnoffset]').forEach(b => b.addEventListener('click', () => {
      S.timenowOffset = Math.max(-30, Math.min(30, (S.timenowOffset || 0) + Number(b.dataset.tnoffset)));
      save(); syncTimenowSetup(); buzz();
    }));
    document.querySelectorAll('[data-tnhour]').forEach(b => b.addEventListener('click', () => {
      S.timenow12h = b.dataset.tnhour === '12'; save(); syncTimenowSetup(); buzz();
    }));
    document.querySelectorAll('[data-tntrigger]').forEach(b => { b.classList.toggle('sel', b.dataset.tntrigger === (S.tnTrigger || 'volume')); if (!b.dataset.bound) { b.dataset.bound='1'; b.addEventListener('click', () => { S.tnTrigger = b.dataset.tntrigger; save(); document.querySelectorAll('[data-tntrigger]').forEach(x=>x.classList.toggle('sel',x===b)); buzz(); }); } });
    $('tnStartBtn').addEventListener('click', () => {
      tnReset();
      $('tnCalc').classList.add('open');
      $('tnCalc').setAttribute('aria-hidden', 'false');
      document.documentElement.style.background = '#000';
      document.body.style.background = '#000';
      setThemeColor('#000000');
      syncFakeSBTime();
      buzz();
    });
    const keys = $('tnKeys');
    const layout = [
      ['AC', 'fn'], ['+/-', 'fn'], ['%', 'fn'], ['÷', 'op'],
      ['7', ''], ['8', ''], ['9', ''], ['×', 'op'],
      ['4', ''], ['5', ''], ['6', ''], ['−', 'op'],
      ['1', ''], ['2', ''], ['3', ''], ['+', 'op'],
      ['0', 'zero'], ['.', ''], ['=', 'op'],
    ];
    layout.forEach(([k, cls]) => {
      const b = document.createElement('button');
      b.className = 'tnKey ' + cls;
      b.textContent = k;
      b.dataset.tnkey = k;
      if (['+', '−', '×', '÷'].includes(k)) b.dataset.tnop = k;
      if (k === 'AC') {
        b.id = 'tnAcBtn';
        let acTimer = null, acLong = false;
        b.addEventListener('pointerdown', () => {
          acLong = false;
          acTimer = setTimeout(() => {
            acLong = true;
            exitTimenow(); enterTimenow(); buzz();
          }, 3000);
        });
        const cancelAc = () => { if (acTimer) { clearTimeout(acTimer); acTimer = null; } };
        b.addEventListener('pointerup', () => { cancelAc(); if (!acLong) tnReset(); });
        b.addEventListener('pointercancel', cancelAc);
        b.addEventListener('pointerleave', cancelAc);
      } else {
        b.addEventListener('click', () => tnPress(k));
      }
      keys.appendChild(b);
    });
    // 觸發第三串：音量鍵直接觸發（見 onVol）；點螢幕計數模式改點顯示區 5 下以上、停手約 1 秒出現
    const disp = $('tnDisplay');
    let tapCount = 0, tapTimer = null;
    disp.addEventListener('pointerdown', () => {
      if (S.tnTrigger !== 'tap') return;
      tapCount++;
      try { if (navigator.vibrate) navigator.vibrate(8); } catch (e) {}
      if (tapTimer) clearTimeout(tapTimer);
      tapTimer = setTimeout(() => {
        if (tapCount >= 5) tnRevealThird();
        tapCount = 0;
      }, 1000);
    });
    tnRender();
  }

  function tnRevealThird() {
    if (tnAddends.length < 2 || tnMagicDone) return false;
    const third = tnTargetValue() - (tnAddends[0] + tnAddends[1]);
    tnEntry = String(third); tnWaiting = false; tnMagicDone = true;
    tnRender(); buzz(); return true;
  }
  // ---------- AI 電話（v53） ----------
  const AP_ITEMS = [
    { key: 'card', label: '撲克牌', digits: 3, hint: '花色＋點數' },
    { key: 'birthday', label: '生日', digits: 4, hint: '月日 MMDD' },
    { key: 'food', label: '食物', digits: 2, hint: '食物代號' },
    { key: 'color', label: '衣服顏色', digits: 2, hint: '顏色代號' },
    { key: 'custom', label: '自訂文字', digits: 0, hint: '預先填好' },
  ];
  const AP_SUITS = ['', '黑桃', '紅心', '梅花', '方塊'];
  const AP_FOODS = ['', '滷肉飯', '牛肉麵', '雞排', '珍珠奶茶', '火鍋', '壽司', '披薩', '漢堡', '炒飯', '水餃', '拉麵', '燒肉', '鹹酥雞', '蛋餅', '三明治', '沙拉', '咖哩飯', '義大利麵', '牛排', '冰淇淋'];
  const AP_COLORS = ['', '紅色', '橘色', '黃色', '綠色', '藍色', '紫色', '粉紅色', '黑色', '白色', '灰色', '咖啡色', '金色'];
  let apActive = false, apDialOpen = false, apCallOpen = false;
  let apDigits = '', apAnswers = {}, apRevealed = {}, apCallTimer = null, apCallStart = 0, apConnectTimer = null;
  let apRecog = null, apRecogOn = false, apSpeaking = false, apChatIdx = 0, apMuted = false, apSpeaker = false;
  function apEnabledItems() {
    const on = S.apItems || {};
    return AP_ITEMS.filter(it => on[it.key]);
  }
  function apExpectedDigits() { return apEnabledItems().reduce((n, it) => n + it.digits, 0); }
  function apSummaryText() {
    const items = apEnabledItems().map(it => it.key === 'custom' ? (S.apCustomLabel || '自訂') : it.label);
    return '目前設定：' + (S.apName || '小美') + ' · ' + (items.length ? items.join('、') : '未選項目');
  }
  function apDecode(digits) {
    const out = {}; let i = 0;
    for (const it of apEnabledItems()) {
      if (it.key === 'custom') { out.custom = S.apCustomText || ''; continue; }
      const seg = digits.slice(i, i + it.digits); i += it.digits;
      if (seg.length < it.digits) { out[it.key] = ''; continue; }
      if (it.key === 'card') {
        const suit = AP_SUITS[Number(seg[0])] || '';
        const rank = Number(seg.slice(1));
        const rankText = rank === 1 ? 'A' : rank === 11 ? 'J' : rank === 12 ? 'Q' : rank === 13 ? 'K' : String(rank);
        out.card = suit && rank >= 1 && rank <= 13 ? suit + rankText : '';
      } else if (it.key === 'birthday') {
        const m = Number(seg.slice(0, 2)), d = Number(seg.slice(2, 4));
        out.birthday = (m >= 1 && m <= 12 && d >= 1 && d <= 31) ? m + '月' + d + '號' : '';
      } else if (it.key === 'food') out.food = AP_FOODS[Number(seg)] || '';
      else if (it.key === 'color') out.color = AP_COLORS[Number(seg)] || '';
    }
    return out;
  }
  function apCodeTableHtml() {
    const foods = AP_FOODS.slice(1).map((f, i) => '<b>' + String(i + 1).padStart(2, '0') + '</b> ' + f).join('　');
    const colors = AP_COLORS.slice(1).map((c, i) => '<b>' + String(i + 1).padStart(2, '0') + '</b> ' + c).join('　');
    return '依啟用項目順序連續輸入，總共 <b>' + apExpectedDigits() + '</b> 碼（自訂不用編碼）。<br>'
      + '撲克牌 3 碼：花色 <b>1</b> 黑桃 <b>2</b> 紅心 <b>3</b> 梅花 <b>4</b> 方塊，點數 <b>01</b>–<b>13</b>（A=01、J=11、Q=12、K=13）。例：紅心K = <b>213</b><br>'
      + '生日 4 碼：月日。例：4月2號 = <b>0402</b><br>'
      + '食物 2 碼：' + foods + '<br>'
      + '衣服顏色 2 碼：' + colors;
  }
  function syncAiPhoneSetup() {
    const group = $('apItemsGroup');
    if (group && !group.children.length) {
      AP_ITEMS.forEach(it => {
        const row = document.createElement('div'); row.className = 'iosRow';
        row.innerHTML = '<span class="grow">' + it.label + '<div class="sub">' + it.hint + (it.digits ? ' · ' + it.digits + ' 碼' : '') + '</div></span>';
        const sw = document.createElement('label'); sw.className = 'iosSwitch';
        sw.innerHTML = '<input type="checkbox" data-apitem="' + it.key + '"><span class="track"></span>';
        row.appendChild(sw); group.appendChild(row);
        sw.querySelector('input').addEventListener('change', e => {
          S.apItems = S.apItems || {}; S.apItems[it.key] = e.target.checked; save(); syncAiPhoneSetup(); buzz();
        });
      });
    }
    document.querySelectorAll('[data-apitem]').forEach(cb => { cb.checked = !!(S.apItems && S.apItems[cb.dataset.apitem]); });
    const cw = $('apCustomWrap'); if (cw) cw.style.display = (S.apItems && S.apItems.custom) ? '' : 'none';
    const name = $('apNameInput'); if (name && document.activeElement !== name) name.value = S.apName || '';
    const cl = $('apCustomLabel'); if (cl && document.activeElement !== cl) cl.value = S.apCustomLabel || '';
    const ct = $('apCustomText'); if (ct && document.activeElement !== ct) ct.value = S.apCustomText || '';
    document.querySelectorAll('[data-apvoice]').forEach(b => b.classList.toggle('sel', b.dataset.apvoice === (S.apVoice || 'female')));
    const table = $('apCodeTable'); if (table) table.innerHTML = apCodeTableHtml();
    const sm = $('apSummary'); if (sm) sm.textContent = apSummaryText() + ' · 撥號需輸入 ' + apExpectedDigits() + ' 碼';
    const ht = $('homeTargetAiPhone'); if (ht) ht.textContent = apSummaryText();
  }
  function enterAiPhone() {
    exitWall(); exitNumber(); exitFlip(); exitGuest(); exitCharge(); exitTimenow();
    apActive = true;
    setThemeColor('#f2f2f7');
    syncAiPhoneSetup();
    $('aiphonePage').classList.add('open');
    relayPushState();
  }
  function exitAiPhone() {
    apStopCall();
    apDialOpen = false;
    const d = $('apDial'); if (d) { d.classList.remove('open'); d.setAttribute('aria-hidden', 'true'); }
    apActive = false;
    const el = $('aiphonePage'); if (el) el.classList.remove('open');
    document.documentElement.style.background = ''; document.body.style.background = '';
  }
  function apFormatDial(digits) {
    if (digits.length <= 4) return digits;
    if (digits.length <= 7) return digits.slice(0, 4) + ' ' + digits.slice(4);
    return digits.slice(0, 4) + ' ' + digits.slice(4, 7) + ' ' + digits.slice(7);
  }
  function apRenderDial() {
    const num = $('apDialNum'); if (num) num.textContent = apFormatDial(apDigits);
    const nm = $('apDialName');
    if (nm) nm.textContent = apDigits.length >= apExpectedDigits() && apExpectedDigits() > 0 ? (S.apName || '小美') : '';
    const del = $('apDelBtn'); if (del) del.style.visibility = apDigits ? 'visible' : 'hidden';
  }
  function apOpenDial() {
    apDigits = ''; apAnswers = {}; apRevealed = {};
    apDialOpen = true;
    $('aiphonePage').classList.remove('open');
    $('apDial').classList.add('open'); $('apDial').setAttribute('aria-hidden', 'false');
    document.documentElement.style.background = '#fff'; document.body.style.background = '#fff';
    setThemeColor('#ffffff'); syncFakeSBTime(); apRenderDial(); buzz();
  }
  function apCloseDialToSetup() {
    apDialOpen = false;
    $('apDial').classList.remove('open'); $('apDial').setAttribute('aria-hidden', 'true');
    document.documentElement.style.background = ''; document.body.style.background = '';
    setThemeColor('#f2f2f7'); syncAiPhoneSetup();
    $('aiphonePage').classList.add('open');
  }
  // ---- 語音 ----
  function apPickVoice() {
    try {
      const voices = window.speechSynthesis ? speechSynthesis.getVoices() : [];
      const zh = voices.filter(v => /^zh/i.test(v.lang || ''));
      if (!zh.length) return null;
      const female = zh.find(v => /mei|ting|female|女|yating|hsiao|xiaoxiao|huihui/i.test(v.name));
      const male = zh.find(v => /male|男|yunyang|kangkang|zhiwei/i.test(v.name));
      return (S.apVoice === 'male' ? (male || zh[0]) : (female || zh[0])) || null;
    } catch (e) { return null; }
  }
  function apSpeak(text, done) {
    if (!text) { if (done) done(); return; }
    if (!window.speechSynthesis || typeof SpeechSynthesisUtterance === 'undefined') { if (done) setTimeout(done, 400); return; }
    try {
      apSpeaking = true; apStopRecog();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'zh-TW';
      const v = apPickVoice(); if (v) u.voice = v;
      u.rate = 1.02; u.pitch = S.apVoice === 'male' ? 0.85 : 1.12;
      u.onend = u.onerror = () => { apSpeaking = false; if (apCallOpen) apStartRecog(); if (done) done(); };
      speechSynthesis.speak(u);
    } catch (e) { apSpeaking = false; if (done) done(); }
  }
  function apRevealLine(key) {
    const a = apAnswers[key];
    if (!a) return null;
    if (key === 'birthday') return '嗯……我想想喔。' + a + '。對，就是' + a + '啦。';
    if (key === 'card') return '撲克牌喔……' + a + '。我猜是' + a + '。';
    if (key === 'food') return '吃什麼喔……' + a + '。他今天吃' + a + '對不對？';
    if (key === 'color') return '衣服顏色喔……' + a + '的。他穿' + a + '的衣服啦。';
    if (key === 'custom') return '嗯……' + (S.apCustomLabel || '那個') + '喔。' + a + '。';
    return a;
  }
  function apReveal(key) {
    if (!apCallOpen || apSpeaking) return false;
    const line = apRevealLine(key);
    if (!line) { apSpeak('蛤？我猜不到啦，你不要為難我。'); return false; }
    apRevealed[key] = true;
    apSpeak(line);
    return true;
  }
  function apRevealNext() {
    const next = apEnabledItems().find(it => !apRevealed[it.key] && apAnswers[it.key]);
    if (next) return apReveal(next.key);
    apSpeak('沒有了啦，我都猜完了。');
    return false;
  }
  const AP_CHAT = [
    '蛤？什麼意思，我不太懂欸。',
    '嗯哼，然後呢？',
    '真的假的啦。',
    '我很忙欸，你快一點啦。',
    '喔……所以呢？',
    '你到底要幹嘛啦。',
    '好啦好啦，你說你說。',
  ];
  function apRespond(text) {
    const t = String(text || '');
    if (!t || apSpeaking || !apCallOpen) return;
    const customLabel = (S.apCustomLabel || '').trim();
    if (/生日|幾月幾號|出生/.test(t)) { apReveal('birthday'); return; }
    if (/撲克|什麼牌|哪張牌|選.*牌|抽.*牌/.test(t)) { apReveal('card'); return; }
    if (/吃什麼|吃啥|午餐|晚餐|早餐|食物|吃了/.test(t)) { apReveal('food'); return; }
    if (/衣服|顏色|穿什麼|穿啥/.test(t)) { apReveal('color'); return; }
    if ((customLabel && t.includes(customLabel)) || /最後一|還有一件事|那個東西/.test(t)) { apReveal('custom'); return; }
    if (/拜拜|再見|掛了|掰掰/.test(t)) { apSpeak('好啦，拜拜，我要去忙了。'); return; }
    if (/謝謝|太厲害|好強|厲害/.test(t)) { apSpeak('嘿嘿，我本來就很厲害啊。'); return; }
    if (/真的假的|怎麼知道|你怎麼/.test(t)) { apSpeak('就直覺啊，我也不知道為什麼。'); return; }
    if (/在忙|忙嗎|幹嘛|做什麼/.test(t)) { apSpeak('還好啊，我正在炒菜，你幹嘛啦？'); return; }
    if (/幫我|猜|直覺/.test(t)) { apSpeak('好吧，那我隨便猜囉。'); return; }
    if (/表演|觀眾|魔術/.test(t)) { apSpeak('蛤？你在表演喔？那你快問啦，我很忙欸。'); return; }
    apSpeak(AP_CHAT[apChatIdx++ % AP_CHAT.length]);
  }
  function apStartRecog() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR || apRecogOn || apSpeaking || !apCallOpen || apMuted) return;
    try {
      if (!apRecog) {
        apRecog = new SR();
        apRecog.lang = 'zh-TW'; apRecog.continuous = true; apRecog.interimResults = false;
        apRecog.onresult = e => {
          const last = e.results[e.results.length - 1];
          if (last && last.isFinal) apRespond(last[0].transcript);
        };
        apRecog.onend = () => { apRecogOn = false; if (apCallOpen && !apSpeaking && !apMuted) setTimeout(apStartRecog, 350); };
        apRecog.onerror = () => { apRecogOn = false; };
      }
      apRecog.start(); apRecogOn = true;
    } catch (e) { apRecogOn = false; }
  }
  function apStopRecog() {
    if (apRecog && apRecogOn) { try { apRecog.stop(); } catch (e) {} }
    apRecogOn = false;
  }
  // ---- 通話 ----
  function apRenderCallBtns() {
    const wrap = $('apCallBtns'); if (!wrap || wrap.children.length) return;
    const icons = {
      mute: '<svg width="30" height="30" viewBox="0 0 24 24" fill="currentColor"><path d="M12 14a3 3 0 0 0 3-3V6a3 3 0 1 0-6 0v5a3 3 0 0 0 3 3zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.92V21h2v-3.08A7 7 0 0 0 19 11z"/></svg>',
      keypad: '<svg width="30" height="30" viewBox="0 0 24 24" fill="currentColor"><circle cx="6" cy="6" r="1.8"/><circle cx="12" cy="6" r="1.8"/><circle cx="18" cy="6" r="1.8"/><circle cx="6" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="18" cy="12" r="1.8"/><circle cx="6" cy="18" r="1.8"/><circle cx="12" cy="18" r="1.8"/><circle cx="18" cy="18" r="1.8"/></svg>',
      speaker: '<svg width="30" height="30" viewBox="0 0 24 24" fill="currentColor"><path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3a4.5 4.5 0 0 0-2.5-4v8a4.5 4.5 0 0 0 2.5-4zM14 3.2v2.1a7 7 0 0 1 0 13.4v2.1a9 9 0 0 0 0-17.6z"/></svg>',
      video: '<svg width="32" height="32" viewBox="0 0 24 24" fill="currentColor"><path d="M17 10.5V7a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-3.5l4 4v-11z"/></svg>',
      contact: '<svg width="30" height="30" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="8" r="4"/><path d="M4 20c1.2-3.4 4.2-5 8-5s6.8 1.6 8 5z"/></svg>',
      add: '<svg width="30" height="30" viewBox="0 0 24 24" fill="currentColor"><path d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6z"/></svg>',
    };
    [['mute', '靜音'], ['keypad', '鍵盤'], ['speaker', '擴音'], ['video', 'FaceTime'], ['contact', '聯絡人'], ['add', '加入通話']].forEach(([key, label]) => {
      const b = document.createElement('button');
      b.className = 'apCBtn'; b.dataset.apcbtn = key;
      b.innerHTML = '<span class="circ">' + icons[key] + '</span>' + label;
      b.addEventListener('click', () => {
        if (key === 'keypad') { $('apDtmf').classList.add('open'); }
        else if (key === 'mute') { apMuted = !apMuted; b.classList.toggle('on', apMuted); if (apMuted) apStopRecog(); else apStartRecog(); }
        else if (key === 'speaker') { apSpeaker = !apSpeaker; b.classList.toggle('on', apSpeaker); }
        else { b.classList.toggle('on'); setTimeout(() => b.classList.remove('on'), 600); }
        buzz();
      });
      wrap.appendChild(b);
    });
  }
  function apStartCall() {
    apAnswers = apDecode(apDigits);
    apRevealed = {}; apChatIdx = 0; apMuted = false; apSpeaker = false;
    document.querySelectorAll('[data-apcbtn]').forEach(b => b.classList.remove('on'));
    apCallOpen = true;
    const name = S.apName || '小美';
    $('apCallName').textContent = name;
    $('apAvatar').textContent = name.slice(-1) || '美';
    $('apCallStatus').textContent = '撥號中…';
    $('apDtmf').classList.remove('open');
    $('apDial').classList.remove('open'); $('apDial').setAttribute('aria-hidden', 'true');
    $('apCall').classList.add('open'); $('apCall').setAttribute('aria-hidden', 'false');
    document.documentElement.style.background = '#17171a'; document.body.style.background = '#17171a';
    setThemeColor('#17171a'); syncFakeSBTime();
    if (apConnectTimer) clearTimeout(apConnectTimer);
    apConnectTimer = setTimeout(() => {
      if (!apCallOpen) return;
      apCallStart = Date.now();
      const tick = () => {
        if (!apCallOpen) return;
        const sec = Math.floor((Date.now() - apCallStart) / 1000);
        $('apCallStatus').textContent = String(Math.floor(sec / 60)).padStart(2, '0') + ':' + String(sec % 60).padStart(2, '0');
      };
      tick();
      if (apCallTimer) clearInterval(apCallTimer);
      apCallTimer = setInterval(tick, 500);
      apSpeak('喂，幹嘛啦？', () => apStartRecog());
    }, 1900);
    buzz();
  }
  function apStopCall() {
    if (apConnectTimer) { clearTimeout(apConnectTimer); apConnectTimer = null; }
    if (apCallTimer) { clearInterval(apCallTimer); apCallTimer = null; }
    apCallOpen = false; apSpeaking = false;
    apStopRecog();
    try { if (window.speechSynthesis) speechSynthesis.cancel(); } catch (e) {}
    const c = $('apCall'); if (c) { c.classList.remove('open'); c.setAttribute('aria-hidden', 'true'); }
    const dt = $('apDtmf'); if (dt) dt.classList.remove('open');
  }
  function apHangUp() {
    const wasOpen = apCallOpen;
    apStopCall();
    if (!wasOpen) return;
    apDigits = ''; apRenderDial();
    apDialOpen = true;
    $('apDial').classList.add('open'); $('apDial').setAttribute('aria-hidden', 'false');
    document.documentElement.style.background = '#fff'; document.body.style.background = '#fff';
    setThemeColor('#ffffff'); buzz();
  }
  function bindAiPhone() {
    buildFakeSB($('apDial'), true);
    buildFakeSB($('apCall'));
    $('aiphoneBack').addEventListener('click', () => { showHome(); buzz(); });
    $('apNameInput').addEventListener('input', e => { S.apName = e.target.value.trim(); save(); syncAiPhoneSetup(); });
    $('apCustomLabel').addEventListener('input', e => { S.apCustomLabel = e.target.value.trim(); save(); syncAiPhoneSetup(); });
    $('apCustomText').addEventListener('input', e => { S.apCustomText = e.target.value.trim(); save(); });
    document.querySelectorAll('[data-apvoice]').forEach(b => b.addEventListener('click', () => { S.apVoice = b.dataset.apvoice; save(); syncAiPhoneSetup(); buzz(); }));
    $('apVoiceTestBtn').addEventListener('click', () => { apSpeak('喂，幹嘛啦？我在忙欸。'); buzz(); });
    $('apStartBtn').addEventListener('click', apOpenDial);
    // 撥號鍵盤
    const keys = $('apKeys');
    [['1', ''], ['2', 'ABC'], ['3', 'DEF'], ['4', 'GHI'], ['5', 'JKL'], ['6', 'MNO'], ['7', 'PQRS'], ['8', 'TUV'], ['9', 'WXYZ'], ['*', ''], ['0', '+'], ['#', '']].forEach(([d, l]) => {
      const b = document.createElement('button');
      b.className = 'apKey'; b.dataset.apkey = d;
      b.innerHTML = '<span class="d">' + d + '</span>' + (l ? '<span class="l">' + l + '</span>' : '<span class="l">&nbsp;</span>');
      b.addEventListener('click', () => {
        if (/[0-9]/.test(d) && apDigits.length < 15) { apDigits += d; apRenderDial(); }
        buzz();
      });
      keys.appendChild(b);
    });
    $('apDelBtn').addEventListener('click', () => { apDigits = apDigits.slice(0, -1); apRenderDial(); buzz(); });
    $('apCallBtn').addEventListener('click', () => {
      if (apDigits.length < apExpectedDigits()) { buzz(); return; }
      apStartCall();
    });
    apRenderCallBtns();
    $('apHangBtn').addEventListener('click', apHangUp);
    // 通話鍵盤備援：1–5 依項目順序揭曉，0 下一個
    const dtmf = $('apDtmfKeys');
    ['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', '#'].forEach(d => {
      const b = document.createElement('button');
      b.className = 'apDtmfKey'; b.dataset.apdtmf = d; b.textContent = d;
      b.addEventListener('click', () => {
        $('apDtmf').classList.remove('open');
        if (d === '0') apRevealNext();
        else if (/[1-5]/.test(d)) {
          const it = apEnabledItems()[Number(d) - 1];
          if (it) apReveal(it.key);
        }
        buzz();
      });
      dtmf.appendChild(b);
    });
    $('apDtmfClose').addEventListener('click', () => { $('apDtmf').classList.remove('open'); buzz(); });
    // 雙擊名字 = 下一個揭曉（備援）
    $('apCallName').addEventListener('dblclick', () => apRevealNext());
    syncAiPhoneSetup();
  }

  // ---------- 主畫面（魔術選擇） ----------
  function syncHomeUI() {
    if (!IS_PERFORMER) return;
    const d = $('homeTargetDoodle');
    if (!d) return;
    const t = currentTarget();
    d.textContent = '目前預言：' + (t.type === 'text' ? t.text : t.type === 'custom' ? '自繪預言' : cardLabel(t.suit, t.rank));
    const fl = $('homeTargetFlip');
    if (fl) fl.textContent = '目前預言：' + S.flipPresetWord + (FC ? ' → ' + FC.wordToDigits(S.flipPresetWord) : '') + ' · ' + (S.flipMode === 'reverse' ? '反向選字' : '名字模式');
    const gu = $('homeTargetGuest');
    if (gu) gu.textContent = '目前模式：' + (S.guestExperience === 'draw' ? '塗鴉連線' : S.guestExperience === 'photo' ? '照片讀心' : S.guestExperience === 'trending' ? '電影讀心' : S.guestExperience === 'album' ? '數字相冊' : S.guestExperience === 'memory' ? '記憶竄改' : S.guestExperience === 'stopwatch' ? '秒表' : S.guestExperience === 'locktime' ? '時間' : S.guestExperience === 'group' ? '團體預言' : S.guestExperience === 'think' ? '想任何東西' : '想任何東西') + ' · ' + guestStatusText();
    const ai = $('homeTargetAi');
    if (ai) ai.textContent = '照片讀心 · 塗鴉辨識 · 生日文案' + (S.aiBirthdayCopy ? '開' : '關');
    const c = $('homeTargetCards');
    if (c) c.textContent = '目前目標：' + cardLabel(S.suit, S.rank);
    const ch = $('homeTargetCharge');
    if (ch) { ch.textContent = '目前設定：' + chargeSummaryText(); refreshRealBattery(); }
    const tn = $('homeTargetTimenow');
    if (tn) tn.textContent = tnSummaryText();
    const ap = $('homeTargetAiPhone');
    if (ap) ap.textContent = apSummaryText();
    const ml = $('homeTargetMail');
    if (ml) ml.textContent = mailHomeStatusText();
    const n = $('homeTargetNumber');
    if (n) n.textContent = '目前模式：' + (S.numberMode === 'birthday' ? '生日四碼' : S.numberMode === 'pin' ? '多人 PIN' : '一般數字') + (S.numberMode === 'pin' ? ' · ' + (S.pinPeople || 4) + ' 人' : ' · ' + numberForcedLabel());
    document.querySelectorAll('[data-home-magic]').forEach(b => b.classList.toggle('sel', b.dataset.homeMagic === S.magic || b.dataset.homeMagic === 'guest:' + S.guestExperience));
  }
  function showHome() {
    if (!IS_PERFORMER) return; // 觀眾/助手不顯示主畫面
    hideFakeNotif();
    homeOpen = true;
    closePages();
    settingsOpen = false;
    $('pinPad').classList.remove('open');
    if (wallActive) exitWall();
    if (numberActive) exitNumber();
    if (flipActive) exitFlip();
    if (guestActive) exitGuest();
    if (chargeActive) exitCharge();
    if (timenowActive) exitTimenow();
    if (apActive) exitAiPhone();
    setThemeColor('#ffffff');
    $('homePage').classList.add('open');
    syncHomeUI();
    if (mailState) refreshMailStatus();
  }
  function hideHome() {
    homeOpen = false;
    const el = $('homePage');
    if (el) el.classList.remove('open');
  }
  function enterMagic(m) {
    if (!IS_PERFORMER) return;
    hideFakeNotif();
    if (m && m.startsWith('guest:')) {
      const exp = m.slice(6);
      S.guestExperience = exp; save();
      hideHome(); closePages(); settingsOpen = false;
      setMagic('guest');
      showGuestPage(exp);
      return;
    }
    hideHome();
    closePages();
    settingsOpen = false;
    $('pinPad').classList.remove('open');
    setMagic(m);
    if (m === 'doodle') { setThemeColor('#ffffff'); drawIdle(); }
  }


  // ---------- 設定/指南分頁（v50：清單點進去，每效果一頁） ----------
  function paginatePage(pageId, groups) {
    const page = $(pageId); if (!page || page.dataset.paginated) return;
    page.dataset.paginated = '1';
    const body = page.querySelector('.iosBody'); if (!body) return;
    // 依 section title 標記群組
    let current = null;
    Array.from(body.children).forEach(el => {
      if (el.classList && el.classList.contains('iosSectionTitle')) {
        const t = el.textContent.trim();
        current = groups.find(g => g.titles && g.titles.some(x => t.startsWith(x))) || null;
      }
      el.dataset.pageGroup = current ? current.key : '__none';
    });
    const list = document.createElement('div');
    list.className = 'iosGroup'; list.id = pageId + 'List';
    const back = document.createElement('div');
    back.className = 'iosRow tappable'; back.style.display = 'none';
    back.innerHTML = '<span class="grow" style="color:#007aff">‹ 返回清單</span>';
    const showList = () => {
      list.style.display = ''; back.style.display = 'none';
      body.querySelectorAll('[data-page-group]').forEach(el => el.style.display = 'none');
    };
    const showGroup = key => {
      list.style.display = 'none'; back.style.display = '';
      body.querySelectorAll('[data-page-group]').forEach(el => el.style.display = el.dataset.pageGroup === key ? '' : 'none');
      page.scrollTop = 0;
    };
    back.addEventListener('click', () => { showList(); buzz(); });
    groups.forEach(g => {
      if (g.nativeOnly && !IS_NATIVE) return;
      const row = document.createElement('div');
      row.className = 'iosRow tappable';
      row.innerHTML = '<span class="grow">' + g.label + '</span><span class="iosChevron"><svg width="16" height="16" viewBox="0 0 24 24"><path d="M9 4 L17 12 L9 20" fill="none" stroke="#c7c7cc" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg></span>';
      row.addEventListener('click', () => { if (g.action) g.action(); else showGroup(g.key); buzz(); });
      list.appendChild(row);
    });
    body.insertBefore(back, body.firstChild);
    body.insertBefore(list, body.firstChild);
    page._showList = showList;
    showList();
  }
  function setupPagedSettings() {
    paginatePage('settings', [
      { key: 'doodle', label: '塗鴉變形', titles: ['預言', '文字預言', '變形與觸發', '螢幕取物'] },
      { key: 'gthink', label: '想任何東西', action: () => enterMagic('guest:think') },
            { key: 'gdraw', label: '塗鴉連線', action: () => enterMagic('guest:draw') },
      { key: 'gtrending', label: '電影讀心', action: () => enterMagic('guest:trending') },
      { key: 'glocktime', label: '時間', action: () => enterMagic('guest:locktime') },
      { key: 'mail', label: 'email 預言', action: () => enterMagic('mail') },
      { key: 'charge', label: '充電幻象', action: () => enterMagic('charge') },
      { key: 'timenow', label: '當下時刻', action: () => enterMagic('timenow') },
      { key: 'aiphone', label: 'AI 電話', action: () => enterMagic('aiphone') },
      { key: 'volume', label: '音量鍵', titles: ['音量鍵'], nativeOnly: true },
      { key: 'link', label: '連線', titles: ['連線', '重要資料', '功能說明'] },
      { key: 'privacy', label: '隱私', titles: ['隱私', '危險地帶', '重置', '魔術'] },
      { key: 'lang', label: '語言 Language', titles: ['語言'] },
      { key: 'guide', label: '快速指南', action: () => openPage('guidePage') },
    ]);
    paginatePage('guidePage', [
      { key: 'home', label: '主畫面與表演流程', titles: ['主畫面', '表演流程'] },
      { key: 'guest', label: '心電感應（想任何東西／塗鴉連線／電影／時間）', titles: ['心電感應流程'] },
      { key: 'mail', label: 'email 預言', titles: ['email 預言流程'] },
      { key: 'charge', label: '充電幻象', titles: ['充電幻象流程'] },
      { key: 'timenow', label: '當下時刻', titles: ['當下時刻流程'] },
      { key: 'aiphone', label: 'AI 電話', titles: ['AI 電話流程'] },
      { key: 'more', label: '隱藏操作／連線／救場話術', titles: ['隱藏操作', '助手與觀眾連線', '救場話術', '功能說明'] },
    ]);
  }
  // ---------- 音量鍵（v50 原生版，PWA 隱藏） ----------
  function setupVolumeKeys() {
    if (!IS_NATIVE) return;
    const plugin = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.VolumeButtons;
    // 設定區（原生才建）
    const body = document.querySelector('#settings .iosBody');
    if (body && !$('volumeKeyGroup')) {
      const title = document.createElement('div');
      title.className = 'iosSectionTitle'; title.textContent = '音量鍵';
      const group = document.createElement('div');
      group.className = 'iosGroup'; group.id = 'volumeKeyGroup';
      const effects = [['charge','充電幻象'],['locktime','時間'],['timenow','當下時刻'],['doodle','塗鴉變形']];
      const actions = [['off','關閉'],['toggle','開始／暫停'],['trigger','觸發'],['peek','偷看提示']];
      S.volumeKeys = S.volumeKeys || {};
      effects.forEach(([key, label]) => {
        const row = document.createElement('div'); row.className = 'iosRow';
        row.innerHTML = '<span class="grow">' + label + '<div class="sub">音量上／下</div></span>';
        const sel = document.createElement('select');
        sel.style.cssText = 'font-size:15px;font-family:inherit;border:1px solid #e3e3e8;border-radius:9px;padding:7px;background:#fff';
        actions.forEach(([v, t]) => { const o = document.createElement('option'); o.value = v; o.textContent = t; sel.appendChild(o); });
        sel.value = S.volumeKeys[key] || (key === 'charge' ? 'toggle' : key === 'timenow' ? 'trigger' : key === 'locktime' ? 'toggle' : 'off');
        S.volumeKeys[key] = sel.value;
        sel.addEventListener('change', () => { S.volumeKeys[key] = sel.value; save(); buzz(); });
        row.appendChild(sel); group.appendChild(row);
      });
      body.appendChild(title); body.appendChild(group);
    }
    if (!plugin || !plugin.addListener) return;
    const onVol = dir => {
      const vk = S.volumeKeys || {};
      if (chargeLockOpen && vk.charge === 'toggle') { chargeRunning ? stopChargeHold() : startChargeHold(); }
      else if (timenowActive && S.tnTrigger !== 'tap') { if (!tnRevealThird()) { const eq = document.querySelector('[data-tnkey="="]'); if (eq) eq.click(); } }
      else if (vk.locktime === 'toggle' && $('timeLock').style.display === 'block') {
        $('timeLock').dispatchEvent(new PointerEvent(timeLockTimer ? 'pointerup' : 'pointerdown', { bubbles: true }));
      }
      buzz();
    };
    plugin.addListener('volumeUp', () => onVol(1));
    plugin.addListener('volumeDown', () => onVol(-1));
    if (plugin.start) plugin.start().catch(() => {});
  }


  // ---------- 語言切換（v50 繁中/英文，偽裝畫面系統字不翻譯） ----------
  const I18N_EN = {
    '塗鴉變形':'Doodle Morph','想任何東西':'Think of Anything','塗鴉連線':'Doodle Link',
    '電影讀心':'Movie Mind','時間':'Time','email 預言':'Email Prophecy','充電幻象':'Charging Illusion',
    '當下時刻':'Time Now','AI 電話':'AI Phone','魔術':'Magic','App 設定':'Settings','快速指南':'Guide',
    '選擇魔術':'Choose Effect','設定':'Settings','完成':'Done','返回':'Back','取消':'Cancel','儲存':'Save',
    '建立預言場次':'Create Session','建立新場次':'New Session','送出預言':'Send Prophecy',
    '時鐘':'Clock','手持自拍':'Selfie','預言箱':'Prophecy Box','自動寄信設定':'Auto Email',
    '效果':'Effect','神奇充電':'Magic Charge','超級充電':'Super Charge','指定數字':'Target Number','真實電量':'Real Battery','目標':'Goal',
    '款式':'Style','鎖定畫面':'Lock Screen','起始電量':'Start Level','速度':'Speed','桌布':'Wallpaper',
    '進入鎖定畫面':'Enter Lock Screen','表演流程':'Flow','選項':'Options','鎖定手機（黑屏）':'Lock Phone',
    '時間偏移（配合你的節奏，結果時間往後加）':'Time Offset','時間制式':'Time Format',
    '觀眾加入：拿觀眾手機輸入':'Spectator joins at','結束本場（清除內容）':'End Session',
    '推送清單到觀眾手機':'Push List','推送電影榜':'Push Movie List','答案':'Answer','姓名':'Name',
    '連線':'Connection','隱私':'Privacy','重置':'Reset','預言':'Prophecy','心電感應':'Telepathy',
    '觀眾隨手塗鴉，搖晃手機後線條變成他想的那張牌':'Spectator doodles; shake and lines become their card',
    '觀眾在清單裡心裡想一個，你馬上知道':'They think of one from a list; you know instantly',
    '觀眾用自己手機搜尋，你直接看到他查的詞':'They search on their phone; you see the word',
    '觀眾在自己手機畫圖，筆跡即時傳回來':'They draw on their phone; strokes stream to you',
    '觀眾在電影榜任選一部，你直接知道他選哪部':'They pick a movie; you know which one',
    '自己手機假鎖屏，時間倒轉或快進':'Fake lock screen; time rewinds or fast-forwards',
    '開場前寄出預言信，揭曉時圖片自己換成答案':'Sealed prophecy email reveals the answer',
    '假鎖定畫面電量自己變：上升到真實電量、衝破 100%':'Fake charging screen: rise to real battery, past 100%',
    '手機黑屏放一旁，解鎖後備忘錄已寫好全部預言':'Phone locked aside; notes already hold every prediction',
    '全場同步計算，結果正好是當下日期與時間':'Everyone calculates; result is the current date & time',
    '撥號時把答案編進號碼，電話那頭把觀眾想的全說中':'Encode answers while dialing; the voice reveals them all',
  };
  function applyLanguage() {
    const lang = S.lang === 'en' ? 'en' : 'zh';
    document.documentElement.lang = lang === 'en' ? 'en' : 'zh-Hant';
    const skip = el => el.closest && el.closest('#chargeLock,#tnCalc,#timeLock,#notesChrome,#guestAudienceView,#apDial,#apCall');
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    nodes.forEach(n => {
      if (!n.parentElement || skip(n.parentElement)) return;
      if (n._zh === undefined) n._zh = n.textContent;
      const key = n._zh.trim();
      if (lang === 'en' && I18N_EN[key]) n.textContent = n._zh.replace(key, I18N_EN[key]);
      else n.textContent = n._zh;
    });
    document.querySelectorAll('[data-lang]').forEach(b => b.classList.toggle('sel', b.dataset.lang === lang));
  }
  function setupLanguage() {
    const body = document.querySelector('#settings .iosBody');
    if (body && !$('langSeg')) {
      const title = document.createElement('div');
      title.className = 'iosSectionTitle'; title.textContent = '語言 Language';
      const group = document.createElement('div'); group.className = 'iosGroup';
      group.innerHTML = '<div class="iosRow"><span class="grow">介面語言<div class="sub">偽裝畫面維持系統原樣</div></span>' +
        '<div class="iosSeg" id="langSeg" style="width:170px"><button data-lang="zh">繁體中文</button><button data-lang="en">English</button></div></div>';
      body.appendChild(title); body.appendChild(group);
      group.querySelectorAll('[data-lang]').forEach(b => b.addEventListener('click', () => {
        S.lang = b.dataset.lang; save(); applyLanguage(); buzz();
      }));
    }
    applyLanguage();
  }

  function bindHome() {
    setupVolumeKeys();
    setupLanguage();
    setupPagedSettings();
    document.querySelectorAll('[data-home-magic]').forEach(b => b.addEventListener('click', () => enterMagic(b.dataset.homeMagic)));
    $('homeSettingsBtn').addEventListener('click', () => openSettings());
    // 雙指下滑進設定（跟演出畫面一致）
    const hp = $('homePage');
    let twoTouch = null;
    hp.addEventListener('touchstart', e => {
      if (e.touches.length === 2) twoTouch = { y: (e.touches[0].clientY + e.touches[1].clientY) / 2, at: performance.now() };
    }, { passive: true });
    hp.addEventListener('touchmove', e => {
      if (!twoTouch || e.touches.length < 2) return;
      const cy = (e.touches[0].clientY + e.touches[1].clientY) / 2;
      if (performance.now() - twoTouch.at < 1500 && cy - twoTouch.y > 50) {
        twoTouch = null;
        openSettings();
      }
    }, { passive: true });
    hp.addEventListener('touchend', () => { twoTouch = null; }, { passive: true });
  }
  function dismissWallVeil(clientY) {
    if (!wallSession || wallSession.armed) return;
    const before = wallSession.targetId;
    const zone = WC.zoneFromY(clientY, window.innerHeight);
    const zoneTargets = S.magic === 'cards' ? S.zoneCards : S.zoneFaces;
    wallSession.dismissVeil(zone, zoneTargets, S.wallZoneForce);
    if (wallSession.targetId !== before) { // 三區點擊改了目標：同步回設定
      if (S.magic === 'cards') {
        const c = parseCardCode(wallSession.targetId);
        if (c) { S.suit = c.suit; S.rank = c.rank; }
      } else {
        S.wallPersonId = wallSession.targetId;
      }
      save();
      preloadWallTarget();
      relayPushTarget();
    }
    const veil = $('wallVeil');
    veil.classList.add('dismiss');
    $('wallScroll').classList.remove('locked');
    setTimeout(() => { veil.style.display = 'none'; }, 650);
    updateWallSignal();
    relayPushState();
  }
  function tryWallSwap(trigger) {
    if (!wallActive || !wallSession) return false;
    if (!wallTargetReady) return false; // 目標未載入完成：不觸發（灰圈未亮）
    const r = wallSession.trySwap(wallTiles, wallViewGeom(), { nextSpecial: ex => wallCycler.next(ex) });
    if (r.ok) {
      refreshWallTileContents();
      buzz();
      relayPushState();
      if (settingsOpen) syncSettingsUI();
    }
    return r.ok;
  }
  function bindWall() {
    $('wallBack').addEventListener('click', () => { resetWall(); showHome(); buzz(); });
    const veil = $('wallVeil');
    veil.addEventListener('click', e => dismissWallVeil(e.clientY));
    const sc = $('wallScroll');
    sc.addEventListener('scroll', () => {
      if (!wallActive || !wallSession) return;
      const v = wallViewGeom();
      wallSession.onScroll(v.scrollTop, v.viewportH);
    }, { passive: true });
    new IntersectionObserver(entries => {
      if (entries[0].isIntersecting && wallActive && wallSession && wallSession.armed) addWallBatch(36);
    }, { root: sc, rootMargin: '1000px' }).observe($('wallSentinel'));
    // 雙指下滑進設定 / 三指點按重置
    let twoTouch = null;
    sc.addEventListener('touchstart', e => {
      if (e.touches.length === 3) { resetWall(); buzz(); twoTouch = null; return; }
      if (e.touches.length === 2) {
        twoTouch = { y: (e.touches[0].clientY + e.touches[1].clientY) / 2, at: performance.now() };
      }
    }, { passive: true });
    sc.addEventListener('touchmove', e => {
      if (!twoTouch || e.touches.length < 2) return;
      const cy = (e.touches[0].clientY + e.touches[1].clientY) / 2;
      if (performance.now() - twoTouch.at < 1500 && cy - twoTouch.y > 50) {
        twoTouch = null;
        openSettings();
      }
    }, { passive: true });
    sc.addEventListener('touchend', () => { twoTouch = null; }, { passive: true });
    // 長按右下角進設定
    let cornerT = null;
    const corner = $('wallCorner');
    corner.addEventListener('pointerdown', () => { cornerT = setTimeout(() => openSettings(), 800); });
    corner.addEventListener('pointerup', () => clearTimeout(cornerT));
    corner.addEventListener('pointerleave', () => clearTimeout(cornerT));
    // 鎖定/切換觸發（主觸發）
    document.addEventListener('visibilitychange', () => { if (document.hidden) tryWallSwap('lock'); });
    window.addEventListener('pagehide', () => tryWallSwap('lock'));
    window.addEventListener('blur', () => tryWallSwap('lock'));
  }

  // ---------- relay（助手遠端控制 / 多手機同步） ----------
  const CLIENT_ID = 'c' + Math.random().toString(36).slice(2, 10);
  let relayCode = normalizeRelayCode(params.get('code'));
  let relayToken = params.get('token') || null; // assist 連結帶 assist token；performer token 由建立連線取得
  let assistToken = null;
  let pollTimer = null;
  let seqs = { strokes: 0, target: 0, trigger: 0 };
  let lastStrokesPush = 0;
  const RELAY_STORE_KEY = 'doodle-morph-relay';
  function saveRelayLocal() {
    if (!IS_PERFORMER || !relayCode || !relayToken) return;
    try { localStorage.setItem(RELAY_STORE_KEY, JSON.stringify({ code: relayCode, token: relayToken, assistToken, ts: Date.now() })); } catch (e) {}
  }
  function clearRelayLocal() {
    try { localStorage.removeItem(RELAY_STORE_KEY); } catch (e) {}
  }
  function restoreRelayLocal() {
    if (!IS_PERFORMER || relayCode) return;
    try {
      const saved = JSON.parse(localStorage.getItem(RELAY_STORE_KEY) || 'null');
      if (saved && normalizeRelayCode(saved.code) && saved.token && Date.now() - saved.ts < 4 * 3600 * 1000) {
        relayCode = saved.code;
        relayToken = saved.token;
        assistToken = saved.assistToken || null;
      }
    } catch (e) {}
  }

  function relayUrl(path) { return 'https://doodle-morph.guanxing.workers.dev' + path; } // same origin
  function relayHeaders() {
    const h = { 'Content-Type': 'application/json' };
    if (relayToken) h['X-Relay-Token'] = relayToken;
    return h;
  }
  async function relayPost(path, body) {
    const r = await fetch(relayUrl(path), { method: 'POST', headers: relayHeaders(), body: JSON.stringify(body || {}) });
    return r.json();
  }
  function normalizeStrokes(list) {
    return list.map(s => {
      const out = [];
      let last = null;
      s.forEach(p => {
        const q = { x: Math.round((p.x / W) * 10000) / 10000, y: Math.round((p.y / H) * 10000) / 10000 };
        if (!last || Math.hypot(q.x - last.x, q.y - last.y) > 0.003) { out.push(q); last = q; }
      });
      return out;
    }).filter(s => s.length);
  }
  function denormalizeStrokes(list) {
    return (list || []).map(s => s.map(p => ({ x: p.x * W, y: p.y * H })));
  }
  async function relayPush(type, extra) {
    if (!relayCode) return null;
    try {
      const d = await relayPost('/api/push?code=' + relayCode, Object.assign({ type, clientId: CLIENT_ID }, extra || {}));
      if (d && d.ok === false && (d.error === 'forbidden' || d.error === 'performer-only' || d.error === 'guest-performer-only')) {
        updateConnStatus('唯讀連線（無控制權）');
      }
      return d;
    } catch (e) { return null; }
  }
  function relayPushStrokes() {
    if (!relayCode || IS_ASSIST) return;
    lastStrokesPush = Date.now();
    relayPush('strokes', { strokes: normalizeStrokes(strokes) });
  }
  function relayPushStrokesThrottled() {
    if (Date.now() - lastStrokesPush > 600) relayPushStrokes();
  }
  function relayPushTarget() {
    if (!relayCode || IS_SPECTATOR) return;
    let payload;
    if (S.magic === 'number') {
      const f = numberForcedTarget();
      payload = f && f.mode === 'birthday'
        ? { type: 'number', mode: 'birthday', month: f.month, day: f.day }
        : f ? { type: 'number', mode: 'number', value: f.value }
        : { type: 'number', mode: S.numberMode };
    } else if (S.magic === 'flip') {
      payload = flipSession && flipSession.word
        ? (flipSession.mode === 'reverse' ? { type: 'flip', mode: 'reverse', digits: flipSession.digits } : { type: 'flip', mode: 'name', word: flipSession.word })
        : { type: 'flip', mode: S.flipMode, word: S.flipPresetWord };
    } else if (S.magic === 'guest') {
      payload = { type: 'magic', magic: 'guest' };
    } else if (S.magic === 'ai') {
      payload = { type: 'magic', magic: 'ai' };
    } else if (S.magic === 'mail') {
      payload = { type: 'magic', magic: 'mail' };
    } else if (S.magic === 'cards') {
      payload = { type: 'cardwall', suit: S.suit, rank: S.rank };
    } else {
      const t = currentTarget();
      payload = t.type === 'card' ? { type: 'card', suit: t.suit, rank: t.rank }
        : t.type === 'text' ? { type: 'text', text: t.text }
        : { type: 'custom', name: '自繪預言', strokes: t.strokes };
    }
    relayPush('target', { target: payload, speedMs: S.speedMs });
  }
  function relayPushTrigger(action) { relayPush('trigger', { action }); }
  function relayPushState() {
    const ph = numberActive && numberSession ? numberSession.status()
      : flipActive && flipSession ? flipSession.status()
      : guestActive && guestSession ? guestSession.status()
      : wallActive && wallSession ? 'wall-' + wallSession.status() : phase;
    relayPush('state', { state: { phase: ph }, speedMs: S.speedMs });
  }

  function applyRemoteTarget(t, speedMs) {
    if (!t) return;
    if (t.type === 'time') return; // 時間預言已移除：舊版推送忽略
    if (t.type === 'flip') return; // 翻轉預言已移除：舊版推送忽略
    if (t.type === 'number' || t.type === 'cardwall') return; // 數字讀心/牌牆已移除：舊版推送忽略
    if (t.type === 'magic' && !MAGICS.includes(t.magic)) return; // AI 讀心等已移除魔術忽略
    if (t.type === 'cardwall' || t.type === 'magic' || t.type === 'number') {
      if (IS_SPECTATOR) { // 觀眾手機維持塗鴉同步，牆/數字讀心/時間預言/翻轉預言只在表演手機演出
        if (t.type === 'cardwall') { S.suit = t.suit; S.rank = t.rank; S.targetType = 'card'; save(); }
        return;
      }
      hideHome(); // 助手指定魔術：直接進該魔術畫面，跳過主畫面
      if (t.type === 'number') {
        applyNumberTarget(t);
      } else if (t.type === 'cardwall') {
        S.suit = t.suit; S.rank = t.rank; S.targetType = 'card';
        pendingWallPreset = true;
        S.magic = 'cards';
        save();
        enterWall();
      } else {
        setMagic(t.magic);
      }
      if (speedMs) S.speedMs = speedMs;
      save();
      if (IS_PERFORMER) { syncSettingsUI(); flashGoldArrow(); buzz(); }
      return;
    }
    if (t.type === 'card') { S.suit = t.suit; S.rank = t.rank; S.targetType = 'card'; }
    else if (t.type === 'text') { S.textTarget = t.text; S.targetType = 'text'; }
    else if (t.type === 'custom') {
      const existing = S.customs.findIndex(c => c.id === 'relay');
      const entry = { id: 'relay', name: t.name || '遠端預言', strokes: t.strokes };
      if (existing >= 0) S.customs[existing] = entry; else S.customs.push(entry);
      S.targetType = 'custom'; S.customId = 'relay';
    }
    if (speedMs) S.speedMs = speedMs;
    save();
    if (IS_PERFORMER && numberActive) { // 數字讀心中收到塗鴉類目標：切回塗鴉變形
      S.magic = 'doodle'; save();
      exitNumber();
      drawIdle();
    }
    if (IS_PERFORMER && flipActive) { // 翻轉預言中收到塗鴉類目標：切回塗鴉變形
      S.magic = 'doodle'; save();
      exitFlip();
      drawIdle();
    }
    if (IS_PERFORMER && guestActive) { // 心電感應中收到塗鴉類目標：切回塗鴉變形
      S.magic = 'doodle'; save();
      exitGuest();
      drawIdle();
    }
    if (IS_PERFORMER && chargeActive) { // 充電幻象中收到塗鴉類目標：切回塗鴉變形
      S.magic = 'doodle'; save();
      exitCharge();
      drawIdle();
    }
    if (IS_PERFORMER && timenowActive) { // 當下時刻中收到塗鴉類目標：切回塗鴉變形
      S.magic = 'doodle'; save();
      exitTimenow();
      drawIdle();
    }
    if (IS_PERFORMER && homeOpen) { // 主畫面收到塗鴉類目標：直接進塗鴉變形
      S.magic = 'doodle'; save();
      hideHome();
      if (wallActive) exitWall();
      drawIdle();
    }
    if (IS_PERFORMER) { syncSettingsUI(); flashGoldArrow(); buzz(); }
    if (phase === 'revealed') { // 已揭示時換目標：直接重繪新目標
      const built = buildTarget(); morphTo = built.points; targetStrokesPx = built.strokesPx; morphTargetType = currentTarget().type; drawIdle();
    }
  }

  async function relayPoll() {
    if (!relayCode) return;
    try {
      const r = await fetch('https://doodle-morph.guanxing.workers.dev/api/pull?code=' + relayCode + '&since=' + Date.now(), { cache: 'no-store', headers: relayToken ? { 'X-Relay-Token': relayToken } : {} });
      const d = await r.json();
      if (!d.ok) {
        if (d.error === 'no-session' || d.error === 'session-expired') {
          stopPolling();
          if (IS_SPECTATOR) {
            relayCode = null;
            $('joinError').textContent = '連線已結束，請輸入新的配對碼';
            $('joinOverlay').classList.add('open');
          } else {
            updateConnStatus('連線已結束，請重新建立連線');
            if (IS_PERFORMER) clearRelayLocal();
          }
          return;
        }
        updateConnStatus('連線中斷（' + (d.error || '錯誤') + '）'); return;
      }
      updateConnStatus('連線中');
      if (IS_ASSIST) { assistApplyRemote(d); return; }
      // strokes：別人畫的才套用（觀眾畫→表演手機顯示；表演畫→觀眾手機顯示）
      if (d.strokesSeq > seqs.strokes && d.strokesBy !== CLIENT_ID && phase === 'doodle' && !current && !guestActive) {
        strokes = denormalizeStrokes(d.strokes);
        drawIdle();
      }
      seqs.strokes = Math.max(seqs.strokes, d.strokesSeq || 0);
      if (guestActive) { applyGuestPull(d); applyAiPull(d); } // 心電感應/AI 讀心：觀眾內容即時傳回（隱蔽顯示）
      if (d.targetSeq > seqs.target && d.targetBy !== CLIENT_ID) {
        applyRemoteTarget(d.target, d.speedMs);
      }
      seqs.target = Math.max(seqs.target, d.targetSeq || 0);
      if (d.trigger && d.triggerSeq > seqs.trigger && d.trigger.by !== CLIENT_ID) {
        applyTrigger(d.trigger.action);
      }
      seqs.trigger = Math.max(seqs.trigger, d.triggerSeq || 0);
      if (d.speedMs && d.speedMs !== S.speedMs && d.targetBy !== CLIENT_ID) { S.speedMs = d.speedMs; save(); if (IS_PERFORMER) syncSettingsUI(); }
    } catch (e) { updateConnStatus('連線中斷（網路）'); }
  }
  function startPolling() {
    stopPolling();
    if (!relayCode) return;
    relayPoll();
    pollTimer = setInterval(relayPoll, 800);
  }
  function stopPolling() { if (pollTimer) { clearInterval(pollTimer); pollTimer = null; } }

  function updateConnStatus(msg) {
    const el = $('sessionStatus'); if (el) el.textContent = msg;
    const a = $('assistStatus'); if (a) a.textContent = msg;
  }

  async function createSession() {
    try {
      const d = await relayPost('/api/session', {});
      if (!d.ok) { updateConnStatus(d.error === 'rate-limited' ? '建立太頻繁，請稍後再試' : '建立失敗'); return; }
      relayCode = d.code;
      relayToken = d.performerToken || null;
      assistToken = d.assistToken || null;
      saveRelayLocal();
      seqs = { strokes: 0, target: 0, trigger: 0 };
      showSessionUI();
      startPolling();
      relayPushTarget(); relayPushState();
    } catch (e) { updateConnStatus('建立失敗（網路）'); }
  }
  async function endSessionRemote() {
    if (!relayCode || !relayToken) return;
    try { await relayPost('/api/push?code=' + relayCode, { type: 'session', action: 'end', clientId: CLIENT_ID }); } catch (e) {}
  }
  function showSessionUI() {
    if (!relayCode) return;
    $('sessionCodeRow').style.display = '';
    $('assistLinkRow').style.display = '';
    $('spectatorLinkRow').style.display = '';
    $('disconnectBtn').style.display = '';
    $('sessionCode').textContent = relayCode;
    const base = 'https://doodle-morph.guanxing.workers.dev' + location.pathname;
    $('assistLinkText').textContent = base + '?mode=assist&code=' + relayCode + (assistToken ? '&token=' + assistToken : '');
    $('spectatorLinkText').textContent = base + '?mode=spectator&code=' + relayCode;
  }
  async function disconnect() {
    await endSessionRemote();
    relayCode = null; relayToken = null; assistToken = null; clearRelayLocal(); stopPolling();
    $('sessionCodeRow').style.display = 'none';
    $('assistLinkRow').style.display = 'none';
    $('spectatorLinkRow').style.display = 'none';
    $('disconnectBtn').style.display = 'none';
  }
  function copyText(text, btn) {
    const done = () => { const old = btn.textContent; btn.textContent = '已複製'; setTimeout(() => btn.textContent = old, 1200); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done).catch(() => {});
    else {
      const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta);
      ta.select(); try { document.execCommand('copy'); done(); } catch (e) {} ta.remove();
    }
  }

  // ---------- settings ----------
  function openSettings() {
    if (!IS_PERFORMER) return; // 觀眾模式不能進設定
    if (S.pinEnabled && S.pin) { showPin(); return; }
    settingsOpen = true;
    openPage('settings');
    syncSettingsUI();
  }
  function closeSettings() {
    settingsOpen = false;
    closePages();
    $('pinPad').classList.remove('open');
    if (homeOpen) syncHomeUI(); // 設定是從主畫面進的：關閉後回主畫面
    else drawIdle();
  }
  function closeSettingsToPerformance() {
    hideHome();
    closeSettings();
    if (IS_PERFORMER) {
      if (S.magic === 'number') { if (!numberActive) enterNumber(); }
      else if (S.magic === 'flip') { if (!flipActive) enterFlip(); }
      else if (S.magic === 'guest') { if (!guestActive) enterGuest(); }
      else if (S.magic === 'ai') { if (!guestActive) enterAi(); }
      else if (S.magic === 'mail') { if (!guestActive || guestPage !== 'mail') enterMail(); }
      else if (S.magic === 'charge') { if (!chargeActive) enterCharge(); }
      else if (S.magic === 'timenow') { if (!timenowActive) enterTimenow(); }
      else if (S.magic !== 'doodle' && !wallActive) enterWall();
      else if (S.magic === 'doodle') { if (wallActive) exitWall(); if (numberActive) exitNumber(); if (flipActive) exitFlip(); if (guestActive) exitGuest(); if (chargeActive) exitCharge(); if (timenowActive) exitTimenow(); }
    }
  }
  $('closeSettings').addEventListener('click', closeSettings);

  let pinEntry = '';
  function showPin() {
    pinEntry = '';
    $('pinDots').textContent = '○○○○';
    $('pinPad').classList.add('open');
  }
  $('pinPad').addEventListener('click', e => {
    const k = e.target.dataset && e.target.dataset.k;
    if (!k) return;
    if (k === 'cancel') { $('pinPad').classList.remove('open'); return; }
    if (k === 'del') pinEntry = pinEntry.slice(0, -1);
    else if (pinEntry.length < 4) pinEntry += k;
    $('pinDots').textContent = '●'.repeat(pinEntry.length) + '○'.repeat(4 - pinEntry.length);
    if (pinEntry.length === 4) {
      if (pinEntry === S.pin) { $('pinPad').classList.remove('open'); settingsOpen = true; openPage('settings'); syncSettingsUI(); }
      else { pinEntry = ''; $('pinDots').textContent = '○○○○'; }
    }
  });

  function cardLabel(suit, rank) {
    const s = SUITS.find(x => x[0] === suit);
    return (s ? s[1] : '') + rank;
  }
  function syncSettingsUI() {
    if (!IS_PERFORMER) return;
    $('targetLabel').textContent = S.targetType === 'text' ? ('文字：' + S.textTarget)
      : S.targetType === 'custom' ? '自繪預言' : cardLabel(S.suit, S.rank);
    $('b2Label').textContent = cardLabel(S.b2Suit, S.b2Rank);
    $('b2Toggle').checked = S.b2Enabled;
    $('speedRange').value = S.speedMs;
    $('speedLabel').textContent = (S.speedMs / 1000).toFixed(1) + ' 秒';
    $('cornerToggle').checked = S.cornerFallback;
    $('cornerAlwaysToggle').checked = !!S.cornerAlways;
    $('edgeToggle').checked = S.edgeInput;
    $('pinToggle').checked = S.pinEnabled;
    const dOT = $('dragOutToggle'); if (dOT) dOT.checked = S.dragOut === true;
    $('textTargetInput').value = S.textTarget;
    document.querySelectorAll('[data-sens]').forEach(b => b.classList.toggle('sel', b.dataset.sens === S.sensitivity));
    document.querySelectorAll('[data-reset]').forEach(b => b.classList.toggle('sel', b.dataset.reset === S.resetMode));
    document.querySelectorAll('[data-preset]').forEach(r => {
      const sel = editorMode === 'b2' ? r.dataset.preset === S.b2Suit + ':' + S.b2Rank
        : (S.targetType === 'card' && r.dataset.preset === S.suit + ':' + S.rank);
      r.classList.toggle('sel', sel);
    });
    const psCur = $('psCardsCur'); if (psCur) psCur.textContent = cardLabel(S.suit, S.rank);
    const psCus = $('psCustomsCur'); if (psCus) psCus.textContent = S.customs.length + ' 筆' + (S.targetType === 'custom' ? ' · 目前：' + ((S.customs.find(x => x.id === S.customId) || {}).name || '自繪預言') : '');
    const blkC = document.querySelector('#psCards .blk'), blkU = document.querySelector('#psCustoms .blk');
    if (blkC) blkC.textContent = S.targetType === 'card' ? '● 使用中' : '○ 未使用';
    if (blkU) blkU.textContent = S.targetType === 'custom' ? '● 使用中' : '○ 未使用';
    const chips = $('psChips');
    if (chips) {
      chips.innerHTML = '';
      const cur = S.targetType === 'custom' ? ((S.customs.find(x => x.id === S.customId) || {}).name || '自繪預言')
        : S.targetType === 'text' && S.textTarget ? S.textTarget : cardLabel(S.suit, S.rank);
      [cur, S.b2Enabled && S.targetType === 'card' ? 'B2 ' + cardLabel(S.b2Suit, S.b2Rank) : null].filter(Boolean).forEach(t => {
        const c = document.createElement('span'); c.className = 'psChip'; c.textContent = t; chips.appendChild(c);
      });
    }
    const hmN = $('hmNotesBlk'); if (hmN) hmN.textContent = S.targetType === 'text' && S.textTarget ? S.textTarget : '未設定';
    const hmP = $('hmPresetsBlk'); if (hmP) hmP.textContent = cardLabel(S.suit, S.rank);
    const hRange = $('hapticRange'); if (hRange) { hRange.value = S.haptic; $('hapticLabel').textContent = S.haptic + ' / 10'; }
    document.querySelectorAll('[data-magic]').forEach(b => b.classList.toggle('sel', b.dataset.magic === S.magic));
    const ws = $('wallStatusLabel');
    if (ws) ws.textContent = S.magic === 'doodle' ? '目前：塗鴉變形'
      : S.magic === 'number' ? ('目前：數字讀心 · ' + numberStatusText())
      : S.magic === 'guest' ? ('目前：心電感應 · ' + guestStatusText())
      : S.magic === 'ai' ? ('目前：AI 讀心 · ' + aiStatusText())
      : S.magic === 'mail' ? ('目前：email 預言 · ' + mailHomeStatusText())
      : S.magic === 'charge' ? ('目前：充電幻象 · ' + chargeSummaryText())
      : S.magic === 'timenow' ? ('目前：當下時刻 · ' + tnSummaryText().replace('目前設定：', ''))
      : ('目前：牌牆 · ' + wallStatusText());
    const gsl = $('guestStatusLabel'); if (gsl) gsl.textContent = guestStatusText();
    document.querySelectorAll('[data-gexpset]').forEach(b => b.classList.toggle('sel', b.dataset.gexpset === S.guestExperience));
    document.querySelectorAll('[data-grevealset]').forEach(b => b.classList.toggle('sel', b.dataset.grevealset === S.guestRevealMode));
    const gpi = $('guestProphecyInputSettings'); if (gpi && document.activeElement !== gpi) gpi.value = S.guestProphecyText;
    const gpii = $('guestProphecyImgInputSettings'); if (gpii && document.activeElement !== gpii) gpii.value = S.guestProphecyImage;
    const gpv = $('guestProphecyInput'); if (gpv && document.activeElement !== gpv) gpv.value = S.guestProphecyText;
    const gpiv = $('guestProphecyImgInput'); if (gpiv && document.activeElement !== gpiv) gpiv.value = S.guestProphecyImage;
    const asl = $('aiStatusLabel'); if (asl) asl.textContent = aiStatusText();
    const abt = $('aiBirthdayToggle'); if (abt) abt.checked = !!S.aiBirthdayCopy;
    document.querySelectorAll('[data-numbermode]').forEach(b => b.classList.toggle('sel', b.dataset.numbermode === S.numberMode));
    const nfl = $('numberForceLabel'); if (nfl) nfl.textContent = numberForcedLabel();
    const nfi = $('numberForceInput'); if (nfi && document.activeElement !== nfi) nfi.value = S.numberForced || '';
    const bmi = $('birthdayMonthInput'); if (bmi && document.activeElement !== bmi) bmi.value = S.birthdayForced ? S.birthdayForced.month : '';
    const bdi = $('birthdayDayInput'); if (bdi && document.activeElement !== bdi) bdi.value = S.birthdayForced ? S.birthdayForced.day : '';
    const wc = $('wallCardLabel'); if (wc) wc.textContent = cardLabel(S.suit, S.rank);
    document.querySelectorAll('[data-facemode]').forEach(b => b.classList.toggle('sel', b.dataset.facemode === (S.faceMode === 'emoji' ? 'emoji' : 'photo')));
    const zt = $('zoneToggle'); if (zt) zt.checked = !!S.wallZoneForce;
    const zr = $('zoneRows'); if (zr) zr.style.display = S.wallZoneForce ? '' : 'none';
    syncZoneSelects();
    renderPeopleList();
    renderLicenseList();
    updateWallSignal();
    renderCustomList();
    updateShakeStatus();
    syncHomeUI();
  }

  function syncZoneSelects() {
    const people = peopleAll();
    [0, 1, 2].forEach(i => {
      const sel = $('zoneFace' + i);
      if (sel) {
        const cur = S.zoneFaces[i];
        sel.innerHTML = '';
        people.forEach(p => {
          const o = document.createElement('option');
          o.value = p.id; o.textContent = (p.emoji || '🧑') + ' ' + p.name;
          sel.appendChild(o);
        });
        sel.value = people.some(p => p.id === cur) ? cur : people[0].id;
      }
      const csel = $('zoneCard' + i);
      if (csel && !csel.options.length) {
        SUITS.forEach(([suit, sym]) => RANKS.forEach(rank => {
          const o = document.createElement('option');
          o.value = cardCodeOf(suit, rank); o.textContent = rank + sym;
          csel.appendChild(o);
        }));
      }
      if (csel) csel.value = S.zoneCards[i];
    });
  }


  function renderLicenseList() {
    const el = $('licenseList');
    if (!el || el.dataset.done) return;
    el.dataset.done = '1';
    if (!CP) { el.innerHTML = '<div class="iosRow"><span class="grow">名人包未載入</span></div>'; return; }
    CP.CELEBS.forEach(c => {
      const row = document.createElement('div');
      row.className = 'iosRow';
      const thumb = document.createElement('span');
      thumb.className = 'personThumb';
      const img = document.createElement('img'); img.src = c.photo; img.alt = '';
      thumb.appendChild(img);
      const label = document.createElement('span');
      label.className = 'grow';
      const nameEl = document.createElement('span'); nameEl.textContent = c.name;
      const sub = document.createElement('div'); sub.className = 'sub';
      sub.textContent = c.credit.author + ' · ' + c.credit.license;
      label.appendChild(nameEl); label.appendChild(sub);
      const a = document.createElement('a');
      a.href = c.credit.source; a.target = '_blank'; a.rel = 'noopener';
      a.className = 'iosBtn'; a.textContent = '來源';
      row.appendChild(thumb); row.appendChild(label); row.appendChild(a);
      el.appendChild(row);
    });
  }

  function renderPeopleList() {
    const el = $('peopleList');
    if (!el) return;
    el.innerHTML = '';
    peopleAll().forEach(p => {
      const row = document.createElement('div');
      row.className = 'iosRow tappable';
      const thumb = document.createElement('span');
      thumb.className = 'personThumb';
      const tsrc = p.photo || celebPhotoOf(p) || (usePhotoFaces() ? personPhotoSrc(p) : '');
      if (tsrc) { const img = document.createElement('img'); img.src = tsrc; img.alt = ''; thumb.appendChild(img); }
      else thumb.textContent = p.emoji || '🧑';
      const label = document.createElement('span');
      label.className = 'grow';
      label.innerHTML = '';
      const nameEl = document.createElement('span'); nameEl.textContent = p.name;
      const sub = document.createElement('div'); sub.className = 'sub';
      sub.textContent = p.celeb ? '名人包 · CC 授權照片' : (p.builtin ? (usePhotoFaces() ? '內建角色 · 照片臉' : '內建角色') : (p.photo ? '自訂 · 照片' : (usePhotoFaces() ? '自訂 · 臉包照片' : '自訂')));
      label.appendChild(nameEl); label.appendChild(sub);
      const check = document.createElement('span');
      check.className = 'iosCheck';
      check.textContent = currentPerson().id === p.id ? '✓' : '';
      row.appendChild(thumb); row.appendChild(label); row.appendChild(check);
      if (!p.builtin) {
        const del = document.createElement('button');
        del.textContent = '刪除'; del.className = 'iosBtn'; del.style.color = '#ff3b30';
        del.addEventListener('click', ev => {
          ev.stopPropagation();
          S.people = S.people.filter(x => x.id !== p.id);
          if (S.wallPersonId === p.id) S.wallPersonId = BUILTIN_PEOPLE[0].id;
          save(); syncSettingsUI();
          if (wallActive && S.magic === 'faces') resetWall();
        });
        row.appendChild(del);
      }
      row.addEventListener('click', () => {
        S.wallPersonId = p.id;
        save(); syncSettingsUI(); buzz();
        if (wallActive && S.magic === 'faces') resetWall();
        relayPushTarget();
      });
      el.appendChild(row);
    });
  }

  // 預設列表：52 張手寫風縮圖列
  function drawCardThumb(cv, suit, rank) {
    const c = cv.getContext('2d');
    c.clearRect(0, 0, cv.width, cv.height);
    c.strokeStyle = '#1c1c1e'; c.lineWidth = 2.4; c.lineCap = 'round'; c.lineJoin = 'round';
    const built = M.cardTarget(suit, rank, cv.width, cv.height, 200);
    built.strokesPx.forEach(s => {
      c.beginPath();
      s.forEach((p, i) => i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y));
      c.stroke();
    });
  }
  let editorMode = 'b1';
  let editorKind = 'cards'; // cards | customs
  function buildPresetLists() {
    const grid = $('editorGrid');
    grid.innerHTML = '';
    let idx = 0;
    SUITS.forEach(([suit]) => {
      RANKS.forEach(rank => {
        idx++;
        const cell = document.createElement('div');
        cell.className = 'edCell';
        cell.dataset.preset = suit + ':' + rank;
        const cv = document.createElement('canvas');
        cv.width = 150; cv.height = 96;
        drawCardThumb(cv, suit, rank);
        const badge = document.createElement('span');
        badge.className = 'badge';
        badge.innerHTML = '<svg width="13" height="13" viewBox="0 0 24 24"><path d="M4.5 12.5 L9.5 17.5 L19.5 6.5" fill="none" stroke="#fff" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
        const cap = document.createElement('div');
        cap.className = 'cap';
        cap.textContent = '圖案 ' + String(idx).padStart(2, '0') + ' · ' + cardLabel(suit, rank);
        cell.appendChild(cv); cell.appendChild(badge); cell.appendChild(cap);
        cell.addEventListener('click', () => {
          if (editorMode === 'b2') { S.b2Suit = suit; S.b2Rank = rank; S.b2Enabled = true; }
          else { S.suit = suit; S.rank = rank; S.targetType = 'card'; }
          save(); syncSettingsUI(); relayPushTarget(); buzz();
          if (wallActive && S.magic === 'cards' && editorMode !== 'b2') resetWall();
        });
        grid.appendChild(cell);
      });
    });
    syncSettingsUI();
  }

  // ===== 螢幕取物收尾（Instagram Project 機制）=====
  // 開關開啟時，揭曉圖案（塗鴉畫布/牌牆）可一指拖曳跟隨，拖到邊緣滑出消失，
  // 配合實物從手機下抽出；點一下復原。關閉時完全不攔截原有手勢。
  function attachDragOut(el) {
    if (!el || el.dataset.dragOutBound) return;
    el.dataset.dragOutBound = '1';
    let drag = null;
    el.addEventListener('pointerdown', e => {
      if (!S.dragOut) return;
      if (el.dataset.draggedOut === '1') {
        el.dataset.draggedOut = '';
        el.style.transition = 'transform .35s ease, opacity .35s ease';
        el.style.transform = '';
        el.style.opacity = '';
        return;
      }
      drag = { x: e.clientX, y: e.clientY, dx: 0, dy: 0 };
      el.style.transition = 'none';
    });
    el.addEventListener('pointermove', e => {
      if (!drag || !S.dragOut) return;
      drag.dx = e.clientX - drag.x;
      drag.dy = e.clientY - drag.y;
      el.style.transform = 'translate(' + drag.dx + 'px,' + drag.dy + 'px)';
    });
    const end = () => {
      if (!drag) return;
      const { dx, dy } = drag;
      drag = null;
      el.style.transition = 'transform .45s cubic-bezier(.2,.7,.3,1), opacity .45s ease';
      if (Math.abs(dx) > 110 || Math.abs(dy) > 110) {
        // 拖到邊緣：沿拖曳方向滑出螢幕消失
        const sx = Math.abs(dx) >= Math.abs(dy) ? Math.sign(dx) * (window.innerWidth + 80) : dx;
        const sy = Math.abs(dy) > Math.abs(dx) ? Math.sign(dy) * (window.innerHeight + 80) : dy;
        el.style.transform = 'translate(' + sx + 'px,' + sy + 'px)';
        el.style.opacity = '0';
        el.dataset.draggedOut = '1';
        buzz();
      } else {
        el.style.transform = '';
        el.style.opacity = '';
      }
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  }
  function bindSettings() {
    document.querySelectorAll('[data-magic]').forEach(b => b.addEventListener('click', () => setMagic(b.dataset.magic)));
    $('startMagicBtn').addEventListener('click', () => {
      closeSettingsToPerformance();
      if (S.magic === 'number' && numberActive) resetNumber();
      else if (S.magic !== 'doodle' && S.magic !== 'guest' && wallActive) resetWall();
    });
    document.querySelectorAll('[data-gexpset]').forEach(b => b.addEventListener('click', async () => {
      S.guestExperience = b.dataset.gexpset;
      save();
      if (guestSession) guestSession.setExperience(S.guestExperience);
      await guestPush('experience', { experience: S.guestExperience, revealMode: S.guestRevealMode });
      if (guestActive) { if (guestPage !== 'home') showGuestPage(S.guestExperience); renderGuest(); }
      syncSettingsUI(); buzz();
    }));
    document.querySelectorAll('[data-grevealset]').forEach(b => b.addEventListener('click', async () => {
      S.guestRevealMode = b.dataset.grevealset;
      save();
      if (guestSession) guestSession.setRevealMode(S.guestRevealMode);
      await guestPush('experience', { experience: S.guestExperience, revealMode: S.guestRevealMode });
      if (guestActive) renderGuest();
      syncSettingsUI(); buzz();
    }));
    $('guestStartBtn').addEventListener('click', async () => {
      S.guestProphecyText = $('guestProphecyInputSettings').value.trim().slice(0, 160);
      S.guestProphecyImage = $('guestProphecyImgInputSettings').value.trim().slice(0, 500);
      save();
      closeSettingsToPerformance();
      if (S.magic !== 'guest') setMagic('guest');
      if (!guestActive) enterGuest();
      await startGuestRound();
      syncSettingsUI(); buzz();
    });
    $('guestEndBtnSettings').addEventListener('click', async () => { await endGuestRound(); syncSettingsUI(); buzz(); });
    $('aiBirthdayToggle')?.addEventListener('change', e => {
      S.aiBirthdayCopy = e.target.checked;
      save(); syncSettingsUI(); buzz();
    });
    $('aiStartBtn')?.addEventListener('click', async () => {
      closeSettingsToPerformance();
      if (S.magic !== 'ai') setMagic('ai');
      if (!guestActive) enterAi();
      await startGuestRound();
      guestPush('experience', { experience: 'photo', revealMode: S.guestRevealMode });
      syncSettingsUI(); buzz();
    });
    document.querySelectorAll('[data-numbermode]').forEach(b => b.addEventListener('click', () => {
      S.numberMode = b.dataset.numbermode;
      save();
      if (numberActive) resetNumber();
      syncSettingsUI(); buzz(); relayPushTarget();
    }));
    $('numberForceSetBtn')?.addEventListener('click', () => {
      const n = Number($('numberForceInput').value);
      if (!Number.isInteger(n) || n < 1 || n > 100) { alert('強制數字需為 1–100'); return; }
      S.numberForced = n; S.numberMode = 'number';
      save(); if (numberActive) resetNumber(); syncSettingsUI(); buzz(); relayPushTarget();
    });
    $('birthdayForceSetBtn')?.addEventListener('click', () => {
      const b = NC ? NC.parseBirthday({ month: $('birthdayMonthInput').value, day: $('birthdayDayInput').value }) : null;
      if (!b) { alert('請輸入有效生日（月 1–12、日需符合該月天數）'); return; }
      S.birthdayForced = b; S.numberMode = 'birthday';
      save(); if (numberActive) resetNumber(); syncSettingsUI(); buzz(); relayPushTarget();
    });
    $('numberForceClearBtn')?.addEventListener('click', () => {
      if (S.numberMode === 'birthday') S.birthdayForced = null;
      else S.numberForced = null;
      save(); if (numberActive) resetNumber(); syncSettingsUI(); buzz(); relayPushTarget();
    });
    $('numberTestBtn')?.addEventListener('click', numberTest);
    $('homeBtn').addEventListener('click', () => showHome());
    $('zoneToggle')?.addEventListener('change', e => { S.wallZoneForce = e.target.checked; save(); syncSettingsUI(); });
    document.querySelectorAll('[data-facemode]').forEach(b => b.addEventListener('click', () => {
      S.faceMode = b.dataset.facemode; save(); syncSettingsUI(); buzz();
      if (wallActive && S.magic === 'faces') resetWall();
    }));
    [0, 1, 2].forEach(i => {
      const zf = $('zoneFace' + i);
      if (zf) zf.addEventListener('change', e => { S.zoneFaces[i] = e.target.value; save(); });
      $('zoneCard' + i)?.addEventListener('change', e => { S.zoneCards[i] = e.target.value; save(); });
    });
    $('wallPickCardBtn')?.addEventListener('click', () => openEditor('cards'));
    $('wallResetBtn')?.addEventListener('click', () => { if (S.magic !== 'cards') { alert('先選牌牆'); return; } resetWall(); syncSettingsUI(); });
    $('wallTestBtn')?.addEventListener('click', () => {
      if (S.magic !== 'cards') { alert('先選牌牆'); return; }
      closeSettingsToPerformance();
      resetWall();
      setTimeout(() => {
        dismissWallVeil(window.innerHeight / 2);
        const sc = $('wallScroll');
        sc.scrollTop = window.innerHeight * 2.4;
        const v = wallViewGeom();
        wallSession.onScroll(v.scrollTop, v.viewportH);
        setTimeout(() => tryWallSwap('test'), 350);
      }, 250);
    });
    if ($('personPhotoInput')) $('personPhotoInput').addEventListener('change', e => {
      const file = e.target.files && e.target.files[0];
      pendingPersonPhoto = '';
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          const max = 512;
          const sc = Math.min(1, max / Math.max(img.width, img.height));
          const cv = document.createElement('canvas');
          cv.width = Math.round(img.width * sc); cv.height = Math.round(img.height * sc);
          cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
          pendingPersonPhoto = cv.toDataURL('image/jpeg', 0.8);
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
    if ($('addPersonBtn')) $('addPersonBtn').addEventListener('click', () => {
      const name = $('personNameInput').value.trim();
      if (!name) { alert('先輸入人物名稱'); return; }
      if (S.people.length >= PEOPLE_LIMIT) { alert('自訂人物最多 ' + PEOPLE_LIMIT + ' 位'); return; }
      const p = findOrCreatePerson(name, $('personEmojiInput').value.trim());
      if (pendingPersonPhoto && !p.builtin) p.photo = pendingPersonPhoto;
      S.wallPersonId = p.id;
      pendingPersonPhoto = '';
      $('personNameInput').value = ''; $('personEmojiInput').value = ''; $('personPhotoInput').value = '';
      try { localStorage.setItem('doodle-morph-settings', JSON.stringify(S)); }
      catch (err) { alert('儲存空間不足，照片可能太大。人物已加入但照片未存。'); p.photo = ''; save(); }
      syncSettingsUI(); buzz();
      if (wallActive && S.magic === 'faces') resetWall();
      relayPushTarget();
    });
    $('b2Toggle').addEventListener('change', e => { S.b2Enabled = e.target.checked; save(); });
    $('speedRange').addEventListener('input', e => { S.speedMs = +e.target.value; $('speedLabel').textContent = (S.speedMs / 1000).toFixed(1) + ' 秒'; save(); });
    $('speedRange').addEventListener('change', () => relayPushTarget());
    document.querySelectorAll('[data-sens]').forEach(b => b.addEventListener('click', () => { S.sensitivity = b.dataset.sens; detector.setThreshold(THRESHOLDS[S.sensitivity]); save(); syncSettingsUI(); }));
    document.querySelectorAll('[data-reset]').forEach(b => b.addEventListener('click', () => { S.resetMode = b.dataset.reset; save(); syncSettingsUI(); }));
    $('cornerToggle').addEventListener('change', e => { S.cornerFallback = e.target.checked; save(); });
    $('cornerAlwaysToggle').addEventListener('change', e => { S.cornerAlways = e.target.checked; save(); });
    $('edgeToggle').addEventListener('change', e => { S.edgeInput = e.target.checked; save(); });
    const dragOutToggle = $('dragOutToggle');
    if (dragOutToggle) dragOutToggle.addEventListener('change', e => {
      S.dragOut = e.target.checked;
      save(); buzz();
    });
    attachDragOut(canvas);
    attachDragOut($('wallScroll'));
    $('pinToggle').addEventListener('change', e => {
      S.pinEnabled = e.target.checked;
      if (S.pinEnabled && !S.pin) {
        const p = prompt('設定 4 位數 PIN');
        if (p && /^\d{4}$/.test(p)) S.pin = p; else { S.pinEnabled = false; e.target.checked = false; }
      }
      save();
    });
    $('useTextBtn').addEventListener('click', () => { S.textTarget = $('textTargetInput').value; S.targetType = 'text'; save(); syncSettingsUI(); relayPushTarget(); });
    $('enableShakeBtn').addEventListener('click', enableShake);
    $('testMorphBtn').addEventListener('click', () => {
      closeSettingsToPerformance();
      if (S.magic !== 'doodle') setMagic('doodle');
      if (strokes.length === 0) {
        const cx = W / 2, cy = H / 2, r = Math.min(W, H) * 0.25;
        const s = [];
        for (let i = 0; i < 120; i++) { const a = i * 0.35; s.push({ x: cx + Math.cos(a) * r * (0.4 + i / 200), y: cy + Math.sin(a) * r * (0.4 + i / 200) }); }
        strokes = [s];
      }
      phase = 'doodle';
      startMorph(true);
    });
    $('clearBtn').addEventListener('click', () => { resetDoodle(); closeSettingsToPerformance(); });
    $('clearCustomsBtn').addEventListener('click', () => {
      if (!confirm('清除所有自繪預言？')) return;
      S.customs = []; if (S.targetType === 'custom') S.targetType = 'card';
      save(); syncSettingsUI();
    });
    // 連線
    $('createSessionBtn').addEventListener('click', createSession);
    $('disconnectBtn').addEventListener('click', disconnect);
    $('copyAssistLink').addEventListener('click', e => copyText($('assistLinkText').textContent, e.target));
    $('copySpectatorLink').addEventListener('click', e => copyText($('spectatorLinkText').textContent, e.target));
    $('joinSessionBtn').addEventListener('click', () => {
      const code = normalizeRelayCode($('joinCodeSettings').value);
      if (!code) { updateConnStatus('配對碼需 6 位英數字'); return; }
      relayCode = code; relayToken = null; assistToken = null; seqs = { strokes: 0, target: 0, trigger: 0 };
      showSessionUI(); startPolling();
    });
    // 預設匯出 / 匯入
    $('exportBtn').addEventListener('click', e => {
      const data = {
        app: 'doodle-morph', version: 1,
        settings: {
          suit: S.suit, rank: S.rank, b2Enabled: S.b2Enabled, b2Suit: S.b2Suit, b2Rank: S.b2Rank,
          speedMs: S.speedMs, sensitivity: S.sensitivity, targetType: S.targetType,
          textTarget: S.textTarget, customId: S.customId, resetMode: S.resetMode,
          cornerFallback: S.cornerFallback, cornerAlways: !!S.cornerAlways, edgeInput: S.edgeInput,
          magic: S.magic, numberMode: S.numberMode, pinPeople: S.pinPeople, pinOffset: S.pinOffset, numberForced: S.numberForced, birthdayForced: S.birthdayForced,
          wallPersonId: S.wallPersonId, wallZoneForce: S.wallZoneForce,
          zoneFaces: S.zoneFaces, zoneCards: S.zoneCards, faceMode: S.faceMode
        },
        customs: S.customs,
        people: S.people.map(p => ({ id: p.id, name: p.name, emoji: p.emoji || '🧑' })) // 照片不隨匯出（只存本機）
      };
      const text = JSON.stringify(data);
      $('presetIO').value = text;
      copyText(text, e.currentTarget.querySelector('.grow') || e.currentTarget);
    });
    $('importBtn').addEventListener('click', () => {
      try {
        const data = JSON.parse($('presetIO').value || '');
        if (data.app !== 'doodle-morph' || !data.settings) throw new Error('格式不符');
        const pinKeep = { pinEnabled: S.pinEnabled, pin: S.pin };
        S = Object.assign({}, defaults, data.settings, pinKeep);
        S.customs = Array.isArray(data.customs) ? data.customs.slice(0, CUSTOM_LIMIT) : [];
        S.people = Array.isArray(data.people) ? data.people.slice(0, PEOPLE_LIMIT).map(p => ({ id: String(p.id || ('p' + Math.random().toString(36).slice(2, 8))), name: String(p.name || '').slice(0, 40), emoji: String(p.emoji || '🧑').slice(0, 16) })).filter(p => p.name) : [];
        S.numberMode = S.numberMode === 'birthday' ? 'birthday' : 'number';
        S.numberForced = Number.isInteger(Number(S.numberForced)) && Number(S.numberForced) >= 1 && Number(S.numberForced) <= 100 ? Number(S.numberForced) : null;
        S.birthdayForced = NC ? NC.parseBirthday(S.birthdayForced) : null;
        S.flipPresetWord = (FC && FC.normalizeWord(S.flipPresetWord)) || 'MAGIC';
        S.flipMode = S.flipMode === 'reverse' ? 'reverse' : 'name';
        S.flipChain = S.flipChain !== false;
        S.guestExperience = GC ? GC.normalizeExperience(S.guestExperience) : 'search';
        S.guestRevealMode = GC ? GC.normalizeRevealMode(S.guestRevealMode) : 'oral';
        S.guestConvincer = S.guestConvincer !== false;
        S.guestProphecyText = String(S.guestProphecyText || '').slice(0, 160);
        S.guestProphecyImage = /^https:\/\//i.test(String(S.guestProphecyImage || '')) ? String(S.guestProphecyImage).slice(0, 500) : '';
        S.aiBirthdayCopy = S.aiBirthdayCopy !== false;
        S.chargeGoalMode = ['real', '100', 'custom'].includes(S.chargeGoalMode) ? S.chargeGoalMode : (S.chargeEffect === 'target' ? 'custom' : 'real');
        S.chargeEffect = ['up', 'super'].includes(S.chargeEffect) ? S.chargeEffect : 'up';
        S.chargeStart = Number.isInteger(S.chargeStart) && S.chargeStart >= 0 && S.chargeStart <= 100 ? S.chargeStart : 20;
        S.chargeTarget = Number.isInteger(S.chargeTarget) && S.chargeTarget >= 0 && S.chargeTarget <= 100 ? S.chargeTarget : 88;
        S.chargeSpeed = [1, 2, 5, 10].includes(S.chargeSpeed) ? S.chargeSpeed : 2;
        S.chargeWall = Number.isInteger(S.chargeWall) && S.chargeWall >= 0 && S.chargeWall <= 3 ? S.chargeWall : 0;
        S.chargeStyle = ['lock', 'magsafe'].includes(S.chargeStyle) ? S.chargeStyle : 'lock';
        S.timenowOffset = Number.isInteger(S.timenowOffset) ? Math.max(-30, Math.min(30, S.timenowOffset)) : 0;
        S.timenow12h = S.timenow12h === true;
        if (S.magic === 'faces') S.magic = 'time';
        if (!MAGICS.includes(S.magic)) S.magic = 'doodle';
        save();
        if (!homeOpen) { if (S.magic === 'doodle') { exitWall(); exitNumber(); exitFlip(); exitGuest(); } else if (S.magic === 'number') enterNumber(); else if (S.magic === 'flip') enterFlip(); else if (S.magic === 'guest') enterGuest(); else if (S.magic === 'ai') enterAi(); else if (S.magic === 'mail') enterMail(); else if (S.magic === 'charge') enterCharge(); else if (S.magic === 'timenow') enterTimenow(); else enterWall(); }
        syncSettingsUI(); relayPushTarget();
        alert('匯入完成');
      } catch (err) { alert('匯入失敗：' + err.message); }
    });
  }

  // ---------- custom predictions ----------
  const mini = $('miniCanvas'), mctx = mini.getContext('2d');
  let miniStrokes = [], miniCurrent = null;
  function miniPos(e) { const r = mini.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }; }
  function drawMini() {
    mctx.fillStyle = '#ffffff'; mctx.fillRect(0, 0, mini.width, mini.height);
    mctx.strokeStyle = '#1c1c1e'; mctx.lineWidth = 12; mctx.lineCap = 'round'; mctx.lineJoin = 'round';
    miniStrokes.forEach(s => {
      mctx.beginPath();
      s.forEach((p, i) => { const x = p.x * mini.width, y = p.y * mini.height; i ? mctx.lineTo(x, y) : mctx.moveTo(x, y); });
      mctx.stroke();
    });
  }
  mini.addEventListener('pointerdown', e => { mini.setPointerCapture(e.pointerId); miniCurrent = [miniPos(e)]; miniStrokes.push(miniCurrent); drawMini(); });
  mini.addEventListener('pointermove', e => { if (miniCurrent) { miniCurrent.push(miniPos(e)); drawMini(); } });
  mini.addEventListener('pointerup', () => { miniCurrent = null; });
  $('miniClear').addEventListener('click', () => { miniStrokes = []; drawMini(); });
  $('miniSave').addEventListener('click', () => {
    if (miniStrokes.length === 0) return;
    if (S.customs.length >= CUSTOM_LIMIT) { alert('自繪預言最多 ' + CUSTOM_LIMIT + ' 筆'); return; }
    const name = $('miniName').value.trim() || ('預言 ' + (S.customs.length + 1));
    S.customs.push({ id: 'c' + Date.now(), name, strokes: miniStrokes, ar: mini.width / mini.height });
    miniStrokes = []; $('miniName').value = '';
    save(); drawMini(); renderCustomList();
  });
  function renderCustomList() {
    const el = $('customList');
    if (!el) return;
    el.innerHTML = '';
    if (!S.customs.length) {
      const row = document.createElement('div');
      row.className = 'iosRow';
      row.innerHTML = '<span class="grow" style="color:#8e8e93">尚無自繪預言，在下方畫布繪製後存檔</span>';
      el.appendChild(row);
      return;
    }
    S.customs.forEach(c => {
      const row = document.createElement('div');
      row.className = 'iosRow tappable presetRow';
      const cv = document.createElement('canvas');
      cv.width = 84; cv.height = 48;
      const cc = cv.getContext('2d');
      cc.strokeStyle = '#1c1c1e'; cc.lineWidth = 2.4; cc.lineCap = 'round'; cc.lineJoin = 'round';
      const ar2 = c.ar || (640 / 440), vw2 = ar2 * 1000, sc2 = Math.min(cv.width / vw2, cv.height / 1000);
      c.strokes.forEach(s => {
        cc.beginPath();
        s.forEach((p, i) => { const x = cv.width / 2 + (p.x - 0.5) * vw2 * sc2, y = cv.height / 2 + (p.y - 0.5) * 1000 * sc2; i ? cc.lineTo(x, y) : cc.moveTo(x, y); });
        cc.stroke();
      });
      const label = document.createElement('span');
      label.className = 'grow'; label.textContent = c.name;
      const check = document.createElement('span');
      check.className = 'iosCheck';
      check.textContent = (S.targetType === 'custom' && S.customId === c.id) ? '✓' : '';
      const del = document.createElement('button');
      del.textContent = '刪除'; del.className = 'iosBtn'; del.style.color = '#ff3b30';
      del.addEventListener('click', ev => {
        ev.stopPropagation();
        S.customs = S.customs.filter(x => x.id !== c.id);
        if (S.customId === c.id) S.targetType = 'card';
        save(); renderCustomList(); syncSettingsUI();
      });
      row.appendChild(cv); row.appendChild(label); row.appendChild(check); row.appendChild(del);
      row.addEventListener('click', () => { S.targetType = 'custom'; S.customId = c.id; save(); syncSettingsUI(); relayPushTarget(); });
      el.appendChild(row);
    });
  }

  // ---------- 助手模式 ----------
  let assistSel = { suit: S.suit, rank: S.rank };
  let assistMagic = S.magic;
  let assistNumberMode = S.numberMode === 'birthday' ? 'birthday' : 'number';
  function assistDrawStrokes(list) {
    const cv = $('assistCanvas'), c = cv.getContext('2d');
    c.fillStyle = '#fff'; c.fillRect(0, 0, cv.width, cv.height);
    c.strokeStyle = '#1c1c1e'; c.lineWidth = 7; c.lineCap = 'round'; c.lineJoin = 'round';
    (list || []).forEach(s => {
      if (!s.length) return;
      c.beginPath();
      s.forEach((p, i) => { const x = p.x * cv.width, y = p.y * cv.height; i ? c.lineTo(x, y) : c.moveTo(x, y); });
      c.stroke();
    });
  }
  function assistApplyRemote(d) {
    if (d.strokesSeq > seqs.strokes) assistDrawStrokes(d.strokes);
    seqs.strokes = Math.max(seqs.strokes, d.strokesSeq || 0);
    seqs.target = Math.max(seqs.target, d.targetSeq || 0);
    seqs.trigger = Math.max(seqs.trigger, d.triggerSeq || 0);
    const ph = d.state && d.state.phase;
    const wallPh = { 'wall-veil': '牆：歡迎畫面', 'wall-armed-not-scrolled': '牆：未捲夠', 'wall-ready': '牆：可觸發', 'wall-revealed': '牆：已揭曉', 'number-intro': '數字讀心：待開始', 'number-playing': '數字讀心：進行中', 'number-reading': '數字讀心：讀取中', 'number-revealed': '數字讀心：已揭曉', 'flip-entry': '翻轉預言：待輸入', 'flip-word': '翻轉預言：單字顯示中', 'flip-revealed': '翻轉預言：已揭曉', 'guest-waiting': '心電感應：等待觀眾', 'guest-connected': '心電感應：觀眾已連線', 'guest-received': '心電感應：已收到內容', 'guest-ended': '心電感應：已結束', 'guest-idle': '心電感應：未開場' };
    const tgtLabel = !d.target ? '—'
      : d.target.type === 'card' ? cardLabel(d.target.suit, d.target.rank)
      : d.target.type === 'text' ? d.target.text
      : d.target.type === 'cardwall' ? ('牌牆 ' + cardLabel(d.target.suit, d.target.rank))
      : d.target.type === 'number' ? (d.target.mode === 'birthday'
          ? ('數字讀心生日 ' + (d.target.month ? d.target.month + '月' + d.target.day + '日' : '誠實模式'))
          : ('數字讀心 ' + (d.target.value ? d.target.value : '誠實模式')))
      : d.target.type === 'flip' ? (d.target.mode === 'reverse'
          ? ('翻轉預言數字 ' + (d.target.digits || '待輸入'))
          : ('翻轉預言 ' + (d.target.word || '待輸入')))
      : d.target.type === 'magic' ? ('魔術 ' + d.target.magic)
      : '自繪';
    $('assistPhase').textContent = '狀態：' + (wallPh[ph] || (ph === 'revealed' ? '已變形揭示' : ph === 'morphing' ? '變形中' : '觀眾作畫中')) +
      '　目標：' + tgtLabel;
    const am = d.target && (d.target.type === 'cardwall' ? 'cards' : d.target.type === 'number' ? 'number' : d.target.type === 'flip' ? 'flip' : d.target.type === 'magic' ? d.target.magic : null);
    if (am) {
      assistMagic = am;
      document.querySelectorAll('[data-amagic]').forEach(b => b.classList.toggle('sel', b.dataset.amagic === am));
    }
    if (d.target && d.target.type === 'number') {
      assistNumberMode = d.target.mode === 'birthday' ? 'birthday' : 'number';
      document.querySelectorAll('[data-anumbermode]').forEach(b => b.classList.toggle('sel', b.dataset.anumbermode === assistNumberMode));
    }
    if (d.speedMs) { $('assistSpeedRange').value = d.speedMs; $('assistSpeedLabel').textContent = (d.speedMs / 1000).toFixed(1) + ' 秒'; }
  }
  function assistPushTarget() {
    relayPush('target', { target: { type: 'card', suit: assistSel.suit, rank: assistSel.rank }, speedMs: +$('assistSpeedRange').value });
  }
  function assistPushNumberTarget(forced) {
    let target;
    if (!forced) {
      target = { type: 'number', mode: assistNumberMode };
    } else if (assistNumberMode === 'birthday') {
      const b = NC ? NC.parseBirthday({ month: $('assistBirthdayMonthInput').value, day: $('assistBirthdayDayInput').value }) : null;
      if (!b) { alert('請輸入有效生日（月 1–12、日需符合該月天數）'); return false; }
      target = { type: 'number', mode: 'birthday', month: b.month, day: b.day };
    } else {
      const n = Number($('assistNumberInput').value);
      if (!Number.isInteger(n) || n < 1 || n > 100) { alert('觀眾數字需為 1–100'); return false; }
      target = { type: 'number', mode: 'number', value: n };
    }
    assistMagic = 'number';
    document.querySelectorAll('[data-amagic]').forEach(b => b.classList.toggle('sel', b.dataset.amagic === 'number'));
    relayPush('target', { target });
    return true;
  }
  function initAssist() {
    $('assistView').classList.add('open');
    const acv = $('assistCanvas'); acv.width = 600; acv.height = Math.round(600 * window.innerHeight / Math.max(1, window.innerWidth));
    $('notesChrome').style.display = 'none';
    canvas.style.display = 'none';
    $('assistCodeLabel').textContent = relayCode || '（未帶配對碼）';
    $('assistSpeedRange').value = S.speedMs;
    $('assistSpeedLabel').textContent = (S.speedMs / 1000).toFixed(1) + ' 秒';
    const grid = $('assistCardGrid');
    SUITS.forEach(([suit, sym]) => {
      RANKS.forEach(rank => {
        const cell = document.createElement('div');
        cell.className = 'cardCell';
        cell.dataset.suit = suit; cell.dataset.rank = rank;
        const red = (suit === 'hearts' || suit === 'diamonds');
        cell.innerHTML = rank + '<span class="' + (red ? 'red' : '') + '">' + sym + '</span>';
        if (suit === assistSel.suit && rank === assistSel.rank) cell.classList.add('sel');
        cell.addEventListener('click', () => {
          assistSel = { suit, rank };
          grid.querySelectorAll('.cardCell').forEach(x => x.classList.toggle('sel', x.dataset.suit === suit && x.dataset.rank === rank));
          assistPushTarget();
        });
        grid.appendChild(cell);
      });
    });
    $('assistTextBtn').addEventListener('click', () => {
      const text = $('assistTextInput').value.trim();
      if (text) relayPush('target', { target: { type: 'text', text }, speedMs: +$('assistSpeedRange').value });
    });
    document.querySelectorAll('[data-amagic]').forEach(b => b.addEventListener('click', () => {
      assistMagic = b.dataset.amagic;
      document.querySelectorAll('[data-amagic]').forEach(x => x.classList.toggle('sel', x === b));
      relayPush('target', { target: { type: 'magic', magic: b.dataset.amagic } });
    }));
    document.querySelectorAll('[data-anumbermode]').forEach(b => b.addEventListener('click', () => {
      assistNumberMode = b.dataset.anumbermode;
      document.querySelectorAll('[data-anumbermode]').forEach(x => x.classList.toggle('sel', x === b));
    }));
    $('assistNumberBtn')?.addEventListener('click', () => assistPushNumberTarget(true));
    $('assistNumberHonestBtn')?.addEventListener('click', () => assistPushNumberTarget(false));
    $('assistNumberResetBtn')?.addEventListener('click', () => relayPushTrigger('numberreset'));
    $('assistCardWallBtn')?.addEventListener('click', () => {
      relayPush('target', { target: { type: 'cardwall', suit: assistSel.suit, rank: assistSel.rank } });
    });
    $('assistWallSwapBtn')?.addEventListener('click', () => relayPushTrigger('wallswap'));
    $('assistWallResetBtn')?.addEventListener('click', () => relayPushTrigger('wallreset'));
    $('assistRevealBtn').addEventListener('click', () => relayPushTrigger('reveal'));
    $('assistReturnBtn').addEventListener('click', () => relayPushTrigger('return'));
    $('assistResetBtn').addEventListener('click', () => relayPushTrigger('reset'));
    $('assistSpeedRange').addEventListener('input', e => { $('assistSpeedLabel').textContent = (+e.target.value / 1000).toFixed(1) + ' 秒'; });
    $('assistSpeedRange').addEventListener('change', () => { if (assistMagic === 'doodle') assistPushTarget(); });
    assistDrawStrokes([]);
    if (relayCode) startPolling(); else updateConnStatus('缺少配對碼');
  }

  // ---------- 觀眾模式加入 ----------
  function initSpectator() {
    if (relayCode) { startPolling(); return; }
    $('joinOverlay').classList.add('open');
    $('joinCodeInput').addEventListener('input', e => { const v = e.target.value.toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 6); e.target.value = v; $('joinCodeDisplay').textContent = (v + '------').slice(0, 6); });
    $('joinBtn').addEventListener('click', async () => {
      const code = normalizeRelayCode($('joinCodeInput').value);
      if (!code) { $('joinError').textContent = '配對碼需 6 位英數字'; return; }
      try {
        const r = await fetch('https://doodle-morph.guanxing.workers.dev/api/pull?code=' + code, { cache: 'no-store' });
        const d = await r.json();
        if (!d.ok) { $('joinError').textContent = d.error === 'rate-limited' ? '嘗試太多次，請稍後再試' : '找不到這個配對碼，請確認表演者已建立連線'; return; }
        relayCode = code;
        $('joinOverlay').classList.remove('open');
        startPolling();
      } catch (e) { $('joinError').textContent = '連線失敗，請檢查網路'; }
    });
  }


  // ---------- 畫面導覽（主選單/預設/指南/設定） ----------
  const PAGE_IDS = ['presetsPage', 'presetEditor', 'guidePage', 'settings'];
  function openPage(id) {
    hideFakeNotif();
    PAGE_IDS.forEach(p => { const el = $(p); if (el) el.classList.toggle('open', p === id); });
    settingsOpen = !!id;
    if (id) syncSettingsUI();
  }
  function closePages() { openPage(null); }
  function openEditor(kind) {
    editorKind = kind;
    $('editorName').textContent = kind === 'cards' ? '撲克牌' : '自繪預言';
    $('editorGrid').style.display = kind === 'cards' ? 'grid' : 'none';
    $('editorCustomWrap').style.display = kind === 'customs' ? 'block' : 'none';
    $('editorCount').textContent = kind === 'cards' ? '52' : String(S.customs.length);
    $('editorModeSeg').style.display = kind === 'cards' ? 'flex' : 'none';
    openPage('presetEditor');
  }
  function undoStroke() {
    if (phase !== 'doodle' || strokes.length === 0) return;
    strokes.pop(); current = null;
    drawIdle(); relayPushStrokes(); buzz();
  }
  function bindChromeAndPages() {
    // 表演畫面 chrome
    $('ncBack').addEventListener('click', () => { resetDoodle(); showHome(); if (navigator.vibrate) navigator.vibrate(10); });
    $('ncUndo').addEventListener('click', undoStroke);
    $('ncMore').addEventListener('click', () => { if (IS_PERFORMER) openSettings(); });
    $('ncCheck').addEventListener('click', () => { buzz(); });
    $('ncPen').addEventListener('click', () => {
      S.penWidth = (S.penWidth >= 14) ? 8 : 14;
      save(); drawIdle(); buzz();
    });
    // 預設頁
    $('presetsBack').addEventListener('click', () => openPage('settings'));
    $('presetsGear').addEventListener('click', () => openPage('settings'));
    $('psCards').addEventListener('click', e => { if (e.target.closest('.blk')) { S.targetType = 'card'; save(); syncSettingsUI(); relayPushTarget(); } else openEditor('cards'); });
    $('psCustoms').addEventListener('click', e => { if (e.target.closest('.blk')) { if (S.customs.length) { S.targetType = 'custom'; if (!S.customs.find(x => x.id === S.customId)) S.customId = S.customs[0].id; save(); syncSettingsUI(); relayPushTarget(); } } else openEditor('customs'); });
    $('psAdd').addEventListener('click', () => openEditor('customs'));
    $('psStart').addEventListener('click', () => closeSettingsToPerformance());
    $('themeDarkBtn').addEventListener('click', () => alert('深色主題需原生版，本版維持淺色。'));
    document.querySelectorAll('#presetKindSeg button').forEach(b => b.addEventListener('click', () => {
      document.querySelectorAll('#presetKindSeg button').forEach(x => x.classList.toggle('sel', x === b));
      if (b.dataset.kind === 'notes') { openPage('settings'); $('textTargetInput').focus(); }
    }));
    // 編輯器
    $('editorBack').addEventListener('click', () => openPage('presetsPage'));
    $('editorDone').addEventListener('click', () => openPage('presetsPage'));
    $('editorShare').addEventListener('click', () => { openPage('settings'); $('exportBtn').click(); });
    $('editorAdd').addEventListener('click', () => openEditor('customs'));
    document.querySelectorAll('#editorModeSeg button').forEach(b => b.addEventListener('click', () => {
      editorMode = b.dataset.emode;
      document.querySelectorAll('#editorModeSeg button').forEach(x => x.classList.toggle('sel', x === b));
      syncSettingsUI();
    }));
    // 設定頁新增列
    $('guideBack').addEventListener('click', () => openPage('settings'));
    $('openPresetsRow').addEventListener('click', () => openPage('presetsPage'));
    $('hapticRange').addEventListener('input', e => { S.haptic = +e.target.value; $('hapticLabel').textContent = S.haptic + ' / 10'; save(); buzz(); });
    $('resetParamsBtn').addEventListener('click', () => {
      const keep = { suit: S.suit, rank: S.rank, b2Suit: S.b2Suit, b2Rank: S.b2Rank, customs: S.customs, pinEnabled: S.pinEnabled, pin: S.pin, targetType: S.targetType, textTarget: S.textTarget, customId: S.customId, magic: S.magic, numberMode: S.numberMode, numberForced: S.numberForced, birthdayForced: S.birthdayForced, flipPresetWord: S.flipPresetWord, flipMode: S.flipMode, flipChain: S.flipChain, guestExperience: S.guestExperience, guestRevealMode: S.guestRevealMode, guestConvincer: S.guestConvincer, guestPulse: S.guestPulse, fakeNotif: S.fakeNotif, fakeNotifDelay: S.fakeNotifDelay, guestTrendingText: S.guestTrendingText, guestTrendingProphecy: S.guestTrendingProphecy, guestThinkCategory: S.guestThinkCategory, guestThinkText: S.guestThinkText, guestThinkProphecy: S.guestThinkProphecy, guestProphecyText: S.guestProphecyText, guestProphecyImage: S.guestProphecyImage, aiBirthdayCopy: S.aiBirthdayCopy, chargeEffect: S.chargeEffect, chargeStart: S.chargeStart, chargeTarget: S.chargeTarget, chargeGoalMode: S.chargeGoalMode, chargeSpeed: S.chargeSpeed, chargeWall: S.chargeWall, chargeStyle: S.chargeStyle, timenowOffset: S.timenowOffset, tnTrigger: S.tnTrigger, perfMode: S.perfMode, timenow12h: S.timenow12h, people: S.people, wallPersonId: S.wallPersonId, wallZoneForce: S.wallZoneForce, zoneFaces: S.zoneFaces, zoneCards: S.zoneCards, faceMode: S.faceMode };
      S = Object.assign({}, defaults, keep);
      save(); detector.setThreshold(THRESHOLDS[S.sensitivity]); syncSettingsUI(); relayPushTarget();
      alert('參數已重置（預言、自繪與人物保留）');
    });
    $('fullResetBtn').addEventListener('click', () => {
      if (!confirm('完全重置？所有設定、自繪預言與自訂人物將清除。')) return;
      S = Object.assign({}, defaults, { customs: [], people: [] });
      save(); detector.setThreshold(THRESHOLDS[S.sensitivity]); exitWall(); exitNumber(); exitFlip(); exitGuest(); exitCharge(); exitTimenow(); syncSettingsUI(); renderCustomList(); relayPushTarget();
      alert('已完全重置');
    });
    // 助手 sheet
    const sheetBtn = $('assistSheetBtn');
    if (sheetBtn) sheetBtn.addEventListener('click', () => $('assistSheet').classList.add('open'));
    const sheetClose = $('assistSheetClose');
    if (sheetClose) sheetClose.addEventListener('click', () => $('assistSheet').classList.remove('open'));
  }

  // ---------- 左緣右滑返回上一頁（一般頁面；偽裝畫面維持原本退出方式） ----------
  function edgeSwipeBack() {
    const open = id => { const el = $(id); return !!el && el.classList.contains('open'); };
    const pagedListHidden = id => { const l = $(id + 'List'); return !!l && l.style.display === 'none'; };
    if (open('presetEditor')) { openPage('presetsPage'); }
    else if (open('presetsPage')) { openPage('settings'); }
    else if (open('guidePage')) { if (pagedListHidden('guidePage') && $('guidePage')._showList) $('guidePage')._showList(); else openPage('settings'); }
    else if (open('settings')) { if (pagedListHidden('settings') && $('settings')._showList) $('settings')._showList(); else closeSettings(); }
    else if (open('chargePage')) { $('chargeBack').click(); }
    else if (open('timenowPage')) { $('timenowBack').click(); }
    else if (open('aiphonePage')) { $('aiphoneBack').click(); }
    else if (open('apDial')) { apCloseDialToSetup(); }
    else if (open('guestView')) {
      if (guestPage === 'mail') showHome();
      else if (guestPage !== 'home') showGuestPage('home');
      else $('guestBack').click();
    }
    else if (open('wallView')) { $('wallBack').click(); }
    else if (open('numberView')) { $('numberBack').click(); }
    else if (open('flipView')) { $('flipBack').click(); }
    else return false;
    buzz();
    return true;
  }
  function bindEdgeSwipeBack() {
    let start = null;
    document.addEventListener('pointerdown', e => {
      start = null;
      if (!IS_PERFORMER || e.clientX > 24) return; // 只認左邊緣起手
      if (e.target.closest && e.target.closest('#chargeLock,#tnCalc,#timeLock,#notesChrome,#guestAudienceView,#guestMailNotes,#apCall,#stage,input,textarea,select')) return; // 偽裝畫面/畫布/輸入不誤觸
      const tl = $('timeLock'); if (tl && tl.style.display === 'block') return;
      start = { x: e.clientX, y: e.clientY, t: Date.now(), id: e.pointerId };
    }, { passive: true });
    document.addEventListener('pointerup', e => {
      if (!start || e.pointerId !== start.id) return;
      const dx = e.clientX - start.x, dy = Math.abs(e.clientY - start.y), dt = Date.now() - start.t;
      start = null;
      if (dx > 70 && dy < 50 && dt < 800) edgeSwipeBack();
    }, { passive: true });
    document.addEventListener('pointercancel', () => { start = null; }, { passive: true });
  }

  // ---------- init ----------
  if (IS_GUEST) {
    initGuestAudience();
  } else if (IS_ASSIST) {
    initAssist();
  } else {
    syncFakeStatusBar();
    setInterval(updateFakeStatusClock, 15000);
    window.addEventListener('orientationchange', () => setTimeout(syncFakeStatusBar, 300));
    if (IS_PERFORMER) { buildPresetLists(); bindSettings(); bindChromeAndPages(); bindWall(); bindNumber(); bindFlip(); bindGuest(); bindAi(); bindCharge(); bindTimenow(); bindAiPhone(); bindHome(); bindEdgeSwipeBack(); }
    resize();
    drawMini();
    keepAwake();
    if (IS_PERFORMER) showHome(); // v52：每次開啟一律主畫面（殘留狀態/深連結都不直接進演出頁）
    window.addEventListener('pageshow', e => { if (e.persisted && IS_PERFORMER) showHome(); }); // bfcache 還原也回主畫面
    restoreRelayLocal();
    if (IS_SPECTATOR) initSpectator();
    else if (relayCode) { showSessionUI(); startPolling(); }
    if (IS_PERFORMER && typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission !== 'function') {
      window.addEventListener('devicemotion', onMotion);
    }
  }
  if ('serviceWorker' in navigator) {
    Promise.resolve().then(reg => { try { reg.update(); } catch (e) {} }).catch(() => {});
  }
})();
