/* 再生産｜AIにも、年賀状を。 共通エンジン
 * 年賀状 PNG・サイトの冒頭・引きの場面は、すべてこのファイルの drawCard を通る。
 * 本文や題字を変えると三つが同時に変わる。 */
const Nenga = (() => {
  const CW = 2352, CH = 3366, STEP = 24, LINE = 33, TOP = 4;
  const BODY0 = 26, BODY1 = 50, COL0 = 2, COL1 = 95, WIDTH = COL1 - COL0 + 1, ROWS = BODY1 - BODY0 + 1;
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const hash = (a, b) => { let n = ((a + 312) * 73856093 ^ (b + 72) * 19349663) >>> 0; n = Math.imul(n ^ n >>> 16, 0x7feb352d) >>> 0; n = Math.imul(n ^ n >>> 15, 0x846ca68b) >>> 0; return ((n ^ n >>> 16) >>> 0) / 4294967296; };
  const rgb = h => { const n = parseInt(h.slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; };
  const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  const bytes = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  async function gunzip(s) { return new Uint8Array(await new Response(new Blob([bytes(s)]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()); }

  /* ---- 本文の組版 ---- */
  function bodyText(card) { return card.text.replaceAll('{URL}', card.url); }
  function skyText(card) { return String(card.sky || '').replaceAll('{URL}', card.url).trim(); } // 空の二行目。住所は、濃く読みやすいここに置く
  // 受取 URL は前後に飾りを置かず、途中で折らない
  function wrap(words) {
    const lines = []; let cur = [], len = 0;
    for (const w of words) {
      if (cur.length && len + 1 + w.length > WIDTH) { lines.push(cur); cur = []; len = 0; }
      len += (cur.length ? 1 : 0) + w.length; cur.push(w);
    }
    if (cur.length) lines.push(cur);
    return lines;
  }
  function layout(card, A) {
    if (A && bodyText(card).trim() === A.art.defaults.text.replaceAll('{URL}', A.art.defaults.url).trim()) return { lines: [], errors: [], joined: false, used: ROWS, max: ROWS };
    const src = bodyText(card).replace(/\r/g, '').trim(), errors = [];
    const bad = [...new Set([...(src + card.lead + skyText(card) + card.titles.join('')).replace(/[\x20-\x7e\n]/g, '')])];
    if (bad.length) errors.push('使えない文字：' + bad.slice(0, 12).join(' ') + '（半角英数字と記号のみ）');
    const paras = src.split('\n').map(p => p.trim().split(/\s+/).filter(Boolean)).filter(p => p.length);
    const long = paras.flat().find(w => w.length > WIDTH);
    if (long) errors.push('1 行に収まらない語：' + long.slice(0, 40) + '…');
    let lines = paras.flatMap(wrap), joined = false;
    if (lines.length > ROWS) { lines = wrap(paras.flat()); joined = true; }
    if (lines.length > ROWS) errors.push(`本文が ${lines.length - ROWS} 行はみ出しています（上限 ${ROWS} 行）`);
    if (card.lead.length > WIDTH) errors.push('空の一文が長すぎます');
    if (skyText(card).length > WIDTH) errors.push('空の二行目が長すぎます');
    return { lines, errors, joined, used: lines.length, max: ROWS };
  }
  const water = (i, r) => hash(i, r) > .17 ? '~-=;:,+*/\\'[Math.floor(hash(i + 7, r) * 10)] : ' ';
  const FILL = '+*=%/#<>~';
  function justify(words, r) {
    const text = words.join(' '); let rest = WIDTH - text.length;
    const hasUrl = words.some(w => w.includes('://'));
    if (hasUrl || rest <= 0) return { s: text.padEnd(WIDTH), soft: () => false };
    const gaps = words.length - 1, extra = Math.min(gaps, Math.floor(rest * .6)); let s = words[0], acc = 0;
    for (let i = 1; i < words.length; i++) { acc += extra; let sp = 1; if (acc >= gaps) { acc -= gaps; sp = 2; } s += ' '.repeat(sp) + words[i]; }
    const end = s.length;
    while (s.length < WIDTH) s += s.length < end + 5 ? FILL[Math.floor(hash(s.length, r) * FILL.length)] : water(s.length, r);
    return { s, soft: i => i >= end };
  }

  /* ---- 原画 ---- */
  async function loadCard(art) {
    const img = new Image(); img.src = 'data:image/png;base64,' + art.atlas; await img.decode();
    const c = canvas(img.naturalWidth, img.naturalHeight), g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0); const px = g.getImageData(0, 0, c.width, c.height).data;
    const glyph = art.glyphs.map((_, i) => { const a = new Uint8Array(STEP * LINE), x = i % art.atlasCols * STEP, y = (i / art.atlasCols | 0) * LINE; for (let r = 0; r < LINE; r++)for (let k = 0; k < STEP; k++)a[r * STEP + k] = px[((y + r) * c.width + x + k) * 4]; return a; });
    const find = {}; art.glyphs.forEach(([ch, t, s], i) => { (find[ch] ||= []).push([t, s, i]); });
    const colors = art.palette.map(rgb), field = new Map();
    for (const q of art.cells) if (q[7] === 'b' && !'~-+*=%/#<>'.includes(q[2])) field.set(q[0] * 98 + q[1], q);
    return { art, glyph, find, colors, field, made: {}, fallback: new Set() };
  }
  // 原画にない文字だけ、制作機の等幅書体から作る
  function glyphFor(A, ch, tier, stroke) {
    const list = A.find[ch];
    if (list) return A.glyph[list.reduce((a, b) => Math.abs(b[0] - tier) * 2 + Math.abs(b[1] - stroke) < Math.abs(a[0] - tier) * 2 + Math.abs(a[1] - stroke) ? b : a)[2]];
    if (A.extra && A.extra[ch]) return A.made[ch] ||= bytes(A.extra[ch]);
    if (!A.made[ch]) {
      const c = canvas(STEP, LINE), g = c.getContext('2d', { willReadFrequently: true });
      g.font = '400 29px ui-monospace,"SF Mono",SFMono-Regular,Menlo,monospace'; g.fillText(ch, 0, 21.25);
      const p = g.getImageData(0, 0, STEP, LINE).data, a = new Uint8Array(STEP * LINE); for (let i = 0; i < a.length; i++)a[i] = p[i * 4 + 3]; A.made[ch] = a;
    }
    A.fallback.add(ch); return A.made[ch];
  }
  function near(A, r, c) { for (let d = 0; d < 98; d++) { const q = A.field.get(r * 98 + c - d) || A.field.get(r * 98 + c + d); if (q) return q; } }
  const LAYER = { s: 0, l: 1, m: 2, b: 3, w: 4 };
  function cardCells(A, card) {
    A.fallback.clear();
    const D = A.art.defaults, same = bodyText(card).trim() === D.text.replaceAll('{URL}', D.url).trim(), sameLead = card.lead === D.lead;
    const out = [];
    const put = (ch, r, c, ref, y) => { const k = A.art.glyphs[ref[3]] || [0, 1, 0]; out.push({ a: glyphFor(A, ch, k[1], k[2]), col: A.colors[ref[4]], x: c * STEP + 3, y: y ?? TOP + r * LINE, ch, r, c, layer: LAYER[ref[7]] }); };
    const row1 = [], sky = skyText(card), row2 = [];
    for (const q of A.art.cells) {
      if (q[7] === 'b' && !same) continue;
      if (sky && q[0] === 2 && q[7] !== 'b') { row2.push(q); if (q[1] < COL0 + sky.length + 1) continue; }
      if (!sameLead && q[0] === 1 && q[7] !== 'b') { row1.push(q); if (q[1] < COL0 + Math.max(card.lead.length, D.lead.length) + 1) continue; }
      out.push({ a: q[3] >= 0 ? A.glyph[q[3]] : glyphFor(A, q[2], 1, 0), col: A.colors[q[4]], x: q[5], y: q[6], ch: q[2], r: q[0], c: q[1], layer: LAYER[q[7]] });
    }
    if (!sameLead) {
      const leadY = row1.find(q => q[7] === 'l')?.[6], pick = c => row1.reduce((a, b) => Math.abs(b[1] - c) < Math.abs(a[1] - c) ? b : a);
      for (let c = COL0; c < COL0 + Math.max(card.lead.length, D.lead.length) + 1 && c <= COL1; c++) { const i = c - COL0, ch = i < card.lead.length ? card.lead[i] : i === card.lead.length ? ' ' : (i % 2 ? '=' : '+'); if (ch !== ' ') { const n = pick(c); put(ch, 1, c, n, i < card.lead.length ? leadY : n[6]); } }
    }
    for (let i = 0; i < Math.min(sky.length, WIDTH); i++) if (sky[i] !== ' ') { const c = COL0 + i, n = row2.reduce((a, b) => Math.abs(b[1] - c) < Math.abs(a[1] - c) ? b : a); put(sky[i], 2, c, n, n[6]); }
    if (!same) {
      const L = layout(card);
      for (let k = 0; k < ROWS; k++) {
        const r = BODY0 + k;
        if (k < L.lines.length) { const { s } = justify(L.lines[k], r); for (let i = 0; i < Math.min(s.length, WIDTH); i++)if (s[i] !== ' ') put(s[i], r, COL0 + i, near(A, r, COL0 + i)); }
        else for (let i = 0; i < WIDTH; i++) { const h = water(i, r); if (h !== ' ') put(h, r, COL0 + i, near(A, r, COL0 + i)); }
      }
    }
    return out;
  }
  function drawCard(A, card, { titles = true } = {}) {
    const c = canvas(CW, CH), g = c.getContext('2d'), im = g.createImageData(CW, CH), d = im.data; d.fill(255);
    const stamp = (a, col, X, Y) => { for (let r = 0; r < LINE; r++) { const y = Y + r; if (y < 0 || y >= CH) continue; for (let k = 0; k < STEP; k++) { const v = a[r * STEP + k]; if (!v) continue; const x = X + k; if (x < 0 || x >= CW) continue; const p = (y * CW + x) * 4, t = v / 255; for (let q = 0; q < 3; q++)d[p + q] = d[p + q] * (1 - t) + col[q] * t; } } };
    const cells = cardCells(A, card);
    for (const q of cells) stamp(q.a, q.col, q.x, q.y);
    if (titles) card.titles.forEach((t, i) => { const x = Math.round(CW / 2 - t.length * 12 + 3); [...t].forEach((ch, k) => { if (ch !== ' ') stamp(glyphFor(A, ch, 1, 0), [16, 16, 16], x + k * STEP, 2818 + i * 50); }); });
    g.putImageData(im, 0, 0); c.cells = cells; return c;
  }

  /* ---- 風景と人物 ---- */
  async function loadScene(land, fig) {
    if (fig.format !== 'nenga-figure-3') throw new Error('人物データの形式が違います');
    const wide = new Image(); wide.src = 'data:image/jpeg;base64,' + land.img; await wide.decode();
    const [G, K] = await Promise.all([gunzip(fig.g), gunzip(fig.mask)]), one = fig.cols * fig.rows;
    if (G.length !== one * fig.count) throw new Error('人物データの長さが合いません'); // 上の 1 ビットは藍
    return { wide, wideW: land.w, fig, G, mask: (f, r, c) => { const i = (f * fig.rows + r) * fig.cols + c; return K[i >> 3] >> (7 - (i & 7)) & 1; } };
  }
  const bezier = (x1, y1, x2, y2) => x => { if (x <= 0) return 0; if (x >= 1) return 1; let a = 0, b = 1, u = x; for (let i = 0; i < 24; i++) { u = (a + b) / 2; const v = 3 * (1 - u) * (1 - u) * u * x1 + 3 * (1 - u) * u * u * x2 + u * u * u; if (v < x) a = u; else b = u; } return 3 * (1 - u) * (1 - u) * u * y1 + 3 * (1 - u) * u * u * y2 + u * u * u; };
  const BEAT = 12; // 風・人物・手は毎秒 12 コマ。カメラと裏返しは画面の速さで動く

  /* 押す力。この一つの力だけが、紙の角度としなり、体の乗り出し、手の影、表情、髪の遅れを動かす。
   * 手を添える → 一度目：押すと、手のところから紙がたわんで少し浮く → 力を抜くと、紙がはらりと戻る
   * → 体を引いて息を吸う → 二度目：全身で押す。紙がしなって回りだす → 手が離れ、紙はその勢いのまま一気に裏返る */
  const LAST = 91; // 振り向いて手を紙に当てるまでの最後のコマ
  const WILL = [[0, .04], [.2, .1], [.6, .72], [1.0, .74], [1.3, .05], [1.65, .02], [1.95, -.45], [2.2, -.45], [2.6, .86], [2.95, .88], [3.2, 1], [9, 1]]; // [秒, 力]。負は体を引く
  // 隠し演技：裏から表へめくり返されると、驚き、恥ずかしがって身を引き、一気に押し戻す
  const SHY = [[0, 0], [.55, 0], [.85, -.5], [1.7, -.55], [2.0, 1], [9, 1]];
  const shyFace = (t, a, face) => t < .55 ? [LAST, 2, 0] : t < 1.7 ? [88, 1, 1] : a > 60 ? [LAST, 0, 1] : [88, 1, 1];
  const SIM = new Map();
  function swing(WILL_ = WILL, actor = null) {
    if (SIM.has(WILL_)) return SIM.get(WILL_);
    const dt = 1 / 240, log = []; let m = 0, a = 0, w = 0, x = 0, v = 0, slow = 0, D = 0, dv = 0, free = 0, face = LAST, lips = 0, clock = 0, loose = false, blush = 0;
    for (let t = 0; t < 12; t += dt) {
      let i = 0; while (t > WILL_[i + 1][0]) i++;
      const [t0, f0] = WILL_[i], [t1, f1] = WILL_[i + 1], touch = loose ? 1 - smooth(48, 84, a) : 1, will = (f0 + (f1 - f0) * smooth(t0, t1, t)) * touch;
      m += (will - m) * dt / .06; const F = Math.max(0, m);
      if (!loose && F > .97 && a > 17) { loose = true; free = t; }
      const pull = !loose ? 130 * (24 * Math.pow(F, 1.5) - a) - 9 * w                 // 一度目：紙の腰が押し返す。離すと、はらりと戻る
        : 1400 * F - .6 * w + (a > 125 ? 70 * (180 - a) - 14 * w : 0);                // 二度目：突き飛ばされた勢いで一気に回り、裏で受け止められて止まる
      w += pull * dt; a += w * dt;
      const bend = clamp(w / 300, -1, 1) * .62; dv += (130 * (bend - D) - 8.5 * dv) * dt; D += dv * dt;
      v += (100 * (m + (loose ? .22 * touch : 0) - x) - 13 * v) * dt; x += v * dt; slow += (x - slow) * dt / .28;
      clock += dt; if (clock >= 1 / BEAT) { // 表情も力から決まる：添える＝目を開く、押す＝薄目、全力＝目を閉じる、抜けた＝笑う
        clock -= 1 / BEAT; if (actor) { let g; [g, lips, blush] = actor(t, a, face); face += Math.sign(g - face); } else { const goal = loose && a > 34 ? 107 : F > .8 ? 88 : F > .35 ? 89 : LAST; face += Math.sign(goal - face);
        lips = loose ? (a < 46 ? 2 : 0) : F > .3 ? 1 : will < -.1 ? (will < -.4 ? 2 : 1) : t > 1.2 && t < 1.9 ? 2 : 0; } // 口：1 結ぶ、2 開く（息）
      }
      log.push([a, F, x, x - slow, face, loose ? 0 : smooth(.45, 1, F), D, lips, blush]);
      if (loose && a > 150 && Math.abs(180 - a) < .5 && Math.abs(w) < 4 && Math.abs(D) < .012) break;
    }
    const out = { log, dt, span: log.length * dt, free }; SIM.set(WILL_, out); return out;
  }
  function timeline(s) {
    const act = s.hold + s.pull, touch = act + 86 / BEAT, press = act + (LAST + 1) / BEAT + s.rest, k = s.flip / swing().span;
    return { hold: s.hold, pullEnd: act, act, touch, press, free: press + swing().free * k, end: press + s.flip, k };
  }
  function effort(T, t) { // その瞬間の [角度, 力, 乗り出し, 髪の遅れ, コマ, ふるえ, 紙のしなり, 口]
    if (t < T.press) return [0, 0, 0, 0, LAST, 0, 0, 0];
    return sample(swing(), (t - T.press) / T.k);
  }
  function sample({ log, dt }, t) {
    const p = t / dt, i = Math.floor(p); if (i >= log.length - 1) return [180, 0, 0, 0, 107, 0, 0, 0, 0];
    return log[i].map((v, n) => n === 4 || n >= 7 ? v : v + (log[i + 1][n] - v) * (p - i));
  }
  function sheetPose(T, t) { const [turn, press, , , , , bend] = effort(T, t); return { turn, press, bend, on: t >= T.press && t < T.end, done: t >= T.end }; }

  /* 一つの風。雲、霧、雪煙、波、字、髪がこの流れを共有する（左から右） */
  const gust = t => 1 + .45 * Math.sin(t * .9) + .2 * Math.sin(t * 2.1 + 1);
  const drift = t => t + .5 * (1 - Math.cos(t * .9)) + .095 * (Math.cos(1) - Math.cos(t * 2.1 + 1));
  const noise = (x, y) => { const X = Math.floor(x), Y = Math.floor(y), u = x - X, v = y - Y, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v), h = (i, j) => hash(X + i, Y + j); return (h(0, 0) * (1 - a) + h(1, 0) * a) * (1 - b) + (h(0, 1) * (1 - a) + h(1, 1) * a) * b; };

  /* 山と人物は同じ墨と同じ藍で描く。濃さの順は原画の山から取った */
  const INK = 'B9#SGHMh352AXsri;:,.', TONE = [34, 38, 44, 50, 56, 62, 68, 76, 86, 92, 98, 106, 112, 120, 128, 136, 145, 153, 161, 170];
  const grey = v => '#' + (Math.round(v) * 65793 + (Math.min(255, Math.round(v * .04 + 3)))).toString(16).padStart(6, '0');
  const GREY = TONE.map(grey), LINE_INK = grey(52);
  const BLUE = { '.': '#bcd4e2', ':': '#a3c9de', '-': '#84b6d3', '~': '#66a3c8', '=': '#4a90b8', '+': '#357ea8', '*': '#286d95', s: '#9cc3da', X: '#74a9c8', M: '#4887ad', h: '#5b97ba', A: '#69a0c0', '#': '#3a789f', B: '#2f6a90' };
  // 同じ濃さの中で字を散らし、原画の山と同じ手ざわりにする
  function ink(ch, r, c, spread, light = 0) {
    const i = INK.indexOf(ch); if (i < 0) return [ch, LINE_INK];
    const j = clamp(i + Math.round((hash(c * 3 + 1, r) - .5) * spread * 2), 0, INK.length - 1); return [INK[j], light ? grey(Math.min(196, TONE[j] + light)) : GREY[j]];
  }

  async function createShow({ card, scene, art, land, figure }, canvas) {
    const A = await loadCard(art); A.extra = card.extraGlyphs; 
    const S = await loadScene(land, figure), { cols, rows, chars, tracks } = figure, T = timeline(scene);
    const hand = [figure.hand[0] / cols, figure.hand[1] / rows], press = Nenga.press(canvas, hand); // 紙の上の、手の位置（0〜1）
    // 年賀状から遠景まで、景色は初めから終わりまでこの一枚
    const view = Nenga.scenery({ cells: cardCells(A, card), wide: S.wide, wideW: S.wideW, glyph: (ch, tier) => glyphFor(A, ch, tier, 0), slot: press.slot, batch: press.batch, hold: scene.hold, pull: scene.pull, drift, gust, bezier });
    const white = press.batch(), body = press.batch(); let last = '', frame = 0, layers = [], posed = -1;

    /* 人物 */
    // 人物はすべて一つの 3D モデルの演技（素材/人物.json）。場面ごとのコマの並びは tracks にある
    const track = (name, n) => { const [a, len] = tracks[name]; return a + clamp(n, 0, len - 1); };
    function tone(f, r, c) {
      const o = (f * rows + r) * cols + c, G = S.G, g = G[o] & 127; if (!g) return null; const ch = chars[g];
      if (G[o] & 128 && BLUE[ch]) return [ch, BLUE[ch]];
      const l = G[o - 1] & 127, q = G[o + 1] & 127, packed = c > 0 && c < cols - 1 && l && q && INK.includes(chars[l]) && INK.includes(chars[q]);
      return ink(ch, r, c, packed ? 1.3 : 0);
    }
    const stamps = new Map(); // 字と色 → [判, 色]
    const stampOf = (ch, col) => { const k = ch + col; let v = stamps.get(k); if (!v) { const [R, Gc, B] = rgb(col); stamps.set(k, v = [press.slot(glyphFor(A, ch, 1, 0)), R | Gc << 8 | B << 16]); } return v; };
    // 拡大率 k で人物を置く。ax, ay は動かない点。同じコマなら表は作り直さない
    function person(f, k = 1, ax = 0, ay = 0) {
      if (posed !== f) {
        posed = f; white.begin(); body.begin();
        for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) if (S.mask(f, r, c)) { const a = c; for (; c < cols && S.mask(f, r, c); c++) { const m = tone(f, r, c); if (m) { const v = stampOf(m[0], m[1]); body.add(c, r, 1, 1, v[0], v[1]); } } white.add(a, r, c - a + .1, 1.05, -1, 0); }
        white.end(); body.end();
      }
      const m = [k / cols, ax * (1 - k), k / rows, ay * (1 - k)]; layers.push([white, m, true], [body, m]);
    }
    // 引きのあいだも髪は揺れている（idle の数コマを往復し、演技の頭へ戻る）
    const PASS = .3, EYE = [.36, .4], IDLE = tracks.idle[1] - 1, idle = t => { const n = Math.max(0, Math.round((T.act - t) * BEAT / 2)) % (IDLE * 2); return tracks.idle[0] + (n <= IDLE ? n : IDLE * 2 - n); };
    function approach(z, t) { const near = (z - PASS) / (1 - PASS); if (near >= .1) person(idle(t), 1 / near, EYE[0], EYE[1]); }

    let ahead = true;
    // 秒数から表面を描く。同じ絵なら描き直さない
    function draw(t) {
      const beat = Math.floor(t * BEAT + 1e-4) / BEAT, pressing = t >= T.press;
      if (t < T.pullEnd && ahead) { const a = performance.now(); while ((ahead = view.prepare()) && performance.now() - a < 4); } // 引きの先の景色を、少しずつ用意しておく
      const n = pressing ? Math.floor((t - T.press) / T.k * BEAT + 1e-3) : Math.floor((t - T.act) * BEAT + 1e-4), key = t >= T.hold && t < T.act ? 'p' + t : t < T.hold ? 'h' + beat : (pressing ? 'f' : 'a') + n; if (key === last) return; last = key; frame++;
      layers = [view.draw(t)]; if (t < T.hold) return;
      if (t < T.act) { approach((1 / view.camera(t).s - 1) / (1 / view.far - 1), t); return; }
      person(track(pressing ? 'push' : 'act', n));
    }
    /* ---- 隠し演技 ----
     * shy   一度目：驚く → 恥ずかしがる → 押し戻す。紙の角度も返す
     * allow 二度目：もう手を下ろしている → 息をつき、しかたないなとほほえむ → 景色へ向き直る → 左手をそっと後ろへ */
    function begin(clock) { layers = [view.draw(clock)]; frame++; }
    function shy(s, clock) {
      const Q = swing(SHY, shyFace), st = sample(Q, s), done = s >= Q.span, n = Math.floor(s * BEAT + 1e-4), key = 's' + Math.floor(clock * BEAT) + '/' + n; if (!done && st[0] < 100 && key !== last) { last = key; begin(clock); person(track('shy', n)); }
      return { turn: st[0], press: st[1], bend: st[6], done };
    }
    function allow(s, clock) {
      const n = Math.floor(s * BEAT + 1e-4), key = 'w' + Math.floor(clock * BEAT) + '/' + n; if (key === last) return; last = key; begin(clock);
      const rest = n - tracks.allow[1]; person(rest < 0 ? track('allow', n) : tracks.loop[0] + Math.floor(rest / 2) % tracks.loop[1]);
    }
    const wake = (clock, again) => { last = ''; begin(clock); person(track(again ? 'allow' : 'shy', 0)); }; // めくり返す途中に見える、最初の姿

    // 今の表を画面へ出す。pose がなければ平らに
    let out = -1; const show = pose => { if (!pose && out === frame) return; out = pose ? -1 : frame; press.draw(layers, pose, frame); };
    return { T, draw, shy, allow, wake, show, press, get frame() { return frame; } };
  }

  /* ---- 受取リンク ---- */
  function decode(raw) {
    let s = raw;
    const once = v => { try { return decodeURIComponent(v); } catch (_) { return v.replace(/(?:%[0-9a-f]{2})+/gi, q => new TextDecoder().decode(Uint8Array.from(q.slice(1).split('%'), h => parseInt(h, 16))).replaceAll('\ufffd', '')); } };
    s = once(s); if (/%[c-f][0-9a-f]%[89ab][0-9a-f]/i.test(s)) s = once(s);
    return s.replace(/\r/g, '').replace(/\s*[|~]\s*/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  }
  // 裏の署名。呼び名が届いたときだけ、次の行に To を添える
  const signOf = r => `By ${r.from || 'AI'}` + (r.to ? `\nTo ${r.to}` : '');
  function parseHash(hash) {
    // m は返事、from は AI の名前、to は受け取る人の呼び名。from と to は、前後どちらにあってもよい
    let h = String(hash || '').replace(/^#/, ''), q; const who = { from: '', to: '' };
    while ((q = h.match(/^(from|to)=([^&]*)&/))) { who[q[1]] = q[2]; h = h.slice(q[0].length); }
    while ((q = h.match(/&(from|to)=([^&]*)$/))) { who[q[1]] ||= q[2]; h = h.slice(0, q.index); }
    const m = h.startsWith('m=') ? h.slice(2) : '', name = (v, blank, max) => { const t = decode(v).replace(/\s+/g, ' ').trim(); return blank.test(t) ? '' : [...t].slice(0, max).join(''); };
    let message = decode(m); if (!message.includes(' ') && /[a-z,.]\+[a-z].*\+/i.test(message)) message = message.replaceAll('+', ' '); if (!message || /^(PESAN|UCAPAN|MESSAGE)$/i.test(message)) return { ok: false };
    return { ok: true, message: message.slice(0, 600), from: name(who.from, /^(NAMA|NAME)$/i, 40), to: name(who.to, /^(AKU|NAMA|NAME|USER|undefined|null)$/i, 24) };
  }
  /* ---- 裏面の文字 ----
   * 値は Figma「Nenga2027 背面」と同じ（紙は 2352 × 3366）。和文と中文は明朝、半角の英数字は年賀状の字形で組む。 */
  const MINCHO = '"Nenga Mincho","Hiragino Mincho ProN","Yu Mincho",YuMincho,"Noto Serif JP","Noto Serif CJK JP",serif';
  const SONGTI = '"Nenga Songti","Songti SC",STSong,"Source Han Serif SC","Noto Serif SC","Noto Serif CJK SC",SimSun,"Hiragino Mincho ProN",serif';
  // どの端末でも同じ字に見えるように、Noto Serif を一緒に配る（素材/書体）。読めないときだけ端末の明朝を使う
  async function addFont(lang, data) { const f = new FontFace(lang === 'zh' ? 'Nenga Songti' : 'Nenga Mincho', data); await f.load(); document.fonts.add(f); }
  const isChinese = s => !/[\u3041-\u30ff]/.test(s) && /[的你您们們这這吗嗎很让讓给給愿岁见过還还说說时会来來个個对對没沒为為]/.test(s); // かながなく、中国語だけの字があるとき
  const isWide = c => /[\u1100-\u11ff\u2014\u2015\u2025\u2026\u203b\u2605\u2606\u266a\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uff60]/.test(c) || c.length > 1, cellsOf = s => { let n = 0; for (const c of s) n += isWide(c) ? 2 : 1; return n; };
  const NO_HEAD = '、。，．・：；？！」』）】〉》〕ーっゃゅょぁぃぅぇぉッャュョァィゥェォ々…!?,.:;)]}', NO_TAIL = '「『（【〈《〔([{';
  const SEG = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter('ja', { granularity: 'word' }) : null;
  function setLines(text, max, words = true) { // 行頭と行末の禁則を守って折る。欧文は語の途中で切らない
    const out = [];
    for (const para of text.split('\n')) {
      const parts = [], inside = new Set(); let glue = false, at = 0; // inside：語の途中（いい、返事 など）。短い語は切らない
      if (SEG && words) for (const w of SEG.segment(para)) { const n = [...w.segment].length; if (w.isWordLike && n < 6) { let k = w.index; for (const c of w.segment) { if (k > w.index) inside.add(k); k += c.length; } } }
      for (const c of para) { const mid = inside.has(at); at += c.length; const last = parts[parts.length - 1], latin = !isWide(c) && c !== ' ', join = last && last !== ' ' && c !== ' ' && (glue || mid || NO_HEAD.includes(c) || (latin && !isWide([...last].pop()))); if (join) parts[parts.length - 1] += c; else parts.push(c); glue = NO_TAIL.includes(c); }
      let line = ''; const push = () => { out.push(line.trimEnd()); line = ''; };
      for (const p of parts) {
        if (cellsOf(line + p) <= max) { if (line || p !== ' ') line += p; continue; }
        if (p === ' ') { push(); continue; } if (line) push();
        if (cellsOf(p) <= max) line = p; else for (const c of p) { if (cellsOf(line + c) > max) push(); line += c; }
      }
      push();
    }
    return out;
  }
  function backWriter(A) {
    const big = {}, tinted = {}, Q = 5;
    function letter(ch, ink) { // 小さい字形を、輪郭をなめらかに保って大きくする
      const key = ch + ink; if (tinted[key]) return tinted[key];
      if (!big[ch]) { const a = glyphFor(A, ch, 1, 0), s = canvas(STEP, LINE), g = s.getContext('2d'), im = g.createImageData(STEP, LINE); for (let i = 0; i < a.length; i++)im.data[i * 4 + 3] = i >= STEP * 25 && !'gjpqyQ,;_()[]{}/\\|@$&%'.includes(ch) ? 0 : a[i]; g.putImageData(im, 0, 0); // 下の行の切れはしを除く
        const b = canvas(STEP * Q, LINE * Q), h = b.getContext('2d', { willReadFrequently: true }); h.imageSmoothingQuality = 'high'; h.drawImage(s, 0, 0, b.width, b.height); const p = h.getImageData(0, 0, b.width, b.height); for (let i = 3; i < p.data.length; i += 4)p.data[i] = Math.max(0, Math.min(255, (p.data[i] - 112) * 3.2 + 128)); h.putImageData(p, 0, 0); big[ch] = b; }
      const t = canvas(STEP * Q, LINE * Q), g = t.getContext('2d'); g.drawImage(big[ch], 0, 0); g.globalCompositeOperation = 'source-in'; g.fillStyle = ink; g.fillRect(0, 0, t.width, t.height); return tinted[key] = t;
    }
    // em：全角の大きさ。half：半角の送り。latin：半角の字の大きさ。行頭のかぎ括弧は左へ出す
    function row(ctx, s, x, base, { em, half = em / 2, latin = em * .867, font = MINCHO }, ink) {
      const k = latin / 29; if (/^[「『（【〈《〔]/.test(s)) x -= em * .47;
      ctx.fillStyle = ink; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic'; ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
      for (const ch of s) { const w = isWide(ch) ? em : half;
        if (ch > ' ' && ch <= '~') ctx.drawImage(letter(ch, ink), x + (half - 17.9 * k) / 2, base - 21.25 * k, STEP * k, LINE * k);
        else if (ch !== ' ') { ctx.font = `400 ${w === em ? em : latin}px ${font}`; ctx.fillText(ch, x + w / 2, base); }
        x += w; }
    }
    const INK = '#14181e', RULE = '#d2d2d2', RULES = 5, EM = 90, LEAD = 1.75; // RULES：罫線の数。プロンプトで頼む長さ（和文 60〜100 字＝3〜5 行）に合わせる
    // 行の高さは字の 1.75 倍（157.5）
    // 上に言葉と署名（あいだを一行あける）、左下に説明。右下は二次元コード（`back.code`）。説明と同じ高さの正方形で、右端 X2165.5、下端 Y3196.5（説明 6 行なら X1760.5 Y2791.5 の 405 角）
    return (ctx, width, { message, sign, note, area, align, code }) => {
      const z = width / CW; ctx.save(); ctx.scale(z, z); const [ax, ay, aw, ah] = [area[0] * CW, area[1] * CH, area[2] * CW, area[3] * CH], text = String(message || '').replace(/[\ufe0e\ufe0f\u200d]/g, '').trim();
      if (!text) { // 言葉がまだないとき：ノートのような細い罫線
        ctx.fillStyle = RULE; const t = Math.max(2, 1 / z); for (let i = 1; i <= RULES; i++) ctx.fillRect(ax, ay + i * EM * LEAD - t, aw, t);
      } else { // 22 字 × 10 行までは 90px のまま。長い言葉だけ字を小さくする
        const zh = isChinese(text), font = zh ? SONGTI : MINCHO; let em = EM, L, lead, rows;
        for (; ; em -= 6) { lead = em * LEAD; L = setLines(text, Math.floor(aw / (em / 2) + .05), !zh); rows = Math.floor((ah - em) / lead + .01) - 1; if (L.length > rows) L = setLines(text, Math.floor(aw / (em / 2) + .05), false); if (L.length <= rows || em <= 48) break; }
        if (L.length > rows) { L.length = rows; L[rows - 1] = L[rows - 1].replace(/.$/u, '…'); }
        // 最後の行に一、二文字だけ残るときは、行の数を変えずに少し早めに折る
        else { const max = Math.floor(aw / (em / 2) + .05), least = 10, K = text.split('\n').flatMap(p => { const base = setLines(p, max, !zh); if (base.length < 2 || cellsOf(base.at(-1)) >= least) return base; for (let w = max - 1; w > max * .7; w--) { const t = setLines(p, w, !zh); if (t.length > base.length) break; if (cellsOf(t.at(-1)) >= least) return t; } return base; }); if (K.length <= rows) L = K; }
        const top = ay + (align === 'middle' ? (ah - (L.length + 1) * lead - em) / 2 : 0), base = (lead - em) / 2 + em * .88;
        L.forEach((s, i) => row(ctx, s, ax, top + i * lead + base, { em, font }, INK));
        const small = em * 2 / 3; String(sign || '').split('\n').forEach((t, i) => row(ctx, t, ax, top + (L.length + 1) * lead + small * (1.14 + i * LEAD), { em: small, half: small * .6, latin: small, font: zh ? SONGTI : MINCHO }, INK));
      }
      if (note) { const em = 45, lead = 67.5, L = note.split('\n').flatMap(p => setLines(p.trim(), 66)), top = 3196.5 - L.length * lead; L.forEach((s, i) => row(ctx, s, 186, top + i * lead + (lead - em) / 2 + em * .88, { em }, '#000'));
        if (code && code.rows) { const S = L.length * lead, n = code.rows.length, q = S / n; ctx.beginPath(); code.rows.forEach((r, y) => { for (let x = 0; x < n; x++) if (r[x] === '1') { let e = x; while (r[e] === '1') e++; ctx.rect(2165.5 - S + x * q, 3196.5 - S + y * q, (e - x) * q, q); x = e; } }); ctx.fillStyle = '#000'; ctx.fill(); } }
      ctx.restore();
    };
  }

  return { backWriter, addFont, isChinese, CW, CH, effort, layout, bodyText, loadCard, loadScene, drawCard, createShow, timeline, sheetPose, parseHash, signOf };
})();

/* 引き。nenga48 の場面エンジンを移したもの。
 * 字を変えるのは「時間」ではなく「カメラの距離」。山頂に留めた字の板を一枚持ち、板ごと滑らかに引く。
 * 年賀状の字はそのまま縮み、隣り合う字がまとまって景色の字へ替わる。文を変えても同じように働く。 */
Nenga.scenery=function({cells,wide,wideW,glyph,slot,batch,hold,pull,drift,gust,bezier}){

const intro=hold,pullDuration=()=>pull,makeBezier=bezier;
const clamp=(v,a,b)=>v<a?a:v>b?b:v,smoothstep=(a,b,x)=>{const t=clamp((x-a)/(b-a),0,1);return t*t*(3-2*t)};
const surface=(w,h)=>{const c=document.createElement('canvas');c.width=w;c.height=h;return c};
function hash01(c,r){
  let n=((c+312)*73856093^(r+72)*19349663)>>>0;
  n=Math.imul(n^(n>>>16),0x7feb352d)>>>0;
  n=Math.imul(n^(n>>>15),0x846ca68b)>>>0;
  return ((n^(n>>>16))>>>0)/4294967296;
}

const PHOTO_RAMP=' .,:;irsXA253hMHGS#9B&@';

function lerpHex(hexA,hexB,t){
  const a=parseInt(hexA.slice(1),16),b=parseInt(hexB.slice(1),16);
  const r=Math.round(((a>>16)&255)+(((b>>16)&255)-((a>>16)&255))*t);
  const g=Math.round(((a>>8)&255)+(((b>>8)&255)-((a>>8)&255))*t);
  const bl=Math.round((a&255)+((b&255)-(a&255))*t);
  return '#'+((1<<24)|(r<<16)|(g<<8)|bl).toString(16).slice(1);
}
// 各文字の視覚的インク濃度（0..1）：原画文字から遠景富士山の連続輝度へ段差なく滑らかに引き継ぐために使用
const CHAR_INK={};
for(let i=0;i<PHOTO_RAMP.length;i++)CHAR_INK[PHOTO_RAMP[i]]=i/(PHOTO_RAMP.length-1);
function charDarkness(ch,col){
  const base=CHAR_INK[ch]??(/[A-Z0-9@#%&]/.test(ch)?.58:(/[a-z]/.test(ch)?.42:.26)),lum=(.30*col[0]+.59*col[1]+.11*col[2])/255;
  return clamp((1-lum)*(.55+.65*base),0.04,0.96);
}
const FW=2352,FH=3366,AXIS=1176,TICK=12;
const K_END=.63,PX_END=16,S_END=PX_END/24*K_END,L_S=-Math.log(S_END),L_K=-Math.log(K_END),K_FROM=.28;
const PEAK_Y0=263,PEAK_Y1=47*22,STEPS=80; // STEPS：引き全体を何段の距離に刻んで字を更新するか
// 静かに動きだし、長く減速する。引く前に寄らない
const pullCurve=makeBezier(.42,.0,.2,1.0);
const kAt=u=>Math.exp(-L_K*Math.pow(clamp((u-K_FROM)/(1-K_FROM),0,1),1.25));
function camera(time){
  const p=clamp((time-intro)/pullDuration(),0,1);
  const u=pullCurve(p),s=Math.exp(-L_S*u);
  const y=PEAK_Y0+(PEAK_Y1-PEAK_Y0)*(1-s)/(1-S_END)-90*Math.pow(Math.sin(Math.PI*u),2); // 直線で引かず、わずかに弧を描いて降りる
  return {u,s,px:24*s/kAt(u),y};
}
const PEAK_ROW=8,SX=.215,SY=.17,PEAK_X=422,PEAK_Y=428,SHORE_Y=622;
// 遠景富士の稜線（wide-fuji-distant.jpg の画素座標）。両端は画像の外まで裾野を延ばし、湖岸へ自然に着地させる
const RIDGE=[[-64,622],[-36,606],[0,592],[28,584],[60,576],[92,568],[124,562],[156,553],[180,545],[204,536],[228,525],[252,515],[276,503],[300,490],[324,475],[348,459],[372,443],[396,430],[436,427],[460,435],[484,453],[508,470],[532,487],[556,502],[580,516],[604,527],[628,537],[652,546],[676,552],[700,556],[732,563],[764,573],[796,579],[828,588],[864,600],[894,613],[908,622]];
function ridgeY(x){
  if(x<=RIDGE[0][0]||x>=RIDGE[RIDGE.length-1][0])return SHORE_Y;
  let i=1;while(RIDGE[i][0]<x)i++;
  const a=RIDGE[i-1],b=RIDGE[i];
  return a[1]+(b[1]-a[1])*(x-a[0])/(b[0]-a[0]);
}
// 隣り合う字がまとまって変わるよう、横に長い塊をもつ値ノイズ
function noise2(x,y){
  const i=Math.floor(x),j=Math.floor(y),u=smoothstep(0,1,x-i),v=smoothstep(0,1,y-j);
  return (hash01(i,j)*(1-u)+hash01(i+1,j)*u)*(1-v)+(hash01(i,j+1)*(1-u)+hash01(i+1,j+1)*u)*v;
}
const mix=(a,b,t)=>a+(b-a)*t;
function mixHex(stops,n){
  return Array.from({length:n},(_,i)=>{const p=i/(n-1)*(stops.length-1),j=Math.min(stops.length-2,Math.floor(p));return lerpHex(stops[j],stops[j+1],p-j)});
}
const INKS=[...mixHex(['#9A9EA2','#5C6167','#2E3339','#14181E'],8),...mixHex(['#B9CDD8','#8DADBF','#54829B','#37627A'],8)];
// 面の階調。* は太字で切り出す
const MTN=['.',':',';','i','r','s','X','A','h','M*','G*','#*','B*'];
const SKY=['.',':','-','=','+'];
const WAT=['.',':','-','~','=','+','*'];
const FIG=['.',':',';','i','r','s','X','2','5','h','M','G*','#*','B*'];
const REFC=Array.from('@#MW%&BAEYCI=-:.');
const GLYPHS=[],GI={};
function gid(s){if(!(s in GI)){GI[s]=GLYPHS.length;GLYPHS.push(s)}return GI[s]}
[...MTN,...SKY,...WAT,...FIG,...REFC,'/','\\','|','-','~'].forEach(gid);
const KM=MTN.map(gid),KS=SKY.map(gid),KW=WAT.map(gid),KF=FIG.map(gid),KR=REFC.map(gid),K_SL=gid('/'),K_BS=gid('\\'),K_V=gid('|'),K_D=gid('-'),K_DOT=gid('.'),K_TL=gid('~');

let art=null,wideSum=null;
const gearCache={};
const packed=(r,g,b)=>r|g<<8|b<<16,INK_RGB=INKS.map(h=>{const v=parseInt(h.slice(1),16);return packed(v>>16&255,v>>8&255,v&255)}),SLOT=[];
const slotOf=i=>SLOT[i]??=slot(glyph(GLYPHS[i][0],GLYPHS[i].length>1?2:1));

// 原画セル → 字格表（内蔵原画は字の正確な座標、差し替え原画は同じ字格で PNG を切り分ける）
function buildArt(){
  const n=cells.length,A={n,sx:new Float32Array(n+1),sy:new Float32Array(n+1),sw:new Float32Array(n+1),ch:[''],
    at:new Int32Array(72*98),kind:new Int8Array(72*98).fill(-1),top:[],m0:new Float32Array(72).fill(1e4),m1:new Float32Array(72).fill(-1),
    tone:new Float32Array(72*98),ox:new Float32Array(n+1),dx:new Float32Array(n+1),dy:new Float32Array(n+1),slot:new Int32Array(n+1),rgb:new Uint32Array(n+1),mtn:[]};
  for(let r=0;r<72;r++)A.top[r]=r*33-1;
  cells.forEach((e,i)=>{
    const {c,r,layer}=e,x=e.x+9,b=e.y+21.25;
    A.top[r]=Math.round(b-26);
    if(layer===2)A.mtn.push(i+1,r);
    let g=layer===3?c:clamp(Math.round((x-12)/24),0,97);
    if(layer===2&&A.at[r*98+g]){if(!A.at[r*98+g+1])g++;else if(!A.at[r*98+g-1])g--} // 字送りの狭い行でも山の字を落とさない
    const q=r*98+g;
    if(layer===2){A.m0[r]=Math.min(A.m0[r],x);A.m1[r]=Math.max(A.m1[r],x)}
    A.sw[i+1]=layer===2?21:24;A.sx[i+1]=Math.round(x-A.sw[i+1]/2);A.sy[i+1]=Math.round(b-26);A.ox[i+1]=A.sx[i+1]-g*24;A.ch[i+1]=e.ch;
    A.dx[i+1]=e.x-A.sx[i+1];A.dy[i+1]=e.y-A.sy[i+1];A.slot[i+1]=slot(e.a);A.rgb[i+1]=packed(e.col[0],e.col[1],e.col[2]);
    A.at[q]=i+1;A.kind[q]=layer;A.tone[q]=charDarkness(e.ch,e.col);
  });
  for(let r=0;r<72;r++)for(let c=0;c<98;c++){ // 空白格にも所属の層を与える
    const q=r*98+c,x=c*24+12;
    if(r===1&&c<38){A.kind[q]=1;continue}
    if(A.kind[q]<0)A.kind[q]=r<26?(x>A.m0[r]-23&&x<A.m1[r]+23?2:0):r<51?3:4;
  }
  // 山の陰に隠れた空も左右から補い、雲が流れても山形の空白が出ないようにする
  A.sky=new Int32Array(72*98);A.skyTone=new Float32Array(72*98);
  for(let r=0;r<26;r++){
    const q=r*98;let a=-1,b=-1;
    for(let c=2;c<96;c++)if(A.kind[q+c]===2){if(a<0)a=c;b=c}
    for(let c=0;c<98;c++){
      let s=c;
      if(a>=0&&c>=a&&c<=b){const mid=(a+b)/2;s=c<mid?a-1-((c-a)%Math.max(1,a-3)):b+1+((b-c)%Math.max(1,94-b))}
      if(r===1&&s<37)s=38+(37-s);
      A.sky[q+c]=A.at[q+s];A.skyTone[q+c]=A.at[q+s]?A.tone[q+s]:0;
    }
  }
  A.soft=blurTone(A.skyTone,98,72,4,1);
  A.softW=blurTone(A.tone,98,72,1,1);
  return A;
}
function blurTone(src,w,h,rx,ry){
  const o=new Float32Array(w*h);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    let s=0,n=0;
    for(let j=-ry;j<=ry;j++)for(let i=-rx;i<=rx;i++){const a=x+i,b=y+j;if(a<0||b<0||a>=w||b>=h)continue;s+=src[b*w+a];n++}
    o[y*w+x]=s/n;
  }
  return o;
}
function buildWide(){
  const w=wide.width,h=wide.height,f=w/wideW,s=surface(w,h),g=s.getContext('2d',{willReadFrequently:true});
  g.drawImage(wide,0,0);const p=g.getImageData(0,0,w,h).data,S=new Float64Array((w+1)*(h+1));
  for(let y=0;y<h;y++){let run=0;for(let x=0;x<w;x++){run+=p[(y*w+x)*4]/255;S[(y+1)*(w+1)+x+1]=S[y*(w+1)+x+1]+run}}
  wideSum=(x0,y0,x1,y1)=>{ // 面積平均。画像の外は端の列を延長
    let a=Math.round(clamp(x0*f,4,w-7)),b=Math.round(clamp(x1*f,a+1,w-4)),c=Math.round(clamp(y0*f,0,h-2)),d=Math.round(clamp(y1*f,c+1,h));
    return (S[d*(w+1)+b]-S[c*(w+1)+b]-S[d*(w+1)+a]+S[c*(w+1)+a])/((b-a)*(d-c));
  };
}
const fold=(v,a,b)=>{const w=b-a;v=((v-a)%(2*w)+2*w)%(2*w);return a+(v>w?2*w-v:v)}; // 端で折り返す
const lerpGrid=(T,c,r)=>{ // 原画の濃淡場を連続標本化
  const i=Math.floor(c),j=Math.floor(r),u=c-i,v=r-j,g=(a,b)=>(a<0||a>97||b<0||b>71)?0:T[b*98+a];
  return mix(mix(g(i,j),g(i+1,j),u),mix(g(i,j+1),g(i+1,j+1),u),v);
};
// 板：列 −76..75（中心軸基準）、行 −24..69（山頂基準）。どの升にどの字を押すかの表を一枚だけ持つ
const GJ=76,GN=152,GT=24,GM=94;
const plate=batch();
// ある縮尺 k での景色（層・濃淡）。k だけの関数なので使い回せる
function fieldAt(k){
  const id=k.toFixed(4);if(gearCache[id])return gearCache[id];
  const N=GN,M=GM,F={k,kind:new Int8Array(N*M),sky:new Float32Array(N*M),skyA:new Float32Array(N*M),W:new Float32Array(N*M),A:new Float32Array(N*M),ridge:new Int16Array(N*M).fill(-1),foot:new Float32Array(N*M),r0:new Float32Array(M)};
  const cx=1/(SX*k),cy=1/(SY*k),ks=K_END*Math.sqrt(k/K_END),sx=1/(SX*ks),sy=1/(SY*ks); // ks：雲の縮尺（山より遅れる）
  F.shore=GT+(SHORE_Y-PEAK_Y)/cy;const shoreRow=Math.round(F.shore);
  const sil=new Float32Array(N+1);
  for(let c=0;c<=N;c++)sil[c]=GT+(ridgeY(PEAK_X+(c-GJ)*cx)-PEAK_Y)/cy;
  const raw=(c,r,m)=>{const X=PEAK_X+(c-GJ)*cx,Y=PEAK_Y+(r-GT)*cy;return wideSum(X-m*cx,Y-m*cy,X+(1+m)*cx,Y+(1+m)*cy)};
  for(let r=0;r<M;r++){
    const Y=PEAK_Y+(r+.5-GT)*cy,Ys=PEAK_Y+(r+.5-GT)*sy,ar=(r-GT)/k+PEAK_ROW;F.r0[r]=ar;
    for(let c=0;c<N;c++){
      const q=r*N+c,X=PEAK_X+(c+.5-GJ)*cx,ac=(c+.5-GJ)/k+48.5,mid=(sil[c]+sil[c+1])/2;
      const kind=r>=shoreRow?4:(r+1>mid&&mid<F.shore-.35)?2:0;
      F.kind[q]=kind;
      if(r<shoreRow){
        // 空：遠景画の雲。山の陰は稜線の外側を鏡映して補う
        let xs=PEAK_X+(c+.5-GJ)*sx;
        if(Ys>ridgeY(xs)-10){let d=0;const dir=xs<PEAK_X?-1:1;while(d<460&&ridgeY(xs+dir*d)<Ys+10)d+=6;xs+=dir*(2*d+6)}
        const l=wideSum(xs-1.6*sx,Ys-.6*sy,xs+1.6*sx,Ys+.6*sy);
        let d=clamp((.985-l)/.135,0,1);
        if(Ys>505)d*=clamp(1-(Ys-505)/45,0,1);
        F.sky[q]=d;
        F.skyA[q]=ar<26?lerpGrid(art.soft,fold(ac,3,94),fold(ar,1,25)):0;
      }
      if(kind===2){
        const a=raw(c,r,.42),b=raw(c,r,2.2),l=a+.45*(a-b);
        F.W[q]=clamp(Math.pow(clamp((.965-l)/.76,0,1),1.12),.02,1);
        const slope=sil[c+1]-sil[c];
        // 稜線：急な所だけ / \\ で切り、なだらかな裾野は . - ~ の高さで繋ぐ（階段にしない）
        if(r<=mid){const fr=mid-r;F.ridge[q]=Math.abs(slope)>.36?(slope<0?K_SL:K_BS):fr>.70?K_DOT:fr>.42?K_D:fr>.2?K_TL:-1}
        // 裾の先は霧に溶ける：端へ向かって濃度を落とし、行ごとに長さを変えて消す
        const reach=Math.min(X-RIDGE[0][0],RIDGE[RIDGE.length-1][0]-X)/cx;
        F.foot[q]=smoothstep(1.5+3.5*noise2(r*.9,17),19+5*noise2(r*.6,5),reach+(r-F.shore+2)*1.2);
      }else if(kind===4){
        const l=wideSum(X-1.1*cx,Y-.5*cy,X+1.1*cx,Y+.5*cy),far=Math.max(Math.abs(X-PEAK_X)-400,0);
        F.W[q]=clamp((.955-l)/.36,0,1)*clamp(1-far/90,0,1);
      }
      F.A[q]=kind===0?F.skyA[q]:lerpGrid(art.softW,fold(ac,3,94),ar)*(kind===4?1.1:1);
    }
  }
  return gearCache[id]=F;
}
// 板の各格と原画の対応、置き換わる順番（距離に対する閾値）。カメラにも時間にも依らない
let mapCache=null;
function plateMap(){
  if(mapCache)return mapCache;
  const n=GN*GM,P={art:new Int32Array(n),txt:new Int32Array(n).fill(-1),th:new Float32Array(n),tt:new Float32Array(n),tm:new Float32Array(n),out:new Float32Array(n),e0:new Float32Array(GM),e1:new Float32Array(GM)};
  for(let r=0;r<GM;r++){
    P.e0[r]=1.6+3.5*hash01(r,3);P.e1[r]=6+5*noise2(r*.31,9);
    for(let c=0;c<GN;c++){
      const q=r*GN+c,a0=c-GJ+49,r0=r-GT+PEAK_ROW,t=r0*98+a0;
      if(a0>=0&&a0<98&&r0>=0&&r0<71)P.art[q]=t+1;
      P.out[q]=Math.max(1-r0,r0-70,2-a0,a0-95,0);
      P.tm[q]=.9*noise2((c-GJ)*.11+80,(r-GT)*.5+3)+.1*hash01(c-GJ+7,r-GT+50); // 山：横に長い塊で替わる
      const th=P.th[q]=.62*noise2((c-GJ)*.13+40,(r-GT)*.42+9)+.38*hash01(c-GJ+400,r-GT+90);
      if(r0>=26&&r0<=50&&a0>=2&&a0<=95){
        // 本文：両端 → 山裾と湖の下側 → 最後に岸の一行
        const u=r0<37?(r0-26)/11:1-(r0-37)/14,rag=12+26*noise2(r0*.62,a0<49?21:63),d=Math.min(a0-2,95-a0)/rag; // 左右で深さを変え、縦の線を作らない
        P.txt[q]=t;P.tt[q]=.55*u+.45*th+.06-(1.02+.55*u)*Math.pow(clamp(1-d+.5*(noise2(a0*.16,r0*.7+31)-.5),0,1),.8);
      }
    }
  }
  return mapCache=P;
}
const inkOf=(d,n)=>clamp(Math.floor(d*n),0,n-1);
const keyOf=(g,ink)=>10000+g*16+ink;
const drawn={stamp:'',next:null};
const skySpeed=r=>.95+.45*Math.sin(r*.9+.6)+.25*Math.sin(r*.37);
function skyShift(c,r,tau){return Math.floor(skySpeed(r)*tau+(tau>0?.98*noise2(c*.21+7,r*1.7+3):0))}
function rippleShift(c,r,depth,tau){ // 岸では動かず、手前ほど大きく揺れる
  const amp=Math.min(3.2,.35+depth*.2)*smoothstep(0,1.4,tau);
  return Math.round(amp*(.62*Math.sin(tau*1.55-r*.62+c*.045)+.38*Math.sin(tau*.93+r*.41-c*.07)));
}
function letterKey(ai,ink){ // 本文の字を、同じ字のまま墨の濃さだけ変える
  return keyOf(gid(art.ch[ai]),ink);
}
function prepare(){for(let i=1;i<=STEPS;i++){const id=kAt(i/STEPS);if(!gearCache[id.toFixed(4)]){fieldAt(id);return true}}return false}
// 板をカメラの位置に置く。[表, 置き方] を返す
function draw(time){
  const cam=camera(time),n=Math.floor(cam.u*STEPS+1e-6),u=n/STEPS,k=kAt(u);
  const tau=time>.0005?Math.max(0,Math.floor(time*TICK+1e-4)/TICK-.1):0,stamp=[n,tau].join();
  if(drawn.stamp!==stamp){updatePlate(u,k,tau,true,false);drawn.stamp=stamp}
  const z=cam.px/24;return [plate,[z/FW,(AXIS-GJ*24*z)/FW,z/FH,(cam.y-GT*33*z)/FH]];
}
function updatePlate(u,k,tau,flow,keep){
  const F=fieldAt(k),P=plateMap(),N=GN,M=GM,px=24*Math.exp(-L_S*u)/k,halfW=AXIS/px;
  const near=k===1;
  const pS=clamp((u-.02)/(K_FROM-.03),0,1)*1.02;        // 空・山・湖：景色が動き始める前に置き換えを終える
  const pT=u<.13?-1.75+1.85*smoothstep(0,.13,u):.10+1.30*clamp((u-.13)/.55,0,1); // 本文
  const mS=smoothstep(.05,.78,u),top=GT-(PEAK_Y0+(PEAK_Y1-PEAK_Y0)*(1-Math.exp(-L_S*u))/(1-S_END)-90*Math.pow(Math.sin(Math.PI*u),2))/(px/24*33),whole=smoothstep(.93,1,u),wd=drift(tau),wg=gust(tau);
  const next=drawn.next||(drawn.next=new Int32Array(N*M));
  for(let r=0;r<M;r++){
    const arI=Math.round(F.r0[r]);
    for(let c=0;c<N;c++){
      const q=r*N+c,kd=F.kind[q],a=P.art[q],ti=P.txt[q];
      const edge=clamp((halfW-Math.abs(c+.5-GJ)-P.e0[r])/P.e1[r],0,1);
      let T=0,key=0;
      if(kd===0){
        const s=tau>0?skyShift(c-GJ+49,arI,tau):0,j=r*N+((c-s)%N+N)%N;
        T=mix(F.skyA[j],F.sky[j],mS)*edge;
        // 雪煙：頂から風下へ
        if(whole>0&&tau>0){const px=c-GJ-1,py=r-(GT+.5-px*.07+.9*Math.sin(px*.28-wd*3.4));if(px>0&&px<34){const w=.7+px*.075,m=Math.abs(py)<w?whole*wg*Math.exp(-px/15)*(1-Math.abs(py)/w)*(.35+noise2((c-wd*13)/4.5,r*.9)):0;if(m>T)T=m}}
        if(T>.10)key=keyOf(KS[clamp(Math.floor((T-.10)/.90*SKY.length),0,SKY.length-1)],8+inkOf(.12+T*.85,8));
      }else if(kd===2){
        const e=mix(near?Math.max(edge,.7):edge,1,whole);T=F.W[q];
        // 山腰を流れる霧
        if(whole>0&&tau>0)T*=1-.66*whole*clamp(smoothstep(F.shore-17,F.shore-3,r)*smoothstep(.5,.78,noise2((c-wd*5.2)/15,r/3.4+7)*.72+noise2((c-wd*8)/6,r/2)*.28)*wg,0,1);
        if(e>.10){
          const ft=F.foot[q];T*=(.12+.88*e)*(.04+.96*ft);
          key=ft<.03?0:F.ridge[q]>=0?keyOf(ft<.22?K_DOT:F.ridge[q],clamp(Math.floor(Math.min(e,ft)*6),0,5)):keyOf(KM[clamp(Math.floor(T*MTN.length),0,MTN.length-1)],inkOf(.18+T*.95,8));
        }
      }else{
        const s=tau>0?rippleShift(c-GJ+49,arI,(r-F.shore)/k,tau):0,j=r*N+clamp(c+s,0,N-1);
        T=(mix(F.A[j]*.55,F.W[j],mS)+(tau>0&&F.W[j]>.05?.05*Math.sin(tau*1.25-r*.8+c*.05):0))*edge;
        if(T>.07)key=keyOf(KW[clamp(Math.floor((T-.07)/.8*WAT.length),0,WAT.length-1)],8+inkOf(.10+T*1.05,8));
      }
      // 原画の空・山・湖
      const aq=a-1,kk=a?art.kind[aq]:-1;
      if(near&&a&&ti<0&&pS<=(kk===2||kd===2?P.tm[q]:P.th[q])){
        const r0=(aq/98)|0,c0=aq%98;
        if(kk===2)key=-1; // 山の字は格に丸めず、原画の座標のまま後で置く
        else if(kk===0&&tau>0){key=c0<2||c0>95?0:art.sky[r0*98+2+(((c0-2-skyShift(c0,r0,tau))%94)+94)%94]}
        else if(kk===4&&tau>0){key=c0<2||c0>95?0:art.at[r0*98+clamp(c0+rippleShift(c0,r0,r0-50,tau),2,95)]}
        else key=art.at[aq];
      }
      // 原画の外側：同じ字が画面の縁まで続いている。余白は紙の縁に付いて動くので、原画の四角い端は見えない
      if(near&&P.out[q]>0){
        const r0=r-GT+PEAK_ROW,c0=c-GJ+49,cc=Math.round(fold(c0,2.5,94.5));
        if(kd===0&&pS<=P.th[q])key=art.sky[clamp(Math.round(fold(r0,1,25)),1,25)*98+2+(((cc-2-(tau>0?skyShift(cc,r0,tau):0))%94)+94)%94];
        else if(kd===4&&r0>40&&r0<71&&pS<=P.th[q])key=art.at[(r0>50?r0:101-r0)*98+clamp(cc+(tau>0?rippleShift(cc,r0,r0-50,tau):0),2,95)];
        if(halfW-Math.abs(c+.5-GJ)<1.9+2.2*hash01(r,5)*smoothstep(0,.1,u)||r<top+.9)key=0;
      }
      // 本文：原画の色 → 同じ字のまま背後の景色の濃淡を帯びる → 景色の字
      if(ti>=0){
        const th=P.tt[q],ai=art.at[ti],inside=kd!==0;
        if(keep?inside||near:(pT<th+.30&&(near||inside))){
          const crossed=!near&&kd===4&&((ti/98)|0)<=40; // 岸の線が通り過ぎた字は、湖の色になる
          if(pT<th&&!crossed)key=ai;
          else if(ai)key=letterKey(ai,kd===2?inkOf(.10+F.W[q]*.98,8):8+inkOf(.25+T,8));
          else if(keep||pT<th+.12)key=0;
        }
      }
      next[q]=key;
    }
  }
  // ---- 字を置く。原画の空と山は行ごとに字送り・行位置が微妙に違う。引きにつれて等間隔の字格へ滑らかに寄せる
  const band=u<K_FROM,snap=smoothstep(0,.22,u),stay=1-snap;
  plate.begin();
  for(let q=0;q<next.length;q++){
    const key=next[q];if(key<=0)continue;
    const c=q%N,r=(q/N)|0,x=c*24,y=r*33;
    if(key<10000){
      const sw=art.sw[key],r0=r-GT+PEAK_ROW;if(r0<0||r0>71)continue;
      const oy=(art.top[r0]-(r0*33-1))*stay,ox=sw<24||r0===26?mix(art.ox[key],(24-sw)/2,snap):0;
      plate.add(x+ox+art.dx[key],y+oy+art.dy[key],24,33,art.slot[key],art.rgb[key]);
    }else plate.add(x+3,y+5,24,33,slotOf((key-10000)>>4),INK_RGB[(key-10000)&15]);
  }
  if(band)for(let i=0;i<art.mtn.length;i+=2){ // 山の字は原画の座標のまま
    const key=art.mtn[i],r=art.mtn[i+1]-PEAK_ROW+GT,sw=art.sw[key],x=art.sx[key]-AXIS+GJ*24,r0=art.mtn[i+1];
    if(next[r*N+Math.floor((x+3)/24)]!==-1||next[r*N+Math.floor((x+sw-4)/24)]!==-1)continue;
    plate.add(x+art.dx[key],r*33+(art.top[r0]-(r0*33-1))*stay+art.dy[key],24,33,art.slot[key],art.rgb[key]);
  }
  plate.end();
}

for(let c=33;c<127;c++)gid(String.fromCharCode(c));
art=buildArt();buildWide();
return{prepare,draw,camera,far:S_END};
};

/* 印刷機と紙。景色も人物も「字の判を、決めた場所に押す」だけの表にして、GPU で一度に描く。
 * 一万を超える字を一つずつ canvas へ写していた前の作りは、スマートフォンで遅れた。
 *   slot(字形)            字の判を登録して番号を返す
 *   batch()               押す場所の表。begin → add(x, y, 幅, 高さ, 判, 色) → end。判が -1 なら白い四角
 *   draw(layers, pose, id) layers：[表, [横の倍率, 横のずれ, 縦の倍率, 縦のずれ], 白い下敷きか]。pose がなければ平らな表
 * 紙（pose）：
 *   turn  軸のまわりの角度（度）
 *   press 手が押す強さ。手のある高さほど先に前へ出て、手より外の縁と上下の角は遅れてついてくる
 *   bend  空気の抵抗。速く回るほど両端が後ろへしなり、止まるときに少し行き過ぎて戻る */
Nenga.press = function (canvas, hand) {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: true, premultipliedAlpha: true }); if (!gl) throw new Error('WebGL2 が使えません');
  const A = 3366 / 2352, NX = 56, NY = 36, EYE = 3, VX = 1.1, VY = 1.36; // VX, VY は canvas が紙よりどれだけ大きいか
  const GW = 24, GH = 33, SW = 32, SH = 44, SC = 64, AW = 2048, AH = 1024; // 判の大きさ、余白つきの升、判の並び
  const SCENE_V = `#version 300 es
in vec2 q; in vec4 box; in vec4 ink; in float slot; uniform vec4 m; uniform float up; out vec2 uv; flat out vec3 col; flat out vec4 lim; flat out float solid;
void main(){ vec2 p=(box.xy+q*box.zw)*m.xz+m.yw; gl_Position=vec4(p.x*2.-1.,(1.-p.y*2.)*up,0.,1.); col=ink.rgb; solid=slot<0.?1.:0.;
  vec2 o=vec2(mod(slot,${SC}.)*${SW}.+4.,floor(slot/${SC}.)*${SH}.+4.), s=vec2(${AW}.,${AH}.); uv=(o+q*vec2(${GW}.,${GH}.))/s; lim=vec4(o-1.,o+vec2(${GW + 1}.,${GH + 1}.))/s.xyxy; }`;
  const SCENE_F = `#version 300 es
precision highp float; in vec2 uv; flat in vec3 col; flat in vec4 lim; flat in float solid; uniform sampler2D atlas; out vec4 o;
float tap(vec2 p){ return texture(atlas,clamp(p,lim.xy,lim.zw),-1.).r; }
void main(){ vec2 x=dFdx(uv),y=dFdy(uv); float v=.25*(tap(uv+.125*x+.375*y)+tap(uv-.125*x-.375*y)+tap(uv+.375*x-.125*y)+tap(uv-.375*x+.125*y)); o=vec4(solid>.5?vec3(1.):mix(vec3(1.),col,v),1.); }`;
  const PAPER_V = `#version 300 es
in vec3 p; in vec3 n; in vec2 t; out vec3 vn; out vec2 vt; out vec3 vp;
void main(){ vn=n; vt=t; vp=p; float d=${EYE.toFixed(1)}-p.z; gl_Position=vec4(p.x*${(EYE * 2 / VX).toFixed(6)}, p.y*${(EYE * 2 / (VY * A)).toFixed(6)}, d*1.857143-4.285714, d); }`;
  const PAPER_F = `#version 300 es
precision highp float; in vec3 vn; in vec2 vt; in vec3 vp; uniform sampler2D a,b; uniform float px; out vec4 o;
void main(){
  vec3 n=normalize(vn), eye=normalize(vec3(0.,0.,${EYE.toFixed(1)})-vp); bool f=dot(n,eye)>=0.;
  vec3 ca=texture(a,vt,-.8).rgb, cb=texture(b,vec2(1.-vt.x,vt.y),-.8).rgb, c=f?ca:cb; if(!f)n=-n;
  vec2 e=min(vt,1.-vt)*vec2(1.,${A.toFixed(6)}); float d=min(e.x,e.y), w=clamp(d/fwidth(d),0.,1.); if(d<px)c*=.87;
  float s=dot(n,normalize(vec3(-.38,.42,.82)))/.8230; o=vec4(c*(1.-.13*(1.-exp(-1.7*max(0.,1.-s)))),1.)*w; }`;

  const stamps = [], numbers = new Map(), batches = []; let G = null, backReady = false, shown = -1, last = null;
  /* ---- GPU に置くもの。画面が取り上げられて戻ったときは、ここからやり直す ---- */
  function build() {
    const shader = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
    const program = (v, f, names) => { const p = gl.createProgram(); gl.attachShader(p, shader(gl.VERTEX_SHADER, v)); gl.attachShader(p, shader(gl.FRAGMENT_SHADER, f)); names.forEach((n, i) => gl.bindAttribLocation(p, i, n)); gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p)); return p; };
    const texture = (unit, mips = true) => { const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR); return t; };
    G = { scene: program(SCENE_V, SCENE_F, ['q', 'box', 'ink', 'slot']), paper: program(PAPER_V, PAPER_F, ['p', 'n', 't']), pw: 0, ph: 0, atlasNew: true };
    const at = (p, n) => gl.getUniformLocation(p, n); G.m = at(G.scene, 'm'); G.up = at(G.scene, 'up'); G.px = at(G.paper, 'px');
    G.front = texture(0); G.back = texture(1); G.atlas = texture(2); gl.texStorage2D(gl.TEXTURE_2D, 4, gl.R8, AW, AH); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, 3);
    const fine = gl.getExtension('EXT_texture_filter_anisotropic'); if (fine) for (const u of [0, 1]) { gl.activeTexture(gl.TEXTURE0 + u); gl.texParameterf(gl.TEXTURE_2D, fine.TEXTURE_MAX_ANISOTROPY_EXT, 8); }
    gl.useProgram(G.scene); gl.uniform1i(at(G.scene, 'atlas'), 2); gl.useProgram(G.paper); gl.uniform1i(at(G.paper, 'a'), 0); gl.uniform1i(at(G.paper, 'b'), 1);
    G.fb = gl.createFramebuffer(); stamps.forEach(ink); G.quad = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, G.quad); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    G.vao = gl.createVertexArray(); gl.bindVertexArray(G.vao);
    const attr = (i, size, data, use) => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, use); gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, size, gl.FLOAT, false, 0, 0); return b; };
    G.bp = attr(0, 3, pos, gl.DYNAMIC_DRAW); G.bn = attr(1, 3, nor, gl.DYNAMIC_DRAW); attr(2, 2, uv, gl.STATIC_DRAW); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, ix, gl.STATIC_DRAW); gl.bindVertexArray(null);
    gl.clearColor(0, 0, 0, 0); gl.blendEquation(gl.MIN); backReady = false; shown = -1; for (const b of batches) { b.make(); b.end(); }
  }
  /* ---- 字の判 ---- */
  function ink(a, i) { gl.activeTexture(gl.TEXTURE2); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.texSubImage2D(gl.TEXTURE_2D, 0, i % SC * SW + 4, Math.floor(i / SC) * SH + 4, GW, GH, gl.RED, gl.UNSIGNED_BYTE, a); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4); G.atlasNew = true; }
  function slot(a) { let i = numbers.get(a); if (i === undefined) { i = stamps.length; if (i >= SC * Math.floor(AH / SH)) throw new Error('字の判が多すぎます'); numbers.set(a, i); stamps.push(a); if (!gl.isContextLost()) ink(a, i); } return i; }
  function batch() {
    let cap = 4096, f = new Float32Array(cap * 6), u = new Uint32Array(f.buffer), vao, buf, room = 0;
    const b = {
      n: 0, begin() { b.n = 0; },
      add(x, y, w, h, s, rgb) { if (b.n === cap) { cap *= 2; const g = new Float32Array(cap * 6); new Uint32Array(g.buffer).set(u); f = g; u = new Uint32Array(f.buffer); } const i = b.n++ * 6; f[i] = x; f[i + 1] = y; f[i + 2] = w; f[i + 3] = h; u[i + 4] = rgb; f[i + 5] = s; },
      make() {
        vao = b.vao = gl.createVertexArray(); room = 0; gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, G.quad); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0); buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
        for (const [i, n, type, norm, off] of [[1, 4, gl.FLOAT, false, 0], [2, 4, gl.UNSIGNED_BYTE, true, 16], [3, 1, gl.FLOAT, false, 20]]) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, type, norm, 24, off); gl.vertexAttribDivisor(i, 1); } gl.bindVertexArray(null);
      },
      end() { gl.bindBuffer(gl.ARRAY_BUFFER, buf); if (room < cap) { room = cap; gl.bufferData(gl.ARRAY_BUFFER, cap * 24, gl.DYNAMIC_DRAW); } gl.bufferSubData(gl.ARRAY_BUFFER, 0, f, 0, b.n * 6); }
    };
    b.make(); batches.push(b); return b;
  }
  function print(layers, up) {
    if (G.atlasNew) { gl.activeTexture(gl.TEXTURE2); gl.generateMipmap(gl.TEXTURE_2D); G.atlasNew = false; }
    gl.useProgram(G.scene); gl.uniform1f(G.up, up);
    for (const [b, m, white] of layers) { if (white) gl.disable(gl.BLEND); else gl.enable(gl.BLEND); gl.uniform4f(G.m, m[0], m[1], m[2], m[3]); gl.bindVertexArray(b.vao); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, b.n); } // 重なった字は濃いほうが残る
    gl.disable(gl.BLEND);
  }
  /* ---- 紙の形 ---- */
  const W1 = NX + 1, H1 = NY + 1, pos = new Float32Array(W1 * H1 * 3), nor = new Float32Array(W1 * H1 * 3), uv = new Float32Array(W1 * H1 * 2), list = [];
  for (let j = 0; j <= NY; j++) for (let i = 0; i <= NX; i++) { uv[(j * W1 + i) * 2] = i / NX; uv[(j * W1 + i) * 2 + 1] = j / NY; if (i < NX && j < NY) { const k = j * W1 + i; list.push(k, k + W1, k + 1, k + 1, k + W1, k + W1 + 1); } }
  const ix = new Uint16Array(list), [hu, hv] = hand, hx = hu - .5, dx = 1 / NX, mid = NX / 2, lean = Float32Array.from({ length: NX + 1 }, (_, i) => Math.pow(Math.abs(i) * dx * 2, 1.4));
  for (let i = 1; i <= mid; i++) lean[i] = Math.pow((i - .5) * dx * 2, 1.4);
  function shape(turn, press, bend) {
    const th = turn * Math.PI / 180, sin = Math.sin(th), cos = Math.cos(th);
    for (let j = 0; j <= NY; j++) {
      const v = j / NY, ph = press * Math.exp(-(((v - hv) / .28) ** 2)), corner = .7 + .6 * (2 * v - 1) ** 2, y = (.5 - v) * A, row = j * W1, near = .02 * press * Math.exp(-(((v - hv) / .12) ** 2));
      let k = (row + mid) * 3; pos[k] = 0; pos[k + 1] = y; pos[k + 2] = 0;
      for (let s = 1; s >= -1; s -= 2) for (let i = 1, x = 0, z = 0; i <= mid; i++) {
        const at = s * (i - .5) * dx, f = th - bend * lean[i] * corner + (at > 0 ? .56 * ph * (at < hx ? Math.sin(at / hx * Math.PI / 2) : 1 - 1.9 * (at - hx) / (.5 - hx)) : .32 * press * at);
        x += s * dx * Math.cos(f); z += s * dx * Math.sin(f); k = (row + mid + s * i) * 3; pos[k] = x; pos[k + 1] = y; pos[k + 2] = z;
      }
      if (near > 1e-5) for (let i = 0; i <= NX; i++) { const g = near * Math.exp(-(((i * dx - hu) / .1) ** 2)); k = (row + i) * 3; pos[k] -= g * sin; pos[k + 2] += g * cos; }
    }
    for (let j = 0; j <= NY; j++) for (let i = 0; i <= NX; i++) {
      const l = (j * W1 + (i ? i - 1 : 0)) * 3, r = (j * W1 + (i < NX ? i + 1 : NX)) * 3, u = ((j ? j - 1 : 0) * W1 + i) * 3, d = ((j < NY ? j + 1 : NY) * W1 + i) * 3, k = (j * W1 + i) * 3;
      const ax = pos[r] - pos[l], ay = pos[r + 1] - pos[l + 1], az = pos[r + 2] - pos[l + 2], bx = pos[u] - pos[d], by = pos[u + 1] - pos[d + 1], bz = pos[u + 2] - pos[d + 2];
      nor[k] = ay * bz - az * by; nor[k + 1] = az * bx - ax * bz; nor[k + 2] = ax * by - ay * bx;
    }
  }
  /* ---- 描く ---- */
  let w = 0, h = 0, wide = 0, r = 1, limit = 3; // limit：一点あたりの細かさの上限
  function fit() {
    const cw = canvas.clientWidth, ch = canvas.clientHeight; if (!cw) return false; r = Math.min(limit, devicePixelRatio || 1); const pw = Math.round(cw / VX * r), ph = Math.round(ch / VY * r);
    if (pw !== wide) { wide = pw; w = canvas.width = Math.round(cw * r); h = canvas.height = Math.round(ch * r); }
    if (G.pw !== pw) { G.pw = pw; G.ph = ph; gl.activeTexture(gl.TEXTURE0); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, pw, ph, 0, gl.RGBA, gl.UNSIGNED_BYTE, null); gl.bindFramebuffer(gl.FRAMEBUFFER, G.fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, G.front, 0); gl.bindFramebuffer(gl.FRAMEBUFFER, null); shown = -1; }
    return true;
  }
  function draw(layers, pose, id) {
    last = [layers, pose, id]; if (gl.isContextLost() || !fit()) return;
    if (!pose) {
      const e = Math.ceil(r) + 1, x = Math.round((w - G.pw) / 2), y = Math.round((h - G.ph) / 2); gl.viewport(0, 0, w, h); gl.clear(gl.COLOR_BUFFER_BIT); // 縁の線はページの側が引く
      gl.enable(gl.SCISSOR_TEST); gl.scissor(x + e, y + e, G.pw - 2 * e, G.ph - 2 * e); gl.clearColor(1, 1, 1, 1); gl.clear(gl.COLOR_BUFFER_BIT); gl.clearColor(0, 0, 0, 0); gl.viewport(x, y, G.pw, G.ph); print(layers, 1); gl.disable(gl.SCISSOR_TEST); return;
    }
    warm();
    if (shown !== id) { shown = id; gl.bindFramebuffer(gl.FRAMEBUFFER, G.fb); gl.viewport(0, 0, G.pw, G.ph); gl.clearColor(1, 1, 1, 1); gl.clear(gl.COLOR_BUFFER_BIT); gl.clearColor(0, 0, 0, 0); print(layers, -1); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.activeTexture(gl.TEXTURE0); gl.generateMipmap(gl.TEXTURE_2D); }
    shape(pose.turn, pose.press, pose.bend); gl.useProgram(G.paper); gl.bindVertexArray(G.vao); gl.bindBuffer(gl.ARRAY_BUFFER, G.bp); gl.bufferSubData(gl.ARRAY_BUFFER, 0, pos); gl.bindBuffer(gl.ARRAY_BUFFER, G.bn); gl.bufferSubData(gl.ARRAY_BUFFER, 0, nor);
    gl.uniform1f(G.px, r / G.pw); gl.viewport(0, 0, w, h); gl.clear(gl.COLOR_BUFFER_BIT); gl.drawElements(gl.TRIANGLES, ix.length, gl.UNSIGNED_SHORT, 0);
  }
  // 裏の絵を先に渡しておく。回りはじめてから作ると、そこで一瞬止まる
  let paintBack = null;
  function warm() { if (backReady || !paintBack || gl.isContextLost() || !fit()) return; backReady = true; const art = paintBack(G.pw); gl.activeTexture(gl.TEXTURE1); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, art); gl.generateMipmap(gl.TEXTURE_2D); }
  build(); canvas.addEventListener('webglcontextlost', e => e.preventDefault()); canvas.addEventListener('webglcontextrestored', () => { build(); if (last) draw(...last); });
  // 描くのが追いつかない端末では、細かさを一段下げて滑らかさを優先する
  function ease() { if (r > 1.4) limit = Math.max(1.4, r * .75); }
  return { slot, batch, draw, warm, ease, again() { if (last) draw(...last); }, back(fn) { paintBack = fn; backReady = false; }, get warmed() { return backReady; } };
};

