/* Cella: the parts a cell is built from. Each kind of part knows how to build itself in 3D, where it can be picked,
   and what settings it has. Positions and sizes are in micrometres (µm). */
(() => {
  'use strict';
  const { GEO, M, V, rng, noise3 } = window.CellaGL;
  const { add, sub, scl, dot, cross, len, norm } = V;
  const D2R = Math.PI / 180;

  // ---------- shapes of the cell itself ----------
  // round, flat (a pancake, like an endothelial cell), box (plant), rod (bacterium). All have a "local" frame of ±1
  const SHAPES = {
    round: { label: 'Round', e1: 1, e2: 1 },
    flat: { label: 'Flat (endothelial, epithelial)', e1: 0.32, e2: 1 },
    box: { label: 'Box (plant)', e1: 0.3, e2: 0.3 },
    rod: { label: 'Rod (bacterium)', rod: true },
    spindle: { label: 'Spindle (smooth muscle, fibroblast, pericyte)', e1: 1, e2: 1, spindle: true },
    cylinder: { label: 'Cylinder (skeletal muscle fibre)', e1: 0.22, e2: 1 },
    column: { label: 'Column (columnar epithelium)', e1: 0.3, e2: 0.42 },
    biconcave: { label: 'Biconcave disc (red blood cell)', biconcave: true }
  };
  // a red blood cell's half-thickness at radius r (0..1), after Evans and Fung, scaled so its thickest point is 1
  const BIC = r => r >= 1 ? 0 : Math.sqrt(1 - r * r) * (0.207 + 2.003 * r * r - 1.123 * r ** 4) / 0.6565;
  const sp = (x, e) => Math.sign(x) * Math.pow(Math.abs(x), e);
  // does a point in the shape's ±1 frame lie inside it? (k < 1 shrinks the test)
  function insideUnit(shape, q, k = 1) {
    const S = SHAPES[shape] || SHAPES.round, [x, y, z] = q.map(v => v / k);
    if (S.rod) { const h = 1 - RODR, cx = Math.max(-h, Math.min(h, x)); return Math.hypot((x - cx) / RODR, y / 1, z / 1) <= 1 && Math.hypot(y, z) <= 1; }
    if (S.biconcave) { const rr = Math.hypot(x, z); return rr <= 1 && Math.abs(y) <= BIC(rr); }
    if (S.spindle) { const r = 1 - x * x; return x * x + (y * y + z * z) / Math.max(1e-4, r * r) <= 1 && Math.abs(x) < 1; }
    return Math.pow(Math.pow(Math.abs(x), 2 / S.e2) + Math.pow(Math.abs(z), 2 / S.e2), S.e2 / S.e1) + Math.pow(Math.abs(y), 2 / S.e1) <= 1;
  }
  const RODR = 0.33; // the rod's end caps, as a share of its length
  // a point (and its outward direction) on the shape's surface, in the ±1 frame; u, v in 0..1
  function surfaceUnit(shape, u, v) {
    const S = SHAPES[shape] || SHAPES.round;
    if (S.rod) {
      // a capsule along x: a cylinder of radius 1 (in y, z) with half-sphere ends
      const t = u * Math.PI * 2, h = 1 - RODR, ends = 2 * RODR / (2 * RODR + 2 * h);
      if (v < ends / 2 || v > 1 - ends / 2) { const s = v < 0.5 ? -1 : 1, w = v < 0.5 ? v / (ends / 2) : (1 - v) / (ends / 2), a = w * Math.PI / 2, n = [s * Math.cos(a), Math.sin(a) * Math.cos(t), Math.sin(a) * Math.sin(t)]; return [[s * h + n[0] * RODR, n[1], n[2]], n]; }
      const x = -h + 2 * h * (v - ends / 2) / (1 - ends); return [[x, Math.cos(t), Math.sin(t)], [0, Math.cos(t), Math.sin(t)]];
    }
    if (S.biconcave) {
      const t = u * Math.PI * 2, s = v < 0.5 ? -1 : 1, rr = Math.min(0.999, Math.sin(v * Math.PI)), f = BIC(rr), d = (BIC(Math.min(0.9999, rr + 1e-3)) - f) / 1e-3;
      return [[rr * Math.cos(t), s * f, rr * Math.sin(t)], norm([-d * Math.cos(t) * s * s, s, -d * Math.sin(t)])];
    }
    const t = u * Math.PI * 2 - Math.PI, p = Math.asin(2 * v - 1), cp = Math.cos(p), s2 = Math.sin(p);
    if (S.spindle) { const x = s2, r = 1 - x * x; return [[x, cp * Math.cos(t) * r, cp * Math.sin(t) * r], norm([x, cp * Math.cos(t), cp * Math.sin(t)])]; }
    const P = [sp(cp, S.e1) * sp(Math.cos(t), S.e2), sp(s2, S.e1), sp(cp, S.e1) * sp(Math.sin(t), S.e2)];
    const N = norm([sp(cp, 2 - S.e1) * sp(Math.cos(t), 2 - S.e2), sp(s2, 2 - S.e1), sp(cp, 2 - S.e1) * sp(Math.sin(t), 2 - S.e2)]);
    return [P, N];
  }
  function shapeGeo(shape, ruffle, seed) {
    const S = SHAPES[shape] || SHAPES.round;
    if (S.rod) { const prof = [], h = 1 - RODR; for (let i = 0; i <= 12; i++) { const a = -Math.PI / 2 + i / 12 * Math.PI / 2; prof.push([Math.cos(a), -h / RODR * 1 + Math.sin(a)]); } for (let i = 0; i <= 12; i++) { const a = i / 12 * Math.PI / 2; prof.push([Math.cos(a), h / RODR + Math.sin(a)]); } prof[0][0] = 1e-4; prof[prof.length - 1][0] = 1e-4; const g = GEO.lathe(prof, 48); // along y, radius 1, length 2(h/R + 1)
      return GEO.merge([{ geo: g, m: M.mul(M.trs([0, 0, 0], [0, 0, -90], [1, 1, 1]), M.trs([0, 0, 0], [0, 0, 0], [1, RODR, 1])) }]); }
    if (S.biconcave) { const prof = []; for (let i = 0; i <= 30; i++) { const r = Math.sin(i / 30 * Math.PI / 2); prof.push([Math.max(1e-4, r), -BIC(r)]); } for (let i = 29; i >= 0; i--) { const r = Math.sin(i / 30 * Math.PI / 2); prof.push([Math.max(1e-4, r), BIC(r)]); } return GEO.lathe(prof, 56); }
    if (S.spindle) { const prof = []; for (let i = 0; i <= 40; i++) { const y = -1 + 2 * i / 40, r = (1 - y * y); prof.push([Math.max(1e-4, r), y]); } return GEO.merge([{ geo: GEO.lathe(prof, 40), m: M.trs([0, 0, 0], [0, 0, -90], [1, 1, 1]) }]); }
    if (!ruffle) return GEO.superellipsoid(S.e1, S.e2, 72, 44);
    const n = noise3(seed || 7);
    return GEO.superellipsoid(S.e1, S.e2, 72, 44, (t, p) => ruffle * (n(Math.cos(t) * 2.2 + 3, Math.sin(p) * 2.2, Math.sin(t) * 2.2) * 0.8 + n(Math.cos(t) * 6, Math.sin(p) * 6 + 5, Math.sin(t) * 6) * 0.35));
  }

  // ---------- helpers for building ----------
  const modelOf = p => M.trs(p.pos || [0, 0, 0], p.rot || [0, 0, 0], p.size || [1, 1, 1]);
  const rigidOf = p => M.trs(p.pos || [0, 0, 0], p.rot || [0, 0, 0], [1, 1, 1]);
  const sphGeo = GEO.sphere(18, 12);
  const mesh = (geo, model, color, more) => Object.assign({ kind: 'mesh', geo, model, color }, more || {});
  function spheres(list) { const d = new Float32Array(list.length * 7); list.forEach((s, i) => d.set(s, i * 7)); return { kind: 'spheres', set: { data: d, version: 1 } }; }
  const rgb = c => window.CellaGL.hex(c);
  // the cell's own membrane (for keeping things inside it) and its nucleus (for keeping things out of it)
  function envOf(parts) {
    const cell = parts.find(p => p.type === 'membrane' && !p.hidden), nuc = parts.filter(p => p.type === 'nucleus' && !p.hidden);
    const inv = cell ? M.inv(modelOf(cell)) : null;
    return {
      cell, nuc,
      inCell(w, k = 0.86) { if (!cell) return Math.hypot(...w) < 8 * k; return insideUnit(cell.shape, M.xf(inv, w), k); },
      inNuc(w, pad = 1.12) { return nuc.some(n => { const q = M.xf(M.inv(modelOf(n)), w); return Math.hypot(...q) < pad; }); },
      surface(r, k = 1) { if (!cell) { const a = r() * 6.283, z = r() * 2 - 1, s = Math.sqrt(1 - z * z); const n = [s * Math.cos(a), z, s * Math.sin(a)]; return [scl(n, 8 * k), n]; } const [p, n] = surfaceUnit(cell.shape, r(), r()); const m = modelOf(cell); return [M.xf(m, scl(p, k)), norm(M.xd(M.normal4(m), n))]; },
      occ: []
    };
  }
  M.normal4 = m => { const i = M.inv(m); return new Float32Array([i[0], i[4], i[8], 0, i[1], i[5], i[9], 0, i[2], i[6], i[10], 0, 0, 0, 0, 1]); };
  // somewhere free in the cytoplasm for something of radius r
  function freeSpot(env, r, rand, where = 'cytoplasm', tries = 80) {
    const cell = env.cell, s = cell ? cell.size : [8, 8, 8], c = cell ? cell.pos : [0, 0, 0];
    for (let k = 0; k < tries; k++) {
      let w;
      if (where === 'nucleus' && env.nuc[0]) { const n = env.nuc[0]; w = M.xf(modelOf(n), [rand() * 1.6 - 0.8, rand() * 1.6 - 0.8, rand() * 1.6 - 0.8]); if (!env.inNuc(w, 0.85)) continue; }
      else {
        const ex = Math.max(...s); w = add(c, [(rand() * 2 - 1) * s[0], (rand() * 2 - 1) * s[1], (rand() * 2 - 1) * s[2]]);
        if (!env.inCell(w, 1 - Math.min(0.4, (r * 1.3) / Math.max(0.5, Math.min(...s))))) continue;
        if (env.inNuc(w, 1 + r / 2 + 0.12)) continue;
      }
      if (env.occ.some(([q, rr]) => len(sub(q, w)) < rr + r)) continue;
      env.occ.push([w, r]); return w;
    }
    return null;
  }
  const randDir = r => { const a = r() * 6.283, z = r() * 2 - 1, s = Math.sqrt(1 - z * z); return [s * Math.cos(a), z, s * Math.sin(a)]; };
  // rotation that turns +y to point along d
  function alignY(d) { d = norm(d); const y = [0, 1, 0], ax = cross(y, d), s = len(ax), c = dot(y, d); if (s < 1e-6) return c > 0 ? M.ident() : M.trs([0, 0, 0], [180, 0, 0], [1, 1, 1]); const k = scl(ax, 1 / s), a = Math.atan2(s, c), C = Math.cos(a), S = Math.sin(a), t = 1 - C, [x, yy, z] = k; return new Float32Array([t * x * x + C, t * x * yy + S * z, t * x * z - S * yy, 0, t * x * yy - S * z, t * yy * yy + C, t * yy * z + S * x, 0, t * x * z + S * yy, t * yy * z - S * x, t * z * z + C, 0, 0, 0, 0, 1]); }
  const at = (p, m) => { const o = new Float32Array(m); o[12] = p[0]; o[13] = p[1]; o[14] = p[2]; return o; };
  function smoothPath(pts, n = 8) { const out = []; for (let i = 0; i < pts.length - 1; i++) { const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)]; for (let k = 0; k < n; k++) { const t = k / n, t2 = t * t, t3 = t2 * t; out.push([0, 1, 2].map(j => 0.5 * (2 * p1[j] + (-p0[j] + p2[j]) * t + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t2 + (-p0[j] + 3 * p1[j] - 3 * p2[j] + p3[j]) * t3))); } } out.push(pts[pts.length - 1]); return out; }

  // ---------- every kind of part ----------
  // fields: [key, label, kind, extra]; kinds: num [min, max, step], color, select [[v, label]], bool, text
  const TYPES = {
    membrane: {
      label: 'Cell membrane', cat: 'Cell', icon: '◯', color: '#8fc1e3', single: true,
      defaults: { shape: 'round', size: [11, 7.5, 9], ruffle: 0.035, opacity: 0.16 },
      fields: [['shape', 'Shape', 'select', Object.entries(SHAPES).map(([k, v]) => [k, v.label])], ['ruffle', 'Ruffles', 'num', [0, 0.15, 0.005]], ['opacity', 'See-through', 'num', [0.05, 0.9, 0.01]]],
      build(p) { return [mesh(shapeGeo(p.shape, p.ruffle, p.seed), modelOf(p), p.color, { opacity: p.opacity, rim: 0.75, spec: 0.4, inside: 0.85, order: 9 })]; },
      pick: 'shape'
    },
    wall: {
      label: 'Cell wall', cat: 'Cell', icon: '▢', color: '#8ab17d', single: true, follows: 'membrane',
      defaults: { gap: 0.35, opacity: 0.4 }, fields: [['gap', 'Gap from membrane (µm)', 'num', [0.05, 2, 0.05]], ['opacity', 'See-through', 'num', [0.05, 1, 0.01]]],
      build(p, env) { const c = env.cell; if (!c) return []; const s = c.size.map(v => v + p.gap); return [mesh(shapeGeo(c.shape, 0, 1), M.trs(c.pos, c.rot, s), p.color, { opacity: p.opacity, rim: 0.5, inside: 0.7 })]; }
    },
    nucleus: {
      label: 'Nucleus', cat: 'Nucleus', icon: '●', color: '#9b7fd4',
      defaults: { size: [3.2, 2.9, 3.0], pores: true, nucleolus: true, chromatin: true },
      fields: [['pores', 'Nuclear pores', 'bool'], ['nucleolus', 'Nucleolus', 'bool'], ['chromatin', 'Chromatin (seen when cut)', 'bool']],
      build(p) {
        const out = [], n = noise3(p.seed || 3), m = modelOf(p), r = rng(p.seed || 3);
        out.push(mesh(GEO.superellipsoid(1, 1, 64, 40, (t, ph) => 0.025 * n(Math.cos(t) * 3, Math.sin(ph) * 3, Math.sin(t) * 3)), m, p.color, { spec: 0.35, inside: 0.75 }));
        if (p.nucleolus) out.push(mesh(sphGeo, M.mul(m, M.trs([0.25, 0.15, 0.1], [0, 0, 0], [0.33, 0.3, 0.32])), '#4b2f86'));
        const s = [];
        if (p.pores) for (let i = 0; i < 160; i++) { const d = randDir(r); s.push([...M.xf(m, scl(d, 1.01)), 0.09, ...rgb('#d8c8ff')]); }
        if (p.chromatin) for (let i = 0; i < 900; i++) { const d = randDir(r), k = Math.cbrt(r()) * 0.92, q = M.xf(m, scl(d, k)); s.push([...q, 0.07 + r() * 0.06, ...rgb(r() < 0.5 ? '#6d55b0' : '#8a70c9')]); }
        if (s.length) out.push(spheres(s));
        return out;
      }, pick: 'ellipsoid'
    },
    mito: {
      label: 'Mitochondria', cat: 'Organelles', icon: '⬭', color: '#f0a35e', count: true,
      defaults: { count: 14, length: 1.9, radius: 0.42 },
      fields: [['length', 'Length (µm)', 'num', [0.5, 6, 0.05]], ['radius', 'Thickness (µm)', 'num', [0.15, 1.2, 0.01]]],
      build(p, env) {
        const r = rng(p.seed || 11), outer = [], cr = [], inst = [];
        const cap = GEO.capsule(p.radius, Math.max(0.01, p.length - 2 * p.radius), 24), disc = GEO.cylinder(p.radius * 0.86, 0.05, 20);
        for (let i = 0; i < p.count; i++) {
          const w = p.count === 1 ? p.pos : freeSpot(env, p.length / 2, r); if (!w) continue;
          const mm = at(w, M.mul(alignY(randDir(r)), M.trs([0, 0, 0], [0, r() * 360, 0], [1, 1, 1])));
          outer.push({ geo: cap, m: mm }); inst.push([w, p.length / 2]);
          const nC = Math.max(2, Math.round(p.length / 0.28));
          for (let k = 1; k < nC; k++) cr.push({ geo: disc, m: M.mul(mm, M.trs([0, -p.length / 2 + p.length * k / nC, 0], [r() * 20 - 10, 0, r() * 20 - 10], [1, 1, 1])) });
        }
        p._inst = inst;
        return outer.length ? [mesh(GEO.merge(outer), null, p.color, { spec: 0.3, inside: 0.6 }), mesh(GEO.merge(cr), null, '#c9733a', { spec: 0.1 })] : [];
      }, pick: 'instances'
    },
    rer: {
      label: 'Rough ER', cat: 'Organelles', icon: '≋', color: '#d98fb0',
      defaults: { sheets: 4, spread: 70, ribosomes: true },
      fields: [['sheets', 'Sheets', 'num', [1, 8, 1]], ['spread', 'How far round (°)', 'num', [20, 160, 1]], ['ribosomes', 'Ribosomes on it', 'bool']],
      build(p, env) {
        const n = env.nuc[0], c = n ? n.pos : [0, 0, 0], R0 = n ? Math.max(...n.size) : 2.5, dir = norm(sub(p.pos, c).map((v, i) => v || [1, 0.2, 0][i]));
        const r = rng(p.seed || 5), rot = alignY(dir), caps = [], rib = [];
        for (let k = 0; k < p.sheets; k++) {
          const R = R0 + 0.45 + k * 0.42, A = p.spread * D2R / 2 * (1 - k * 0.06);
          const mm = at(c, M.mul(rot, M.trs([0, 0, 0], [r() * 10 - 5, r() * 360, 0], [1, 1, 1])));
          caps.push({ geo: GEO.cap(R, A, 0.1, 40, 10), m: mm });
          if (p.ribosomes) for (let i = 0; i < 90 * (k + 1); i++) { const a = Math.acos(1 - r() * (1 - Math.cos(A))), t = r() * 6.283, q = [Math.sin(a) * Math.cos(t), Math.cos(a), Math.sin(a) * Math.sin(t)]; rib.push([...M.xf(mm, scl(q, R + 0.07 * (r() < 0.5 ? 1 : -1))), 0.045, 0.22, 0.2, 0.3]); }
        }
        p._inst = [[add(c, scl(dir, R0 + 0.45 + p.sheets * 0.21)), 0.4 * p.sheets + 0.6]];
        const out = [mesh(GEO.merge(caps), null, p.color, { spec: 0.2, inside: 0.75 })]; if (rib.length) out.push(spheres(rib)); return out;
      }, pick: 'instances'
    },
    ser: {
      label: 'Smooth ER', cat: 'Organelles', icon: '∿', color: '#e7a9c8',
      defaults: { size: [2.2, 1.6, 2.2], tubes: 10 }, fields: [['tubes', 'Tubes', 'num', [2, 30, 1]]],
      build(p) {
        const r = rng(p.seed || 9), parts = [];
        for (let i = 0; i < p.tubes; i++) { const pts = []; let q = [r() * 2 - 1, r() * 2 - 1, r() * 2 - 1]; for (let k = 0; k < 6; k++) { pts.push(add(p.pos, [q[0] * p.size[0], q[1] * p.size[1], q[2] * p.size[2]])); q = q.map(v => Math.max(-1, Math.min(1, v + (r() * 2 - 1) * 0.7))); } parts.push({ geo: GEO.tube(smoothPath(pts, 6), 0.09, 8) }); }
        p._inst = [[p.pos, Math.max(...p.size)]];
        return [mesh(GEO.merge(parts), null, p.color, { spec: 0.25 })];
      }, pick: 'instances'
    },
    golgi: {
      label: 'Golgi apparatus', cat: 'Organelles', icon: '⫶', color: '#f4c95d',
      defaults: { stacks: 5, width: 2.4, vesicles: 14 }, fields: [['stacks', 'Cisternae', 'num', [2, 9, 1]], ['width', 'Width (µm)', 'num', [0.8, 5, 0.05]], ['vesicles', 'Vesicles', 'num', [0, 40, 1]]],
      build(p) {
        const m = rigidOf(p), caps = [], r = rng(p.seed || 4), ves = [];
        for (let k = 0; k < p.stacks; k++) { const w = p.width * (1 - Math.abs(k - (p.stacks - 1) / 2) * 0.12), R = p.width * 1.3; caps.push({ geo: GEO.cap(R, Math.asin(Math.min(0.95, w / 2 / R)), 0.13, 36, 8), m: M.mul(m, M.trs([0, -R + k * 0.24, 0], [0, 0, 0], [1, 1, 0.55])) }); }
        for (let i = 0; i < p.vesicles; i++) { const a = r() * 6.283, d = p.width * (0.5 + r() * 0.25); ves.push({ geo: sphGeo, m: M.mul(m, M.trs([Math.cos(a) * d, (r() - 0.3) * p.stacks * 0.3, Math.sin(a) * d * 0.55], [0, 0, 0], [0.11, 0.11, 0.11])) }); }
        p._inst = [[p.pos, p.width * 0.65]];
        const out = [mesh(GEO.merge(caps), null, p.color, { spec: 0.3, inside: 0.7 })]; if (ves.length) out.push(mesh(GEO.merge(ves), null, '#f7dc8b')); return out;
      }, pick: 'instances'
    },
    lysosome: { label: 'Lysosomes', cat: 'Organelles', icon: '◉', color: '#e76f51', count: true, defaults: { count: 8, radius: 0.32 }, fields: [['radius', 'Size (µm)', 'num', [0.1, 1, 0.01]]], build: (p, env) => blobs(p, env, '#a63d2a'), pick: 'instances' },
    peroxisome: { label: 'Peroxisomes', cat: 'Organelles', icon: '◍', color: '#90be6d', count: true, defaults: { count: 6, radius: 0.27 }, fields: [['radius', 'Size (µm)', 'num', [0.1, 1, 0.01]]], build: (p, env) => blobs(p, env, '#5c8a3e'), pick: 'instances' },
    vesicle: { label: 'Vesicles', cat: 'Organelles', icon: '∘', color: '#f6bd60', count: true, defaults: { count: 24, radius: 0.13 }, fields: [['radius', 'Size (µm)', 'num', [0.04, 0.6, 0.01]], ['where', 'Where', 'select', [['cytoplasm', 'Throughout'], ['membrane', 'Just under the membrane']]]], build: (p, env) => blobs(p, env), pick: 'instances' },
    ribosomes: {
      label: 'Ribosomes (free)', cat: 'Organelles', icon: '⁘', color: '#3d3a52', count: true, defaults: { count: 1400, radius: 0.05 }, fields: [['radius', 'Size (µm)', 'num', [0.02, 0.2, 0.005]]],
      build(p, env) { const r = rng(p.seed || 2), s = [], c = env.cell, cs = c ? c.size : [8, 8, 8], cp = c ? c.pos : [0, 0, 0]; let tries = 0; while (s.length < p.count && tries++ < p.count * 30) { const w = add(cp, cs.map(v => (r() * 2 - 1) * v)); if (!env.inCell(w, 0.95) || env.inNuc(w, 1.04)) continue; s.push([...w, p.radius, ...rgb(p.color)]); } p._inst = [[cp, 0.01]]; return [spheres(s)]; }
    },
    centrosome: {
      label: 'Centrosome', cat: 'Cytoskeleton', icon: '⊥', color: '#43aa8b', defaults: { size: [1, 1, 1] }, fields: [],
      build(p) { const m = rigidOf(p), g = GEO.cylinder(0.11, 0.45, 18); p._inst = [[p.pos, 0.4]]; return [mesh(GEO.merge([{ geo: g, m: M.mul(m, M.trs([0, 0, 0], [0, 0, 0], [1, 1, 1])) }, { geo: g, m: M.mul(m, M.trs([0.18, 0.12, 0], [90, 0, 0], [1, 1, 1])) }]), null, p.color, { spec: 0.4 }), spheres(Array.from({ length: 40 }, (_, i) => { const r = rng(i + 1); const d = randDir(r); return [...M.xf(m, scl(d, 0.35 + r() * 0.15)), 0.06, ...rgb('#7bc8a9')]; }))]; }
    },
    microtubules: {
      label: 'Microtubules', cat: 'Cytoskeleton', icon: '⟋', color: '#7bd389', count: true, defaults: { count: 40, from: 'centrosome' }, fields: [['from', 'Grow from', 'select', [['centrosome', 'The centrosome'], ['here', 'This point']]]],
      build(p, env) {
        const r = rng(p.seed || 6), cs = (env.parts || []).find(q => q.type === 'centrosome' && !q.hidden), o = p.from === 'centrosome' && cs ? cs.pos : p.pos, tubes = [];
        for (let i = 0; i < p.count; i++) {
          const d = randDir(r), pts = [o]; let q = o, dir = d;
          for (let k = 0; k < 40; k++) { const nq = add(q, scl(dir, 0.45)); if (!env.inCell(nq, 0.93)) break; if (env.inNuc(nq, 1.06)) { dir = norm(add(dir, scl(randDir(r), 0.9))); continue; } q = nq; pts.push(q); dir = norm(add(dir, scl(randDir(r), 0.12))); }
          if (pts.length > 2) tubes.push({ geo: GEO.tube(pts, 0.025, 5) });
        }
        p._inst = [[o, 0.5]];
        return tubes.length ? [mesh(GEO.merge(tubes), null, p.color, { spec: 0.2, rim: 0.2 })] : [];
      }
    },
    actin: {
      label: 'Actin (cell cortex)', cat: 'Cytoskeleton', icon: '⌇', color: '#e5989b', count: true, defaults: { count: 140 }, fields: [],
      build(p, env) {
        const r = rng(p.seed || 8), s = [];
        for (let i = 0; i < p.count; i++) { const [q, n] = env.surface(r, 0.965); let t = norm(cross(n, randDir(r))); for (let k = 0; k < 22; k++) { const w = add(q, scl(t, (k - 11) * 0.07)); s.push([...w, 0.028, ...rgb(p.color)]); } }
        p._inst = [[env.cell ? env.cell.pos : [0, 0, 0], 0.01]];
        return [spheres(s)];
      }
    },
    chloroplast: {
      label: 'Chloroplasts', cat: 'Plant', icon: '⬮', color: '#57a773', count: true, defaults: { count: 14, length: 2.4 }, fields: [['length', 'Length (µm)', 'num', [0.8, 6, 0.05]]],
      build(p, env) {
        const r = rng(p.seed || 12), lens = [], gr = [], inst = [], L = p.length, lensG = GEO.superellipsoid(0.9, 1, 32, 20), stack = GEO.cylinder(0.2 * L / 2.4, 0.045, 16);
        for (let i = 0; i < p.count; i++) {
          const [s0] = env.surface(r, 0.82), w = freeSpot(env, L / 2, () => r(), 'cytoplasm', 30) || s0;
          const mm = at(w, M.mul(alignY(randDir(r)), M.trs([0, 0, 0], [0, 0, 0], [1, 1, 1])));
          lens.push({ geo: lensG, m: M.mul(mm, M.trs([0, 0, 0], [0, 0, 0], [L / 2, L / 5, L / 3])) }); inst.push([w, L / 2]);
          for (let g = 0; g < 7; g++) { const gx = (g / 6 - 0.5) * L * 0.7, gz = (r() - 0.5) * L * 0.3; for (let k = 0; k < 5; k++) gr.push({ geo: stack, m: M.mul(mm, M.trs([gx, (k - 2) * 0.07, gz], [0, 0, 0], [1, 1, 1])) }); }
        }
        p._inst = inst;
        return lens.length ? [mesh(GEO.merge(lens), null, p.color, { spec: 0.35, inside: 0.6 }), mesh(GEO.merge(gr), null, '#2f6b45')] : [];
      }, pick: 'instances'
    },
    vacuole: {
      label: 'Vacuole or lipid droplet', cat: 'Organelles', icon: '◌', color: '#a8dadc', defaults: { size: [7, 4.5, 5], opacity: 0.35 }, fields: [['opacity', 'See-through', 'num', [0.1, 1, 0.01]]],
      build(p, env) { const n = noise3(p.seed || 13); env.occ.push([p.pos, Math.min(...p.size) * 0.95]); return [mesh(GEO.superellipsoid(0.6, 0.8, 56, 36, (t, ph) => 0.04 * n(Math.cos(t) * 2, Math.sin(ph) * 2, Math.sin(t) * 2)), modelOf(p), p.color, { opacity: p.opacity, rim: 0.6, inside: 0.9 })]; }, pick: 'ellipsoid'
    },
    nucleoid: {
      label: 'Nucleoid (DNA)', cat: 'Bacteria', icon: '§', color: '#c77dff', defaults: { size: [1.6, 0.45, 0.45], loops: 60 }, fields: [['loops', 'Tangle', 'num', [10, 200, 1]]],
      build(p) { const r = rng(p.seed || 14), pts = []; let q = [0, 0, 0]; for (let i = 0; i < p.loops; i++) { q = q.map((v, k) => Math.max(-1, Math.min(1, v + (r() * 2 - 1) * 0.55))); pts.push(add(p.pos, [q[0] * p.size[0], q[1] * p.size[1], q[2] * p.size[2]])); } p._inst = [[p.pos, Math.max(...p.size)]]; return [mesh(GEO.tube(smoothPath(pts, 5), 0.025, 6), null, p.color, { spec: 0.3 })]; }, pick: 'instances'
    },
    plasmid: { label: 'Plasmids', cat: 'Bacteria', icon: '○', color: '#ff99c8', count: true, defaults: { count: 3, radius: 0.12 }, fields: [['radius', 'Size (µm)', 'num', [0.05, 0.4, 0.01]]],
      build(p, env) { const r = rng(p.seed || 15), list = [], inst = []; for (let i = 0; i < p.count; i++) { const w = freeSpot(env, p.radius, r); if (!w) continue; inst.push([w, p.radius]); list.push({ geo: GEO.torus(p.radius, p.radius * 0.18, 24, 8), m: at(w, alignY(randDir(r))) }); } p._inst = inst; return list.length ? [mesh(GEO.merge(list), null, p.color)] : []; }, pick: 'instances' },
    flagellum: {
      label: 'Flagella', cat: 'Bacteria', icon: '〰', color: '#bc8a5f', count: true, defaults: { count: 3, length: 6 }, fields: [['length', 'Length (µm)', 'num', [1, 15, 0.1]]],
      build(p, env) {
        const r = rng(p.seed || 16), list = [], c = env.cell;
        for (let i = 0; i < p.count; i++) {
          let [q, n] = env.surface(r, 1); if (c && c.shape === 'rod' && i === 0) { q = M.xf(modelOf(c), [-1, 0, 0]); n = norm(M.xd(rigidOf(c), [-1, 0, 0])); }
          const pts = [], side = norm(cross(n, randDir(r))), up = cross(n, side); for (let k = 0; k <= 80; k++) { const t = k / 80, a = t * 6.283 * 4; pts.push(add(add(q, scl(n, t * p.length)), add(scl(side, Math.cos(a) * 0.18 * Math.min(1, t * 4)), scl(up, Math.sin(a) * 0.18 * Math.min(1, t * 4))))); }
          list.push({ geo: GEO.tube(pts, 0.022, 5) });
        }
        return list.length ? [mesh(GEO.merge(list), null, p.color, { spec: 0.3 })] : [];
      }
    },
    pili: { label: 'Pili', cat: 'Bacteria', icon: '⁂', color: '#d4a373', count: true, defaults: { count: 40, length: 0.7 }, fields: [['length', 'Length (µm)', 'num', [0.1, 3, 0.05]]],
      build(p, env) { const r = rng(p.seed || 17), list = []; for (let i = 0; i < p.count; i++) { const [q, n] = env.surface(r, 1); list.push({ geo: GEO.tube([q, add(q, scl(n, p.length * (0.6 + r() * 0.4)))], 0.012, 4) }); } return list.length ? [mesh(GEO.merge(list), null, p.color)] : []; } },
    junction: {
      label: 'Tight junctions', cat: 'Junctions', icon: '⫘', color: '#ef476f', defaults: { strands: 3, height: 0 }, fields: [['strands', 'Strands', 'num', [1, 6, 1]], ['height', 'Height on the cell edge', 'num', [-0.8, 0.8, 0.02]]],
      build(p, env) {
        const c = env.cell; if (!c) return []; const m = modelOf(c), s = [];
        for (let k = 0; k < p.strands; k++) for (let i = 0; i < 900; i++) {
          const u = i / 900, y = p.height + (k - (p.strands - 1) / 2) * 0.09; const [q, n] = surfaceUnit(c.shape, u, 0.5 + Math.asin(Math.max(-0.95, Math.min(0.95, y))) / Math.PI);
          const w = M.xf(m, q), nn = norm(M.xd(M.normal4(m), n)); s.push([...add(w, scl(nn, 0.03 + 0.02 * Math.sin(i * 0.9 + k))), 0.05, ...rgb(p.color)]);
        }
        p._inst = [[M.xf(m, surfaceUnit(c.shape, 0.75, 0.5)[0]), 0.6]];
        return [spheres(s)];
      }
    },
    protein: {
      label: 'Protein (from the PDB)', cat: 'Proteins', icon: '🧬', color: '#58c4dd', count: true,
      defaults: { pdb: '4PYP', title: 'GLUT1 (glucose transporter)', where: 'membrane', count: 40, show: 0.26, mol: 6 },
      fields: [['pdb', 'PDB ID', 'text'], ['where', 'Where', 'select', [['membrane', 'In the cell membrane'], ['cytoplasm', 'In the cytoplasm'], ['nucleus', 'In the nucleus'], ['junction', 'At the tight junctions'], ['outside', 'Outside the cell']]], ['show', 'Size shown here (µm)', 'num', [0.05, 1.5, 0.01]], ['mol', 'Copies in the molecular view', 'num', [0, 60, 1]]],
      build(p, env) {
        const r = rng(p.seed || 21), s = [], inst = [], shape = (window.CellaMol && CellaMol.blobOf(p.pdb)) || null, col = rgb(p.color);
        const c = env.cell, m = c ? modelOf(c) : null;
        for (let i = 0; i < p.count; i++) {
          let w, n = randDir(r);
          if (p.where === 'membrane' || p.where === 'outside') { const sp = env.surface(r, 1); w = p.where === 'outside' ? add(sp[0], scl(sp[1], p.show * (1.5 + r() * 3))) : sp[0]; n = sp[1]; }
          else if (p.where === 'junction' && c) { const [q, nn] = surfaceUnit(c.shape, r(), 0.5 + (r() - 0.5) * 0.04); w = M.xf(m, q); n = norm(M.xd(M.normal4(m), nn)); }
          else w = freeSpot(env, p.show, r, p.where === 'nucleus' ? 'nucleus' : 'cytoplasm', 40);
          if (!w) continue; inst.push([w, p.show]);
          // the protein's own coarse shape (once its structure has loaded), stood up along the membrane's outward direction
          if (shape) { const R = alignY(n), spin = M.trs([0, 0, 0], [0, r() * 360, 0], [1, 1, 1]), mm = M.mul(R, spin); for (const b of shape) { const q = M.xf(mm, scl(b, p.show)); s.push([...add(w, q), b[3] * p.show, ...col]); } }
          else for (let k = 0; k < 4; k++) s.push([...add(w, scl(randDir(r), p.show * 0.45)), p.show * 0.5, ...col]);
        }
        p._inst = inst;
        return s.length ? [Object.assign(spheres(s), { outline: 0.18 })] : [];
      }, pick: 'instances'
    },
    neurite: {
      label: 'Neurites (dendrites, axon, glial processes)', cat: 'Neurons and glia', icon: '⟡', color: '#c3b1f0', count: true,
      defaults: { kind: 'dendrite', count: 6, length: 22, thickness: 1.2, branching: 3, dir: 'all', spread: 120, myelin: false, internode: 8, tips: 'none', opacity: 0.5 },
      fields: [['kind', 'Kind', 'select', [['dendrite', 'Dendrites (branching, tapering)'], ['axon', 'Axon (long, branches at its end)'], ['process', 'Glial processes (fine, wavy branches)']]],
        ['length', 'Length (µm)', 'num', [2, 150, 0.5]], ['thickness', 'Thickness where it leaves the cell (µm)', 'num', [0.1, 3, 0.05]], ['branching', 'Branching', 'num', [0, 5, 1]],
        ['dir', 'Direction', 'select', [['all', 'All round'], ['up', 'Up'], ['down', 'Down'], ['left', 'Left'], ['right', 'Right'], ['front', 'Towards you'], ['back', 'Away from you']]], ['spread', 'Spread (°)', 'num', [5, 180, 1]],
        ['myelin', 'Myelin sheath (axons)', 'bool'], ['internode', 'Myelin segment length (µm)', 'num', [2, 30, 0.5]],
        ['tips', 'Ends', 'select', [['none', 'Tapered'], ['bouton', 'Synaptic terminals (boutons)'], ['endfoot', 'End-feet (on a blood vessel)']]], ['opacity', 'See-through', 'num', [0.1, 1, 0.01]]],
      build(p, env) {
        const r = rng(p.seed || 31), c = env.cell, axon = p.kind === 'axon', glia = p.kind === 'process';
        const BASE = { up: [0, 1, 0], down: [0, -1, 0], left: [-1, 0, 0], right: [1, 0, 0], front: [0, 0, 1], back: [0, 0, -1] }[p.dir];
        const flat = d => (p.dir === 'front' || p.dir === 'back') ? d : norm([d[0], d[1], d[2] * 0.4]);
        const branches = [], tubes = [], sheath = [], ends = [], inst = [];
        const grow = (start, d, L, r0, r1, level, tipOK) => {
          const steps = Math.max(4, Math.ceil(L / 1.1)), wig = axon && level === 0 ? 0.05 : glia ? 0.32 : 0.2, pts = [start]; let q = start, dd = d;
          for (let k = 0; k < steps; k++) { dd = flat(norm(add(dd, scl(randDir(r), wig)))); q = add(q, scl(dd, L / steps)); pts.push(q); }
          const path = smoothPath(pts, 3), b = { pts: path, r0, r1, level, tip: null, myelin: [], trunk: axon && level === 0 };
          branches.push(b);
          let kids = 0;
          if (axon && level === 0) { const n = p.tips === 'none' ? 0 : 3 + Math.floor(r() * 3); for (let i = 0; i < n; i++) { grow(path[path.length - 1], norm(add(dd, scl(randDir(r), 0.9))), Math.min(6, 1.5 + L * 0.05), r1 * 0.7, r1 * 0.45, 1, true); kids++; } }
          else if (!axon && level < p.branching) {
            const n = 2 + (r() < 0.3 ? 1 : 0);
            for (let i = 0; i < n; i++) { grow(path[path.length - 1], flat(norm(add(dd, scl(randDir(r), 0.85)))), L * (0.55 + r() * 0.2), r1, Math.max(0.05, r1 * 0.65), level + 1, tipOK); kids++; }
            if (level < 1 && r() < 0.5 && path.length > 6) grow(path[Math.floor(path.length / 2)], flat(norm(add(dd, scl(randDir(r), 1.1)))), L * 0.45, (r0 + r1) / 2 * 0.7, Math.max(0.05, r1 * 0.5), level + 1, tipOK);
          }
          if (!kids && tipOK) b.tip = p.tips;
        };
        for (let i = 0; i < p.count; i++) {
          let want;
          if (BASE) { const sp = Math.tan(Math.min(170, p.spread) / 2 * D2R); want = norm(add(BASE, scl(randDir(r), sp * Math.sqrt(r())))); }
          else { const z = 1 - 2 * (i + 0.5) / p.count, a = i * 2.39996 + (p.seed || 1); want = [Math.sqrt(1 - z * z) * Math.cos(a), z, Math.sqrt(1 - z * z) * Math.sin(a)]; }
          want = flat(want);
          let best = null, bd = -2;
          for (let k = 0; k < 60; k++) { const [q, n] = env.surface(r, 0.9); const d = dot(n, want); if (d > bd) { bd = d; best = [q, n]; } }
          const [q, n] = best, d0 = norm(add(want, n)), rad = p.thickness / 2;
          if (axon) grow(q, d0, p.length, rad, rad, 0, true);
          else grow(q, d0, p.length * (p.branching ? 0.42 : 1), rad, rad * (p.branching ? 0.6 : 0.25), 0, p.tips !== 'none');
        }
        const myelinR = 2.1;
        for (const b of branches) {
          const N = b.pts.length - 1;
          if (b.trunk) {
            const cum = [0]; for (let i = 1; i <= N; i++) cum.push(cum[i - 1] + len(sub(b.pts[i], b.pts[i - 1])));
            const T = cum[N], hill = Math.min(2.5, T * 0.1);
            tubes.push({ geo: GEO.tube(b.pts, v => b.r0 * (1 + 1.3 * Math.max(0, 1 - v * T / hill)), 8) });
            if (p.myelin) { const idx = d => { let i = 0; while (i < N && cum[i] < d) i++; return i; }; for (let s = hill + 1; s + p.internode * 0.5 < T - 2.5; s += p.internode + 0.8) { const a = idx(s), e = idx(Math.min(T - 2.5, s + p.internode)); if (e - a < 1) continue; b.myelin.push([a, e]); sheath.push({ geo: GEO.tube(b.pts.slice(a, e + 1), v => b.r0 * myelinR * (v < 0.04 || v > 0.96 ? 0.75 : 1), 12) }); } }
          } else tubes.push({ geo: GEO.tube(b.pts, v => b.r0 + (b.r1 - b.r0) * v, 7) });
          for (let i = 0; i <= N; i += 4) inst.push([b.pts[i], Math.max(0.3, b.r0 * 1.5)]);
          if (b.tip) {
            const e = b.pts[N], d = norm(sub(e, b.pts[Math.max(0, N - 2)]));
            if (b.tip === 'bouton') { const rb = Math.max(0.35, b.r1 * 3.5); b.tipR = rb; ends.push({ geo: sphGeo, m: M.trs(add(e, scl(d, rb * 0.6)), [0, 0, 0], [rb, rb, rb]) }); }
            else { const rb = Math.max(0.8, b.r0 * 5); b.tipR = rb; ends.push({ geo: sphGeo, m: M.mul(at(add(e, scl(d, 0.15)), alignY(d)), M.trs([0, 0, 0], [0, 0, 0], [rb, 0.28, rb])) }); }
            inst.push([e, b.tipR]);
          }
        }
        p._paths = branches; p._inst = inst;
        const out = [];
        if (tubes.length) out.push(mesh(GEO.merge(tubes), null, p.color, { opacity: p.opacity, rim: 0.6, spec: 0.35, inside: 0.8 }));
        if (sheath.length) out.push(mesh(GEO.merge(sheath), null, '#f2e6c9', { spec: 0.45 }));
        if (ends.length) out.push(mesh(GEO.merge(ends), null, p.color, { spec: 0.4 }));
        return out;
      }, pick: 'instances'
    },
    microvilli: {
      label: 'Microvilli or cilia', cat: 'Cell surface', icon: '⫼', color: '#9ad1d4', count: true,
      defaults: { kind: 'microvilli', count: 240, length: 1.1, radius: 0.06, side: 'top' },
      fields: [['kind', 'Kind', 'select', [['microvilli', 'Microvilli (short fingers, a brush border)'], ['cilia', 'Cilia (long beating hairs)']]], ['length', 'Length (µm)', 'num', [0.2, 15, 0.05]], ['radius', 'Thickness (µm)', 'num', [0.02, 0.4, 0.005]], ['side', 'Where', 'select', [['top', 'The top surface'], ['all', 'All over']]]],
      build(p, env) {
        const r = rng(p.seed || 33), list = [], inst = [], cil = p.kind === 'cilia', capG = GEO.capsule(p.radius, Math.max(0.01, p.length - 2 * p.radius), 8);
        for (let i = 0, tries = 0; i < p.count && tries < p.count * 40; tries++) {
          const [q, n] = env.surface(r, 0.995); if (p.side === 'top' && n[1] < 0.6) continue; i++;
          if (cil) { const pts = [], bend = [1, 0, 0]; for (let k = 0; k <= 12; k++) { const t = k / 12; pts.push(add(add(q, scl(n, t * p.length)), scl(bend, t * t * p.length * 0.35))); } list.push({ geo: GEO.tube(pts, p.radius, 6) }); if (i % 6 === 0) inst.push([pts[12], 0.4]); }
          else { list.push({ geo: capG, m: at(add(q, scl(n, p.length / 2 - p.radius)), alignY(n)) }); if (i % 10 === 0) inst.push([add(q, scl(n, p.length)), 0.35]); }
        }
        p._inst = inst;
        return list.length ? [mesh(GEO.merge(list), null, p.color, { spec: 0.35 })] : [];
      }, pick: 'instances'
    },
    myofibril: {
      label: 'Myofibrils (striated muscle)', cat: 'Muscle', icon: '▥', color: '#e8a0a8', count: true,
      defaults: { count: 34, radius: 0.42, sarcomere: 2.4 },
      fields: [['radius', 'Thickness (µm)', 'num', [0.1, 1.5, 0.01]], ['sarcomere', 'Sarcomere length (µm)', 'num', [1.5, 4, 0.05]]],
      build(p, env) {
        const c = env.cell; if (!c) return [];
        const r = rng(p.seed || 35), m = modelOf(c), light = [], dark = [], zl = [], paths = [], inst = [], cyl = GEO.cylinder(1, 1, 12);
        const along = norm(M.xd(rigidOf(c), [0, 1, 0])), R = alignY(along);
        for (let i = 0, tries = 0; i < p.count && tries < p.count * 60; tries++) {
          const a0 = r() * 6.283, rr = Math.sqrt(r()) * 0.82, x = Math.cos(a0) * rr, z = Math.sin(a0) * rr;
          const a = M.xf(m, [x, -0.95, z]), b = M.xf(m, [x, 0.95, z]), mid = scl(add(a, b), 0.5);
          if (paths.some(q => len(sub(q.mid, mid)) < p.radius * 2.15)) continue; i++;
          const L = len(sub(b, a)), n = Math.floor(L / p.sarcomere), off = (L - n * p.sarcomere) / 2, base = at(mid, R);
          light.push({ geo: cyl, m: M.mul(base, M.trs([0, 0, 0], [0, 0, 0], [p.radius * 0.94, L, p.radius * 0.94])) });
          for (let k = 0; k < n; k++) { const s = -L / 2 + off + (k + 0.5) * p.sarcomere; dark.push({ geo: cyl, m: M.mul(base, M.trs([0, s, 0], [0, 0, 0], [p.radius, p.sarcomere * 0.62, p.radius])) }); }
          for (let k = 0; k <= n; k++) { const s = -L / 2 + off + k * p.sarcomere; zl.push({ geo: cyl, m: M.mul(base, M.trs([0, s, 0], [0, 0, 0], [p.radius * 1.04, 0.07, p.radius * 1.04])) }); }
          paths.push({ a, b, mid, r: p.radius, off, n });
          for (let k = 0; k <= 8; k++) inst.push([add(a, scl(sub(b, a), k / 8)), p.radius * 1.5]);
        }
        p._paths = paths; p._sarc = p.sarcomere; p._inst = inst;
        return light.length ? [mesh(GEO.merge(light), null, mix2(p.color, 0.45), { spec: 0.2 }), mesh(GEO.merge(dark), null, p.color, { spec: 0.3 }), mesh(GEO.merge(zl), null, '#7a2f3b')] : [];
      }, pick: 'instances'
    },
    dna: {
      label: 'DNA (double helix)', cat: 'DNA', icon: '🧬', color: '#58c4dd',
      defaults: Object.assign({}, (window.PsiDNA || {}).DEFAULTS, { name: 'DNA', show: 1.6, dpos: [0, 0, 0], inCell: true, anchors: true, pdb: '', title: '', axis: null, theta: null, partners: null }),
      fields: [
        ['path', 'Shape', 'select', [['straight', 'Straight (or bent)'], ['circle', 'Circle (plasmid, minicircle)'], ['wrap', 'Wrapped (round a histone, or any coil)'], ['supercoil', 'Supercoiled (solenoid)'], ['nucleosomes', 'Beads on a string (nucleosomes)'], ['curve', 'Along a curve'], ['custom', 'As in the PDB structure']]],
        ['curveName', 'Curve', 'select', [['s', 'S-bend'], ['arc', 'Arch'], ['wave', 'Wave'], ['loop', 'Loop'], ['spiral', 'Spiral'], ['hook', 'Hook']], p => p.path === 'curve'], ['curl', 'Follow the curve (0 = straight)', 'num', [0, 1, 0.01], p => p.path === 'curve'],
        ['bend', 'Bend (°)', 'num', [-360, 360, 1], p => p.path === 'straight' || p.path === 'bend'],
        ['wrapR', 'Wrap radius (Å)', 'num', [10, 200, 0.5], p => p.path === 'wrap' || p.path === 'supercoil'], ['wrapPitch', 'Rise per turn of the wrap (Å)', 'num', [0, 250, 0.5], p => p.path === 'wrap' || p.path === 'supercoil'],
        ['hand', 'Wrap direction', 'select', [['left', 'Left-handed (as on nucleosomes)'], ['right', 'Right-handed']], p => p.path === 'wrap' || p.path === 'supercoil'],
        ['linker', 'Linker DNA between nucleosomes (bp)', 'num', [0, 120, 1], p => p.path === 'nucleosomes'],
        ['style', 'Look', 'select', [['atoms', 'Space-filling (Goodsell)'], ['cartoon', 'Cartoon (backbone and bases)'], ['ladder', 'Twisted ladder (textbook)']]],
        ['colorBy', 'Colour by', 'select', [['base', 'Base (A, T, G, C)'], ['strand', 'Strand'], ['mono', 'Plain']]],
        ['c1', 'Strand 1 colour (5′ → 3′)', 'color'], ['c2', 'Strand 2 colour', 'color'],
        ['show1', 'Show strand 1', 'bool'], ['show2', 'Show strand 2', 'bool'], ['hbonds', 'Hydrogen bonds (cartoon and ladder)', 'bool'],
        ['bubble', 'Bubble: strands apart in the middle (transcription, melting)', 'bool'], ['bubbleAt', 'Bubble position (start → end)', 'num', [0, 1, 0.01], p => p.bubble], ['bubbleLen', 'Bubble length (bp)', 'num', [2, 120, 1], p => p.bubble], ['bubbleOpen', 'Bubble open', 'num', [0, 1, 0.01], p => p.bubble],
        ['fork', 'Fork: strands apart from here to the end (replication)', 'bool'], ['forkAt', 'Fork position (start → end)', 'num', [0, 1, 0.01], p => p.fork], ['forkOpen', 'Fork open', 'num', [0, 1, 0.01], p => p.fork], ['forkAngle', 'Fork angle (°)', 'num', [10, 170, 1], p => p.fork],
        ['twist', 'Twist (1 = B-DNA, 0 = flat ladder)', 'num', [0, 1.5, 0.01]], ['apart', 'Strands apart along their whole length (Å)', 'num', [0, 120, 1]],
        ['copyAt', 'Copying: how far it has got (1 = not started, 0 = all copied)', 'num', [0, 1, 0.01]], ['c3', 'New strands colour', 'color'], ['riders', 'Show the proteins doing the work (polymerase, helicase)', 'bool'], ['riderColor', 'Polymerase colour', 'color', null, p => p.riders !== false],
        ['grow', 'Built so far (share of base pairs)', 'num', [0, 1, 0.01]], ['phase', 'Turn the helix (°)', 'num', [-180, 180, 1]],
        ['anchors', 'Label its parts (grooves, backbone, base pairs…)', 'bool'],
        ['inCell', 'Also show it in the cell view (magnified)', 'bool'], ['show', 'Size in the cell view (µm per 100 bp)', 'num', [0.1, 8, 0.05], p => p.inCell]],
      build(p) {
        if (!window.PsiDNA || p.inCell === false) { p._inst = []; return []; }
        const m = window.PsiDNA.build(p), k = p.show / (100 * window.PsiDNA.RISE), MM = M.trs(p.pos || [0, 0, 0], p.rot || [0, 0, 0], [k, k, k]);
        p._model = m; p._mm = MM; p._k = k;
        p._inst = m.frames.filter((_, i) => i % 6 === 0).map(f => [M.xf(MM, f.o), Math.max(0.15, 10 * k)]);
        return dnaItems(m, MM, k, p.partners);
      }, pick: 'instances'
    },
    label: { label: 'Label only', cat: 'Other', icon: '🏷', color: '#ffffff', defaults: {}, fields: [], build(p) { p._inst = [[p.pos, 0.3]]; return [spheres([[...p.pos, 0.12, 1, 1, 1]])]; } }
  };
  // turn a DNA model (in Å) into things the 3D view can draw, moved by MM and scaled by k
  function dnaItems(m, MM, k, partners) {
    const out = [], sp = [];
    for (const s of m.spheres) sp.push([...M.xf(MM, s), s[3] * k, ...rgb(s[4])]);
    if (partners && window.PsiDNA) for (const s of window.PsiDNA.partnerSpheres(partners)) sp.push([...M.xf(MM, s), s[3] * k, ...rgb(s[4])]);
    if (sp.length) out.push(Object.assign(spheres(sp), { outline: 0.12 }));
    const byCol = new Map(), put = (c, g) => { if (!byCol.has(c)) byCol.set(c, []); byCol.get(c).push({ geo: g }); };
    for (const t of m.tubes) if (t.pts.length > 1) put(t.c, GEO.tube(smoothPath(t.pts.map(q => M.xf(MM, q)), 3), t.r * k, 8));
    for (const s of m.sticks) put(s[7], GEO.tube([M.xf(MM, s.slice(0, 3)), M.xf(MM, s.slice(3, 6))], s[6] * k, 6));
    for (const [c, list] of byCol) out.push(mesh(GEO.merge(list), null, c, { spec: 0.35 }));
    return out;
  }
  function mix2(hex, k) { const a = parseInt(hex.slice(1), 16); return '#' + [16, 8, 0].map(s => Math.round(((a >> s) & 255) * (1 - k) + 255 * k).toString(16).padStart(2, '0')).join(''); }
  function blobs(p, env, inner) {
    const r = rng(p.seed || 19), list = [], dots = [], inst = [];
    for (let i = 0; i < p.count; i++) {
      let w; if (p.where === 'membrane') { const [q] = env.surface(r, 0.93); w = q; if (env.occ.some(([o, rr]) => len(sub(o, w)) < rr + p.radius)) continue; env.occ.push([w, p.radius]); } else w = p.count === 1 ? p.pos : freeSpot(env, p.radius, r); if (!w) continue;
      inst.push([w, p.radius]); list.push({ geo: sphGeo, m: M.trs(w, [0, 0, 0], [p.radius, p.radius * (0.85 + r() * 0.3), p.radius]) });
      if (inner) for (let k = 0; k < 6; k++) dots.push([...add(w, scl(randDir(r), p.radius * 0.5 * r())), p.radius * 0.18, ...rgb(inner)]);
    }
    p._inst = inst;
    const out = list.length ? [mesh(GEO.merge(list), null, p.color, { spec: 0.4, inside: 0.6 })] : []; if (dots.length) out.push(spheres(dots)); return out;
  }

  // ---------- templates ----------
  let N = 0; const pid = () => 'p' + Date.now().toString(36) + (N++).toString(36);
  function part(type, o) { const T = TYPES[type]; return Object.assign({ id: pid(), type, name: T.label, color: T.color, pos: [0, 0, 0], rot: [0, 0, 0], size: [1, 1, 1], seed: 1 + Math.floor(Math.random() * 9999), label: true, hidden: false }, JSON.parse(JSON.stringify(T.defaults || {})), o || {}); }
  const TEMPLATES = {
    animal: { label: 'Animal cell', icon: '🔬', make: () => [
      part('membrane', { name: 'Cell membrane', shape: 'round', size: [11, 7.5, 9] }),
      part('nucleus', { pos: [-1.2, 0.4, 0], size: [3.3, 3.0, 3.1] }),
      part('rer', { name: 'Rough endoplasmic reticulum', pos: [2, 0.3, 0.5] }),
      part('ser', { name: 'Smooth endoplasmic reticulum', pos: [2.6, -2.8, 3], size: [2, 1.2, 1.8] }),
      part('golgi', { name: 'Golgi apparatus', pos: [5.6, 1.6, 0.6], rot: [0, 0, -70] }),
      part('centrosome', { pos: [3.2, 3.2, -0.5] }),
      part('mito', { name: 'Mitochondria', count: 14 }), part('lysosome', { name: 'Lysosomes', count: 8 }), part('peroxisome', { name: 'Peroxisomes', count: 6 }), part('vesicle', { name: 'Vesicles', count: 24 }),
      part('ribosomes', { name: 'Ribosomes', count: 1400 }), part('microtubules', { count: 36 }), part('actin', { name: 'Actin cortex', count: 120 }),
      part('protein', { name: 'GLUT1', pdb: '4PYP', title: 'GLUT1 (glucose transporter)', count: 40, color: '#58c4dd' }),
      part('protein', { name: 'Aquaporin-1', pdb: '1J4N', title: 'Aquaporin-1 (water channel)', count: 30, color: '#5cd0b3' })] },
    plant: { label: 'Plant cell', icon: '🌿', make: () => [
      part('membrane', { name: 'Cell membrane', shape: 'box', size: [11, 7, 7], ruffle: 0 }), part('wall', { name: 'Cell wall' }),
      part('vacuole', { name: 'Central vacuole', pos: [0.8, 0, 0], size: [7.2, 4.6, 4.6] }),
      part('nucleus', { pos: [-7.6, 2.6, 2.4], size: [2.4, 2.2, 2.3] }),
      part('rer', { name: 'Rough endoplasmic reticulum', pos: [-5.6, 1.5, 3.2], spread: 55, sheets: 3 }),
      part('golgi', { name: 'Golgi apparatus', pos: [-7.2, -3.6, 3.6], width: 1.6, rot: [0, 0, 30] }),
      part('chloroplast', { name: 'Chloroplasts', count: 18 }), part('mito', { name: 'Mitochondria', count: 8, length: 1.4, radius: 0.35 }), part('peroxisome', { name: 'Peroxisomes', count: 5 }),
      part('ribosomes', { name: 'Ribosomes', count: 900 }),
      part('protein', { name: 'Rubisco', pdb: '8RUC', title: 'Rubisco', where: 'cytoplasm', count: 30, color: '#83c167' })] },
    bacterium: { label: 'Bacterium (E. coli)', icon: '🦠', make: () => [
      part('membrane', { name: 'Cell membrane', shape: 'rod', size: [3, 0.75, 0.75], ruffle: 0, opacity: 0.2 }), part('wall', { name: 'Cell wall and outer membrane', gap: 0.08, opacity: 0.3, color: '#b5c99a' }),
      part('nucleoid', { name: 'Nucleoid (DNA)', size: [1.4, 0.38, 0.38] }), part('plasmid', { name: 'Plasmids', count: 3, radius: 0.09 }),
      part('ribosomes', { name: 'Ribosomes', count: 700, radius: 0.025 }), part('flagellum', { name: 'Flagella', count: 4, length: 7 }), part('pili', { name: 'Pili', count: 45, length: 0.6 }),
      part('protein', { name: 'OmpF porin', pdb: '2OMF', title: 'OmpF porin', count: 50, show: 0.09, color: '#f0ac5f' })] },
    endothelial: { label: 'BBB endothelial cell', icon: '🧠', make: () => [
      part('membrane', { name: 'Cell membrane', shape: 'flat', size: [24, 2.2, 9], ruffle: 0.02, opacity: 0.18 }),
      part('nucleus', { pos: [-1, 0.25, 0], size: [5.2, 1.35, 3.0] }),
      part('rer', { name: 'Rough endoplasmic reticulum', pos: [4, 0, 1.5], sheets: 2, spread: 40 }),
      part('golgi', { name: 'Golgi apparatus', pos: [7, 0.1, -1.5], width: 1.6, rot: [90, 0, 0] }),
      part('mito', { name: 'Mitochondria (many, for active transport)', count: 26, length: 1.6, radius: 0.32 }),
      part('vesicle', { name: 'Vesicles (few: little transcytosis)', count: 6, radius: 0.08 }),
      part('ribosomes', { name: 'Ribosomes', count: 900, radius: 0.04 }), part('actin', { name: 'Actin cortex', count: 160 }),
      part('junction', { name: 'Tight junctions', strands: 3 }),
      part('protein', { name: 'GLUT1', pdb: '4PYP', title: 'GLUT1 (glucose transporter)', count: 50, color: '#58c4dd' }),
      part('protein', { name: 'P-glycoprotein', pdb: '4M1M', title: 'P-glycoprotein (efflux pump, ABCB1)', count: 30, color: '#fc6255' }),
      part('protein', { name: 'Transferrin receptor', pdb: '1CX8', title: 'Transferrin receptor', count: 18, color: '#9a72ac', where: 'membrane' }),
      part('protein', { name: 'Claudin (tight-junction protein)', pdb: '4P79', title: 'Claudin-15 (stand-in for claudin-5)', where: 'junction', count: 60, show: 0.16, color: '#ef476f' })] },
    neuron: { label: 'Neuron (motor neuron)', icon: '🧠', make: () => [
      part('membrane', { name: 'Cell body (soma)', shape: 'round', size: [6, 5.4, 5], ruffle: 0.02, color: '#c3b1f0', opacity: 0.2 }),
      part('nucleus', { pos: [0.3, 0.3, 0], size: [2.4, 2.3, 2.3], color: '#7f63c9' }),
      part('rer', { name: 'Nissl bodies (rough ER)', pos: [-2, -1.6, 0], sheets: 4, spread: 120 }),
      part('golgi', { name: 'Golgi apparatus', pos: [2.3, 2.4, 0.4], width: 1.4, rot: [0, 0, -25] }),
      part('mito', { name: 'Mitochondria', count: 12, length: 1.1, radius: 0.24 }), part('vesicle', { name: 'Vesicles', count: 12, radius: 0.1 }),
      part('ribosomes', { name: 'Ribosomes', count: 500, radius: 0.04 }),
      part('neurite', { name: 'Dendrites', kind: 'dendrite', count: 6, length: 24, thickness: 1.3, branching: 3, dir: 'left', spread: 170, color: '#c3b1f0' }),
      part('neurite', { name: 'Axon', kind: 'axon', count: 1, length: 75, thickness: 0.6, branching: 0, dir: 'right', spread: 8, myelin: true, internode: 8, tips: 'bouton', color: '#c3b1f0' }),
      part('protein', { name: 'Voltage-gated Na⁺ channel (Nav1.7)', pdb: '6J8G', title: 'Nav1.7 sodium channel', count: 40, color: '#fc6255' }),
      part('protein', { name: 'Na⁺/K⁺ pump', pdb: '3WGU', title: 'Na⁺,K⁺-ATPase', count: 30, color: '#f4c95d' })] },
    astrocyte: { label: 'Astrocyte', icon: '✳', make: () => [
      part('membrane', { name: 'Cell body', shape: 'round', size: [4.2, 3.8, 3.8], ruffle: 0.04, color: '#9fd8b8', opacity: 0.22 }),
      part('nucleus', { pos: [0, 0.1, 0], size: [2, 1.7, 1.8], color: '#5f9e7f' }),
      part('rer', { name: 'Rough endoplasmic reticulum', pos: [1.5, -1, 0], sheets: 2, spread: 80 }),
      part('mito', { name: 'Mitochondria', count: 8, length: 0.9, radius: 0.2 }), part('ribosomes', { name: 'Ribosomes', count: 250, radius: 0.04 }),
      part('neurite', { name: 'Processes', kind: 'process', count: 10, length: 16, thickness: 0.9, branching: 3, dir: 'all', color: '#9fd8b8' }),
      part('neurite', { name: 'End-feet (on a blood vessel)', kind: 'process', count: 3, length: 18, thickness: 0.9, branching: 1, dir: 'down', spread: 60, tips: 'endfoot', color: '#9fd8b8' }),
      part('protein', { name: 'Aquaporin-4', pdb: '3GD8', title: 'Aquaporin-4 (water channel)', count: 40, color: '#5cd0b3' })] },
    microglia: { label: 'Microglia', icon: '🕸', make: () => [
      part('membrane', { name: 'Cell body', shape: 'round', size: [3.2, 2.5, 2.8], ruffle: 0.05, color: '#f2b880', opacity: 0.22 }),
      part('nucleus', { pos: [0, 0, 0], size: [1.9, 1.15, 1.3], color: '#b5651d', nucleolus: false }),
      part('lysosome', { name: 'Lysosomes', count: 9, radius: 0.22 }), part('mito', { name: 'Mitochondria', count: 6, length: 0.8, radius: 0.18 }),
      part('neurite', { name: 'Ramified processes', kind: 'process', count: 7, length: 22, thickness: 0.5, branching: 4, dir: 'all', color: '#f2b880' })] },
    pericyte: { label: 'Pericyte', icon: '〰', make: () => [
      part('membrane', { name: 'Cell body', shape: 'spindle', size: [6, 1.8, 2.2], ruffle: 0, color: '#e9b0c4', opacity: 0.22 }),
      part('nucleus', { pos: [0, 0.1, 0], size: [2.6, 0.9, 1.1], color: '#a35d7a' }),
      part('mito', { name: 'Mitochondria', count: 6, length: 0.8, radius: 0.18 }), part('ribosomes', { name: 'Ribosomes', count: 200, radius: 0.04 }),
      part('neurite', { name: 'Processes (wrapping the capillary)', kind: 'process', count: 4, length: 26, thickness: 0.7, branching: 2, dir: 'all', color: '#e9b0c4' })] },
    rbc: { label: 'Red blood cell', icon: '🩸', make: () => [
      part('membrane', { name: 'Cell membrane', shape: 'biconcave', size: [3.9, 1.25, 3.9], ruffle: 0, color: '#e5383b', opacity: 0.5 }),
      part('actin', { name: 'Spectrin–actin skeleton', count: 110, color: '#ffb3b3' }),
      part('protein', { name: 'Haemoglobin', pdb: '4HHB', title: 'Haemoglobin', where: 'cytoplasm', count: 90, show: 0.1, color: '#9d0208' }),
      part('protein', { name: 'Band 3 (anion exchanger)', pdb: '4YZF', title: 'Band 3 anion exchanger', count: 50, show: 0.12, color: '#f4c95d' }),
      part('protein', { name: 'Aquaporin-1', pdb: '1J4N', title: 'Aquaporin-1 (water channel)', count: 30, show: 0.1, color: '#5cd0b3' })] },
    neutrophil: { label: 'Neutrophil (white blood cell)', icon: '⚪', make: () => [
      part('membrane', { name: 'Cell membrane', shape: 'round', size: [6, 5.8, 5.8], ruffle: 0.08, color: '#b8c0ff', opacity: 0.18 }),
      part('nucleus', { name: 'Nucleus (lobed)', pos: [-2, 0.7, 0], size: [1.5, 1.2, 1.2], nucleolus: false, color: '#6a4c93' }),
      part('nucleus', { name: 'Nucleus lobe', label: false, pos: [0.1, 1.5, 0.3], size: [1.4, 1.2, 1.2], nucleolus: false, color: '#6a4c93' }),
      part('nucleus', { name: 'Nucleus lobe', label: false, pos: [2.1, 0.3, -0.2], size: [1.4, 1.2, 1.2], nucleolus: false, color: '#6a4c93' }),
      part('vesicle', { name: 'Specific granules', count: 60, radius: 0.16, color: '#e0aaff' }),
      part('lysosome', { name: 'Azurophil granules (lysosomes)', count: 22, radius: 0.22, color: '#c1121f' }),
      part('mito', { name: 'Mitochondria', count: 5, length: 0.8, radius: 0.18 }), part('golgi', { name: 'Golgi apparatus', pos: [0, -2.2, 0.5], width: 1.3 }),
      part('actin', { name: 'Actin cortex', count: 140 })] },
    muscle: { label: 'Skeletal muscle fibre', icon: '💪', make: () => [
      part('membrane', { name: 'Sarcolemma (cell membrane)', shape: 'cylinder', size: [3.6, 24, 3.6], rot: [0, 0, 90], ruffle: 0, color: '#f3a5ab', opacity: 0.2 }),
      part('nucleus', { name: 'Nuclei (many, at the edge)', pos: [-16, 3.05, 0], size: [2.4, 0.6, 1.1], color: '#7b2d8b' }),
      part('nucleus', { name: 'Nucleus', label: false, pos: [-5, -3.05, 0.4], size: [2.4, 0.6, 1.1], color: '#7b2d8b' }),
      part('nucleus', { name: 'Nucleus', label: false, pos: [6, 3.05, -0.4], size: [2.4, 0.6, 1.1], color: '#7b2d8b' }),
      part('nucleus', { name: 'Nucleus', label: false, pos: [17, -3.05, 0], size: [2.4, 0.6, 1.1], color: '#7b2d8b' }),
      part('myofibril', { name: 'Myofibrils', count: 34, radius: 0.42 }),
      part('mito', { name: 'Mitochondria', count: 36, length: 1.1, radius: 0.2 }),
      part('ser', { name: 'Sarcoplasmic reticulum', pos: [0, 0, 0], size: [19, 2.4, 2.4], tubes: 28 })] },
    epithelial: { label: 'Gut epithelial cell (enterocyte)', icon: '🧱', make: () => [
      part('membrane', { name: 'Cell membrane', shape: 'column', size: [3.4, 10, 3.4], ruffle: 0, color: '#f7c59f', opacity: 0.2 }),
      part('nucleus', { pos: [0, -3.8, 0], size: [1.5, 2.5, 1.5], color: '#9b5de5' }),
      part('rer', { name: 'Rough endoplasmic reticulum', pos: [0, 2, 0], sheets: 3, spread: 55 }),
      part('golgi', { name: 'Golgi apparatus', pos: [0, 1.6, 0.6], width: 1.6 }),
      part('mito', { name: 'Mitochondria', count: 22, length: 1.4, radius: 0.28 }), part('vesicle', { name: 'Vesicles', count: 12 }),
      part('ribosomes', { name: 'Ribosomes', count: 500, radius: 0.04 }),
      part('microvilli', { name: 'Microvilli (brush border)', count: 260, length: 1.2, radius: 0.06, side: 'top' }),
      part('junction', { name: 'Tight junctions', strands: 3, height: 0.86 }), part('actin', { name: 'Actin cortex', count: 120 }),
      part('protein', { name: 'Na⁺/K⁺ pump', pdb: '3WGU', title: 'Na⁺,K⁺-ATPase', count: 30, color: '#f4c95d' })] },
    ciliated: { label: 'Ciliated airway cell', icon: '🌾', make: () => [
      part('membrane', { name: 'Cell membrane', shape: 'column', size: [3.2, 9, 3.2], ruffle: 0, color: '#bde0fe', opacity: 0.2 }),
      part('nucleus', { pos: [0, -3, 0], size: [1.5, 2.2, 1.5], color: '#6c63ff' }),
      part('mito', { name: 'Mitochondria (near the cilia)', count: 18, length: 1.2, radius: 0.25 }), part('golgi', { name: 'Golgi apparatus', pos: [0, 1.2, 0.4], width: 1.4 }),
      part('ribosomes', { name: 'Ribosomes', count: 400, radius: 0.04 }),
      part('microvilli', { name: 'Cilia', kind: 'cilia', count: 110, length: 6, radius: 0.1, side: 'top', color: '#8ecae6' }),
      part('junction', { name: 'Tight junctions', strands: 3, height: 0.86 })] },
    adipocyte: { label: 'Fat cell (adipocyte)', icon: '🟡', make: () => [
      part('membrane', { name: 'Cell membrane', shape: 'round', size: [12, 11, 11], ruffle: 0.01, color: '#f6e7a8', opacity: 0.14 }),
      part('vacuole', { name: 'Lipid droplet', pos: [0.6, 0, 0], size: [10.4, 9.6, 9.6], color: '#ffd166', opacity: 0.75 }),
      part('nucleus', { name: 'Nucleus (pushed to the edge)', pos: [-11.1, 1.5, 0], size: [0.6, 2.4, 2], color: '#9b7fd4', nucleolus: false }),
      part('mito', { name: 'Mitochondria', count: 6, length: 0.9, radius: 0.2 })] },
    yeast: { label: 'Yeast (budding yeast)', icon: '🍞', make: () => [
      part('membrane', { name: 'Cell membrane', shape: 'round', size: [2.5, 2.2, 2.2], ruffle: 0, color: '#e9c46a', opacity: 0.2 }), part('wall', { name: 'Cell wall', gap: 0.12, color: '#bc8a5f' }),
      part('nucleus', { pos: [-0.6, 0.4, 0], size: [0.75, 0.7, 0.7] }),
      part('vacuole', { name: 'Vacuole', pos: [0.8, -0.3, 0], size: [0.85, 0.8, 0.8], opacity: 0.45 }),
      part('mito', { name: 'Mitochondria', count: 4, length: 0.8, radius: 0.14 }), part('ribosomes', { name: 'Ribosomes', count: 350, radius: 0.03 })] },
    dna: { label: 'DNA workbench', icon: '🧬', view: 'dna', make: () => [
      part('dna', { name: 'DNA double helix', seq: 'ATGCGTACGTTAGCCTAGGCATCGATCGGATCCTAGCTAGGCTAACG', style: 'cartoon', inCell: false })] },
    replication: { label: 'Replication fork', icon: '🍴', view: 'dna', make: () => [
      part('dna', { name: 'Replicating DNA', seq: 'GATTACAGCTAGCATCGGATCCATGCAAGCTTGCATGCCTGCAGGTCGACTCTAGAGGATCCCCGGGTACC', style: 'cartoon', fork: true, forkAt: 0.42, forkOpen: 1, forkAngle: 55, inCell: false })] },
    empty: { label: 'Empty: just a membrane', icon: '◯', make: () => [part('membrane', { name: 'Cell membrane' })] }
  };
  window.CellaParts = { TYPES, TEMPLATES, SHAPES, BIC, dnaItems, part, envOf, modelOf, rigidOf, insideUnit, surfaceUnit, alignY, randDir };
})();
