// guest.js — 心電感應（觀眾手機參與型）核心（純邏輯，無 DOM，可在 Node 測試）
// 流程：表演者開啟心電感應 → 顯示 QR／短連結 → 觀眾掃碼開 guest 頁（免安裝、免登入）
// → 觀眾在自己手機搜尋或塗鴉 → 內容即時 relay 回表演者手機（直接顯示）→ 表演者揭曉。
// 連線沿用既有 relay 6 位英數房間碼；房間短時效（15 分鐘）、一次一場、結束清除。
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.GuestCore = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const EXPERIENCES = ['search', 'draw', 'photo', 'trending', 'album', 'memory', 'stopwatch', 'locktime', 'group', 'mail', 'think'];
  const REVEAL_MODES = ['oral', 'page']; // oral：表演者口頭說出；page：預言出現在觀眾頁面
  const SESSION_TTL_MS = 15 * 60 * 1000;
  const WORD_LIMIT = 60;
  const PROPHECY_LIMIT = 160;

  function normalizeCode(code) {
    const s = String(code == null ? '' : code).toUpperCase().replace(/[^0-9A-Z]/g, '');
    return /^[0-9A-Z]{6}$/.test(s) ? s : null;
  }

  function buildGuestLink(origin, code) {
    const c = normalizeCode(code);
    if (!c) return null;
    const base = String(origin || '').replace(/\/+$/, '');
    return base + '/?guest=' + c;
  }

  function parseGuestParam(search) {
    try {
      const p = new URLSearchParams(String(search || ''));
      return normalizeCode(p.get('guest'));
    } catch (e) { return null; }
  }

  function sanitizeWord(word) {
    const w = String(word == null ? '' : word).replace(/\s+/g, ' ').trim().slice(0, WORD_LIMIT);
    return w || null;
  }

  function sanitizeProphecy(input) {
    if (!input || typeof input !== 'object') return null;
    const text = String(input.text || '').replace(/\s+/g, ' ').trim().slice(0, PROPHECY_LIMIT);
    let image = String(input.image || '').trim().slice(0, 500);
    if (image && !/^https:\/\//i.test(image)) image = '';
    if (!text && !image) return null;
    return { text, image };
  }


  // email 預言（英杰郵件預言）：款式、時鐘答案解析、寄信範本（純邏輯，圖片由表演者手機 canvas 繪製）
  const MAIL_STYLES = ['clock', 'selfie', 'box'];
  function normalizeMailStyle(v) { return v === 'custom' ? 'box' : MAIL_STYLES.includes(v) ? v : 'clock'; } // 自訂圖移除，舊存檔遷移預言箱
  // 時鐘款答案：接受 7:42、07：42、7點42分、7點42、下午3點05分
  function parseClockAnswer(v) {
    const s = String(v == null ? '' : v).trim();
    let m = /^(\d{1,2})\s*[:：]\s*(\d{1,2})$/.exec(s)
      || /^(?:上午|下午|晚上|早上)?\s*(\d{1,2})\s*點\s*(\d{1,2})?\s*分?$/.exec(s);
    if (!m) return null;
    let h = Number(m[1]), min = m[2] == null ? 0 : Number(m[2]);
    if (/下午|晚上/.test(s) && h < 12) h += 12;
    if (h < 0 || h > 23 || min < 0 || min > 59) return null;
    return { h, m: min, text: h + ':' + String(min).padStart(2, '0') };
  }
  // 個人化代入（PES $Spectator 概念）：範本中的 $Spectator 換成觀眾姓名
  function personalizeMail(text, name) {
    return String(text || '').split('$Spectator').join(String(name || '').trim() || '朋友');
  }
  const MAIL_DEFAULT_SUBJECT = '預言（不要提前點開）';
  const MAIL_DEFAULT_BODY = '$Spectator 您好：\n\n這是預先準備的魔術預言。\n\n在魔術表演結束前，請務必保持密封，切勿提前開啟。';
  function mailTemplate(link, settings) {
    const url = String(link || '').trim();
    const s = sanitizeMailSettings(settings);
    return { subject: s.subject, body: s.body + '\n\n' + url };
  }
  // 自動寄信設定正規化（與 worker sanitizeMailSettings 同步）
  function sanitizeMailSettings(v) {
    const o = (v && typeof v === 'object') ? v : {};
    const re = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    const senderName = String(o.senderName || '').replace(/\s+/g, ' ').trim().slice(0, 60) || 'Nick';
    const senderEmail = String(o.senderEmail || '').trim().toLowerCase().slice(0, 120);
    const replyTo = String(o.replyTo || '').trim().toLowerCase().slice(0, 120);
    const subject = String(o.subject || '').replace(/\s+/g, ' ').trim().slice(0, 120) || MAIL_DEFAULT_SUBJECT;
    const body = String(o.body || '').replace(/\r\n?/g, '\n').trim().slice(0, 2000) || MAIL_DEFAULT_BODY;
    return {
      senderName,
      senderEmail: re.test(senderEmail) ? senderEmail : '',
      replyTo: re.test(replyTo) ? replyTo : '',
      subject, body,
    };
  }

  function normalizeExperience(v) { if (v === 'waiting') return 'waiting'; if (v === 'search') return 'waiting'; return EXPERIENCES.includes(v) ? v : 'waiting'; }
  function normalizeRevealMode(v) { return REVEAL_MODES.includes(v) ? v : 'oral'; }

  function isExpired(expiresAt, now) {
    if (!expiresAt) return false;
    return Number(now == null ? Date.now() : now) > Number(expiresAt);
  }

  function isConnected(seenAt, now, windowMs) {
    if (!seenAt) return false;
    return Number(now == null ? Date.now() : now) - Number(seenAt) <= (windowMs || 20000);
  }

  // 搜尋體驗：依觀眾輸入詞生成 Google 式搜尋結果（口頭揭曉模式用；頁面揭曉模式在結果上方顯示 AI 摘要式預言）
  function fakeResults(word) {
    const w = sanitizeWord(word) || '搜尋';
    const seed = w.split('').reduce((a, c) => a + c.charCodeAt(0) * 137, 0);
    const count = 860000 + (seed % 4200000);
    const secs = (0.24 + (seed % 55) / 100).toFixed(2);
    const enc = encodeURIComponent(w);
    const pool = [
      { siteName: '維基百科', site: 'zh.wikipedia.org', url: 'zh.wikipedia.org › wiki › ' + w, favicon: 'W', color: '#202124', title: w + ' - 維基百科，自由的百科全書', desc: '「' + w + '」的定義、歷史背景與相關條目整理，包含常見用法與延伸閱讀連結。' },
      { siteName: 'YouTube', site: 'youtube.com', url: 'www.youtube.com › results', favicon: '▶', color: '#ff0000', title: w + ' 相關影片 - 熱門內容與完整介紹', desc: '觀看與「' + w + '」相關的熱門影片、實測分享與完整教學，附上網友留言與推薦播放清單。' },
      { siteName: 'Yahoo奇摩新聞', site: 'tw.news.yahoo.com', url: 'tw.news.yahoo.com › ' + enc, favicon: 'Y!', color: '#6001d2', title: w + ' 最新消息｜即時報導與重點整理', desc: '整理「' + w + '」的最新發展與各方說法，包含時間軸、關鍵數字與後續影響分析。', date: '3 小時前' },
      { siteName: '痞客邦', site: 'pixnet.net', url: 'www.pixnet.net › blog › ' + enc, favicon: 'P', color: '#3a6ea5', title: w + ' 懶人包：一次看懂重點、價格與注意事項', desc: '部落客實測分享「' + w + '」的完整心得，比較不同選擇的優缺點，附上常見問題解答。' },
      { siteName: 'Mobile01', site: 'mobile01.com', url: 'www.mobile01.com › topicdetail', favicon: 'M', color: '#f26522', title: '大家都在討論：' + w + ' 怎麼選？經驗分享', desc: '網友分享「' + w + '」的實際使用經驗與比較心得，討論串附上照片、價格與購買建議。' },
      { siteName: 'Google 地圖', site: 'google.com', url: 'www.google.com › maps › search › ' + enc, favicon: 'G', color: '#34a853', title: w + ' 附近地點、評價與營業時間', desc: '查看與「' + w + '」相關的地點資訊、使用者評價、照片與路線規劃。' },
      { siteName: 'ETtoday新聞雲', site: 'ettoday.net', url: 'www.ettoday.net › news', favicon: 'E', color: '#e60012', title: w + ' 話題延燒 網友熱議關鍵原因', desc: '「' + w + '」成為近日熱門話題，整理事件來龍去脈與網友反應，持續更新中。', date: '5 小時前' }
    ];
    const start = seed % 3;
    const ordered = pool.slice(start).concat(pool.slice(0, start));
    return {
      query: w,
      countText: '約 ' + count.toLocaleString('en-US') + ' 項結果 （' + secs + ' 秒）',
      results: ordered.slice(0, 4),
      more: ordered.slice(4),
      alsoAsk: [
        { q: w + ' 是什麼？', a: '「' + w + '」一般指的是與此主題相關的內容與服務，常見資訊包含定義、用途與取得方式，詳細說明可參考下方條目整理。' },
        { q: w + ' 有什麼要注意的？', a: '查詢「' + w + '」時，建議先確認來源與時間，比較不同網站的說法，並留意價格、評價與最新公告。' },
        { q: w + ' 哪裡找得到？', a: '可透過上方地圖與相關網站查詢「' + w + '」的位置與聯絡方式，部分資訊會依地區與營業時間有所不同。' }
      ],
      related: [w + ' 推薦', w + ' 價格', w + ' 附近', w + ' 怎麼選', w + ' 評價', w + ' 最新消息']
    };
  }

  const TRENDING = ['今日天氣', '夜市美食推薦', '捷運路線圖', '電影時刻表', '咖啡廳推薦', '旅遊景點'];

  // 電影讀心（清單 force，2026-12-23 由熱搜預言改版）：觀眾在仿電影聲量榜任選一部，
  // 預言模板 {詞} 換成他點的片名。內建 50 部當下熱門電影資料（英文片名/年份/評分/片長/
  // 上映週數/級別/類型/簡介/封面色相），觀眾端渲染時以片名對照帶入；使用者改的片名不在
  // 內建資料裡時簡介留空、封面用預設漸層，不壞版。封面為設計圖塊，不用海報原圖。
  const TRENDING_MIN = 4;
  const TRENDING_LIMIT = 50;
  // [片名, 英文片名, 年份, 評分, 片長, 上映週數, 級別, 類型, 簡介, 封面色相]
  const MOVIES = [
    ["復仇者聯盟：末日崛起", "AVENGERS: DOOMSDAY", 2026, 8.9, "2小時30分", 1, "保護級", "動作・冒險・科幻", "英雄集結對抗末日級強敵", 150],
    ["沙丘：第三部", "Dune: Part Three", 2026, 9.3, "2小時30分", 1, "保護級", "動作・科幻・冒險", "沙漠星球的權力與宿命終局", 32],
    ["陽光女子合唱團", "Sunshine Women's Choir", 2026, 9.1, "2小時10分", 6, "普遍級", "劇情・音樂", "女子合唱團唱出人生第二春", 45],
    ["蜘蛛人：重生日", "Spider-Man: Brand New Day", 2026, 8.8, "2小時25分", 5, "保護級", "動作・冒險・科幻", "彼得帕克重啟人生再戰紐約", 0],
    ["阿凡達：火與燼", "Avatar: Fire and Ash", 2025, 8.7, "3小時15分", 3, "保護級", "科幻・冒險・動作", "納美人迎戰火焰部族入侵", 18],
    ["奧德賽", "The Odyssey", 2026, 9.0, "2小時50分", 4, "保護級", "史詩・冒險・劇情", "英雄十年漂泊返鄉之路", 210],
    ["超級瑪利歐銀河電影版", "The Super Mario Galaxy Movie", 2026, 8.6, "1小時40分", 7, "普遍級", "動畫・冒險・喜劇", "瑪利歐躍上銀河展開大冒險", 355],
    ["狸想世界", "Hoppers", 2026, 8.5, "1小時45分", 4, "普遍級", "動畫・喜劇・冒險", "女孩變身河狸守護森林家園", 120],
    ["玩具總動員5", "Toy Story 5", 2026, 8.9, "1小時45分", 6, "普遍級", "動畫・喜劇・家庭", "玩具們對抗3C時代新挑戰", 200],
    ["穿著Prada的惡魔2", "The Devil Wears Prada 2", 2026, 8.4, "1小時55分", 5, "普遍級", "喜劇・劇情", "時尚女王與小助理再交鋒", 320],
    ["屍速禁區", "Zombie Forbidden Zone", 2026, 8.2, "2小時05分", 3, "輔導級", "恐怖・動作・驚悚", "封鎖區內求生逃出活屍圍城", 90],
    ["名偵探柯南 高速公路的墮天使", "Detective Conan: The Fallen Angel of the Highway", 2026, 8.8, "1小時50分", 4, "普遍級", "動畫・推理・動作", "柯南追查高速公路連環謎案", 220],
    ["劇場版 吉伊卡哇 人魚島的秘密", "Chiikawa: The Secret of Mermaid Island", 2026, 9.2, "1小時35分", 3, "普遍級", "動畫・冒險・家庭", "吉伊卡哇登上人魚島探險", 190],
    ["極限返航", "Project Hail Mary", 2026, 9.0, "2小時35分", 5, "保護級", "科幻・劇情・冒險", "太空人獨自拯救瀕危地球", 240],
    ["哥吉拉-0.0", "Godzilla Minus Zero", 2026, 8.9, "2小時05分", 2, "保護級", "科幻・災難・劇情", "哥吉拉再度踏碎戰後日本", 160],
    ["冠軍之路", "Road to the Championship", 2026, 9.4, "2小時15分", 8, "普遍級", "紀錄・運動・劇情", "台灣棒球隊奪冠熱血紀錄", 130],
    ["網紅老爸", "Influencer Dad", 2026, 8.1, "1小時50分", 3, "普遍級", "喜劇・家庭・劇情", "老爸當網紅全家鬧翻天", 28],
    ["雙囍", "Double Happiness", 2026, 8.6, "2小時00分", 4, "普遍級", "喜劇・愛情・劇情", "兩場婚禮撞期笑淚交織", 340],
    ["粽邪4：坤蒂拉娜", "The Rope Curse 4", 2026, 7.9, "1小時55分", 2, "輔導級", "恐怖・驚悚", "泰國邪靈跨海來台作祟", 270],
    ["功夫", "Kung Fu", 2026, 8.3, "2小時10分", 4, "保護級", "動作・喜劇・奇幻", "少年拜師學藝行俠江湖", 15],
    ["高寮大劫", "The Kaoliao Heist", 2026, 8.0, "2小時00分", 3, "輔導級", "犯罪・動作・劇情", "小鎮劫案牽出人性抉擇", 50],
    ["星際大戰：曼達洛人與古古", "The Mandalorian and Grogu", 2026, 8.7, "2小時10分", 6, "保護級", "科幻・冒險・動作", "賞金獵人帶著古古闖銀河", 175],
    ["飢餓遊戲：黎明收割", "The Hunger Games: Sunrise on the Reaping", 2026, 8.5, "2小時20分", 4, "輔導級", "動作・劇情・科幻", "黑密契年輕時的殘酷遊戲", 25],
    ["動物方城市2", "Zootopia 2", 2025, 9.0, "1小時48分", 6, "普遍級", "動畫・喜劇・冒險", "茱蒂與尼克再破大案", 205],
    ["鬼滅之刃：無限城篇", "Demon Slayer: Infinity Castle", 2025, 9.3, "2小時35分", 10, "輔導級", "動畫・動作・奇幻", "鬼殺隊決戰無限城", 350],
    ["哪吒之魔童鬧海", "Ne Zha 2", 2025, 9.1, "2小時24分", 12, "普遍級", "動畫・奇幻・動作", "哪吒鬧海逆天改命", 8],
    ["F1電影", "F1: The Movie", 2025, 9.2, "2小時35分", 14, "保護級", "運動・劇情・動作", "老將車手重返賽道拚冠軍", 215],
    ["超人", "Superman", 2025, 8.4, "2小時09分", 11, "保護級", "動作・科幻・冒險", "超人守護大都會新篇章", 225],
    ["侏羅紀世界：重生", "Jurassic World Rebirth", 2025, 8.1, "2小時14分", 12, "保護級", "動作・冒險・科幻", "恐龍島嶼絕密任務再啟", 140],
    ["不可能的任務：最終清算", "Mission: Impossible – The Final Reckoning", 2025, 8.8, "2小時49分", 13, "保護級", "動作・諜報・冒險", "伊森韓特最終不可能任務", 230],
    ["麥塊電影", "A Minecraft Movie", 2025, 8.3, "1小時41分", 15, "普遍級", "冒險・喜劇・奇幻", "真人闖入方塊世界大冒險", 110],
    ["星際寶貝：史迪奇", "Lilo & Stitch", 2025, 8.6, "1小時48分", 14, "普遍級", "家庭・喜劇・科幻", "史迪奇與莉蘿的夏威夷日常", 195],
    ["馴龍高手", "How to Train Your Dragon", 2025, 8.9, "2小時05分", 13, "普遍級", "冒險・奇幻・動作", "少年與夜煞飛龍真人冒險", 185],
    ["驚奇4超人：第一步", "The Fantastic Four: First Steps", 2025, 8.2, "1小時55分", 11, "保護級", "科幻・冒險・動作", "第一家庭迎戰行星吞噬者", 245],
    ["魔法壞女巫：第二部", "Wicked: For Good", 2025, 8.7, "2小時18分", 5, "普遍級", "奇幻・歌舞・劇情", "女巫友情與命運的最終章", 145],
    ["罪人", "Sinners", 2025, 8.9, "2小時17分", 16, "輔導級", "恐怖・劇情・驚悚", "雙胞胎兄弟對抗吸血鬼之夜", 285],
    ["96分鐘", "96 Minutes", 2025, 8.5, "1小時58分", 9, "輔導級", "動作・災難・劇情", "高鐵炸彈倒數96分鐘", 35],
    ["大濛", "A Foggy Tale", 2025, 9.2, "2小時14分", 7, "普遍級", "劇情・歷史", "白色恐怖年代的兄妹情", 40],
    ["左撇子女孩", "Left-Handed Girl", 2025, 8.8, "1小時48分", 6, "普遍級", "劇情・家庭", "夜市攤販母女的生活奮鬥", 55],
    ["劇場版 鏈鋸人：蕾潔篇", "Chainsaw Man – The Movie: Reze Arc", 2025, 9.0, "1小時40分", 8, "輔導級", "動畫・動作・愛情", "淀治與蕾潔的爆炸初戀", 330],
    ["泥娃娃", "Mud Doll", 2025, 7.8, "1小時52分", 6, "輔導級", "恐怖・驚悚", "泥娃娃詛咒纏上幸福家庭", 75],
    ["進行曲", "Marching Boys", 2025, 8.6, "2小時02分", 10, "普遍級", "劇情・青春・音樂", "高中樂儀隊的熱血青春", 95],
    ["哆啦A夢：大雄的繪畫世界物語", "Doraemon: Nobita's Art World Tales", 2025, 8.7, "1小時45分", 12, "普遍級", "動畫・冒險・家庭", "哆啦A夢走進繪畫世界", 202],
    ["封神第二部：戰火西岐", "Creation of the Gods II", 2025, 8.0, "2小時25分", 15, "保護級", "奇幻・動作・史詩", "西岐保衛戰神魔大對決", 20],
    ["唐探1900", "Detective Chinatown 1900", 2025, 8.4, "2小時16分", 16, "保護級", "喜劇・推理・動作", "唐人街神探1900年奇案", 42],
    ["捕風追影", "The Shadow's Edge", 2025, 8.6, "2小時21分", 9, "保護級", "動作・犯罪・劇情", "退休追蹤專家再出江湖", 255],
    ["看不見的國家", "Invisible Nation", 2025, 9.3, "1小時25分", 11, "普遍級", "紀錄・政治", "台灣民主之路的紀錄片", 155],
    ["女孩", "Girl", 2025, 8.5, "2小時05分", 5, "保護級", "劇情・家庭", "母女三代的成長故事", 310],
    ["一戰再戰", "One Battle After Another", 2025, 8.9, "2小時42分", 8, "輔導級", "動作・劇情・犯罪", "革命老將父女亡命追逐", 65],
    ["國寶", "Kokuho", 2025, 9.4, "2小時54分", 7, "普遍級", "劇情・藝術", "歌舞伎藝者一生的極致追求", 300]
  ];
  const MOVIE_BY_TITLE = {};
  MOVIES.forEach(m => {
    MOVIE_BY_TITLE[m[0]] = { title: m[0], en: m[1], year: m[2], rating: m[3], runtime: m[4], weeks: m[5], cert: m[6], genres: m[7], synopsis: m[8], hue: m[9] };
  });
  const DEFAULT_TRENDING = MOVIES.map(m => m[0]);
  const DEFAULT_TRENDING_PROPHECY = '你會選『{詞}』';

  // 清單解析：接受 textarea（一行一個）或陣列；空行過濾、去重、每詞清洗、上限 50
  function parseTrendingList(input) {
    const raw = Array.isArray(input) ? input : String(input == null ? '' : input).split(/\r?\n/);
    const out = [];
    for (const item of raw) {
      const w = sanitizeWord(item);
      if (w && !out.includes(w)) out.push(w);
      if (out.length >= TRENDING_LIMIT) break;
    }
    return out;
  }
  function fillProphecy(template, word) {
    return String(template == null ? '' : template).split('{詞}').join(String(word == null ? '' : word));
  }

  // ===== 想任何東西（2026-12-28）：觀眾在普通清單頁瀏覽，心裡想一個、點進去看，
  // 點選（或停留）即時傳回表演者；表演者靠排名脈衝＋大字答案揭曉，或一鍵預言圖。
  const THINK_CATEGORIES = ['song', 'card', 'name', 'place', 'custom'];
  const THINK_CATEGORY_LABELS = { song: '歌曲', card: '撲克牌', name: '名字', place: '地點', custom: '自訂清單' };
  const THINK_LIMIT = 52;
  const THINK_MIN = 4;
  const DEFAULT_THINK_PROPHECY = '你想的是{詞}';
  const THINK_DEFAULTS = {
    song: ['月亮代表我的心','小幸運','告白氣球','光年之外','演員','說好不哭','起風了','追光者','年少有為','體面','匆匆那年','修煉愛情','江南','童話','十年','愛情轉移','我懷念的','遇見','勇氣','後來','小情歌','突然好想你','溫柔','倔強','晴天','七里香','稻香','夜曲','簡單愛','愛你','看我72變','旅行的意義','小手拉大手','你不知道的事','唯一','背對背擁抱'],
    name: ['小明','小美','阿哲','小安','子瑜','承恩','欣怡','冠宇','雅婷','俊傑','心怡','建宏','淑芬','志豪','怡君','宗翰','佳穎','柏翰','詩涵','家豪','佩珊','明哲','曉雯','育誠','子涵','宇軒','雨桐','浩然','一諾','欣妍','子墨','若曦','天宇','可馨','俊熙','思遠'],
    place: ['台北101','九份','墾丁','阿里山','日月潭','太魯閣','淡水老街','夜市','溫泉','海邊','山上','咖啡廳','圖書館','電影院','公園','市場','車站','機場','學校','辦公室','家裡','便利商店','百貨公司','遊樂園','動物園','水族館','博物館','美術館','體育館','游泳池','健身房','菜市場','郵局','銀行','醫院','機場捷運站'],
  };
  function normalizeThinkCategory(v) { return THINK_CATEGORIES.includes(v) ? v : 'song'; }
  function parseThinkList(input) {
    const raw = Array.isArray(input) ? input : String(input == null ? '' : input).split(/\r?\n/);
    const out = [];
    for (const item of raw) {
      const w = sanitizeWord(item);
      if (w && !out.includes(w)) out.push(w);
      if (out.length >= THINK_LIMIT) break;
    }
    return out;
  }
  function thinkDefaultList(category) {
    const cat = normalizeThinkCategory(category);
    if (cat === 'card') return MNEMONICA.map(c => c.label);
    return (THINK_DEFAULTS[cat] || []).slice();
  }
  function thinkListFor(category, customText) {
    const cat = normalizeThinkCategory(category);
    if (cat === 'custom') return parseThinkList(customText);
    return thinkDefaultList(cat);
  }
  function sanitizeThink(v) {
    if (!v || typeof v !== 'object') return null;
    const category = normalizeThinkCategory(v.category);
    const items = parseThinkList(v.items);
    return { category, items: items.length >= THINK_MIN ? items : thinkDefaultList(category) };
  }
  // 電影榜顯示資料：排名＋內建電影資料（依片名對照）；不在內建資料的片名簡介留空、
  // 封面色相以片名雜湊決定（決定性，同一清單每次一樣，不亂跳）。
  function trendingMeta(list) {
    return parseTrendingList(list).map((word, i) => {
      const seed = word.split('').reduce((a, c) => a + c.charCodeAt(0) * 131, 0);
      const mv = MOVIE_BY_TITLE[word] || null;
      return {
        rank: i + 1, word, hot: i < 3, jitter: seed % 7,
        en: mv ? mv.en : '', year: mv ? mv.year : null,
        rating: mv ? mv.rating : null, runtime: mv ? mv.runtime : '',
        weeks: mv ? mv.weeks : null, cert: mv ? mv.cert : '',
        genres: mv ? mv.genres : '', synopsis: mv ? mv.synopsis : '',
        hue: mv ? mv.hue : (seed % 360)
      };
    });
  }

  // ===== 數字相冊 ACAAN（英杰 PACAAN 機制，2026-12-23）=====
  // 牌疊預排 Mnemonica 牌序（Tamariz 記憶牌序）；觀眾說牌，表演者選牌即換算位置，
  // 伺服器把觀眾數字相冊停下的數字 force 成該位置，觀眾自己數牌命中。不用背牌序。
  const MNEMONICA_CODES = '4C 2H 7D 3C 4H 6D AS 5H 9S 2S QH 3D QC 8H 6S 5S 9H KC 2D JH 3S 8S 6H 10C 5D KD 2C 3H 8D 5C KS JD 8C 10S KH JC 7S 10H AD 4S 7H 4D AC 9C JS QD 7C QS 10D 6C AH 9D'.split(' ');
  const SUIT_ZH = { S: '黑桃', H: '紅心', D: '方塊', C: '梅花' };
  const MNEMONICA = MNEMONICA_CODES.map((code, i) => {
    const suitCode = code.slice(-1);
    const rank = code.slice(0, -1);
    return { position: i + 1, code, suit: SUIT_ZH[suitCode], suitCode, rank, label: SUIT_ZH[suitCode] + rank };
  });
  // 接受「紅心7」「你會選擇紅心7」「7H」「H7」等寫法，回傳 1–52 位置；認不出回 null
  function mnemonicaPosition(input) {
    const s = String(input == null ? '' : input).trim();
    if (!s) return null;
    const zh = /(黑桃|紅心|方塊|梅花)\s*(A|K|Q|J|10|[2-9])/.exec(s);
    if (zh) {
      const hit = MNEMONICA.find(c => c.suit === zh[1] && c.rank === zh[2]);
      return hit ? hit.position : null;
    }
    let code = /^(10|[2-9AJQK])([SHDC])$/i.exec(s);
    if (code) {
      const hit = MNEMONICA.find(c => c.suitCode === code[2].toUpperCase() && c.rank === code[1].toUpperCase());
      return hit ? hit.position : null;
    }
    code = /^([SHDC])(10|[2-9AJQK])$/i.exec(s);
    if (code) {
      const hit = MNEMONICA.find(c => c.suitCode === code[1].toUpperCase() && c.rank === code[2].toUpperCase());
      return hit ? hit.position : null;
    }
    return null;
  }
  function mnemonicaCardAt(position) {
    const n = Number(position);
    return Number.isInteger(n) && n >= 1 && n <= 52 ? MNEMONICA[n - 1] : null;
  }
  // 數字相冊圖塊：1–52 決定性洗牌（同 seed 同排列，滑動過程數字隨機排列不穿幫）
  function albumTiles(seed) {
    let s = (Number(seed) || 1) >>> 0;
    const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
    const out = Array.from({ length: 52 }, (_, i) => i + 1);
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      const t = out[i]; out[i] = out[j]; out[j] = t;
    }
    return out;
  }
  // 停下 force：已推送目標（1–52）→ 必停目標；沒推送 → 隨機數字（不穿幫）
  function albumStopNumber(target, rng) {
    const t = Number(target);
    if (Number.isInteger(t) && t >= 1 && t <= 52) return t;
    const r = typeof rng === 'function' ? rng() : Math.random();
    return 1 + Math.floor(Math.min(0.999999, Math.max(0, r)) * 52);
  }

  // ===== 多人 PIN 群體流程（Numerator 機制，2026-12-23）=====
  // 9 的數字根 force：觀眾用真計算機連乘單一數字五六次、數字加總到個位，幾乎必為 9。
  // 表演者端只做引導話術＋揭曉；觀眾不用加入、不用連線。
  const PIN_MIN_PEOPLE = 2;
  const PIN_MAX_PEOPLE = 6;
  function normalizePinPeople(v) {
    const n = Math.round(Number(v) || 4);
    return Math.max(PIN_MIN_PEOPLE, Math.min(PIN_MAX_PEOPLE, n));
  }
  // PIN 產生：3–6 人版位數＝人數、恰含一個 9（位置隨機），其餘煙霧彈 0–8；
  // 兩人版停在兩位數：18＋假兩位數（非 18/27），沒人舉手時把假數改 27 必中（rescue）。
  function generatePin(people, rng) {
    const n = normalizePinPeople(people);
    const rand = typeof rng === 'function' ? rng : Math.random;
    const pick = max => Math.floor(Math.min(0.999999, Math.max(0, rand())) * max);
    if (n === 2) {
      let fake = 10 + pick(90);
      while (fake === 18 || fake === 27) fake = 10 + pick(90);
      return { people: 2, mode: 'pair', pin: '18' + fake, pairs: ['18', String(fake)], nineIndex: -1, rescuePin: '1827' };
    }
    const nineIndex = pick(n);
    const digits = [];
    for (let i = 0; i < n; i++) digits.push(i === nineIndex ? '9' : String(pick(9)));
    return { people: n, mode: 'single', pin: digits.join(''), digits, nineIndex, rescuePin: null };
  }
  // 偏移法：公開請每人把自己的 9 調整（減1/減3/變1/不變…），表演者真知道完整 PIN 順序，
  // 拆掉「大家都 9」交談穿幫。指令不重複、順序隨機；結果依觀眾順序排。
  const PIN_OFFSET_OPS = [
    { id: 'minus1', label: '減 1', say: '你把你的數字減 1', result: 8 },
    { id: 'minus3', label: '減 3', say: '你把你的數字減 3', result: 6 },
    { id: 'flip1', label: '變 1', say: '你到光譜的另一端，變成 1', result: 1 },
    { id: 'keep', label: '不變', say: '你什麼都不用做，保持原樣', result: 9 },
    { id: 'minus2', label: '減 2', say: '你把你的數字減 2', result: 7 },
    { id: 'minus4', label: '減 4', say: '你把你的數字減 4', result: 5 }
  ];
  function generatePinOffsets(people, rng) {
    const n = normalizePinPeople(people);
    const rand = typeof rng === 'function' ? rng : Math.random;
    const ops = PIN_OFFSET_OPS.slice();
    for (let i = ops.length - 1; i > 0; i--) {
      const j = Math.floor(Math.min(0.999999, Math.max(0, rand())) * (i + 1));
      const t = ops[i]; ops[i] = ops[j]; ops[j] = t;
    }
    const chosen = ops.slice(0, n);
    return { people: n, ops: chosen, pin: chosen.map(o => String(o.result)).join('') };
  }
  // 差額法：觀眾停在數字和、選一個數字記住、唸出其他數字（重複也唸）；
  // 唸出總和與最近 9 倍數之差＝他記住的數字。接受陣列或字串（逐字數字）。
  function deficitAnswer(spoken) {
    const digits = Array.isArray(spoken)
      ? spoken.map(d => Number(d)).filter(d => Number.isInteger(d) && d >= 0 && d <= 9)
      : String(spoken == null ? '' : spoken).split('').filter(c => /[0-9]/.test(c)).map(Number);
    if (!digits.length) return null;
    const sum = digits.reduce((a, d) => a + d, 0);
    const diff = (9 - (sum % 9)) % 9;
    return diff === 0 ? 9 : diff;
  }

  // ===== 記憶竄改 ESP 分眾雙狀態（Queen Amy 機制）=====
  // 目標觀眾看 4 個符號、其他人看 5 個；揭曉「你少了一個」記憶互相打架。
  const ESP_SYMBOLS = [
    { id: 'circle', glyph: '○', name: '圓形' },
    { id: 'cross', glyph: '＋', name: '十字' },
    { id: 'waves', glyph: '〰', name: '波浪' },
    { id: 'square', glyph: '□', name: '方形' },
    { id: 'star', glyph: '★', name: '星形' }
  ];
  const ESP_MISSING = ESP_SYMBOLS[4]; // 目標觀眾少看的星形
  function memorySymbols(isTarget, revealed) {
    if (isTarget && !revealed) return ESP_SYMBOLS.slice(0, 4);
    return ESP_SYMBOLS.slice();
  }

  // ===== 秒表毫秒 force（TimeTravel 機制）=====
  // 觀眾按停後不跳秒：繼續自然遞增到毫秒尾數（百分秒）等於目標才凍結，最多等不到 1 秒。
  function normalizeStopwatchTarget(v) {
    const n = Math.round(Number(v));
    return Number.isInteger(n) && n >= 0 && n <= 99 ? n : null;
  }
  function stopwatchFreeze(elapsedMs, target) {
    const t = normalizeStopwatchTarget(target);
    const e = Math.max(0, Math.round(Number(elapsedMs) || 0));
    if (t == null) return { delayMs: 0, displayMs: e, tail: Math.floor(e / 10) % 100 };
    const centis = Math.floor(e / 10) % 100;
    const diff = (t - centis + 100) % 100;
    const delayMs = diff * 10;
    return { delayMs, displayMs: e + delayMs, tail: t };
  }
  function formatStopwatch(ms) {
    const total = Math.max(0, Math.round(Number(ms) || 0));
    const m = Math.floor(total / 60000);
    const sec = Math.floor(total / 1000) % 60;
    const cs = Math.floor(total / 10) % 100;
    return String(m).padStart(2, '0') + ':' + String(sec).padStart(2, '0') + '.' + String(cs).padStart(2, '0');
  }

  // ===== 假鎖定畫面時間（Timeline 機制）=====
  function normalizeLockOffset(v) {
    const n = Math.round(Number(v));
    return Number.isInteger(n) && n >= 1 && n <= 10 ? n : null;
  }
  // step = 已跳回的分鐘數（0..offset）；顯示時間 = 真實時間 - (offset-step) 分鐘
  function lockDisplayDate(nowMs, offsetMin, step) {
    const off = normalizeLockOffset(offsetMin) || 0;
    const st = Math.max(0, Math.min(off, Math.round(Number(step) || 0)));
    return new Date((Number(nowMs) || Date.now()) - (off - st) * 60000);
  }
  function formatLockTime(d) {
    return d.getHours() + ':' + String(d.getMinutes()).padStart(2, '0');
  }
  function formatLockDate(d) {
    const wk = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'][d.getDay()];
    return (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + wk;
  }

  // ===== One Ahead 團體預言（Barry 機制）=====
  // 預言在每人選牌之前封存：P1=強迫牌（給第三位）、P2=第一位答案、P3=第二位答案；
  // 揭曉重新分配 P2→一、P3→二、P1→三，每個預言都對上「寫的時候還沒選」的牌。
  const GROUP_FORCE_DEFAULT = '紅心K';
  function groupProphecyFor(answers, forceCard) {
    const a = Array.isArray(answers) ? answers : [];
    return [
      { audience: 1, prophecy: a[1] != null ? a[0] : null, sealedBefore: 2 },
      { audience: 2, prophecy: a[2] != null ? a[1] : null, sealedBefore: 3 },
      { audience: 3, prophecy: forceCard || GROUP_FORCE_DEFAULT, sealedBefore: 1 }
    ];
  }
  // 第三位牌格：11 張數字牌＋1 張強迫人頭牌（底部三分之一只有一張人頭牌的 App 版）
  function groupThirdGrid(forceCard, seed) {
    const force = forceCard || GROUP_FORCE_DEFAULT;
    const suits = ['黑桃', '紅心', '方塊', '梅花'];
    const ranks = ['2', '3', '4', '5', '6', '7', '8', '9', '10'];
    let s = (Number(seed) || 7) >>> 0;
    const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
    const pool = [];
    suits.forEach(su => ranks.forEach(r => { const c = su + r; if (c !== force) pool.push(c); }));
    const grid = [];
    while (grid.length < 11 && pool.length) grid.push(pool.splice(Math.floor(rnd() * pool.length), 1)[0]);
    grid.splice(Math.floor(rnd() * (grid.length + 1)), 0, force);
    return grid;
  }
  function groupFirstGrid(seed) {
    const suits = ['黑桃', '紅心', '方塊', '梅花'];
    const ranks = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
    let s = (Number(seed) || 11) >>> 0;
    const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
    const pool = [];
    suits.forEach(su => ranks.forEach(r => pool.push(su + r)));
    const grid = [];
    while (grid.length < 12) grid.push(pool.splice(Math.floor(rnd() * pool.length), 1)[0]);
    return grid;
  }

  // 表演者端 session 狀態機：idle → waiting（等觀眾）→ connected → received（收到內容）→ ended
  function createPerformerSession(opts) {
    opts = opts || {};
    return {
      code: normalizeCode(opts.code),
      experience: normalizeExperience(opts.experience),
      revealMode: normalizeRevealMode(opts.revealMode),
      prophecy: sanitizeProphecy(opts.prophecy),
      phase: 'idle', // idle | waiting | connected | received | ended
      guestSeenAt: null,
      receivedWord: null,
      receivedRank: null,
      receivedSeq: 0,
      drawSeq: 0,
      expiresAt: null,

      start(code, now) {
        this.code = normalizeCode(code);
        this.phase = 'waiting';
        this.guestSeenAt = null;
        this.receivedWord = null;
        this.receivedRank = null;
        this.receivedSeq = 0;
        this.drawSeq = 0;
        this.expiresAt = Number(now == null ? Date.now() : now) + SESSION_TTL_MS;
        return { ok: !!this.code, code: this.code, expiresAt: this.expiresAt };
      },
      guestJoined(now) {
        this.guestSeenAt = Number(now == null ? Date.now() : now);
        if (this.phase === 'waiting') this.phase = 'connected';
        return this.phase;
      },
      receiveSearch(word, seq, now, rank) {
        const w = sanitizeWord(word);
        if (!w) return { ok: false, reason: 'bad-word' };
        if (seq != null && Number(seq) <= this.receivedSeq) return { ok: false, reason: 'stale' };
        this.receivedWord = w;
        const rk = Number(rank);
        this.receivedRank = Number.isInteger(rk) && rk >= 1 && rk <= 52 ? rk : null;
        if (seq != null) this.receivedSeq = Number(seq);
        this.guestSeenAt = Number(now == null ? Date.now() : now);
        this.phase = 'received';
        return { ok: true, word: w };
      },
      receiveDraw(seq, now) {
        if (seq != null && Number(seq) <= this.drawSeq) return { ok: false, reason: 'stale' };
        if (seq != null) this.drawSeq = Number(seq);
        this.guestSeenAt = Number(now == null ? Date.now() : now);
        if (this.phase === 'waiting' || this.phase === 'connected') this.phase = 'received';
        return { ok: true };
      },
      setExperience(v) { this.experience = normalizeExperience(v); return this.experience; },
      setRevealMode(v) { this.revealMode = normalizeRevealMode(v); return this.revealMode; },
      setProphecy(p) { this.prophecy = sanitizeProphecy(p); return this.prophecy; },
      end() {
        this.phase = 'ended';
        this.receivedWord = null;
        this.receivedRank = null;
        this.guestSeenAt = null;
        this.expiresAt = null;
        return { ok: true };
      },
      status() {
        return 'guest-' + this.phase;
      }
    };
  }

  // 觀眾端狀態判定：依 pull 結果決定顯示（錯誤碼/過期/已結束 → 錯誤頁；否則體驗頁）
  function guestViewState(pull, now) {
    if (!pull) return { view: 'connecting' };
    if (pull.ok === false) {
      if (pull.error === 'no-session') return { view: 'error', reason: 'bad-code' };
      if (pull.error === 'guest-expired') return { view: 'error', reason: 'expired' };
      return { view: 'error', reason: pull.error || 'unknown' };
    }
    const g = pull.guest || {};
    if (g.ended) return { view: 'ended' };
    if (isExpired(g.expiresAt, now)) return { view: 'error', reason: 'expired' };
    return {
      view: 'experience',
      experience: normalizeExperience(g.experience),
      revealMode: normalizeRevealMode(g.revealMode),
      prophecy: sanitizeProphecy(g.prophecy),
      prophecySeq: g.prophecySeq || 0,
      trending: parseTrendingList(g.trending),
      think: sanitizeThink(g.think) || { category: 'song', items: thinkDefaultList('song') },
      albumReveal: Number.isInteger(g.albumReveal) && g.albumReveal >= 1 && g.albumReveal <= 52 ? g.albumReveal : null,
      memoryVersion: g.memoryVersion === 'target' ? 'target' : 'others',
      memoryRevealed: g.memoryRevealed === true,
      voiceMode: g.voiceMode === true,
      voiceFrozen: g.voiceFrozen === true,
      lockOffset: normalizeLockOffset(g.lockOffset),
      groupStep: Number.isInteger(g.groupStep) ? g.groupStep : 0,
      groupForce: g.groupForce || null,
      groupRevealed: g.groupRevealed === true,
      groupAnswers: Array.isArray(g.groupAnswers) ? g.groupAnswers.slice() : []
    };
  }

  return {
    EXPERIENCES, REVEAL_MODES, SESSION_TTL_MS, WORD_LIMIT, PROPHECY_LIMIT, TRENDING,
    TRENDING_MIN, TRENDING_LIMIT, MOVIES, MOVIE_BY_TITLE, DEFAULT_TRENDING, DEFAULT_TRENDING_PROPHECY,
    parseTrendingList, fillProphecy, trendingMeta,
    THINK_CATEGORIES, THINK_CATEGORY_LABELS, THINK_LIMIT, THINK_MIN, DEFAULT_THINK_PROPHECY, THINK_DEFAULTS,
    normalizeThinkCategory, parseThinkList, thinkDefaultList, thinkListFor, sanitizeThink,
    MNEMONICA, mnemonicaPosition, mnemonicaCardAt, albumTiles, albumStopNumber,
    PIN_MIN_PEOPLE, PIN_MAX_PEOPLE, PIN_OFFSET_OPS,
    normalizePinPeople, generatePin, generatePinOffsets, deficitAnswer,
    ESP_SYMBOLS, ESP_MISSING, memorySymbols,
    normalizeStopwatchTarget, stopwatchFreeze, formatStopwatch,
    normalizeLockOffset, lockDisplayDate, formatLockTime, formatLockDate,
    GROUP_FORCE_DEFAULT, groupProphecyFor, groupThirdGrid, groupFirstGrid,
    normalizeCode, buildGuestLink, parseGuestParam,
    sanitizeWord, sanitizeProphecy,
    normalizeExperience, normalizeRevealMode,
    MAIL_STYLES, normalizeMailStyle, parseClockAnswer, MAIL_DEFAULT_SUBJECT, MAIL_DEFAULT_BODY, mailTemplate, personalizeMail, sanitizeMailSettings,
    isExpired, isConnected, fakeResults,
    createPerformerSession, guestViewState
  };
});