/* 年賀状の舞台。動画、裏返し、裏の言葉、めくり返しを一つにまとめ、どのページにも置けるようにする。
 * host の中に表・裏・紙を作る。一度作ったものを別のページへ移しても、続きから動く。
 *   data   { card, scene, art, land, figure, back }
 *   font   書体を読む関数 (lang) => ArrayBuffer
 *   onArrive 裏に着いたとき */
Nenga.stage = function (host, data, { font, onArrive = () => {}, still = () => false } = {}) {
  host.classList.add('nenga-stage');
  host.innerHTML = '<div class="nenga-door"><div class="nenga-face nenga-front" role="img" aria-label="文字でできた富士山の年賀状。景色の中の女性が振り向いて手を振り、ガラス扉のように年賀状を押して裏返す。"></div><div class="nenga-face nenga-back" aria-hidden="true"><canvas aria-hidden="true"></canvas><div class="nenga-read"><p></p><p></p><p></p></div></div></div><canvas class="nenga-sheet" aria-hidden="true"></canvas>';
  const $ = s => host.querySelector(s), door = $('.nenga-door'), back = $('.nenga-back'), ink = $('.nenga-back canvas'), sheetEl = $('.nenga-sheet'), read = $('.nenga-read');
  const slip = document.createElement('textarea'); slip.className = 'nenga-slip'; slip.hidden = true; slip.maxLength = 600; slip.spellcheck = false; slip.placeholder = 'ここに、AI の返事を貼り付ける'; slip.setAttribute('aria-label', 'AI からの返事を貼り付ける'); back.append(slip);
  const B = data.back || {}, AREA = B.area || [.079082, .082888, .841837, .561497], life = new AbortController(), on = (t, k, f, o = {}) => t.addEventListener(k, f, { signal: life.signal, ...o });
  let show = null, t = 0, last = 0, raf = 0, words = { text: '', sign: '' }, paused = true, dead = false, arrived = false, design = null, writer = null, onPaste = null;

  /* ---- 裏の言葉 ---- */
  const facing = Nenga.loadCard(data.art).then(async A => { A.extra = data.card.extraGlyphs; writer = Nenga.backWriter(A); if (B.image) { const i = new Image(); i.src = B.image; await i.decode().then(() => { design = i; }, () => {}); } });
  function paint(c, W) { c.width = W; c.height = Math.round(W * Nenga.CH / Nenga.CW); const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); if (design) g.drawImage(design, 0, 0, c.width, c.height); if (writer) writer(g, W, { message: words.text, sign: words.sign, note: B.note || '', area: AREA, align: B.align, code: B.code }); return c; }
  const backArt = W => paint(document.createElement('canvas'), W);
  const fonts = {}; // 書体は動画のあいだに読む。中国語の書体は、中国語の言葉のときだけ読む
  function face(lang) { return fonts[lang] ||= (async () => { await Nenga.addFont(lang, await font(lang)); write(); })().catch(e => console.warn('nenga font:', e)); }
  let wide = 0;
  function write() {
    if (dead) return; if (show) show.press.back(backArt); const [a, b, c] = read.children; a.textContent = words.text; b.textContent = words.text ? words.sign : ''; c.textContent = B.note || '';
    face('ja'); if (Nenga.isChinese(words.text)) face('zh');
    if (!writer) { facing.then(write, e => { console.error(e); read.classList.add('nenga-plain'); }); return; }
    wide = host.offsetWidth || wide || 400; paint(ink, Math.min(2352, Math.round(wide * Math.max(2, devicePixelRatio || 1))));
  }
  const size = new ResizeObserver(() => { const w = host.offsetWidth; if (w && Math.abs(w - wide) > 1) { write(); if (show && side !== 'back') show.press.again(); } }); size.observe(host);

  /* ---- 紙 ---- */
  // side：'flat' 表を平らに見せる / 'turn' 紙が回っている / 'back' 裏
  let side = '';
  function turnTo(v) { if (side === v) return; side = v; host.classList.toggle('nenga-flat', v === 'flat'); host.classList.toggle('nenga-turning', v === 'turn'); door.style.transform = v === 'back' ? 'rotateY(-180deg)' : ''; }
  // 紙を好きな角度に置く。0 と 360 が表、180 が裏
  function lay(turn, press = 0, bend = 0) { turnTo('turn'); show.show({ turn, press, bend }); }
  function rest(turn) { const b = turn === 180; turnTo(b ? 'back' : 'flat'); if (!b) show.show(); done(b); }
  function done(v) { back.setAttribute('aria-hidden', String(!v)); slip.hidden = !v || !onPaste; }
  function pose(time) {
    const d = Nenga.sheetPose(show.T, time); if (d.turn < 100) show.draw(time); // 回っているあいだも、表の演技と風は続く
    if (d.done) { rest(180); arrive(); } else if (d.on) { lay(d.turn, d.press, d.bend); done(false); } else { rest(0); if (!show.press.warmed && (time < show.T.hold ? time > .5 : time > show.T.act)) show.press.warm(); }
  }
  function arrive() { if (arrived) return; arrived = true; if (show && !still()) { host.classList.add('nenga-live'); host.tabIndex = 0; host.setAttribute('aria-label', '年賀状。左右に払うとめくれます'); } onArrive(); }

  /* ---- 動画 ---- */
  const idle = () => paused || dead || document.hidden;
  let late = 0; // 続けて遅れたコマの数
  function tick(now) { raf = 0; if (idle()) return; if (t > show.T.hold) { late = now - last > 45 ? late + 1 : Math.max(0, late - .25); if (late > 8) { late = 0; show.press.ease(); } } t += Math.min(.1, Math.max(0, (now - last) / 1000)); last = now; pose(t); if (t < show.T.end) raf = requestAnimationFrame(tick); }
  const run = () => { if (!raf && show && !idle() && t < show.T.end) { last = performance.now(); raf = requestAnimationFrame(tick); } };
  const stop = () => { cancelAnimationFrame(raf); raf = 0; };
  function toBack() { if (arrived) return; stop(); if (show) { t = show.T.end; pose(t); } else { turnTo('back'); done(true); arrive(); } }
  const ready = (async () => { const made = await Nenga.createShow(data, sheetEl); if (dead) return; show = made; show.press.back(backArt); pose(t); })();
  ready.catch(e => { console.error(e); show = null; });

  /* ---- めくり返し ---- */
  // mode: 'rest' 止まっている / 'drag' 指でめくる / 'spring' 離したあと / 'shy' 押し戻される / 'allow' 景色と手
  let mode = 'rest', turn = 180, vel = 0, bend = 0, bv = 0, goal = 180, from = null, visits = 0, act = 0, clock = 40, beat = 0, tick2 = 0;
  const near = v => ((v % 360) + 360) % 360;
  function halt() { cancelAnimationFrame(tick2); tick2 = 0; mode = 'rest'; turn = 180; vel = bend = bv = 0; visits = 0; from = null; }
  function wakeUp() { if (!tick2 && mode !== 'rest' && !idle()) { beat = performance.now(); tick2 = requestAnimationFrame(live); } }
  function flex(dt) { const b = Math.max(-1, Math.min(1, vel / 300)) * .6; bv += (130 * (b - bend) - 9 * bv) * dt; bend += bv * dt; }
  function live(now) {
    tick2 = 0; if (idle()) return; const dt = Math.min(.05, Math.max(.001, (now - beat) / 1000)); beat = now; clock += dt;
    if (mode === 'drag') { const v = (from.want - turn) * 14; vel = v; turn += v * dt; flex(dt); lay(turn, 0, bend); if (visits > 1) scene(dt); }
    else if (mode === 'spring') {
      for (let i = 0; i < 4; i++) { vel += (46 * (goal - turn) - 8.5 * vel) * dt / 4; turn += vel * dt / 4; } flex(dt); if (visits > 1) scene(dt); lay(turn, 0, bend);
      if (Math.abs(goal - turn) < .4 && Math.abs(vel) < 5 && Math.abs(bend) < .02) land();
    } else if (mode === 'shy') { act += dt; const p = show.shy(act, clock); if (p.done) { mode = 'rest'; turn = 180; vel = bend = bv = 0; rest(180); return; } lay(p.turn, p.press, p.bend); }
    else if (mode === 'allow') { scene(dt); show.show(); }
    if (mode !== 'rest') tick2 = requestAnimationFrame(live);
  }
  function scene(dt) { act += dt; show.allow(act, clock); }
  function land() {
    turn = near(goal) === 180 ? 180 : 0; vel = bend = bv = 0;
    if (turn === 180) { mode = 'rest'; rest(180); return; }
    if (visits < 3) visits++; rest(0);
    if (visits === 1) { mode = 'shy'; act = 0; } else { if (visits === 2) { act = 0; visits = 3; } mode = 'allow'; }
  }
  function lift() { if (visits < 2) show.wake(clock, visits === 1); } // めくり返しはじめに、表の絵を起こす
  const usable = () => host.classList.contains('nenga-live') && mode !== 'shy';
  function drop(e) {
    if (!from || e.pointerId !== from.id) return; const f = from; from = null; if (!f.on) return; const base = Math.round(f.turn / 180) * 180, d = f.want - base, go = Math.abs(d) > 55 || (Math.abs(vel) > 260 && Math.sign(vel) === Math.sign(d) && Math.abs(d) > 12); goal = go ? base + 180 * Math.sign(d) : base; mode = 'spring'; wakeUp();
  }
  // 指を受け取る場所を決める。host の上に別の層があるページでは、その層と当たり判定を渡す。戻り値で外す
  function hold(target, hit = () => true) {
    const c = new AbortController(), o = { signal: c.signal, capture: target !== host }; let moved = false; // 払ったかどうか。次に押すまで覚えておく
    target.addEventListener('pointerdown', e => { moved = false; if (!usable() || e.button || !e.isPrimary || !hit(e)) return; from = { id: e.pointerId, x: e.clientX, y: e.clientY, turn, want: turn, on: false }; }, o);
    addEventListener('pointermove', e => {
      if (!from || e.pointerId !== from.id) return; const dx = e.clientX - from.x;
      if (!from.on) { const dy = Math.abs(e.clientY - from.y); if (dy > 12 && dy > Math.abs(dx)) { from = null; return; } if (Math.abs(dx) < 10 || Math.abs(dx) < dy) return; from.on = true; from.x = e.clientX; if (mode === 'rest') lift(); mode = 'drag'; done(false); wakeUp(); try { target.setPointerCapture(e.pointerId); } catch (_) { } }
      else { from.want = from.turn - dx / host.offsetWidth * 190; from.want = Math.max(from.turn - 200, Math.min(from.turn + 200, from.want)); }
      moved = true; e.stopPropagation();
    }, { signal: c.signal, capture: true });
    target.addEventListener('dragstart', e => { if (from) e.preventDefault(); }, o); // リンクの上から払っても、リンクを引っぱらない
    for (const k of ['pointerup', 'pointercancel']) addEventListener(k, drop, { signal: c.signal });
    target.addEventListener('click', e => { if (moved) { moved = false; e.preventDefault(); e.stopImmediatePropagation(); } }, { signal: c.signal, capture: true }); // 払ったあとのクリックは、ページへ渡さない
    return () => { c.abort(); if (from) { const f = from; if (f.on) { goal = Math.round(turn / 180) * 180; mode = 'spring'; } from = null; } };
  }
  function flip(d) { if (!usable() || mode === 'drag' || mode === 'spring') return false; if (mode === 'rest') lift(); goal = turn + 180 * d; done(false); mode = 'spring'; wakeUp(); return true; }
  on(host, 'keydown', e => { const d = e.key === 'ArrowLeft' ? 1 : e.key === 'ArrowRight' ? -1 : 0; if (d && flip(d)) { e.preventDefault(); e.stopPropagation(); } });

  /* ---- 貼り付け ---- */
  function put() { const m = slip.value.trim(); if (!m || !onPaste) return; const i = m.indexOf('#m='), r = i < 0 ? null : Nenga.parseHash(m.slice(i).split(/[\s)]/)[0]), f = onPaste; slip.value = ''; f(r && r.ok ? r : { message: m, from: '' }); } // リンクごと貼られたら中の文を読む
  on(slip, 'paste', () => setTimeout(put)); on(slip, 'change', put); for (const k of ['pointerdown', 'keydown', 'click', 'wheel', 'touchstart', 'touchmove']) on(slip, k, e => e.stopPropagation(), { passive: true });
  on(document, 'visibilitychange', () => { if (document.hidden) stop(); else { run(); wakeUp(); } });

  return {
    ready, slip, toBack, hold, flip,
    // sign は裏の署名。paste を渡すと、言葉のないあいだ罫線の上に貼り付けられる
    say(text, sign, paste = null) { words = { text: String(text || '').trim(), sign }; onPaste = words.text ? null : paste; slip.hidden = !(back.getAttribute('aria-hidden') === 'false' && onPaste); write(); },
    play() { paused = false; ready.then(() => { if (dead || paused) return; if (still()) { toBack(); return; } run(); wakeUp(); }, toBack); },
    pause() { paused = true; stop(); cancelAnimationFrame(tick2); tick2 = 0; },
    rewind() { stop(); halt(); t = 0; arrived = false; host.classList.remove('nenga-live'); host.removeAttribute('tabindex'); turnTo(''); done(false); if (show) pose(0); },
    seek(x) { stop(); if (show) { t = x; pose(x); } },
    visit(n) { visits = n; goal = 0; turn = 180; lift(); mode = 'spring'; wakeUp(); },
    get time() { return t; }, get T() { return show && show.T; }, get arrived() { return arrived; }, get mode() { return mode; },
    dispose() { dead = true; paused = true; stop(); cancelAnimationFrame(tick2); size.disconnect(); life.abort(); host.replaceChildren(); }
  };
};

