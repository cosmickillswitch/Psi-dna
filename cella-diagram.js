/* Cella diagrams: a flat, labelled, textbook-style cross-section of the cell, drawn from its parts.
   The same drawing goes out as SVG, PNG, or a Psi Phi Studio project made of editable Drawing and Text objects. */
(() => {
  'use strict';
  const { rng, M } = window.CellaGL, { TYPES, SHAPES } = window.CellaParts;
  const TAU = Math.PI * 2;
  const rot2 = ([x, y], a) => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)];
  const sub2 = (a, b) => [a[0] - b[0], a[1] - b[1]];
  const add2 = (a, b) => [a[0] + b[0], a[1] + b[1]], scl2 = (a, k) => [a[0] * k, a[1] * k];
  const D2R = Math.PI / 180;
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  function mix(hex, k, to = '#ffffff') { const a = parseInt(hex.slice(1), 16), b = parseInt(to.slice(1), 16); const c = [16, 8, 0].map(s => Math.round(((a >> s) & 255) * (1 - k) + ((b >> s) & 255) * k)); return '#' + c.map(v => v.toString(16).padStart(2, '0')).join(''); }
  const okHex = c => /^#[0-9a-f]{6}$/i.test(c) ? c : '#888888';

  // ---------- the cell's outline in the front view ----------
  function outlineOf(c, grow = 0, n = 200) {
    const sh = SHAPES[c.shape] || SHAPES.round, a = c.size[0] + grow, b = c.size[1] + grow, rz = (c.rot ? c.rot[2] : 0) * D2R, r = rng((c.seed || 1) + 7), ph = [r() * TAU, r() * TAU, r() * TAU];
    const pts = [];
    for (let i = 0; i < n; i++) {
      const t = i / n * TAU, ct = Math.cos(t), st = Math.sin(t); let x, y;
      if (sh.rod) { const R = b, L = Math.max(0, a - R); if (Math.abs(ct) * a > L) { const sx = Math.sign(ct), u = Math.atan2(st * b, (ct * a - sx * L) || 1e-6); x = sx * L + R * Math.cos(u); y = R * Math.sin(u); x = Math.sign(ct) * Math.max(L, Math.abs(x)); } else { x = ct * a; y = Math.sign(st) * R; } }
      else if (sh.biconcave) { x = a * ct; y = b * Math.sign(st) * Math.max(0.04, window.CellaParts.BIC(Math.abs(ct))); }
      else if (sh.spindle) { x = a * ct; y = b * st * (1 - 0.55 * ct * ct); }
      else { const e = sh.e1; x = a * Math.sign(ct) * Math.pow(Math.abs(ct), e); y = b * Math.sign(st) * Math.pow(Math.abs(st), e); }
      const wob = grow ? 1 : 1 + (c.ruffle || 0) * 0.6 * (Math.sin(t * 5 + ph[0]) * 0.5 + Math.sin(t * 9 + ph[1]) * 0.3 + Math.sin(t * 14 + ph[2]) * 0.2);
      pts.push(add2(rot2([x * wob, y * wob], rz), c.pos));
    }
    return pts;
  }
  function inPoly(p, poly) { let inside = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, yi] = poly[i], [xj, yj] = poly[j]; if ((yi > p[1]) !== (yj > p[1]) && p[0] < (xj - xi) * (p[1] - yi) / (yj - yi) + xi) inside = !inside; } return inside; }
  function shrink(poly, c, k) { return poly.map(q => add2(c, scl2([q[0] - c[0], q[1] - c[1]], k))); }
  function ellipse(c, rx, ry, a = 0, n = 64) { const pts = []; for (let i = 0; i < n; i++) { const t = i / n * TAU; pts.push(add2(c, rot2([rx * Math.cos(t), ry * Math.sin(t)], a))); } return pts; }
  function normalAt(poly, i) { const a = poly[(i - 1 + poly.length) % poly.length], b = poly[(i + 1) % poly.length], t = [b[0] - a[0], b[1] - a[1]], l = Math.hypot(...t) || 1; return [t[1] / l, -t[0] / l]; } // outward for anticlockwise outlines
  function smooth(pts, closed, k = 3) { let p = pts; for (let it = 0; it < k; it++) { const q = []; const n = p.length; for (let i = 0; i < (closed ? n : n - 1); i++) { const a = p[i], b = p[(i + 1) % n]; q.push(add2(scl2(a, 0.75), scl2(b, 0.25)), add2(scl2(a, 0.25), scl2(b, 0.75))); } if (!closed) { q.unshift(p[0]); q.push(p[n - 1]); } p = q; } return p; }

  // ---------- the drawing, in micrometres (y up) ----------
  // prims: { pts, closed, stroke, sw, fill, fo, dash } ; dots: { c, r, fill, stroke, sw } ; marks: labels' anchors
  function draw(cell, opt) {
    const parts = cell.parts.filter(p => !p.hidden), line = opt.style === 'line', layers = [], marks = [];
    const L = (part, sub) => { const g = { id: part ? part.id : sub, name: part ? part.name : sub, items: [] }; layers.push(g); return g; };
    const P = (g, pts, o) => g.items.push(Object.assign({ pts, closed: true, stroke: '#333333', sw: 1.4, fill: '', fo: 0 }, o));
    const C = (g, c, r, o) => g.items.push(Object.assign({ c, r, stroke: '', sw: 0, fill: '#333333' }, o));
    const ink = (col, k = 0.35) => line ? '#222222' : mix(okHex(col), k, '#000000');
    const paint = (col, k = 0.45) => line ? '#ffffff' : mix(okHex(col), k);
    const mark = (part, at, name) => { if (part && !opt.labels[part.id]) return; if (!part && !opt.sub) return; if (!part && marks.some(m => m.name === name)) return; marks.push({ id: part ? part.id : name, name: name || part.name, at }); };
    const cell0 = parts.find(p => p.type === 'membrane');
    const cpos = cell0 ? [cell0.pos[0], cell0.pos[1]] : [0, 0];
    const out = cell0 ? outlineOf(cell0) : ellipse([0, 0], 8, 6);
    const inner = shrink(out, cpos, 0.93);
    const nucs = parts.filter(p => p.type === 'nucleus').map(n => ({ p: n, c: [n.pos[0], n.pos[1]], rx: n.size[0], ry: n.size[1], a: (n.rot ? n.rot[2] : 0) * D2R }));
    const inNuc = (q, pad = 0) => nucs.some(n => { const d = rot2([q[0] - n.c[0], q[1] - n.c[1]], -n.a); return (d[0] / (n.rx + pad)) ** 2 + (d[1] / (n.ry + pad)) ** 2 < 1; });
    const taken = []; // [centre, radius] already drawn, so things don't pile up in the flat view
    const free = (q, r) => inPoly(q, inner) && !inNuc(q, r * 0.6 + 0.15) && !taken.some(([o, rr]) => Math.hypot(q[0] - o[0], q[1] - o[1]) < (rr + r) * 0.85);
    const R = rng((opt.seed || 1) * 977 + 3);
    const spot = (r, tries = 80) => { const bb = bbox(inner); for (let i = 0; i < tries; i++) { const q = [bb[0] + R() * (bb[2] - bb[0]), bb[1] + R() * (bb[3] - bb[1])]; if (free(q, r)) return q; } return null; };
    // where to put n things of radius r: their 3D spots seen from the front, then fresh ones if those overlap
    const places = (p, r, n) => {
      const got = [];
      for (const [q] of p._inst || []) { if (got.length >= n) break; const w = [q[0], q[1]]; if (free(w, r)) { got.push(w); taken.push([w, r]); } }
      while (got.length < n) { const w = spot(r); if (!w) break; got.push(w); taken.push([w, r]); }
      return got;
    };
    const side = q => q[0] < cpos[0] ? -1 : 1;
    const nearEdge = list => list.slice().sort((a, b) => Math.abs(b[0] - cpos[0]) - Math.abs(a[0] - cpos[0]))[0];
    const ext = cell0 ? Math.max(cell0.size[0], cell0.size[1]) : 8;
    const by = t => parts.filter(p => p.type === t);

    // outside first: wall, flagella, pili
    for (const p of by('wall')) { const g = L(p), o = outlineOf(cell0 || { pos: [0, 0, 0], size: [8, 6, 6], shape: 'round' }, p.gap + 0.12); P(g, o, { stroke: ink(p.color, 0.3), sw: 7, fill: line ? '' : paint(p.color, 0.6), fo: line ? 0 : 1 }); P(g, shrink(o, cpos, 0.985), { stroke: line ? '#222' : mix(okHex(p.color), 0.25, '#000'), sw: 1, fill: '', fo: 0 }); mark(p, o[Math.round(o.length * 0.1)]); }
    for (const p of by('flagellum')) { const g = L(p), fl = Math.min(p.length, Math.max(2, ext * 1.4)); let first; for (let i = 0; i < p.count; i++) { const k = Math.floor((((i % 2 ? 0.5 : 0) + (i < 2 ? 0 : (R() - 0.5) * 0.22)) % 1 + 1) % 1 * out.length) % out.length, q = out[k], nn = normalAt(out, k), t = [-nn[1], nn[0]], pts = []; for (let s = 0; s <= 90; s++) { const u = s / 90, w = Math.sin(u * TAU * 3.5) * 0.25 * Math.min(1, u * 5); pts.push(add2(add2(q, scl2(nn, u * fl)), scl2(t, w))); } P(g, pts, { closed: false, stroke: ink(p.color), sw: 2.2 }); first = first || pts[60]; } if (first) mark(p, first); }
    for (const p of by('pili')) { const g = L(p); let first; for (let i = 0; i < p.count; i++) { const k = Math.floor(R() * out.length), q = out[k], nn = normalAt(out, k), e = add2(q, scl2(nn, p.length * (0.6 + R() * 0.4))); P(g, [q, e], { closed: false, stroke: ink(p.color), sw: 1.1 }); if (!first || Math.abs(e[1] - cpos[1]) > Math.abs(first[1] - cpos[1])) first = e; } if (first) mark(p, first); }
    // the cytoplasm
    if (cell0) { const g = L(null, 'Cytoplasm'); P(g, out, { stroke: '', sw: 0, fill: line ? '#ffffff' : mix(okHex(cell0.color), 0.86), fo: 1 }); if (opt.sub) { const q = spot(0.4); if (q) mark(null, q, 'Cytoplasm'); } }
    // big things that others sit around
    for (const p of by('vacuole')) { const g = L(p), c = [p.pos[0], p.pos[1]], o = smooth(ellipse(c, p.size[0], p.size[1], (p.rot ? p.rot[2] : 0) * D2R, 24).map((q, i) => add2(q, scl2([q[0] - c[0], q[1] - c[1]], 0.05 * Math.sin(i * 1.7 + (p.seed || 1))))), true, 2); P(g, o, { stroke: ink(p.color, 0.45), sw: 1.6, fill: paint(p.color, 0.55), fo: 1 }); taken.push([c, Math.min(p.size[0], p.size[1]) * 0.95]); mark(p, add2(c, [p.size[0] * 0.35 * side(c), p.size[1] * 0.2])); if (opt.sub) mark(null, o[Math.round(o.length * 0.2)], 'Tonoplast'); }
    for (const n of nucs) taken.push([n.c, Math.max(n.rx, n.ry)]);
    for (const p of by('rer')) {
      const g = L(p), n = nucs[0], c = n ? n.c : cpos, R0 = n ? Math.max(n.rx, n.ry) : 2.5, dir = Math.atan2(p.pos[1] - c[1], p.pos[0] - c[0]) || 0.2, A = p.spread * D2R / 2;
      let at = null;
      for (let k = 0; k < p.sheets; k++) {
        const r = R0 + 0.5 + k * 0.42, a = A * (1 - k * 0.06), pts = [];
        for (let i = 0; i <= 40; i++) { const t = dir - a + 2 * a * i / 40, wob = 1 + 0.025 * Math.sin(i * 0.9 + k * 2); pts.push(add2(c, [Math.cos(t) * r * wob, Math.sin(t) * r * wob])); }
        const back = pts.slice().reverse().map(q => add2(c, scl2([q[0] - c[0], q[1] - c[1]], (r + 0.13) / r)));
        P(g, [...pts, ...back], { stroke: ink(p.color, 0.4), sw: 1.3, fill: paint(p.color, 0.35), fo: 1 });
        if (p.ribosomes) for (let i = 0; i < pts.length; i += 2) { const q = pts[i], o = scl2([q[0] - c[0], q[1] - c[1]], 1 / r); C(g, add2(q, scl2(o, -0.06)), 0.055, { fill: line ? '#222' : '#3d3a52' }); C(g, add2(back[back.length - 1 - i], scl2(o, 0.06)), 0.055, { fill: line ? '#222' : '#3d3a52' }); }
        if (k === Math.floor(p.sheets / 2)) at = pts[20];
      }
      taken.push([add2(c, [Math.cos(dir) * (R0 + 0.5 + p.sheets * 0.21), Math.sin(dir) * (R0 + 0.5 + p.sheets * 0.21)]), p.sheets * 0.25 + 0.4]);
      if (at) mark(p, at);
      if (p.ribosomes && opt.sub && !by('ribosomes').length) mark(null, at, 'Ribosomes');
    }
    for (const p of by('ser')) {
      const g = L(p), c = [p.pos[0], p.pos[1]], r = rng(p.seed || 9); let at = c;
      for (let i = 0; i < Math.min(p.tubes, 14); i++) { const pts = []; let q = [r() * 2 - 1, r() * 2 - 1]; for (let k = 0; k < 6; k++) { pts.push(add2(c, [q[0] * p.size[0] * 0.8, q[1] * p.size[1] * 0.8])); q = q.map(v => Math.max(-1, Math.min(1, v + (r() * 2 - 1) * 0.7))); } const s = smooth(pts, false, 3); P(g, s, { closed: false, stroke: ink(p.color, 0.4), sw: 5.5, linecap: 'round' }); P(g, s, { closed: false, stroke: paint(p.color, 0.3), sw: 3.2, linecap: 'round' }); if (i === 0) at = s[Math.floor(s.length / 2)]; }
      taken.push([c, Math.max(p.size[0], p.size[1]) * 0.7]); mark(p, at);
    }
    for (const p of by('golgi')) {
      const g = L(p), c = [p.pos[0], p.pos[1]], a = (p.rot ? p.rot[2] : 0) * D2R, Rr = p.width * 1.3;
      for (let k = 0; k < p.stacks; k++) {
        const w = p.width * (1 - Math.abs(k - (p.stacks - 1) / 2) * 0.12) / 2, top = [], bot = [];
        for (let i = 0; i <= 24; i++) { const x = -w + 2 * w * i / 24, y = -Rr + Math.sqrt(Math.max(0, Rr * Rr - x * x)) + k * 0.24 - p.stacks * 0.12; top.push(add2(c, rot2([x, y + 0.055], a))); bot.push(add2(c, rot2([x, y - 0.055], a))); }
        P(g, [...top, ...bot.reverse()], { stroke: ink(p.color, 0.45), sw: 1.2, fill: paint(p.color, 0.25), fo: 1 });
      }
      const r = rng(p.seed || 4);
      for (let i = 0; i < p.vesicles; i++) { const s = r() < 0.5 ? -1 : 1, q = add2(c, rot2([s * (p.width * 0.55 + r() * 0.35), (r() - 0.5) * p.stacks * 0.3], a)); C(g, q, 0.1, { fill: paint(p.color, 0.15), stroke: ink(p.color, 0.45), sw: 1 }); }
      taken.push([c, p.width * 0.6]); mark(p, c);
    }
    for (const p of by('mito')) {
      const g = L(p), r = p.radius, hl = Math.max(r, p.length / 2), spots = places(p, hl * 0.8, Math.min(p.count, 18)), rr = rng(p.seed || 11);
      for (const q of spots) {
        const a = rr() * Math.PI, o = [], inn = [];
        for (let i = 0; i < 40; i++) { const t = i / 40 * TAU, ct = Math.cos(t), st = Math.sin(t), x = (hl - r) * Math.sign(ct) + r * ct, y = r * st; o.push(add2(q, rot2([x, y], a))); inn.push(add2(q, rot2([x * 0.86, y * 0.8], a))); }
        P(g, o, { stroke: ink(p.color, 0.45), sw: 1.4, fill: paint(p.color, 0.35), fo: 1 });
        P(g, inn, { stroke: ink(p.color, 0.45), sw: 0.9, fill: paint(p.color, 0.6), fo: 1 });
        const cr = []; const nC = Math.max(3, Math.round(p.length / 0.3)); for (let k = 1; k < nC; k++) { const x = -hl * 0.8 + 1.6 * hl * k / nC, top = k % 2 ? 1 : -1, yy = r * 0.78 * top; cr.push(add2(q, rot2([x, yy], a)), add2(q, rot2([x + 0.02, -yy * 0.15], a)), add2(q, rot2([x + 0.08, yy], a))); }
        for (let k = 0; k + 2 < cr.length; k += 3) P(g, [cr[k], cr[k + 1], cr[k + 2]], { closed: false, stroke: ink(p.color, 0.5), sw: 1 });
      }
      if (spots.length) { mark(p, nearEdge(spots)); if (opt.sub) { const s = spots[0]; mark(null, s, 'Cristae'); } }
    }
    for (const p of by('chloroplast')) {
      const g = L(p), Lh = p.length / 2, spots = places(p, Lh * 0.75, Math.min(p.count, 16)), rr = rng(p.seed || 12);
      for (const q of spots) { const a = rr() * Math.PI; P(g, ellipse(q, Lh, Lh * 0.45, a, 40), { stroke: ink(p.color, 0.45), sw: 1.4, fill: paint(p.color, 0.3), fo: 1 }); for (let k = 0; k < 5; k++) { const x = (k / 4 - 0.5) * Lh * 1.2; for (let s = -2; s <= 2; s++) P(g, [add2(q, rot2([x - 0.13, s * 0.07], a)), add2(q, rot2([x + 0.13, s * 0.07], a))], { closed: false, stroke: line ? '#222' : '#2f6b45', sw: 1.6 }); } }
      if (spots.length) { mark(p, nearEdge(spots)); if (opt.sub) mark(null, add2(spots[0], [0.13 - p.length * 0.15, 0]), 'Granum (thylakoids)'); }
    }
    for (const [t, inner] of [['lysosome', '#a63d2a'], ['peroxisome', '#5c8a3e'], ['vesicle', null], ['plasmid', null]]) for (const p of by(t)) {
      const g = L(p), r = Math.max(p.radius, t === 'vesicle' ? 0.12 : 0.15), n = Math.min(p.count, t === 'vesicle' ? 30 : 14);
      let spots;
      if (p.where === 'membrane') { spots = []; for (let i = 0; i < n; i++) { const k = Math.floor(R() * out.length); const q = add2(out[k], scl2(normalAt(out, k), -r * 2.2)); spots.push(q); taken.push([q, r]); } }
      else spots = places(p, r, n);
      for (const q of spots) {
        if (t === 'plasmid') { P(g, ellipse(q, r, r, 0, 24), { stroke: ink(p.color, 0.3), sw: 2, fill: '', fo: 0 }); continue; }
        C(g, q, r, { fill: paint(p.color, 0.35), stroke: ink(p.color, 0.45), sw: 1.2 });
        if (inner) { const rr = rng(Math.round(q[0] * 100 + q[1] * 7)); for (let k = 0; k < 5; k++) { const a = rr() * TAU, d = rr() * r * 0.55; C(g, add2(q, [Math.cos(a) * d, Math.sin(a) * d]), r * 0.13, { fill: line ? '#222' : inner }); } }
      }
      if (spots.length) mark(p, nearEdge(spots));
    }
    for (const p of by('nucleoid')) { const g = L(p), r = rng(p.seed || 14), pts = []; let q = [0, 0]; for (let i = 0; i < Math.min(p.loops, 90); i++) { q = q.map(v => Math.max(-1, Math.min(1, v + (r() * 2 - 1) * 0.55))); pts.push(add2([p.pos[0], p.pos[1]], [q[0] * p.size[0], q[1] * p.size[1]])); } const s = smooth(pts, false, 3); P(g, s, { closed: false, stroke: ink(p.color, 0.15), sw: 1.3 }); mark(p, s[Math.floor(s.length * 0.3)]); }
    // ribosomes and the cytoskeleton
    for (const p of by('ribosomes')) { const g = L(p), n = Math.min(320, Math.round(p.count / 4)), bb = bbox(inner); let first; for (let i = 0, tries = 0; i < n && tries < n * 20; tries++) { const q = [bb[0] + R() * (bb[2] - bb[0]), bb[1] + R() * (bb[3] - bb[1])]; if (!inPoly(q, inner) || inNuc(q, 0.1) || taken.some(([o, rr]) => Math.hypot(q[0] - o[0], q[1] - o[1]) < rr)) continue; C(g, q, Math.max(0.05, p.radius), { fill: line ? '#222' : okHex(p.color) }); i++; if (!first || Math.abs(q[0] - cpos[0]) > Math.abs(first[0] - cpos[0])) first = q; } if (first) mark(p, first); }
    for (const p of by('centrosome')) { const g = L(p), c = [p.pos[0], p.pos[1]]; P(g, [add2(c, [-0.1, -0.24]), add2(c, [0.1, -0.24]), add2(c, [0.1, 0.24]), add2(c, [-0.1, 0.24])], { stroke: ink(p.color, 0.4), sw: 1.2, fill: paint(p.color, 0.2), fo: 1 }); P(g, [add2(c, [0.0, 0.05]), add2(c, [0.48, 0.05]), add2(c, [0.48, 0.25]), add2(c, [0, 0.25])], { stroke: ink(p.color, 0.4), sw: 1.2, fill: paint(p.color, 0.2), fo: 1 }); mark(p, c); }
    for (const p of by('microtubules')) {
      const g = L(p), cs = parts.find(q => q.type === 'centrosome'), o = p.from === 'centrosome' && cs ? [cs.pos[0], cs.pos[1]] : [p.pos[0], p.pos[1]], r = rng(p.seed || 6); let at = null;
      for (let i = 0; i < Math.min(p.count, 36); i++) { let a = r() * TAU, q = o; const pts = [o]; for (let k = 0; k < 60; k++) { const nq = add2(q, [Math.cos(a) * 0.3, Math.sin(a) * 0.3]); if (!inPoly(nq, inner)) break; if (inNuc(nq, 0.15)) { a += (r() < 0.5 ? 1 : -1) * 0.5; continue; } q = nq; pts.push(q); a += (r() - 0.5) * 0.15; } if (pts.length > 3) { const s = smooth(pts, false, 2); P(g, s, { closed: false, stroke: line ? '#555' : okHex(p.color), sw: 1.1 }); if (!at && pts.length > 8) at = s[Math.floor(s.length * 0.7)]; } }
      if (at) mark(p, at);
    }
    for (const p of by('myofibril')) {
      const g = L(p), drawn = [], sarc = p._sarc || p.sarcomere; let at = null, aAt = null, zAt = null, iAt = null;
      const list = (p._paths || []).slice().sort((u, v) => u.mid[2] - v.mid[2]).reverse();
      for (const f of list) {
        const a = [f.a[0], f.a[1]], b = [f.b[0], f.b[1]], L2 = Math.hypot(b[0] - a[0], b[1] - a[1]), d = [(b[0] - a[0]) / L2, (b[1] - a[1]) / L2], nrm = [-d[1], d[0]], y = a[0] * nrm[0] + a[1] * nrm[1];
        if (drawn.some(v => Math.abs(v - y) < f.r * 2.05)) continue; drawn.push(y);
        const pt = s => add2(a, scl2(d, s));
        P(g, [a, b], { closed: false, stroke: line ? '#ffffff' : mix(okHex(p.color), 0.55), swu: f.r * 2, sw: 0, linecap: 'butt' });
        for (let k = 0; k < f.n; k++) { const s = f.off + (k + 0.5) * sarc; P(g, [pt(s - sarc * 0.31), pt(s + sarc * 0.31)], { closed: false, stroke: line ? '#555555' : okHex(p.color), swu: f.r * 2, sw: 0, linecap: 'butt' }); }
        for (let k = 0; k <= f.n; k++) { const q = pt(f.off + k * sarc); P(g, [add2(q, scl2(nrm, -f.r)), add2(q, scl2(nrm, f.r))], { closed: false, stroke: line ? '#111' : '#7a2f3b', sw: 1.2 }); }
        if (!at) { const k = Math.floor(f.n / 2); at = pt(f.off + (k + 0.5) * sarc); aAt = add2(pt(f.off + (k + 1.5) * sarc), scl2(nrm, f.r * 0.5)); zAt = pt(f.off + (k + 3) * sarc); iAt = add2(pt(f.off + (k - 1) * sarc), scl2(nrm, -f.r * 0.5)); }
      }
      if (at) { mark(p, at); mark(null, aAt, 'A band (myosin)'); mark(null, iAt, 'I band (actin)'); mark(null, zAt, 'Z line'); mark(null, add2(at, [sarc * 2, 0]), 'Sarcomere'); }
    }
    for (const p of by('actin')) { const g = L(p), o = shrink(out, cpos, 0.975); P(g, o, { stroke: line ? '#555' : okHex(p.color), sw: 2.2, fill: '', fo: 0, dash: '2 2' }); mark(p, o[Math.round(o.length * 0.6)]); }
    // the nucleus
    for (const n of nucs) {
      const p = n.p, g = L(p), env = ellipse(n.c, n.rx, n.ry, n.a, 120), innerEnv = ellipse(n.c, n.rx - 0.13, n.ry - 0.13, n.a, 120);
      P(g, env, { stroke: ink(p.color, 0.4), sw: 1.4, fill: paint(p.color, 0.65), fo: 1 });
      P(g, innerEnv, { stroke: ink(p.color, 0.4), sw: 1, fill: line ? '#ffffff' : mix(okHex(p.color), 0.72), fo: 1 });
      if (p.pores) for (let i = 0; i < 12; i++) { const t = (i + 0.5) / 12 * TAU, q = add2(n.c, rot2([(n.rx - 0.065) * Math.cos(t), (n.ry - 0.065) * Math.sin(t)], n.a)); C(g, q, 0.1, { fill: line ? '#ffffff' : mix(okHex(p.color), 0.72), stroke: '', sw: 0 }); }
      if (p.chromatin) { const r = rng(p.seed || 3); for (let i = 0; i < 170; i++) { const t = r() * TAU, k = Math.sqrt(r()) * 0.85; C(g, add2(n.c, rot2([n.rx * k * Math.cos(t), n.ry * k * Math.sin(t)], n.a)), 0.05 + r() * 0.04, { fill: line ? '#444' : mix(okHex(p.color), 0.2, '#000') }); } }
      let nuc = null; if (p.nucleolus) { nuc = add2(n.c, rot2([n.rx * 0.25, n.ry * 0.15], n.a)); P(g, ellipse(nuc, n.rx * 0.32, n.ry * 0.3, n.a, 40), { stroke: '', sw: 0, fill: line ? '#555' : '#4b2f86', fo: 1 }); }
      mark(p, add2(n.c, rot2([-n.rx * 0.55, n.ry * 0.5], n.a)));
      if (opt.sub) { mark(null, add2(n.c, rot2([n.rx * 0.98, -n.ry * 0.2], n.a)), 'Nuclear envelope'); if (p.pores) { const t = (10 + 0.5) / 12 * TAU; mark(null, add2(n.c, rot2([n.rx * Math.cos(t), n.ry * Math.sin(t)], n.a)), 'Nuclear pore'); } if (nuc) mark(null, nuc, 'Nucleolus'); if (p.chromatin) mark(null, add2(n.c, rot2([-n.rx * 0.3, -n.ry * 0.45], n.a)), 'Chromatin'); }
    }
    // the membrane, drawn on top as a bilayer
    if (cell0) { const g = L(cell0); P(g, out, { stroke: line ? '#222' : mix(okHex(cell0.color), 0.35, '#000'), sw: 5, fill: '', fo: 0 }); P(g, out, { stroke: line ? '#fff' : mix(okHex(cell0.color), 0.55), sw: 1.6, fill: '', fo: 0 }); mark(cell0, out[Math.round(out.length * 0.38)]); }
    for (const p of by('junction')) { if (!cell0) break; const g = L(p); let at; for (const s of [0, 0.5]) { const k = Math.round(s * out.length) % out.length, q = out[k], nn = normalAt(out, k), t = [-nn[1], nn[0]]; for (let j = -2; j <= 2; j++) { const w = add2(q, add2(scl2(t, j * 0.18 + p.height * 1.5), scl2(nn, 0.08))); C(g, w, 0.1, { fill: line ? '#222' : okHex(p.color), stroke: line ? '' : mix(okHex(p.color), 0.4, '#000'), sw: 0.8 }); } at = at || q; } mark(p, add2(at, [0.1, 0])); }
    // neurites (drawn after the membrane, so they join the cell body smoothly), microvilli and cilia
    const R0 = cell0 ? Math.max(cell0.size[0], cell0.size[1]) : 4;
    const allN = by('neurite'); let kz = 1;
    const comp = q => { const dx = q[0] - cpos[0], dy = q[1] - cpos[1], d = Math.hypot(dx, dy); if (kz >= 1 || d <= R0) return [q[0], q[1]]; const nd = R0 + (d - R0) * kz; return [cpos[0] + dx / d * nd, cpos[1] + dy / d * nd]; };
    for (const p of allN) {
      const far = Math.max(0, ...(p._paths || []).flatMap(b => b.pts.map(q => Math.hypot(q[0] - cpos[0], q[1] - cpos[1])))), aim = p.kind === 'axon' ? 3.4 : 2.2;
      kz = opt.shorten !== false && far > R0 * (aim + 0.8) ? (R0 * aim) / (far - R0) : 1;
      const g = L(p), dark = line ? '#222222' : mix(okHex(p.color), 0.35, '#000'), fillc = line ? '#ffffff' : mix(okHex(p.color), 0.86), outs = [], ins = [], extra = []; let at = null;
      for (const b of p._paths || []) {
        const pts = b.pts.map(comp), N = pts.length - 1;
        let ex = 0; if (b.level === 0) { while (ex < N && inPoly(pts[ex], out)) ex++; }
        const rad = i => b.trunk ? b.r0 : b.r0 + (b.r1 - b.r0) * i / N;
        for (let i = Math.max(0, ex - 1); i < N; i += 4) { const j = Math.min(N, i + 4), w = rad((i + j) / 2) * 2; outs.push([pts.slice(i, j + 1), w]); }
        for (let i = Math.max(0, ex - 3); i < N; i += 4) { const j = Math.min(N, i + 4), w = rad((i + j) / 2) * 2; ins.push([pts.slice(i, j + 1), w]); }
        if (b.trunk) { const hi = Math.min(N, ex + 2); extra.push(['hill', pts[hi]]); }
        for (const [s, e] of b.myelin || []) extra.push(['myelin', pts.slice(s, e + 1), b.r0]);
        if (b.myelin && b.myelin.length > 1) extra.push(['node', pts[Math.round((b.myelin[0][1] + b.myelin[1][0]) / 2)]]);
        if (b.tip) { const e = pts[N], d0 = pts[Math.max(0, N - 2)], dl = Math.hypot(e[0] - d0[0], e[1] - d0[1]) || 1; extra.push([b.tip, e, [(e[0] - d0[0]) / dl, (e[1] - d0[1]) / dl], b.tipR || 0.5]); }
        if (!at && b.level === 0) at = pts[Math.min(N, ex + Math.round((N - ex) * 0.45))];
      }
      for (const [pts, w] of outs) P(g, pts, { closed: false, stroke: dark, swu: w, sw: 2.6, linecap: 'round' });
      for (const [pts, w] of ins) P(g, pts, { closed: false, stroke: fillc, swu: w, sw: 0, linecap: 'round' });
      let mAt = null, nAt = null, tAt = null, hAt = null, fAt = null;
      for (const x of extra) {
        if (x[0] === 'myelin') { P(g, x[1], { closed: false, stroke: line ? '#222' : '#8c7a55', swu: x[2] * 4.2, sw: 2.4, linecap: 'butt' }); P(g, x[1], { closed: false, stroke: line ? '#ffffff' : '#f2e6c9', swu: x[2] * 4.2, sw: 0, linecap: 'butt' }); mAt = mAt || x[1][Math.floor(x[1].length / 2)]; }
        else if (x[0] === 'node') nAt = nAt || x[1];
        else if (x[0] === 'hill') hAt = x[1];
        else if (x[0] === 'bouton') { const c = add2(x[1], scl2(x[2], x[3] * 0.6)); C(g, c, x[3], { fill: fillc, stroke: dark, sw: 1.4 }); const rr = rng(Math.round(c[0] * 31 + c[1] * 17)); for (let k = 0; k < 5; k++) { const a = rr() * TAU, d = rr() * x[3] * 0.55; C(g, add2(c, [Math.cos(a) * d, Math.sin(a) * d]), x[3] * 0.16, { fill: line ? '#ffffff' : '#f4c95d', stroke: line ? '#222' : '#b08900', sw: 0.6 }); } if (!tAt || c[0] > tAt[0]) tAt = c; }
        else if (x[0] === 'endfoot') { const a = Math.atan2(x[2][1], x[2][0]) + Math.PI / 2; P(g, ellipse(add2(x[1], scl2(x[2], 0.15)), x[3], 0.32, a, 32), { stroke: dark, sw: 1.4, fill: fillc, fo: 1 }); fAt = fAt || x[1]; }
      }
      if (at) mark(p, at);
      if (hAt) mark(null, hAt, 'Axon hillock'); if (mAt) mark(null, mAt, 'Myelin sheath'); if (nAt) mark(null, nAt, 'Node of Ranvier'); if (tAt) mark(null, tAt, 'Synaptic terminal'); if (fAt) mark(null, fAt, 'End-foot');
    }
    for (const p of by('microvilli')) {
      if (!cell0) break; const g = L(p), cil = p.kind === 'cilia', dark = line ? '#222222' : mix(okHex(cell0.color), 0.35, '#000'), fillc = line ? '#ffffff' : mix(okHex(cell0.color), 0.86);
      const w = cil ? Math.max(p.radius * 2, ext * 0.008) : Math.max(p.radius * 2, ext * 0.025), sel = []; for (let k = 0; k < out.length; k++) { const n = normalAt(out, k); if (p.side === 'all' || n[1] > 0.6) sel.push([out[k], n]); }
      const cum = [0]; for (let i = 1; i < sel.length; i++) { const dl = Math.hypot(sel[i][0][0] - sel[i - 1][0][0], sel[i][0][1] - sel[i - 1][0][1]); cum.push(cum[i - 1] + (dl > ext * 0.5 ? 0 : dl)); } const lenSel = cum[cum.length - 1] || 0;
      const atLen = d => { let i = 1; while (i < cum.length - 1 && cum[i] < d) i++; if (sel.length < 2) return sel[0]; const span = cum[i] - cum[i - 1], t = span > 0 ? Math.max(0, Math.min(1, (d - cum[i - 1]) / span)) : 0; return [add2(scl2(sel[i - 1][0], 1 - t), scl2(sel[i][0], t)), sel[t < 0.5 ? i - 1 : i][1]]; };
      const n = Math.max(1, Math.min(p.count, Math.floor(lenSel / (w * (cil ? 2.6 : 1.7))))), fingers = [];
      for (let i = 0; i < n; i++) { const [q, nn] = atLen((i + 0.5) / n * lenSel); if (cil) { const pts = []; for (let k = 0; k <= 10; k++) { const t = k / 10; pts.push(add2(add2(q, scl2(nn, t * p.length)), [t * t * p.length * 0.3, 0])); } fingers.push(pts); } else fingers.push([add2(q, scl2(nn, -w)), add2(q, scl2(nn, p.length))]); }
      if (cil) for (const f of fingers) P(g, f, { closed: false, stroke: line ? '#222' : mix(okHex(p.color), 0.3, '#000'), swu: w, sw: 0.8, linecap: 'round' });
      else { for (const f of fingers) P(g, [add2(f[0], scl2(sub2(f[1], f[0]), 0.4)), f[1]], { closed: false, stroke: dark, swu: w, sw: 2.2, linecap: 'round' }); for (const f of fingers) P(g, f, { closed: false, stroke: fillc, swu: w, sw: 0, linecap: 'round' }); }
      if (fingers.length) mark(p, fingers[Math.floor(fingers.length * 0.7)][fingers[0].length - 1]);
    }
    // proteins, drawn bigger than life so they read, from their real PDB shapes
    const gsz = Math.max(0.3, ext * 0.045);
    for (const p of by('protein')) {
      const g = L(p), blob = window.CellaMol && window.CellaMol.blobOf(p.pdb), sz = Math.max(p.show, gsz), n = Math.min(p.count, p.where === 'membrane' || p.where === 'outside' ? 10 : 8), col = okHex(p.color);
      const glyph = (q, nn) => {
        const tg = [-nn[1], nn[0]];
        if (blob) { const beads = blob.slice().sort((a, b) => a[2] - b[2]); for (const b of beads) { const w = add2(q, add2(scl2(tg, b[0] * sz), scl2(nn, b[1] * sz))); C(g, w, Math.max(0.03, b[3] * sz), { fill: line ? '#ffffff' : mix(col, 0.15 - b[2] * 0.25), stroke: line ? '#222' : mix(col, 0.45, '#000'), sw: 0.7 }); } }
        else { const pts = []; for (let i = 0; i < 24; i++) { const t = i / 24 * TAU; pts.push(add2(q, add2(scl2(tg, Math.cos(t) * sz * 0.35), scl2(nn, Math.sin(t) * sz * 0.6)))); } P(g, pts, { stroke: line ? '#222' : mix(col, 0.45, '#000'), sw: 1, fill: line ? '#fff' : col, fo: 1 }); }
      };
      const at = [];
      if ((p.where === 'membrane' || p.where === 'outside') && cell0) { const off = R(); for (let i = 0; i < n; i++) { const k = Math.floor(((i + off) / n) * out.length) % out.length, nn = normalAt(out, k), q = p.where === 'outside' ? add2(out[k], scl2(nn, sz * 1.6)) : out[k]; glyph(q, nn); at.push(q); } }
      else if (p.where === 'junction' && cell0) { for (const s of [0, 0.5]) { const k = Math.round(s * out.length) % out.length; glyph(out[k], normalAt(out, k)); at.push(out[k]); } }
      else { for (let i = 0; i < n; i++) { const q = p.where === 'nucleus' && nucs[0] ? add2(nucs[0].c, [(R() - 0.5) * nucs[0].rx, (R() - 0.5) * nucs[0].ry]) : spot(sz * 0.5); if (!q) continue; glyph(q, rot2([0, 1], R() * TAU)); at.push(q); taken.push([q, sz * 0.5]); } }
      if (at.length) mark(p, nearEdge(at));
    }
    for (const p of by('label')) { L(p); mark(p, [p.pos[0], p.pos[1]]); }
    return { layers, marks, out };
  }
  // ---------- DNA: a flat drawing of the 3D helix as seen in the DNA view, nearest parts drawn last ----------
  function drawDNA(cell, opt) {
    const D = window.PsiDNA, { M } = window.CellaGL, layers = [], marks = [], line = opt.style === 'line';
    const sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], n3 = a => { const l = Math.hypot(...a) || 1; return a.map(v => v / l); };
    const eye = opt.eye || [0, 0, 60], target = opt.target || [0, 0, 0], f = n3(sub3(target, eye)), right = n3(cross3(f, [0, 1, 0])), up = cross3(right, f);
    const P2 = w => [dot3(w, right), dot3(w, up)], depth = w => dot3(w, f);
    const dark = c => mix(okHex(c), 0.42, '#000000');
    let legend = null;
    for (const p of cell.parts) {
      if (p.type !== 'dna' || p.hidden) continue;
      const m = D.build(p), k = 0.1, MM = M.trs(p.dpos || [0, 0, 0], p.rot || [0, 0, 0], [k, k, k]), X = q => M.xf(MM, q), prims = [];
      for (const s of m.spheres.concat(p.partners && p.showPartners !== false ? D.partnerSpheres(p.partners) : [])) { const w = X(s); prims.push({ d: depth(w), it: { c: P2(w), r: s[3] * k, fill: line ? '#ffffff' : s[4], stroke: line ? '#222222' : dark(s[4]), sw: 0.7 } }); }
      for (const st of m.sticks) { const a = X(st.slice(0, 3)), b = X(st.slice(3, 6)), c = st[7] === '#ffffff' ? '#8a8f98' : st[7]; prims.push({ d: (depth(a) + depth(b)) / 2, it: { pts: [P2(a), P2(b)], closed: false, stroke: line ? '#222222' : c, swu: st[6] * 2 * k, sw: 0, linecap: 'round' } }); }
      for (const t of m.tubes) {
        const pts = t.pts.map(X);
        for (let i = 0; i < pts.length - 1; i += 3) {
          const seg = pts.slice(i, Math.min(pts.length, i + 4)), dd = seg.reduce((s, q) => s + depth(q), 0) / seg.length, pp = seg.map(P2);
          prims.push({ d: dd, it: { pts: pp, closed: false, stroke: line ? '#222222' : dark(t.c), swu: t.r * 2 * k, sw: 1.8, linecap: 'round' } }, { d: dd - 1e-6, it: { pts: pp, closed: false, stroke: line ? '#ffffff' : t.c, swu: t.r * 2 * k, sw: 0, linecap: 'round' } });
        }
      }
      prims.sort((a, b) => b.d - a.d);
      const g = { id: p.id, name: p.name, items: prims.map(q => q.it) }; layers.push(g);
      for (const e of m.ends) { const w = X(e.p), q = P2(w); g.items.push({ text: e.name, at: q, fill: e.strand ? (line ? '#222' : dark(p.c2)) : (line ? '#222' : dark(p.c1)) }); }
      const xs = m.frames.slice(0, m.shown).map(fr => P2(X(fr.o))[0]), x0 = Math.min(...xs), x1 = Math.max(...xs);
      const pick = (pts, i, n) => { const c = pts.map(q => { const w = X(q); return { q: P2(w), d: depth(w) }; }), ds = c.map(o => o.d).sort((u, v) => u - v), cut = ds[Math.floor((ds.length - 1) * 0.5)], tx = x0 + (x1 - x0) * (i + 0.5) / n; let best = null, bd = 1e9; for (const o of c) { if (o.d > cut) continue; const s2 = Math.abs(o.q[0] - tx); if (s2 < bd) { bd = s2; best = o.q; } } return best; };
      if (opt.labels[p.id] !== false && m.shown) marks.push({ id: p.id, name: p.name, at: P2(X(m.frames[Math.floor(m.shown * 0.3)].o)) });
      if (opt.sub && p.anchors !== false) for (const [ai, a] of m.anchors.entries()) { const q = pick(a.pts, ai, m.anchors.length); if (q && !marks.some(x => x.name === a.name)) marks.push({ id: a.name, name: a.name, at: q }); }
      legend = legend || m.legend;
    }
    return { layers, marks, legend: opt.style === 'line' ? null : legend, unit: 'nm' };
  }
  function bbox(pts) { let b = [1e9, 1e9, -1e9, -1e9]; for (const [x, y] of pts) { b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y); } return b; }

  // ---------- layout: the drawing in the middle, labels in two columns ----------
  function layout(cell, opt) {
    const d = opt.dna ? drawDNA(cell, opt) : draw(cell, opt), F = opt.font || 15;
    let bb = [1e9, 1e9, -1e9, -1e9]; for (const g of d.layers) for (const it of g.items) { if (it.text) continue; if (it.pts) { const b = bbox(it.pts); bb = [Math.min(bb[0], b[0]), Math.min(bb[1], b[1]), Math.max(bb[2], b[2]), Math.max(bb[3], b[3])]; } else { bb = [Math.min(bb[0], it.c[0] - it.r), Math.min(bb[1], it.c[1] - it.r), Math.max(bb[2], it.c[0] + it.r), Math.max(bb[3], it.c[1] + it.r)]; } }
    if (bb[0] > bb[2]) bb = [-5, -5, 5, 5];
    const cw = bb[2] - bb[0], ch = bb[3] - bb[1], s = Math.min(620 / cw, 470 / ch), DW = cw * s, DH = ch * s;
    const col = Math.max(120, Math.min(420, F * 0.58 * Math.max(8, ...d.marks.map(m => m.name.length)) + 6)), gap = 34, top = opt.title ? 64 : 24, bottom = d.legend ? 74 : opt.scale ? 56 : 24;
    const W = Math.round(col * 2 + gap * 2 + DW + 40), H = Math.round(Math.max(DH, d.marks.length * F * 1.9 / 2) + top + bottom);
    const ox = 20 + col + gap, oy = top + (H - top - bottom - DH) / 2;
    const X = x => ox + (x - bb[0]) * s, Y = y => oy + (bb[3] - y) * s;
    const cx = X((bb[0] + bb[2]) / 2);
    const labs = d.marks.map(m => ({ ...m, x: X(m.at[0]), y: Y(m.at[1]) }));
    const sides = [labs.filter(l => l.x < cx), labs.filter(l => l.x >= cx)];
    // balance the two columns
    while (Math.abs(sides[0].length - sides[1].length) > 1) { const [a, b] = sides[0].length > sides[1].length ? [0, 1] : [1, 0]; sides[a].sort((p, q) => b ? q.x - p.x : p.x - q.x); sides[b].push(sides[a].shift()); }
    const step = F * 1.7;
    sides.forEach((L, si) => {
      L.sort((a, b) => a.y - b.y);
      let y = top; for (const l of L) { l.ly = Math.max(y, l.y); y = l.ly + step; }
      let lim = H - bottom; for (let i = L.length - 1; i >= 0; i--) { if (L[i].ly > lim) L[i].ly = lim; lim = L[i].ly - step; }
      for (const l of L) { l.side = si; l.lx = si ? ox + DW + gap : ox - gap; }
      // swap neighbouring slots whose leader lines cross
      const cross = (a, b) => { const p = [a.x, a.y], q = [a.lx, a.ly], r = [b.x, b.y], t = [b.lx, b.ly], o = (u, v, w) => Math.sign((v[0] - u[0]) * (w[1] - u[1]) - (v[1] - u[1]) * (w[0] - u[0])); return o(p, q, r) !== o(p, q, t) && o(r, t, p) !== o(r, t, q); };
      for (let pass = 0; pass < 40; pass++) {
        let any = false;
        for (let i = 0; i < L.length; i++) for (let j = i + 1; j < Math.min(L.length, i + 4); j++) if (cross(L[i], L[j])) { const y = L[i].ly; L[i].ly = L[j].ly; L[j].ly = y; [L[i], L[j]] = [L[j], L[i]]; any = true; }
        if (!any) break;
      }
    });
    return { d, W, H, X, Y, s, labs, F, bb, ox, oy, DW, DH, top, bottom };
  }

  // ---------- SVG ----------
  function svg(cell, opt) {
    const Lo = layout(cell, opt), { d, W, H, X, Y, s, labs, F } = Lo, o = [];
    o.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="Helvetica Neue, Helvetica, Arial, sans-serif">`, `<rect width="${W}" height="${H}" fill="#ffffff"/>`);
    if (opt.title) o.push(`<text x="${W / 2}" y="38" text-anchor="middle" font-size="${Math.round(F * 1.6)}" font-weight="600" fill="#1d1d1f">${esc(opt.title)}</text>`);
    for (const g of d.layers) {
      o.push(`<g data-part="${esc(g.name)}">`);
      for (const it of g.items) {
        if (it.pts) { const dd = 'M' + it.pts.map(([x, y]) => X(x).toFixed(1) + ',' + Y(y).toFixed(1)).join('L') + (it.closed ? 'Z' : ''); o.push(`<path d="${dd}" fill="${it.closed && it.fill && it.fo ? it.fill : 'none'}"${it.fo && it.fo < 1 ? ` fill-opacity="${it.fo}"` : ''} stroke="${it.stroke || 'none'}" stroke-width="${((it.swu || 0) * s + it.sw).toFixed(2)}" stroke-linejoin="round"${it.linecap ? ` stroke-linecap="${it.linecap}"` : ''}${it.dash ? ` stroke-dasharray="${it.dash}"` : ''}/>`); }
        else if (it.text) o.push(`<text x="${X(it.at[0]).toFixed(1)}" y="${(Y(it.at[1]) + F * 0.35).toFixed(1)}" text-anchor="middle" font-size="${F}" font-weight="700" fill="${it.fill || '#1d1d1f'}" stroke="#ffffff" stroke-width="3" paint-order="stroke">${esc(it.text)}</text>`);
        else o.push(`<circle cx="${X(it.c[0]).toFixed(1)}" cy="${Y(it.c[1]).toFixed(1)}" r="${Math.max(0.6, it.r * s).toFixed(2)}" fill="${it.fill || 'none'}"${it.stroke ? ` stroke="${it.stroke}" stroke-width="${it.sw}"` : ''}/>`);
      }
      o.push('</g>');
    }
    o.push('<g>');
    for (const l of labs) {
      const ex = l.side ? l.lx - 6 : l.lx + 6, knee = l.side ? Math.max(l.x + 10, ex - 18) : Math.min(l.x - 10, ex + 18);
      o.push(`<path d="M${l.x.toFixed(1)},${l.y.toFixed(1)} L${knee.toFixed(1)},${l.ly.toFixed(1)} L${ex.toFixed(1)},${l.ly.toFixed(1)}" fill="none" stroke="#1d1d1f" stroke-width="1"/><circle cx="${l.x.toFixed(1)}" cy="${l.y.toFixed(1)}" r="2.2" fill="#1d1d1f"/>`);
      o.push(`<text x="${l.lx}" y="${(l.ly + F * 0.35).toFixed(1)}" font-size="${F}" fill="#1d1d1f" text-anchor="${l.side ? 'start' : 'end'}">${esc(l.name)}</text>`);
    }
    o.push('</g>');
    if (opt.scale) { const um = niceScale(80 / s), len = um * s, x0 = W - 30 - len, y0 = H - 28; o.push(`<path d="M${x0},${y0} h${len}" stroke="#1d1d1f" stroke-width="3"/><text x="${x0 + len / 2}" y="${y0 - 8}" text-anchor="middle" font-size="${F * 0.85}" fill="#1d1d1f">${um} ${d.unit || 'µm'}</text>`); }
    if (d.legend) { let x = 24; const y0 = H - 30; for (const [b, nm, c] of d.legend) { o.push(`<rect x="${x}" y="${y0 - 11}" width="14" height="14" rx="3" fill="${c}"/><text x="${x + 20}" y="${y0}" font-size="${F * 0.85}" fill="#1d1d1f">${esc(b + ' · ' + nm)}</text>`); x += 34 + (b + ' · ' + nm).length * F * 0.85 * 0.52; } }
    o.push('</svg>');
    return o.join('');
  }
  const niceScale = v => { const e = Math.pow(10, Math.floor(Math.log10(v))); for (const k of [1, 2, 5, 10]) if (k * e >= v) return +(k * e).toPrecision(2); return 10 * e; };
  function png(cell, opt, k = 2) {
    const s = svg(cell, opt), w = +s.match(/width="(\d+)"/)[1], h = +s.match(/height="(\d+)"/)[1];
    return new Promise((res, rej) => { const img = new Image(); img.onload = () => { const c = document.createElement('canvas'); c.width = w * k; c.height = h * k; const x = c.getContext('2d'); x.drawImage(img, 0, 0, c.width, c.height); c.toBlob(res, 'image/png'); }; img.onerror = () => rej(new Error('Couldn’t draw the diagram')); img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(s); });
  }

  // ---------- a Psi Phi Studio project: one Drawing per part, a Text per label, the leader lines as a Drawing ----------
  function studioScene(cell, opt) {
    const Lo = layout(cell, opt), { d, W, H, X, Y, s, labs, F } = Lo, U = 13.4 / W, objs = []; let n = 0;
    const id = () => 'cz' + (++n).toString(36) + Math.random().toString(36).slice(2, 5);
    const sx = px => (px - W / 2) * U, sy = py => (H / 2 - py) * U, r3 = v => Math.round(v * 1000) / 1000;
    const base = (type, o) => Object.assign({ id: id(), type, name: type, start: 0, end: 12, x: 0, y: 0, scale: 1, rotation: 0, opacity: 1, props: {}, anIn: { type: 'fadein', dur: 0.6, rate: 'smooth' }, anOut: { type: 'none', dur: 0.5, rate: 'smooth' }, emph: [], keys: {}, loop: 'none' }, o);
    const SWK = 0.55; // Studio strokes are a little heavier than SVG pixels at this size
    let t = 0.2;
    for (const g of d.layers) {
      const paths = [], texts = [];
      for (const it of g.items) {
        if (it.text) { texts.push(it); continue; }
        if (it.pts) { const step = it.pts.length > 120 ? 2 : 1; const pts = it.pts.filter((_, i) => i % step === 0); paths.push({ nodes: pts.map(([x, y]) => ({ x: r3(sx(X(x))), y: r3(-sy(Y(y))) })), closed: !!it.closed, stroke: it.stroke || '', sw: it.stroke ? r3(((it.swu || 0) * s + it.sw) * SWK) : 0, fill: it.closed && it.fo ? it.fill : '', fo: it.closed && it.fo ? it.fo : 0 }); }
        else { const r = Math.max(0.6, it.r * s), m = r > 4 ? 16 : 8, pts = []; for (let i = 0; i < m; i++) { const a = i / m * Math.PI * 2; pts.push({ x: r3(sx(X(it.c[0]) + Math.cos(a) * r)), y: r3(-sy(Y(it.c[1]) + Math.sin(a) * r)) }); } paths.push({ nodes: pts, closed: true, stroke: it.stroke || '', sw: it.stroke ? r3(it.sw * SWK) : 0, fill: it.fill || '', fo: it.fill ? 1 : 0 }); }
      }
      if (paths.length) { objs.push(base('vector', { name: g.name, start: r3(t), props: { paths } })); t += 0.25; }
      for (const it of texts) objs.push(base('text', { name: it.text + ' end', start: r3(t), x: r3(sx(X(it.at[0]))), y: r3(sy(Y(it.at[1]))), props: { text: it.text, size: r3(F * U * 1.3), color: it.fill || '#1d1d1f', font: 'sans', style: 'bold', align: 'center' } }));
    }
    const BG = { id: id(), type: 'shape', name: 'Paper', start: 0, end: 12, x: 0, y: 0, scale: 1, rotation: 0, opacity: 1, props: { shape: 'rect', w: 14.2, h: r3(H * U + 0.8), color: '#ffffff', fill: '#ffffff', fo: 1, sw: 0, r: 1, n: 6, len: 3, sweep: 270 }, anIn: { type: 'none', dur: 0.5, rate: 'smooth' }, anOut: { type: 'none', dur: 0.5, rate: 'smooth' }, emph: [], keys: {}, loop: 'none' };
    objs.unshift(BG);
    const lt = t + 0.3, size = r3(F * U * 1.25);
    labs.forEach((l, i) => {
      const ex = l.side ? l.lx - 6 : l.lx + 6, knee = l.side ? Math.max(l.x + 10, ex - 18) : Math.min(l.x - 10, ex + 18), S = r3(lt + i * 0.18);
      objs.push(base('vector', { name: 'Leader: ' + l.name, start: S, anIn: { type: 'create', dur: 0.5, rate: 'smooth' }, props: { paths: [{ nodes: [[l.x, l.y], [knee, l.ly], [ex, l.ly]].map(([x, y]) => ({ x: r3(sx(x)), y: r3(-sy(y)) })), closed: false, stroke: '#1d1d1f', sw: 1.2, fill: '', fo: 0 }, { nodes: [{ x: r3(sx(l.x)), y: r3(-sy(l.y)) }], closed: false, stroke: '#1d1d1f', sw: 4, fill: '', fo: 0 }] } }));
      const w = l.name.length * F * 1.25 * 0.56 + 8;
      objs.push(base('text', { name: 'Label: ' + l.name, start: r3(S + 0.2), x: r3(sx(l.side ? l.lx + w / 2 : l.lx - w / 2)), y: r3(sy(l.ly)), props: { text: l.name, size, color: '#1d1d1f', font: 'sans', style: '', align: l.side ? 'left' : 'right' } }));
    });
    if (opt.title) objs.push(base('text', { name: 'Title', start: 0, x: 0, y: r3(sy(32)), props: { text: opt.title, size: r3(F * 1.6 * U * 1.25), color: '#1d1d1f', font: 'sans', style: 'bold', align: 'center' } }));
    if (opt.scale) { const um = niceScale(80 / s), len = um * s, x0 = W - 30 - len, y0 = H - 28; objs.push(base('vector', { name: 'Scale bar', start: r3(lt), props: { paths: [{ nodes: [{ x: r3(sx(x0)), y: r3(-sy(y0)) }, { x: r3(sx(x0 + len)), y: r3(-sy(y0)) }], closed: false, stroke: '#1d1d1f', sw: 3, fill: '', fo: 0 }] } }), base('text', { name: 'Scale', start: r3(lt), x: r3(sx(x0 + len / 2)), y: r3(sy(y0 - 14)), props: { text: um + ' ' + (d.unit || 'µm'), size: r3(F * 0.85 * U * 1.25), color: '#1d1d1f', font: 'sans', style: '', align: 'center' } })); }
    if (d.legend) { let x = 24; const y0 = H - 30; for (const [b, nm, c] of d.legend) { const txt = b + ' · ' + nm, w = txt.length * F * 0.85 * 0.52; objs.push(base('vector', { name: 'Key: ' + nm, start: r3(lt), props: { paths: [{ nodes: [[x, y0 - 11], [x + 14, y0 - 11], [x + 14, y0 + 3], [x, y0 + 3]].map(([a, b2]) => ({ x: r3(sx(a)), y: r3(-sy(b2)) })), closed: true, stroke: '', sw: 0, fill: c, fo: 1 }] } }), base('text', { name: 'Key: ' + nm, start: r3(lt), x: r3(sx(x + 20 + w * 1.25 / 2)), y: r3(sy(y0 - 4)), props: { text: txt, size: r3(F * 0.85 * U * 1.25), color: '#1d1d1f', font: 'sans', style: '', align: 'left' } })); x += 34 + w; } }
    const end = Math.max(8, Math.ceil(lt + labs.length * 0.18 + 3));
    for (const o of objs) o.end = end;
    return { v: 2, name: (opt.title || cell.name) + ' diagram', aspect: '16:9', bg: '#ffffff', duration: end, objects: objs, vars: [], markers: [] };
  }

  // ---------- the dialog ----------
  function defaults(cell, extra) {
    const labels = {}; for (const p of cell.parts) labels[p.id] = p.label !== false && !p.hidden;
    if (extra && extra.dna) { const dn = cell.parts.filter(p => p.type === 'dna' && !p.hidden), saved = cell.dnaDiagram || {}; return Object.assign({ title: dn.length === 1 ? dn[0].name : 'DNA', style: 'colour', sub: true, scale: true, font: 15, seed: 1 }, saved, extra, { labels: Object.assign(labels, saved.labels || {}) }); }
    return Object.assign({ title: cell.name, style: 'colour', sub: true, scale: true, shorten: true, font: 15, seed: 1, labels }, cell.diagram || {}, { labels: Object.assign(labels, (cell.diagram || {}).labels || {}) });
  }
  function open(cell, extra) {
    const $ = s => d.querySelector(s), opt = defaults(cell, extra);
    const d = document.createElement('dialog'); d.id = 'diag'; d.style.width = 'min(1100px,96vw)';
    d.innerHTML = `<div class="dlg"><h2>Labelled diagram</h2><div class="wrap"><div class="pv"></div><div class="opts">
      <label class="f"><span>Title</span><input type="text" id="dTitle"></label>
      <label class="f"><span>Style</span><select id="dStyle"><option value="colour">Colour</option><option value="line">Black and white line drawing</option></select></label>
      <label class="chk"><input type="checkbox" id="dSub"> Label the smaller structures too</label>
      <label class="chk"><input type="checkbox" id="dScale"> Scale bar</label>
      <label class="chk" id="dShortRow"><input type="checkbox" id="dShort"> Shorten long axons and dendrites to fit</label>
      <label class="f"><span>Label size</span><input type="range" id="dFont" min="11" max="22" step="1"></label>
      <div class="cat">Labels</div><div id="dParts"></div>
      <div class="acts" style="padding:8px 0"><button class="btn" id="dSeed">🎲 Rearrange</button></div>
      </div></div>
      <div class="acts"><button class="btn" id="dSvg">⤓ SVG</button><button class="btn" id="dPng">⤓ PNG</button><button class="btn" id="dStudio">Ψ Edit in Studio</button><button class="btn" id="dNotes">✎ Put in Notes</button><button class="btn primary" id="dDone">Done</button></div></div>`;
    document.body.append(d);
    const save = () => { if (opt.dna) { cell.dnaDiagram = { style: opt.style, sub: opt.sub, scale: opt.scale, font: opt.font, labels: opt.labels }; window.Cella && window.Cella.commit && window.Cella.commit(); return; } cell.diagram = { title: opt.title, style: opt.style, sub: opt.sub, scale: opt.scale, shorten: opt.shorten, font: opt.font, seed: opt.seed, labels: opt.labels }; window.Cella && window.Cella.commit && window.Cella.commit(); };
    const redraw = () => { $('.pv').innerHTML = svg(cell, opt); };
    $('#dTitle').value = opt.title; $('#dStyle').value = opt.style; $('#dSub').checked = opt.sub; $('#dScale').checked = opt.scale; $('#dShort').checked = opt.shorten !== false; if (!cell.parts.some(p => p.type === 'neurite')) $('#dShortRow').style.display = 'none'; $('#dFont').value = opt.font;
    $('#dTitle').addEventListener('input', e => { opt.title = e.target.value; redraw(); });
    $('#dStyle').addEventListener('change', e => { opt.style = e.target.value; redraw(); });
    $('#dSub').addEventListener('change', e => { opt.sub = e.target.checked; redraw(); });
    $('#dScale').addEventListener('change', e => { opt.scale = e.target.checked; redraw(); });
    $('#dShort').addEventListener('change', e => { opt.shorten = e.target.checked; redraw(); });
    $('#dFont').addEventListener('input', e => { opt.font = +e.target.value; redraw(); });
    $('#dSeed').addEventListener('click', () => { opt.seed = (opt.seed || 1) + 1; redraw(); }); if (opt.dna) { $('#dSeed').style.display = 'none'; $('#dSub').parentNode.lastChild.textContent = ' Label grooves, backbone, base pairs and ends'; }
    for (const p of cell.parts) { if (p.hidden || (opt.dna ? p.type !== 'dna' : p.type === 'dna')) continue; const l = document.createElement('label'); l.className = 'chk'; const c = document.createElement('input'); c.type = 'checkbox'; c.checked = !!opt.labels[p.id]; c.addEventListener('change', () => { opt.labels[p.id] = c.checked; redraw(); }); l.append(c, ' ' + p.name); $('#dParts').append(l); }
    const dl = (blob, name) => { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); };
    const fname = () => (opt.title || cell.name || 'Cell').replace(/[\\/:*?"<>|]+/g, ' ').trim() + ' diagram';
    $('#dSvg').addEventListener('click', () => dl(new Blob([svg(cell, opt)], { type: 'image/svg+xml' }), fname() + '.svg'));
    $('#dPng').addEventListener('click', async () => dl(await png(cell, opt), fname() + '.png'));
    $('#dStudio').addEventListener('click', async () => { save(); d.close(); if (window.PsiHub) await PsiHub.send('studio', { kind: 'scene', scene: studioScene(cell, opt), name: fname() }); });
    $('#dNotes').addEventListener('click', async () => { save(); d.close(); if (window.PsiHub) await PsiHub.send('notes', { kind: 'image', blob: await png(cell, opt), name: fname() }); });
    $('#dDone').addEventListener('click', () => d.close());
    d.addEventListener('close', () => { save(); setTimeout(() => d.remove(), 50); });
    redraw(); d.showModal();
  }
  window.CellaDiagram = { open, defaults, svg, png, studioScene, draw };
})();
