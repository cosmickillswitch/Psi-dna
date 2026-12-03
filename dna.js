/* PsiDNA: one DNA engine shared by Cella and Psi Phi Studio.
   A double helix is built from a sequence along a path (straight, bent, circular, wrapped, beads on a string, or the
   real path of the DNA in a PDB structure). Bubbles and forks pull the strands apart and unwind them; strands can be
   hidden; the DNA can be "grown" base pair by base pair. Everything is in ångströms (Å), with B-DNA's real numbers:
   3.38 Å rise and 34.3° twist per base pair (10.5 per turn), phosphates 8.9 Å from the axis. The output is plain
   spheres, sticks and tubes, so each app draws it with its own 3D engine. */
(function () {
  'use strict';
  const RISE = 3.38, TWIST = 34.3, RP = 8.9, RS = 7.6, RC = 6.6, PHI = 140, D2R = Math.PI / 180;
  const BASE = { A: { c: '#3cb44b', pur: 1, pair: 'T', name: 'Adenine' }, T: { c: '#e6194b', pair: 'A', name: 'Thymine' }, G: { c: '#f5b700', pur: 1, pair: 'C', name: 'Guanine' }, C: { c: '#4363d8', pair: 'G', name: 'Cytosine' }, U: { c: '#f58231', pair: 'A', name: 'Uracil' }, N: { c: '#9aa3b0', pair: 'N', name: 'Any base' } };
  const DEFAULTS = {
    seq: 'ATGCGTACGTTAGCCTAGGCATCGATCGGATCCTAGCTAGGCTAACGTTGCATGCAAGCTTGCA', lead: 0,
    path: 'straight', bend: 0, wrapR: 41.9, wrapPitch: 25.9, linker: 30, hand: 'left',
    style: 'atoms', colorBy: 'base', c1: '#58c4dd', c2: '#9a72ac', show1: true, show2: true, hbonds: true, grow: 1,
    bubble: false, bubbleAt: 0.5, bubbleLen: 14, bubbleOpen: 1, fork: false, forkAt: 0.5, forkOpen: 1, forkAngle: 50, phase: 0,
    twist: 1, apart: 0, copyAt: 1, c3: '#f0ac5f', riders: true, riderColor: '#c77dff', helicaseColor: '#f4c95d', riderBeads: null, curve: null, curveName: 's', curl: 1
  };
  // ready-made curves, in units of the DNA's length (x along it)
  const CURVES = {
    s: [[-0.5, 0, 0], [-0.22, 0.12, 0], [0.05, -0.12, 0], [0.28, 0.1, 0], [0.5, 0, 0]],
    arc: [[-0.42, -0.18, 0], [-0.22, 0.08, 0], [0, 0.17, 0], [0.22, 0.08, 0], [0.42, -0.18, 0]],
    wave: [[-0.5, 0, 0], [-0.33, 0.08, 0], [-0.17, -0.08, 0], [0, 0.08, 0], [0.17, -0.08, 0], [0.33, 0.08, 0], [0.5, 0, 0]],
    loop: [[-0.5, -0.1, 0], [-0.18, -0.1, 0], [0.06, 0.02, 0.05], [0.02, 0.24, 0.1], [-0.18, 0.12, 0.1], [-0.06, -0.1, 0.05], [0.2, -0.1, 0], [0.5, -0.1, 0]],
    spiral: [[-0.3, 0, 0.12], [-0.2, 0.12, 0], [-0.1, 0, -0.12], [0, -0.12, 0], [0.1, 0, 0.12], [0.2, 0.12, 0], [0.3, 0, -0.12]],
    hook: [[-0.5, 0, 0], [-0.1, 0, 0], [0.12, 0.05, 0], [0.18, 0.2, 0], [0.05, 0.3, 0]]
  };
  // a ready-made curve, scaled so the DNA exactly fills it
  function curvePreset(name, nbp) { const L = nbp * 3.38, base = (CURVES[name] || CURVES.s).map(p => p.map(v => v * 100)), k = L / Math.max(1, curvePoints(base, 1).length - 1); return base.map(p => p.map(v => Math.round(v * k * 10) / 10)); }
  // a smooth curve through the control points (centripetal Catmull–Rom), then evenly spaced every 1 Å
  function curvePoints(ctrl, curl) {
    let P = ctrl.map(p => p.slice());
    if (curl < 1) { const cum = [0]; for (let i = 1; i < P.length; i++) cum.push(cum[i - 1] + len(sub(P[i], P[i - 1]))); const c = P.reduce((a, p) => add(a, p), [0, 0, 0]).map(v => v / P.length), T = cum[cum.length - 1]; P = P.map((p, i) => add(scl([c[0] + cum[i] - T / 2, c[1], c[2]], 1 - curl), scl(p, curl))); }
    const dense = [P[0]];
    for (let i = 0; i < P.length - 1; i++) {
      const p0 = P[Math.max(0, i - 1)], p1 = P[i], p2 = P[i + 1], p3 = P[Math.min(P.length - 1, i + 2)];
      const t01 = Math.pow(len(sub(p1, p0)) || 1e-3, 0.5), t12 = Math.pow(len(sub(p2, p1)) || 1e-3, 0.5), t23 = Math.pow(len(sub(p3, p2)) || 1e-3, 0.5);
      const m1 = scl(add(sub(scl(sub(p1, p0), 1 / t01), scl(sub(p2, p0), 1 / (t01 + t12))), scl(sub(p2, p1), 1 / t12)), t12), m2 = scl(add(sub(scl(sub(p2, p1), 1 / t12), scl(sub(p3, p1), 1 / (t12 + t23))), scl(sub(p3, p2), 1 / t23)), t12);
      const steps = Math.max(4, Math.ceil(len(sub(p2, p1)) / 2));
      for (let k = 1; k <= steps; k++) { const t = k / steps, t2 = t * t, t3 = t2 * t; dense.push(add(add(scl(p1, 2 * t3 - 3 * t2 + 1), scl(m1, t3 - 2 * t2 + t)), add(scl(p2, -2 * t3 + 3 * t2), scl(m2, t3 - t2)))); }
    }
    const out = [dense[0]]; let acc = 0;
    for (let i = 1; i < dense.length; i++) { let a = dense[i - 1]; const b = dense[i]; let d = len(sub(b, a)); while (acc + d >= 1) { const t = (1 - acc) / d; a = add(a, scl(sub(b, a), t)); out.push(a); d = len(sub(b, a)); acc = 0; } acc += d; }
    return out;
  }
  function curveLength(ctrl) { const p = curvePoints(ctrl, 1); return p.length - 1; }
  // ---------- small vector maths ----------
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], scl = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const len = a => Math.hypot(a[0], a[1], a[2]), norm = a => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const clean = s => String(s || '').toUpperCase().replace(/[^ACGTUN]/g, '');
  const pairOf = b => (BASE[b] || BASE.N).pair;
  const revComp = s => clean(s).split('').reverse().map(b => b === 'U' ? 'A' : pairOf(b)).join('');
  function random(n, seed = Date.now()) { let s = (seed >>> 0) || 1, o = ''; for (let i = 0; i < n; i++) { s = (s * 16807) % 2147483647; o += 'ACGT'[s % 4]; } return o; }
  function shade(hex, k) { const n = parseInt(String(hex).slice(1), 16); const f = v => Math.round(k < 0 ? v * (1 + k) : v + (255 - v) * k); return '#' + [16, 8, 0].map(s => f((n >> s) & 255).toString(16).padStart(2, '0')).join(''); }

  // ---------- the path: a centre line with a frame (T along it, N and B across it) every 1 Å ----------
  // built by integrating curvature and torsion, so bends, circles and wraps are all exact
  function frenet(segs, L) {
    const pos = [], T = [], N = [], B = []; let p = [0, 0, 0], t = [1, 0, 0], n = [0, 1, 0], b = [0, 0, 1];
    const push = () => { pos.push(p); T.push(t); N.push(n); B.push(b); };
    push(); let s = 0;
    for (const sg of segs) {
      const steps = Math.max(1, Math.round(sg.len)), ds = sg.len / steps;
      for (let k = 0; k < steps && s < L + 2; k++, s += ds) {
        const kp = sg.k || 0, tp = sg.tau || 0;
        // a tiny rotation of the frame (exact for constant curvature and torsion over the step)
        const w = add(scl(b, kp), scl(t, tp)), wl = len(w);
        let nt = t, nn = n, nb = b;
        if (wl > 1e-9) { const ax = scl(w, 1 / wl), a = wl * ds, rot = v => { const c = Math.cos(a), sn = Math.sin(a); return add(add(scl(v, c), scl(cross(ax, v), sn)), scl(ax, dot(ax, v) * (1 - c))); }; nt = norm(rot(t)); nn = norm(rot(n)); nb = cross(nt, nn); }
        p = add(p, scl(add(t, nt), ds / 2)); t = nt; n = nn; b = nb; push();
      }
    }
    while (pos.length < L + 2) { p = add(p, t); push(); }
    return { pos, T, N, B };
  }
  // parallel-transport frames along given points (for the real path of DNA from a PDB structure)
  function framesAlong(pts) {
    const n = pts.length, T = [], N = [], B = [];
    for (let i = 0; i < n; i++) T.push(norm(sub(pts[Math.min(n - 1, i + 1)], pts[Math.max(0, i - 1)])));
    let nn = norm(cross(T[0], Math.abs(T[0][1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])); nn = norm(cross(nn, T[0]));
    for (let i = 0; i < n; i++) { if (i) { nn = sub(nn, scl(T[i], dot(nn, T[i]))); nn = norm(nn); } N.push(nn); B.push(cross(T[i], nn)); }
    return { pos: pts.map(p => p.slice()), T, N, B };
  }
  function helixSeg(R, pitch, len, hand) { const c = pitch / (2 * Math.PI), d = R * R + c * c; return { len, k: R / d, tau: (hand === 'right' ? 1 : -1) * c / d }; }
  function pathSegs(sp, L) {
    switch (sp.path) {
      case 'bend': { const a = (+sp.bend || 0) * D2R; return [{ len: L, k: L > 0 ? a / L : 0 }]; }
      case 'circle': return [{ len: L, k: 2 * Math.PI / L }];
      case 'wrap': return [helixSeg(+sp.wrapR || 41.9, +sp.wrapPitch || 25.9, L, sp.hand)];
      case 'supercoil': return [helixSeg(+sp.wrapR > 60 ? +sp.wrapR : 55, +sp.wrapPitch > 40 ? +sp.wrapPitch : 120, L, sp.hand === 'left' ? 'left' : 'right')];
      case 'nucleosomes': {
        // beads on a string: 147 bp wrapped 1.65 turns round each histone core, then a linker
        const segs = [], core = 147 * RISE, link = Math.max(0, +sp.linker || 0) * RISE; let s = 0, i = 0;
        while (s < L) { const a = Math.min(link / 2, L - s); if (a > 0) { segs.push({ len: a }); s += a; } if (s >= L) break; const w = Math.min(core, L - s); segs.push(helixSeg(41.9, 25.9, w, 'left')); s += w; if (s >= L) break; const b = Math.min(link / 2, L - s); if (b > 0) { segs.push({ len: b, k: 0.004, tau: 0.02 * (i++ % 2 ? 1 : -1) }); s += b; } }
        return segs;
      }
      default: { const a = (+sp.bend || 0) * D2R; return [{ len: L, k: L > 0 ? a / L : 0 }]; }
    }
  }
  // the centre of a frame for each base pair, including straight extensions beyond a PDB path
  function bpFrames(sp, Nbp) {
    if (sp.path === 'custom' && sp.axis && sp.axis.length > 1) {
      const F = framesAlong(sp.axis), M = F.pos.length, lead = Math.max(0, sp.lead | 0), out = [];
      for (let i = 0; i < Nbp; i++) {
        const j = i - lead;
        if (j < 0) out.push({ o: add(F.pos[0], scl(F.T[0], j * RISE)), t: F.T[0], n: F.N[0], b: F.B[0], th: sp.theta ? sp.theta[0] + j * TWIST : null });
        else if (j >= M) { const k = j - M + 1; out.push({ o: add(F.pos[M - 1], scl(F.T[M - 1], k * RISE)), t: F.T[M - 1], n: F.N[M - 1], b: F.B[M - 1], th: sp.theta ? sp.theta[M - 1] + k * TWIST : null }); }
        else out.push({ o: F.pos[j], t: F.T[j], n: F.N[j], b: F.B[j], th: sp.theta ? sp.theta[j] : null });
      }
      return out;
    }
    if (sp.path === 'curve') {
      const ctrl = sp.curve && sp.curve.length > 1 ? sp.curve : curvePreset(sp.curveName || 's', Nbp);
      const pts = curvePoints(ctrl, Math.max(0, Math.min(1, sp.curl == null ? 1 : +sp.curl))), F = framesAlong(pts), M = pts.length, out = [];
      for (let i = 0; i < Nbp; i++) { const s = (i + 0.5) * RISE, j = Math.min(M - 1, Math.round(s)), over = s - (M - 1); out.push({ o: over > 0 ? add(F.pos[M - 1], scl(F.T[M - 1], over)) : F.pos[j], t: F.T[j], n: F.N[j], b: F.B[j], th: null }); }
      return out;
    }
    const L = Nbp * RISE, F = frenet(pathSegs(sp, L), L), out = [];
    for (let i = 0; i < Nbp; i++) { const s = Math.min(F.pos.length - 1, Math.round((i + 0.5) * RISE)); out.push({ o: F.pos[s], t: F.T[s], n: F.N[s], b: F.B[s], th: null }); }
    // centre it
    const c = out.reduce((a, f) => add(a, f.o), [0, 0, 0]).map(v => v / Math.max(1, out.length));
    for (const f of out) f.o = sub(f.o, c);
    return out;
  }

  // ---------- building ----------
  function build(spec) {
    const sp = Object.assign({}, DEFAULTS, spec || {}), seq = clean(sp.seq) || 'A', N = seq.length;
    const F = bpFrames(sp, N);
    // how open each base pair is (0 paired, 1 fully apart), and which way the strands go
    const open = new Float32Array(N), sep = new Float32Array(N), regs = [];
    if (sp.bubble) { const c = sp.bubbleAt * (N - 1), h = Math.max(1, sp.bubbleLen / 2); regs.push({ kind: 'bubble', c, from: c - h, to: c + h }); for (let i = 0; i < N; i++) { const o = sp.bubbleOpen * smooth(c - h - 1.5, c - h + 1.5, i) * (1 - smooth(c + h - 1.5, c + h + 1.5, i)); open[i] = Math.max(open[i], o); sep[i] = Math.max(sep[i], o * Math.min(26, 5 + 0.55 * RISE * Math.min(i - (c - h) + 1, c + h - i + 1))); } }
    if (sp.fork) { const a = sp.forkAt * (N - 1); regs.push({ kind: 'fork', c: a }); const tn = Math.tan(Math.max(5, Math.min(170, sp.forkAngle)) / 2 * D2R); for (let i = 0; i < N; i++) { const o = sp.forkOpen * smooth(a - 1, a + 2, i); open[i] = Math.max(open[i], o); sep[i] = Math.max(sep[i], o * (5 + Math.max(0, i - a) * RISE * tn * sp.forkOpen)); } }
    // the twist of each step (opened DNA unwinds), giving each base pair's angle
    const tw = sp.twist == null ? 1 : +sp.twist, th = new Float32Array(N); let acc = +sp.phase || 0, unwind = 0;
    for (let i = 0; i < N; i++) {
      if (i) { const step = TWIST * tw * (1 - 0.85 * (open[i] + open[i - 1]) / 2); acc += step; unwind += TWIST - step; }
      th[i] = F[i].th != null ? F[i].th - unwind : acc;
    }
    const dir = (f, a) => { const r = a * D2R; return add(scl(f.n, Math.cos(r)), scl(f.b, Math.sin(r))); };
    // the direction the strands are pulled apart in each region (strand 2 → strand 1 at its middle base pair), kept in the local frame
    const pull = new Array(N).fill(null);
    for (const r of regs) { const k = Math.max(0, Math.min(N - 1, Math.round(r.c))), a = Math.cos((th[k] - 20) * D2R) >= 0 ? 0 : 180; /* apart along ±N (up and down for a straight helix), strand 1 on the side it already sits */ for (let i = 0; i < N; i++) if (open[i] > 0 && (r.kind === 'bubble' ? i >= r.from - 2 && i <= r.to + 2 : i >= r.c - 2)) pull[i] = a; }
    const apart = Math.max(0, +sp.apart || 0), copyFrom = Math.round(Math.max(0, Math.min(1, sp.copyAt == null ? 1 : +sp.copyAt)) * N);
    const nt = [[], [], [], []], gap = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      // pulled apart: by a bubble or fork (along ±N), and by "apart" (strand 2 → strand 1, whatever the twist)
      const f = F[i], a = th[i], s = sep[i] / 2 + apart / 2;
      const d = pull[i] != null && sep[i] > 0.01 ? (apart ? norm(add(scl(dir(f, pull[i]), sep[i]), scl(dir(f, a - 20), apart))) : dir(f, pull[i])) : apart ? dir(f, a - 20) : null;
      gap[i] = s * 2; if (apart > 3) open[i] = Math.max(open[i], Math.min(1, apart / 8));
      const off1 = d ? scl(d, s) : [0, 0, 0], off2 = d ? scl(d, -s) : [0, 0, 0];
      const b1 = seq[i], b2 = b1 === 'U' ? 'A' : pairOf(b1);
      const c1 = add(add(f.o, scl(dir(f, a + 22), RC)), off1), c2 = add(add(f.o, scl(dir(f, a + PHI - 22), RC)), off2);
      const mid0 = add(f.o, scl(dir(f, a + 70), RC * Math.cos(48 * D2R)));     // where the pair meets when closed
      const toward = (c, other) => norm(sub(other, c));
      nt[0].push({ i, base: b1, P: add(add(f.o, scl(dir(f, a), RP)), add(off1, scl(f.t, -0.9))), S: add(add(f.o, scl(dir(f, a + 9), RS)), off1), C1: c1, to: toward(c1, add(mid0, scl(d || [0, 0, 0], 0))), open: open[i] });
      nt[1].push({ i, base: b2, P: add(add(f.o, scl(dir(f, a + PHI), RP)), add(off2, scl(f.t, 0.9))), S: add(add(f.o, scl(dir(f, a + PHI - 9), RS)), off2), C1: c2, to: toward(c2, mid0), open: open[i] });
      // closed pairs point at each other; open bases keep pointing where their partner was
      if (open[i] < 0.5) { nt[0][i].to = toward(c1, c2); nt[1][i].to = toward(c2, c1); }
      // copying: each separated strand gets a new partner, making two new double helices
      if (i >= copyFrom && gap[i] > 7) {
        const k1 = add(add(f.o, scl(dir(f, a + PHI - 22), RC)), off1), k2 = add(add(f.o, scl(dir(f, a + 22), RC)), off2);
        nt[2].push({ i, base: b2, P: add(add(f.o, scl(dir(f, a + PHI), RP)), add(off1, scl(f.t, 0.9))), S: add(add(f.o, scl(dir(f, a + PHI - 9), RS)), off1), C1: k1, to: toward(k1, c1), open: 0, copy: 1 });
        nt[3].push({ i, base: b1, P: add(add(f.o, scl(dir(f, a), RP)), add(off2, scl(f.t, -0.9))), S: add(add(f.o, scl(dir(f, a + 9), RS)), off2), C1: k2, to: toward(k2, c2), open: 0, copy: 1 });
        nt[0][i].to = toward(c1, k1); nt[1][i].to = toward(c2, k2); nt[0][i].paired = nt[1][i].paired = 1;
      }
    }
    // what is shown: a range (for growing it) and either strand
    const shown = Math.max(0, Math.min(N, Math.round(N * Math.max(0, Math.min(1, sp.grow))))), vis = [sp.show1 !== false, sp.show2 !== false];
    const spheres = [], sticks = [], tubes = [], col = (s, b) => sp.colorBy === 'base' ? (BASE[b] || BASE.N).c : sp.colorBy === 'mono' ? '#d9d4c7' : shade(s ? sp.c2 : sp.c1, 0.35);
    const bb = s => sp.colorBy === 'mono' ? '#bfb8a8' : s >= 2 ? sp.c3 : s ? sp.c2 : sp.c1;
    for (let s = 0; s < 4; s++) {
      if (!vis[s % 2 ? (s === 3 ? 1 : 1) : 0] && s < 2) continue; if (s === 2 && !vis[0]) continue; if (s === 3 && !vis[1]) continue;
      const L = nt[s].filter(n => n.i < shown); if (!L.length) continue;
      const blen = n => (BASE[n.base] || BASE.N).pur ? 5.6 : 4.2;
      if (sp.style === 'atoms') {
        for (const n of L) {
          spheres.push([...n.P, 2.9, bb(s)], [...n.S, 2.6, shade(bb(s), 0.25)]);
          const k = blen(n), c = col(s, n.base); spheres.push([...add(n.C1, scl(n.to, k * 0.38)), 2.25, c]); if (k > 5) spheres.push([...add(n.C1, scl(n.to, k * 0.78)), 2.15, c]);
        }
      } else {
        // cartoon and ladder: a smooth backbone through the phosphates, bases as sticks
        let run = [L[0]]; const flush = () => { if (run.length > 1) tubes.push({ pts: run.map(n => n.P), r: sp.style === 'ladder' ? 2.2 : 1.5, c: bb(s) }); };
        for (let j = 1; j < L.length; j++) { if (L[j].i !== L[j - 1].i + 1) { flush(); run = []; } run.push(L[j]); } flush();
        for (const n of L) {
          const k = blen(n) + (sp.style === 'ladder' ? 2.6 : 0.8), c = col(s, n.base);
          sticks.push([...n.S, ...n.C1, sp.style === 'ladder' ? 0.9 : 0.75, bb(s)]);
          sticks.push([...n.C1, ...add(n.C1, scl(n.to, k)), sp.style === 'ladder' ? 1.4 : 1.15, c]);
          if (sp.style === 'cartoon') spheres.push([...n.P, 1.9, bb(s)]);
        }
      }
    }
    // hydrogen bonds across closed pairs (two for A·T, three for G·C)
    if (sp.hbonds && vis[0] && vis[1] && sp.style !== 'atoms') for (let i = 0; i < shown; i++) {
      if (nt[0][i].open > 0.3 && !nt[0][i].paired) continue;
      const pairsHere = nt[0][i].paired ? [[nt[0][i], nt[2].find(n => n.i === i)], [nt[3].find(n => n.i === i), nt[1][i]]] : [[nt[0][i], nt[1][i]]];
      for (const [a, b] of pairsHere) { if (!a || !b) continue; hb(a, b, i); }
    }
    function hb(a, b, i) {
      { const k = (BASE[a.base] || BASE.N).pur ? 5.6 : 4.2, ea = add(a.C1, scl(a.to, k + 0.8)), eb = add(b.C1, scl(b.to, 10 - k - 0.6)), m = scl(add(ea, eb), 0.5);
      const nb = 'GC'.includes(a.base) ? 3 : 2, sideA = norm(cross(sub(eb, ea), sub(nt[0][Math.min(N - 1, i + 1)].C1, a.C1)));
      for (let j = 0; j < nb; j++) { const o = scl(sideA, (j - (nb - 1) / 2) * 1.3); sticks.push([...add(sub(m, scl(norm(sub(eb, ea)), 0.9)), o), ...add(add(m, scl(norm(sub(eb, ea)), 0.9)), o), 0.28, '#ffffff']); }
    } }
    // proteins riding on the DNA: a polymerase where each strand is being copied, a helicase at a fork, an RNA polymerase on a bubble
    const riders = [];
    if (sp.riders !== false) {
      // the body of each protein sits on the outer side, away from the other strand
      const place = (i, off, kind) => { if (i < 0 || i >= shown) return; const f = F[i], n = off && len(off) > 1e-3 ? norm(off) : f.n, b = cross(f.t, n); riders.push({ o: add(f.o, off || [0, 0, 0]), t: f.t, n, b, kind }); };
      const at0 = (i, sgn) => { const f = F[i], s = gap[i] / 2, d = apart ? dir(f, th[i] - 20) : pull[i] != null ? dir(f, pull[i]) : null; return d ? scl(d, s * sgn) : [0, 0, 0]; };
      if (copyFrom < N && nt[2].length) { const i = Math.max(copyFrom, nt[2][0].i); if (vis[0]) place(i, at0(i, 1), 'polymerase'); if (vis[1]) place(i, at0(i, -1), 'polymerase'); }
      for (const r of regs) { const k = Math.round(r.c); if (r.kind === 'fork' && sp.forkOpen > 0.3) place(Math.max(0, k), null, 'helicase'); if (r.kind === 'bubble' && sp.bubbleOpen > 0.3) place(Math.max(0, Math.min(N - 1, k)), null, 'rnapol'); }
      const def = kind => { const out = [], R = kind === 'helicase' ? 15 : 17; for (let j = 0; j < 28; j++) { const t = j / 28 * Math.PI * 2; out.push([Math.cos(t) * R, (j % 2 - 0.5) * 6, Math.sin(t) * R, 5.2]); } if (kind !== 'helicase') { let s = 7; const r = () => (s = (s * 16807) % 2147483647) / 2147483647; for (let j = 0; j < 46; j++) { const u = r() * 2 - 1, a = r() * Math.PI * 2, rr = 15 * Math.cbrt(r()); out.push([20 + Math.sqrt(1 - u * u) * Math.cos(a) * rr * 1.2, u * rr * 1.1, Math.sqrt(1 - u * u) * Math.sin(a) * rr, 5]); } } return out; };
      for (const rd of riders) { const beads = rd.kind === 'polymerase' && sp.riderBeads ? sp.riderBeads : def(rd.kind), c = rd.kind === 'helicase' ? sp.helicaseColor : sp.riderColor; for (const q of beads) spheres.push([...add(rd.o, add(add(scl(rd.n, q[0]), scl(rd.t, q[1])), scl(rd.b, q[2]))), q[3] || 3.2, shade(c, ((q[0] * 7 + q[2] * 3) % 10) / 60)]); }
    }
    // label anchors: several candidates each, so a viewer can pick the one facing it
    const A = [], at = (name, pts, side) => { if (pts.length) A.push({ name, pts, side }); };
    const range = Array.from({ length: shown }, (_, i) => i), closed = range.filter(i => open[i] < 0.2);
    if (vis[0] && vis[1] && closed.length > 12) {
      at('Major groove', closed.filter(i => i % 3 === 0).map(i => add(F[i].o, scl(dir(F[i], th[i] + 250), RP * 0.95))));
      at('Minor groove', closed.filter(i => i % 3 === 1).map(i => add(F[i].o, scl(dir(F[i], th[i] + 70), RP * 0.95))));
    }
    if (vis[0]) { at('Sugar–phosphate backbone', range.filter(i => i % 2 === 0).map(i => nt[0][i].P)); at('Phosphate', range.filter(i => i % 2 === 1).map(i => nt[0][i].P)); at('Deoxyribose sugar', range.filter(i => i % 3 === 2).map(i => nt[0][i].S)); }
    if (vis[0] && vis[1] && closed.length) at('Base pair', closed.filter(i => i % 2 === 0).map(i => scl(add(nt[0][i].C1, nt[1][i].C1), 0.5)));
    if (vis[0] && vis[1] && closed.length && sp.style !== 'atoms' && sp.hbonds) at('Hydrogen bonds', closed.filter(i => i % 2 === 1).map(i => scl(add(add(nt[0][i].C1, scl(nt[0][i].to, 6)), add(nt[1][i].C1, scl(nt[1][i].to, 4))), 0.5)));
    const ends = [];
    if (shown) { if (vis[0]) { ends.push({ name: '5′', p: nt[0][0].P, strand: 0 }, { name: '3′', p: nt[0][shown - 1].P, strand: 0 }); } if (vis[1]) { ends.push({ name: '3′', p: nt[1][0].P, strand: 1 }, { name: '5′', p: nt[1][shown - 1].P, strand: 1 }); } }
    for (const r of regs) {
      const k = Math.max(0, Math.min(shown - 1, Math.round(r.c)));
      if (r.kind === 'bubble' && open[k] > 0.3) at('Bubble (strands apart)', [scl(add(nt[0][k].C1, nt[1][k].C1), 0.5)]);
      if (r.kind === 'fork' && sp.forkOpen > 0.2 && k < shown - 3) { at('Replication fork', [F[k].o]); const j = Math.min(shown - 1, k + Math.round((shown - k) * 0.6)); if (vis[0]) at('Template strand (leading)', [nt[0][j].P]); if (vis[1]) at('Template strand (lagging)', [nt[1][j].P]); }
    }
    let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    const grow = p => { for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], p[i]); hi[i] = Math.max(hi[i], p[i]); } };
    for (const s of spheres) grow(s); for (const t of tubes) t.pts.forEach(grow); if (!spheres.length && !tubes.length) { lo = [-10, -10, -10]; hi = [10, 10, 10]; }
    if (nt[2].length && vis[0]) at('New strand', [nt[2][Math.floor(nt[2].length * 0.6)].P]);
    if (riders.length) for (const rd of riders) at(rd.kind === 'polymerase' ? 'DNA polymerase' : rd.kind === 'helicase' ? 'Helicase' : 'RNA polymerase', [add(rd.o, scl(rd.n, 22))]);
    return { seq, N, shown, spheres, sticks, tubes, anchors: A, ends, nt, frames: F, riders, bbox: [lo, hi], legend: sp.colorBy === 'base' ? [...new Set(seq)].filter(b => BASE[b]).map(b => [b, BASE[b].name, BASE[b].c]) : null };
  }

  // ---------- reading DNA (and the proteins on it) from a PDB or mmCIF file ----------
  const NUC = { DA: 'A', DT: 'T', DG: 'G', DC: 'C', DU: 'U', A: 'A', U: 'U', G: 'G', C: 'C', T: 'T', ADE: 'A', THY: 'T', GUA: 'G', CYT: 'C', URA: 'U' };
  const AA = new Set('ALA ARG ASN ASP CYS GLN GLU GLY HIS ILE LEU LYS MET PHE PRO SER THR TRP TYR VAL MSE SEC PYL'.split(' '));
  function readAtoms(text) {
    const out = []; let title = '';
    if (/^data_/m.test(text) && /_atom_site\./.test(text)) {
      const tm = text.match(/_struct\.title\s+(?:'([^']*)'|"([^"]*)"|\n;([\s\S]*?)\n;|(\S.*))/); if (tm) title = (tm[1] || tm[2] || tm[3] || tm[4] || '').trim();
      const lines = text.split(/\r?\n/); let i = 0, cols = [];
      for (; i < lines.length; i++) if (lines[i].startsWith('_atom_site.')) { while (lines[i] && lines[i].startsWith('_atom_site.')) { cols.push(lines[i].trim().slice(11)); i++; } break; }
      const c = k => cols.indexOf(k), iG = c('group_PDB'), iA = c('label_atom_id'), iX = c('Cartn_x'), iY = c('Cartn_y'), iZ = c('Cartn_z'), iR = c('label_comp_id'), iC = c('auth_asym_id') >= 0 ? c('auth_asym_id') : c('label_asym_id'), iS = c('auth_seq_id') >= 0 ? c('auth_seq_id') : c('label_seq_id'), iM = c('pdbx_PDB_model_num'), iAlt = c('label_alt_id');
      let model = null;
      for (; i < lines.length; i++) {
        const ln = lines[i]; if (!ln || ln[0] === '#' || ln[0] === '_' || ln.startsWith('loop_')) { if (out.length) break; continue; }
        const f = ln.match(/'[^']*'|"[^"]*"|\S+/g); if (!f || f.length < cols.length) continue;
        if (iM >= 0) { if (model == null) model = f[iM]; else if (f[iM] !== model) break; }
        if (iAlt >= 0 && f[iAlt] !== '.' && f[iAlt] !== 'A') continue;
        out.push({ het: f[iG] !== 'ATOM', name: f[iA].replace(/["']/g, ''), res: f[iR], chain: f[iC], seq: f[iS], x: +f[iX], y: +f[iY], z: +f[iZ] });
      }
    } else for (const ln of text.split(/\r?\n/)) {
      const rec = ln.slice(0, 6);
      if (rec === 'TITLE ') title += ' ' + ln.slice(10).trim();
      else if (rec === 'ENDMDL') break;
      else if (rec === 'ATOM  ' || rec === 'HETATM') { if (ln[16] !== ' ' && ln[16] !== 'A') continue; out.push({ het: rec === 'HETATM', name: ln.slice(12, 16).trim(), res: ln.slice(17, 20).trim(), chain: ln[21], seq: ln.slice(22, 27).trim(), x: +ln.slice(30, 38), y: +ln.slice(38, 46), z: +ln.slice(46, 54) }); }
    }
    return { atoms: out, title: title.replace(/\s+/g, ' ').trim() };
  }
  function fromPDB(text, id) {
    const { atoms, title } = readAtoms(text);
    const nts = [], byKey = new Map(), prot = [];
    for (const a of atoms) {
      const b = NUC[a.res];
      if (b) { const key = a.chain + '|' + a.seq; let n = byKey.get(key); if (!n) { n = { chain: a.chain, base: b, at: {} }; byKey.set(key, n); nts.push(n); } n.at[a.name.replace('*', "'")] = [a.x, a.y, a.z]; }
      else if (!a.het && AA.has(a.res) && a.name === 'CA') prot.push([a.x, a.y, a.z, a.chain]);
    }
    const useful = nts.filter(n => n.at["C1'"] && (n.at.N1 || n.at.N3));
    if (useful.length < 4) throw new Error((id || 'This structure') + ' has no double-stranded DNA or RNA');
    const key = n => (BASE[n.base] || BASE.N).pur ? n.at.N1 : n.at.N3;
    // Watson–Crick partners: purine N1 to pyrimidine N3, about 2.9 Å apart, in different chains
    const best = new Map();
    for (const a of useful) { let bd = 3.6, bn = null; const ka = key(a); if (!ka) continue; for (const b of useful) { if (b === a || b.chain === a.chain || !(BASE[a.base].pur ^ BASE[b.base].pur)) continue; const kb = key(b); if (!kb) continue; const d = len(sub(ka, kb)); if (d < bd) { bd = d; bn = b; } } if (bn) best.set(a, bn); }
    const count = new Map(); for (const [a, b] of best) if (best.get(b) === a) { const k = a.chain + '>' + b.chain; count.set(k, (count.get(k) || 0) + 1); }
    if (!count.size) throw new Error((id || 'This structure') + ' has no base-paired DNA');
    const [top] = [...count.entries()].sort((x, y) => y[1] - x[1])[0][0].split('>');
    const s1 = useful.filter(n => n.chain === top && best.get(n) && best.get(best.get(n)) === n);
    // the longest run of paired nucleotides in order
    const pairs = s1.map(a => [a, best.get(a)]);
    let mids = pairs.map(([a, b]) => scl(add(a.at["C1'"], b.at["C1'"]), 0.5));
    const smoothPts = (P, w) => P.map((_, i) => { let s = [0, 0, 0], n = 0; for (let j = Math.max(0, i - w); j <= Math.min(P.length - 1, i + w); j++) { s = add(s, P[j]); n++; } return scl(s, 1 / n); });
    let axis = smoothPts(mids, 2), theta = [];
    const angles = ax => { const F = framesAlong(ax); return pairs.map(([a], i) => { const v = sub(a.at["C1'"], mids[i]); return Math.atan2(dot(v, F.B[i]), dot(v, F.N[i])) / D2R + 20; }); };
    for (let it = 0; it < 2; it++) {
      theta = angles(axis); const F = framesAlong(axis);
      axis = smoothPts(mids.map((m, i) => { const r = (theta[i] + 70) * D2R; return sub(m, scl(add(scl(F.N[i], Math.cos(r)), scl(F.B[i], Math.sin(r))), RC * Math.cos(48 * D2R))); }), 1);
    }
    theta = angles(axis);
    // unwrap the angles so they climb smoothly
    for (let i = 1; i < theta.length; i++) { while (theta[i] - theta[i - 1] > 180) theta[i] -= 360; while (theta[i] - theta[i - 1] < -180) theta[i] += 360; }
    const c = axis.reduce((s, p) => add(s, p), [0, 0, 0]).map(v => v / axis.length);
    const r3 = v => Math.round(v * 100) / 100;
    return {
      id: id || '', title: title || (id || 'DNA'), seq: pairs.map(([a]) => a.base).join(''), lead: 0, path: 'custom',
      axis: axis.map(p => sub(p, c).map(r3)), theta: theta.map(r3),
      partners: prot.length ? { pts: prot.flatMap(p => sub(p.slice(0, 3), c).map(r3)), chains: prot.map(p => p[3]).join('') } : null,
      chains: [top, pairs[0][1].chain]
    };
  }
  async function fetchPDB(id) {
    id = String(id || '').trim().toUpperCase(); if (!/^[0-9][A-Z0-9]{3}$/.test(id)) throw new Error('A PDB ID is four characters, like 1AOI');
    for (const ext of ['pdb', 'cif']) { try { const r = await fetch('https://files.rcsb.org/download/' + id + '.' + ext); if (r.ok) { const t = await r.text(); try { return fromPDB(t, id); } catch (e) { if (ext === 'cif') throw e; } } } catch (e) { if (ext === 'cif') throw e; } }
    throw new Error('Couldn’t find ' + id + ' in the Protein Data Bank');
  }
  const CHAIN_COLS = ['#8fa3b8', '#c9a27e', '#a3b88f', '#b89fc9', '#d1a0a0', '#9fc9c3', '#c9c39f', '#a0a8d1'];
  function partnerSpheres(partners) { if (!partners) return []; const out = [], ch = [...new Set(partners.chains)]; for (let i = 0; i < partners.chains.length; i++) out.push([partners.pts[i * 3], partners.pts[i * 3 + 1], partners.pts[i * 3 + 2], 3.3, CHAIN_COLS[ch.indexOf(partners.chains[i]) % CHAIN_COLS.length]]); return out; }
    // protein beads (one per residue) from a PDB file, centred, for a protein that rides the DNA
  function riderFromPDB(text) { const { atoms } = readAtoms(text); const ca = atoms.filter(a => !a.het && AA.has(a.res) && a.name === 'CA'); if (!ca.length) throw new Error('No protein in that structure'); const c = ca.reduce((s, a) => add(s, [a.x, a.y, a.z]), [0, 0, 0]).map(v => v / ca.length); const step = Math.max(1, Math.ceil(ca.length / 1800)); return ca.filter((_, i) => i % step === 0).map(a => [a.x - c[0], a.y - c[1], a.z - c[2], 3.4 + step * 0.4].map(v => Math.round(v * 10) / 10)); }
  // the DNA's own path turned into a few control points, so it can be bent like a curve
  function axisToCurve(sp, n = 8) { const m = build(Object.assign({}, sp, { grow: 1, bubble: false, fork: false, apart: 0 })), F = m.frames, out = []; for (let k = 0; k < n; k++) { const i = Math.round(k / (n - 1) * (F.length - 1)); out.push(F[i].o.map(v => Math.round(v * 10) / 10)); } return out; }
  window.PsiDNA = { build, fromPDB, fetchPDB, readAtoms, DEFAULTS, BASE, RISE, TWIST, clean, revComp, random, pairOf, partnerSpheres, framesAlong, CURVES, curvePreset, curvePoints, curveLength, riderFromPDB, axisToCurve };
})();
