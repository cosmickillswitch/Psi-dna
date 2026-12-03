/* Cella: build 3D cells from organelles and real proteins, look inside, zoom to the molecules, and make diagrams. */
(() => {
  'use strict';
  const $ = s => document.querySelector(s);
  const { M, V, GEO } = window.CellaGL, { TYPES, TEMPLATES, SHAPES, part: newPart, envOf, modelOf } = window.CellaParts;
  const { add, sub, scl, dot, cross, len, norm } = V;
  function h(tag, a, ...kids) {
    const el = document.createElement(tag);
    if (a) for (const k in a) { const v = a[k]; if (v == null || v === false) continue; if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v); else if (k === 'value') el.value = v; else el.setAttribute(k, v === true ? '' : v); }
    for (const c of kids.flat(5)) if (c != null && c !== false) el.append(c.nodeType ? c : String(c));
    return el;
  }
  const toast = (m, ms = 2600) => { const t = $('#toast'); t.textContent = m; t.style.display = 'block'; clearTimeout(toast.t); toast.t = setTimeout(() => t.style.display = 'none', ms); };
  const uid = () => 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const clone = o => JSON.parse(JSON.stringify(o, (k, v) => k.startsWith('_') ? undefined : v));
  const r2 = v => Math.round(v * 100) / 100;

  // ---------- state ----------
  const R = window.CellaGL.create($('#gl'));
  if (!R) { document.body.innerHTML = '<p style="padding:30px">Cella needs WebGL 2, which this browser doesn’t offer.</p>'; return; }
  let cell = null, sel = null, view = 'cell', moveMode = false, dirty = true, labelsOn = true;
  const cut = { on: false, pos: 0, axis: 'z' };
  const hist = [], fut = [];
  const COLS = ['#8fc1e3', '#9b7fd4', '#f0a35e', '#d98fb0', '#f4c95d', '#e76f51', '#90be6d', '#57a773', '#58c4dd', '#5cd0b3', '#fc6255', '#ef476f', '#9a72ac', '#c77dff', '#e5989b', '#bc8a5f', '#3d3a52', '#ffffff'];
  function newCell(tpl) { const T = TEMPLATES[tpl] || TEMPLATES.animal; return { id: uid(), name: T.label, template: tpl, view: T.view || 'cell', parts: T.make(), updated: Date.now(), mol: { size: 70, density: 1, lipids: true, crowd: true, cytoskeleton: true, seed: 1, style: 'goodsell' }, cam: null }; }

  // ---------- building the 3D scene from the parts (only what changed is rebuilt) ----------
  const built = new Map(); // part id → { key, items, occ }
  let shapeVer = 0, molItems = null;
  function rebuild() {
    if (view === 'dna') return buildDNA();
    const env = envOf(cell.parts); env.parts = cell.parts;
    const cellKey = JSON.stringify([env.cell && clone(env.cell), env.nuc.map(clone)]);
    let chain = cellKey; const items = [], live = new Set();
    for (const p of cell.parts) {
      live.add(p.id); if (p.hidden) { continue; }
      const T = TYPES[p.type]; if (!T) continue;
      const key = JSON.stringify(clone(p)) + '|' + (p.type === 'protein' ? shapeVer + (window.CellaMol.blobOf(p.pdb) ? 'y' : 'n') : '') + '|' + (T.count || p.type === 'wall' || p.type === 'microtubules' || p.type === 'actin' || p.type === 'junction' || p.type === 'rer' ? chain : '');
      let b = built.get(p.id);
      if (!b || b.key !== key) {
        if (b) for (const it of b.items) R.dispose(it);
        const before = env.occ.length; let its = [];
        try { its = T.build(p, env) || []; } catch (e) { console.error(p.type, e); }
        its.forEach(it => { it.part = p.id; });
        b = { key, items: its, occ: env.occ.slice(before), inst: p._inst };
        built.set(p.id, b);
      } else { env.occ.push(...b.occ); p._inst = b.inst; }
      items.push(...b.items);
      chain = chain.length > 2e5 ? chain.slice(-1e5) : chain; chain += p.id + key.length;
    }
    for (const [id, b] of built) if (!live.has(id) || (cell.parts.find(p => p.id === id) || {}).hidden) { for (const it of b.items) R.dispose(it); built.delete(id); }
    if (view === 'cell') R.items = items;
    dirty = true;
  }
  // ---------- the DNA view: every DNA part at true size (nm) ----------
  const dnaBuilt = new Map();
  function buildDNA() {
    const items = [], live = new Set();
    for (const p of cell.parts) {
      if (p.type !== 'dna' || p.hidden) continue; live.add(p.id);
      const key = JSON.stringify(clone(p)); let b = dnaBuilt.get(p.id);
      if (!b || b.key !== key) {
        if (b) b.items.forEach(it => R.dispose(it));
        let m; try { m = window.PsiDNA.build(p); } catch (e) { console.error(e); continue; }
        const k = 0.1, MM = M.trs(p.dpos || [0, 0, 0], p.rot || [0, 0, 0], [k, k, k]);
        b = { key, model: m, MM, k, items: window.CellaParts.dnaItems(m, MM, k, p.showPartners === false ? null : p.partners) }; dnaBuilt.set(p.id, b);
      }
      items.push(...b.items);
    }
    for (const [id, b] of dnaBuilt) if (!live.has(id)) { b.items.forEach(it => R.dispose(it)); dnaBuilt.delete(id); }
    if (view === 'dna') { R.items = items; const n = [...live].length; $('#status').textContent = n ? 'DNA at true size · ' + cell.parts.filter(p => p.type === 'dna' && !p.hidden).map(p => p.name + ': ' + window.PsiDNA.clean(p.seq).length + ' bp').join(' · ') : 'No DNA yet: ＋ Add › DNA'; }
    dirty = true;
  }
  function dnaBox() {
    let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (const [, b] of dnaBuilt) { const [a, c] = b.model.bbox; for (const x of [a[0], c[0]]) for (const y of [a[1], c[1]]) for (const z of [a[2], c[2]]) { const q = M.xf(b.MM, [x, y, z]); for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], q[i]); hi[i] = Math.max(hi[i], q[i]); } } }
    if (lo[0] > hi[0]) { lo = [-5, -5, -5]; hi = [5, 5, 5]; }
    return [lo, hi];
  }
  // the cut-away plane, scaled to the cell
  function applyCut() {
    const c = cell.parts.find(p => p.type === 'membrane'), ext = c ? c.size : [8, 8, 8], ax = { x: 0, y: 1, z: 2 }[cut.axis], n = [0, 0, 0]; n[ax] = 1;
    let E = view === 'mol' ? (cell.mol.size || 70) / 2 : ext[ax] * 1.15, o = view === 'mol' ? [0, 0, 0] : c ? c.pos : [0, 0, 0];
    if (view === 'dna') { const [lo, hi] = dnaBox(); E = (hi[ax] - lo[ax]) / 2 + 1; o = lo.map((v, i) => (v + hi[i]) / 2); }
    R.clip.on = cut.on; R.clip.plane = [n[0], n[1], n[2], -(o[ax] + cut.pos * E)];
    $('#cutbar').classList.toggle('on', cut.on); $('#cutBtn').classList.toggle('on', cut.on); dirty = true;
  }
  function frame(force) {
    if (view === 'mol') { const L = cell.mol.size || 70; Object.assign(R.cam, { target: [0, -L * 0.08, 0], dist: L * 1.55, pitch: 0.12, yaw: -0.35 }); dirty = true; return; }
    if (view === 'dna') {
      const [lo, hi] = dnaBox(), aspect = Math.max(0.5, cv.clientWidth / Math.max(1, cv.clientHeight)), span = Math.max(hi[1] - lo[1], (hi[0] - lo[0]) / aspect, 4);
      Object.assign(R.cam, { target: lo.map((v, i) => (v + hi[i]) / 2), dist: span * 1.2 / Math.tan(R.cam.fov / 2) / 2 + (hi[2] - lo[2]) / 2, yaw: 0, pitch: 0.12 }); dirty = true; return;
    }
    if (cell.cam && !force) { Object.assign(R.cam, cell.cam); dirty = true; return; }
    const c = cell.parts.find(p => p.type === 'membrane'), reach = Math.max(0, ...cell.parts.filter(p => p.type === 'neurite' && !p.hidden).map(p => p.length * (p.kind === 'axon' ? 0.5 : 0.8))), ext = Math.max(c ? Math.max(...c.size) : 8, reach);
        // fit the cell and anything reaching out of it (axons, dendrites)
    let lo = c ? c.size.map((s, i) => c.pos[i] - s) : [-8, -8, -8], hi = c ? c.size.map((s, i) => c.pos[i] + s) : [8, 8, 8];
    if (c && c.rot && Math.abs(c.rot[2]) % 180 > 45 && Math.abs(c.rot[2]) % 180 < 135) { lo = [c.pos[0] - c.size[1], c.pos[1] - c.size[0], lo[2]]; hi = [c.pos[0] + c.size[1], c.pos[1] + c.size[0], hi[2]]; }
    for (const p of cell.parts) if (p.type === 'neurite' && !p.hidden) for (const [q] of p._inst || []) for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], q[i]); hi[i] = Math.max(hi[i], q[i]); }
    const wd = hi[0] - lo[0], ht = hi[1] - lo[1], aspect = Math.max(0.5, cv.clientWidth / Math.max(1, cv.clientHeight)), span = Math.max(ht, wd / aspect, (hi[2] - lo[2]) * 0.6);
    const flat = c && c.size[1] < c.size[0] * 0.3, disc = c && c.shape === 'biconcave';
    Object.assign(R.cam, { target: lo.map((v, i) => (v + hi[i]) / 2), dist: span * 1.25 / Math.tan(R.cam.fov / 2) / 2 + ext * 0.2, yaw: -0.55, pitch: flat ? 0.85 : disc ? 0.3 : 0.42 }); dirty = true;
  }

  // ---------- the molecular view ----------
  async function showMolecules() {
    busy('Building the molecular view…');
    try {
      const res = await window.CellaMol.buildMolecular(cell.parts, cell.mol, m => busy(m));
      if (molItems) for (const it of molItems) R.dispose(it);
      molItems = [{ kind: 'spheres', set: { data: res.data, version: 1 } }];
      molItems.labels = res.labels;
      if (view === 'mol') R.items = molItems;
      if (res.warnings.length) toast(res.warnings.slice(0, 2).join(' · '), 6000);
      $('#status').textContent = 'Molecular view: a ' + res.L + ' nm square of the cell’s edge, everything at true size · ' + Math.round(res.count / 1000) + 'k atoms-as-beads';
    } catch (e) { toast('Couldn’t build the molecular view: ' + (e.message || e), 6000); }
    busy(false); dirty = true;
  }
  function setView(v) {
    view = v; document.body.classList.toggle('mol', v === 'mol'); if (cell.view !== v) { cell.view = v; saveSoon(); }
    $('#vCell').classList.toggle('on', v === 'cell'); $('#vMol').classList.toggle('on', v === 'mol'); $('#vDna').classList.toggle('on', v === 'dna');
    const goodsell = v === 'mol' && cell.mol.style !== 'glossy';
    R.toon = goodsell; R.outline = goodsell ? 0.24 : 0; R.bg = v === 'mol' ? (goodsell ? [0.96, 0.94, 0.89] : [0.08, 0.09, 0.11]) : [0.043, 0.06, 0.071];
    if (v === 'mol') { R.items = molItems || []; showMolecules(); }
    else if (v === 'dna') { R.bg = [0.06, 0.07, 0.09]; R.items = []; buildDNA(); }
    else { R.items = []; rebuild(); updateStatus(); }
    applyCut(); frame(v === 'mol' || v === 'dna'); renderInsp();
  }

  // ---------- drawing ----------
  function loop() {
    if (dirty) { dirty = false; R.render(); drawLabels(); }
    requestAnimationFrame(loop);
  }
  function anchorOf(p) {
    if (p.type === 'membrane') { const m = modelOf(p); return M.xf(m, norm([-0.5, 0.75, 0.45])); }
    if (p.type === 'wall') { const c = cell.parts.find(q => q.type === 'membrane'); if (c) return M.xf(M.trs(c.pos, c.rot, c.size.map(v => v + p.gap)), norm([0.55, -0.7, 0.45])); }
    if (p._inst && p._inst.length) { const e = R.eye(); let best = p._inst[0][0], bd = 1e9; for (const [q] of p._inst.slice(0, 60)) { const d = len(sub(q, e)); if (d < bd) { bd = d; best = q; } } return best; }
    return p.pos;
  }
  function drawLabels() {
    const box = $('#labels'); box.textContent = '';
    if (!labelsOn) return;
    const W = box.clientWidth, H = box.clientHeight, svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); box.append(svg);
    let list = [];
    if (view === 'mol') { for (const l of (molItems && molItems.labels) || []) { const q = R.project(l.at); if (q && q.front) list.push({ name: l.name, q }); } }
    else if (view === 'dna') {
      const dnas = cell.parts.filter(p => p.type === 'dna' && !p.hidden), e = R.eye(), inView = q => q && q.front && q.x > 0 && q.y > 0 && q.x < W && q.y < H;
      for (const p of dnas) {
        const b = dnaBuilt.get(p.id); if (!b) continue; const m = b.model;
        if (p.label && m.shown) { const f = m.frames[Math.floor(m.shown * 0.3)], q = R.project(M.xf(b.MM, f.o)); if (inView(q)) list.push({ name: p.name, q, id: p.id }); }
        if (p.anchors !== false && (sel === p.id || dnas.length === 1)) {
          // spread the labels along the helix: each anchor takes the candidate nearest its own slot, among the half facing us
          const xs = m.frames.slice(0, m.shown).map(f => R.project(M.xf(b.MM, f.o))).filter(inView).map(q => q.x), x0 = Math.min(...xs), x1 = Math.max(...xs);
          m.anchors.forEach((a, i) => {
            const c = a.pts.map(pt => { const w = M.xf(b.MM, pt); return { q: R.project(w), d: len(sub(w, e)) }; }).filter(o => inView(o.q)); if (!c.length) return;
            const ds = c.map(o => o.d).sort((u, v) => u - v), cut = ds[Math.floor((ds.length - 1) * 0.5)], tx = x0 + (x1 - x0) * (i + 0.5) / m.anchors.length;
            let best = null, bd = 1e9; for (const o of c) { if (o.d > cut) continue; const s2 = Math.abs(o.q.x - tx); if (s2 < bd) { bd = s2; best = o.q; } }
            if (best) list.push({ name: a.name, q: best, id: p.id });
          });
        }
        for (const en of m.ends) { const q = R.project(M.xf(b.MM, en.p)); if (inView(q)) box.append(h('div', { class: 'dnatag', style: { left: q.x + 'px', top: (q.y - 14) + 'px', background: en.strand ? 'rgba(90,60,120,.85)' : 'rgba(30,90,120,.85)' } }, en.name)); }
      }
    }
    else for (const p of cell.parts) { if (p.hidden || !p.label || p.type === 'label' && !p.name) continue; const a = anchorOf(p); if (!a) continue; if (R.clip.on && dot([...a, 1], R.clip.plane) > 0 && p.type !== 'membrane') continue; const q = R.project(a); if (q && q.front) list.push({ name: p.name, q, id: p.id }); }
    // labels sit outside the cell, on its left and right, spread so they don't overlap
    const cx = W / 2, sides = [[], []];
    for (const l of list) (l.q.x < cx ? sides[0] : sides[1]).push(l);
    sides.forEach((L, s) => {
      L.sort((a, b) => a.q.y - b.q.y);
      for (const l of L) { l.el = h('div', { class: 'lab', style: { visibility: 'hidden' } }, l.name); box.append(l.el); l.w = l.el.offsetWidth; }
      const wmax = Math.max(0, ...L.map(l => l.w)) + 10;
      const lx = s ? Math.max(cx + 40, Math.min(W - wmax, Math.max(...L.map(l => l.q.x)) + 70)) : Math.min(cx - 40, Math.max(wmax, Math.min(...L.map(l => l.q.x)) - 70));
      let y = 22; for (const l of L) { l.y = Math.max(y, Math.min(H - 20, l.q.y)); y = l.y + 26; }
      for (let i = L.length - 1, lim = H - 18; i >= 0; i--) { if (L[i].y > lim) L[i].y = lim; lim = L[i].y - 26; }
      for (const l of L) {
        const line = document.createElementNS('http://www.w3.org/2000/svg', 'path'); line.setAttribute('d', `M${l.q.x},${l.q.y} L${lx + (s ? -6 : 6)},${l.y}`); line.setAttribute('stroke', view === 'mol' ? 'rgba(60,50,40,.55)' : 'rgba(255,255,255,.55)'); line.setAttribute('stroke-width', '1.2'); line.setAttribute('fill', 'none'); svg.append(line);
        const dotc = document.createElementNS('http://www.w3.org/2000/svg', 'circle'); dotc.setAttribute('cx', l.q.x); dotc.setAttribute('cy', l.q.y); dotc.setAttribute('r', 2.6); dotc.setAttribute('fill', view === 'mol' ? '#3b322a' : '#fff'); svg.append(dotc);
        Object.assign(l.el.style, { left: lx + 'px', top: l.y + 'px', transform: s ? 'translate(0,-50%)' : 'translate(-100%,-50%)', visibility: '' }); l.el.onclick = () => l.id && select(l.id);
      }
    });
  }
  function updateStatus() { if (view !== 'cell') return; const c = cell.parts.find(p => p.type === 'membrane'); $('#status').textContent = c ? 'Cell about ' + Math.round(Math.max(...c.size) * 2) + ' µm across · drag to turn, pinch or scroll to zoom, two fingers to move' : 'Add a cell membrane to start'; }

  // ---------- camera and picking ----------
  const cv = $('#gl'), ptrs = new Map(); let gest = null;
  cv.addEventListener('pointerdown', e => {
    cv.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, [e.clientX, e.clientY]);
    if (ptrs.size === 1) gest = { kind: moveMode && sel && view === 'cell' ? 'move' : 'orbit', x: e.clientX, y: e.clientY, t: performance.now(), moved: 0, yaw: R.cam.yaw, pitch: R.cam.pitch, start: sel ? (cell.parts.find(p => p.id === sel) || {}).pos : null };
    else if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; gest = { kind: 'pinch', d: Math.hypot(a[0] - b[0], a[1] - b[1]), c: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], dist: R.cam.dist, target: R.cam.target.slice(), moved: 99 }; }
  });
  cv.addEventListener('pointermove', e => {
    if (!ptrs.has(e.pointerId) || !gest) return; ptrs.set(e.pointerId, [e.clientX, e.clientY]);
    if (gest.kind === 'pinch' && ptrs.size >= 2) {
      const [a, b] = [...ptrs.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]), c = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      R.cam.dist = Math.max(0.5, Math.min(2000, gest.dist * gest.d / Math.max(10, d)));
      panBy(c[0] - gest.c[0], c[1] - gest.c[1], gest.target); dirty = true; return;
    }
    const dx = e.clientX - gest.x, dy = e.clientY - gest.y; gest.moved = Math.max(gest.moved, Math.hypot(dx, dy));
    if (gest.kind === 'orbit') { R.cam.yaw = gest.yaw - dx * 0.008; R.cam.pitch = Math.max(-1.5, Math.min(1.5, gest.pitch + dy * 0.008)); dirty = true; }
    else if (gest.kind === 'move' && gest.start) {
      const p = cell.parts.find(q => q.id === sel); if (!p) return;
      const k = R.cam.dist * Math.tan(R.cam.fov / 2) * 2 / cv.clientHeight, e2 = R.eye(), f = norm(sub(R.cam.target, e2)), rt = norm(cross(f, [0, 1, 0])), up = cross(rt, f);
      p.pos = add(gest.start, add(scl(rt, dx * k), scl(up, -dy * k))).map(r2); rebuild(); renderInsp(true);
    }
  });
  const end = e => {
    if (!ptrs.has(e.pointerId)) return; ptrs.delete(e.pointerId);
    if (gest && gest.kind === 'move' && gest.moved > 3) commit();
    if (gest && gest.kind !== 'pinch' && gest.moved < 6 && performance.now() - gest.t < 450 && e.type === 'pointerup') tap(e.clientX, e.clientY);
    if (!ptrs.size) { gest = null; if (view === 'cell') { cell.cam = { target: R.cam.target.slice(), yaw: R.cam.yaw, pitch: R.cam.pitch, dist: R.cam.dist }; saveSoon(); } }
    else if (ptrs.size === 1) { const [p] = [...ptrs.values()]; gest = { kind: 'orbit', x: p[0], y: p[1], t: 0, moved: 99, yaw: R.cam.yaw, pitch: R.cam.pitch }; }
  };
  cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
  cv.addEventListener('wheel', e => { e.preventDefault(); if (e.ctrlKey || !e.shiftKey) R.cam.dist = Math.max(0.5, Math.min(2000, R.cam.dist * Math.exp(e.deltaY * 0.0015))); else panBy(-e.deltaX, -e.deltaY, R.cam.target); dirty = true; }, { passive: false });
  let lastTap = 0;
  function panBy(dx, dy, from) {
    const k = R.cam.dist * Math.tan(R.cam.fov / 2) * 2 / cv.clientHeight, e2 = R.eye(), f = norm(sub(R.cam.target, e2)), rt = norm(cross(f, [0, 1, 0])), up = cross(rt, f);
    R.cam.target = add(from, add(scl(rt, -dx * k), scl(up, dy * k)));
  }
  function tap(x, y) {
    if (view === 'dna') {
      let best = null, bd = 34; for (const p of cell.parts) { if (p.type !== 'dna' || p.hidden) continue; const b = dnaBuilt.get(p.id); if (!b) continue; b.model.frames.forEach((f, i) => { if (i % 2) return; const q = R.project(M.xf(b.MM, f.o)); if (q && q.front) { const d = Math.hypot(q.x - x, q.y - y); if (d < bd) { bd = d; best = p; } } }); }
      select(best ? best.id : null); return;
    }
    if (view !== 'cell') return;
    const ray = R.ray(x, y); let best = null, bt = 1e9, shell = null;
    const hitSphere = (c, r) => { const oc = sub(ray.o, c), b = dot(oc, ray.d), cc = dot(oc, oc) - r * r, hh = b * b - cc; if (hh < 0) return null; const t = -b - Math.sqrt(hh); return t > 0 ? t : -b + Math.sqrt(hh) > 0 ? 0.001 : null; };
    const visible = q => !R.clip.on || dot([...q, 1], R.clip.plane) <= 0;
    for (const p of cell.parts) {
      if (p.hidden) continue; const T = TYPES[p.type];
      if (p.type === 'membrane' || p.type === 'wall') { shell = shell || p; continue; }
      if (T.pick === 'ellipsoid') { const im = M.inv(modelOf(p)), o = M.xf(im, ray.o), d = M.xd(im, ray.d), a = dot(d, d), b = 2 * dot(o, d), c = dot(o, o) - 1, D = b * b - 4 * a * c; if (D >= 0) { const t = (-b - Math.sqrt(D)) / (2 * a); const w = add(ray.o, scl(ray.d, t)); if (t > 0 && t < bt && visible(w)) { bt = t; best = p; } } continue; }
      for (const [q, r] of (p._inst || []).slice(0, 400)) { if (!visible(q)) continue; const t = hitSphere(q, Math.max(r, 0.12) * 1.1); if (t != null && t < bt) { bt = t; best = p; } }
    }
    const now = performance.now(), dbl = now - lastTap < 350; lastTap = now;
    const pick = best || shell || null;
    select(pick ? pick.id : null);
    if (dbl && best) { const a = anchorOf(best); R.cam.target = a.slice(); R.cam.dist = Math.max(2, Math.min(R.cam.dist, (best._inst && best._inst[0] ? best._inst[0][1] : 2) * 9)); dirty = true; }
  }

  // ---------- the parts list ----------
  function renderOutline() {
    const box = $('#outline'); box.textContent = '';
    if (!cell.parts.length) box.append(h('p', { class: 'hint' }, 'No parts yet. Tap ＋ Add.'));
    for (const p of cell.parts) {
      const T = TYPES[p.type] || {};
      box.append(h('div', { class: 'row' + (p.id === sel ? ' sel' : '') + (p.hidden ? ' off' : ''), onclick: () => select(p.id) },
        h('span', { class: 'dot', style: { background: p.color } }), h('span', { class: 'nm', title: p.name }, p.name), T.count && p.count > 1 ? h('span', { class: 'ct' }, '×' + p.count) : null,
        h('button', { class: 'eye', title: p.hidden ? 'Show' : 'Hide', 'aria-label': p.hidden ? 'Show' : 'Hide', onclick: e => { e.stopPropagation(); p.hidden = !p.hidden; commit(); } }, p.hidden ? '◌' : '●')));
    }
  }
  function select(id) { sel = id; moveMode = false; renderOutline(); renderInsp(); if (id && innerWidth < 700) $('#right').classList.remove('hide'); }

  // ---------- the settings panel ----------
  function field(label, ctrl) { return h('label', { class: 'f' }, h('span', {}, label), ctrl); }
  function rangeCtrl(val, [mn, mx, st], on) { const o = h('output', {}, String(val)); const r = h('input', { type: 'range', min: mn, max: mx, step: st, value: val, oninput: () => { o.textContent = r.value; on(+r.value, false); }, onchange: () => on(+r.value, true) }); return h('div', { class: 'rng' }, r, o); }
  function xyz(vals, on, step = 0.1) { return h('div', { class: 'xyz' }, ...['x', 'y', 'z'].map((k, i) => h('label', {}, k, h('input', { type: 'number', step, value: r2(vals[i]), onchange: e => { const v = vals.slice(); v[i] = +e.target.value || 0; on(v); } })))); }
  function colours(cur, on) { return h('div', { class: 'cols' }, ...COLS.map(c => h('button', { type: 'button', class: c.toLowerCase() === String(cur).toLowerCase() ? 'on' : '', style: { background: c }, 'aria-label': c, onclick: () => on(c) })), h('input', { type: 'color', value: /^#[0-9a-f]{6}$/i.test(cur) ? cur : '#888888', onchange: e => on(e.target.value), style: { width: '34px', height: '26px', border: 'none', background: 'none' } })); }
  function renderInsp(soft) {
    const box = $('#insp'); if (soft && document.activeElement && box.contains(document.activeElement)) return; box.textContent = '';
    if (view === 'mol') return molPanel(box);
    const p = cell.parts.find(q => q.id === sel);
    if (!p) { $('#inspTitle').textContent = 'This cell'; return cellPanel(box); }
    const T = TYPES[p.type]; $('#inspTitle').textContent = T.label;
    const set = (k, v, final = true) => { p[k] = v; rebuild(); if (final) commit(); else renderOutline(); };
    box.append(field('Name (used for its label)', h('input', { type: 'text', value: p.name, onchange: e => { p.name = e.target.value || T.label; commit(); } })));
    box.append(h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: p.label || null, onchange: e => set('label', e.target.checked) }), 'Show its label'));
    if (p.type === 'dna') dnaTools(p, box); else box.append(field('Colour', colours(p.color, c => set('color', c))));
    if (p.type === 'protein') {
      const info = window.CellaMol.info(p.pdb);
      box.append(h('p', { class: 'hint' }, info ? (info.title || p.title || p.pdb) + ' · ' + info.P.length * info.step + ' amino acids' : 'Structure ' + p.pdb + (navigator.onLine ? ' loading…' : ' (needs the internet the first time)')),
        h('div', { class: 'acts' }, h('a', { class: 'btn', href: 'https://www.rcsb.org/structure/' + p.pdb, target: '_blank', rel: 'noopener' }, 'RCSB page ↗'), h('button', { class: 'btn', onclick: () => proteinDialog(p) }, 'Change protein…')));
    }
    for (const [k, label, kind, extra, when] of T.fields || []) {
      if (when && !when(p)) continue;
      if (kind === 'color') box.append(field(label, colours(p[k], c => set(k, c))));
      else if (kind === 'num') box.append(field(label, rangeCtrl(p[k], extra, (v, f) => set(k, v, f))));
      else if (kind === 'select') box.append(field(label, h('select', { onchange: e => set(k, e.target.value) }, ...extra.map(([v, l]) => h('option', { value: v, selected: p[k] === v || null }, l)))));
      else if (kind === 'bool') box.append(h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: p[k] || null, onchange: e => set(k, e.target.checked) }), label));
      else if (kind === 'text' && k !== 'pdb') box.append(field(label, h('input', { type: 'text', value: p[k] || '', onchange: e => set(k, e.target.value) })));
    }
    if (T.count && p.type !== 'protein') box.append(field('How many', rangeCtrl(p.count, [1, p.type === 'ribosomes' ? 4000 : p.type === 'actin' ? 400 : p.type === 'microvilli' ? 600 : p.type === 'myofibril' ? 120 : 80, 1], (v, f) => set('count', v, f))));
    if (p.type === 'protein') box.append(field('Copies shown on the cell', rangeCtrl(p.count, [1, 200, 1], (v, f) => set('count', v, f))));
    const free = (!T.count || p.count === 1) && (p.type !== 'dna' || (p.inCell !== false && view === 'cell'));
    if (p.type === 'dna') box.append(field('Place in the DNA view (nm)', xyz(p.dpos || [0, 0, 0], v => set('dpos', v), 1)), field('Turn (°)', xyz(p.rot || [0, 0, 0], v => set('rot', v), 5)));
    if (free || p.type === 'microtubules') {
      box.append(field('Position (µm)', xyz(p.pos, v => set('pos', v))));
      if (!['ribosomes', 'actin', 'junction', 'wall', 'dna'].includes(p.type)) box.append(field('Turn (°)', xyz(p.rot || [0, 0, 0], v => set('rot', v), 5)));
      if (['membrane', 'nucleus', 'vacuole', 'ser', 'nucleoid'].includes(p.type)) box.append(field(p.type === 'membrane' ? 'Size: half-width, half-height, half-depth (µm)' : 'Size (µm)', xyz(p.size, v => set('size', v.map(x => Math.max(0.05, x))))));
      if (p.type !== 'membrane' && p.type !== 'wall') box.append(h('div', { class: 'acts' }, h('button', { class: 'btn' + (moveMode ? ' on' : ''), onclick: () => { moveMode = !moveMode; renderInsp(); toast(moveMode ? 'Drag on the cell to move it. Tap ✥ again to turn the view instead.' : 'Dragging turns the view again.'); } }, '✥ Move by dragging')));
    }
    if (T.count || ['ser', 'nucleus', 'rer', 'nucleoid', 'vacuole', 'membrane'].includes(p.type)) box.append(h('div', { class: 'acts' }, h('button', { class: 'btn', onclick: () => set('seed', 1 + Math.floor(Math.random() * 99999)) }, '🎲 Rearrange')));
    box.append(h('div', { class: 'acts' }, h('button', { class: 'btn', onclick: () => { const c = Object.assign(clone(p), { id: 'p' + uid(), name: p.name + ' copy', pos: add(p.pos, [1, 0, 0]) }); cell.parts.splice(cell.parts.indexOf(p) + 1, 0, c); commit(); select(c.id); } }, '⧉ Duplicate'),
      h('button', { class: 'btn', onclick: () => { cell.parts.splice(cell.parts.indexOf(p), 1); sel = null; commit(); renderInsp(); } }, '🗑 Delete')));
  }
  const DNA_PDB = [['1BNA', 'B-DNA dodecamer (the Dickerson dodecamer)'], ['1AOI', 'Nucleosome: DNA wrapped on histones'], ['1KX5', 'Nucleosome core particle at 1.9 Å'], ['1TSR', 'p53 tumour suppressor bound to DNA'],
    ['1LMB', 'λ repressor on its operator'], ['1CGP', 'CAP bending DNA by 90°'], ['1YTB', 'TATA-binding protein bending DNA'], ['1ZAA', 'Zif268 zinc fingers in the major groove']];
  function dnaPDBDialog(existing) {
    const d = h('dialog', { style: { width: 'min(560px,95vw)' } }), idIn = h('input', { type: 'text', placeholder: 'e.g. 1AOI', maxlength: 4, style: { width: '110px', textTransform: 'uppercase' } });
    const go = async id => {
      d.close(); id = String(id).trim().toUpperCase(); busy('Fetching ' + id + ' from the PDB…');
      try {
        const r = await window.PsiDNA.fetchPDB(id), name = (DNA_PDB.find(x => x[0] === id) || [])[1] || r.title || id;
        const props = { pdb: id, title: r.title, seq: r.seq, lead: 0, path: 'custom', axis: r.axis, theta: r.theta, partners: r.partners, bubble: false, fork: false, grow: 1, phase: 0 };
        if (existing) { Object.assign(existing, props); commit(); select(existing.id); }
        else { addPart('dna', Object.assign(props, { name: name.replace(/:.*$/, ''), style: 'atoms', inCell: false })); }
        if (view !== 'dna') setView('dna'); else frame(true);
        toast(id + ': ' + r.seq.length + ' base pairs' + (r.partners ? ', with its proteins' : '') + '. Extend it, open it or recolour it like any DNA.', 5000);
      } catch (e) { toast((e.message || e) + (navigator.onLine ? '' : ' (this needs the internet the first time)'), 6000); }
      busy(false);
    };
    d.append(h('div', { class: 'dlg' }, h('h2', {}, existing ? 'Replace with DNA from the PDB' : 'DNA from the PDB'),
      h('p', { class: 'hint', style: { padding: '0 0 8px' } }, 'Takes the double helix from a structure, follows its real path and twist, and keeps the proteins bound to it. You can then extend it, open it, hide strands or recolour it.'),
      h('div', { style: { display: 'flex', gap: '8px', alignItems: 'center' } }, idIn, h('button', { class: 'btn primary', onclick: () => go(idIn.value) }, 'Fetch')),
      h('div', { style: { maxHeight: '46vh', overflow: 'auto', marginTop: '8px' } }, ...DNA_PDB.map(([id, t]) => h('div', { class: 'row', onclick: () => go(id) }, h('span', { class: 'dot', style: { background: '#58c4dd' } }), h('span', { class: 'nm' }, t), h('span', { class: 'ct' }, id)))),
      h('div', { class: 'acts' }, h('button', { class: 'btn', onclick: () => d.close() }, 'Cancel'))));
    d.addEventListener('close', () => setTimeout(() => d.remove(), 50)); document.body.append(d); d.showModal(); setTimeout(() => idIn.focus(), 50);
  }
  function dnaTools(p, box) {
    const D = window.PsiDNA, seq = D.clean(p.seq), n = seq.length, custom = p.path === 'custom' && p.axis;
    const setSeq = (s, lead) => { p.seq = D.clean(s) || 'A'; if (lead != null) p.lead = lead; if (custom) { const L = Math.max(0, p.lead | 0); if (L < 0) p.lead = 0; const maxM = p.seq.length - (p.lead | 0); if (maxM < p.axis.length) { p.axis = p.axis.slice(0, Math.max(2, maxM)); if (p.theta) p.theta = p.theta.slice(0, Math.max(2, maxM)); } } commit(); renderInsp(); };
    const trim5 = k => { if (n <= k + 2) return; let s = seq.slice(k), lead = p.lead | 0; if (custom) { lead -= k; if (lead < 0) { p.axis = p.axis.slice(-lead); if (p.theta) p.theta = p.theta.slice(-lead); lead = 0; } } setSeq(s, lead); };
    box.append(h('p', { class: 'hint' }, n + ' base pairs · ' + (n * D.RISE / 10).toFixed(1) + ' nm long · ' + (n / 10.5).toFixed(1) + ' turns' + (p.pdb ? ' · from ' + p.pdb + (p.title ? ': ' + p.title : '') : '')));
    const ta = h('textarea', { class: 'seq', spellcheck: 'false', autocapitalize: 'characters', 'aria-label': 'Sequence of strand 1, 5′ to 3′', onchange: e => setSeq(e.target.value) }); ta.value = seq;
    box.append(field('Sequence, strand 1 (5′ → 3′)', ta), h('p', { class: 'hint', style: { paddingTop: 0 } }, 'Strand 2 is its complement: ' + D.revComp(seq.slice(0, 24)) .split('').reverse().join('') + (n > 24 ? '…' : '') + ' (read 3′ → 5′)'));
    box.append(h('div', { class: 'acts' },
      h('button', { class: 'btn', title: 'Add 10 base pairs at the 5′ end', onclick: () => setSeq(D.random(10, Date.now()) + seq, custom ? (p.lead | 0) + 10 : p.lead) }, '＋10 at 5′'),
      h('button', { class: 'btn', title: 'Add 10 base pairs at the 3′ end', onclick: () => setSeq(seq + D.random(10, Date.now() + 7)) }, '＋10 at 3′'),
      h('button', { class: 'btn', onclick: () => trim5(10) }, '−10 at 5′'), h('button', { class: 'btn', onclick: () => n > 12 && setSeq(seq.slice(0, -10)) }, '−10 at 3′'),
      h('button', { class: 'btn', onclick: () => setSeq(D.random(n, Date.now())) }, '🎲 New sequence'), h('button', { class: 'btn', title: 'Swap the strands', onclick: () => { if (!custom) setSeq(D.revComp(seq)); else toast('This follows a PDB structure; go back to a straight helix to swap its strands.'); } }, '⇄ Reverse complement')));
    box.append(h('div', { class: 'acts' }, h('button', { class: 'btn', onclick: () => dnaPDBDialog(p) }, '⤓ From the PDB…'),
      custom ? h('button', { class: 'btn', onclick: () => { Object.assign(p, { path: 'straight', axis: null, theta: null, lead: 0 }); commit(); frame(true); renderInsp(); } }, '↺ Back to a straight helix') : null,
      p.pdb ? h('a', { class: 'btn', href: 'https://www.rcsb.org/structure/' + p.pdb, target: '_blank', rel: 'noopener' }, 'RCSB ↗') : null));
    if (p.partners) box.append(h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: p.showPartners !== false || null, onchange: e => { p.showPartners = e.target.checked; commit(); } }), 'Show the proteins from ' + p.pdb));
    if (view !== 'dna') box.append(h('div', { class: 'acts' }, h('button', { class: 'btn primary', onclick: () => setView('dna') }, '🧬 Open the DNA view')));
  }
  function dnaPanel(box) {
    $('#inspTitle').textContent = 'DNA';
    const list = cell.parts.filter(p => p.type === 'dna');
    box.append(h('p', { class: 'hint' }, 'DNA at its true size. Build it from a sequence, or take it from a PDB structure; then extend it, open a bubble or a replication fork, hide a strand, bend it, wrap it round histones or supercoil it. Tap a helix to edit it.'),
      h('div', { class: 'acts' }, h('button', { class: 'btn primary', onclick: () => addPart('dna') }, '＋ New DNA'), h('button', { class: 'btn', onclick: () => dnaPDBDialog() }, '⤓ DNA from the PDB…'), h('button', { class: 'btn', onclick: () => frame(true) }, '⌖ Reset view'), list.length ? h('button', { class: 'btn', onclick: () => openDiagram() }, '⬚ Diagram') : null));
    if (list.length) box.append(h('div', { class: 'cat' }, 'DNA in this project'), ...list.map(p => h('div', { class: 'row', onclick: () => select(p.id) }, h('span', { class: 'dot', style: { background: p.c1 || p.color } }), h('span', { class: 'nm' }, p.name), h('span', { class: 'ct' }, window.PsiDNA.clean(p.seq).length + ' bp'))));
  }
  function openDiagram() {
    if (view === 'dna' && cell.parts.some(p => p.type === 'dna' && !p.hidden)) window.CellaDiagram.open(cell, { dna: true, eye: R.eye(), target: R.cam.target.slice() });
    else window.CellaDiagram.open(cell);
  }
  function cellPanel(box) {
    if (view === 'dna') return dnaPanel(box);
    box.append(field('Name', h('input', { type: 'text', value: cell.name, onchange: e => { cell.name = e.target.value || 'Cell'; $('#name').textContent = cell.name; commit(); } })),
      h('p', { class: 'hint' }, 'Tap a part in the view or the list to change it. ＋ Add puts in organelles, cytoskeleton, or any protein from the Protein Data Bank.'),
      h('div', { class: 'acts' }, h('button', { class: 'btn', onclick: () => frame(true) }, '⌖ Reset view'), h('button', { class: 'btn', onclick: () => setView('mol') }, '⚛ Molecular view'), h('button', { class: 'btn', onclick: () => openDiagram() }, '⬚ Diagram')));
    const prots = cell.parts.filter(p => p.type === 'protein');
    if (prots.length) box.append(h('div', { class: 'cat' }, 'Proteins in this cell'), ...prots.map(p => h('div', { class: 'row', onclick: () => select(p.id) }, h('span', { class: 'dot', style: { background: p.color } }), h('span', { class: 'nm' }, p.name), h('span', { class: 'ct' }, p.pdb))));
  }
  function molPanel(box) {
    $('#inspTitle').textContent = 'Molecular view';
    const m = cell.mol, re = (k, v) => { m[k] = v; saveSoon(); showMolecules(); };
    box.append(h('p', { class: 'hint' }, 'A slice of the cell’s edge with every molecule at its true size, in the style of David Goodsell’s paintings: the membrane across the middle, the crowded cytoplasm below, outside above. Proteins are real structures from the PDB.'),
      field('Style', h('select', { onchange: e => { m.style = e.target.value; setView('mol'); } }, h('option', { value: 'goodsell', selected: m.style !== 'glossy' || null }, 'Painted (Goodsell)'), h('option', { value: 'glossy', selected: m.style === 'glossy' || null }, 'Glossy, on dark'))),
      field('Width of the slice (nm)', rangeCtrl(m.size, [30, 140, 5], (v, f) => f && re('size', v))),
      field('Crowding', rangeCtrl(m.density || 1, [0, 2, 0.05], (v, f) => f && re('density', v))),
      h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: m.lipids !== false || null, onchange: e => re('lipids', e.target.checked) }), 'Lipid bilayer'),
      h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: m.crowd !== false || null, onchange: e => re('crowd', e.target.checked) }), 'Crowded cytoplasm'),
      h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: m.cytoskeleton !== false || null, onchange: e => re('cytoskeleton', e.target.checked) }), 'Cytoskeleton'),
      h('div', { class: 'acts' }, h('button', { class: 'btn', onclick: () => re('seed', 1 + Math.floor(Math.random() * 99999)) }, '🎲 Rearrange'), h('button', { class: 'btn', onclick: () => setView('cell') }, '◍ Back to the cell')),
      h('div', { class: 'cat' }, 'Proteins (copies in this slice)'));
    for (const p of cell.parts.filter(q => q.type === 'protein')) box.append(field(p.name + ' · ' + p.pdb, rangeCtrl(p.mol, [0, 60, 1], (v, f) => { p.mol = v; if (f) { commit(); showMolecules(); } })));
  }

  // ---------- adding parts ----------
  function menu(anchor, fill) {
    document.querySelectorAll('.menu').forEach(m => m.remove());
    const m = h('div', { class: 'menu', role: 'menu' }); fill(m); document.body.append(m);
    const r = anchor.getBoundingClientRect(); m.style.left = Math.max(6, Math.min(innerWidth - m.offsetWidth - 6, r.left)) + 'px'; m.style.top = Math.min(innerHeight - m.offsetHeight - 6, r.bottom + 6) + 'px';
    setTimeout(() => { const off = e => { if (!m.contains(e.target)) { m.remove(); removeEventListener('pointerdown', off, true); } }; addEventListener('pointerdown', off, true); }, 0);
    return m;
  }
  const mi = (icon, label, sub, fn) => h('button', { type: 'button', onclick: () => { document.querySelectorAll('.menu').forEach(x => x.remove()); fn(); } }, h('span', { class: 'i' }, icon), h('span', {}, label, sub ? h('small', {}, sub) : null));
  $('#addBtn').addEventListener('click', e => menu(e.currentTarget, m => {
    const cats = {}; for (const [k, T] of Object.entries(TYPES)) (cats[T.cat] = cats[T.cat] || []).push([k, T]);
    m.append(h('h5', {}, 'Proteins'), mi('🧬', 'A protein from the PDB…', 'By ID, from a list, or by searching', () => proteinDialog()));
    for (const [cat, list] of Object.entries(cats)) { if (cat === 'Proteins') continue; m.append(h('h5', {}, cat)); for (const [k, T] of list) m.append(mi(T.icon, T.label, k === 'dna' ? 'From a sequence: extend, open, fork, bend, wrap' : null, () => addPart(k))); if (cat === 'DNA') m.append(mi('⤓', 'DNA from the PDB…', 'Nucleosome, p53, TATA box…', () => dnaPDBDialog())); }
  }));
  function addPart(type, o) {
    const T = TYPES[type];
    if (T.single && cell.parts.some(p => p.type === type)) { toast('This cell already has a ' + T.label.toLowerCase() + '.'); return; }
    const c = cell.parts.find(p => p.type === 'membrane'), p = newPart(type, Object.assign({ pos: c ? c.pos.slice() : [0, 0, 0] }, o || {}));
    if (type === 'nucleus' && c) p.size = c.size.map(v => Math.min(3.2, v * 0.33));
    if (type === 'dna') { p.dpos = [0, -8 * cell.parts.filter(q => q.type === 'dna').length, 0]; if (view === 'dna') p.inCell = p.inCell === true; }
    if (type === 'membrane' || type === 'wall') cell.parts.unshift(p); else cell.parts.push(p);
    commit(); select(p.id);
    if (type === 'dna') { if (view !== 'dna') setView('dna'); else frame(true); }
    if (type === 'protein') loadProtein(p);
  }
  const FAMOUS = [['4PYP', 'GLUT1 (glucose transporter)', 'membrane', '#58c4dd'], ['4M1M', 'P-glycoprotein (efflux pump, ABCB1)', 'membrane', '#fc6255'], ['3GD8', 'Aquaporin-4 (water channel)', 'membrane', '#5cd0b3'], ['1J4N', 'Aquaporin-1 (water channel)', 'membrane', '#5cd0b3'],
    ['4P79', 'Claudin-15 (tight-junction protein)', 'junction', '#ef476f'], ['1CX8', 'Transferrin receptor', 'membrane', '#9a72ac'], ['2RH1', 'β2-adrenergic receptor (GPCR)', 'membrane', '#f0ac5f'], ['1BL8', 'KcsA potassium channel', 'membrane', '#f7d96f'], ['2OMF', 'OmpF porin (bacterial)', 'membrane', '#f0ac5f'],
    ['4HHB', 'Haemoglobin', 'cytoplasm', '#e76f51'], ['1GFL', 'Green fluorescent protein', 'cytoplasm', '#83c167'], ['8RUC', 'Rubisco', 'cytoplasm', '#83c167'], ['1UBQ', 'Ubiquitin', 'cytoplasm', '#c77dff'], ['1MBN', 'Myoglobin', 'cytoplasm', '#e76f51'], ['4INS', 'Insulin', 'outside', '#f4c95d'], ['1AOI', 'Nucleosome (DNA on histones)', 'nucleus', '#9b7fd4']];
  function proteinDialog(existing) {
    const d = h('dialog', { style: { width: 'min(560px,95vw)' } }), idIn = h('input', { type: 'text', placeholder: 'e.g. 4PYP', maxlength: 4, style: { width: '110px', textTransform: 'uppercase' } }), q = h('input', { type: 'text', placeholder: 'Search the PDB, e.g. sodium potassium pump', style: { flex: 1 } });
    const where = h('select', {}, ...TYPES.protein.fields.find(f => f[0] === 'where')[3].map(([v, l]) => h('option', { value: v }, l)));
    const results = h('div', { style: { maxHeight: '42vh', overflow: 'auto', marginTop: '8px' } });
    const choose = async (id, title, w, col) => {
      d.close(); id = id.toUpperCase();
      if (existing) { existing.pdb = id; existing.title = title || id; existing.name = (title || id).replace(/\s*\(.*$/, ''); if (w) existing.where = w; commit(); loadProtein(existing); renderInsp(); }
      else addPart('protein', { pdb: id, title: title || id, name: (title || id).replace(/\s*\(.*$/, ''), where: w || where.value, color: col || COLS[8 + cell.parts.filter(p => p.type === 'protein').length % 6] });
    };
    const list = (rows) => { results.textContent = ''; for (const [id, title, w, col] of rows) results.append(h('div', { class: 'row', onclick: () => choose(id, title, w, col) }, h('span', { class: 'dot', style: { background: col || '#888' } }), h('span', { class: 'nm' }, title), h('span', { class: 'ct' }, id))); };
    list(FAMOUS);
    const search = async () => {
      const t = q.value.trim(); if (!t) return list(FAMOUS); results.textContent = 'Searching…';
      try {
        const r = await fetch('https://search.rcsb.org/rcsbsearch/v2/query', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ query: { type: 'terminal', service: 'full_text', parameters: { value: t } }, return_type: 'entry', request_options: { paginate: { start: 0, rows: 20 } } }) });
        const ids = r.ok ? ((await r.json()).result_set || []).map(x => x.identifier) : []; if (!ids.length) { results.textContent = 'Nothing found.'; return; }
        let titles = {}; try { const g = await fetch('https://data.rcsb.org/graphql', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ query: '{entries(entry_ids:' + JSON.stringify(ids) + '){rcsb_id struct{title}}}' }) }); if (g.ok) for (const e of ((await g.json()).data || {}).entries || []) titles[e.rcsb_id] = e.struct && e.struct.title; } catch (e) { }
        list(ids.map(id => [id, (titles[id] || id).slice(0, 90), where.value, null]));
      } catch (e) { results.textContent = navigator.onLine ? 'Couldn’t reach the PDB search.' : 'Searching needs the internet.'; }
    };
    q.addEventListener('keydown', e => { if (e.key === 'Enter') search(); });
    d.append(h('div', { class: 'dlg' }, h('h2', {}, existing ? 'Change the protein' : 'Add a protein from the PDB'),
      h('div', { style: { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' } }, idIn, h('span', {}, 'in'), where, h('button', { class: 'btn primary', onclick: () => { const id = idIn.value.trim(); if (!/^[0-9][a-z0-9]{3}$/i.test(id)) return toast('A PDB ID is four characters, like 4PYP'); choose(id, null, where.value); } }, 'Add')),
      h('div', { style: { display: 'flex', gap: '8px', marginTop: '10px' } }, q, h('button', { class: 'btn', onclick: search }, '🔎')), results,
      h('div', { class: 'acts' }, h('button', { class: 'btn', onclick: () => d.close() }, 'Cancel'))));
    d.addEventListener('close', () => setTimeout(() => d.remove(), 50)); document.body.append(d); d.showModal(); setTimeout(() => idIn.focus(), 50);
  }
  async function loadProtein(p) {
    try { const info = await window.CellaMol.load(p.pdb); if (!p.title || p.title === p.pdb) p.title = info.title || p.pdb; shapeVer++; rebuild(); if (sel === p.id) renderInsp(true); }
    catch (e) { toast(p.pdb + ': ' + (e.message || e), 5000); }
  }

  // ---------- your cells ----------
  const idb = window.CellaMol.idb;
  async function saveNow() {
    if (!cell) return; cell.updated = Date.now();
    try { if (view === 'cell') { R.render(); cell.thumb = thumb(); } } catch (e) { }
    await idb('cells', 'readwrite', s => s.put(clone(cell))).catch(e => toast('Couldn’t save: ' + e.message));
  }
  let saveT = 0; const saveSoon = () => { clearTimeout(saveT); saveT = setTimeout(saveNow, 700); };
  function thumb() { const c = document.createElement('canvas'), W = 320, H = 240; c.width = W; c.height = H; const x = c.getContext('2d'), s = $('#gl'), k = Math.max(W / s.width, H / s.height); x.drawImage(s, (W - s.width * k) / 2, (H - s.height * k) / 2, s.width * k, s.height * k); return c.toDataURL('image/jpeg', 0.7); }
  function commit() { hist.push(JSON.stringify(clone(cell.parts))); if (hist.length > 60) hist.shift(); fut.length = 0; rebuild(); renderOutline(); saveSoon(); undoState(); }
  function undoState() { $('#undoBtn').disabled = hist.length < 2; $('#redoBtn').disabled = !fut.length; }
  $('#undoBtn').addEventListener('click', () => { if (hist.length < 2) return; fut.push(hist.pop()); cell.parts = JSON.parse(hist[hist.length - 1]); built.clear(); R.items = []; rebuild(); renderOutline(); renderInsp(); saveSoon(); undoState(); });
  $('#redoBtn').addEventListener('click', () => { if (!fut.length) return; const s = fut.pop(); hist.push(s); cell.parts = JSON.parse(s); built.clear(); rebuild(); renderOutline(); renderInsp(); saveSoon(); undoState(); });
  async function openCell(c) {
    if (cell) await saveNow();
    for (const [, b] of built) for (const it of b.items) R.dispose(it); built.clear(); if (molItems) { for (const it of molItems) R.dispose(it); molItems = null; }
    cell = c; cell.mol = Object.assign({ size: 70, density: 1, lipids: true, crowd: true, cytoskeleton: true, seed: 1, style: 'goodsell' }, cell.mol || {});
    sel = null; hist.length = 0; fut.length = 0; hist.push(JSON.stringify(clone(cell.parts)));
    $('#name').textContent = cell.name; document.title = cell.name + ' · Cella';
    history.replaceState(null, '', 'cella.html?proj=' + encodeURIComponent(cell.id));
    setView(cell.view || 'cell'); renderOutline(); undoState(); frame(cell.view === 'dna');
    for (const p of cell.parts.filter(q => q.type === 'protein')) loadProtein(p);
  }
  $('#cellsBtn').addEventListener('click', () => cellsDialog());
  async function cellsDialog() {
    const all = ((await idb('cells', 'readonly', s => s.getAll()).catch(() => [])) || []).sort((a, b) => b.updated - a.updated);
    const d = h('dialog', { style: { width: 'min(760px,95vw)' } });
    d.append(h('div', { class: 'dlg' }, h('h2', {}, 'Start a new cell'),
      h('div', { class: 'tpl' }, ...Object.entries(TEMPLATES).map(([k, T]) => h('button', { onclick: async () => { d.close(); const c = newCell(k); await openCell(c); await saveNow(); toast('New ' + T.label.toLowerCase() + '. Change anything, or add parts.'); } }, h('span', {}, T.icon), T.label))),
      all.length ? h('h2', { style: { marginTop: '18px' } }, 'Your cells') : null,
      all.length ? h('div', { class: 'mine' }, ...all.map(c => h('div', { class: 'card', onclick: () => { d.close(); openCell(c); } }, c.thumb ? h('img', { src: c.thumb, alt: '' }) : h('img', { alt: '' }), h('div', {}, c.name)))) : null,
      h('div', { class: 'acts' },
        h('button', { class: 'btn', onclick: () => { d.close(); const n = prompt('Rename this cell', cell.name); if (n) { cell.name = n; $('#name').textContent = n; saveNow(); } } }, '✎ Rename'),
        h('button', { class: 'btn', onclick: async () => { d.close(); const c = Object.assign(clone(cell), { id: uid(), name: cell.name + ' copy' }); await openCell(c); await saveNow(); toast('Duplicated'); } }, '⧉ Duplicate'),
        h('button', { class: 'btn', onclick: async () => { if (!confirm('Delete “' + cell.name + '”?')) return; d.close(); await idb('cells', 'readwrite', s => s.delete(cell.id)); const rest = all.filter(c => c.id !== cell.id); cell = null; openCell(rest[0] || newCell('animal')); } }, '🗑 Delete this cell'),
        h('button', { class: 'btn primary', onclick: () => d.close() }, 'Done'))));
    d.addEventListener('close', () => setTimeout(() => d.remove(), 50)); document.body.append(d); d.showModal();
  }

  // ---------- top bar ----------
  $('#vCell').addEventListener('click', () => setView('cell'));
  $('#vMol').addEventListener('click', () => setView('mol'));
  $('#vDna').addEventListener('click', () => setView('dna'));
  $('#cutBtn').addEventListener('click', () => { cut.on = !cut.on; applyCut(); });
  $('#cutPos').addEventListener('input', e => { cut.pos = +e.target.value; applyCut(); });
  $('#cutAxis').addEventListener('change', e => { cut.axis = e.target.value; applyCut(); });
  $('#labBtn').addEventListener('click', () => { labelsOn = !labelsOn; $('#labBtn').classList.toggle('on', labelsOn); dirty = true; });
  $('#diagBtn').addEventListener('click', () => openDiagram());
  $('#leftClose').addEventListener('click', () => { $('#left').classList.add('hide'); $('#leftOpen').style.display = ''; dirty = true; });
  $('#leftOpen').addEventListener('click', () => { $('#left').classList.remove('hide'); $('#leftOpen').style.display = 'none'; dirty = true; });
  $('#rightClose').addEventListener('click', () => { $('#right').classList.add('hide'); dirty = true; });
  addEventListener('resize', () => { dirty = true; });
  new ResizeObserver(() => { dirty = true; }).observe($('#stage'));
  function busy(m) { $('#busy').classList.toggle('on', !!m); if (m) $('#busyMsg').textContent = m; }
  addEventListener('keydown', e => {
    if (e.target.closest('input,textarea,select')) return;
    if ((e.metaKey || e.ctrlKey) && e.key === 'z') { e.preventDefault(); $(e.shiftKey ? '#redoBtn' : '#undoBtn').click(); }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && sel) { const p = cell.parts.find(q => q.id === sel); if (p) { cell.parts.splice(cell.parts.indexOf(p), 1); sel = null; commit(); renderInsp(); } }
  });

  // ---------- Psi Phi ----------
  async function snapshot3D(w = 1600, h0 = 1000) { R.render(); const c = document.createElement('canvas'); c.width = w; c.height = h0; const x = c.getContext('2d'), s = $('#gl'), k = Math.max(w / s.width, h0 / s.height); x.fillStyle = '#000'; x.fillRect(0, 0, w, h0); x.drawImage(s, (w - s.width * k) / 2, (h0 - s.height * k) / 2, s.width * k, s.height * k); return new Promise(r => c.toBlob(r, 'image/png')); }
  if (window.PsiHub && !PsiHub.EMBED) {
    PsiHub.mountHome($('#top'), $('#top').firstElementChild);
    const dnaOut = () => cell.parts.filter(p => p.type === 'dna' && !p.hidden).map(p => { const q = clone(p); for (const k of ['id', 'type', 'name', 'color', 'pos', 'rot', 'size', 'seed', 'label', 'hidden', 'dpos', 'inCell', 'show', 'anchors', 'count']) delete q[k]; q.title = p.name; return { name: p.name, props: q }; });
    PsiHub.mountSend($('#top'), () => [
      ...(cell.parts.some(p => p.type === 'dna' && !p.hidden) ? [{ to: 'studio', label: 'This DNA in 3D, to animate (untwist, separate, copy, bend…)', make: () => ({ kind: 'dna', items: dnaOut(), name: cell.name }) }] : []),
      { to: 'studio', label: 'A labelled diagram of this cell (editable)', make: () => ({ kind: 'scene', scene: window.CellaDiagram.studioScene(cell, window.CellaDiagram.defaults(cell)), name: cell.name + ' diagram' }) },
      { to: 'studio', label: 'A picture of the 3D view', make: async () => ({ kind: 'image', blob: await snapshot3D(), name: cell.name }) },
      { to: 'notes', label: 'The labelled diagram, as a picture', make: async () => ({ kind: 'image', blob: await window.CellaDiagram.png(cell, window.CellaDiagram.defaults(cell)), name: cell.name + ' diagram' }) },
      { to: 'logos', label: 'The labelled diagram, as a picture', make: async () => ({ kind: 'image', blob: await window.CellaDiagram.png(cell, window.CellaDiagram.defaults(cell)), name: cell.name + ' diagram' }) },
      { to: 'tabula', label: 'A picture of the 3D view, to paint over', make: async () => ({ kind: 'image', blob: await snapshot3D(), name: cell.name }) }
    ]);
    window.PsiHubBeforeLeave = () => saveNow();
  }
  addEventListener('pagehide', () => { saveNow(); });

  // ---------- start ----------
  (async () => {
    const QS = new URLSearchParams(location.search);
    let c = null; const id = QS.get('proj');
    if (id) c = await idb('cells', 'readonly', s => s.get(id)).catch(() => null);
    if (!c && QS.get('new')) c = newCell(QS.get('new'));
    if (!c && !QS.get('new')) { const all = ((await idb('cells', 'readonly', s => s.getAll()).catch(() => [])) || []).sort((a, b) => b.updated - a.updated); c = all[0]; if (!c) { c = newCell('animal'); } }
    await openCell(c); saveSoon();
    requestAnimationFrame(loop);
    if (!id && !QS.get('new') && !(window.PsiHub && PsiHub.reopen && PsiHub.reopen())) {
      // a fresh start shows your cells and the templates
      const all = (await idb('cells', 'readonly', s => s.count()).catch(() => 0)); if (all > 1) cellsDialog();
    }
  })();
  window.Cella = { get cell() { return cell; }, R, setView, select, rebuild, commit, frame, cut, showMolecules, addPart, openCell, newCell };
})();
