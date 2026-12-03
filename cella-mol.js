/* Cella: real proteins from the Protein Data Bank, and the molecular ("zoomed-in") view.
   Structures are fetched once from the RCSB, boiled down to one bead per amino acid, and kept for offline use.
   Membrane proteins are stood in the membrane by finding their band of water-avoiding (hydrophobic) amino acids. */
(() => {
  'use strict';
  const { M, V, rng, hex, GEO } = window.CellaGL;
  const { add, sub, scl, dot, cross, len, norm } = V;
  const CACHE = new Map(), LOADING = new Map();
  const HYD = new Set(['ALA', 'VAL', 'LEU', 'ILE', 'PHE', 'MET', 'TRP', 'CYS']), POLAR = new Set(['ASP', 'GLU', 'LYS', 'ARG', 'ASN', 'GLN', 'HIS', 'SER', 'THR']);

  // ---------- reading structures (PDB or mmCIF): the alpha carbon of each amino acid, and P of each nucleotide ----------
  function parsePDB(text) {
    const pts = [], res = [], chains = []; let title = '';
    for (const ln of text.split(/\r?\n/)) {
      const rec = ln.slice(0, 6);
      if (rec === 'TITLE ') title += ' ' + ln.slice(10).trim();
      else if (rec === 'ENDMDL') break;
      else if (rec === 'ATOM  ') { const nm = ln.slice(12, 16).trim(); if (nm !== 'CA' && nm !== 'P') continue; if (ln[16] !== ' ' && ln[16] !== 'A') continue; pts.push(+ln.slice(30, 38), +ln.slice(38, 46), +ln.slice(46, 54)); res.push(ln.slice(17, 20).trim()); chains.push(ln[21]); }
    }
    return { pts, res, chains, title: title.replace(/\s+/g, ' ').trim() };
  }
  function parseCIF(text) {
    const lines = text.split(/\r?\n/), pts = [], res = [], chains = []; let title = '', cols = [], i = 0;
    const tm = text.match(/_struct\.title\s+(?:'([^']*)'|"([^"]*)"|\n;([\s\S]*?)\n;|(\S.*))/); if (tm) title = (tm[1] || tm[2] || tm[3] || tm[4] || '').trim();
    for (; i < lines.length; i++) { if (lines[i].startsWith('_atom_site.')) { while (lines[i] && lines[i].startsWith('_atom_site.')) { cols.push(lines[i].trim().slice(11)); i++; } break; } }
    if (!cols.length) return { pts, res, chains, title };
    const c = k => cols.indexOf(k), iG = c('group_PDB'), iA = c('label_atom_id'), iX = c('Cartn_x'), iY = c('Cartn_y'), iZ = c('Cartn_z'), iR = c('label_comp_id'), iC = c('auth_asym_id') >= 0 ? c('auth_asym_id') : c('label_asym_id'), iM = c('pdbx_PDB_model_num'), iAlt = c('label_alt_id');
    let model = null;
    for (; i < lines.length; i++) {
      const ln = lines[i]; if (!ln || ln[0] === '#' || ln[0] === '_' || ln.startsWith('loop_')) { if (pts.length) break; continue; }
      const f = ln.match(/'[^']*'|"[^"]*"|\S+/g); if (!f || f.length < cols.length) continue;
      if (f[iG] !== 'ATOM') continue; if (iM >= 0) { if (model == null) model = f[iM]; else if (f[iM] !== model) break; }
      const an = f[iA].replace(/["']/g, ''); if (an !== 'CA' && an !== 'P') continue; if (iAlt >= 0 && f[iAlt] !== '.' && f[iAlt] !== 'A') continue;
      pts.push(+f[iX], +f[iY], +f[iZ]); res.push(f[iR]); chains.push(f[iC]);
    }
    return { pts, res, chains, title };
  }
  // the bead model, centred, in nanometres; large structures are thinned out
  function beads(raw) {
    let n = raw.pts.length / 3; if (!n) return null;
    const step = Math.max(1, Math.ceil(n / 7000)), P = [], R = [], C = [];
    for (let i = 0; i < n; i += step) { P.push([raw.pts[i * 3] / 10, raw.pts[i * 3 + 1] / 10, raw.pts[i * 3 + 2] / 10]); R.push(raw.res[i]); C.push(raw.chains[i]); }
    const c = P.reduce((s, p) => add(s, p), [0, 0, 0]).map(v => v / P.length); for (const p of P) { p[0] -= c[0]; p[1] -= c[1]; p[2] -= c[2]; }
    return { P, R, C, step, radius: Math.max(...P.map(p => len(p))) };
  }
  // ---------- fetching, with a copy kept on the device ----------
  let dbp = null;
  const db = () => dbp || (dbp = new Promise((res, rej) => { const r = indexedDB.open('psiphi-cella', 1); r.onupgradeneeded = () => { const d = r.result; if (!d.objectStoreNames.contains('cells')) d.createObjectStore('cells', { keyPath: 'id' }); if (!d.objectStoreNames.contains('pdb')) d.createObjectStore('pdb', { keyPath: 'id' }); }; r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }));
  const idb = async (store, mode, fn) => { const d = await db(); return new Promise((res, rej) => { const t = d.transaction(store, mode), q = fn(t.objectStore(store)); let out; if (q) q.onsuccess = () => { out = q.result; }; t.oncomplete = () => res(out); t.onerror = () => rej(t.error); }); };
  async function load(id) {
    id = String(id || '').trim().toUpperCase(); if (!/^[0-9][A-Z0-9]{3}$/.test(id)) throw new Error('A PDB ID is four characters, like 4PYP');
    if (CACHE.has(id)) return CACHE.get(id);
    if (LOADING.has(id)) return LOADING.get(id);
    const p = (async () => {
      let rec = await idb('pdb', 'readonly', s => s.get(id)).catch(() => null);
      if (!rec) {
        let raw = null;
        for (const ext of ['pdb', 'cif']) { try { const r = await fetch('https://files.rcsb.org/download/' + id + '.' + ext); if (r.ok) { const t = await r.text(); raw = ext === 'pdb' ? parsePDB(t) : parseCIF(t); if (raw.pts.length) break; } } catch (e) { if (ext === 'cif') throw new Error(navigator.onLine === false ? 'You’re offline, and ' + id + ' hasn’t been downloaded before' : 'Couldn’t reach the Protein Data Bank'); } }
        if (!raw || !raw.pts.length) throw new Error('Couldn’t find ' + id + ' in the Protein Data Bank');
        rec = { id, title: raw.title, pts: new Float32Array(raw.pts), res: raw.res.join(','), chains: raw.chains.join(','), at: Date.now() };
        idb('pdb', 'readwrite', s => s.put(rec)).catch(() => { });
      }
      const B = beads({ pts: rec.pts, res: rec.res.split(','), chains: rec.chains.split(',') }); if (!B) throw new Error(id + ' has no protein chains');
      const out = Object.assign({ id, title: rec.title }, B); out.blob = makeBlob(B); CACHE.set(id, out); LOADING.delete(id); return out;
    })();
    LOADING.set(id, p); p.catch(() => LOADING.delete(id));
    return p;
  }
  // a few overlapping spheres that roughly follow the protein's shape (for the cell view): [x, y, z, r] in units of its size
  function makeBlob(B) {
    const K = Math.min(10, Math.max(3, Math.round(Math.cbrt(B.P.length) * 0.9))), r = rng(5);
    let C = Array.from({ length: K }, () => B.P[Math.floor(r() * B.P.length)].slice());
    for (let it = 0; it < 8; it++) { const S = C.map(() => [0, 0, 0, 0]); for (const p of B.P) { let bi = 0, bd = 1e9; C.forEach((c, i) => { const d = len(sub(p, c)); if (d < bd) { bd = d; bi = i; } }); S[bi][0] += p[0]; S[bi][1] += p[1]; S[bi][2] += p[2]; S[bi][3]++; } C = C.map((c, i) => S[i][3] ? [S[i][0] / S[i][3], S[i][1] / S[i][3], S[i][2] / S[i][3]] : c); }
    const rad = C.map(c => { let s = 0, n = 0; for (const p of B.P) { const d = len(sub(p, c)); if (d < B.radius * 0.6) { s += d * d; n++; } } return Math.sqrt(s / Math.max(1, n)) * 0.75 + 0.2; });
    const R = B.radius || 1; return C.map((c, i) => [c[0] / R, c[1] / R, c[2] / R, Math.min(0.75, rad[i] / R)]);
  }
  // ---------- standing a membrane protein in the membrane ----------
  // try many directions; the best is where a 3 nm band holds the most water-avoiding amino acids and the fewest charged ones
  function membraneFit(B) {
    if (B._fit) return B._fit;
    const dirs = []; for (let i = 0; i < 300; i++) { const z = 1 - (i + 0.5) / 300, a = i * 2.399963; const s = Math.sqrt(1 - z * z); dirs.push([s * Math.cos(a), z, s * Math.sin(a)]); }
    const w = B.R.map(r => HYD.has(r) ? 1 : POLAR.has(r) ? -1 : 0);
    let best = { score: -1e9, d: [0, 1, 0], off: 0 };
    for (const d of dirs) {
      const proj = B.P.map(p => dot(p, d)), lo = Math.min(...proj), hi = Math.max(...proj);
      for (let c = lo + 1.5; c <= hi - 1.5; c += 0.25) { let s = 0, n = 0; for (let i = 0; i < proj.length; i++) if (Math.abs(proj[i] - c) < 1.5) { s += w[i]; n++; } if (n < 8) continue; if (s > best.score) best = { score: s, d, off: c }; }
    }
    return (B._fit = best);
  }
  // rotation that turns direction d onto +y
  function toY(d) { const y = [0, 1, 0], ax = cross(d, y), s = len(ax), c = dot(d, y); if (s < 1e-6) return c > 0 ? M.ident() : M.trs([0, 0, 0], [180, 0, 0], [1, 1, 1]); const k = scl(ax, 1 / s), a = Math.atan2(s, c), C = Math.cos(a), S = Math.sin(a), t = 1 - C, [x, yy, z] = k; return new Float32Array([t * x * x + C, t * x * yy + S * z, t * x * z - S * yy, 0, t * x * yy - S * z, t * yy * yy + C, t * yy * z + S * x, 0, t * x * z + S * yy, t * yy * z - S * x, t * z * z + C, 0, 0, 0, 0, 1]); }

  // ---------- the molecular view: a slice of the cell's edge, everything at true size ----------
  const CROWD = ['#d9a6c5', '#a9c8e8', '#e8cf9c', '#b8dcb0', '#d7b9e8', '#f0b8a8', '#bcd7d4'];
  function shade(c, k) { const [r, g, b] = hex(c); return [Math.min(1, r * k), Math.min(1, g * k), Math.min(1, b * k)]; }
  async function buildMolecular(parts, opt, onProgress) {
    const L = opt.size || 70, r = rng(opt.seed || 1), S = [], labels = [], warnings = [];
    const occ = [], free = (p, rad) => !occ.some(([q, rr]) => Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]) < rr + rad), inBox = (x, z) => Math.abs(x) < L / 2 && Math.abs(z) < L / 2;
    const prots = parts.filter(p => p.type === 'protein' && !p.hidden && p.mol > 0);
    const loaded = [];
    for (const p of prots) { try { onProgress && onProgress('Loading ' + p.pdb + '…'); loaded.push([p, await load(p.pdb)]); } catch (e) { warnings.push(p.pdb + ': ' + e.message); } }
    const memY = 0, head = 2.25, beadR = 0.5 * (opt.bead || 1);
    const put = (B, m, col, chainShade) => { const chs = [...new Set(B.C)]; B.P.forEach((q, i) => { const w = M.xf(m, q), k = chainShade ? 0.86 + 0.28 * (chs.indexOf(B.C[i]) % 3) / 2 : 1; S.push([...w, beadR * Math.cbrt(B.step), ...shade(col, k)]); }); };
    // membrane proteins first: they set the holes in the bilayer
    const memProts = loaded.filter(([p]) => p.where === 'membrane' || p.where === 'junction');
    const foot = [];
    for (const [p, B] of memProts) {
      const fit = membraneFit(B), base = M.mul(M.trs([0, 0, 0], [0, 0, 0], [1, 1, 1]), toY(fit.d)), rad = Math.max(2.5, Math.sqrt(B.P.reduce((s, q) => { const w = M.xd(base, q); return Math.max(s, w[0] * w[0] + w[2] * w[2]); }, 0)));
      let placed = 0;
      for (let k = 0; k < p.mol * 30 && placed < p.mol; k++) {
        const x = (r() - 0.5) * L, z = (r() - 0.5) * L; if (!inBox(x, z) || !free([x, memY, z], rad)) continue;
        const m = M.mul(M.trs([x, memY - fit.off * 0, z], [0, r() * 360, 0], [1, 1, 1]), M.mul(M.trs([0, -fit.off, 0], [0, 0, 0], [1, 1, 1]), toY(fit.d)));
        // the band's centre sits in the middle of the membrane
        put(B, M.mul(M.trs([x, memY, z], [0, r() * 360, 0], [1, 1, 1]), M.mul(M.trs([0, -fit.off, 0], [0, 0, 0], [1, 1, 1]), toY(fit.d))), p.color, true);
        occ.push([[x, memY, z], rad]); foot.push([x, z, rad]); placed++;
        if (placed === 1) labels.push({ name: p.name || p.title || p.pdb, at: [x, memY + B.radius * 0.6, z] });
      }
    }
    // soluble proteins: inside (cytoplasm, below) or outside (above)
    const cyto = [-L * 0.42, -head - 1.2], outside = [head + 1.2, L * 0.3];
    for (const [p, B] of loaded.filter(([p]) => p.where === 'cytoplasm' || p.where === 'nucleus' || p.where === 'outside')) {
      const [y0, y1] = p.where === 'outside' ? outside : cyto; let placed = 0;
      for (let k = 0; k < p.mol * 40 && placed < p.mol; k++) {
        const y = y0 + B.radius + r() * Math.max(0.1, y1 - y0 - 2 * B.radius), x = (r() - 0.5) * (L - B.radius * 2), z = (r() - 0.5) * (L - B.radius * 2);
        if (!free([x, y, z], B.radius * 0.85)) continue;
        put(B, M.trs([x, y, z], [r() * 360, r() * 360, r() * 360], [1, 1, 1]), p.color, true); occ.push([[x, y, z], B.radius * 0.85]); placed++;
        if (placed === 1) labels.push({ name: p.name || p.title || p.pdb, at: [x, y, z] });
      }
      if (p.where === 'nucleus') warnings.push((p.name || p.pdb) + ' lives in the nucleus; shown in the cytoplasm here');
    }
    onProgress && onProgress('Filling the cytoplasm…');
    // the cytoskeleton just under the membrane
    if (opt.cytoskeleton !== false && parts.some(p => p.type === 'actin' && !p.hidden)) {
      for (let f = 0; f < 3; f++) {
        const y = -head - 5 - f * 6, z = (f - 1) * L * 0.28, a0 = r() * 6.283, col = parts.find(p => p.type === 'actin').color;
        for (let k = 0; k < L / 2.75; k++) { const x = -L / 2 + k * 2.75, a = a0 + k * 166 / 180 * Math.PI; for (const s of [0, Math.PI]) { const yy = y + Math.cos(a + s) * 2.4, zz = z + Math.sin(a + s) * 2.4; if (free([x, yy, zz], 2.4)) S.push([x, yy, zz, 2.7, ...shade(col, s ? 0.9 : 1.05)]); } }
        occ.push(...Array.from({ length: Math.ceil(L / 6) }, (_, k) => [[-L / 2 + k * 6, y, z], 5]));
      }
      labels.push({ name: 'Actin filament', at: [L * 0.3, -head - 5, -L * 0.28] });
    }
    if (opt.cytoskeleton !== false && parts.some(p => p.type === 'microtubules' && !p.hidden)) {
      const y = -L * 0.3, z = L * 0.15, col = parts.find(p => p.type === 'microtubules').color;
      for (let pf = 0; pf < 13; pf++) { const a = pf / 13 * 6.283; for (let k = 0; k < L / 4; k++) { const x = -L / 2 + k * 4 + pf * 0.9, yy = y + Math.cos(a) * 11, zz = z + Math.sin(a) * 11; if (Math.abs(x) < L / 2) S.push([x, yy, zz, 2.3, ...shade(col, k % 2 ? 0.88 : 1.05)]); } }
      occ.push(...Array.from({ length: Math.ceil(L / 8) }, (_, k) => [[-L / 2 + k * 8, y, z], 13.5]));
      labels.push({ name: 'Microtubule', at: [0, y + 12, z] });
    }
    // crowded cytoplasm: generic proteins of many sizes (the real cytoplasm is about 30% protein)
    const crowd = (y0, y1, density) => {
      const vol = L * L * (y1 - y0), target = vol * density;
      let filled = 0, tries = 0;
      while (filled < target && tries++ < 6000) {
        const rr = 1.6 + Math.pow(r(), 2) * 3.2, x = (r() - 0.5) * (L - 2 * rr), z = (r() - 0.5) * (L - 2 * rr), y = y0 + rr + r() * Math.max(0.1, y1 - y0 - 2 * rr);
        if (!free([x, y, z], rr)) continue; occ.push([[x, y, z], rr]); filled += 4.19 * rr * rr * rr;
        const col = CROWD[Math.floor(r() * CROWD.length)], nb = Math.round(5 + rr * 4);
        for (let b = 0; b < nb; b++) { const d = norm([r() - 0.5, r() - 0.5, r() - 0.5]), q = add([x, y, z], scl(d, rr * 0.55 * Math.cbrt(r()))); S.push([...q, rr * 0.48, ...shade(col, 0.92 + r() * 0.16)]); }
      }
    };
    if (opt.crowd !== false) { crowd(cyto[0], cyto[1], 0.17 * (opt.density || 1)); crowd(outside[0], outside[1], 0.035 * (opt.density || 1)); }
    // the lipid bilayer: heads in two sheets, tails between, with holes where proteins pass through
    if (opt.lipids !== false) {
      onProgress && onProgress('Laying the membrane…');
      const sp = 0.82, head1 = hex(opt.headColor || '#efc98f'), tail = hex('#f7ecd0');
      for (let ix = 0; ix * sp < L; ix++) for (let iz = 0; iz * sp * 0.866 < L; iz++) {
        const x = -L / 2 + ix * sp + (iz % 2) * sp / 2, z = -L / 2 + iz * sp * 0.866;
        if (foot.some(([fx, fz, fr]) => Math.hypot(x - fx, z - fz) < fr * 0.92)) continue;
        for (const s of [1, -1]) { S.push([x + (r() - 0.5) * 0.12, memY + s * head, z + (r() - 0.5) * 0.12, 0.43, ...head1]); S.push([x, memY + s * 1.15, z, 0.34, ...tail]); S.push([x + 0.2, memY + s * 0.35, z, 0.3, ...tail]); }
      }
    }
    return { data: new Float32Array(S.flat()), count: S.length, labels, warnings, L, memY };
  }
  window.CellaMol = { load, blobOf: id => { const s = CACHE.get(String(id || '').toUpperCase()); return s ? s.blob : null; }, info: id => CACHE.get(String(id || '').toUpperCase()) || null, buildMolecular, parsePDB, parseCIF, membraneFit, beads, db, idb };
})();
