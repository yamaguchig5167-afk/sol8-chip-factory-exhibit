/* チップ工場 たんけん — 本体
   流れ：待機 → ホーム →（しごと体験 5つ → 認定カード）／（学年えらび → クイズ → 認定カード）
   画面は go(名前) で描き直す。言葉を切り替えても、遊びの途中の状態（state）はそのまま残る */
(function () {
  const K = window.KIOSK, ART = window.ART;
  const $ = (s, r) => (r || document).querySelector(s);
  const cfg = K.loadConfig();
  const main = $('#main');
  const frame = $('#frame');
  const ARROW = '<svg viewBox="0 0 24 24" aria-hidden="true" class="arrow"><path d="M5 11h10.2l-4.6-4.6L12 5l7 7-7 7-1.4-1.4 4.6-4.6H5z" fill="currentColor"/></svg>';
  const STEPS = ['g1', 'g2', 'g3', 'g4', 'g5'];

  let lang = cfg.lang;
  let current = 'attract';
  let G = null; // しごと体験の状態
  let Q = null; // クイズの状態
  let certKind = 'game'; // いま表示している認定カードの種類（言葉を切り替えても変えない）
  let timers = [];
  const later = (fn, ms) => { const id = setTimeout(fn, ms); timers.push(id); return id; };
  const clearTimers = () => { timers.forEach(clearTimeout); timers = []; };

  const T = () => window.CONTENT[lang];
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const shuffle = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

  // ---------- しごと体験の状態 ----------
  function newGame() {
    const busy = !!cfg.busy;
    const nSpeck = busy ? 6 : 9;
    const specks = [];
    let guard = 0;
    while (specks.length < nSpeck && guard++ < 500) {
      const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * 34;
      const x = 50 + Math.cos(a) * r, y = 50 + Math.sin(a) * r;
      if (specks.every((s) => Math.hypot(s.x - x, s.y - y) > 17)) specks.push({ x, y, gone: false });
    }
    const defects = ['dust', 'cut', 'chip', 'scratch'];
    const chips = busy ? shuffle(['none', 'none'].concat(shuffle(defects).slice(0, 3))) : shuffle(['none', 'none', 'none', 'none'].concat(defects));
    G = { worn: {}, showered: 0, shower: 0, specks, lit: 0, chips, ci: 0, right: 0, wrongAt: -1, camMode: '', camNote: '', lock: false, delivered: {}, lastProd: null, done: false };
  }

  // カメラで本人を映すか（管理画面で切れる。https／localhost のときだけ）
  const useCamera = () => !!(cfg.camera && window.CAMSUIT && CAMSUIT.supported());

  // ---------- 画面の移動 ----------
  function go(name, opts) {
    clearTimers();
    if (name !== 'g1' && window.CAMSUIT) CAMSUIT.stop();
    if (name === 'home' && useCamera()) CAMSUIT.load().catch(() => {});
    closeFact();
    if (G) G.lock = false;
    if (STEPS.includes(name) && !G) newGame();
    if (name === 'quiz' && !Q) startQuiz(1, true);
    if (current === 'attract' && name !== 'attract') K.track('session');
    current = name;
    frame.classList.toggle('attract-on', name === 'attract');
    document.documentElement.dataset.view = name;
    renderChrome();
    const fn = RENDER[name];
    main.innerHTML = '';
    if (fn) fn(opts || {});
    const h = main.querySelector('h1');
    if (h) { h.tabIndex = -1; h.focus({ preventScroll: true }); }
  }

  function renderChrome() {
    const t = T();
    document.documentElement.lang = lang === 'zh' ? 'zh-Hant' : 'ja';
    document.title = t.appTitle;
    $('#brand-name').textContent = t.appTitle;
    $('#lbl-home').textContent = t.dockHome;
    $('#lbl-size').textContent = document.documentElement.dataset.size === 'large' ? t.dockSizeOff : t.dockSize;
    $('#lbl-lang').textContent = t.dockLang;
    $('#btn-lang').setAttribute('lang', lang === 'zh' ? 'ja' : 'zh-Hant');
    $('#exhibitor').textContent = cfg.companyName ? t.attractExhibitor + cfg.companyName : '';
    $('#btn-home').hidden = current === 'home';
    const idx = STEPS.indexOf(current);
    const steps = $('#steps');
    if (idx >= 0) {
      steps.innerHTML = STEPS.map((s, i) => `<span class="dot ${i < idx ? 'done' : i === idx ? 'now' : ''}"></span>`).join('') + `<span class="lbl">${esc(t.stepOf(idx + 1, STEPS.length))}</span>`;
    } else if (current === 'quiz' && Q) {
      steps.innerHTML = Q.items.map((_, i) => `<span class="dot ${i < Q.i ? 'done' : i === Q.i ? 'now' : ''}"></span>`).join('') + `<span class="lbl">${esc(t.qNum(Q.i + 1, Q.items.length))}</span>`;
    } else steps.innerHTML = '';
    $('#idle-t').textContent = t.idleT;
    $('#idle-keep').textContent = t.idleKeep;
    $('#idle-restart').textContent = t.idleRestart;
    $('#net').textContent = t.offline;
  }

  // ---------- わかったこと（各しごとの終わりに重ねて出す） ----------
  function showFact({ kicker, title, body, adult, pic, nextLabel, onNext }) {
    closeFact();
    const t = T();
    const el = document.createElement('div');
    el.className = 'fact'; el.id = 'fact';
    el.setAttribute('role', 'dialog'); el.setAttribute('aria-labelledby', 'fact-h');
    el.innerHTML = `<div class="fact-card">
      <div class="pic">${pic}</div>
      <div>
        ${kicker ? `<p class="kicker">${esc(kicker)}</p>` : ''}
        <h2 id="fact-h">${esc(title)}</h2>
        <p>${esc(body)}</p>
        ${adult ? `<div class="adult"><b>${esc(t.adultLabel)}</b>${esc(adult)}</div>` : ''}
        <div class="actions"><button class="btn" type="button" id="fact-next">${esc(nextLabel || t.next)}${ARROW}</button></div>
      </div></div>`;
    main.querySelectorAll(':scope > .screen').forEach((n) => { n.inert = true; });
    $('#btn-home').inert = true;
    main.appendChild(el);
    // 出た直後の指（連打）で読み飛ばさないよう、少しだけ押せない時間を置く
    const nb = $('#fact-next', el);
    nb.disabled = true;
    later(() => { nb.disabled = false; nb.focus({ preventScroll: true }); }, 700);
    nb.addEventListener('click', () => { closeFact(); onNext(); });
  }
  function closeFact() { const f = $('#fact'); if (f) f.remove(); main.querySelectorAll(':scope > .screen').forEach((n) => { n.inert = false; }); $('#btn-home').inert = false; }

  function head(title, hint) {
    return `<div class="head"><h1>${esc(title)}</h1>${hint ? `<p class="hint">${esc(hint)}</p>` : ''}</div>`;
  }

  // 押し続け（または連打）で 0→1 にたまるボタン
  function chargeButton(btn, { rate = 0.75, tap = 0.2, init = 0, onProgress, onDone }) {
    let v = init, held = false, raf = 0, prev = 0, done = false;
    const fill = $('.fill', btn);
    const set = (nv) => { v = Math.min(1, nv); fill.style.width = (v * 100) + '%'; onProgress && onProgress(v, held); if (v >= 1 && !done) { done = true; held = false; cancelAnimationFrame(raf); btn.disabled = true; onDone(); } };
    const loop = (now) => { if (!held || done) return; set(v + rate * Math.min(0.1, (now - prev) / 1000)); prev = now; raf = requestAnimationFrame(loop); };
    btn.addEventListener('pointerdown', (e) => {
      if (done || !e.isPrimary) return;
      btn.setPointerCapture && btn.setPointerCapture(e.pointerId);
      held = true; prev = performance.now(); set(v + tap); raf = requestAnimationFrame(loop);
    });
    const stop = () => { held = false; cancelAnimationFrame(raf); onProgress && onProgress(v, false); };
    btn.addEventListener('pointerup', stop); btn.addEventListener('pointercancel', stop); btn.addEventListener('lostpointercapture', stop);
    btn.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && !done) { e.preventDefault(); set(v + tap); } });
    fill.style.width = (v * 100) + '%';
    return { get value() { return v; } };
  }

  const RENDER = {};

  // ---------- 待機 ----------
  RENDER.attract = () => {
    const t = T();
    main.innerHTML = `<section class="screen" id="s-attract" aria-label="${esc(t.attractTitle)}">
      <div class="attract-art" aria-hidden="true">
        <div class="w">${ART.wafer({ id: 'aw', circuit: 1, glow: true })}</div>
        <div class="orbit o1">${ART.chip('none', 'ac1')}</div>
        <div class="orbit o2">${ART.product.phone}</div>
      </div>
      <div class="attract-copy">
        <p class="sub">${esc(lang === 'zh' ? '晶片工廠工作體驗' : 'はんどうたい しごと たいけん')}</p>
        <h1 id="attract-t">${esc(t.attractTitle)}</h1>
        <p>${esc(t.attractLead)}</p>
        <button class="btn" id="attract-start" type="button">${esc(t.attractStart)}${ARROW}</button>
        ${cfg.companyName ? `<div class="ex">${esc(t.attractExhibitor + cfg.companyName)}</div>` : ''}
      </div></section>`;
    $('#s-attract').addEventListener('click', () => go('home'));
  };

  // ---------- ホーム ----------
  RENDER.home = () => {
    const t = T();
    main.innerHTML = `<section class="screen" id="s-home">
      <h1>${esc(t.homeTitle)}</h1>
      <div class="tiles">
        <button class="tile" type="button" id="tile-game">
          <span class="pic" aria-hidden="true"><div>${ART.wafer({ id: 'hw', circuit: 1 })}</div><div class="sm">${ART.chip('none', 'hc')}</div></span>
          <span><span class="tt">${esc(t.tileGame)}<span class="go">${ARROW}</span></span><span class="ts">${esc(t.tileGameSub)}</span></span>
        </button>
        <button class="tile" type="button" id="tile-quiz">
          <span class="pic" aria-hidden="true"><div class="sm">${ART.quizArt('light')}</div><div>${ART.quizArt('check')}</div></span>
          <span><span class="tt">${esc(t.tileQuiz)}<span class="go">${ARROW}</span></span><span class="ts">${esc(t.tileQuizSub(cfg.busy ? 2 : 3))}</span></span>
        </button>
      </div></section>`;
    $('#tile-game').addEventListener('click', () => { newGame(); K.track('game_start'); go('g1'); });
    $('#tile-quiz').addEventListener('click', () => { Q = null; go('qlevel'); });
  };

  // ---------- 1 クリーンスーツ ----------
  RENDER.g1 = () => {
    const t = T();
    const parts = ['hood', 'mask', 'gloves', 'boots'];
    const allWorn = parts.every((p) => G.worn[p]);
    main.innerHTML = `<section class="screen" id="s-g1">
      ${head(t.g1Title, allWorn ? t.g1ShowerHint : t.g1Hint)}
      <div class="play">
        <div class="stage"><div class="cam-ask" id="camAsk" hidden><p class="cam-ask-t">${esc(t.camAsk)}</p><p class="cam-ask-n">${esc(t.camNote)}</p><div class="cam-ask-b"><button class="btn" type="button" id="cam-yes">${esc(t.camYes)}</button><button class="btn ghost" type="button" id="cam-no">${esc(t.camNo)}</button></div></div><p class="stage-msg" id="stageMsg" hidden></p><div class="cam-stage" id="camStage" hidden><button class="cam-off" type="button" id="cam-off">${esc(t.camToPic)}</button><div class="wind" id="camWind">${[18, 34, 52, 68, 84].map((y, i) => `<i style="top:${y}%;left:${i % 2 ? 10 : 0}%;width:${50 + i * 6}%;animation-delay:${i * 0.13}s"></i>`).join('')}</div><p class="cam-msg" id="camMsg" aria-live="polite"></p><p class="cam-note">${esc(t.camNote)}</p></div><div class="person" id="person">${ART.person()}<div class="wind" id="wind">${[18, 34, 52, 68, 84].map((y, i) => `<i style="top:${y}%;left:${i % 2 ? 10 : 0}%;width:${50 + i * 6}%;animation-delay:${i * 0.13}s"></i>`).join('')}</div></div></div>
        <div class="panel">
          <div class="parts">${parts.map((p) => `<button class="part-btn" type="button" data-part="${p}" aria-pressed="${!!G.worn[p]}"><span class="ic">${ART.partIcon[p]}</span>${esc(t.g1Parts[p])}</button>`).join('')}</div>
          <button class="charge" type="button" id="shower" ${allWorn ? '' : 'disabled'}><span class="fill"></span><span class="lbl">${esc(t.g1Shower)}</span></button>
        </div>
      </div></section>`;
    const person = $('#person');
    parts.forEach((p) => person.classList.toggle('on-' + p, !!G.worn[p]));
    // カメラ：映れたら本人にスーツを重ねる。だめなら絵の人物のまま
    const camSync = (o) => { if (window.CAMSUIT) CAMSUIT.setState(o); };
    camSync({ worn: G.worn, dust: G.showered ? 0 : 1 - G.shower, wind: 0 });
    // 映す前に「カメラで あそぶ／えで あそぶ」を えらぶ。エアシャワーが すんだら カメラは使わない
    if (G.camNote) { const m = $('#stageMsg'); m.textContent = t.camFailed; m.hidden = false; G.camNote = ''; later(() => { m.hidden = true; }, 4000); }
    if (useCamera() && !G.showered) {
      const stageEl = $('#camStage'), ask = $('#camAsk');
      CAMSUIT.mount(stageEl);
      const showCam = () => {
        if (current !== 'g1' || !document.body.contains(stageEl)) return;
        stageEl.hidden = false; person.hidden = true; ask.hidden = true;
        const tick = () => { $('#camMsg').textContent = !CAMSUIT.on ? t.camLoading : !CAMSUIT.seenRecently && CAMSUIT.waitedLong ? t.camStand : ''; later(tick, 500); };
        tick();
      };
      const startCam = () => {
        showCam();
        if (CAMSUIT.on) return;
        CAMSUIT.setQuality(cfg.camQuality);
        CAMSUIT.start(cfg.cameraId).then((ok) => {
          if (current !== 'g1' || G.camMode !== 'cam' || G.showered || !idleEl.hidden || document.hidden) { CAMSUIT.stop(); return; }
          if (!ok) { camFallback('start'); return; }
          if (CAMSUIT.fellBack) K.track('cam_fallback_device');
          if (!G.camCounted) { G.camCounted = true; K.track('cam_on'); }
        });
      };
      if (G.camMode === 'cam') startCam();
      else if (!G.camMode) {
        ask.hidden = false; person.classList.add('dim');
        $('#cam-yes').addEventListener('click', () => { G.camMode = 'cam'; person.classList.remove('dim'); startCam(); });
        $('#cam-no').addEventListener('click', () => { G.camMode = 'pic'; K.track('cam_declined'); ask.hidden = true; person.classList.remove('dim'); });
      }
      $('#cam-off').addEventListener('click', () => { G.camMode = 'pic'; CAMSUIT.stop(); K.track('cam_declined'); stageEl.hidden = true; person.hidden = false; });
    }
    main.querySelectorAll('.part-btn').forEach((b) => b.addEventListener('click', () => {
      const p = b.dataset.part;
      if (G.worn[p]) return;
      G.worn[p] = true; b.setAttribute('aria-pressed', 'true'); person.classList.add('on-' + p); camSync({ worn: G.worn });
      if (G.camMode === 'cam' && window.CAMSUIT && CAMSUIT.on && parts.every((x) => G.worn[x])) K.track('cam_dressed');
      if (parts.every((x) => G.worn[x])) { $('#shower').disabled = false; $('.hint').textContent = t.g1ShowerHint; }
    }));
    const fact1 = () => { if (window.CAMSUIT) CAMSUIT.stop(); $('#camStage').hidden = true; person.hidden = false; showFact({ kicker: '1 / 5', title: t.g1FactT, body: t.g1Fact, adult: t.g1Adult, pic: `<div style="width:100%;height:100%">${ART.partIcon.hood}</div>`, onNext: () => go('g2') }); };
    if (G.showered) { person.classList.add('blown'); $('#shower').disabled = true; fact1(); return; }
    chargeButton($('#shower'), {
      rate: 0.8, init: G.shower,
      onProgress: (v, held) => { G.shower = v; $('#wind').classList.toggle('on', held || v >= 1); $('#camWind').classList.toggle('on', held || v >= 1); camSync({ dust: 1 - v, wind: held ? 1 : 0 }); },
      onDone: () => {
        G.showered = 1;
        person.classList.add('blown'); camSync({ dust: 0, wind: 0 });
        later(fact1, 1300);
      },
    });
  };

  const idleEl = $('#idle');
  function camFallback(reason) {
    K.track('cam_fail');
    if (!G || current !== 'g1') return;
    G.camMode = 'pic'; G.camNote = reason;
    go('g1', { quiet: true });
  }
  if (window.CAMSUIT) CAMSUIT.onFail = (reason) => camFallback(reason);
  // 画面が かくれたら カメラを止め、もどったら つづきから
  const camShouldRun = () => current === 'g1' && G && G.camMode === 'cam' && !G.showered && !$('#fact');
  document.addEventListener('visibilitychange', () => {
    if (!window.CAMSUIT) return;
    if (document.hidden) CAMSUIT.stop();
    else if (camShouldRun() && idleEl.hidden) go('g1', { quiet: true });
  });

  // ---------- 2 ウエハーを あらう ----------
  RENDER.g2 = () => {
    const t = T();
    const left = () => G.specks.filter((s) => !s.gone).length;
    main.innerHTML = `<section class="screen" id="s-g2">
      ${head(t.g2Title, t.g2Hint)}
      <div class="play">
        <div class="stage"><div class="wafer-big" id="wbig"><div class="ws">${ART.wafer({ id: 'gw', circuit: 0 })}</div>
          ${G.specks.map((s, i) => `<button class="speck ${s.gone ? 'gone' : ''}" type="button" ${s.gone ? 'disabled' : ''} data-i="${i}" style="left:${s.x}%;top:${s.y}%" aria-label="${esc(lang === 'zh' ? '灰塵' : 'ちり')}"><i></i></button>`).join('')}
        </div></div>
        <div class="panel"><div style="width:calc(var(--u) * 160);height:calc(var(--u) * 160)" aria-hidden="true">${ART.quizArt('water')}</div><div class="counter" id="left">${esc(t.g2Left(left()))}</div></div>
      </div></section>`;
    const box = $('#wbig');
    const wipe = (i) => {
      const s = G.specks[i];
      if (!s || s.gone) return;
      s.gone = true;
      const b = box.querySelector(`.speck[data-i="${i}"]`);
      b.classList.add('gone'); b.disabled = true;
      const sp = document.createElement('div'); sp.className = 'sparkle'; sp.style.left = s.x + '%'; sp.style.top = s.y + '%';
      sp.innerHTML = '<svg viewBox="0 0 40 40" aria-hidden="true"><path d="M20 4c-5 8-9 13-9 18a9 9 0 0 0 18 0c0-5-4-10-9-18z" fill="#7FD8E6"/><circle cx="7" cy="12" r="3" fill="#BFF3F8"/><circle cx="33" cy="10" r="2.5" fill="#BFF3F8"/><circle cx="34" cy="30" r="3" fill="#BFF3F8"/><circle cx="6" cy="31" r="2.5" fill="#BFF3F8"/></svg>';
      box.appendChild(sp); later(() => sp.remove(), 700);
      $('#left').textContent = t.g2Left(left());
      if (left() === 0) { box.classList.add('clean'); later(fact2, 900); }
    };
    const fact2 = () => showFact({ kicker: '2 / 5', title: t.g2FactT, body: t.g2Fact, adult: t.g2Adult, pic: ART.wafer({ id: 'fw', circuit: 0, glow: true }), onNext: () => go('g3') });
    if (left() === 0) { box.classList.add('clean'); fact2(); return; }
    // さわる・こする：指の近く（ちり1つ分）にあるちりを消す
    const fingers = new Set();
    const near = (e) => {
      const r = box.getBoundingClientRect();
      const rad = r.width * 0.085;
      G.specks.forEach((s, i) => { if (!s.gone && Math.hypot(r.left + r.width * s.x / 100 - e.clientX, r.top + r.height * s.y / 100 - e.clientY) < rad) wipe(i); });
    };
    box.addEventListener('pointerdown', (e) => { fingers.add(e.pointerId); box.setPointerCapture && box.setPointerCapture(e.pointerId); near(e); });
    box.addEventListener('pointermove', (e) => { if (fingers.has(e.pointerId)) near(e); });
    ['pointerup', 'pointercancel'].forEach((ev) => box.addEventListener(ev, (e) => { fingers.delete(e.pointerId); }));
    box.querySelectorAll('.speck').forEach((b) => b.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') wipe(Number(b.dataset.i)); }));
  };

  // ---------- 3 ひかりで うつす ----------
  RENDER.g3 = () => {
    const t = T();
    main.innerHTML = `<section class="screen" id="s-g3">
      ${head(t.g3Title, t.g3Hint)}
      <div class="play">
        <div class="stage"><div class="litho" id="litho"><div class="lamp"></div><div class="beam"></div><div class="mask"></div>
          <div class="wafer-pos" id="lw">${ART.wafer({ id: 'lw3', circuit: G.lit, color: '#B7A6FF', film: true })}</div>
          <span class="tag" style="left:calc(50% + var(--u) * 120);top:calc(var(--u) * 20)">${esc(lang === 'zh' ? '光' : 'ひかり')}</span>
          <span class="tag" style="left:calc(50% + var(--u) * 170);top:calc(var(--u) * 186)">${esc(lang === 'zh' ? '光罩（圖案板）' : 'もようの いた')}</span>
          <span class="tag" style="left:calc(50% + var(--u) * 190);bottom:calc(var(--u) * 150)">${esc(lang === 'zh' ? '塗了感光膜的晶圓' : 'まくを ぬった ウエハー')}</span></div></div>
        <div class="panel">
          <button class="charge" type="button" id="light"><span class="fill"></span><svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 21h6v-1H9zm3-19a7 7 0 0 0-4 12.7V17a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1v-2.3A7 7 0 0 0 12 2z" fill="currentColor"/></svg><span class="lbl">${esc(t.g3Btn)}</span></button>
          <p class="sub-hint" id="g3more" aria-live="polite">&nbsp;</p>
        </div>
      </div></section>`;
    const litho = $('#litho');
    const circuit = () => $('#lw .wafer-circuit');
    const fact3 = () => showFact({ kicker: '3 / 5', title: t.g3FactT, body: t.g3Fact, adult: t.g3Adult, pic: ART.quizArt('etch'), onNext: () => go('g4') });
    if (G.lit >= 1) { $('#light').disabled = true; fact3(); return; }
    chargeButton($('#light'), {
      rate: 0.55, tap: 0.16, init: G.lit,
      onProgress: (v, held) => {
        G.lit = v;
        litho.classList.toggle('lit', held);
        circuit().style.opacity = v;
        $('#g3more').textContent = !held && v > 0 && v < 1 ? t.g3More : ' ';
      },
      onDone: () => {
        litho.classList.remove('lit');
        later(fact3, 700);
      },
    });
  };

  // ---------- 4 しらべる（ごうかく／やりなおし に分ける） ----------
  RENDER.g4 = () => {
    const t = T();
    const all = G.chips.length;
    if (G.ci >= all) { finishCheck(); return; }
    const defect = G.chips[G.ci];
    main.innerHTML = `<section class="screen" id="s-g4">
      ${head(t.g4Title, t.g4Hint)}
      <div class="inspect">
        <button class="bin ok" type="button" id="bin-ok"><span class="sym" aria-hidden="true">✓</span>${esc(t.g4Ok)}</button>
        <div class="chip-slot">
          <div class="chip-count">${esc(t.g4Count(G.ci + 1, all))}<span class="stars" id="g4stars" aria-hidden="true">${G.chips.map((_, i) => `<i class="${i < G.right ? 'on' : ''}"></i>`).join('')}</span></div>
          <div class="chip-card" id="chip" role="img" aria-label="${esc(lang === 'zh' ? '晶片' : 'チップ')}">${ART.chip(defect, 'g4c' + G.ci, { bare: true })}</div>
          <p class="chip-note">${esc(t.g4Note)}</p>
        </div>
        <button class="bin ng" type="button" id="bin-ng"><span class="sym" aria-hidden="true">✕</span>${esc(t.g4Ng)}</button>
      </div></section>`;
    const chip = $('#chip'), okB = $('#bin-ok'), ngB = $('#bin-ng');
    const showVerdict = (right) => {
      const v = document.createElement('div');
      v.className = 'verdict ' + (right ? 'right' : 'wrong');
      v.innerHTML = `${right ? '✓ ' : '✕ '}${esc(right ? t.g4Right : t.g4Wrong)}<small>${esc(t.g4Defect[defect])}</small>`;
      $('.chip-slot').appendChild(v);
      if (!right && defect !== 'none') {
        const [hx, hy] = ART.HOT[defect];
        const ring = document.createElement('div'); ring.className = 'ring'; ring.style.left = (hx / 2) + '%'; ring.style.top = (hy / 2) + '%';
        chip.appendChild(ring);
      }
      const correct = defect === 'none' ? 'ok' : 'ng';
      if (!right) { (correct === 'ok' ? okB : ngB).classList.add('answer'); $('.chip-slot').classList.add('review'); }
      const advance = () => { chip.classList.add(correct === 'ok' ? 'fly-ok' : 'fly-ng'); later(() => { G.lock = false; go('g4'); }, 450); };
      if (right) later(advance, 700);
      else {
        const nb = document.createElement('button'); nb.type = 'button'; nb.className = 'btn verdict-next'; nb.id = 'g4-next'; nb.innerHTML = esc(t.next) + ARROW;
        v.appendChild(nb); nb.disabled = true; later(() => { nb.disabled = false; }, 800);
        nb.addEventListener('click', () => { nb.disabled = true; G.wrongAt = -1; G.ci++; advance(); });
      }
    };
    const judge = (to) => {
      if (G.lock) return;
      G.lock = true;
      const right = (defect === 'none') === (to === 'ok');
      chip.style.transform = '';
      // 正解はすぐ次へ進めておく（途中で言葉を切り替えても二度しらべない）。まちがいは「つぎへ」を押すまで、このチップのまま
      if (right) { G.right++; G.ci++; } else G.wrongAt = G.ci;
      showVerdict(right);
    };
    if (G.wrongAt === G.ci) { G.lock = true; showVerdict(false); }
    okB.addEventListener('click', () => judge('ok'));
    ngB.addEventListener('click', () => judge('ng'));
    // 指でつまんで はこへ 入れる（はこを押すだけでもよい）
    let sx = 0, sy = 0, drag = false, pid = null;
    const over = (e) => [okB, ngB].find((b) => { const r = b.getBoundingClientRect(); return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom; });
    chip.addEventListener('pointerdown', (e) => { if (G.lock || !e.isPrimary) return; drag = true; pid = e.pointerId; sx = e.clientX; sy = e.clientY; chip.setPointerCapture && chip.setPointerCapture(pid); chip.classList.add('dragging'); });
    chip.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== pid) return;
      chip.style.transform = `translate(${e.clientX - sx}px, ${e.clientY - sy}px) scale(.8)`;
      const b = over(e); okB.classList.toggle('hover', b === okB); ngB.classList.toggle('hover', b === ngB);
    });
    const end = (e) => {
      if (!drag || e.pointerId !== pid) return;
      drag = false; chip.classList.remove('dragging'); okB.classList.remove('hover'); ngB.classList.remove('hover');
      const b = over(e);
      if (b) judge(b === okB ? 'ok' : 'ng'); else chip.style.transform = '';
    };
    chip.addEventListener('pointerup', end); chip.addEventListener('pointercancel', (e) => { drag = false; chip.classList.remove('dragging'); chip.style.transform = ''; void e; });
  };
  function finishCheck() {
    const t = T();
    const all = G.chips.length;
    main.innerHTML = `<section class="screen" id="s-g4">${head(t.g4Title, '')}</section>`;
    showFact({ kicker: '4 / 5', title: t.g4FactT(G.right, all), body: t.g4Fact, adult: t.g4Adult, pic: ART.quizArt('check'), onNext: () => go('g5') });
  }

  // ---------- 5 とどける ----------
  RENDER.g5 = () => {
    const t = T();
    const keys = Object.keys(t.g5Items);
    const lp = G.lastProd;
    const any = Object.keys(G.delivered).length > 0;
    main.innerHTML = `<section class="screen" id="s-g5">
      ${head(t.g5Title, any ? t.g5More : t.g5Hint)}
      <div class="deliver">
        <div class="left">
          <div class="mini-chip" id="mini">${ART.chip('none', 'g5c')}</div>
          <div class="msg" id="g5msg" aria-live="polite">${lp ? `<b>${esc(t.g5Items[lp][0])}</b>${esc(t.g5Items[lp][1])}` : esc(t.g5Hint)}</div>
        </div>
        <div>
          <div class="prods">${keys.map((k) => `<button class="prod ${G.delivered[k] ? 'got' : ''}" type="button" data-k="${k}"><span class="ic">${ART.product[k]}</span>${esc(t.g5Items[k][0])}</button>`).join('')}</div>
          <div class="actions" style="margin-top:var(--s3)"><button class="btn" type="button" id="g5done" ${any ? '' : 'hidden'}>${esc(t.g5Done)}${ARROW}</button></div>
        </div>
      </div></section>`;
    main.querySelectorAll('.prod').forEach((b) => b.addEventListener('click', () => {
      const k = b.dataset.k;
      const from = $('#mini').getBoundingClientRect(), to = b.getBoundingClientRect();
      const f = document.createElement('div'); f.className = 'flyer'; f.innerHTML = ART.chip('none', 'fly' + Date.now());
      f.style.left = (from.left + from.width / 2 - 45 * innerHeight / 1080) + 'px'; f.style.top = (from.top + from.height / 2 - 45 * innerHeight / 1080) + 'px';
      document.body.appendChild(f);
      requestAnimationFrame(() => requestAnimationFrame(() => { f.style.transform = `translate(${to.left + to.width / 2 - from.left - from.width / 2}px, ${to.top + to.height / 2 - from.top - from.height / 2}px) scale(.5)`; f.style.opacity = '.2'; }));
      later(() => f.remove(), 700);
      setTimeout(() => f.remove(), 900);
      G.delivered[k] = true; G.lastProd = k;
      b.classList.add('got');
      $('#g5msg').innerHTML = `<b>${esc(t.g5Items[k][0])}</b>${esc(t.g5Items[k][1])}`;
      $('#g5done').hidden = false;
      $('.hint').textContent = t.g5More;
    }));
    $('#g5done').addEventListener('click', () => { G.done = true; K.track('game_done'); go('cert', { kind: 'game' }); });
  };

  // ---------- 認定カード ----------
  function qrSvg(text) {
    const q = window.QRC.create(text, { errorCorrectionLevel: 'M' });
    const n = q.modules.size, m = q.modules.data, pad = 4, W = n + pad * 2;
    let d = '';
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (m[y * n + x]) d += 'M' + (x + pad) + ' ' + (y + pad) + 'h1v1h-1z';
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${W}" shape-rendering="crispEdges" role="img" aria-label="QR"><rect width="${W}" height="${W}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
  }
  function confetti() {
    const box = document.createElement('div'); box.className = 'confetti'; box.setAttribute('aria-hidden', 'true');
    const cols = ['#5CC8D7', '#E9B949', '#FFFFFF', '#1E9C7C', '#9DA8F0'];
    for (let i = 0; i < 70; i++) {
      const c = document.createElement('i');
      c.style.left = Math.random() * 100 + '%'; c.style.background = cols[i % cols.length];
      c.style.animationDelay = (Math.random() * 0.9) + 's'; c.style.animationDuration = (2 + Math.random() * 1.6) + 's';
      box.appendChild(c);
    }
    main.appendChild(box);
    later(() => box.remove(), 4200);
  }
  RENDER.cert = (opts) => {
    const t = T();
    const kind = opts.kind || certKind;
    certKind = kind;
    let title, rank, body, score, all;
    if (kind === 'quiz' && Q) {
      score = Q.right; all = Q.items.length;
      title = t.certQuizTitle; rank = t.qLevels[Q.lv]; body = t.certQuizBody(score, all);
    } else {
      if (!G) newGame();
      score = G.right; all = G.chips.length;
      title = t.certTitle; rank = t.certRank(score, all); body = t.certBody;
    }
    const starsOn = score === all ? 3 : score >= Math.ceil(all * 0.6) ? 2 : 1;
    const msg = lang === 'zh' ? cfg.msgZh : cfg.msgJa;
    const d = new Date();
    const date = lang === 'zh' ? `${d.getFullYear()} 年 ${d.getMonth() + 1} 月 ${d.getDate()} 日` : `${d.getFullYear()}年 ${d.getMonth() + 1}月 ${d.getDate()}日`;
    let qr = '';
    if (cfg.qrUrl) { try { qr = `<div class="qr"><div class="code">${qrSvg(cfg.qrUrl)}</div>${esc(t.certQr)}</div>`; } catch (e) { qr = ''; K.track('qr_error'); } }
    main.innerHTML = `<section class="screen" id="s-cert">
      <div class="cert" role="group" aria-labelledby="cert-h">
        <div>
          <p class="ctitle">${esc(title)}</p>
          <h1 class="crank" id="cert-h">${esc(rank)}</h1>
          <p class="cbody">${esc(body)}</p>
          <div class="score"><span class="stars" role="img" aria-label="${starsOn} / 3">${[0, 1, 2].map((i) => `<i class="${i < starsOn ? 'on' : ''}"></i>`).join('')}</span>${kind === 'game' ? `<span>${esc(t.certCheck(score, all))}</span>` : ''}</div>
          ${msg ? `<p class="cmsg">${esc(msg)}</p>` : ''}
          ${qr ? `<p class="cmsg ask">${esc(t.certAsk)}</p>` : ''}
          <div class="cdate">${esc(date)}${cfg.companyName ? '　' + esc(cfg.companyName) : ''}</div>
        </div>
        <div class="side"><div class="medal" aria-hidden="true">${ART.wafer({ id: 'mw', circuit: 1, glow: true })}</div>${qr}</div>
      </div>
      <div class="cert-actions">
        ${kind === 'quiz' ? `<button class="btn" type="button" id="c-next">${esc(t.certToGame)}${ARROW}</button>` : `<button class="btn" type="button" id="c-next">${esc(t.certToQuiz)}${ARROW}</button>`}
        <button class="btn ghost" type="button" id="c-home">${esc(t.certHome)}</button>
      </div></section>`;
    $('#c-next').addEventListener('click', () => { if (kind === 'quiz') { newGame(); K.track('game_start'); go('g1'); } else { Q = null; go('qlevel'); } });
    $('#c-home').addEventListener('click', () => go('home'));
    if (!opts.quiet) { confetti(); K.track(kind === 'quiz' ? 'cert_quiz' : 'cert_game'); }
  };

  // ---------- クイズ ----------
  function startQuiz(lv, silent) {
    const n = cfg.busy ? 2 : 3;
    Q = { lv, items: shuffle(window.QUIZ.filter((q) => q.lv === lv)).slice(0, n), i: 0, right: 0, answered: null, done: false };
    if (!silent) K.track('quiz_lv' + (lv + 1));
  }
  RENDER.qlevel = () => {
    const t = T();
    main.innerHTML = `<section class="screen" id="s-qlevel">
      ${head(t.qLevelTitle, '')}
      <div class="levels">${t.qLevels.map((l, i) => `<button class="lv" type="button" data-lv="${i}"><span class="num" aria-hidden="true">${i === 0 ? '○✕' : i === 1 ? '1-3' : '4-6'}</span><span class="t">${esc(l)}</span><span class="s">${esc(t.qLevelSub[i])}</span></button>`).join('')}</div>
    </section>`;
    main.querySelectorAll('.lv').forEach((b) => b.addEventListener('click', () => { startQuiz(Number(b.dataset.lv)); go('quiz'); }));
  };
  RENDER.quiz = () => {
    const t = T();
    const q = Q.items[Q.i];
    const L = q[lang] || q.ja;
    const ox = q.lv === 0;
    const choices = ox ? ['○', '✕'] : L.slice(1);
    const a = Q.answered;
    const ok = a !== null && a === q.a;
    main.innerHTML = `<section class="screen" id="s-quiz">
      <div class="quiz ${a !== null ? 'answered' : ''}">
        <div class="qleft">
          <div class="qart" aria-hidden="true">${ART.quizArt(q.art)}</div>
          ${a !== null ? `<div class="qfeedback ${ok ? 'right' : 'wrong'}" role="status"><span class="mk" aria-hidden="true">${ok ? '✓' : '✕'}</span> ${esc(ok ? t.qRight : t.qWrong)}<small>${ok ? '' : esc(t.qAnswerIs + choices[q.a]) + '<br>'}${esc(q.exp[lang] || q.exp.ja)}</small></div>` : ''}
        </div>
        <div>
          <h1 class="qtext">${esc(L[0])}</h1>
          <div class="opts ${ox ? 'ox' : ''}">${choices.map((c, i) => {
            let cls = '';
            if (a !== null) cls = i === q.a ? 'right' : i === a ? 'wrong' : 'dim';
            return `<button class="opt ${cls}" type="button" data-i="${i}" ${a !== null ? 'disabled' : ''} ${ox ? `aria-label="${i === 0 ? (lang === 'zh' ? '對' : 'まる') : (lang === 'zh' ? '錯' : 'ばつ')}"` : ''}>${ox ? esc(c) : `<span class="k" aria-hidden="true">${'ABC'[i]}</span>${esc(c)}`}</button>`;
          }).join('')}</div>
          ${a !== null ? `<div class="qnext"><button class="btn" type="button" id="q-next">${esc(Q.i + 1 < Q.items.length ? t.next : t.qResult)}${ARROW}</button></div>` : ''}
        </div>
      </div></section>`;
    main.querySelectorAll('.opt').forEach((b) => b.addEventListener('click', () => {
      if (Q.answered !== null) return;
      Q.answered = Number(b.dataset.i);
      if (Q.answered === q.a) Q.right++;
      go('quiz');
      const nb = $('#q-next');
      if (nb) { nb.disabled = true; later(() => { nb.disabled = false; }, 600); }
    }));
    const nb = $('#q-next');
    if (nb) nb.addEventListener('click', () => {
      if (Q.i + 1 < Q.items.length) { Q.i++; Q.answered = null; go('quiz'); } else { Q.done = true; go('cert', { kind: 'quiz' }); }
    });
  };

  // ---------- 操作帯 ----------
  $('#btn-home').addEventListener('click', () => { G = null; Q = null; go('home'); });
  const sizeBtn = $('#btn-size');
  function setSize(large) {
    if (large) document.documentElement.dataset.size = 'large'; else delete document.documentElement.dataset.size;
    sizeBtn.setAttribute('aria-pressed', String(large));
    renderChrome();
  }
  sizeBtn.addEventListener('click', () => setSize(sizeBtn.getAttribute('aria-pressed') !== 'true'));
  function setLang(l) { lang = l; K.track('lang_' + l); go(current, { quiet: true, kind: current === 'cert' ? certKind : undefined }); }
  $('#btn-lang').addEventListener('click', () => setLang(lang === 'ja' ? 'zh' : 'ja'));

  // ---------- 放置 ----------
  function hideIdle() { idleEl.hidden = true; frame.inert = false; }
  function resetAll(why) { hideIdle(); setSize(false); lang = cfg.lang; G = null; Q = null; go('attract'); K.track(why === 'restart' ? 'restart' : 'reset'); }
  const idleWatch = K.createIdleWatch({
    idleSeconds: cfg.busy ? Math.min(cfg.idleSeconds, 60) : cfg.idleSeconds, countdownSeconds: cfg.countdownSeconds,
    isActive: () => current !== 'attract',
    onWarn: (left) => {
      if (idleEl.hidden) { idleEl.hidden = false; frame.inert = true; $('#idle-keep').focus({ preventScroll: true }); if (window.CAMSUIT) CAMSUIT.stop(); }
      $('#idle-count').textContent = String(left);
      $('#idle-lead').textContent = T().idleLead(left);
    },
    // 確認中のタップは確認画面が受け止める（下の画面へ指が抜けないように）
    onResume: () => { hideIdle(); if (camShouldRun()) go('g1', { quiet: true }); },
    onReset: resetAll,
  });
  idleEl.addEventListener('click', (e) => { e.stopPropagation(); });
  $('#idle-keep').addEventListener('click', () => idleWatch.resume());
  $('#idle-restart').addEventListener('click', () => { idleWatch.resume(); resetAll('restart'); });
  idleEl.addEventListener('pointerdown', (e) => e.stopPropagation());

  // ---------- 管理・通信・長時間 ----------
  K.adminGesture($('#admin-mark'), () => { if (current === 'attract') location.href = './admin.html'; });
  K.watchNetwork((online) => { $('#net').hidden = online || location.protocol === 'file:'; });
  K.longRunGuard({ nightlyReloadHour: cfg.nightlyReloadHour, isIdleScreen: () => current === 'attract' });
  K.keepAwake(); K.lockGestures(); K.registerOffline();
  $('#brand-mark').innerHTML = ART.wafer({ id: 'bm', circuit: 1 });

  // 検査用の入口（画面を直接開く・クイズを全部出す）
  if (new URLSearchParams(location.search).get('test') === '1' && ['127.0.0.1', 'localhost'].includes(location.hostname)) window.__kiosk = {
    go: (n, o) => { if (n === 'quiz') { if (!Q) startQuiz(1, true); } go(n, o); },
    get screen() { return current; },
    setLang: (l) => setLang(l),
    newGame, get G() { return G; }, get Q() { return Q; },
    get cam() { return window.CAMSUIT ? CAMSUIT.stats : null; },
    quizShow: (idx, answer) => { const q = window.QUIZ[idx]; Q = { lv: q.lv, items: [q], i: 0, right: 0, answered: answer == null ? null : answer, done: false }; go('quiz'); },
    fact: (n) => { if (!G) newGame(); const t = T(); const F = { 1: [t.g1FactT, t.g1Fact, t.g1Adult], 2: [t.g2FactT, t.g2Fact, t.g2Adult], 3: [t.g3FactT, t.g3Fact, t.g3Adult], 4: [t.g4FactT(7, 8), t.g4Fact, t.g4Adult] }[n]; go('g' + n); showFact({ kicker: n + ' / 5', title: F[0], body: F[1], adult: F[2], pic: ART.quizArt('etch'), onNext: () => {} }); },
  };
  go('attract');
})();
