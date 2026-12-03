// Shelf EPUB: unzip, read the package, lay each chapter out into pages, and paint them, keeping every word's position.
(() => {
  'use strict';
  const C = window.ShelfCore, { $, h, toast } = C;

  // ----- a small unzip (stored and deflated entries) using the browser's own decompression -----
  async function unzip(buf) {
    const u8 = new Uint8Array(buf), dv = new DataView(buf), td = new TextDecoder();
    let eo = -1; for (let i = u8.length - 22; i >= Math.max(0, u8.length - 66000); i--) if (dv.getUint32(i, true) === 0x06054b50) { eo = i; break; }
    if (eo < 0) throw new Error('That file isn’t a valid EPUB (no zip directory).');
    const count = dv.getUint16(eo + 10, true); let p = dv.getUint32(eo + 16, true);
    const files = new Map();
    for (let n = 0; n < count && dv.getUint32(p, true) === 0x02014b50; n++) {
      const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true), nlen = dv.getUint16(p + 28, true), elen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true), lho = dv.getUint32(p + 42, true);
      const name = td.decode(u8.subarray(p + 46, p + 46 + nlen));
      files.set(name, { method, csize, lho });
      p += 46 + nlen + elen + clen;
    }
    const cache = new Map();
    async function read(name) {
      const f = files.get(name); if (!f) return null;
      if (cache.has(name)) return cache.get(name);
      const start = f.lho + 30 + dv.getUint16(f.lho + 26, true) + dv.getUint16(f.lho + 28, true), raw = u8.subarray(start, start + f.csize);
      let out;
      if (f.method === 0) out = raw.slice();
      else if (f.method === 8) { if (typeof DecompressionStream === 'undefined') throw new Error('This browser can’t unzip EPUBs (it needs iPadOS 16.4 or later).'); out = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()); }
      else throw new Error('Unsupported compression in this EPUB.');
      cache.set(name, out); return out;
    }
    return { files, read, text: async n => { const b = await read(n); return b ? new TextDecoder().decode(b) : null; } };
  }
  const dirOf = p => p.includes('/') ? p.slice(0, p.lastIndexOf('/') + 1) : '';
  function resolve(base, href) {
    href = decodeURIComponent(href.split('#')[0]);
    if (!href) return '';
    const parts = (dirOf(base) + href).split('/'), out = [];
    for (const s of parts) { if (s === '..') out.pop(); else if (s !== '.') out.push(s); }
    return out.join('/');
  }
  const MIME = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', svg: 'image/svg+xml', webp: 'image/webp' };

  // ----- reading the package -----
  async function openEpub(buf) {
    const Z = await unzip(buf), xml = s => new DOMParser().parseFromString(s, 'application/xml');
    const cont = await Z.text('META-INF/container.xml'); if (!cont) throw new Error('This EPUB has no container file.');
    const opfPath = xml(cont).querySelector('rootfile').getAttribute('full-path'), opf = xml(await Z.text(opfPath));
    const q = (sel) => { const e = opf.getElementsByTagNameNS('*', sel)[0]; return e ? e.textContent.trim() : ''; };
    const manifest = new Map();
    for (const it of opf.getElementsByTagNameNS('*', 'item')) manifest.set(it.getAttribute('id'), { href: resolve(opfPath, it.getAttribute('href')), type: it.getAttribute('media-type') || '', props: it.getAttribute('properties') || '' });
    const spineEl = opf.getElementsByTagNameNS('*', 'spine')[0];
    const spine = [...opf.getElementsByTagNameNS('*', 'itemref')].filter(r => r.getAttribute('linear') !== 'no').map(r => manifest.get(r.getAttribute('idref'))).filter(x => x && /html|xml/.test(x.type));
    let cover = [...manifest.values()].find(m => /cover-image/.test(m.props));
    if (!cover) { const meta = [...opf.getElementsByTagNameNS('*', 'meta')].find(m => m.getAttribute('name') === 'cover'); if (meta) cover = manifest.get(meta.getAttribute('content')); }
    if (!cover) cover = [...manifest.entries()].find(([id, m]) => /cover/i.test(id + m.href) && /^image\//.test(m.type)); if (Array.isArray(cover)) cover = cover[1];
    const fixed = [...opf.getElementsByTagNameNS('*', 'meta')].some(m => m.getAttribute('property') === 'rendition:layout' && m.textContent.trim() === 'pre-paginated');
    return { Z, title: q('title') || 'Untitled', author: q('creator'), lang: q('language'), spine, cover, rtl: spineEl && spineEl.getAttribute('page-progression-direction') === 'rtl', fixed };
  }

  // ----- laying out and painting pages -----
  const PW = 600, PH = 900, MX = 52, MT = 58, MB = 64, CW = PW - MX * 2, CH = PH - MT - MB, GAP = 60, S = 2;
  const FONTS = { serif: '"IBM Plex Serif",Georgia,"Times New Roman",serif', sans: '"IBM Plex Sans",-apple-system,system-ui,sans-serif', classic: 'Georgia,"Times New Roman",serif', dyslexic: '"Atkinson Hyperlegible","Verdana",sans-serif' };
  function layoutBox(opt) {
    let box = $('#epbox');
    if (!box) { box = h('div', { id: 'epbox' }); document.body.append(box); }
    box.style.cssText = `position:fixed;left:-30000px;top:0;visibility:hidden;width:${CW}px;height:${CH}px;column-width:${CW}px;column-gap:${GAP}px;column-fill:auto;overflow:hidden;font-family:${FONTS[opt.font] || FONTS.serif};font-size:${opt.size}px;line-height:${opt.lh || 1.55};color:#1f1b16;text-align:${opt.justify ? 'justify' : 'left'};hyphens:manual;-webkit-hyphens:manual;overflow-wrap:break-word;word-break:normal`;
    if (!$('#epstyle')) document.head.append(h('style', { id: 'epstyle' }, `#epbox *{max-width:100%;box-sizing:border-box}
#epbox img,#epbox svg{max-height:${CH - 8}px;height:auto;display:block;margin:.6em auto;break-inside:avoid;object-fit:contain}
#epbox h1,#epbox h2,#epbox h3,#epbox h4{line-height:1.25;break-after:avoid;text-align:left;font-weight:700}
#epbox h1{font-size:1.6em;margin:.4em 0 .8em}#epbox h2{font-size:1.35em;margin:1em 0 .6em}#epbox h3{font-size:1.15em;margin:1em 0 .5em}
#epbox p{margin:0 0 .75em;orphans:2;widows:2}
#epbox blockquote{margin:.8em 1.4em;font-style:italic}
#epbox ul,#epbox ol{padding-left:1.6em;margin:.4em 0 .8em}
#epbox table{border-collapse:collapse;margin:.6em 0;font-size:.88em;break-inside:avoid}
#epbox td,#epbox th{border:1px solid #999;padding:.25em .5em}
#epbox pre,#epbox code{font-family:"IBM Plex Mono",ui-monospace,monospace;font-size:.86em;white-space:pre-wrap}
#epbox a{color:#2a4f8f;text-decoration:none}
#epbox hr{border:none;border-top:1px solid #aaa;margin:1em 0}
#epbox .chap-break{break-before:column}`));
    return box;
  }
  // a chapter's body, cleaned, with its pictures pointing at the files inside the EPUB
  async function chapterNodes(book, ch, urls) {
    const src = await book.Z.text(ch.href); if (src == null) return null;
    let doc = new DOMParser().parseFromString(src, 'application/xhtml+xml');
    if (doc.getElementsByTagName('parsererror').length) doc = new DOMParser().parseFromString(src, 'text/html');
    const body = doc.body || doc.getElementsByTagName('body')[0]; if (!body) return null;
    const frag = document.createElement('div');
    for (const n of [...body.childNodes]) frag.append(document.importNode(n, true));
    frag.querySelectorAll('script,style,link,iframe,object,embed,audio,video,form,input,button').forEach(e => e.remove());
    // SVG cover wrappers become plain pictures
    for (const im of frag.querySelectorAll('image')) { const href = im.getAttribute('xlink:href') || im.getAttribute('href') || im.getAttributeNS('http://www.w3.org/1999/xlink', 'href'); const svg = im.closest('svg'); const ni = document.createElement('img'); ni.setAttribute('src', href || ''); (svg || im).replaceWith(ni); }
    for (const im of frag.querySelectorAll('img')) {
      const path = resolve(ch.href, im.getAttribute('src') || '');
      if (!urls.has(path)) { const b = await book.Z.read(path); urls.set(path, b ? URL.createObjectURL(new Blob([b], { type: MIME[(path.split('.').pop() || '').toLowerCase()] || 'image/png' })) : ''); }
      im.src = urls.get(path); im.removeAttribute('width'); im.removeAttribute('height'); im.removeAttribute('srcset');
    }
    for (const e of frag.querySelectorAll('[style]')) { const st = e.getAttribute('style'); e.setAttribute('style', st.replace(/(position|float|width|height|margin[-a-z]*|font-family|columns?[-a-z]*|page-break[-a-z]*)\s*:[^;]+;?/gi, '')); }
    for (const e of frag.querySelectorAll('[class]')) e.removeAttribute('class');
    return frag;
  }
  function styleCache() { const m = new Map(); return el => { let s = m.get(el); if (!s) { const cs = getComputedStyle(el); s = { font: cs.fontStyle + ' ' + cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily, color: cs.color, size: parseFloat(cs.fontSize), deco: cs.textDecorationLine, va: cs.verticalAlign }; m.set(el, s); } return s; }; }
  // lays one chapter out and returns its pages as draw lists
  async function paginate(frag, box) {
    box.textContent = ''; box.append(frag);
    await Promise.all([...box.querySelectorAll('img')].map(im => im.decode ? im.decode().catch(() => { }) : Promise.resolve()));
    const base = box.getBoundingClientRect(), step = CW + GAP, cols = Math.max(1, Math.ceil((box.scrollWidth + GAP - 2) / step));
    const pages = Array.from({ length: cols }, () => ({ words: [], draws: [] })), st = styleCache(), rg = document.createRange();
    const colOf = r => Math.max(0, Math.min(cols - 1, Math.floor((r.left - base.left + 2) / step)));
    const tw = document.createTreeWalker(box, NodeFilter.SHOW_TEXT); let tn;
    while ((tn = tw.nextNode())) {
      const txt = tn.nodeValue; if (!txt.trim() || !tn.parentElement) continue;
      const s = st(tn.parentElement); const re = /\S+/g; let m;
      while ((m = re.exec(txt))) {
        rg.setStart(tn, m.index); rg.setEnd(tn, m.index + m[0].length);
        // some browsers report extra zero-width or same-line boxes for one word: keep one box per line
        const raw = [...rg.getClientRects()].filter(r => r.width > 0.5), rects = [];
        for (const r of raw) { const same = rects.find(q => Math.abs(q.top - r.top) < 2 && colOf(q) === colOf(r)); if (same) { const l = Math.min(same.left, r.left), rr = Math.max(same.right, r.right); same.left = l; same.right = rr; same.width = rr - l; } else rects.push({ left: r.left, right: r.right, top: r.top, width: r.width, height: r.height }); }
        if (!rects.length) continue;
        // a word broken by a column or line keeps its first piece for reading, and is painted piece by piece
        if (rects.length === 1) { const r = rects[0], c = colOf(r); const x = r.left - base.left - c * step, y = r.top - base.top; pages[c].draws.push([0, m[0], x, y, r.width, r.height, s]); pages[c].words.push([m[0], (MX + x) / PW, (MT + y) / PH, r.width / PW, r.height / PH]); }
        else { let k0 = m.index; for (let k = m.index + 1; k <= m.index + m[0].length; k++) { rg.setStart(tn, k0); rg.setEnd(tn, k); if (rg.getClientRects().length > 1 || k === m.index + m[0].length) { const end = rg.getClientRects().length > 1 ? k - 1 : k; rg.setEnd(tn, end); const r = rg.getClientRects()[0]; if (r) { const c = colOf(r), x = r.left - base.left - c * step, y = r.top - base.top, piece = txt.slice(k0, end); pages[c].draws.push([0, piece, x, y, r.width, r.height, s]); pages[c].words.push([piece, (MX + x) / PW, (MT + y) / PH, r.width / PW, r.height / PH]); } k0 = end; } } }
      }
    }
    for (const im of box.querySelectorAll('img')) { const r = im.getBoundingClientRect(); if (!r.width || !im.naturalWidth) continue; const c = colOf(r); pages[c].draws.push([1, im, r.left - base.left - c * step, r.top - base.top, r.width, r.height]); }
    for (const li of box.querySelectorAll('li')) { const fr = (() => { const w = document.createTreeWalker(li, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) if (n.nodeValue.trim()) { rg.selectNodeContents(n); const r = rg.getClientRects()[0]; if (r) return r; } return null; })(); if (!fr) continue; const c = colOf(fr), lr = li.getBoundingClientRect(), ol = li.parentElement && li.parentElement.tagName === 'OL'; pages[c].draws.push([2, ol ? ([...li.parentElement.children].indexOf(li) + 1) + '.' : '•', lr.left - base.left - c * step, fr.top - base.top, 0, fr.height, st(li)]); }
    for (const cell of box.querySelectorAll('td,th,hr')) { const r = cell.getBoundingClientRect(); if (!r.width) continue; const c = colOf(r); pages[c].draws.push([3, cell.tagName, r.left - base.left - c * step, r.top - base.top, r.width, r.height]); }
    box.textContent = '';
    return pages.filter(p => p.draws.length);
  }
  function paintPage(pg, num, opt) {
    const c = h('canvas'); c.width = PW * S; c.height = PH * S; const x = c.getContext('2d');
    x.fillStyle = opt.paper || '#fdfbf6'; x.fillRect(0, 0, c.width, c.height); x.scale(S, S); x.translate(MX, MT);
    for (const d of pg.draws) {
      if (d[0] === 1) { try { x.drawImage(d[1], d[2], d[3], d[4], d[5]); } catch (e) { } continue; }
      if (d[0] === 3) { x.strokeStyle = '#999'; x.lineWidth = 0.8; if (d[1] === 'HR') { x.beginPath(); x.moveTo(d[2], d[3]); x.lineTo(d[2] + d[4], d[3]); x.stroke(); } else x.strokeRect(d[2] + 0.4, d[3] + 0.4, d[4] - 0.8, d[5] - 0.8); continue; }
      const s = d[6]; x.font = s.font; x.fillStyle = s.color; x.textBaseline = 'alphabetic';
      const mt = x.measureText(d[1]), fa = mt.fontBoundingBoxAscent || s.size * 0.8, fd = mt.fontBoundingBoxDescent || s.size * 0.22, bl = d[3] + (d[5] - (fa + fd)) / 2 + fa;
      if (d[0] === 2) { x.textAlign = 'right'; x.fillText(d[1], d[2] - s.size * 0.35, bl); x.textAlign = 'left'; continue; }
      x.fillText(d[1], d[2], bl);
      if (s.deco && s.deco !== 'none') { x.fillRect(d[2], /underline/.test(s.deco) ? bl + fd * 0.4 : bl - fa * 0.3, d[4], Math.max(0.8, s.size / 16)); }
    }
    x.font = '11px "IBM Plex Sans",system-ui,sans-serif'; x.fillStyle = '#9a9187'; x.textAlign = 'center'; x.fillText(String(num), CW / 2, CH + MB * 0.55);
    return c;
  }
  // the cover image, as its own full page
  async function coverPage(book) {
    if (!book.cover) return null;
    const b = await book.Z.read(book.cover.href); if (!b) return null;
    let bm; try { bm = await createImageBitmap(new Blob([b], { type: book.cover.type || 'image/jpeg' })); } catch (e) { return null; }
    const c = h('canvas'); c.width = PW * S; c.height = PH * S; const x = c.getContext('2d'); x.fillStyle = '#111'; x.fillRect(0, 0, c.width, c.height);
    const k = Math.min(c.width / bm.width, c.height / bm.height), w = bm.width * k, hh = bm.height * k; x.drawImage(bm, (c.width - w) / 2, (c.height - hh) / 2, w, hh);
    return c;
  }
  async function* pagesOf(book, opt, prog) {
    const cv = await coverPage(book); if (cv) yield [cv, []];
    const box = layoutBox(opt), urls = new Map(); let num = 1;
    if (document.fonts && document.fonts.ready) await document.fonts.ready;
    for (let i = 0; i < book.spine.length; i++) {
      prog((i + 1) / book.spine.length, 'Laying out chapter ' + (i + 1) + ' of ' + book.spine.length + '…');
      const frag = await chapterNodes(book, book.spine[i], urls); if (!frag || !frag.textContent.trim() && !frag.querySelector('img')) continue;
      // skip a cover chapter that only repeats the cover picture
      if (cv && i === 0 && !frag.textContent.trim() && frag.querySelectorAll('img').length === 1) continue;
      for (const pg of await paginate(frag, box)) { yield [paintPage(pg, num, opt), pg.words]; num++; }
    }
    for (const u of urls.values()) if (u) URL.revokeObjectURL(u);
  }

  // ----- importing, and changing the text size later -----
  function optsDialog(cur) {
    return new Promise(res => {
      const d = h('dialog'), st = Object.assign({ size: 20, font: 'serif', justify: true, paper: '#fdfbf6' }, cur || {});
      const row = (label, opts, k) => h('div', {}, h('label', {}, label), h('div', { class: 'kinds' }, ...opts.map(([v, l]) => { const b = h('button', { type: 'button', class: st[k] === v ? 'on' : '' }, l); b.addEventListener('click', () => { st[k] = v; b.parentElement.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); }); return b; })));
      let ok = false;
      d.append(h('div', { class: 'dlg' }, h('h2', {}, 'How should it look?'), h('p', { style: { margin: '0 0 4px', color: 'var(--muted)', fontSize: '13px' } }, 'The book is laid out into pages at this size. You can change it later from the reader’s ⋯ menu.'),
        row('Text size', [[16, 'Small'], [18, 'Medium'], [20, 'Large'], [23, 'Larger'], [27, 'Huge']], 'size'),
        row('Font', [['serif', 'Plex Serif'], ['classic', 'Georgia'], ['sans', 'Sans'], ['dyslexic', 'Easy-read']], 'font'),
        row('Alignment', [[true, 'Justified'], [false, 'Ragged right']], 'justify'),
        row('Paper', [['#fdfbf6', 'Cream'], ['#ffffff', 'White'], ['#f4ecd8', 'Sepia']], 'paper'),
        h('div', { class: 'acts' }, h('button', { class: 'btn quiet', type: 'button', onclick: () => d.close() }, 'Cancel'), h('button', { class: 'btn primary', type: 'button', onclick: () => { ok = true; d.close(); } }, 'Lay it out'))));
      d.addEventListener('close', () => { d.remove(); res(ok ? st : null); });
      document.body.append(d); d.showModal();
    });
  }
  async function addEpub(file, kind, rep) {
    // several at once (rep given): no questions, the last text size you chose is used
    const saved = JSON.parse(localStorage.getItem('shelf.epubOpts') || 'null');
    const opt = rep ? Object.assign({ size: 20, font: 'serif', justify: true, paper: '#fdfbf6' }, saved || {}) : await optsDialog(saved); if (!opt) return;
    localStorage.setItem('shelf.epubOpts', JSON.stringify(opt));
    const b = rep || C.busy('Opening the EPUB…');
    try {
      const buf = await file.arrayBuffer(), book = await openEpub(buf);
      if (book.fixed) toast('This is a fixed-layout EPUB (often comics): it’s laid out as flowing text, so some pages may look different.', 5000);
      const epubId = await C.putBlob(new Blob([buf], { type: 'application/epub+zip' }));
      const it = await C.makeItem({ kind: kind || 'book', title: book.title.slice(0, 120), author: (book.author || '').slice(0, 80), rtl: book.rtl, epub: epubId, epubOpts: opt, coverCustom: false }, pagesOf(book, opt, (v, m) => b.set(v, m)));
      if (rep) return it;
      toast('“' + it.title + '” is on the shelf: ' + it.pages.length + ' pages' + (it.words ? ', ready to read aloud' : '') + '.', 4000);
    } catch (e) { if (rep) throw e; toast(e.message || 'Couldn’t open that EPUB.', 5000); }
    b.done();
  }
  // lay an EPUB book out again with a new text size; highlights are tied to pages, so they're cleared
  async function relayout(it) {
    if (!it.epub) return;
    const opt = await optsDialog(it.epubOpts); if (!opt) return;
    const hasAnn = (await C.tx('ann', 'readonly', s => s.getAllKeys(IDBKeyRange.bound(it.id + ':', it.id + ':￿')))).length;
    if (hasAnn && !(await C.ask('Lay it out again?', { text: 'Pages will change, so this book’s highlights and notes will be removed. (Copy them first from ⋯ › Highlights and notes.)', ok: 'Lay it out again', danger: true }))) return;
    const b = C.busy('Laying the book out again…');
    try {
      const blob = await C.getBlob(it.epub), book = await openEpub(await blob.arrayBuffer());
      const old = it.pages.slice(), pages = []; let words = 0, n = 0;
      for await (const [c, w] of pagesOf(book, opt, (v, m) => b.set(v, m))) { pages.push({ b: await C.putBlob(await C.canvasBlob(c)), w: c.width, h: c.height }); await C.putText(it.id, n, w); words += w.length; n++; c.width = c.height = 0; }
      for (let i = 0; i < old.length; i++) { await C.del('blobs', old[i].b).catch(() => { }); await C.del('ann', it.id + ':' + i).catch(() => { }); if (i >= n) await C.del('text', it.id + ':' + i).catch(() => { }); }
      it.pages = pages; it.words = words; it.epubOpts = opt; it.pos = Math.min(it.pos || 0, pages.length - 1); it.readPos = 0; it.bookmarks = [];
      await C.saveItem(it); C.render();
      const wasOpen = window.ShelfReader && ShelfReader.item === it;
      if (wasOpen) ShelfReader.close();
      if (window.ShelfAnn) ShelfAnn.reset();
      if (wasOpen) C.openReader(it.id);
      toast('Laid out again: ' + pages.length + ' pages.');
    } catch (e) { toast(e.message || 'Couldn’t lay it out again.', 5000); }
    b.done();
  }
  // EPUBs come in through the same ＋ Add, file pickers and drag and drop as PDFs
  const fileEpub = h('input', { type: 'file', hidden: true }); document.body.append(fileEpub);
  let epubKind = 'book';
  fileEpub.addEventListener('change', e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; if (!/\.epub$/i.test(f.name) && f.type !== 'application/epub+zip') return toast('That isn’t an EPUB file.'); addEpub(f, epubKind); });
  $('#addBtn').addEventListener('click', () => setTimeout(() => {
    const m = document.querySelector('.menu'); if (!m || m.querySelector('[data-epub]')) return;
    const b = C.mi('📗', 'An EPUB e-book…', () => { epubKind = 'book'; fileEpub.click(); }); b.dataset.epub = '1';
    m.prepend(h('h5', {}, 'From an e-book'), b, h('hr'));
  }, 0));
  addEventListener('drop', e => { const f = [...((e.dataTransfer && e.dataTransfer.files) || [])].find(x => /\.epub$/i.test(x.name) || x.type === 'application/epub+zip'); if (f) { e.preventDefault(); e.stopImmediatePropagation(); addEpub(f, 'book'); } }, true);
  // the reader's ⋯ gets "Text size and font" for EPUB books
  $('#rMore').addEventListener('click', () => setTimeout(() => {
    const it = window.ShelfReader.item, m = document.querySelector('.menu'); if (!it || !it.epub || !m || m.querySelector('[data-relayout]')) return;
    const b = C.mi('Aa', 'Text size and font…', () => relayout(it)); b.dataset.relayout = '1'; m.prepend(b);
  }, 0));
  window.ShelfEpub = { unzip, openEpub, addEpub, relayout, paginate };
})();
