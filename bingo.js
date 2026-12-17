/*!
 * AI Bullshit Bingo — bingo.js
 * Сделано by Max Kobilev — https://github.com/mkobilev
 *
 * Логика игры. Язык страница приносит с собой: фразы лежат в разметке (блок .catalog),
 * строки интерфейса — в <script id="bingo-i18n" type="application/json">.
 */
(() => {
  'use strict';

  const T = JSON.parse(document.getElementById('bingo-i18n').textContent);
  const UI = T.ui;
  const MAX_LEN = 48;
  const LETTERS = 'BINGO';
  const KEY = 'ai-bullshit-bingo:v1' + (T.lang === 'en' ? ':en' : '');
  const CATS = T.cats;
  const CAT_NAME = Object.fromEntries(CATS);
  const SNARK = T.snark;

  // Стандартные фразы берутся из списка внизу страницы — в том же порядке, что и в нём.
  const DEFAULTS = [...document.querySelectorAll('.catalog-group')]
    .filter(g => CAT_NAME[g.dataset.cat])
    .flatMap(g => [...g.querySelectorAll('li')].map(li => ({ cat: g.dataset.cat, text: li.textContent.trim() })));
  DEFAULTS.forEach((w, i) => { w.id = 'd' + (i + 1); });

  const LINES = [];
  for (let r = 0; r < 5; r++) LINES.push({ key: 'r' + r, idx: [0, 1, 2, 3, 4].map(c => r * 5 + c) });
  for (let c = 0; c < 5; c++) LINES.push({ key: 'c' + c, idx: [0, 1, 2, 3, 4].map(r => r * 5 + c) });
  LINES.push({ key: 'd0', idx: [0, 6, 12, 18, 24] }, { key: 'd1', idx: [4, 8, 12, 16, 20] });

  const X_ICON = '<svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M1.5 1.5l9 9m0-9l-9 9" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';

  const $ = id => document.getElementById(id);
  const page = $('page'), sheet = $('sheet'), board = $('board'), grid = $('grid'), ink = $('ink'), stamp = $('stamp'),
    empty = $('empty'), statusEl = $('status'), verdict = $('verdict'),
    panel = $('settings'), scrim = $('scrim'), list = $('list'), search = $('search'),
    addInput = $('addInput'), addMsg = $('addMsg'), freeInput = $('freeInput'),
    deckNote = $('deckNote'), transfer = $('transfer'), transferText = $('transferText'),
    toastEl = $('toast'), settingsBtn = $('settingsBtn');

  const fmt = (str, params) => str.replace(/\{(\w+)\}/g, (m, k) => params[k]);

  // ---------- состояние ----------
  const isDefault = w => /^d\d+$/.test(w.id);
  // Случайное число для перетасовки, выбора подписи и id своих фраз: без коллизий id между устройствами.
  const rand = () => {
    const buf = new Uint32Array(1);
    crypto.getRandomValues(buf);
    return buf[0] / 4294967296;
  };
  const newId = () => 'c' + Date.now().toString(36) + rand().toString(36).slice(2, 7);
  const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }

  function countLabel(n) {
    const f = T.pluralForms;
    if (T.pluralRule !== 'ru') return n === 1 ? f[0] : f[2];
    const a = n % 10, b = n % 100;
    if (a === 1 && b !== 11) return f[0];
    if (a >= 2 && a <= 4 && (b < 12 || b > 14)) return f[1];
    return f[2];
  }

  function shuffle(a) {
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function defaults() {
    return { words: DEFAULTS.map(w => ({ ...w })), off: [], deleted: [], free: T.freeDefault, card: null };
  }

  function addNewDefaults(s) {
    const have = new Set(s.words.map(w => w.id));
    DEFAULTS.forEach(d => {
      if (!have.has(d.id) && !s.deleted.includes(d.id)) s.words.push({ ...d });
    });
    return s;
  }

  function sanitizeCard(c) {
    if (!c || !Array.isArray(c.cells) || c.cells.length !== 25 || !Array.isArray(c.marks) || c.marks.length !== 25) return null;
    return {
      cells: c.cells.map(x => ({ id: String(x.id), text: String(x.text).slice(0, MAX_LEN), free: !!x.free })),
      marks: c.marks.map(Boolean),
      snark: typeof c.snark === 'string' ? c.snark : SNARK[0],
    };
  }

  function load() {
    try {
      const s = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (!s || !Array.isArray(s.words)) return defaults();
      return addNewDefaults({
        words: s.words
          .filter(w => w && typeof w.id === 'string' && typeof w.text === 'string' && w.text.trim())
          .map(w => ({ id: w.id, cat: CAT_NAME[w.cat] ? w.cat : 'own', text: w.text.trim().slice(0, MAX_LEN) })),
        off: Array.isArray(s.off) ? s.off.filter(c => CAT_NAME[c]) : [],
        deleted: Array.isArray(s.deleted) ? s.deleted.filter(id => typeof id === 'string') : [],
        free: typeof s.free === 'string' ? s.free.slice(0, MAX_LEN) : T.freeDefault,
        card: sanitizeCard(s.card),
      });
    } catch (e) {
      return defaults();
    }
  }

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* хранилище недоступно — играем без сохранения */ }
  }

  let state = load();
  let card = null, cellEls = [], lines = [];
  const deck = () => state.words.filter(w => !state.off.includes(w.cat));

  // ---------- карточка ----------
  const findLines = () => (card.cells.length === 25 ? LINES.filter(L => L.idx.every(i => card.marks[i])).map(L => L.key) : []);

  function renderCard() {
    grid.replaceChildren();
    ink.replaceChildren();
    stamp.hidden = true;
    const hasCard = card && card.cells.length === 25;
    grid.hidden = !hasCard;
    empty.hidden = !!hasCard;
    cellEls = [];
    if (!hasCard) return;
    const frag = document.createDocumentFragment();
    LETTERS.split('').forEach(ch => {
      const h = el('div', 'col-head', ch);
      h.setAttribute('aria-hidden', 'true');
      frag.appendChild(h);
    });
    cellEls = card.cells.map((cell, i) => {
      const b = el('button', 'cell' + (cell.free ? ' is-free' : ''));
      b.type = 'button';
      b.dataset.i = i;
      const inner = el('span', 'inner');
      inner.appendChild(el('span', 'phrase', cell.text));
      b.appendChild(inner);
      b.setAttribute('aria-pressed', String(card.marks[i]));
      if (cell.free) {
        b.setAttribute('aria-disabled', 'true');
        b.setAttribute('aria-label', fmt(UI.freeLabel, { text: cell.text }));
        inner.appendChild(el('span', 'free-note', UI.freeNote));
      }
      frag.appendChild(b);
      return b;
    });
    grid.appendChild(frag);
  }

  function newCard() {
    const pool = shuffle(deck());
    const freeText = state.free.trim();
    const cells = [];
    for (let i = 0; i < (freeText ? 24 : 25) && pool.length; i++) {
      cells.push({ id: pool[i % pool.length].id, text: pool[i % pool.length].text });
    }
    if (!pool.length) cells.length = 0;
    if (freeText && cells.length) cells.splice(12, 0, { id: 'free', text: freeText, free: true });
    card = { cells, marks: cells.map(c => !!c.free), snark: SNARK[Math.floor(rand() * SNARK.length)] };
    state.card = card;
    lines = [];
    renderCard();
    layoutInk();
    updateStatus();
    save();
  }

  // Кружок «от руки»: суперэллипс вокруг фразы с лёгкой дрожью линии.
  function ringPath(cx, cy, a, b, n, seed) {
    const rnd = mulberry32(seed * 7919 + 13);
    const p1 = rnd() * 6.283, p2 = rnd() * 6.283;
    const w1 = 0.012 + rnd() * 0.02, w2 = 0.01 + rnd() * 0.02;
    const rot = (rnd() - 0.5) * 0.16, cr = Math.cos(rot), sr = Math.sin(rot);
    const start = rnd() * 6.283, turn = 6.283 * (1.05 + rnd() * 0.04);
    const N = 88;
    let d = '';
    for (let k = 0; k <= N; k++) {
      const u = k / N, t = start + turn * u;
      const c = Math.cos(t), s = Math.sin(t);
      const k1 = (1 + w1 * Math.sin(2 * t + p1) + w2 * Math.sin(3 * t + p2)) * (1 - 0.03 * u * u);
      const x = Math.sign(c) * Math.pow(Math.abs(c), 2 / n) * a * k1;
      const y = Math.sign(s) * Math.pow(Math.abs(s), 2 / n) * b * k1;
      d += (k ? 'L' : 'M') + (cx + x * cr - y * sr).toFixed(1) + ' ' + (cy + x * sr + y * cr).toFixed(1);
    }
    return d;
  }

  function mulberry32(a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      let t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  // Красные пометки поверх сетки: слой .ink, в нём кружок или зачёркивание — каждый свой маленький svg
  // размером в пиксели 1:1, так что толщина линии не зависит от масштаба.
  const MARK_PAD = 4;

  function layoutInk(anim) {
    anim = anim || {};
    if (!card || card.cells.length !== 25) { ink.replaceChildren(); return; }
    const br = board.getBoundingClientRect();
    if (!br.width || !br.height) return;
    const marks = [];
    card.cells.forEach((c, i) => {
      if (!card.marks[i]) return;
      const cr = cellEls[i].getBoundingClientRect(), pr = cellEls[i].querySelector('.inner').getBoundingClientRect();
      const cx = pr.left - br.left + pr.width / 2, cy = pr.top - br.top + pr.height / 2;
      const m = Math.max(6, Math.min(12, pr.width * 0.09));
      const a = Math.min(pr.width / 2 + m, cr.width / 2 - 4);
      const b = Math.min(pr.height / 2 + m, cr.height / 2 - 4);
      const aspect = Math.min(pr.width, pr.height) / Math.max(pr.width, pr.height, 1);
      marks.push({
        key: 'c' + i, cls: 'ring', x: cx - a - MARK_PAD, y: cy - b - MARK_PAD, w: 2 * (a + MARK_PAD), h: 2 * (b + MARK_PAD),
        d: ringPath(a + MARK_PAD, b + MARK_PAD, a, b, 2.35 + 0.75 * aspect, i + 1)
      });
    });
    if (lines.length) {
      const cw = cellEls[0].getBoundingClientRect();
      lines.forEach(key => {
        const L = LINES.find(l => l.key === key);
        const p = L.idx.map(i => {
          const r = cellEls[i].getBoundingClientRect();
          return { x: r.left - br.left + r.width / 2, y: r.top - br.top + r.height / 2 };
        });
        const x1 = p[0].x, y1 = p[0].y, x4 = p[4].x, y4 = p[4].y;
        const len = Math.hypot(x4 - x1, y4 - y1), ux = (x4 - x1) / len, uy = (y4 - y1) / len;
        const ext = (Math.abs(ux) * cw.width + Math.abs(uy) * cw.height) / 2 - 8;
        const bend = (L.idx[0] % 2 ? 1 : -1) * 2.5;
        const ax = x1 - ux * ext, ay = y1 - uy * ext, bx = x4 + ux * ext, by = y4 + uy * ext;
        const qx = (ax + bx) / 2 - uy * bend, qy = (ay + by) / 2 + ux * bend;
        const x = Math.min(ax, qx, bx) - MARK_PAD, y = Math.min(ay, qy, by) - MARK_PAD;
        marks.push({
          key: 'l' + key, cls: 'strike', x, y, w: Math.max(ax, qx, bx) + MARK_PAD - x, h: Math.max(ay, qy, by) + MARK_PAD - y,
          d: `M${(ax - x).toFixed(1)} ${(ay - y).toFixed(1)} Q${(qx - x).toFixed(1)} ${(qy - y).toFixed(1)} ${(bx - x).toFixed(1)} ${(by - y).toFixed(1)}`
        });
      });
    }
    const px = v => v.toFixed(1);
    ink.innerHTML = marks.map(m => `<svg class="mark" viewBox="0 0 ${px(m.w)} ${px(m.h)}" style="left:${px(m.x)}px;top:${px(m.y)}px;width:${px(m.w)}px;height:${px(m.h)}px"><path class="${m.cls}" data-key="${m.key}" d="${m.d}"/></svg>`).join('');
    if (reduceMotion()) return;
    const toAnimate = anim.cell !== undefined ? ['c' + anim.cell] : [];
    (anim.lines || []).forEach(k => toAnimate.push('l' + k));
    ink.querySelectorAll('path').forEach(p => {
      if (!toAnimate.includes(p.dataset.key)) return;
      const len = p.getTotalLength();
      p.style.strokeDasharray = `${len} ${len}`;
      p.animate([{ strokeDashoffset: len }, { strokeDashoffset: 0 }], { duration: p.dataset.key[0] === 'c' ? 240 : 360, easing: 'cubic-bezier(.3,.7,.4,1)', fill: 'forwards' });
    });
  }

  function updateStatus(celebrate) {
    if (!card || card.cells.length !== 25) { statusEl.textContent = ''; stamp.hidden = true; verdict.hidden = true; return; }
    const n = card.marks.filter(Boolean).length, total = card.cells.length;
    statusEl.textContent = fmt(UI.status, { n, total });
    if (!lines.length) { stamp.hidden = true; verdict.hidden = true; return; }
    const blackout = n === total;
    const label = blackout ? UI.stampBlackout : UI.stampBingo;
    verdict.replaceChildren(
      el('b', '', label + '!'),
      document.createTextNode(blackout ? T.blackout : (lines.length > 1 ? fmt(UI.lines, { n: lines.length }) : '') + card.snark)
    );
    verdict.hidden = false;
    const wasHidden = stamp.hidden, labelChanged = stamp.dataset.label !== label;
    stamp.textContent = label;
    stamp.dataset.label = label;
    stamp.hidden = false;
    if (!reduceMotion() && (celebrate || (!wasHidden && labelChanged))) {
      stamp.classList.remove('is-in'); void stamp.offsetWidth; stamp.classList.add('is-in');
      sheet.classList.remove('is-shaking'); void sheet.offsetWidth; sheet.classList.add('is-shaking');
    }
  }

  function toggle(i) {
    if (!card || !card.cells[i] || card.cells[i].free) return;
    card.marks[i] = !card.marks[i];
    cellEls[i].setAttribute('aria-pressed', String(card.marks[i]));
    const before = lines;
    lines = findLines();
    layoutInk({ cell: i, lines: lines.filter(k => !before.includes(k)) });
    updateStatus(before.length === 0 && lines.length > 0);
    save();
  }

  grid.addEventListener('click', e => {
    const c = e.target.closest('.cell');
    if (c) toggle(+c.dataset.i);
  });

  grid.addEventListener('keydown', e => {
    const c = e.target.closest('.cell');
    if (!c) return;
    const i = +c.dataset.i, col = i % 5, row = Math.floor(i / 5);
    const target = {
      ArrowRight: col < 4 ? i + 1 : null, ArrowLeft: col > 0 ? i - 1 : null,
      ArrowUp: row > 0 ? i - 5 : null, ArrowDown: row < 4 ? i + 5 : null,
      Home: row * 5, End: row * 5 + 4,
    }[e.key];
    if (target === undefined || target === null) return;
    e.preventDefault();
    cellEls[target].focus();
  });

  $('newBtn').addEventListener('click', newCard);
  sheet.addEventListener('animationend', e => { if (e.animationName === 'shake') sheet.classList.remove('is-shaking'); });

  // ---------- настройки ----------
  const focusables = () => [...panel.querySelectorAll('button, input, textarea, summary, [tabindex]:not([tabindex="-1"])')]
    .filter(n => !n.disabled && n.tabIndex >= 0 && n.getClientRects().length);

  let opener = settingsBtn;

  function openPanel(e) {
    opener = e && e.currentTarget instanceof HTMLElement ? e.currentTarget : settingsBtn;
    panel.hidden = false;
    scrim.hidden = false;
    page.setAttribute('inert', '');
    document.documentElement.classList.add('locked');
    renderPanel();
    panel.focus({ preventScroll: true });
  }

  function closePanel() {
    panel.hidden = true;
    scrim.hidden = true;
    page.removeAttribute('inert');
    document.documentElement.classList.remove('locked');
    hideToast();
    opener.focus({ preventScroll: true });
  }

  panel.addEventListener('keydown', e => {
    if (e.key === 'Escape') { e.preventDefault(); closePanel(); return; }
    if (e.key !== 'Tab') return;
    const f = focusables();
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });

  // Настройки открывает любая кнопка с data-open-settings: шапка карточки, пустая колода, второй лист.
  document.querySelectorAll('[data-open-settings]').forEach(b => b.addEventListener('click', openPanel));
  $('closeBtn').addEventListener('click', closePanel);
  scrim.addEventListener('click', closePanel);

  function chipEl(w, newIds) {
    const chip = el('span', 'chip' + (newIds && newIds.includes(w.id) ? ' is-new' : ''));
    chip.appendChild(el('span', 'chip-text', w.text));
    const x = el('button', 'chip-x');
    x.type = 'button';
    x.dataset.id = w.id;
    x.setAttribute('aria-label', fmt(UI.deleteLabel, { text: w.text }));
    x.innerHTML = X_ICON;
    chip.appendChild(x);
    return chip;
  }

  function renderPanel(opts) {
    opts = opts || {};
    const q = search.value.trim().toLowerCase();
    const d = deck();
    deckNote.replaceChildren();
    if (!d.length) {
      deckNote.appendChild(document.createTextNode(UI.deckEmpty));
    } else {
      deckNote.appendChild(document.createTextNode(fmt(UI.deck, { n: d.length, count: countLabel(d.length) }) + (d.length < 24 ? UI.deckShort : '')));
    }
    if (state.deleted.length) {
      deckNote.appendChild(document.createTextNode(fmt(UI.deletedDefaults, { n: state.deleted.length })));
      const restore = el('button', 'mini', UI.restore);
      restore.type = 'button';
      restore.dataset.act = 'restore';
      deckNote.appendChild(restore);
    }

    list.replaceChildren();
    let any = false;
    CATS.forEach(([id, name]) => {
      const all = state.words.filter(w => w.cat === id);
      const ws = all.filter(w => !q || w.text.toLowerCase().includes(q));
      if (q && !ws.length) return;
      any = true;
      const cat = el('div', 'cat' + (state.off.includes(id) ? ' is-off' : ''));
      cat.dataset.cat = id;
      const label = el('label', 'cat-head');
      const cb = el('input', 'cat-check');
      cb.type = 'checkbox';
      cb.checked = !state.off.includes(id);
      cb.dataset.cat = id;
      cb.setAttribute('aria-label', fmt(UI.catLabel, { name }));
      label.append(cb, el('span', 'cat-name', name), el('span', 'cat-count', String(all.length)));
      const chips = el('div', 'chips');
      ws.forEach(w => chips.appendChild(chipEl(w, opts.newIds)));
      if (!all.length) chips.appendChild(el('p', 'hint', UI.ownEmpty));
      cat.append(label, chips);
      list.appendChild(cat);
    });
    if (q && !any) list.appendChild(el('p', 'hint', fmt(UI.noResults, { q: search.value.trim() })));
    freeInput.value = state.free;
  }

  list.addEventListener('change', e => {
    const cb = e.target.closest('.cat-check');
    if (!cb) return;
    const id = cb.dataset.cat;
    if (cb.checked) state.off = state.off.filter(c => c !== id);
    else if (!state.off.includes(id)) state.off.push(id);
    save();
    renderPanel();
  });

  list.addEventListener('click', e => {
    const x = e.target.closest('.chip-x');
    if (!x) return;
    const i = state.words.findIndex(w => w.id === x.dataset.id);
    if (i < 0) return;
    const pos = [...list.querySelectorAll('.chip-x')].indexOf(x);
    const [w] = state.words.splice(i, 1);
    if (isDefault(w) && !state.deleted.includes(w.id)) state.deleted.push(w.id);
    save();
    renderPanel();
    const rest = list.querySelectorAll('.chip-x');
    if (rest.length) rest[Math.min(pos, rest.length - 1)].focus({ preventScroll: true });

    const undo = el('button', 'mini', UI.undo);
    undo.type = 'button';
    undo.addEventListener('click', () => {
      state.words.splice(Math.min(i, state.words.length), 0, w);
      state.deleted = state.deleted.filter(id => id !== w.id);
      save(); renderPanel(); hideToast();
    });
    showToast(fmt(UI.deleted, { text: w.text }), undo);
  });

  deckNote.addEventListener('click', e => {
    if (!e.target.closest('[data-act="restore"]')) return;
    const back = DEFAULTS.filter(d => state.deleted.includes(d.id));
    state.words.push(...back.map(d => ({ ...d })));
    state.deleted = [];
    save(); renderPanel();
    showToast(fmt(UI.restored, { n: back.length }));
  });

  search.addEventListener('input', () => renderPanel());

  function setAddMsg(parts, isError) {
    addMsg.className = 'msg' + (isError ? ' is-error' : '');
    addMsg.replaceChildren();
    parts.forEach(p => addMsg.appendChild(typeof p === 'string' ? document.createTextNode(p) : p));
  }

  function addPhrases() {
    const raw = addInput.value.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    if (!raw.length) { setAddMsg([UI.enterOne], true); return; }
    const have = new Set(state.words.map(w => w.text.toLowerCase()));
    const newIds = [], tooLong = [];
    let dup = 0;
    raw.forEach(text => {
      if (text.length > MAX_LEN) { tooLong.push(text); return; }
      const k = text.toLowerCase();
      if (have.has(k)) { dup++; return; }
      have.add(k);
      const w = { id: newId(), cat: 'own', text };
      state.words.push(w);
      newIds.push(w.id);
    });
    save();
    addInput.value = '';
    search.value = '';
    renderPanel({ newIds });
    const parts = [];
    if (newIds.length) {
      parts.push(fmt(UI.added, { n: newIds.length, count: countLabel(newIds.length) }));
      const b = el('button', 'mini', UI.buildCard);
      b.type = 'button';
      b.addEventListener('click', () => { closePanel(); newCard(); });
      parts.push(b);
      const own = list.querySelector('.cat[data-cat="own"]');
      if (own) own.scrollIntoView({ block: 'start', behavior: reduceMotion() ? 'auto' : 'smooth' });
    }
    if (dup) parts.push(fmt(UI.dups, { n: dup }));
    tooLong.forEach(t => parts.push(fmt(UI.tooLong, { max: MAX_LEN, text: t })));
    setAddMsg(parts, !newIds.length);
  }

  $('addBtn').addEventListener('click', addPhrases);
  addInput.addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); addPhrases(); }
  });

  freeInput.addEventListener('change', () => {
    state.free = freeInput.value.slice(0, MAX_LEN);
    save();
  });

  // Перенос списка: по фразе в строке, разделы задаются строками вида «# Название».
  function exportText() {
    let out = '';
    CATS.forEach(([id, name]) => {
      const ws = state.words.filter(w => w.cat === id);
      if (ws.length) out += `# ${name}\n` + ws.map(w => w.text).join('\n') + '\n';
    });
    return out;
  }

  function parseText(text) {
    const byText = new Map(DEFAULTS.map(d => [d.text.toLowerCase(), d]));
    const seen = new Set(), words = [];
    let cat = 'own';
    text.split(/\r?\n/).forEach(line => {
      const s = line.trim();
      if (!s) return;
      if (s.startsWith('#')) {
        const name = s.slice(1).trim().toLowerCase();
        const c = CATS.find(c => c[1].toLowerCase() === name);
        cat = c ? c[0] : 'own';
        return;
      }
      const d = byText.get(s.toLowerCase());
      const w = d ? { id: d.id, cat: d.cat, text: d.text } : { id: newId(), cat, text: s.slice(0, MAX_LEN) };
      if (seen.has(w.text.toLowerCase())) return;
      seen.add(w.text.toLowerCase());
      words.push(w);
    });
    return words;
  }

  transfer.addEventListener('toggle', () => { if (transfer.open) transferText.value = exportText(); });

  $('copyBtn').addEventListener('click', async () => {
    const text = exportText();
    transferText.value = text;
    try {
      await navigator.clipboard.writeText(text);
      showToast(UI.copied);
    } catch (e) {
      transferText.focus();
      transferText.select();
      showToast(UI.copyManual);
    }
  });

  let replaceArmed = 0;
  const replaceBtn = $('replaceBtn');
  replaceBtn.addEventListener('click', () => {
    if (!replaceArmed) {
      replaceBtn.textContent = UI.replaceConfirm;
      replaceArmed = setTimeout(() => { replaceArmed = 0; replaceBtn.textContent = UI.replace; }, 5000);
      return;
    }
    clearTimeout(replaceArmed);
    replaceArmed = 0;
    replaceBtn.textContent = UI.replace;
    state.words = parseText(transferText.value);
    const have = new Set(state.words.map(w => w.id));
    state.deleted = DEFAULTS.filter(d => !have.has(d.id)).map(d => d.id);
    save(); renderPanel();
    showToast(fmt(UI.replaced, { n: state.words.length }));
  });

  let toastTimer = 0;
  function showToast(text, action) {
    clearTimeout(toastTimer);
    toastEl.replaceChildren(document.createTextNode(text));
    if (action) toastEl.appendChild(action);
    toastEl.hidden = false;
    toastTimer = setTimeout(hideToast, 8000);
  }
  function hideToast() {
    clearTimeout(toastTimer);
    toastEl.hidden = true;
  }

  // ---------- запуск ----------
  if (state.card) {
    card = state.card;
    lines = findLines();
    renderCard();
    updateStatus();
  } else {
    newCard();
  }
  new ResizeObserver(() => layoutInk()).observe(board);
  if (document.fonts) document.fonts.ready.then(() => layoutInk());
})();
