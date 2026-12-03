// Shelf reading comforts: sepia and night pages, press and hold a word to look it up (English and German),
// and a sleep timer for read-aloud.
(() => {
  'use strict';
  const C = window.ShelfCore; if (!C) return;
  const { h, toast } = C, $ = s => document.querySelector(s);
  const LS = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; } };
  const LSs = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { } };

  // ---------- page themes ----------
  const THEMES = [['paper', '📄', 'Paper'], ['sepia', '🟫', 'Sepia (warmer, softer)'], ['night', '🌙', 'Night (light text on dark)']];
  function setTheme(t) { const R = $('#reader'); THEMES.forEach(([k]) => R.classList.toggle('theme-' + k, k === t)); LSs('shelf.theme', t); }
  setTheme(LS('shelf.theme', 'paper'));

  // ---------- sleep timer ----------
  let sleep = null;
  function setSleep(min) {
    if (sleep) { clearTimeout(sleep.t); clearInterval(sleep.i); sleep = null; }
    const chip = $('#sleepChip'); if (chip) chip.remove();
    if (!min) { toast('Sleep timer off'); return; }
    const end = Date.now() + min * 6e4;
    const el = h('button', { id: 'sleepChip', type: 'button', title: 'Sleep timer: tap to turn off', onclick: () => setSleep(0) }, '');
    const tick = () => { const s = Math.max(0, Math.round((end - Date.now()) / 1000)); el.textContent = '🌙 ' + Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
    const sp = $('#speak'); (sp || $('#rbar')).append(el); tick();
    sleep = { end, i: setInterval(tick, 1000), t: setTimeout(() => { if (window.ShelfSpeech) ShelfSpeech.stop(); setSleep(0); toast('Sleep timer: read-aloud stopped. Good night 🌙', 5000); }, min * 6e4) };
    toast('Read-aloud will stop in ' + min + ' minutes.');
  }

  // ---------- the reader's ⋯ menu gets these ----------
  $('#rMore').addEventListener('click', () => setTimeout(() => {
    const m = document.querySelector('.menu'); if (!m || m.querySelector('[data-comfort]')) return;
    const cur = LS('shelf.theme', 'paper'), box = h('div', { 'data-comfort': '1' });
    box.append(h('h5', {}, 'Page'), ...THEMES.map(([k, ic, l]) => C.mi(cur === k ? '●' : '○', l, () => setTheme(k))));
    box.append(h('h5', {}, 'Sleep timer for read-aloud' + (sleep ? ' (on)' : '')), h('div', { class: 'sleeprow' }, ...[5, 15, 30, 45, 60].map(n => h('button', { type: 'button', class: 'chipb', onclick: () => { document.querySelectorAll('.menu').forEach(x => x.remove()); setSleep(n); } }, n + ' min')), sleep ? h('button', { type: 'button', class: 'chipb', onclick: () => { document.querySelectorAll('.menu').forEach(x => x.remove()); setSleep(0); } }, 'Off') : null));
    box.append(h('hr'));
    m.prepend(box);
  }, 0));

  // ---------- press and hold a word to look it up ----------
  const stage = $('#stage'), WORDS = new Map();
  async function wordsOf(it, n) { const k = it.id + ':' + n; if (!WORDS.has(k)) WORDS.set(k, await C.getText(it.id, n)); return WORDS.get(k); }
  async function wordAt(x, y) {
    const it = window.ShelfReader && ShelfReader.item; if (!it) return null;
    for (const pg of document.querySelectorAll('#reader .pg[data-i]')) {
      const r = pg.getBoundingClientRect(); if (x < r.left || x > r.right || y < r.top || y > r.bottom) continue;
      const n = +pg.dataset.i, fx = (x - r.left) / r.width, fy = (y - r.top) / r.height, ws = await wordsOf(it, n);
      let best = null, bd = 1e9;
      ws.forEach((w, i) => { const dx = fx < w[1] ? w[1] - fx : fx > w[1] + w[3] ? fx - w[1] - w[3] : 0, dy = fy < w[2] ? w[2] - fy : fy > w[2] + w[4] ? fy - w[2] - w[4] : 0, d = dx * 3 + dy; if (d < bd) { bd = d; best = i; } });
      if (best != null && bd < 0.03) return { n, i: best, w: ws[best], rect: r, words: ws };
    }
    return null;
  }
  let hold = null;
  stage.addEventListener('pointerdown', e => {
    if (e.button > 0 || (window.ShelfAnn && ShelfAnn.active) || e.target.closest('#annList,#thumbs,button,a,input,.menu')) return;
    const x = e.clientX, y = e.clientY;
    hold = { id: e.pointerId, x, y, fired: false, t: setTimeout(async () => { if (!hold) return; hold.fired = true; const w = await wordAt(x, y); if (w) lookup(w, x, y); else toast('No word there to look up (this page may need its text found first).'); }, 550) };
  }, true);
  stage.addEventListener('pointermove', e => { if (hold && e.pointerId === hold.id && Math.hypot(e.clientX - hold.x, e.clientY - hold.y) > 9) { clearTimeout(hold.t); hold = null; } }, true);
  const up = e => {
    if (!hold || e.pointerId !== hold.id) return; clearTimeout(hold.t);
    // after a look-up, the lift of the finger mustn't also turn the page
    if (hold.fired) { e.stopImmediatePropagation(); e.preventDefault(); try { stage.dispatchEvent(new PointerEvent('pointercancel', { pointerId: e.pointerId, bubbles: true })); } catch (er) { } }
    hold = null;
  };
  stage.addEventListener('pointerup', up, true);
  stage.addEventListener('contextmenu', e => { if (e.target.closest('#stage')) e.preventDefault(); });

  const clean = t => String(t || '').replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
  const stripTags = s => { const d = document.createElement('div'); d.innerHTML = s; return d.textContent.trim(); };
  const LANGS = { en: 'English', de: 'German', fr: 'French', es: 'Spanish', it: 'Italian', la: 'Latin', nl: 'Dutch' };
  async function define(word) {
    const tries = [word, word.toLowerCase()].filter((v, i, a) => a.indexOf(v) === i);
    for (const w of tries) {
      try {
        const r = await fetch('https://en.wiktionary.org/api/rest_v1/page/definition/' + encodeURIComponent(w) + '?redirect=true'); if (!r.ok) continue;
        const j = await r.json(); const out = [];
        for (const lang of Object.keys(j).sort((a, b) => (a === 'en' ? -2 : a === 'de' ? -1 : 0) - (b === 'en' ? -2 : b === 'de' ? -1 : 0))) {
          for (const e of j[lang] || []) { const defs = (e.definitions || []).map(d => stripTags(d.definition)).filter(Boolean).slice(0, 3); if (defs.length) out.push({ lang: (j[lang][0] && j[lang][0].language) || LANGS[lang] || lang, pos: e.partOfSpeech, defs }); }
          if (out.length >= 5) break;
        }
        if (out.length) return out;
      } catch (e) { if (!navigator.onLine) throw new Error('offline'); }
    }
    return [];
  }
  function lookup(hit, x, y) {
    document.querySelectorAll('#lookup').forEach(e => e.remove());
    const word = clean(hit.w[0]); if (!word) return;
    const body = h('div', { class: 'lkbody' }, h('p', { class: 'lkm' }, 'Looking up…'));
    const say = () => { try { const u = new SpeechSynthesisUtterance(word); speechSynthesis.cancel(); speechSynthesis.speak(u); } catch (e) { } };
    const box = h('div', { id: 'lookup', role: 'dialog', 'aria-label': 'Look up ' + word },
      h('div', { class: 'lkhead' }, h('b', {}, word), h('span', { style: { flex: 1 } }),
        h('button', { class: 'chipb', type: 'button', title: 'Say it', onclick: say }, '🔊'),
        window.ShelfSpeech ? h('button', { class: 'chipb', type: 'button', title: 'Read aloud from this word', onclick: () => { box.remove(); ShelfSpeech.playAt(hit.n, hit.i); } }, '▶ From here') : null,
        h('button', { class: 'chipb', type: 'button', onclick: () => { navigator.clipboard && navigator.clipboard.writeText(word).then(() => toast('Copied')); } }, '⧉'),
        h('button', { class: 'chipb', type: 'button', 'aria-label': 'Close', onclick: () => box.remove() }, '✕')), body,
      h('a', { class: 'lkmore', href: 'https://en.wiktionary.org/wiki/' + encodeURIComponent(word.toLowerCase()), target: '_blank', rel: 'noopener' }, 'More on Wiktionary ↗'));
    document.body.append(box);
    const W = box.offsetWidth, H = 260; box.style.left = Math.max(8, Math.min(innerWidth - W - 8, x - W / 2)) + 'px'; box.style.top = (y + 24 + H < innerHeight ? y + 24 : Math.max(8, y - H - 24)) + 'px';
    setTimeout(() => { const off = e => { if (!box.contains(e.target)) { box.remove(); removeEventListener('pointerdown', off, true); } }; addEventListener('pointerdown', off, true); }, 0);
    define(word).then(list => {
      body.textContent = '';
      if (!list.length) { body.append(h('p', { class: 'lkm' }, 'No dictionary entry found for “' + word + '”.')); return; }
      let lastLang = '';
      for (const e of list) { if (e.lang !== lastLang) { body.append(h('div', { class: 'lklang' }, e.lang)); lastLang = e.lang; } body.append(h('div', { class: 'lkpos' }, e.pos), h('ol', {}, e.defs.map(d => h('li', {}, d)))); }
    }).catch(() => { body.textContent = ''; body.append(h('p', { class: 'lkm' }, 'You’re offline, so the dictionary can’t be reached.')); });
  }

  document.head.append(h('style', {}, `#reader.theme-sepia .pg img,#reader.theme-sepia .sheet img{filter:sepia(.45) saturate(.85) brightness(.95) contrast(.96)}
#reader.theme-sepia .pg,#reader.theme-sepia .sheet{background:#efe2c6!important}
#reader.theme-night .pg img,#reader.theme-night .sheet img{filter:invert(.92) hue-rotate(180deg) brightness(.95) contrast(.92)}
#reader.theme-night .pg,#reader.theme-night .sheet{background:#1e1c1a!important}
#reader.theme-night .gut{opacity:.4}
#stage img{-webkit-touch-callout:none;-webkit-user-select:none;user-select:none}
.sleeprow{display:flex;flex-wrap:wrap;gap:6px;padding:4px 10px 8px}
#sleepChip{margin-left:6px;border:1px solid var(--rule);background:var(--panel);color:inherit;border-radius:14px;padding:3px 10px;font:inherit;font-size:13px;cursor:pointer}
#lookup{position:fixed;z-index:70;width:min(360px,92vw);max-height:min(60vh,420px);overflow:auto;background:#2b221c;color:var(--ink);border:1px solid var(--rule);border-radius:14px;box-shadow:0 16px 40px rgba(0,0,0,.55);padding:10px 12px}
.lkhead{display:flex;align-items:center;gap:6px;position:sticky;top:-10px;background:#2b221c;padding:2px 0 6px}
.lkhead b{font:600 19px Georgia,serif}
.lklang{margin-top:8px;font:600 11px system-ui;letter-spacing:.06em;text-transform:uppercase;color:var(--accent,#e0a458)}
.lkpos{font-style:italic;color:var(--muted);font-size:13px;margin-top:4px}
#lookup ol{margin:4px 0 0;padding-left:20px;font-size:14px;line-height:1.45}
.lkm{color:var(--muted);margin:6px 0}
.lkmore{display:inline-block;margin-top:8px;color:var(--muted);font-size:12.5px}`));
  window.ShelfComfort = { setTheme, setSleep, lookup, wordAt, define };
})();
