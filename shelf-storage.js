// Shelf: where your books live and how much room they take. Every book's size, the space left, and ways to make
// older books smaller (books added before PDFs were kept whole were stored as one picture per page).
(() => {
  'use strict';
  const C = window.ShelfCore; if (!C) return;
  const { h, toast, ask, mi, ITEMS } = C, $ = s => document.querySelector(s);
  const mb = n => n == null ? '–' : n < 1 << 20 ? Math.max(1, Math.round(n / 1024)) + ' KB' : n < 1 << 30 ? (n / (1 << 20)).toFixed(n < 10 << 20 ? 1 : 0) + ' MB' : (n / (1 << 30)).toFixed(2) + ' GB';
  const blobSize = id => C.getBlob(id).then(b => b ? b.size : 0).catch(() => 0);

  async function sizeOf(it) {
    let n = (it.cover || '').length;
    const pdfs = new Set();
    for (const p of it.pages) { if (p.b) n += await blobSize(p.b); if (p.pdf) pdfs.add(p.pdf); }
    for (const id of pdfs) n += await blobSize(id);
    if (it.epub) n += await blobSize(it.epub);
    return n;
  }
  const kindOf = it => it.epub ? 'EPUB' : it.pages.some(p => p.pdf) ? (it.pages.every(p => p.pdf) ? 'PDF' : 'PDF + pictures') : 'Pictures';

  async function panel() {
    const d = h('dialog', { style: { width: 'min(640px,95vw)' } }), list = h('div', { class: 'stlist' }), sum = h('p', { class: 'stsum' }, 'Measuring…');
    d.append(h('div', { class: 'dlg' }, h('h2', {}, '💾 Storage'),
      h('p', { style: { margin: '0 0 6px', color: 'var(--muted)' } }, 'Your books are kept inside Psi Phi on this device (in the browser’s storage for the app), not in the Files app or iCloud. A 🛟 backup on Home copies them to a file you can keep in iCloud.'),
      sum, list, h('div', { class: 'acts' }, h('button', { class: 'btn primary', type: 'button', onclick: () => d.close() }, 'Done'))));
    d.addEventListener('close', () => setTimeout(() => d.remove(), 50)); document.body.append(d); d.showModal();
    let est = {}; try { est = await navigator.storage.estimate(); } catch (e) { }
    let kept = null; try { kept = await navigator.storage.persisted(); } catch (e) { }
    const rows = [];
    for (const it of ITEMS.values()) rows.push({ it, size: await sizeOf(it) });
    rows.sort((a, b) => b.size - a.size);
    const total = rows.reduce((s, r) => s + r.size, 0);
    sum.textContent = 'Books: ' + mb(total) + (est.usage != null ? ' · all of Psi Phi: ' + mb(est.usage) : '') + (est.quota ? ' · room for about ' + mb(Math.max(0, est.quota - est.usage)) + ' more' : '') + (kept === true ? ' · kept safe from clearing ✓' : kept === false ? ' · Safari may clear this if space runs low' : '');
    list.textContent = '';
    for (const r of rows) {
      const it = r.it, pics = it.pages.filter(p => p.b).length, perPage = pics ? r.size / it.pages.length : 0;
      const acts = h('span', { class: 'stacts' });
      if (!it.epub && pics && it.pages.length > 1) {
        acts.append(h('button', { class: 'chipb', type: 'button', title: 'If you still have this book’s PDF, Shelf can keep that instead of a picture of every page', onclick: () => { d.close(); usePdf(it); } }, 'Use its PDF…'));
        if (perPage > 120 * 1024) acts.append(h('button', { class: 'chipb', type: 'button', onclick: () => { d.close(); shrink(it); } }, 'Make smaller'));
      }
      acts.append(h('button', { class: 'chipb', type: 'button', onclick: async () => { d.close(); await C.deleteItem(it); } }, 'Delete…'));
      list.append(h('div', { class: 'strow' }, h('span', { class: 'stt' }, h('b', {}, it.title), h('small', {}, kindOf(it) + ' · ' + it.pages.length + ' pages')), h('span', { class: 'sts' }, mb(r.size)), acts));
    }
    if (!rows.length) list.append(h('p', { style: { color: 'var(--muted)' } }, 'No books yet.'));
  }

  // swap a picture-per-page book for its PDF: same pages, so highlights, notes and text all stay
  async function usePdf(it) {
    const inp = h('input', { type: 'file', accept: 'application/pdf,.pdf' });
    inp.addEventListener('change', async () => {
      const f = inp.files[0]; if (!f) return;
      const b = C.busy('Checking the PDF…');
      try {
        const L = await (window.pdfjsLib ? Promise.resolve(window.pdfjsLib) : C.pdfjs()), buf = await f.arrayBuffer(), pdf = await L.getDocument({ data: new Uint8Array(buf.slice(0)) }).promise;
        if (pdf.numPages !== it.pages.length) { b.done(); if (!(await ask('The page count is different', { text: 'This PDF has ' + pdf.numPages + ' pages and the book has ' + it.pages.length + '. Use it for the first ' + Math.min(pdf.numPages, it.pages.length) + ' pages anyway?', ok: 'Use it anyway' }))) return; }
        const before = await sizeOf(it), id = await C.putBlob(new Blob([buf], { type: 'application/pdf' }));
        const N = Math.min(pdf.numPages, it.pages.length);
        for (let i = 0; i < N; i++) { const p = it.pages[i]; if (p.b) await C.del('blobs', p.b).catch(() => { }); it.pages[i] = { pdf: id, n: i + 1, w: p.w, h: p.h }; b.set((i + 1) / N, 'Page ' + (i + 1) + ' of ' + N); }
        pdf.destroy && pdf.destroy();
        await C.saveItem(it); C.render(); b.done();
        toast('“' + it.title + '” now uses its PDF: ' + mb(before) + ' → ' + mb(await sizeOf(it)) + '.', 5000);
      } catch (e) { b.done(); toast('Couldn’t use that PDF: ' + (e.message || e), 5000); }
    });
    inp.click();
  }
  // re-save each page picture a little smaller (they still look sharp on the iPad)
  async function shrink(it) {
    if (!(await ask('Make “' + it.title.slice(0, 50) + '” smaller?', { text: 'Each page picture is saved again at a slightly lower resolution and quality. Text, highlights and notes stay as they are. Small print in scans may get a little softer.', ok: 'Make smaller' }))) return;
    const before = await sizeOf(it), b = C.busy('Making it smaller…'), N = it.pages.length;
    try {
      for (let i = 0; i < N; i++) {
        const p = it.pages[i]; if (!p.b) continue;
        const blob = await C.getBlob(p.b); if (!blob) continue;
        const bm = await createImageBitmap(blob), k = Math.min(1, 1500 / Math.max(bm.width, bm.height)), c = h('canvas');
        c.width = Math.round(bm.width * k); c.height = Math.round(bm.height * k); c.getContext('2d').drawImage(bm, 0, 0, c.width, c.height); bm.close && bm.close();
        const nb = await C.canvasBlob(c, 0.74); c.width = c.height = 0;
        if (nb && nb.size < blob.size * 0.9) { await C.put('blobs', { id: p.b, blob: nb }); }
        b.set((i + 1) / N, 'Page ' + (i + 1) + ' of ' + N);
      }
      C.forgetPages && C.forgetPages();
      b.done(); toast('“' + it.title + '”: ' + mb(before) + ' → ' + mb(await sizeOf(it)) + '.', 5000);
    } catch (e) { b.done(); toast('Stopped: ' + (e.message || e), 5000); }
  }

  const btn = h('button', { class: 'btn', id: 'storeBtn', type: 'button', title: 'How much space your books take', onclick: panel }, '💾');
  const vb = $('#viewBtn'); if (vb) vb.before(btn);
  C.HOOKS.item.push(it => [mi('💾', 'Size and storage…', panel)]);
  document.head.append(h('style', {}, `.stsum{font-weight:600;margin:8px 0}
.stlist{max-height:56vh;overflow:auto;display:flex;flex-direction:column;gap:4px}
.strow{display:grid;grid-template-columns:1fr auto;gap:4px 10px;align-items:center;padding:8px 10px;border-radius:10px;background:var(--panel)}
.stt{min-width:0}.stt b{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.stt small{color:var(--muted)}
.sts{font-variant-numeric:tabular-nums;font-weight:600}
.stacts{grid-column:1 / -1;display:flex;gap:6px;flex-wrap:wrap}`));
  window.ShelfStorage = { panel, sizeOf, usePdf, shrink };
})();
