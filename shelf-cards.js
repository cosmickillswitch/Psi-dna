// Shelf: flashcards. Make cards from highlights (hide the words you want to recall, or ask your own question),
// or write your own (handy for German too). Review on a spaced-repetition schedule: what you know well comes back
// less and less often, what you miss comes back soon.
(() => {
  'use strict';
  const C = window.ShelfCore; if (!C) return;
  const { h, toast, ask, menu, mi } = C;
  const $ = s => document.querySelector(s);
  const DAY = 864e5, MIN = 6e4;

  // ---------- storage: its own small database ----------
  let dbp = null;
  const db = () => dbp || (dbp = new Promise((res, rej) => { const r = indexedDB.open('psiphi-cards', 1); r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains('cards')) r.result.createObjectStore('cards', { keyPath: 'id' }); }; r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }));
  const tx = async (mode, fn) => { const d = await db(); return new Promise((res, rej) => { const t = d.transaction('cards', mode), q = fn(t.objectStore('cards')); let out; if (q) q.onsuccess = () => { out = q.result; }; t.oncomplete = () => res(out); t.onerror = () => rej(t.error); }); };
  const all = () => tx('readonly', s => s.getAll()).then(x => x || []);
  const put = c => tx('readwrite', s => s.put(c));
  const del = id => tx('readwrite', s => s.delete(id));
  const uid = () => 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  function newCard(o) { return Object.assign({ id: uid(), created: Date.now(), due: Date.now(), ivl: 0, ease: 2.5, reps: 0, lapses: 0, deck: 'My cards' }, o); }

  // ---------- scheduling (a gentle SM-2, like Anki) ----------
  function next(c, grade) { // grade 1 again, 2 hard, 3 good, 4 easy → new card fields
    let { ivl, ease, reps, lapses } = c; const now = Date.now(); let due;
    if (grade === 1) { lapses++; ease = Math.max(1.3, ease - 0.2); ivl = 0; reps = 0; due = now + MIN; }
    else {
      if (grade === 2) { ivl = ivl ? Math.max(1, ivl * 1.2) : 0.5; ease = Math.max(1.3, ease - 0.15); }
      else if (grade === 3) ivl = !ivl ? 1 : ivl < 1 ? 1 : reps === 1 ? Math.max(3, ivl * ease) : ivl * ease;
      else { ivl = !ivl ? 4 : ivl * ease * 1.3; ease += 0.15; }
      reps++; due = now + ivl * DAY;
    }
    return { ivl, ease, reps, lapses, due, last: now };
  }
  const span = d => d < 1 / 24 ? '1 min' : d < 1 ? Math.round(d * 24) + ' h' : d < 30 ? Math.round(d) + ' d' : d < 365 ? Math.round(d / 30) + ' mo' : (d / 365).toFixed(1) + ' y';
  const spanOf = (c, g) => { const n = next(c, g); return span((n.due - Date.now()) / DAY); };

  // ---------- making cards ----------
  const STOP = new Set('the a an and or of to in on for with by from as at is are was were be been this that these those it its into than then also such which who whom whose not no can may might will would should could has have had do does did more most less very their there they them our we you your he she his her'.split(' '));
  function autoCloze(text) { // hide the most telling word (the longest that isn't a little word)
    const w = text.split(/\s+/); let best = -1;
    w.forEach((x, i) => { const k = x.replace(/[^\p{L}\p{N}-]/gu, ''); if (k.length > 3 && !STOP.has(k.toLowerCase()) && (best < 0 || k.length > w[best].replace(/[^\p{L}\p{N}-]/gu, '').length)) best = i; });
    return best < 0 ? null : [best];
  }
  function clozeFront(words, hide) { return words.map((w, i) => hide.has(i) ? w.replace(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu, m => '_'.repeat(Math.min(10, Math.max(3, m.length)))) : w).join(' '); }

  function makeDialog(src) { // src: {item, n, text, note}
    const words = src.text.split(/\s+/).filter(Boolean), hide = new Set();
    const d = h('dialog', { style: { width: 'min(600px,95vw)' } });
    const chips = h('div', { class: 'ccchips' }, words.map((w, i) => h('button', { type: 'button', class: 'ccw', onclick: e => { hide.has(i) ? hide.delete(i) : hide.add(i); e.currentTarget.classList.toggle('on', hide.has(i)); prev(); } }, w)));
    const q = h('input', { type: 'text', placeholder: 'Or write a question, and the highlight is the answer', class: 'ccin' });
    const pv = h('div', { class: 'ccprev' });
    const prev = () => { pv.textContent = hide.size ? clozeFront(words, hide) : q.value.trim() ? q.value.trim() : 'Tap the words to hide, or write a question.'; };
    q.addEventListener('input', prev);
    d.append(h('div', { class: 'dlg' }, h('h2', {}, '🃏 Make a flashcard'), h('p', { style: { margin: '0 0 8px', color: 'var(--muted)' } }, 'Tap the words you want to remember — they’ll be hidden on the card.'), chips, q, h('label', {}, 'The card will ask'), pv,
      h('div', { class: 'acts' }, h('button', { class: 'btn quiet', type: 'button', onclick: () => d.close() }, 'Cancel'), h('button', { class: 'btn primary', type: 'button', onclick: async () => {
        const question = q.value.trim(); if (!hide.size && !question) return toast('Tap a word to hide, or write a question.');
        await put(newCard({ kind: hide.size ? 'cloze' : 'qa', front: hide.size ? clozeFront(words, hide) : question, back: src.text, note: src.note || '', deck: src.item.title, src: { item: src.item.id, page: src.n } }));
        d.close(); toast('Card made. 🃏 Review shows it.'); badge();
      } }, 'Make card'))));
    d.addEventListener('close', () => setTimeout(() => d.remove(), 50)); document.body.append(d); prev(); d.showModal();
  }
  async function cardsFromAll(item, rows) {
    const have = new Set((await all()).filter(c => c.src && c.src.item === item.id).map(c => c.back + '|' + c.src.page));
    let n = 0;
    for (const r of rows) {
      if (!r.text || have.has(r.text + '|' + r.n)) continue;
      const words = r.text.split(/\s+/).filter(Boolean), pick = r.note ? null : autoCloze(r.text);
      if (!r.note && !pick) continue;
      await put(newCard({ kind: r.note ? 'qa' : 'cloze', front: r.note ? r.note : clozeFront(words, new Set(pick)), back: r.text, deck: item.title, src: { item: item.id, page: r.n } })); n++;
    }
    toast(n ? 'Made ' + n + ' card' + (n > 1 ? 's' : '') + ' (a key word hidden in each; notes became questions).' : 'Every highlight already has a card.', 4500); badge();
  }
  async function ownCard(deck) {
    const d = h('dialog', { style: { width: 'min(520px,95vw)' } });
    const decks = [...new Set((await all()).map(c => c.deck))];
    const f = h('textarea', { rows: 2, class: 'ccin', placeholder: 'Front: e.g. the cat' }), b = h('textarea', { rows: 2, class: 'ccin', placeholder: 'Back: e.g. die Katze' });
    const dk = h('input', { type: 'text', class: 'ccin', list: 'ccdecks', value: deck || decks[0] || 'German' });
    const both = h('input', { type: 'checkbox' });
    d.append(h('div', { class: 'dlg' }, h('h2', {}, '＋ New card'), h('label', {}, 'Front'), f, h('label', {}, 'Back'), b, h('label', {}, 'Deck'), dk, h('datalist', { id: 'ccdecks' }, decks.map(x => h('option', { value: x }))),
      h('label', { style: { display: 'flex', gap: '8px', alignItems: 'center', color: 'var(--ink)' } }, both, 'Also make the reverse card (back → front)'),
      h('div', { class: 'acts' }, h('button', { class: 'btn quiet', type: 'button', onclick: () => d.close() }, 'Done'), h('button', { class: 'btn primary', type: 'button', onclick: async () => {
        const F = f.value.trim(), B = b.value.trim(); if (!F || !B) return toast('Fill in both sides.');
        await put(newCard({ kind: 'qa', front: F, back: B, deck: dk.value.trim() || 'My cards' })); if (both.checked) await put(newCard({ kind: 'qa', front: B, back: F, deck: dk.value.trim() || 'My cards' }));
        f.value = ''; b.value = ''; f.focus(); toast('Added. Make another, or tap Done.'); badge(); if (REV.open) REV.refresh();
      } }, 'Add card'))));
    d.addEventListener('close', () => setTimeout(() => d.remove(), 50)); document.body.append(d); d.showModal(); setTimeout(() => f.focus(), 50);
  }

  // ---------- reviewing ----------
  const REV = { open: false };
  async function review(onlyDeck) {
    document.querySelectorAll('#ccRev').forEach(x => x.remove());
    const box = h('section', { id: 'ccRev', role: 'dialog', 'aria-label': 'Flashcards' }); document.body.append(box); REV.open = true;
    let deck = onlyDeck || null, queue = [], cur = null, shown = false, done = 0;
    const close = () => { box.remove(); REV.open = false; removeEventListener('keydown', key); badge(); };
    async function load() { const cs = await all(), now = Date.now(); queue = cs.filter(c => c.due <= now && (!deck || c.deck === deck)).sort((a, b) => a.due - b.due); return cs; }
    REV.refresh = async () => { await load(); if (!cur) nextCard(); else drawTop(); };
    let top = h('div', { class: 'cctop' }), stage = h('div', { class: 'ccstage' }), foot = h('div', { class: 'ccfoot' });
    box.append(top, stage, foot);
    async function drawTop() {
      const cs = await all(), decks = [...new Set(cs.map(c => c.deck))].sort(), now = Date.now();
      const sel = h('select', { class: 'btn', onchange: async () => { deck = sel.value || null; await load(); cur = null; nextCard(); } }, h('option', { value: '' }, 'All decks (' + cs.filter(c => c.due <= now).length + ' due)'), decks.map(d => h('option', { value: d, selected: d === deck || null }, d + ' (' + cs.filter(c => c.deck === d && c.due <= now).length + ')')));
      top.textContent = ''; top.append(h('b', {}, '🃏 Flashcards'), sel, h('span', { class: 'grow' }), h('span', { class: 'ccn' }, done ? done + ' done · ' : '', queue.length + ' to go'), h('button', { class: 'btn', type: 'button', onclick: () => ownCard(deck) }, '＋ New card'), h('button', { class: 'btn', type: 'button', onclick: () => manage() }, 'All cards'), h('button', { class: 'btn primary', type: 'button', onclick: close }, 'Close'));
    }
    function nextCard() {
      cur = queue.shift() || null; shown = false; drawTop(); stage.textContent = ''; foot.textContent = '';
      if (!cur) {
        stage.append(h('div', { class: 'cccard empty' }, h('div', { class: 'ccq' }, done ? '🎉 That’s everything due' + (deck ? ' in ' + deck : '') + '.' : 'Nothing due right now.'), h('p', {}, 'Make cards from highlights (tap a highlight → 🃏 Make a flashcard), or ＋ New card for anything else.')));
        all().then(cs => { const nx = cs.filter(c => !deck || c.deck === deck).sort((a, b) => a.due - b.due)[0]; if (nx) stage.firstChild.append(h('p', {}, 'Next card in ' + span((nx.due - Date.now()) / DAY) + '.')); });
        return;
      }
      const card = h('div', { class: 'cccard', onclick: () => { if (!shown) reveal(); } }, h('div', { class: 'ccdeck' }, cur.deck), h('div', { class: 'ccq' }, cur.front));
      stage.append(card);
      foot.append(h('button', { class: 'btn primary big', type: 'button', onclick: reveal }, 'Show answer'));
    }
    function reveal() {
      if (!cur || shown) return; shown = true;
      const card = stage.querySelector('.cccard');
      card.append(...[h('hr'), h('div', { class: 'cca' }, cur.back), cur.note && cur.kind === 'cloze' ? h('div', { class: 'ccnote' }, cur.note) : null,
        cur.src ? h('button', { class: 'chipb', type: 'button', onclick: e => { e.stopPropagation(); const s = cur.src; close(); if (C.ITEMS.has(s.item)) { C.openReader(s.item); setTimeout(() => window.ShelfReader && ShelfReader.go(s.page), 80); } } }, '📖 ' + (C.ITEMS.get(cur.src.item) || { title: 'the book' }).title.slice(0, 40) + ', p. ' + (cur.src.page + 1)) : null].filter(Boolean));
      foot.textContent = '';
      for (const [g, l, cls] of [[1, 'Again', 'again'], [2, 'Hard', 'hard'], [3, 'Good', 'good'], [4, 'Easy', 'easy']]) foot.append(h('button', { class: 'btn ccg ' + cls, type: 'button', onclick: () => grade(g) }, h('b', {}, l), h('small', {}, spanOf(cur, g))));
    }
    async function grade(g) {
      if (!cur || !shown) return;
      const c = Object.assign({}, cur, next(cur, g)); await put(c); done++;
      if (g === 1) queue.push(c); // comes back this session
      nextCard();
    }
    function key(e) {
      if (e.target.closest('input,textarea,select') || document.querySelector('dialog[open]')) return;
      if (e.key === 'Escape') close();
      else if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); shown ? grade(3) : reveal(); }
      else if (shown && /^[1-4]$/.test(e.key)) grade(+e.key);
    }
    addEventListener('keydown', key);
    async function manage() {
      const cs = (await all()).filter(c => !deck || c.deck === deck).sort((a, b) => a.due - b.due);
      const d = h('dialog', { style: { width: 'min(640px,95vw)' } }), list = h('div', { class: 'cclist' });
      for (const c of cs) list.append(h('div', { class: 'ccrow' }, h('span', { class: 'ccrf' }, c.front), h('span', { class: 'ccrd' }, c.deck + ' · ' + (c.due <= Date.now() ? 'due' : 'in ' + span((c.due - Date.now()) / DAY))), h('button', { class: 'btn quiet', type: 'button', title: 'Delete card', onclick: async e => { await del(c.id); e.currentTarget.closest('.ccrow').remove(); queue = queue.filter(x => x.id !== c.id); drawTop(); badge(); } }, '🗑')));
      if (!cs.length) list.append(h('p', { style: { color: 'var(--muted)' } }, 'No cards yet.'));
      d.append(h('div', { class: 'dlg' }, h('h2', {}, (deck || 'All cards') + ' · ' + cs.length), list, h('div', { class: 'acts' }, h('button', { class: 'btn primary', type: 'button', onclick: () => d.close() }, 'Done'))));
      d.addEventListener('close', () => setTimeout(() => d.remove(), 50)); document.body.append(d); d.showModal();
    }
    await load(); nextCard();
  }

  // ---------- the button, with how many are due ----------
  const btn = h('button', { class: 'btn', id: 'ccBtn', type: 'button', title: 'Flashcards: review what’s due', onclick: () => review() }, '🃏 ', h('span', { id: 'ccDue' }, 'Cards'));
  const vb = $('#viewBtn'); if (vb) vb.before(btn);
  async function badge() { try { const n = (await all()).filter(c => c.due <= Date.now()).length; const el = $('#ccDue'); if (el) el.textContent = n ? n + ' due' : 'Cards'; btn.classList.toggle('on', n > 0); } catch (e) { } }
  badge(); setInterval(badge, 60000);

  // hook into highlights, the highlights list, and a book's menu
  if (window.ShelfAnn) {
    ShelfAnn.HL_HOOKS.push((m, src) => { if (src.text) m.append(mi('🃏', 'Make a flashcard…', () => makeDialog(src))); });
    ShelfAnn.LIST_HOOKS.push((item, rows) => rows.some(r => r.text) ? h('button', { class: 'chipb', type: 'button', onclick: () => cardsFromAll(item, rows) }, '🃏 Cards from all') : null);
  }
  C.HOOKS.item.push(it => [mi('🃏', 'Review this book’s cards', () => review(it.title))]);

  const st = h('style', {}, `#ccRev{position:fixed;inset:0;z-index:60;background:var(--bg,#17120e);display:flex;flex-direction:column;padding:env(safe-area-inset-top) max(14px,env(safe-area-inset-right)) env(safe-area-inset-bottom) max(14px,env(safe-area-inset-left))}
.cctop{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:10px 0}.cctop .grow{flex:1}.ccn{color:var(--muted);font-size:13px}
.ccstage{flex:1;display:grid;place-items:center;overflow:auto;padding:10px 0}
.cccard{width:min(680px,100%);min-height:260px;background:#fbf8f1;color:#1d1d1f;border-radius:18px;padding:28px 30px;box-shadow:0 20px 50px rgba(0,0,0,.45);cursor:pointer;display:flex;flex-direction:column;gap:12px}
.cccard.empty{background:var(--panel);color:var(--ink);cursor:default}
.cccard hr{border:none;border-top:1px solid #e2dccf;width:100%;margin:6px 0}
.ccdeck{font:600 12px system-ui;letter-spacing:.06em;text-transform:uppercase;color:#8a6a3a}
.ccq{font:24px/1.45 Georgia,serif}.cca{font:20px/1.5 Georgia,serif;color:#333}.ccnote{font-style:italic;color:#666}
.cccard .chipb{align-self:flex-start;color:#5a4220;background:#f1e9da;border:1px solid #d8cbb3}
.ccfoot{display:flex;gap:10px;justify-content:center;padding:12px 0 18px;flex-wrap:wrap}
.ccfoot .big{min-width:220px;height:48px;font-size:17px}
.ccg{flex-direction:column;min-width:96px;height:58px;gap:2px}.ccg small{color:var(--muted);font-size:12px}
.ccg.again b{color:#ff8a80}.ccg.hard b{color:#f0c674}.ccg.good b{color:#9be27a}.ccg.easy b{color:#7ad7f0}
.ccchips{display:flex;flex-wrap:wrap;gap:5px;margin:6px 0 10px;max-height:40vh;overflow:auto}
.ccw{border:1px solid var(--rule);background:var(--panel);border-radius:8px;padding:4px 7px;cursor:pointer;font:15px Georgia,serif;color:inherit}
.ccw.on{background:var(--accent,#e0a458);color:#1b1306;border-color:transparent}
.ccin{width:100%;box-sizing:border-box;background:var(--panel);border:1px solid var(--rule);border-radius:9px;padding:9px 10px;font:inherit;color:inherit}
.ccprev{background:#fbf8f1;color:#1d1d1f;border-radius:10px;padding:12px 14px;font:17px/1.45 Georgia,serif}
.cclist{max-height:60vh;overflow:auto;display:flex;flex-direction:column;gap:4px}
.ccrow{display:flex;gap:10px;align-items:center;padding:6px 8px;border-radius:8px;background:var(--panel)}.ccrf{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.ccrd{color:var(--muted);font-size:12.5px;white-space:nowrap}`);
  document.head.append(st);
  window.ShelfCards = { review, makeDialog, cardsFromAll, ownCard, next, all, put, autoCloze, clozeFront, badge };
})();
