// Shelf: papers. Add one by DOI, PubMed ID or PMC ID (details from OpenAlex, with the open-access PDF when the
// publisher allows it), keep its details, copy a citation, and sort shelves by author or year.
(() => {
  'use strict';
  const C = window.ShelfCore; if (!C) return;
  const { h, toast, ask, menu, mi, saveItem, ITEMS, render } = C;

  // ---------- reading an identifier ----------
  function parseId(s) {
    s = String(s || '').trim();
    let m = s.match(/10\.\d{4,9}\/[^\s"<>]+/i); if (m) return { doi: m[0].replace(/[.,;)\]]+$/, '') };
    m = s.match(/PMC\s?(\d{4,9})/i); if (m) return { pmcid: 'PMC' + m[1] };
    m = s.match(/(?:pmid[:\s]*|pubmed\.ncbi\.nlm\.nih\.gov\/)?(\d{5,9})\b/i); if (m) return { pmid: m[1] };
    return null;
  }
  const idText = id => id.doi ? 'DOI ' + id.doi : id.pmid ? 'PMID ' + id.pmid : id.pmcid;

  // ---------- looking a paper up ----------
  async function getJSON(url) { const r = await fetch(url, { headers: { Accept: 'application/json' } }); if (!r.ok) throw new Error(r.status === 404 ? 'not found' : 'HTTP ' + r.status); return r.json(); }
  const tail = u => String(u || '').split('/').pop();
  function fromOpenAlex(w) {
    const ids = w.ids || {}, b = w.biblio || {}, loc = w.primary_location || {}, src = loc.source || {};
    let abstract = '';
    if (w.abstract_inverted_index) { const pos = []; for (const [word, at] of Object.entries(w.abstract_inverted_index)) for (const i of at) pos[i] = word; abstract = pos.filter(Boolean).join(' '); }
    const pdfs = [];
    for (const l of [w.best_oa_location, ...(w.locations || [])]) if (l && l.pdf_url && !pdfs.includes(l.pdf_url)) pdfs.push(l.pdf_url);
    return {
      title: (w.display_name || w.title || '').replace(/<[^>]+>/g, ''),
      authors: (w.authorships || []).map(a => splitName((a.author || {}).display_name || a.raw_author_name || '')).filter(a => a.family),
      year: w.publication_year || null, journal: src.display_name || '', volume: b.volume || '', issue: b.issue || '',
      pages: b.first_page ? b.first_page + (b.last_page && b.last_page !== b.first_page ? '–' + b.last_page : '') : '',
      doi: ids.doi ? ids.doi.replace(/^https?:\/\/(dx\.)?doi\.org\//, '') : '', pmid: ids.pmid ? tail(ids.pmid) : '', pmcid: ids.pmcid ? 'PMC' + tail(ids.pmcid).replace(/^pmc/i, '') : '',
      abstract, oa: (w.open_access || {}).oa_url || '', pdfs, type: w.type || ''
    };
  }
  function fromCrossref(m) {
    const d = (m.issued && m.issued['date-parts'] && m.issued['date-parts'][0]) || [];
    return {
      title: (m.title || [''])[0].replace(/<[^>]+>/g, ''), authors: (m.author || []).map(a => ({ family: a.family || a.name || '', given: a.given || '' })).filter(a => a.family),
      year: d[0] || null, journal: (m['container-title'] || [''])[0], volume: m.volume || '', issue: m.issue || '', pages: (m.page || '').replace('-', '–'),
      doi: m.DOI || '', pmid: '', pmcid: '', abstract: String(m.abstract || '').replace(/<[^>]+>/g, '').trim(), oa: '', pdfs: (m.link || []).filter(l => /pdf/.test(l['content-type'] || '')).map(l => l.URL), type: m.type || ''
    };
  }
  function splitName(n) {
    n = n.trim(); if (!n) return { family: '', given: '' };
    if (n.includes(',')) { const [f, g] = n.split(','); return { family: f.trim(), given: (g || '').trim() }; }
    const parts = n.split(/\s+/); const fam = []; fam.unshift(parts.pop());
    while (parts.length && /^(van|von|der|de|da|di|del|la|le|du|dos|bin|al)$/i.test(parts[parts.length - 1])) fam.unshift(parts.pop());
    return { family: fam.join(' '), given: parts.join(' ') };
  }
  async function lookup(id) {
    const key = id.doi ? 'doi:' + id.doi : id.pmid ? 'pmid:' + id.pmid : 'pmcid:' + id.pmcid;
    try { return fromOpenAlex(await getJSON('https://api.openalex.org/works/' + encodeURIComponent(key))); }
    catch (e) {
      if (id.doi) { try { return fromCrossref((await getJSON('https://api.crossref.org/works/' + encodeURIComponent(id.doi))).message); } catch (e2) { } }
      if (!navigator.onLine) throw new Error('You’re offline, so the paper can’t be looked up.');
      throw new Error('Couldn’t find ' + idText(id) + '.');
    }
  }
  // the PDF itself, where the host lets an app fetch it (many publishers don't; then you're offered the link)
  async function fetchPdf(meta) {
    for (const u of meta.pdfs || []) {
      try {
        const r = await fetch(u, { mode: 'cors' }); if (!r.ok) continue;
        const b = await r.blob(), head = new Uint8Array(await b.slice(0, 5).arrayBuffer());
        if (String.fromCharCode(...head) === '%PDF-') return new File([b], (meta.doi || 'paper').replace(/[\/:]/g, '_') + '.pdf', { type: 'application/pdf' });
      } catch (e) { }
    }
    return null;
  }

  // ---------- citations ----------
  const initials = g => g.split(/[\s-]+/).filter(Boolean).map(x => x[0].toUpperCase() + '.').join(' ');
  const inits = g => g.split(/[\s-]+/).filter(Boolean).map(x => x[0].toUpperCase()).join('');
  function cite(m, style) {
    const A = m.authors || [], y = m.year || 'n.d.', t = (m.title || '').replace(/\.$/, ''), j = m.journal || '', doi = m.doi ? 'https://doi.org/' + m.doi : '';
    const vol = m.volume ? m.volume + (m.issue ? '(' + m.issue + ')' : '') : '';
    if (style === 'apa') {
      const names = A.map(a => a.family + (a.given ? ', ' + initials(a.given) : ''));
      const au = names.length > 20 ? names.slice(0, 19).join(', ') + ', … ' + names[names.length - 1] : names.length > 1 ? names.slice(0, -1).join(', ') + ', & ' + names[names.length - 1] : names[0] || '';
      return `${au} (${y}). ${t}. ${j ? j + (vol ? ', ' + vol : '') + (m.pages ? ', ' + m.pages : '') + '.' : ''}${doi ? ' ' + doi : ''}`.replace(/\s+/g, ' ').trim();
    }
    if (style === 'vancouver') {
      const names = A.map(a => a.family + (a.given ? ' ' + inits(a.given) : ''));
      const au = names.length > 6 ? names.slice(0, 6).join(', ') + ', et al' : names.join(', ');
      return `${au}. ${t}. ${j}. ${y}${m.volume ? ';' + m.volume : ''}${m.issue ? '(' + m.issue + ')' : ''}${m.pages ? ':' + m.pages.replace('–', '-') : ''}.${m.doi ? ' doi:' + m.doi : ''}${m.pmid ? ' PMID: ' + m.pmid : ''}`.replace(/\s+/g, ' ').trim();
    }
    if (style === 'harvard') {
      const names = A.map(a => a.family + (a.given ? ', ' + initials(a.given) : ''));
      const au = names.length > 3 ? names[0] + ' et al.' : names.length > 1 ? names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1] : names[0] || '';
      return `${au} (${y}) ‘${t}’, ${j}${vol ? ', ' + vol : ''}${m.pages ? ', pp. ' + m.pages : ''}.${doi ? ' Available at: ' + doi : ''}`.replace(/\s+/g, ' ').trim();
    }
    if (style === 'bibtex') {
      const key = ((A[0] || {}).family || 'paper').replace(/[^A-Za-z]/g, '') + y + ((t.match(/[A-Za-z]{4,}/) || [''])[0]).toLowerCase();
      const f = (k, v) => v ? `  ${k} = {${v}},\n` : '';
      return `@article{${key},\n${f('author', A.map(a => a.family + (a.given ? ', ' + a.given : '')).join(' and '))}${f('title', t)}${f('journal', j)}${f('year', m.year)}${f('volume', m.volume)}${f('number', m.issue)}${f('pages', (m.pages || '').replace('–', '--'))}${f('doi', m.doi)}${f('pmid', m.pmid)}}`;
    }
    if (style === 'inline') { const f = A.map(a => a.family); return '(' + (f.length > 2 ? f[0] + ' et al.' : f.join(' & ')) + ', ' + y + ')'; }
    return t;
  }
  const STYLES = [['apa', 'APA 7'], ['vancouver', 'Vancouver'], ['harvard', 'Harvard'], ['bibtex', 'BibTeX'], ['inline', 'In-text']];
  const authorLine = m => { const A = (m.authors || []).map(a => (a.given ? a.given + ' ' : '') + a.family); return A.length > 4 ? A.slice(0, 3).join(', ') + ' et al.' : A.join(', '); };

  // ---------- a title page for a paper (so it's on the shelf, readable and read-aloud-able, even without its PDF) ----------
  function titlePage(m) {
    const W = 1240, H = 1754, c = h('canvas'); c.width = W; c.height = H; const x = c.getContext('2d'), words = [];
    x.fillStyle = '#fffdf8'; x.fillRect(0, 0, W, H); x.fillStyle = '#7a5a2a'; x.fillRect(0, 0, W, 14);
    let y = 150; const L = 120, R = W - 120;
    function para(text, font, colour, lh, maxY) {
      x.font = font; x.fillStyle = colour; x.textBaseline = 'alphabetic';
      let lx = L; const sp = x.measureText(' ').width, size = parseFloat(font.match(/(\d+)px/)[1]);
      for (const w of String(text).split(/\s+/).filter(Boolean)) {
        const ww = x.measureText(w).width;
        if (lx > L && lx + ww > R) { lx = L; y += lh; if (maxY && y > maxY) return false; }
        x.fillText(w, lx, y); words.push([w, lx / W, (y - size * 0.82) / H, ww / W, size * 1.05 / H]); lx += ww + sp;
      }
      y += lh; return true;
    }
    if (m.journal) para([m.journal, m.year].filter(Boolean).join(' · ').toUpperCase(), '600 26px system-ui, sans-serif', '#7a5a2a', 36);
    y += 30; para(m.title || 'Untitled', 'bold 56px Georgia, serif', '#1d1d1f', 70);
    y += 10; const au = authorLine(m); if (au) para(au, 'italic 30px Georgia, serif', '#444', 42);
    const ref = [m.volume && 'Vol. ' + m.volume, m.issue && 'no. ' + m.issue, m.pages && 'pp. ' + m.pages].filter(Boolean).join(', ');
    const ids = [m.doi && 'doi:' + m.doi, m.pmid && 'PMID ' + m.pmid, m.pmcid].filter(Boolean).join('   ');
    if (ref || ids) { y += 6; para([ref, ids].filter(Boolean).join('   ·   '), '24px system-ui, sans-serif', '#777', 34); }
    y += 40; x.fillStyle = '#e4dccb'; x.fillRect(L, y - 30, R - L, 2);
    if (m.abstract) { y += 20; para('Abstract', 'bold 30px system-ui, sans-serif', '#1d1d1f', 50); if (!para(m.abstract, '27px Georgia, serif', '#222', 40, H - 150)) { x.fillStyle = '#777'; x.font = 'italic 24px Georgia, serif'; x.fillText('… (continues in the paper)', L, H - 110); } }
    else { y += 20; para('No abstract available. Add the PDF to read the whole paper here.', 'italic 27px Georgia, serif', '#777', 40); }
    x.font = '22px system-ui, sans-serif'; x.fillStyle = '#aaa'; x.fillText('Added to Shelf ' + new Date().toLocaleDateString(), L, H - 60);
    return [c, words];
  }
  const metaOver = m => ({ title: (m.title || 'Untitled paper').slice(0, 160), author: authorLine(m).slice(0, 80), meta: m });

  // ---------- adding by identifier ----------
  async function addById(raw) {
    const s = raw != null ? raw : await ask('Add a paper', { text: 'Paste a DOI, PubMed ID (PMID) or PMC ID, or a link containing one.', input: '', ok: 'Look it up' });
    if (s == null) return; const id = parseId(s); if (!id) return toast('That doesn’t look like a DOI, PMID or PMC ID.', 4000);
    const b = C.busy('Looking up ' + idText(id) + '…');
    let m; try { m = await lookup(id); } catch (e) { b.done(); return toast(e.message, 5000); }
    b.set(0.4, 'Looking for an open-access PDF…');
    const pdf = await fetchPdf(m);
    b.done();
    let it;
    if (pdf) { it = await C.addFromPdf(pdf, 'stack', null, metaOver(m)); if (it) { it.title = metaOver(m).title; await saveItem(it); render(); } }
    if (!it) {
      async function* one() { yield titlePage(m); }
      it = await C.makeItem(Object.assign({ kind: 'stack', paperCard: true }, metaOver(m)), one());
      const link = m.oa || (m.pmcid ? 'https://www.ncbi.nlm.nih.gov/pmc/articles/' + m.pmcid + '/' : '') || (m.doi ? 'https://doi.org/' + m.doi : '');
      paperNotice(it, link);
    } else toast('“' + it.title + '”: added with its PDF.');
    return it;
  }
  async function paperNotice(it, link) {
    const extra = link ? h('a', { class: 'btn quiet', href: link, target: '_blank', rel: 'noopener', style: { marginRight: 'auto' } }, 'Open the paper online ↗') : null;
    const go = await ask('“' + it.title.slice(0, 70) + (it.title.length > 70 ? '…' : '') + '” is on the shelf', { text: 'It has a title page with the details and abstract' + (link ? '. The publisher doesn’t let apps download the PDF directly, so save it from the paper’s page, then attach it here.' : '. Attach the PDF when you have it.'), ok: 'Attach the PDF…', extra });
    if (go != null) C.addPagesMenu(it);
  }

  // ---------- details and citation ----------
  async function details(it) {
    const m = Object.assign({ authors: [] }, it.meta || {});
    if (!it.meta && it.author) m.authors = it.author.split(/,| and /).map(splitName).filter(a => a.family);
    if (!m.title) m.title = it.title;
    const d = h('dialog', { style: { width: 'min(660px,95vw)' } }), F = {};
    const field = (k, label, v, wide) => { const inp = h(k === 'authors' ? 'textarea' : 'input', { type: 'text', rows: k === 'authors' ? 3 : null, style: { width: '100%', background: 'var(--panel)', border: '1px solid var(--rule)', borderRadius: '8px', padding: '7px 9px', font: 'inherit', color: 'inherit', boxSizing: 'border-box', marginTop: '3px' } }); inp.value = v || ''; F[k] = inp; return h('label', { style: { display: 'block', gridColumn: wide ? '1 / -1' : null, fontSize: '12px', color: 'var(--muted)' } }, label, inp); };
    const fill = mm => { F.title.value = mm.title || ''; F.authors.value = (mm.authors || []).map(a => a.family + (a.given ? ', ' + a.given : '')).join('\n'); for (const k of ['year', 'journal', 'volume', 'issue', 'pages', 'doi', 'pmid']) F[k].value = mm[k] || ''; upd(); };
    const read = () => Object.assign({}, m, { title: F.title.value.trim(), authors: F.authors.value.split('\n').map(l => l.trim()).filter(Boolean).map(splitName), year: +F.year.value || F.year.value.trim() || null, journal: F.journal.value.trim(), volume: F.volume.value.trim(), issue: F.issue.value.trim(), pages: F.pages.value.trim(), doi: F.doi.value.trim().replace(/^https?:\/\/(dx\.)?doi\.org\//, ''), pmid: F.pmid.value.trim() });
    let style = localStorage.getItem('shelf.citeStyle') || 'apa';
    const sel = h('select', { class: 'btn', onchange: () => { style = sel.value; localStorage.setItem('shelf.citeStyle', style); upd(); } }, STYLES.map(([k, l]) => h('option', { value: k, selected: k === style || null }, l)));
    const out = h('pre', { style: { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', boxSizing: 'border-box', background: 'var(--panel)', border: '1px solid var(--rule)', borderRadius: '8px', padding: '10px', font: '13.5px/1.5 Georgia, serif', margin: '6px 0 0', userSelect: 'text', WebkitUserSelect: 'text' } });
    const upd = () => { out.textContent = cite(read(), style); };
    const grid = h('div', { style: { display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '8px' } },
      field('title', 'Title', m.title, true), field('authors', 'Authors (one per line: Family, Given)', '', true), field('journal', 'Journal', m.journal, true),
      field('year', 'Year', m.year), field('volume', 'Volume', m.volume), field('issue', 'Issue', m.issue), field('pages', 'Pages', m.pages), field('doi', 'DOI', m.doi), field('pmid', 'PMID', m.pmid));
    grid.addEventListener('input', upd);
    const look = h('button', { class: 'btn', type: 'button', onclick: async () => {
      const id = parseId(F.doi.value) || parseId(F.pmid.value) || (await findDoi(it)); if (!id) return toast('Add a DOI or PMID first (or attach the PDF, which usually has one).', 4000);
      look.disabled = true; look.textContent = 'Looking up…';
      try { const mm = await lookup(id); Object.assign(m, mm); fill(mm); toast('Filled in from ' + idText(id)); } catch (e) { toast(e.message, 4000); }
      look.disabled = false; look.textContent = '⟳ Look up details';
    } }, '⟳ Look up details');
    const links = h('span', { style: { display: 'flex', gap: '6px', marginRight: 'auto', flexWrap: 'wrap' } });
    const relink = () => { links.textContent = ''; const r = read(); if (r.doi) links.append(h('a', { class: 'btn quiet', href: 'https://doi.org/' + r.doi, target: '_blank', rel: 'noopener' }, 'doi.org ↗')); if (r.pmid) links.append(h('a', { class: 'btn quiet', href: 'https://pubmed.ncbi.nlm.nih.gov/' + r.pmid + '/', target: '_blank', rel: 'noopener' }, 'PubMed ↗')); };
    d.append(h('div', { class: 'dlg' }, h('h2', {}, 'Details and citation'), grid,
      h('div', { style: { display: 'flex', alignItems: 'center', gap: '8px', marginTop: '14px' } }, h('b', { style: { whiteSpace: 'nowrap' } }, 'Cite as'), sel, h('span', { class: 'grow', style: { flex: 1 } }), h('button', { class: 'btn', type: 'button', onclick: () => navigator.clipboard && navigator.clipboard.writeText(out.textContent).then(() => toast('Citation copied')).catch(() => toast('Couldn’t copy')) }, '⧉ Copy')), out,
      h('div', { class: 'acts' }, links, look, h('button', { class: 'btn quiet', type: 'button', onclick: () => d.close() }, 'Cancel'), h('button', { class: 'btn primary', type: 'button', onclick: async () => {
        const r = read(); it.meta = r; it.title = (r.title || it.title).slice(0, 160); it.author = authorLine(r).slice(0, 80); await saveItem(it); render(); d.close(); toast('Saved');
      } }, 'Save'))));
    d.addEventListener('close', () => setTimeout(() => d.remove(), 50));
    document.body.append(d); fill(m); relink(); grid.addEventListener('change', relink); d.showModal();
  }
  // a DOI printed on the first pages of an imported PDF
  async function findDoi(it) {
    for (let n = 0; n < Math.min(3, it.pages.length); n++) {
      const t = (await C.getText(it.id, n)).map(w => w[0]).join(' ').replace(/\s*\/\s*/g, '/');
      const id = parseId((t.match(/10\.\d{4,9}\/\S+/) || [''])[0]); if (id) return id;
    }
    return null;
  }

  // ---------- hooking into Shelf ----------
  C.HOOKS.add.push(m => { m.append(h('h5', {}, 'A paper'), mi('🔎', 'By DOI, PubMed ID or PMC ID…', () => addById())); });
  C.HOOKS.item.push(it => [mi('🎓', it.meta ? 'Details and citation…' : 'Paper details and citation…', () => details(it)), it.meta ? mi('⧉', 'Copy citation (' + (STYLES.find(s => s[0] === (localStorage.getItem('shelf.citeStyle') || 'apa')) || STYLES[0])[1] + ')', () => navigator.clipboard && navigator.clipboard.writeText(cite(it.meta, localStorage.getItem('shelf.citeStyle') || 'apa')).then(() => toast('Citation copied'))) : null].filter(Boolean));
  const fam = it => ((it.meta && it.meta.authors && it.meta.authors[0] && it.meta.authors[0].family) || (it.author || '').split(/[,;]| and /)[0].trim().split(/\s+/).pop() || '~').toLowerCase();
  const yr = it => +((it.meta && it.meta.year) || 0);
  C.HOOKS.shelf.push((m, s) => m.append(
    mi('⇅', 'Sort by first author', () => { s.order.sort((a, b) => { const A = ITEMS.get(a), B = ITEMS.get(b); return fam(A).localeCompare(fam(B)) || yr(A) - yr(B); }); C.saveShelf(s); render(); }),
    mi('⇅', 'Sort by year, newest first', () => { s.order.sort((a, b) => { const A = ITEMS.get(a), B = ITEMS.get(b); return yr(B) - yr(A) || A.title.localeCompare(B.title); }); C.saveShelf(s); render(); }),
    mi('⧉', 'Copy a reference list for this shelf', () => { const st = localStorage.getItem('shelf.citeStyle') || 'apa'; const list = s.order.map(id => ITEMS.get(id)).filter(it => it && it.meta).map(it => cite(it.meta, st === 'inline' ? 'apa' : st)); if (!list.length) return toast('Nothing on this shelf has paper details yet.'); const sorted = st === 'bibtex' ? list : list.sort((a, b) => a.localeCompare(b)); navigator.clipboard && navigator.clipboard.writeText(sorted.join(st === 'bibtex' ? '\n\n' : '\n')).then(() => toast('Copied ' + list.length + ' references')); })));
  // a PDF just added: if it prints a DOI, quietly fill in its details
  C.HOOKS.added.push(async it => {
    if (it.meta || it.epub || !navigator.onLine) return;
    const id = await findDoi(it); if (!id) return;
    try { const m = await lookup(id); if (!m.title) return; it.meta = m; if (!it.author) it.author = authorLine(m).slice(0, 80); if (/^[\w\s.-]+$/.test(it.title) && /\d{3,}|_|-/.test(it.title)) it.title = m.title.slice(0, 160); await saveItem(it); render(); toast('Found its details: ' + (authorLine(m) || m.title).slice(0, 60) + (m.year ? ', ' + m.year : '')); } catch (e) { }
  });
  window.ShelfPapers = { parseId, lookup, cite, addById, details, titlePage, findDoi };
})();
