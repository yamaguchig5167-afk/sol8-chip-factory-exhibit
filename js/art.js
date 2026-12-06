/* 絵はすべて自作の SVG（写真・他社の画像は使わない）。色は画面の役割色に合わせる */
(function () {
  const C = { cyan: '#5CC8D7', cyanD: '#2A8FA0', gold: '#E9B949', goldD: '#B8862A', ink: '#0B1418', die: '#1B3440', white: '#FFFFFF', soft: '#BFD0D6', red: '#E0665F', dust: '#8A6A3F' };
  const svg = (vb, body, label) => `<svg viewBox="${vb}" xmlns="http://www.w3.org/2000/svg" ${label ? `role="img" aria-label="${label}"` : 'aria-hidden="true"'} focusable="false">${body}</svg>`;

  // ---------- ウエハー ----------
  // dies: 円の中に入る区画。circuit=0..1 で回路の模様が見えていく
  // color：模様の色（露光の場面では回路と区別して紫）／film：感光膜をぬった色合い
  function wafer({ circuit = 0, glow = false, id = 'w', color = C.gold, film = false } = {}) {
    let dies = '';
    let lines = '';
    const step = 22;
    let k = 0;
    for (let y = 12; y < 188; y += step) {
      for (let x = 12; x < 188; x += step) {
        const cx = x + step / 2 - 100, cy = y + step / 2 - 100;
        if (Math.hypot(Math.abs(cx) + 7, Math.abs(cy) + 7) > 90) continue;
        k++;
        dies += `<rect x="${x + 1.5}" y="${y + 1.5}" width="${step - 3}" height="${step - 3}" rx="1.5" fill="url(#${id}d)" stroke="rgba(255,255,255,.18)" stroke-width=".6"/>`;
        lines += `<path d="M${x + 5} ${y + 7}h${step - 10}M${x + 5} ${y + 11}h${step - 14}v4M${x + 9} ${y + 15}h${step - 12}" stroke="${color}" stroke-width="1.2" fill="none" stroke-linecap="round"/>`;
      }
    }
    return svg('0 0 200 200', `
      <defs>
        <radialGradient id="${id}g" cx="38%" cy="32%" r="80%"><stop offset="0" stop-color="#E8F3F7"/><stop offset=".45" stop-color="#9FB9C6"/><stop offset=".75" stop-color="#6F8E9F"/><stop offset="1" stop-color="#4C6878"/></radialGradient>
        <linearGradient id="${id}d" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#B9D7E2"/><stop offset=".5" stop-color="#7FA8BA"/><stop offset="1" stop-color="#5D8496"/></linearGradient>
        <linearGradient id="${id}s" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="rgba(255,255,255,0)"/><stop offset=".48" stop-color="rgba(255,255,255,.55)"/><stop offset=".56" stop-color="rgba(255,255,255,0)"/></linearGradient>
        <clipPath id="${id}c"><path d="M100 4a96 96 0 1 1-.01 0zM92 196h16v-6h-16z"/></clipPath>
      </defs>
      ${glow ? `<circle cx="100" cy="100" r="99" fill="none" stroke="${C.cyan}" stroke-width="3" opacity=".9"/>` : ''}
      <g clip-path="url(#${id}c)">
        <circle cx="100" cy="100" r="96" fill="url(#${id}g)"/>
        ${dies}
        ${film ? '<circle cx="100" cy="100" r="96" fill="#C9A227" opacity=".28"/>' : ''}
        <g class="wafer-circuit" style="opacity:${circuit}">${lines}</g>
        <rect x="-60" y="0" width="140" height="200" fill="url(#${id}s)" transform="rotate(20 100 100)" class="wafer-shine"/>
      </g>
      
    `, 'ウエハー');
  }

  // ---------- チップ（検査用）。defect: none/dust/cut/chip/scratch ----------
  // 不良の場所（viewBox 0..200）を hot に返し、まちがえたときに丸で示す
  const HOT = { dust: [128, 74], cut: [104, 146], chip: [156, 44], scratch: [84, 130] };
  function chip(defect = 'none', id = 'c', opts = {}) {
    const pins = [];
    for (let i = 0; i < (opts.bare ? 0 : 7); i++) {
      const p = 46 + i * 18;
      pins.push(`<rect x="${p - 4}" y="14" width="8" height="20" rx="2"/>`, `<rect x="${p - 4}" y="166" width="8" height="20" rx="2"/>`, `<rect x="14" y="${p - 4}" width="20" height="8" rx="2"/>`, `<rect x="166" y="${p - 4}" width="20" height="8" rx="2"/>`);
    }
    const body = defect === 'chip'
      ? `<path d="M34 34h106l26 18v114H34z" fill="url(#${id}b)" stroke="#3E6070" stroke-width="2"/><path d="M140 34l-8 9 7 4 -5 6 27 -1" fill="none" stroke="#7A98A6" stroke-width="2"/>`
      : `<rect x="34" y="34" width="132" height="132" rx="8" fill="url(#${id}b)" stroke="#3E6070" stroke-width="2"/>`;
    const traces = [
      'M56 62h40v18h46', 'M56 84h24v22h66', 'M56 128h30v-14h30v24h28', 'M56 146h88', 'M118 56v20h24',
    ];
    let circuit = traces.map((d) => `<path d="${d}" stroke="${C.gold}" stroke-width="5" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`).join('');
    if (defect === 'cut') circuit += `<rect x="90" y="138" width="28" height="16" fill="#163039"/><path d="M90 146l-4-6M90 146l-5 5M118 146l4-6M118 146l5 5" stroke="#E9B949" stroke-width="2.5" stroke-linecap="round"/>`;
    const dots = [[56, 62], [142, 80], [56, 84], [146, 106], [56, 128], [144, 138], [56, 146], [144, 146], [118, 56], [142, 76]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="5" fill="${C.gold}"/>`).join('');
    let mark = '';
    if (defect === 'dust') mark = `<g transform="translate(128 74)"><path d="M-14 -6c4-10 18-10 22-2 9-2 14 8 8 14 2 10-12 14-18 8-8 4-18-2-14-10-6-4-4-10 2-10z" fill="${C.dust}"/><circle cx="-3" cy="-1" r="3" fill="#B8925C"/></g>`;
    if (defect === 'scratch') mark = `<path d="M48 160L118 98" stroke="#F4F8FA" stroke-width="4" stroke-linecap="round"/><path d="M54 162L120 104" stroke="rgba(255,255,255,.5)" stroke-width="2" stroke-linecap="round"/>`;
    return svg('0 0 200 200', `
      <defs><linearGradient id="${id}b" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2A4C5A"/><stop offset="1" stop-color="#132A33"/></linearGradient></defs>
      <g fill="#C9D3D8">${pins.join('')}</g>
      ${body}
      <rect x="44" y="44" width="112" height="112" rx="4" fill="#163039"/>
      ${circuit}${dots}${mark}
    `, 'チップ');
  }

  // ---------- クリーンスーツの人（部品ごとに class で表示） ----------
  function person() {
    return svg('0 0 240 320', `
      <defs><linearGradient id="pb" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#F3F7F9"/><stop offset="1" stop-color="#D5E1E7"/></linearGradient></defs>
      <ellipse cx="120" cy="308" rx="70" ry="8" fill="rgba(0,0,0,.35)"/>
      <!-- からだ（ふだんの服） -->
      <path d="M68 150c0-30 22-44 52-44s52 14 52 44v76H68z" fill="#E07A3F"/>
      <rect x="80" y="222" width="34" height="74" rx="10" fill="#355C9C"/><rect x="126" y="222" width="34" height="74" rx="10" fill="#355C9C"/>
      <path d="M68 156c-16 10-24 40-22 66" stroke="#E07A3F" stroke-width="22" stroke-linecap="round" fill="none"/>
      <path d="M172 156c16 10 24 40 22 66" stroke="#E07A3F" stroke-width="22" stroke-linecap="round" fill="none"/>
      <circle cx="46" cy="230" r="12" fill="#F2C9A5"/><circle cx="194" cy="230" r="12" fill="#F2C9A5"/>
      <!-- かお -->
      <circle cx="120" cy="72" r="44" fill="#F2C9A5"/>
      <path d="M78 64c4-30 30-42 52-38 20 4 34 20 32 40-14-12-40-18-84-2z" fill="#3A2A20"/>
      <circle cx="104" cy="78" r="5" fill="#1D1D1D"/><circle cx="136" cy="78" r="5" fill="#1D1D1D"/>
      <path d="M108 96q12 9 24 0" stroke="#9C4A3A" stroke-width="4" fill="none" stroke-linecap="round"/>
      <!-- スーツ本体（ぼうしを着ると一緒に出る） -->
      <g class="part p-hood">
        <path d="M64 150c0-32 24-48 56-48s56 16 56 48v80H64z" fill="url(#pb)" stroke="#AFC2CC" stroke-width="2"/>
        <path d="M120 108v118" stroke="#AFC2CC" stroke-width="2"/>
        <path d="M66 156c-16 10-26 40-24 66" stroke="#E8EFF2" stroke-width="26" stroke-linecap="round" fill="none"/>
        <path d="M174 156c16 10 26 40 24 66" stroke="#E8EFF2" stroke-width="26" stroke-linecap="round" fill="none"/>
        <path d="M70 72c0-34 22-56 50-56s50 22 50 56v28c-14 6-30 8-50 8s-36-2-50-8z" fill="url(#pb)" stroke="#AFC2CC" stroke-width="2"/>
        <path d="M86 62q34-14 68 0v32q-34 10-68 0z" fill="#F2C9A5"/>
        <path d="M86 62q34-14 68 0v10q-34-10-68 0z" fill="#9FD9E2" opacity=".55"/>
        <circle cx="106" cy="80" r="5" fill="#1D1D1D"/><circle cx="134" cy="80" r="5" fill="#1D1D1D"/>
      </g>
      <g class="part p-mask"><path d="M92 86q28-6 56 0v14q-28 10-56 0z" fill="#FFFFFF" stroke="#AFC2CC" stroke-width="2"/><path d="M98 92h44M98 98h44" stroke="#D2DEE4" stroke-width="2"/></g>
      <g class="part p-gloves"><circle cx="44" cy="230" r="15" fill="#5CC8D7"/><circle cx="196" cy="230" r="15" fill="#5CC8D7"/><path d="M36 218l16 0M188 218l16 0" stroke="#2A8FA0" stroke-width="4"/></g>
      <g class="part p-boots"><rect x="76" y="226" width="40" height="76" rx="12" fill="#E8EFF2" stroke="#AFC2CC" stroke-width="2"/><rect x="124" y="226" width="40" height="76" rx="12" fill="#E8EFF2" stroke="#AFC2CC" stroke-width="2"/><rect x="72" y="284" width="48" height="20" rx="8" fill="#5CC8D7"/><rect x="120" y="284" width="48" height="20" rx="8" fill="#5CC8D7"/></g>
      <g class="dust-cloud">${[[60, 120], [180, 140], [90, 200], [160, 250], [70, 270], [150, 40], [190, 90], [50, 60]].map(([x, y], i) => `<circle class="dc dc${i}" cx="${x}" cy="${y}" r="${5 + (i % 3) * 2}" fill="${C.dust}" opacity=".85"/>`).join('')}</g>
    `, 'クリーンスーツを着る人');
  }

  // ---------- 部品のアイコン（きがえボタン用） ----------
  const partIcon = {
    hood: svg('0 0 100 100', `<path d="M18 62c0-30 14-50 32-50s32 20 32 50v14c-10 6-20 8-32 8s-22-2-32-8z" fill="#F3F7F9" stroke="#AFC2CC" stroke-width="3"/><path d="M30 52q20-10 40 0v20q-20 8-40 0z" fill="#9FD9E2"/>`),
    mask: svg('0 0 100 100', `<path d="M16 40q34-10 68 0v24q-34 16-68 0z" fill="#FFF" stroke="#AFC2CC" stroke-width="3"/><path d="M24 50h52M24 58h52" stroke="#C9D7DE" stroke-width="3"/><path d="M16 44l-8-6M84 44l8-6" stroke="#AFC2CC" stroke-width="3"/>`),
    gloves: svg('0 0 100 100', `<path d="M30 86V44c0-6 8-6 8 0V30c0-6 8-6 8 0v-4c0-6 8-6 8 0v6c0-6 8-6 8 0v24l6-6c4-4 10 0 7 5L66 80v6z" fill="#5CC8D7" stroke="#2A8FA0" stroke-width="3" stroke-linejoin="round"/>`),
    boots: svg('0 0 100 100', `<path d="M30 14h24v52h22c8 0 12 6 12 12v6H30z" fill="#E8EFF2" stroke="#AFC2CC" stroke-width="3"/><rect x="26" y="78" width="66" height="10" rx="4" fill="#5CC8D7"/>`),
  };

  // ---------- 身のまわりの製品 ----------
  const product = {
    phone: svg('0 0 120 120', `<rect x="34" y="8" width="52" height="104" rx="10" fill="#22313A" stroke="#9FB4BE" stroke-width="3"/><rect x="40" y="20" width="40" height="76" rx="3" fill="#5CC8D7"/><circle cx="60" cy="104" r="4" fill="#9FB4BE"/><path d="M46 70l10-12 8 8 10-14v26H46z" fill="#E9F7FA"/><circle cx="52" cy="34" r="5" fill="#E9B949"/>`),
    car: svg('0 0 120 120', `<path d="M10 74l10-24c3-7 8-10 15-10h46c7 0 12 3 16 9l13 25v20H10z" fill="#E0665F"/><path d="M28 50l6-10h48l8 10z" fill="#BFE9F0"/><rect x="10" y="74" width="100" height="8" fill="#B84C46"/><circle cx="32" cy="94" r="12" fill="#22313A"/><circle cx="32" cy="94" r="5" fill="#9FB4BE"/><circle cx="88" cy="94" r="12" fill="#22313A"/><circle cx="88" cy="94" r="5" fill="#9FB4BE"/><rect x="98" y="62" width="10" height="6" rx="2" fill="#FFE59A"/>`),
    game: svg('0 0 120 120', `<path d="M24 40h72c12 0 18 10 20 24l3 18c2 12-10 18-18 10L88 80H32L19 92c-8 8-20 2-18-10l3-18c2-14 8-24 20-24z" fill="#3D4F8F"/><path d="M30 56v20M20 66h20" stroke="#E9F7FA" stroke-width="6" stroke-linecap="round"/><circle cx="84" cy="58" r="6" fill="#E9B949"/><circle cx="96" cy="70" r="6" fill="#5CC8D7"/><circle cx="72" cy="70" r="6" fill="#E0665F"/>`),
    rice: svg('0 0 120 120', `<path d="M16 54c0-14 10-22 24-22h40c14 0 24 8 24 22v38c0 8-6 14-14 14H30c-8 0-14-6-14-14z" fill="#F3F7F9" stroke="#AFC2CC" stroke-width="3"/><path d="M16 54h88" stroke="#AFC2CC" stroke-width="3"/><rect x="40" y="70" width="40" height="18" rx="4" fill="#22313A"/><circle cx="52" cy="79" r="4" fill="#E9B949"/><circle cx="68" cy="79" r="4" fill="#5CC8D7"/><path d="M48 24c0-6 6-6 6-12M64 24c0-6 6-6 6-12" stroke="#BFD0D6" stroke-width="3" fill="none" stroke-linecap="round"/>`),
    fridge: svg('0 0 120 120', `<rect x="28" y="6" width="64" height="108" rx="8" fill="#E8EFF2" stroke="#AFC2CC" stroke-width="3"/><path d="M28 46h64" stroke="#AFC2CC" stroke-width="3"/><rect x="80" y="18" width="5" height="18" rx="2" fill="#9FB4BE"/><rect x="80" y="56" width="5" height="26" rx="2" fill="#9FB4BE"/><path d="M42 22l6 6-6 6M48 28H38" stroke="#5CC8D7" stroke-width="3" fill="none" stroke-linecap="round"/>`),
    robot: svg('0 0 120 120', `<rect x="14" y="98" width="52" height="14" rx="4" fill="#22313A"/><rect x="30" y="66" width="20" height="34" fill="#E9B949"/><circle cx="40" cy="64" r="10" fill="#9FB4BE"/><path d="M40 64L84 32" stroke="#E9B949" stroke-width="14" stroke-linecap="round"/><circle cx="84" cy="32" r="8" fill="#9FB4BE"/><path d="M84 32l18 18M84 32l22 4" stroke="#22313A" stroke-width="6" stroke-linecap="round"/>`),
  };

  // ---------- クイズの絵（足りない分） ----------
  const misc = {
    dust: svg('0 0 120 120', `<circle cx="60" cy="60" r="44" fill="#12212A" stroke="#5CC8D7" stroke-width="3"/>${[[44, 48, 8], [70, 42, 5], [62, 70, 10], [40, 76, 5], [82, 66, 6]].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${C.dust}"/>`).join('')}<path d="M88 88l20 20" stroke="#BFD0D6" stroke-width="8" stroke-linecap="round"/>`),
    light: svg('0 0 120 120', `<path d="M42 14h36l-6 22H48z" fill="#E9B949"/><path d="M60 36L26 96h68z" fill="rgba(255,236,160,.35)"/><ellipse cx="60" cy="98" rx="40" ry="12" fill="#7FA8BA"/><path d="M36 98h48M44 94h32" stroke="#E9B949" stroke-width="3"/>`),
    pencil: svg('0 0 120 120', `<path d="M24 96l8-24 56-56 16 16-56 56z" fill="#E9B949"/><path d="M24 96l8-24 16 16z" fill="#F2D9B5"/><path d="M24 96l3-9 6 6z" fill="#22313A"/><path d="M88 16l16 16 6-6-16-16z" fill="#E0665F"/>`),
    check: svg('0 0 120 120', `<rect x="18" y="18" width="62" height="62" rx="6" fill="#163039" stroke="#5CC8D7" stroke-width="3"/><path d="M30 40h30v12h12M30 60h34" stroke="#E9B949" stroke-width="4" fill="none"/><circle cx="78" cy="78" r="24" fill="none" stroke="#BFD0D6" stroke-width="8"/><path d="M96 96l16 16" stroke="#BFD0D6" stroke-width="10" stroke-linecap="round"/>`),
    rock: svg('0 0 120 120', `<path d="M14 92l14-30 22-14 26 6 20 22 10 16z" fill="#8E9BA3"/><path d="M50 48l10 18 16-12M28 62l18 8" stroke="#6C7A82" stroke-width="3" fill="none"/><path d="M60 28l8-14 8 14-8 10z" fill="#DDEFF5" stroke="#9FD9E2" stroke-width="2"/><path d="M80 34l6-10 6 10-6 7z" fill="#DDEFF5" stroke="#9FD9E2" stroke-width="2"/><path d="M0 100h120" stroke="#C9B48A" stroke-width="10"/>`),
    water: svg('0 0 120 120', `<path d="M60 10C44 36 30 54 30 72a30 30 0 0 0 60 0c0-18-14-36-30-62z" fill="#5CC8D7"/><path d="M46 74a14 14 0 0 0 14 14" stroke="#E9F7FA" stroke-width="5" fill="none" stroke-linecap="round"/>`),
    etch: svg('0 0 120 120', `<rect x="16" y="56" width="88" height="40" fill="#7FA8BA"/><path d="M16 56h18v-14h14v14h16v-14h14v14h26" fill="#E9B949" stroke="#B8862A" stroke-width="2"/><path d="M48 20l8 18M70 20l-6 18" stroke="#5CC8D7" stroke-width="4" stroke-linecap="round" stroke-dasharray="4 5"/>`),
    island: svg('0 0 120 120', `<path d="M0 96h120v24H0z" fill="#2A8FA0" opacity=".5"/><path d="M28 92c-4-14 6-30 16-38 4-12 18-18 28-12 12 2 22 14 22 26 6 10 2 22-8 26-18 6-44 6-58-2z" fill="#4F8F5A"/><rect x="50" y="56" width="22" height="22" rx="3" fill="#163039" stroke="#E9B949" stroke-width="3"/><path d="M56 64h10M56 70h6" stroke="#E9B949" stroke-width="2"/>`),
    suit: null, wafer: null, chip: null, phone: null, car: null,
  };

  function quizArt(key) {
    if (key === 'wafer') return wafer({ id: 'qw', circuit: 1 });
    if (key === 'chip') return chip('none', 'qc');
    if (key === 'suit') return `<div class="person on-hood on-mask on-gloves on-boots blown" style="width:100%;height:100%">${person()}</div>`;
    return product[key] || misc[key] || '';
  }

  window.ART = { wafer, chip, HOT, person, partIcon, product, quizArt, C };
})();
