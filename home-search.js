// Home: searching inside everything — the words of every Shelf book (PDF and EPUB text), your highlights and notes on them,
// typed text in Notes, and Logos documents. Results open right at the page.
(() => {
  'use strict';
  const $ = s => document.querySelector(s);
  function h(tag, a, ...kids) {
    const el = document.createElement(tag);
    if (a) for (const k in a) { const v = a[k]; if (v == null || v === false) continue; if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v); else el.setAttribute(k, v === true ? '' : v); }
    for (const c of kids.flat(5)) if (c != null && c !== false) el.append(c.nodeType ? c : String(c));
    return el;
  }
  function readAll(name, stores) {
    return new Promise(res => {
      const out = {}; let r; try { r = indexedDB.open(name); } catch (e) { return res(out); }
      r.onupgradeneeded = () => { try { r.transaction.abort(); } catch (e) { } };
      r.onerror = () => res(out);
      r.onsuccess = () => {
        const d = r.result, have = stores.filter(s => d.objectStoreNames.contains(s)); if (!have.length) { d.close(); return res(out); }
        const t = d.transaction(have); let left = have.length;
        for (const s of have) { const q = t.objectStore(s).getAll(); q.onsuccess = () => { out[s] = q.result || []; if (!--left) { d.close(); res(out); } }; q.onerror = () => { out[s] = []; if (!--left) { d.close(); res(out); } }; }
      };
    });
  }
  const strip = html => { const d = document.createElement('div'); d.innerHTML = String(html || '').replace(/<(br|\/p|\/div|\/li|\/h\d)[^>]*>/gi, ' $&'); return d.textContent.replace(/\s+/g, ' ').trim(); };
  const fold = s => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

  // the index: [{app, icon, colour, title, where, text, href}]
  let INDEX = null, building = null;
  async function build() {
    const idx = [], A = id => (window.PsiHub && PsiHub.byId(id)) || { icon: '•', colour: '#888', short: id };
    const [sh, nt, lg] = await Promise.all([readAll('psiphi-shelf', ['items', 'text', 'ann']), readAll('psiphi-notes', ['items', 'docs']), readAll('psiphi-logos', ['docs'])]);
    const books = new Map((sh.items || []).map(i => [i.id, i]));
    const wordsOf = new Map();
    for (const t of sh.text || []) {
      const c = t.id.lastIndexOf(':'), id = t.id.slice(0, c), n = +t.id.slice(c + 1), b = books.get(id); if (!b || !t.words || !t.words.length) continue;
      wordsOf.set(t.id, t.words);
      idx.push({ app: 'shelf', title: b.title || 'Untitled', where: 'p. ' + (n + 1), sort: n, text: t.words.map(w => w[0]).join(' ').replace(/(\w)- (\w)/g, '$1$2'), href: 'shelf.html?open=' + encodeURIComponent(id) + '&page=' + n });
    }
    for (const r of sh.ann || []) {
      const c = r.id.lastIndexOf(':'), id = r.id.slice(0, c), n = +r.id.slice(c + 1), b = books.get(id); if (!b) continue;
      const words = wordsOf.get(r.id) || [];
      for (const a of r.items || []) {
        const said = a.t === 'hl' ? words.slice(a.a, a.b + 1).map(w => w[0]).join(' ') : '';
        const note = a.note || (a.t === 'note' ? a.text : '');
        if (said || note) idx.push({ app: 'shelf', kind: a.t === 'hl' ? 'Highlight' : 'Note', title: b.title || 'Untitled', where: 'p. ' + (n + 1), sort: n, text: (said ? '“' + said + '” ' : '') + (note || ''), href: 'shelf.html?open=' + encodeURIComponent(id) + '&page=' + n });
      }
    }
    const notes = new Map((nt.items || []).filter(i => !i.trashed).map(i => [i.id, i]));
    for (const d of nt.docs || []) {
      const it = notes.get(d.id); if (!it) continue;
      (d.pages || []).forEach((pg, n) => {
        const t = (pg.items || []).filter(o => o.t === 'text' && o.html).map(o => strip(o.html)).join(' · ');
        if (t) idx.push({ app: 'notes', title: it.name || 'Untitled', where: d.kind === 'board' ? '' : 'page ' + (n + 1), sort: n, text: t, href: 'notes.html?open=' + encodeURIComponent(d.id) + (n ? '&page=' + n : '') });
      });
    }
    for (const d of lg.docs || []) { const t = d.text || strip(d.html); if (t) idx.push({ app: 'logos', title: d.name || 'Untitled', where: '', sort: 0, text: t, href: 'logos.html?proj=' + encodeURIComponent(d.id) }); }
    for (const e of idx) { const a = A(e.app); e.icon = a.icon; e.colour = a.colour; e.f = fold(e.text); }
    return idx;
  }
  const index = () => INDEX ? Promise.resolve(INDEX) : (building || (building = build().then(x => { INDEX = x; building = null; return x; })));

  function snippet(e, terms) {
    const f = e.f, at = Math.max(0, f.indexOf(terms[0])), a = Math.max(0, at - 60), b = Math.min(e.text.length, at + terms[0].length + 90);
    const s = (a ? '…' : '') + e.text.slice(a, b) + (b < e.text.length ? '…' : ''), fs = fold(s), out = h('span', { class: 'snip' });
    // mark every term in the snippet
    const marks = []; for (const t of terms) { let i = 0; while ((i = fs.indexOf(t, i)) >= 0) { marks.push([i, i + t.length]); i += t.length; } }
    marks.sort((x, y) => x[0] - y[0]); let p = 0;
    for (const [x, y] of marks) { if (x < p) continue; out.append(s.slice(p, x), h('mark', {}, s.slice(x, y))); p = y; }
    out.append(s.slice(p)); return out;
  }

  let seq = 0, tm = 0;
  async function run() {
    const q = ($('#q').value || '').trim(), box = $('#deep');
    if (q.length < 2) { box.hidden = true; box.textContent = ''; return; }
    const my = ++seq, terms = fold(q).split(/\s+/).filter(Boolean);
    const idx = await index(); if (my !== seq) return;
    // every term must appear; an exact phrase ranks first
    const phrase = fold(q), hits = idx.filter(e => terms.every(t => e.f.includes(t)));
    hits.sort((a, b) => (b.f.includes(phrase) - a.f.includes(phrase)) || a.title.localeCompare(b.title) || a.sort - b.sort);
    box.textContent = ''; box.hidden = false;
    box.append(h('h2', {}, 'Inside your files', h('span', { style: { textTransform: 'none', letterSpacing: 0, fontWeight: 400 } }, hits.length ? hits.length + (hits.length === 1 ? ' place' : ' places') : 'nothing found')));
    const list = h('div', { class: 'deeplist' }); box.append(list);
    for (const e of hits.slice(0, 80)) {
      list.append(h('a', { class: 'deep', href: e.href },
        h('span', { class: 'ic', style: { background: e.colour } }, e.icon),
        h('span', { class: 'dt' }, h('b', {}, e.title), e.where ? h('span', { class: 'wh' }, ' · ' + e.where) : null, e.kind ? h('span', { class: 'kd' }, e.kind) : null, h('br'), snippet(e, terms))));
    }
    if (hits.length > 80) list.append(h('p', { class: 'more' }, 'Showing the first 80. Add another word to narrow it down.'));
  }

  const st = h('style', {}, `#deep h2 span{color:var(--muted);font-size:13px}
.deeplist{display:flex;flex-direction:column;gap:6px}
.deep{display:flex;gap:12px;align-items:flex-start;padding:10px 12px;border-radius:12px;background:var(--panel);border:1px solid var(--rule)}
.deep:hover{border-color:#4a4a58}
.deep .ic{width:30px;height:30px;border-radius:9px;display:grid;place-items:center;flex:none;color:#111;font-size:15px}
.deep .dt{min-width:0;font-size:14px;line-height:1.45}
.deep .wh{color:var(--muted)}
.deep .kd{margin-left:8px;font-size:11px;padding:1px 6px;border-radius:6px;background:var(--panel2);color:var(--muted)}
.deep .snip{color:#c9c9d3}
.deep mark{background:rgba(224,164,88,.35);color:inherit;border-radius:3px;padding:0 1px}
.deeplist .more{color:var(--muted);font-size:13px}`);
  document.head.append(st);
  const sec = h('section', { id: 'deep', hidden: true });
  const files = $('#files'); if (files) files.after(sec); else document.body.append(sec);
  $('#q').addEventListener('input', () => { clearTimeout(tm); tm = setTimeout(run, 220); });
  // the index is rebuilt when you come back to Home
  addEventListener('pageshow', () => { INDEX = null; if (($('#q').value || '').trim().length >= 2) run(); });
  window.PsiHomeSearch = { run, rebuild: () => { INDEX = null; } };
})();