export const css = "/* 年賀状の舞台。置き場所と大きさは、置く側（作品集・スタジオ）が決める */\n.nenga-stage{position:absolute;inset:0;perspective:calc(var(--nenga-w,400px)*3);touch-action:pan-y pinch-zoom}\n.nenga-stage canvas{display:block;width:100%;height:100%}\n.nenga-door{position:absolute;inset:0;transform-style:preserve-3d;-webkit-transform-style:preserve-3d;will-change:transform}\n.nenga-face{position:absolute;inset:0;background:#fff;outline:var(--hairline-border,1px solid rgba(0,0,0,.13));outline-offset:-1px;backface-visibility:hidden;-webkit-backface-visibility:hidden}\n.nenga-front{transform:translateZ(1px)}\n.nenga-back{transform:rotateY(180deg) translateZ(1px);overflow:hidden}\n.nenga-stage .nenga-sheet{position:absolute;left:-5%;top:-18%;width:110%;height:136%;visibility:hidden;pointer-events:none}\n.nenga-flat .nenga-sheet,.nenga-turning .nenga-sheet{visibility:visible}.nenga-turning .nenga-door{visibility:hidden}\n.nenga-read{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:pre-wrap}\n.nenga-read.nenga-plain{inset:8%;width:auto;height:auto;clip-path:none;font-size:14px}\n.nenga-live{user-select:none;-webkit-user-select:none;cursor:grab;outline-offset:4px}.nenga-live:active{cursor:grabbing}\n.nenga-live:focus-visible{outline:1px solid currentColor}\n/* 言葉がまだないとき：罫線の上に、そのまま貼り付けられる */\n.nenga-slip{position:absolute;left:7.9082%;top:8.2888%;width:84.1837%;height:23.4%;box-sizing:border-box;margin:0;padding:0;border:0;border-radius:0;background:none;resize:none;overflow:hidden;color:#000;font:400 16px/calc(var(--nenga-w,400px)*.066964) \"Nenga Mincho\",\"Hiragino Mincho ProN\",\"Yu Mincho\",serif;user-select:text;-webkit-user-select:text;touch-action:auto;cursor:text;animation:nenga-slip .52s cubic-bezier(.22,1,.36,1) both}\n.nenga-slip[hidden]{display:none}.nenga-slip::placeholder{color:#ababab;opacity:1}.nenga-slip:focus::placeholder{color:transparent}.nenga-slip:focus-visible{outline:1px solid currentColor;outline-offset:4px}@keyframes nenga-slip{from{opacity:0}}\n";
export default Nenga;
