/* カメラで本人を映して、クリーンスーツを重ねる（しごと1）
   - 骨格の推定は端末の中だけ（mp/ に同梱した MediaPipe Tasks Vision）。映像は保存も送信もしない
   - https か localhost で開いたときだけ使う。だめなときは絵の人物にもどす（app.js 側）
   - 1 回読み込んだ骨格の部品は持ち続け、カメラはしごと1を出ている間だけ点ける */
(function () {
  'use strict';
  const MP = './mp/';
  const url = (f) => new URL(MP + f, location.href).href;
  const S = {
    vis: null, pose: null, loading: null, stream: null, video: null, canvas: null, ctx: null, host: null,
    on: false, gen: 0, raf: 0, lastT: -1, lastRun: 0, people: [], seenAt: 0, startedAt: 0,
    worn: {}, dust: 1, wind: 0, fail: 0, inferMs: 0, frames: 0, deviceId: '',
    small: null, sctx: null,
    // 体の輪郭（人がいる所）。推定のたびに前回と混ぜて、ふちのちらつきを抑える
    maskBuf: null, maskImg: null, mcv: null, mctx: null, maskAt: 0, cur: null,
    L: {}, pending: null, onFail: null, fellBack: false, dirty: true, lastDrawT: -1, drawMs: 0,
    // かるい：推定を小さく・まばらにし、陰影を作らない（実機が重いとき管理画面で選ぶ）
    light: false, delegate: '',
  };

  function supported() {
    return location.protocol !== 'file:' && window.isSecureContext && !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
  }

  // 骨格の部品を読む（GPU がだめなら CPU）
  function load() {
    if (S.pose) return Promise.resolve();
    if (S.loading) return S.loading;
    S.loading = (async function () {
      S.vis = await import(url('vision_bundle.js'));
      const fs = await S.vis.FilesetResolver.forVisionTasks(url('wasm'));
      const opt = { runningMode: 'IMAGE', numPoses: 4, minPoseDetectionConfidence: 0.4, minPosePresenceConfidence: 0.4, minTrackingConfidence: 0.4, outputSegmentationMasks: true };
      try { S.pose = await S.vis.PoseLandmarker.createFromOptions(fs, Object.assign({ baseOptions: { modelAssetPath: url('pose_landmarker_full.task'), delegate: 'GPU' } }, opt)); S.delegate = 'GPU'; }
      catch (e) { S.pose = await S.vis.PoseLandmarker.createFromOptions(fs, Object.assign({ baseOptions: { modelAssetPath: url('pose_landmarker_full.task'), delegate: 'CPU' } }, opt)); S.delegate = 'CPU'; }
    })();
    S.loading.catch(function () { S.loading = null; });
    return S.loading;
  }

  // カメラを点けて、骨格の推定を始める。うまくいけば true
  function start(deviceId) {
    if (!supported()) return Promise.resolve(false);
    if (S.on) return Promise.resolve(true);
    if (S.pending) return S.pending;
    const gen = ++S.gen;
    let timer = 0;
    const timeout = new Promise(function (res) { timer = setTimeout(function () { res('timeout'); }, 15000); });
    S.pending = Promise.race([startInner(deviceId, gen), timeout]).then(function (r) {
      clearTimeout(timer); S.pending = null;
      if (r === true && gen === S.gen) return true;
      if (gen === S.gen) stop();
      return false;
    });
    return S.pending;
  }
  async function startInner(deviceId, gen) {
    S.deviceId = deviceId || ''; S.fellBack = false;
    let st = null;
    const stale = function () { if (st) { st.getTracks().forEach(function (t) { t.stop(); }); if (S.stream === st) S.stream = null; } return false; };
    try {
      const want = { width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 } };
      try { st = await navigator.mediaDevices.getUserMedia({ video: S.deviceId ? Object.assign({ deviceId: { exact: S.deviceId } }, want) : want, audio: false }); }
      catch (e) { if (!S.deviceId || e.name === 'NotAllowedError') throw e; st = await navigator.mediaDevices.getUserMedia({ video: want, audio: false }); S.fellBack = true; }
      if (gen !== S.gen) return stale();
      S.stream = st;
      // カメラが外れた・止まった → 絵に もどす
      st.getVideoTracks().forEach(function (t) { t.addEventListener('ended', function () { if (S.stream === st) fail('ended'); }); });
      if (!S.video) {
        S.video = document.createElement('video'); S.video.className = 'cam-video';
        S.video.muted = true; S.video.playsInline = true; S.video.setAttribute('aria-hidden', 'true');
        S.canvas = document.createElement('canvas'); S.canvas.className = 'cam-canvas'; S.canvas.setAttribute('aria-hidden', 'true');
        S.ctx = S.canvas.getContext('2d');
        S.small = document.createElement('canvas'); S.sctx = S.small.getContext('2d', { willReadFrequently: false });
      }
      S.video.srcObject = st;
      await S.video.play();
      await load();
      if (gen !== S.gen) return stale();
      S.on = true; S.people = []; S.seenAt = 0; S.startedAt = performance.now(); S.fail = 0; S.frames = 0; S.dirty = true;
      if (S.host) mount(S.host);
      loop(gen);
      return true;
    } catch (e) {
      if (gen !== S.gen) return stale();
      stale();
      return false;
    }
  }

  // 動いている途中で だめになったとき：止めて、app.js に知らせる
  function fail(reason) { const was = S.on; stop(); if (was && S.onFail) S.onFail(reason); }

  function stop() {
    S.gen++; S.on = false;
    cancelAnimationFrame(S.raf);
    if (S.stream) { S.stream.getTracks().forEach(function (t) { t.stop(); }); S.stream = null; }
    if (S.video) { S.video.srcObject = null; }
    S.people = [];
    S.maskAt = 0; if (S.maskBuf) S.maskBuf.fill(0);
    if (S.ctx && S.canvas) { S.ctx.setTransform(1, 0, 0, 1, 0, 0); S.ctx.clearRect(0, 0, S.canvas.width, S.canvas.height); }
  }

  // 描く場所（しごと1の舞台）に、映像と重ね絵を入れる
  function mount(host) {
    S.host = host;
    if (!S.video || !host) return;
    host.appendChild(S.video); host.appendChild(S.canvas);
  }

  function setState(o) {
    if (o.worn) S.worn = Object.assign({}, o.worn);
    if (o.dust != null) S.dust = o.dust;
    if (o.wind != null) S.wind = o.wind;
    S.dirty = true;
  }

  // ---------- 推定のくりかえし ----------
  function loop(gen) {
    S.raf = requestAnimationFrame(function () {
      if (gen !== S.gen || !S.on) return;
      const v = S.video, now = performance.now();
      if (v.readyState >= 2 && v.currentTime !== S.lastT && now - S.lastRun > (S.light ? 90 : 45)) {
        S.lastT = v.currentTime; S.lastRun = now;
        try {
          // 960px（かるいときは 640px）に縮めて推定（速さのため）
          const w = S.light ? 640 : 960, h = Math.round(960 * v.videoHeight / v.videoWidth) || 540;
          if (S.small.width !== w) { S.small.width = w; S.small.height = h; }
          S.sctx.drawImage(v, 0, 0, w, h);
          const t0 = performance.now();
          const r = S.pose.detect(S.small);
          S.inferMs = S.inferMs * 0.8 + (performance.now() - t0) * 0.2; S.frames++;
          track(r && r.landmarks ? r.landmarks : [], now);
          absorbMasks(r, w, h, now);
          S.fail = 0;
          S.dirty = true;
        } catch (e) { if (++S.fail > 30) { fail('infer'); return; } }
      }
      // 描き直すのは、映像が新しくなったとき・状態が変わったとき・風が吹いているときだけ
      if (S.dirty || v.currentTime !== S.lastDrawT || S.wind > 0) {
        S.lastDrawT = v.currentTime; S.dirty = false;
        const t1 = performance.now(); draw(now); S.drawMs = S.drawMs * 0.85 + (performance.now() - t1) * 0.15;
      }
      loop(gen);
    });
  }

  // 人ごとに前の結果と結び、なめらかにする（ふるえ止め）
  function center(l) { return { x: (l[11].x + l[12].x) / 2, y: (l[11].y + l[12].y) / 2 }; }
  function track(found, now) {
    const used = new Set();
    const next = [];
    found.forEach(function (l) {
      const c = center(l);
      let best = -1, bd = 0.15;
      S.people.forEach(function (p, i) { if (used.has(i)) return; const pc = center(p.l); const d = Math.hypot(pc.x - c.x, pc.y - c.y); if (d < bd) { bd = d; best = i; } });
      if (best >= 0) {
        used.add(best);
        const p = S.people[best];
        p.l = p.l.map(function (a, k) { const b = l[k]; return { x: a.x + (b.x - a.x) * 0.55, y: a.y + (b.y - a.y) * 0.55, v: a.v + ((b.visibility == null ? 1 : b.visibility) - a.v) * 0.5 }; });
        p.at = now; next.push(p);
      } else {
        next.push({ l: l.map(function (b) { return { x: b.x, y: b.y, v: b.visibility == null ? 1 : b.visibility }; }), at: now, born: now, seed: Math.random() * 1000 });
      }
    });
    // 見失っても 0.4 秒は残す（ちらつき止め）
    S.people.forEach(function (p, i) { if (!used.has(i) && now - p.at < 400) next.push(p); });
    S.people = next.slice(0, 4);
    if (found.length) S.seenAt = now;
  }

  // ---------- 重ね絵 ----------
  const WHITE = '#F3F7F9', LINE = '#AFC2CC', SKY = '#5CC8D7', DEEP = '#2A8FA0';
  function draw(now) {
    const c = S.canvas, v = S.video, host = S.host;
    if (!host || !v.videoWidth) return;
    const W = host.clientWidth, H = host.clientHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
    const g = S.ctx;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    // 映像は object-fit: cover で鏡うつし。座標を合わせる
    const sc = Math.max(W / v.videoWidth, H / v.videoHeight);
    const ox = (W - v.videoWidth * sc) / 2, oy = (H - v.videoHeight * sc) / 2;
    const P = function (a) { return { x: W - (ox + a.x * v.videoWidth * sc), y: oy + a.y * v.videoHeight * sc, v: a.v }; };
    const people = S.people.map(function (p) { return { p: p, L: p.l.map(P) }; });
    if (S.mcv && now - S.maskAt < 600 && people.length) {
      drawReal(g, people, { W: W, H: H, dpr: dpr, ox: ox, oy: oy, dw: v.videoWidth * sc, dh: v.videoHeight * sc }, now);
    } else {
      people.forEach(function (o) { drawPerson(g, o.L, o.p, now, H); });
    }
  }

  // ---------- 体の輪郭（MediaPipe の切り抜き）をためる ----------
  function absorbMasks(r, w, h, now) {
    const ms = (r && r.segmentationMasks) || [];
    if (!ms.length) { if (r && r.landmarks && !r.landmarks.length && S.maskBuf) { S.maskBuf.fill(0); } return; }
    if (!S.on) { ms.forEach(function (m) { try { m.close(); } catch (e) { /* */ } }); return; }
    const n = w * h;
    if (!S.maskBuf || S.maskBuf.length !== n) {
      S.maskBuf = new Float32Array(n);
      S.mcv = document.createElement('canvas'); S.mcv.width = w; S.mcv.height = h; S.mctx = S.mcv.getContext('2d');
      S.maskImg = S.mctx.createImageData(w, h);
      const d = S.maskImg.data; for (let i = 0; i < n; i++) { d[i * 4] = 255; d[i * 4 + 1] = 255; d[i * 4 + 2] = 255; }
    }
    if (!S.cur || S.cur.length !== n) S.cur = new Float32Array(n);
    const cur = S.cur; cur.fill(0);
    try {
      ms.forEach(function (m) { const a = m.getAsFloat32Array(); if (a.length === n) { for (let i = 0; i < n; i++) if (a[i] > cur[i]) cur[i] = a[i]; } });
    } finally { ms.forEach(function (m) { try { m.close(); } catch (e) { /* もう閉じている */ } }); }
    const buf = S.maskBuf, d = S.maskImg.data;
    for (let i = 0; i < n; i++) {
      const v = buf[i] * 0.35 + cur[i] * 0.65; buf[i] = v;
      // ふちを少し締める（背景がにじまないように）
      const a = v < 0.35 ? 0 : v > 0.75 ? 1 : (v - 0.35) / 0.4;
      d[i * 4 + 3] = a * 255;
    }
    S.mctx.putImageData(S.maskImg, 0, 0);
    S.maskAt = now;
  }

  // ---------- 本人の服を、陰影を残したまま クリーンスーツの生地に ぬりかえる ----------
  function layer(name, W, H, dpr) {
    let o = S.L[name];
    if (!o) { const c = document.createElement('canvas'); o = S.L[name] = { c: c, g: c.getContext('2d') }; }
    const cw = Math.round(W * dpr), ch = Math.round(H * dpr);
    if (o.c.width !== cw || o.c.height !== ch) { o.c.width = cw; o.c.height = ch; }
    o.g.setTransform(dpr, 0, 0, dpr, 0, 0); o.g.globalCompositeOperation = 'source-over'; o.g.globalAlpha = 1; o.g.filter = 'none';
    o.g.clearRect(0, 0, W, H);
    return o;
  }
  // 鏡うつし＋cover で、映像の座標に合わせて描く
  function mirrored(g, img, V) { g.save(); g.translate(V.W, 0); g.scale(-1, 1); g.drawImage(img, V.ox, V.oy, V.dw, V.dh); g.restore(); }

  function geo(L) {
    const ls = L[11], rs = L[12], sw = dist(ls, rs);
    const eyesOk = vis(L[2]) && vis(L[5]);
    const headW = Math.max(vis(L[7]) && vis(L[8]) ? dist(L[7], L[8]) * 1.25 : 0, eyesOk ? dist(L[2], L[5]) * 3.2 : 0, sw * 0.5);
    const eyeC = eyesOk ? mid(L[2], L[5]) : L[0];
    const ang = eyesOk ? Math.atan2(L[5].y - L[2].y, L[5].x - L[2].x) : 0;
    const tilt = Math.abs(ang) > Math.PI / 2 ? ang - Math.PI * Math.sign(ang) : ang;
    const mouth = vis(L[9]) && vis(L[10]) ? mid(L[9], L[10]) : { x: eyeC.x, y: eyeC.y + headW * 0.42 };
    const down = Math.max(dist(eyeC, mouth), headW * 0.25);
    // 顔の窓：まゆの上から あごの下まで
    const face = { x: (eyeC.x + mouth.x) / 2, y: (eyeC.y + mouth.y) / 2 + down * 0.08, rx: headW * 0.36, ry: down * 1.45 };
    return { ls: ls, rs: rs, sw: sw, headW: headW, eyeC: eyeC, tilt: tilt, mouth: mouth, down: down, face: face };
  }
  function handBlob(L, k, sw) {
    const w = L[k[0]]; if (!vis(w)) return null;
    const pts = [w].concat([k[1], k[2], k[3]].filter(function (i) { return vis(L[i]); }).map(function (i) { return L[i]; }));
    const c = pts.reduce(function (a, b) { return { x: a.x + b.x / pts.length, y: a.y + b.y / pts.length }; }, { x: 0, y: 0 });
    const reach = pts.reduce(function (m, q) { return Math.max(m, dist(q, w)); }, 0);
    return { w: w, c: { x: w.x + (c.x - w.x) * 1.25, y: w.y + (c.y - w.y) * 1.25 }, r: Math.max(reach * 1.05, sw * 0.13), elbow: L[k[4]] };
  }
  function footBlob(L, k, sw) {
    const a = L[k[0]]; if (!vis(a)) return null;
    const heel = vis(L[k[1]]) ? L[k[1]] : a, toe = vis(L[k[2]]) ? L[k[2]] : { x: a.x, y: a.y + sw * 0.12 };
    return { a: a, heel: heel, toe: toe, knee: L[k[3]], r: Math.max(dist(heel, toe) * 0.75, sw * 0.16) };
  }

  // 頭まわり（フード）の形：頭より ひとまわり大きい だ円＋あごの下
  function headShape(rg, k) {
    rg.save(); rg.translate(k.face.x, k.face.y - k.down * 0.5); rg.rotate(k.tilt);
    rg.beginPath(); rg.ellipse(0, 0, k.headW * 0.66, k.headW * 0.82, 0, 0, Math.PI * 2); rg.fill();
    rg.restore();
  }
  // 首から肩へ なだらかに つながる すそ（スーツ本体がわ）
  function hoodShape(rg, k) {
    rg.beginPath();
    rg.moveTo(k.face.x - k.headW * 0.6, k.face.y); rg.lineTo(k.face.x + k.headW * 0.6, k.face.y);
    rg.lineTo(k.rs.x + (k.rs.x - k.ls.x) * 0.02, k.rs.y); rg.lineTo(k.ls.x - (k.rs.x - k.ls.x) * 0.02, k.ls.y); rg.closePath(); rg.fill();
  }

  // うで（肩→ひじ→手首）・あし（腰→ひざ→足首）に そった ゆったりした つつ。
  // 体の輪郭より 少し太く描き、半そで・半ズボンでも つなぎに 見えるようにする
  function limbShape(rg, L, k, scale) {
    const s = scale || 1;
    rg.save(); rg.lineCap = 'round'; rg.lineJoin = 'round'; rg.strokeStyle = '#fff';
    const tube = function (ids, w) {
      const pts = ids.map(function (i) { return L[i]; });
      if (!vis(pts[0]) || !vis(pts[1])) return;
      rg.lineWidth = k.sw * w * s; rg.beginPath(); rg.moveTo(pts[0].x, pts[0].y); rg.lineTo(pts[1].x, pts[1].y);
      if (vis(pts[2])) rg.lineTo(pts[2].x, pts[2].y);
      rg.stroke();
    };
    tube([11, 13, 15], 0.3); tube([12, 14, 16], 0.3);
    tube([23, 25, 27], 0.36); tube([24, 26, 28], 0.36);
    // 胴：肩と腰を むすぶ
    if (vis(L[23]) && vis(L[24])) { rg.fillStyle = '#fff'; rg.beginPath(); rg.moveTo(L[11].x, L[11].y); rg.lineTo(L[12].x, L[12].y); rg.lineTo(L[24].x, L[24].y); rg.lineTo(L[23].x, L[23].y); rg.closePath(); rg.fill(); }
    rg.restore();
  }

  function drawReal(g, people, V, now) {
    const W = V.W, H = V.H, dpr = Math.min(V.dpr, 1), half = dpr * 0.5, worn = S.worn;
    const any = worn.hood || worn.gloves || worn.boots;
    const Gs = people.map(function (o) { return { L: o.L, p: o.p, k: geo(o.L) }; }).filter(function (o) { return o.k.sw > 12; });
    if (any) {
      // 陰影だけの映像（服のしわ・からだの丸みを生地にうつす）。かるいときは作らない
      const shade = S.light ? null : layer('shade', W, H, half);
      if (shade) {
      shade.g.filter = 'grayscale(1) blur(' + (2.2 * half).toFixed(1) + 'px)';
      mirrored(shade.g, S.video, V);
      shade.g.globalCompositeOperation = 'color-dodge';
      shade.g.filter = 'grayscale(1) blur(' + Math.max(2, Math.round(10 * half)) + 'px) invert(1)';
      mirrored(shade.g, S.video, V);
      shade.g.globalCompositeOperation = 'source-over'; shade.g.filter = 'none';
      // 少しだけ明るく持ち上げて、生地の白を保つ
      shade.g.globalCompositeOperation = 'screen'; shade.g.fillStyle = 'rgba(40,40,40,1)'; shade.g.fillRect(0, 0, W, H); shade.g.globalCompositeOperation = 'source-over';
      }
      // 体の輪郭
      const body = layer('body', W, H, half);
      body.g.filter = 'blur(1.2px)'; mirrored(body.g, S.mcv, V); body.g.filter = 'none';

      const paint = function (name, base, shadeAlpha, region) {
        const rg = layer(name + 'R', W, H, dpr);
        region(rg.g);
        const lc = layer(name, W, H, dpr);
        base(lc.g);
        if (shade) { lc.g.globalCompositeOperation = 'multiply'; lc.g.globalAlpha = shadeAlpha; lc.g.drawImage(shade.c, 0, 0, W, H); }
        lc.g.globalAlpha = 1; lc.g.globalCompositeOperation = 'destination-in'; lc.g.drawImage(rg.c, 0, 0, W, H);
        g.drawImage(lc.c, 0, 0, W, H);
      };
      const fillGrad = function (c1, c2) { return function (lg) { Gs.forEach(function () {}); const gr = lg.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, c1); gr.addColorStop(1, c2); lg.fillStyle = gr; lg.fillRect(0, 0, W, H); }; };

      // つなぎの スーツ＋フード（ぼうし）
      if (worn.hood) {
        paint('suit', fillGrad('#FBFDFE', '#E6EDF2'), 0.8, function (rg) {
          rg.drawImage(body.c, 0, 0, W, H);
          rg.filter = 'blur(2px)';
          rg.fillStyle = '#fff';
          Gs.forEach(function (o) {
            const k = o.k;
            hoodShape(rg, k);
            limbShape(rg, o.L, k);
          });
          rg.globalCompositeOperation = 'destination-out';
          Gs.forEach(function (o) {
            const k = o.k, L = o.L;
            rg.filter = 'blur(2.5px)';
            headShape(rg, k);
            // 手は スーツの外（てぶくろ か 素手）
            [[15, 17, 19, 21, 13], [16, 18, 20, 22, 14]].forEach(function (q) { const h = handBlob(L, q, k.sw); if (h) { rg.beginPath(); rg.arc(h.c.x, h.c.y, h.r, 0, Math.PI * 2); rg.fill(); } });
            // くつを はいていないときは、足先は もとの くつのまま
            if (!worn.boots) [[27, 29, 31, 25], [28, 30, 32, 26]].forEach(function (q) { const ft = footBlob(L, q, k.sw); if (ft) { rg.beginPath(); rg.ellipse((ft.heel.x + ft.toe.x) / 2, (ft.heel.y + ft.toe.y) / 2 + ft.r * 0.1, ft.r * 1.1, ft.r * 0.8, 0, 0, Math.PI * 2); rg.fill(); } });
          });
          rg.filter = 'none';
        });
      }
      // うで・あしの 布：半そで・半ズボンの さかいめを ならす（陰影を うすく）
      if (worn.hood) {
        paint('limbs', fillGrad('#F7FAFC', '#E9EFF3'), 0.35, function (rg) {
          rg.filter = 'blur(' + Math.max(3, Math.round(6 * dpr)) + 'px)'; rg.fillStyle = '#fff';
          Gs.forEach(function (o) { limbShape(rg, o.L, o.k, 0.82); });
          rg.globalCompositeOperation = 'destination-out'; rg.filter = 'blur(2.5px)';
          Gs.forEach(function (o) {
            const L = o.L, k = o.k;
            [[15, 17, 19, 21, 13], [16, 18, 20, 22, 14]].forEach(function (q) { const h = handBlob(L, q, k.sw); if (h) { rg.beginPath(); rg.arc(h.c.x, h.c.y, h.r, 0, Math.PI * 2); rg.fill(); } });
            if (!worn.boots) [[27, 29, 31, 25], [28, 30, 32, 26]].forEach(function (q) { const ft = footBlob(L, q, k.sw); if (ft) { rg.beginPath(); rg.ellipse((ft.heel.x + ft.toe.x) / 2, (ft.heel.y + ft.toe.y) / 2 + ft.r * 0.1, ft.r * 1.1, ft.r * 0.8, 0, 0, Math.PI * 2); rg.fill(); } });
          });
          rg.filter = 'none';
        });
      }
      // フード：頭を つつむ なめらかな 布（髪の もようは 出さない）
      if (worn.hood) {
        paint('hood', function (lg) {
          lg.fillStyle = '#EEF3F6'; lg.fillRect(0, 0, W, H);
          Gs.forEach(function (o) {
            const k = o.k, cx = k.face.x - k.headW * 0.15, cy = k.face.y - k.down * 0.55 - k.headW * 0.35;
            const rr = lg.createRadialGradient(cx, cy, k.headW * 0.05, cx, cy, k.headW * 1.1);
            rr.addColorStop(0, '#FFFFFF'); rr.addColorStop(0.55, '#F2F6F9'); rr.addColorStop(1, '#C9D5DC');
            lg.fillStyle = rr; lg.beginPath(); lg.arc(cx, cy, k.headW * 1.2, 0, Math.PI * 2); lg.fill();
          });
        }, 0.2, function (rg) {
          rg.fillStyle = '#fff'; rg.filter = 'blur(2px)';
          Gs.forEach(function (o) { headShape(rg, o.k); });
          rg.globalCompositeOperation = 'destination-out'; rg.filter = 'blur(2.5px)';
          Gs.forEach(function (o) { const k = o.k; rg.save(); rg.translate(k.face.x, k.face.y); rg.rotate(k.tilt); rg.beginPath(); rg.ellipse(0, 0, k.face.rx, k.face.ry, 0, 0, Math.PI * 2); rg.fill(); rg.restore(); });
          rg.filter = 'none';
        });
      }
      // くつカバー（すねの下から足先まで）
      if (worn.boots) {
        paint('boots', fillGrad('#F7FAFC', '#DCE6EC'), 0.8, function (rg) {
          rg.lineCap = 'round'; rg.strokeStyle = '#fff'; rg.fillStyle = '#fff'; rg.filter = 'blur(2px)';
          Gs.forEach(function (o) {
            [[27, 29, 31, 25], [28, 30, 32, 26]].forEach(function (q) {
              const ft = footBlob(o.L, q, o.k.sw); if (!ft) return;
              const top = vis(ft.knee) ? { x: ft.a.x + (ft.knee.x - ft.a.x) * 0.55, y: ft.a.y + (ft.knee.y - ft.a.y) * 0.55 } : { x: ft.a.x, y: ft.a.y - o.k.sw * 0.4 };
              rg.lineWidth = o.k.sw * 0.42; rg.beginPath(); rg.moveTo(top.x, top.y); rg.lineTo(ft.a.x, ft.a.y); rg.stroke();
              rg.beginPath(); rg.ellipse((ft.heel.x + ft.toe.x) / 2, (ft.heel.y + ft.toe.y) / 2, ft.r * 1.15, ft.r * 0.85, 0, 0, Math.PI * 2); rg.fill();
            });
          });
          rg.filter = 'none';
          rg.globalCompositeOperation = 'destination-in'; rg.drawImage(body.c, 0, 0, W, H);
        });
      }
      // ニトリルの てぶくろ
      if (worn.gloves) {
        paint('gloves', fillGrad('#86A6EC', '#5D7FD0'), 0.9, function (rg) {
          rg.fillStyle = '#fff'; rg.filter = 'blur(1.5px)';
          Gs.forEach(function (o) { [[15, 17, 19, 21, 13], [16, 18, 20, 22, 14]].forEach(function (q) { const h = handBlob(o.L, q, o.k.sw); if (h) { rg.beginPath(); rg.arc(h.c.x, h.c.y, h.r * 0.95, 0, Math.PI * 2); rg.fill(); } }); });
          rg.filter = 'none';
          rg.globalCompositeOperation = 'destination-in'; rg.drawImage(body.c, 0, 0, W, H);
        });
      }
    }
    // ---------- 縫い目・ふち・小物（生地の上に）----------
    Gs.forEach(function (o) { details(g, o.L, o.k, o.p, now); });
  }

  function details(g, L, k, p, now) {
    const worn = S.worn, sw = k.sw;
    if (worn.hood) {
      g.save(); g.translate(k.face.x, k.face.y - k.down * 0.55); g.rotate(k.tilt);
      g.filter = 'blur(1px)'; g.strokeStyle = 'rgba(110,130,142,.45)'; g.lineWidth = 2;
      g.beginPath(); g.ellipse(0, 0, k.headW * 0.64, k.headW * 0.78, 0, Math.PI * 1.08, Math.PI * 1.92); g.stroke();
      // 頭の丸みの ハイライト
      const hl = g.createRadialGradient(-k.headW * 0.2, -k.headW * 0.45, 0, -k.headW * 0.2, -k.headW * 0.45, k.headW * 0.5);
      hl.addColorStop(0, 'rgba(255,255,255,.55)'); hl.addColorStop(1, 'rgba(255,255,255,0)');
      g.filter = 'none'; g.fillStyle = hl; g.beginPath(); g.ellipse(-k.headW * 0.2, -k.headW * 0.45, k.headW * 0.4, k.headW * 0.3, 0, 0, Math.PI * 2); g.fill();
      g.restore();
      // フードの ふち（ゴムで しぼった縁）と 顔への かげ
      g.save(); g.translate(k.face.x, k.face.y); g.rotate(k.tilt);
      g.filter = 'blur(3px)'; g.strokeStyle = 'rgba(20,40,55,.35)'; g.lineWidth = k.headW * 0.07;
      g.beginPath(); g.ellipse(0, 0, k.face.rx * 0.97, k.face.ry * 0.97, 0, 0, Math.PI * 2); g.stroke(); g.filter = 'none';
      const rim = g.createLinearGradient(0, -k.face.ry, 0, k.face.ry); rim.addColorStop(0, '#FFFFFF'); rim.addColorStop(1, '#C9D6DE');
      g.strokeStyle = rim; g.lineWidth = k.headW * 0.07;
      g.beginPath(); g.ellipse(0, 0, k.face.rx * 1.04, k.face.ry * 1.03, 0, 0, Math.PI * 2); g.stroke();
      g.strokeStyle = 'rgba(150,170,182,.7)'; g.lineWidth = 1.2;
      g.beginPath(); g.ellipse(0, 0, k.face.rx * 1.11, k.face.ry * 1.09, 0, 0, Math.PI * 2); g.stroke();
      g.restore();
      // 前の ファスナー（首もとから おへその下まで）
      const top = { x: (k.ls.x + k.rs.x) / 2, y: Math.max(k.face.y + k.face.ry * 1.1, (k.ls.y + k.rs.y) / 2 - sw * 0.05) };
      const hip = vis(L[23]) && vis(L[24]) ? mid(L[23], L[24]) : { x: top.x, y: top.y + sw * 1.5 };
      const end = { x: top.x + (hip.x - top.x) * 1.05, y: top.y + (hip.y - top.y) * 1.05 };
      g.lineCap = 'round';
      g.strokeStyle = 'rgba(120,140,152,.55)'; g.lineWidth = Math.max(2, sw * 0.03); g.beginPath(); g.moveTo(top.x, top.y); g.lineTo(end.x, end.y); g.stroke();
      g.strokeStyle = 'rgba(255,255,255,.9)'; g.lineWidth = Math.max(1, sw * 0.01); g.beginPath(); g.moveTo(top.x + 1, top.y); g.lineTo(end.x + 1, end.y); g.stroke();
      g.fillStyle = '#9DB0BB'; roundRect(g, top.x - sw * 0.025, top.y, sw * 0.05, sw * 0.09, sw * 0.015); g.fill();
      // そでぐち（手首の ゴム）
      [[15, 13], [16, 14]].forEach(function (q) {
        const w = L[q[0]], e = L[q[1]]; if (!vis(w) || !vis(e)) return;
        const a = Math.atan2(w.y - e.y, w.x - e.x);
        g.save(); g.translate(e.x + (w.x - e.x) * 0.92, e.y + (w.y - e.y) * 0.92); g.rotate(a);
        g.fillStyle = 'rgba(230,238,243,.95)'; g.strokeStyle = 'rgba(140,160,172,.6)'; g.lineWidth = 1.2;
        roundRect(g, -sw * 0.035, -sw * 0.1, sw * 0.07, sw * 0.2, sw * 0.03); g.fill(); g.stroke(); g.restore();
      });
    }
    if (worn.boots) {
      // くつ底（ぶあつい 青灰色の ゴム）
      [[27, 29, 31, 25], [28, 30, 32, 26]].forEach(function (q) {
        const ft = footBlob(L, q, sw); if (!ft) return;
        const cx = (ft.heel.x + ft.toe.x) / 2, cy = Math.max(ft.heel.y, ft.toe.y) + ft.r * 0.12;
        g.fillStyle = 'rgba(96,120,134,.9)';
        g.beginPath(); g.ellipse(cx, cy, ft.r * 0.85, ft.r * 0.13, 0, 0, Math.PI * 2); g.fill();
        // すねの ゴムひも（くつカバーの 口）
        if (vis(ft.knee)) { const t = { x: ft.a.x + (ft.knee.x - ft.a.x) * 0.5, y: ft.a.y + (ft.knee.y - ft.a.y) * 0.5 }; g.strokeStyle = 'rgba(92,200,215,.85)'; g.lineWidth = Math.max(2, sw * 0.035); g.beginPath(); g.moveTo(t.x - sw * 0.17, t.y); g.lineTo(t.x + sw * 0.17, t.y); g.stroke(); }
      });
    }
    if (worn.mask) drawMask(g, L, k);
    if (worn.gloves) {
      // てぶくろの そでぐち（手首に まいた ふち）
      [[15, 13], [16, 14]].forEach(function (q) {
        const w = L[q[0]], e = L[q[1]]; if (!vis(w)) return;
        const a = vis(e) ? Math.atan2(w.y - e.y, w.x - e.x) : Math.PI / 2;
        g.save(); g.translate(w.x, w.y); g.rotate(a);
        g.fillStyle = 'rgba(90,120,200,.85)'; roundRect(g, -sw * 0.025, -sw * 0.085, sw * 0.05, sw * 0.17, sw * 0.02); g.fill(); g.restore();
      });
    }
    // ちり
    if (S.dust > 0.01) {
      const c0 = mid(k.ls, k.rs);
      for (let i = 0; i < 14; i++) {
        const a = (p.seed + i * 2.39) % (Math.PI * 2), rr = sw * (0.5 + ((i * 37) % 10) / 13);
        const blow = (1 - S.dust) * sw * 2.4 * (i % 2 ? 1 : -1) + Math.sin(now / 260 + i) * S.wind * sw * 0.08;
        const x = c0.x + Math.cos(a) * rr * 1.05 + blow, y = c0.y + Math.sin(a) * rr * 1.25 + sw * 0.4;
        const r = sw * (0.022 + (i % 3) * 0.01);
        g.globalAlpha = Math.max(0, S.dust) * 0.85;
        const gr = g.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.1, x, y, r);
        gr.addColorStop(0, '#C9A57A'); gr.addColorStop(1, '#6E5236');
        g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
      }
      g.globalAlpha = 1;
    }
  }

  // 本物らしい サージカルマスク（鼻の上から あごまで・ひだ3本・耳ひも）
  function drawMask(g, L, k) {
    const nose = vis(L[0]) ? L[0] : { x: k.eyeC.x, y: k.eyeC.y + k.down * 0.5 };
    const topY = nose.y - k.down * 0.18, botY = k.mouth.y + k.down * 0.95;
    const cx = (nose.x + k.mouth.x) / 2;
    const w = k.headW * 0.6, h = botY - topY;
    g.save(); g.translate(cx, topY); g.rotate(k.tilt);
    // 耳ひも
    g.strokeStyle = 'rgba(235,242,246,.95)'; g.lineWidth = Math.max(2, k.headW * 0.022);
    [-1, 1].forEach(function (s) { g.beginPath(); g.moveTo(s * w * 0.48, h * 0.12); g.quadraticCurveTo(s * k.headW * 0.56, h * 0.25, s * w * 0.48, h * 0.85); g.stroke(); });
    // 本体
    g.shadowColor = 'rgba(0,0,0,.25)'; g.shadowBlur = k.headW * 0.06; g.shadowOffsetY = k.headW * 0.02;
    g.beginPath();
    g.moveTo(-w * 0.5, h * 0.12);
    g.quadraticCurveTo(0, -h * 0.12, w * 0.5, h * 0.12);
    g.lineTo(w * 0.47, h * 0.78);
    g.quadraticCurveTo(0, h * 1.12, -w * 0.47, h * 0.78);
    g.closePath();
    const gr = g.createLinearGradient(-w / 2, 0, w / 2, 0);
    gr.addColorStop(0, '#D4E4EC'); gr.addColorStop(0.3, '#F4F9FB'); gr.addColorStop(0.7, '#F4F9FB'); gr.addColorStop(1, '#D4E4EC');
    g.fillStyle = gr; g.fill();
    g.shadowColor = 'transparent';
    g.strokeStyle = 'rgba(150,175,190,.8)'; g.lineWidth = 1.2; g.stroke();
    // ひだ
    [0.36, 0.52, 0.68].forEach(function (t) {
      g.strokeStyle = 'rgba(160,185,198,.75)'; g.lineWidth = 1.3;
      g.beginPath(); g.moveTo(-w * 0.48, h * t); g.quadraticCurveTo(0, h * (t + 0.05), w * 0.48, h * t); g.stroke();
      g.strokeStyle = 'rgba(255,255,255,.9)'; g.lineWidth = 1;
      g.beginPath(); g.moveTo(-w * 0.48, h * t + 2); g.quadraticCurveTo(0, h * (t + 0.05) + 2, w * 0.48, h * t + 2); g.stroke();
    });
    // 鼻の ワイヤー
    g.strokeStyle = 'rgba(170,190,200,.9)'; g.lineWidth = Math.max(2, k.headW * 0.02);
    g.beginPath(); g.moveTo(-w * 0.2, h * 0.06); g.quadraticCurveTo(0, -h * 0.03, w * 0.2, h * 0.06); g.stroke();
    g.restore();
  }


  function vis(a) { return a && a.v > 0.5; }
  function mid(a, b) { return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; }
  function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }

  function limb(g, pts, w) {
    if (pts.length < 2) return;
    g.lineCap = 'round'; g.lineJoin = 'round';
    g.beginPath(); g.moveTo(pts[0].x, pts[0].y); for (let i = 1; i < pts.length; i++) g.lineTo(pts[i].x, pts[i].y);
    g.strokeStyle = LINE; g.lineWidth = w + 4; g.stroke();
    g.strokeStyle = '#E8EFF2'; g.lineWidth = w; g.stroke();
  }

  function drawPerson(g, L, p, now, H) {
    const ls = L[11], rs = L[12];
    const sw = dist(ls, rs);
    if (sw < 12) return;
    const eyesOk = vis(L[2]) && vis(L[5]);
    const headW = Math.max(vis(L[7]) && vis(L[8]) ? dist(L[7], L[8]) * 1.25 : 0, eyesOk ? dist(L[2], L[5]) * 3.2 : 0, sw * 0.5);
    const eyeC = eyesOk ? mid(L[2], L[5]) : L[0];
    const ang = eyesOk ? Math.atan2(L[5].y - L[2].y, L[5].x - L[2].x) : 0;
    const tilt = Math.abs(ang) > Math.PI / 2 ? ang - Math.PI * Math.sign(ang) : ang;
    const hc = { x: eyeC.x, y: eyeC.y - headW * 0.12 };

    // スーツ本体（ぼうしを着ると一緒に出る）：うで・どう
    if (S.worn.hood) {
      const lh = vis(L[23]) ? L[23] : { x: ls.x, y: Math.min(H + sw, ls.y + sw * 1.6) };
      const rh = vis(L[24]) ? L[24] : { x: rs.x, y: Math.min(H + sw, rs.y + sw * 1.6) };
      const armW = sw * 0.3;
      [[11, 13, 15], [12, 14, 16]].forEach(function (k) { const pts = [L[k[0]]]; if (vis(L[k[1]])) { pts.push(L[k[1]]); if (vis(L[k[2]])) pts.push(L[k[2]]); } limb(g, pts, armW); });
      const ex = (rs.x - ls.x) * 0.12;
      g.beginPath();
      g.moveTo(ls.x - ex, ls.y - sw * 0.05); g.lineTo(rs.x + ex, rs.y - sw * 0.05);
      g.lineTo(rh.x + ex * 0.6, rh.y + sw * 0.08); g.lineTo(lh.x - ex * 0.6, lh.y + sw * 0.08); g.closePath();
      const gr = g.createLinearGradient(0, ls.y, 0, lh.y); gr.addColorStop(0, WHITE); gr.addColorStop(1, '#D5E1E7');
      g.fillStyle = gr; g.fill(); g.strokeStyle = LINE; g.lineWidth = 2; g.stroke();
      const top = mid(ls, rs), bot = mid(lh, rh);
      g.beginPath(); g.moveTo(top.x, top.y); g.lineTo(bot.x, bot.y); g.strokeStyle = LINE; g.lineWidth = 2; g.stroke();
    }
    // くつ：あしを おおう カバーと くつ底
    if (S.worn.boots) {
      [[23, 25, 27, 31], [24, 26, 28, 32]].forEach(function (k) {
        if (!vis(L[k[1]])) return;
        const pts = [vis(L[k[0]]) ? L[k[0]] : L[k[1]], L[k[1]]]; if (vis(L[k[2]])) pts.push(L[k[2]]);
        limb(g, pts, sw * 0.34);
        if (vis(L[k[2]])) {
          const a = L[k[2]], f = vis(L[k[3]]) ? L[k[3]] : { x: a.x, y: a.y + sw * 0.1 };
          g.save(); g.translate(a.x, a.y); g.rotate(Math.atan2(f.y - a.y, f.x - a.x) - Math.PI / 2);
          g.fillStyle = SKY; g.strokeStyle = DEEP; g.lineWidth = 2;
          roundRect(g, -sw * 0.22, -sw * 0.05, sw * 0.44, sw * 0.26, sw * 0.08); g.fill(); g.stroke();
          g.restore();
        }
      });
    }
    // ぼうし（顔だけ出るフード）
    if (S.worn.hood) {
      g.save(); g.translate(hc.x, hc.y); g.rotate(tilt);
      const w = headW * 1.45, top = -headW * 0.95, bot = headW * 0.95;
      g.beginPath();
      g.moveTo(-w / 2, bot);
      g.lineTo(-w / 2, 0);
      g.bezierCurveTo(-w / 2, top * 1.05, w / 2, top * 1.05, w / 2, 0);
      g.lineTo(w / 2, bot);
      g.quadraticCurveTo(0, bot + headW * 0.18, -w / 2, bot);
      g.closePath();
      g.moveTo(headW * 0.42, headW * 0.2);
      g.ellipse(0, headW * 0.2, headW * 0.42, headW * 0.56, 0, 0, Math.PI * 2); // 顔の窓（evenodd でくりぬく）
      const gr = g.createLinearGradient(0, top, 0, bot); gr.addColorStop(0, WHITE); gr.addColorStop(1, '#D5E1E7');
      g.fillStyle = gr; g.fill('evenodd'); g.strokeStyle = LINE; g.lineWidth = 2; g.stroke();
      // 目のまわりの うすい青（ゴーグルの つもり）
      g.beginPath(); g.ellipse(0, headW * 0.02, headW * 0.4, headW * 0.15, 0, 0, Math.PI * 2);
      g.fillStyle = 'rgba(159,217,226,.35)'; g.fill();
      g.restore();
    }
    // マスク
    if (S.worn.mask) {
      const mc = vis(L[9]) && vis(L[10]) ? mid(L[9], L[10]) : { x: eyeC.x, y: eyeC.y + headW * 0.45 };
      g.save(); g.translate(mc.x, mc.y - headW * 0.04); g.rotate(tilt);
      const mw = headW * 0.62, mh = headW * 0.34;
      g.strokeStyle = '#C9D6DC'; g.lineWidth = Math.max(2, headW * 0.02);
      g.beginPath(); g.moveTo(-mw / 2, -mh * 0.2); g.lineTo(-headW * 0.52, -headW * 0.3); g.moveTo(mw / 2, -mh * 0.2); g.lineTo(headW * 0.52, -headW * 0.3); g.stroke();
      g.fillStyle = '#FFFFFF'; g.strokeStyle = LINE; g.lineWidth = 2;
      roundRect(g, -mw / 2, -mh / 2, mw, mh, mh * 0.35); g.fill(); g.stroke();
      g.strokeStyle = '#D2DEE4'; g.beginPath(); [-0.15, 0.1].forEach(function (k) { g.moveTo(-mw * 0.4, mh * k); g.lineTo(mw * 0.4, mh * k); }); g.stroke();
      g.restore();
    }
    // てぶくろ
    if (S.worn.gloves) {
      [[15, 19, 13], [16, 20, 14]].forEach(function (k) {
        if (!vis(L[k[0]])) return;
        const w = L[k[0]], tip = vis(L[k[1]]) ? L[k[1]] : w;
        const c = { x: w.x + (tip.x - w.x) * 0.55, y: w.y + (tip.y - w.y) * 0.55 };
        const r = sw * 0.17;
        g.fillStyle = SKY; g.strokeStyle = DEEP; g.lineWidth = 2;
        g.beginPath(); g.arc(c.x, c.y, r, 0, Math.PI * 2); g.fill(); g.stroke();
        if (vis(L[k[2]])) { const e = L[k[2]]; const a = Math.atan2(w.y - e.y, w.x - e.x); g.save(); g.translate(w.x, w.y); g.rotate(a); g.fillStyle = DEEP; roundRect(g, -r * 0.35, -r * 0.75, r * 0.5, r * 1.5, r * 0.2); g.fill(); g.restore(); }
      });
    }
    // ちり：エアシャワーで とんでいく
    if (S.dust > 0.01) {
      const c0 = mid(ls, rs);
      for (let i = 0; i < 12; i++) {
        const a = (p.seed + i * 2.39) % (Math.PI * 2), rr = sw * (0.55 + ((i * 37) % 10) / 14);
        const blow = (1 - S.dust) * sw * 2.2 * (i % 2 ? 1 : -1) + Math.sin(now / 260 + i) * S.wind * sw * 0.08;
        const x = c0.x + Math.cos(a) * rr * 1.1 + blow, y = c0.y + Math.sin(a) * rr * 1.2 + sw * 0.35;
        g.globalAlpha = Math.max(0, S.dust) * 0.9;
        g.fillStyle = '#8A6A45';
        g.beginPath(); g.arc(x, y, sw * (0.035 + (i % 3) * 0.012), 0, Math.PI * 2); g.fill();
      }
      g.globalAlpha = 1;
    }
  }

  function roundRect(g, x, y, w, h, r) {
    g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
  }

  window.CAMSUIT = {
    supported: supported, load: load, start: start, stop: stop, mount: mount, setState: setState,
    get on() { return S.on; },
    get people() { return S.people.length; },
    get seenRecently() { return S.on && performance.now() - S.seenAt < 1200; },
    get waitedLong() { return S.on && performance.now() - Math.max(S.seenAt, S.startedAt) > 1500; },
    simulateFail: function (reason) { fail(reason || 'test'); },
    setQuality: function (q) { S.light = q === 'light'; S.dirty = true; },
    set onFail(fn) { S.onFail = fn; },
    get fellBack() { return S.fellBack; },
    get stats() { return { on: S.on, people: S.people.length, inferMs: Math.round(S.inferMs), drawMs: Math.round(S.drawMs * 10) / 10, frames: S.frames, delegate: S.delegate, quality: S.light ? 'light' : 'normal', video: S.video ? S.video.videoWidth + '×' + S.video.videoHeight : '', live: !!(S.stream && S.stream.getTracks().some(function (t) { return t.readyState === 'live'; })) }; },
  };
})();
