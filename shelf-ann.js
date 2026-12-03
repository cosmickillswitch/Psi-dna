// Shelf annotations: highlights that snap to words, a marker and pen, text notes, an eraser and undo.
// Stored per page ('itemId:page' in the 'ann' store) as fractions of the page, so they sit right at any size.
(() => {
  'use strict';
  const C = window.ShelfCore, { $, h, clamp, toast } = C, R = $('#reader'), stage = $('#stage');
  const ANN = new Map(), WORDS = new Map(); let item = null, active = false, tool = localStorage.getItem('shelf.annTool') || 'hl', colour = localStorage.getItem('shelf.annCol') || '#ffd84d', penW = +(localStorage.getItem('shelf.penW') || 0.004), op = null;
  const undoStack = [];
  const HL_COLS = ['#ffd84d', '#9be37a', '#7cc7f2', '#f59ad3', '#ffad5c'], PEN_COLS = ['#1d1d1f', '#c62828', '#1f5fbf', '#2e7d32'], NOTE_COLS = ['#fff3a8', '#d6f5c4', '#cfe9fb', '#fbd3ea', '#ffffff'];
  const key = n => item.id + ':' + n;
  async function annOf(n) { if (!ANN.has(n)) { const r = await C.tx('ann', 'readonly', s => s.get(key(n))); ANN.set(n, (r && r.items) || []); } return ANN.get(n); }
  async function wordsOf(n) { if (!WORDS.has(n)) WORDS.set(n, await C.getText(item.id, n)); return WORDS.get(n); }
  async function save(n, items, label) { undoStack.push({ n, before: ANN.get(n) || [], label }); if (undoStack.length > 80) undoStack.shift(); ANN.set(n, items); await C.put('ann', { id: key(n), items }); paint(); }
  function ensureItem() { const it = window.ShelfReader.item; if (it !== item) { item = it; ANN.clear(); WORDS.clear(); undoStack.length = 0; } return !!item; }

  // ----- drawing the layer over each page -----
  const smooth = (pts, V) => { if (pts.length < 4) return ''; let d = 'M' + (pts[0] * 1000).toFixed(1) + ' ' + (pts[1] * V).toFixed(1); for (let i = 2; i < pts.length - 2; i += 2) { const mx = (pts[i] + pts[i + 2]) / 2, my = (pts[i + 1] + pts[i + 3]) / 2; d += ' Q' + (pts[i] * 1000).toFixed(1) + ' ' + (pts[i + 1] * V).toFixed(1) + ' ' + (mx * 1000).toFixed(1) + ' ' + (my * V).toFixed(1); } d += ' L' + (pts[pts.length - 2] * 1000).toFixed(1) + ' ' + (pts[pts.length - 1] * V).toFixed(1); return d; };
  // word boxes of a range, merged line by line
  function lineRects(words, a, b) {
    const out = []; let cur = null;
    for (let i = Math.min(a, b); i <= Math.max(a, b); i++) { const w = words[i]; if (!w) continue; const [, x, y, ww, hh] = w; if (cur && Math.abs(y - cur.y) < hh * 0.5 && x >= cur.x - 0.01) { cur.r = Math.max(cur.r, x + ww); cur.y = Math.min(cur.y, y); cur.b = Math.max(cur.b, y + hh); } else { cur = { x, y, r: x + ww, b: y + hh }; out.push(cur); } }
    return out;
  }
  const SVGNS = 'http://www.w3.org/2000/svg', sv = (t, a) => { const e = document.createElementNS(SVGNS, t); for (const k in a) e.setAttribute(k, a[k]); return e; };
  async function paintPage(pg) {
    const n = +pg.dataset.i, it = item, items = await annOf(n), words = await wordsOf(n);
    if (it !== item || !pg.isConnected) return;
    pg.querySelectorAll('.ann').forEach(e => e.remove());
    const p = item.pages[n], V = 1000 * p.h / p.w, rtl = window.ShelfReader.rtl;
    const layer = h('div', { class: 'ann', style: rtl ? { transform: 'scaleX(-1)' } : null });
    const svg = sv('svg', { viewBox: '0 0 1000 ' + V.toFixed(1), preserveAspectRatio: 'none', class: 'annsvg' });
    const list = op && op.n === n && op.preview ? items.concat([op.preview]) : items;
    for (const a of list) {
      if (a.t === 'hl') for (const r of lineRects(words, a.a, a.b)) svg.append(sv('rect', { x: (r.x * 1000 - 2).toFixed(1), y: (r.y * V - 1).toFixed(1), width: ((r.r - r.x) * 1000 + 4).toFixed(1), height: ((r.b - r.y) * V + 2).toFixed(1), rx: 3, fill: a.c, 'fill-opacity': 0.42, style: 'mix-blend-mode:multiply' }));
      else if (a.t === 'mark') svg.append(sv('path', { d: smooth(a.pts, V), fill: 'none', stroke: a.c, 'stroke-opacity': 0.4, 'stroke-width': (a.w * 1000).toFixed(1), 'stroke-linecap': 'round', 'stroke-linejoin': 'round', style: 'mix-blend-mode:multiply' }));
      else if (a.t === 'ink') svg.append(sv('path', { d: smooth(a.pts, V), fill: 'none', stroke: a.c, 'stroke-width': (a.w * 1000).toFixed(2), 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
    }
    layer.append(svg);
    const pw = pg.getBoundingClientRect().width / ((window.ShelfReader.state && window.ShelfReader.state.zoom) || 1);
    for (const a of list) {
      if (a.t === 'note') layer.append(h('div', { class: 'anote', 'data-note': items.indexOf(a), style: { left: (a.x * 100) + '%', top: (a.y * 100) + '%', background: a.c || '#fff3a8', fontSize: Math.max(9, pw * 0.024) + 'px', transform: rtl ? 'scaleX(-1)' : null } }, a.text));
      if (a.t === 'hl' && a.note) { const r = lineRects(words, a.a, a.b)[0]; if (r) layer.append(h('div', { class: 'anote-pin', style: { left: (Math.min(0.97, r.r) * 100) + '%', top: (r.y * 100) + '%', fontSize: Math.max(10, pw * 0.026) + 'px' }, title: a.note }, '💬')); }
    }
    pg.append(layer);
  }
  function paint() { if (!ensureItem()) return; for (const pg of document.querySelectorAll('#book .pg[data-i]')) paintPage(pg); }

  // ----- the tool bar -----
  const bar = h('div', { id: 'atools', hidden: true, role: 'toolbar', 'aria-label': 'Highlight and write' });
  $('#rbar').after(bar);
  const btnAnn = h('button', { id: 'rAnn', class: 'btn quiet', type: 'button', title: 'Highlight and write', 'aria-label': 'Highlight and write', onclick: () => setActive(!active) }, '🖍');
  $('#rSpeak').before(btnAnn);
  function drawBar() {
    bar.textContent = '';
    const T = [['hl', '🖍 Highlight'], ['mark', '▬ Marker'], ['ink', '✎ Pen'], ['note', 'T Text'], ['erase', '⌫ Eraser']];
    for (const [k, l] of T) bar.append(h('button', { type: 'button', class: 'chipb' + (tool === k ? ' on' : ''), onclick: () => { tool = k; localStorage.setItem('shelf.annTool', k); if (k === 'ink' && HL_COLS.includes(colour)) colour = PEN_COLS[0]; if ((k === 'hl' || k === 'mark') && !HL_COLS.includes(colour)) colour = HL_COLS[0]; if (k === 'note' && !NOTE_COLS.includes(colour)) colour = NOTE_COLS[0]; drawBar(); } }, l));
    bar.append(h('span', { class: 'sepv' }));
    const cols = tool === 'note' ? NOTE_COLS : tool === 'ink' ? PEN_COLS : HL_COLS;
    if (tool !== 'erase') for (const c of cols) bar.append(h('button', { type: 'button', class: 'swb' + (colour === c ? ' on' : ''), style: { background: c }, 'aria-label': 'Colour ' + c, onclick: () => { colour = c; localStorage.setItem('shelf.annCol', c); drawBar(); } }));
    if (tool === 'ink' || tool === 'mark') { bar.append(h('span', { class: 'sepv' })); for (const [w, l] of (tool === 'ink' ? [[0.0025, 'Fine'], [0.004, 'Medium'], [0.007, 'Bold']] : [[0.018, 'Thin'], [0.03, 'Wide']])) bar.append(h('button', { type: 'button', class: 'chipb' + (Math.abs(penW - w) < 1e-6 ? ' on' : ''), onclick: () => { penW = w; localStorage.setItem('shelf.penW', w); drawBar(); } }, l)); }
    bar.append(h('span', { class: 'grow' }), h('button', { type: 'button', class: 'chipb', disabled: !undoStack.length || null, onclick: undo }, '↶ Undo'), h('button', { type: 'button', class: 'chipb', onclick: () => listPanel() }, '☰ All'), h('button', { type: 'button', class: 'chipb done', onclick: () => setActive(false) }, 'Done'));
    const hint = { hl: 'Drag across words to highlight. Tap a highlight to add a note, copy or remove it.', mark: 'Draw a highlighter stroke anywhere.', ink: 'Write or draw on the page.', note: 'Tap where the note should go.', erase: 'Tap or rub over a highlight, stroke or note to remove it.' }[tool];
    bar.title = hint;
  }
  function setActive(on) {
    if (!window.ShelfReader.item) return;
    active = on; ensureItem(); if (!on) closeList(); bar.hidden = !on; btnAnn.classList.toggle('on', on); R.classList.toggle('annot', on);
    if (on) { drawBar(); toast({ hl: 'Drag across words to highlight them.', mark: 'Marker: draw over anything.', ink: 'Pen: write on the page.', note: 'Tap to place a note.', erase: 'Rub over things to erase them.' }[tool], 2600); }
  }
  async function undo() { const u = undoStack.pop(); if (!u) return; ANN.set(u.n, u.before); await C.put('ann', { id: key(u.n), items: u.before }); paint(); drawBar(); }

  // ----- input: while the tools are on, one finger or the Pencil marks the page instead of turning it -----
  function pageAt(cx, cy) {
    const el = document.elementsFromPoint(cx, cy).find(e => e.matches && e.matches('#book .pg[data-i]')); if (!el) return null;
    const r = el.getBoundingClientRect(); let fx = (cx - r.left) / r.width; if (window.ShelfReader.rtl) fx = 1 - fx;
    return { el, n: +el.dataset.i, x: clamp(fx, 0, 1), y: clamp((cy - r.top) / r.height, 0, 1), pw: r.width };
  }
  function nearestWord(words, x, y) { let best = -1, bd = Infinity; words.forEach((w, i) => { const dx = Math.max(w[1] - x, 0, x - w[1] - w[3]), dy = Math.max(w[2] - y, 0, y - w[2] - w[4]); const d = dx * dx + dy * dy * 6; if (d < bd) { bd = d; best = i; } }); return { i: best, d: bd }; }
  const segD = (px, py, x1, y1, x2, y2) => { const dx = x2 - x1, dy = y2 - y1, l = dx * dx + dy * dy; let t = l ? ((px - x1) * dx + (py - y1) * dy) / l : 0; t = clamp(t, 0, 1); return Math.hypot(px - x1 - t * dx, py - y1 - t * dy); };
  function hitItem(items, words, x, y, ar) {
    for (let i = items.length - 1; i >= 0; i--) {
      const a = items[i];
      if (a.t === 'hl') { if (lineRects(words, a.a, a.b).some(r => x >= r.x - 0.005 && x <= r.r + 0.005 && y >= r.y - 0.004 && y <= r.b + 0.004)) return i; }
      else if (a.t === 'mark' || a.t === 'ink') { const tol = Math.max(a.w * 0.6, 0.012); for (let k = 0; k < a.pts.length - 2; k += 2) if (segD(x, y * ar, a.pts[k], a.pts[k + 1] * ar, a.pts[k + 2], a.pts[k + 3] * ar) < tol) return i; }
      else if (a.t === 'note') { if (x >= a.x - 0.01 && x <= a.x + 0.4 && y >= a.y - 0.01 && y <= a.y + 0.06) return i; }
    }
    return -1;
  }
  stage.addEventListener('pointerdown', async e => {
    if (!active || op) return;
    if (e.target.closest('#thumbs')) return;
    const at = pageAt(e.clientX, e.clientY); if (!at) return;
    e.stopImmediatePropagation(); e.preventDefault();
    try { stage.setPointerCapture(e.pointerId); } catch (er) { }
    const n = at.n, items = await annOf(n), words = await wordsOf(n), p = item.pages[n], ar = p.h / p.w;
    op = { id: e.pointerId, n, el: at.el, t: tool, x0: e.clientX, y0: e.clientY, moved: false, words, ar };
    if (tool === 'hl' && words.length) { const w = nearestWord(words, at.x, at.y); op.hl = true; op.a = w.i; op.preview = { t: 'hl', c: colour, a: w.i, b: w.i }; op.near = w.d < 0.0006; }
    else if (tool === 'hl' || tool === 'mark' || tool === 'ink') { const mk = tool === 'ink' ? 'ink' : 'mark'; op.preview = { t: mk, c: colour, w: tool === 'ink' ? penW : (tool === 'hl' ? 0.026 : penW > 0.01 ? penW : 0.026), pts: [at.x, at.y] }; }
    else if (tool === 'erase') { op.erased = items.slice(); eraseAt(op, at); }
    paintPage(at.el);
  }, true);
  stage.addEventListener('pointermove', e => {
    if (!op || e.pointerId !== op.id) return;
    e.stopImmediatePropagation();
    if (Math.hypot(e.clientX - op.x0, e.clientY - op.y0) > 6) op.moved = true;
    const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
    const r = op.el.getBoundingClientRect(), fx = cx => { let f = (cx - r.left) / r.width; return clamp(window.ShelfReader.rtl ? 1 - f : f, 0, 1); }, fy = cy => clamp((cy - r.top) / r.height, 0, 1);
    if (op.hl) { op.preview.b = nearestWord(op.words, fx(e.clientX), fy(e.clientY)).i; }
    else if (op.preview && op.preview.pts) { for (const ce of (evs.length ? evs : [e])) { const x = fx(ce.clientX), y = fy(ce.clientY), P = op.preview.pts; if (Math.hypot(x - P[P.length - 2], (y - P[P.length - 1]) * op.ar) > 0.0015) P.push(Math.round(x * 10000) / 10000, Math.round(y * 10000) / 10000); } }
    else if (op.t === 'erase') eraseAt(op, { x: fx(e.clientX), y: fy(e.clientY) });
    if (!op.raf) op.raf = requestAnimationFrame(() => { if (op) { op.raf = 0; paintPage(op.el); } });
  }, true);
  const end = async e => {
    if (!op || e.pointerId !== op.id) return;
    e.stopImmediatePropagation();
    const O = op; op = null; const n = O.n, items = ANN.get(n) || [];
    if (O.t === 'note' && !O.moved) { const at = { x: fx2(O, O.x0), y: fy2(O, O.y0) }; const hit = hitItem(items, O.words, at.x, at.y, O.ar); if (hit >= 0 && items[hit].t === 'note') return editNote(n, hit); const text = await C.ask('Note', { input: '', multiline: true, ok: 'Add note' }); if (text && text.trim()) await save(n, items.concat([{ t: 'note', x: Math.min(at.x, 0.62), y: at.y, text: text.trim(), c: NOTE_COLS.includes(colour) ? colour : NOTE_COLS[0] }]), 'note'); else paint(); return; }
    if (O.hl) {
      // a tap on an existing highlight opens its menu; otherwise the range is highlighted
      if (!O.moved) { const hit = hitItem(items, O.words, fx2(O, O.x0), fy2(O, O.y0), O.ar); if (hit >= 0 && items[hit].t === 'hl') { paint(); return hlMenu(n, hit, O.x0, O.y0); } if (!O.near) { paint(); return; } }
      const a = Math.min(O.preview.a, O.preview.b), b = Math.max(O.preview.a, O.preview.b);
      // overlapping highlights of the same colour merge
      let na = a, nb = b; const keep = [];
      for (const x of items) { if (x.t === 'hl' && x.c === O.preview.c && x.b >= na - 1 && x.a <= nb + 1) { na = Math.min(na, x.a); nb = Math.max(nb, x.b); if (x.note) O.note = (O.note ? O.note + '\n' : '') + x.note; } else keep.push(x); }
      const hl = { t: 'hl', c: O.preview.c, a: na, b: nb }; if (O.note) hl.note = O.note;
      await save(n, keep.concat([hl]), 'highlight'); drawBar(); return;
    }
    if (O.preview && O.preview.pts) { if (O.preview.pts.length >= 4 || O.t === 'ink') { if (O.preview.pts.length < 4) O.preview.pts.push(O.preview.pts[0] + 0.001, O.preview.pts[1]); await save(n, items.concat([O.preview]), O.t); drawBar(); } else paint(); return; }
    if (O.t === 'erase') { if (O.erased.length !== items.length) { ANN.set(n, O.erased); const before = items; undoStack.push({ n, before }); await C.put('ann', { id: key(n), items: O.erased }); ANN.set(n, O.erased); paint(); drawBar(); } return; }
  };
  const fx2 = (O, cx) => { const r = O.el.getBoundingClientRect(); let f = (cx - r.left) / r.width; return clamp(window.ShelfReader.rtl ? 1 - f : f, 0, 1); };
  const fy2 = (O, cy) => { const r = O.el.getBoundingClientRect(); return clamp((cy - r.top) / r.height, 0, 1); };
  stage.addEventListener('pointerup', end, true); stage.addEventListener('pointercancel', e => { if (op && e.pointerId === op.id) { e.stopImmediatePropagation(); op = null; paint(); } }, true);
  function eraseAt(O, at) { const i = hitItem(O.erased, O.words, at.x, at.y, O.ar); if (i >= 0) { O.erased = O.erased.filter((_, k) => k !== i); O.preview = null; ANN.set(O.n, O.erased); } }

  // ----- a highlight's menu, and notes -----
  function hlText(words, a, b) { return words.slice(a, b + 1).map(w => w[0]).join(' ').replace(/(\w)- (\w)/g, '$1$2'); }
  function hlMenu(n, i, cx, cy) {
    const items = ANN.get(n), a = items[i], words = WORDS.get(n) || [];
    C.menu({ x: cx, y: cy }, m => {
      m.append(h('h5', {}, '“' + hlText(words, a.a, a.b).slice(0, 60) + (hlText(words, a.a, a.b).length > 60 ? '…' : '') + '”'));
      m.append(C.mi('💬', a.note ? 'Edit note…' : 'Add a note…', async () => { const t = await C.ask('Note on this highlight', { input: a.note || '', multiline: true, ok: 'Save' }); if (t == null) return; const nx = items.slice(); nx[i] = Object.assign({}, a, { note: t.trim() || undefined }); await save(n, nx, 'note'); }));
      const row = h('div', { style: { display: 'flex', gap: '6px', padding: '6px 10px' } }, ...HL_COLS.map(c => h('i', { style: { width: '24px', height: '24px', borderRadius: '12px', background: c, cursor: 'pointer', display: 'inline-block', outline: c === a.c ? '2px solid #fff' : null }, onclick: async () => { document.querySelectorAll('.menu').forEach(x => x.remove()); const nx = items.slice(); nx[i] = Object.assign({}, a, { c }); await save(n, nx, 'colour'); } })));
      m.append(row);
      m.append(C.mi('⧉', 'Copy the text', () => { navigator.clipboard && navigator.clipboard.writeText(hlText(words, a.a, a.b)).then(() => toast('Copied')).catch(() => toast('Couldn’t copy')); }));
      for (const f of HL_HOOKS) try { f(m, { item, n, text: hlText(words, a.a, a.b), note: a.note, c: a.c }); } catch (e) { }
      if (window.PsiHub) m.append(C.mi('📝', 'Quote in Notes (links back here)', () => PsiHub.send('notes', { kind: 'html', html: quoteHTML(n, hlText(words, a.a, a.b), a.note, a.c), name: item.title + ', p. ' + (n + 1) })));
      if (window.ShelfSpeech && item.words) m.append(C.mi('🔊', 'Read aloud from here', () => window.ShelfSpeech.playAt(n, a.a)));
      m.append(C.mi('🗑', 'Remove highlight', async () => { await save(n, items.filter((_, k) => k !== i), 'remove'); drawBar(); }));
    });
  }
  async function editNote(n, i) {
    const items = ANN.get(n), a = items[i];
    const t = await C.ask('Note', { input: a.text, multiline: true, ok: 'Save', extra: h('button', { class: 'btn quiet', type: 'button', style: { marginRight: 'auto', color: '#ff8a80' }, onclick: async e => { e.target.closest('dialog').close(); await save(n, items.filter((_, k) => k !== i), 'remove'); } }, 'Delete') });
    if (t == null) return; const nx = items.slice(); nx[i] = Object.assign({}, a, { text: t.trim() }); await save(n, t.trim() ? nx : items.filter((_, k) => k !== i), 'note');
  }
  // notes are tappable in any mode
  stage.addEventListener('click', e => { const nt = e.target.closest && e.target.closest('.anote'); if (!nt) return; const pg = nt.closest('.pg[data-i]'); if (pg) editNote(+pg.dataset.i, +nt.dataset.note); }, true);

  // ----- every highlight and note in the book -----
  const closeList = () => document.querySelectorAll('#annList').forEach(e => e.remove());
  async function listPanel() {
    if (!ensureItem()) return;
    closeList();
    const recs = await C.tx('ann', 'readonly', s => s.getAll(IDBKeyRange.bound(item.id + ':', item.id + ':￿')));
    const rows = [];
    for (const r of recs.sort((a, b) => +a.id.split(':').pop() - +b.id.split(':').pop())) {
      const n = +r.id.split(':').pop(), words = await wordsOf(n);
      for (const a of r.items) {
        if (a.t === 'hl') rows.push({ n, c: a.c, text: hlText(words, a.a, a.b), note: a.note });
        else if (a.t === 'note') rows.push({ n, c: a.c, text: '', note: a.text });
        else rows.push({ n, c: a.c, text: '', note: '', kind: a.t === 'ink' ? 'Pen drawing' : 'Marker' });
      }
    }
    const box = h('div', { id: 'annList' });
    const close = closeList;
    const html = () => '<h2>' + esc(item.title) + '</h2>' + rows.map(r => '<p><b>' + srcLink(r.n) + '</b> ' + (r.text ? '<mark style="background:' + r.c + '">' + esc(r.text) + '</mark>' : '') + (r.note ? '<br><i>' + esc(r.note) + '</i>' : '') + '</p>').join('');
    const plain = () => item.title + '\n\n' + rows.map(r => 'p. ' + (r.n + 1) + ': ' + (r.text ? '“' + r.text + '”' : '') + (r.note ? '\n   Note: ' + r.note : '')).join('\n');
    box.append(h('div', { class: 'alhead' }, h('b', {}, 'Highlights and notes'), h('span', { class: 'grow' }), rows.length ? h('button', { class: 'chipb', type: 'button', onclick: () => navigator.clipboard && navigator.clipboard.writeText(plain()).then(() => toast('Copied all')) }, '⧉ Copy all') : null,
      rows.length && window.PsiHub ? h('button', { class: 'chipb', type: 'button', onclick: () => PsiHub.send('notes', { kind: 'html', html: html(), name: item.title + ' — highlights' }) }, '→ Notes') : null,
      rows.length && window.PsiHub ? h('button', { class: 'chipb', type: 'button', onclick: () => PsiHub.send('logos', { kind: 'html', html: html(), name: item.title + ' — highlights' }) }, '→ Logos') : null,
      ...LIST_HOOKS.map(f => { try { return f(item, rows); } catch (e) { return null; } }).filter(Boolean),
      h('button', { class: 'chipb done', type: 'button', onclick: close }, 'Close')));
    if (!rows.length) box.append(h('p', { class: 'alempty' }, 'No highlights or notes yet. Tap 🖍 in the top bar, then drag across words.'));
    for (const r of rows) box.append(h('div', { class: 'alrow', onclick: () => { close(); window.ShelfReader.go(r.n); } }, h('span', { class: 'alp' }, 'p. ' + (r.n + 1)), h('span', { class: 'alt' }, r.text ? h('mark', { style: { background: r.c } }, r.text) : null, r.note ? h('span', { class: 'aln' }, r.note) : null, r.kind ? h('span', { class: 'alk' }, r.kind) : null)));
    stage.append(box);
  }
  const HL_HOOKS = [], LIST_HOOKS = [];
  // a link back to a page of this book: Notes (or anything showing the html) opens Shelf at that page, beside it
  const srcUrl = n => 'shelf.html?open=' + encodeURIComponent(item.id) + '&page=' + n;
  const srcLink = (n, label) => '<a class="srclink" data-src="' + srcUrl(n) + '" href="' + srcUrl(n) + '">' + esc(label || ('p. ' + (n + 1))) + '</a>';
  function quoteHTML(n, text, note, c) {
    return (text ? '<blockquote style="margin:0;padding:2px 0 2px 10px;border-left:3px solid ' + (c || '#e0a458') + '">“' + esc(text) + '”</blockquote>' : '') + (note ? '<div><i>' + esc(note) + '</i></div>' : '') +
      '<div style="font-size:.8em;opacity:.75">— ' + srcLink(n, item.title + ', p. ' + (n + 1)) + '</div>';
  }
  const esc = s => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  window.ShelfAnn = { HL_HOOKS, LIST_HOOKS, quoteHTML: (n, t, note, c) => ensureItem() ? quoteHTML(n, t, note, c) : '', closeList, paint, setActive, listPanel, get active() { return active; }, get tool() { return tool; }, set tool(v) { tool = v; drawBar(); }, annOf, reset: () => { closeList(); item = null; ANN.clear(); WORDS.clear(); undoStack.length = 0; } };
})();
