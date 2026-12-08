/* 展示の仕組み（Sol8 MAXHUB ひな形 kiosk-core を、USB の file:// でも動く普通のスクリプトにしたもの）
   放置の見張り／管理画面の入口／通信表示／長時間稼働／消灯防止／オフライン／誤操作止め／匿名の回数 */
(function () {
  const CONFIG_KEY = 'chipx.config';
  const STATS_KEY = 'chipx.stats';
  const DEFAULTS = { companyName: '', msgJa: '', msgZh: '', qrUrl: '', idleSeconds: 90, countdownSeconds: 10, lang: 'ja', busy: false, pin: '0000', nightlyReloadHour: 3, camera: true, cameraId: '', camQuality: 'normal' };

  function loadConfig() {
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(CONFIG_KEY) || '{}') || {}; } catch (e) { /* 壊れていたら既定値 */ }
    const cfg = Object.assign({}, DEFAULTS, saved);
    const q = new URLSearchParams(location.search);
    if (q.has('idle')) cfg.idleSeconds = Math.max(2, Number(q.get('idle')) || DEFAULTS.idleSeconds);
    if (q.has('countdown')) cfg.countdownSeconds = Math.max(1, Number(q.get('countdown')) || DEFAULTS.countdownSeconds);
    if (q.has('lang')) cfg.lang = q.get('lang') === 'zh' ? 'zh' : 'ja';
    if (q.has('busy')) cfg.busy = q.get('busy') === '1';
    return cfg;
  }
  function saveConfig(patch) {
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(CONFIG_KEY) || '{}') || {}; } catch (e) { /* 作り直す */ }
    const next = Object.assign({}, DEFAULTS, saved, patch);
    localStorage.setItem(CONFIG_KEY, JSON.stringify(next));
    return next;
  }

  // 匿名の回数（端末の中だけ。個人を特定する情報は持たない）
  function today() { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function readStats() { try { return JSON.parse(localStorage.getItem(STATS_KEY) || '{}') || {}; } catch (e) { return {}; } }
  function track(kind) {
    const s = readStats();
    s.total = s.total || {}; s.days = s.days || {};
    const d = today();
    s.days[d] = s.days[d] || {};
    s.total[kind] = (s.total[kind] || 0) + 1;
    s.days[d][kind] = (s.days[d][kind] || 0) + 1;
    s.since = s.since || new Date().toISOString();
    try { localStorage.setItem(STATS_KEY, JSON.stringify(s)); } catch (e) { /* 容量不足でも展示は止めない */ }
  }
  function clearStats() { localStorage.removeItem(STATS_KEY); }

  // 放置の見張り。isActive() が false（待機画面）の間は数えない
  function createIdleWatch(o) {
    let last = performance.now();
    let warning = false;
    const bump = function () {
      if (warning) return; // 確認を出している間は、決まった時刻に戻す（「つづける」を押したときだけ resume で再開）
      last = performance.now();
    };
    const resume = function () { warning = false; last = performance.now(); o.onResume(); };
    ['pointerdown', 'keydown', 'wheel'].forEach(function (ev) { addEventListener(ev, bump, { passive: true, capture: true }); });
    // 押し続けている間（長押しボタン）は放置と数えない。指を離した合図が来ない場合に備えて 30 秒で打ち切る
    let holdStart = 0;
    addEventListener('pointerdown', function () { holdStart = performance.now(); }, true);
    ['pointerup', 'pointercancel'].forEach(function (ev) { addEventListener(ev, function () { holdStart = 0; if (!warning) last = performance.now(); }, true); });
    const timer = setInterval(function () {
      const holding = holdStart && performance.now() - holdStart < 30000;
      if (!o.isActive() || (holding && !warning)) { last = performance.now(); return; }
      const idle = (performance.now() - last) / 1000;
      if (idle < o.idleSeconds) return;
      const left = Math.ceil(o.idleSeconds + o.countdownSeconds - idle);
      if (left <= 0) { warning = false; last = performance.now(); o.onReset(); return; }
      warning = true;
      o.onWarn(left);
    }, 250);
    return { bump: bump, resume: resume, stop: function () { clearInterval(timer); } };
  }

  // 管理画面の入口：el を windowMs 以内に taps 回押す。Ctrl+Shift+A でも開く
  function adminGesture(el, onOpen, taps, windowMs) {
    taps = taps || 5; windowMs = windowMs || 3000;
    let hits = [];
    el.addEventListener('pointerup', function () {
      const now = performance.now();
      hits = hits.filter(function (t) { return now - t < windowMs; }).concat(now);
      if (hits.length >= taps) { hits = []; onOpen(); }
    });
    addEventListener('keydown', function (e) { if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'a') onOpen(); });
  }

  function watchNetwork(onChange) {
    const fire = function () { onChange(navigator.onLine); };
    addEventListener('online', fire); addEventListener('offline', fire); fire();
  }

  function longRunGuard(o) {
    let errors = 0;
    const onErr = function () { errors++; track('error'); if (errors >= (o.maxErrors || 20) && o.isIdleScreen()) location.reload(); };
    addEventListener('error', onErr); addEventListener('unhandledrejection', onErr);
    const bootDay = new Date().toDateString();
    setInterval(function () {
      const d = new Date();
      if (o.nightlyReloadHour == null) return;
      if (d.getHours() === Number(o.nightlyReloadHour) && d.toDateString() !== bootDay && o.isIdleScreen()) location.reload();
    }, 60000);
  }

  async function keepAwake() {
    try {
      if (!('wakeLock' in navigator)) return;
      let lock = await navigator.wakeLock.request('screen');
      document.addEventListener('visibilitychange', async function () {
        if (document.visibilityState === 'visible' && lock.released) lock = await navigator.wakeLock.request('screen');
      });
    } catch (e) { /* OS の電源設定で対処する（README） */ }
  }

  function registerOffline() {
    if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('./sw.js').catch(function () {});
  }

  function lockGestures() {
    addEventListener('contextmenu', function (e) { e.preventDefault(); });
    addEventListener('gesturestart', function (e) { e.preventDefault(); });
    addEventListener('wheel', function (e) { if (e.ctrlKey) e.preventDefault(); }, { passive: false });
    addEventListener('dblclick', function (e) { e.preventDefault(); });
  }

  window.KIOSK = { DEFAULTS, loadConfig, saveConfig, readStats, track, clearStats, createIdleWatch, adminGesture, watchNetwork, longRunGuard, keepAwake, registerOffline, lockGestures, today };
})();
