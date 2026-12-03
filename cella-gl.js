/* Cella's 3D engine: a small WebGL2 renderer made for cells and molecules.
   - meshes (organelles, membranes) with soft lighting, rim light, an optional toon look, and see-through shells
   - "impostor" spheres: thousands of perfect spheres drawn as flat squares that shade themselves (atoms, ribosomes, lipids)
   - one cutting plane that slices everything, so you can look inside
   No libraries, so it works offline from the first launch. */
(() => {
  'use strict';
  // ---------- little matrix helpers (column-major, like WebGL) ----------
  const M = {
    ident: () => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]),
    mul(a, b) { const o = new Float32Array(16); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + j] * b[i * 4 + k]; o[i * 4 + j] = s; } return o; },
    persp(fov, asp, n, f) { const t = 1 / Math.tan(fov / 2), o = new Float32Array(16); o[0] = t / asp; o[5] = t; o[10] = (f + n) / (n - f); o[11] = -1; o[14] = 2 * f * n / (n - f); return o; },
    ortho(w, h, n, f) { const o = M.ident(); o[0] = 2 / w; o[5] = 2 / h; o[10] = -2 / (f - n); o[14] = -(f + n) / (f - n); return o; },
    lookAt(e, c, up) {
      let z = norm(sub(e, c)), x = norm(cross(up, z)); if (!isFinite(x[0])) x = [1, 0, 0]; const y = cross(z, x);
      return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, e), -dot(y, e), -dot(z, e), 1]);
    },
    // translate · rotate (x, then y, then z, in degrees) · scale
    trs(t, r, s) {
      const [a, b, c] = (r || [0, 0, 0]).map(v => v * Math.PI / 180), ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b), cc = Math.cos(c), sc = Math.sin(c);
      // R = Rz · Ry · Rx
      const R = [cb * cc, cb * sc, -sb, sa * sb * cc - ca * sc, sa * sb * sc + ca * cc, sa * cb, ca * sb * cc + sa * sc, ca * sb * sc - sa * cc, ca * cb];
      const S = s || [1, 1, 1];
      return new Float32Array([R[0] * S[0], R[1] * S[0], R[2] * S[0], 0, R[3] * S[1], R[4] * S[1], R[5] * S[1], 0, R[6] * S[2], R[7] * S[2], R[8] * S[2], 0, t[0], t[1], t[2], 1]);
    },
    inv(m) {
      const o = new Float32Array(16), [a00, a01, a02, a03, a10, a11, a12, a13, a20, a21, a22, a23, a30, a31, a32, a33] = m;
      const b00 = a00 * a11 - a01 * a10, b01 = a00 * a12 - a02 * a10, b02 = a00 * a13 - a03 * a10, b03 = a01 * a12 - a02 * a11, b04 = a01 * a13 - a03 * a11, b05 = a02 * a13 - a03 * a12;
      const b06 = a20 * a31 - a21 * a30, b07 = a20 * a32 - a22 * a30, b08 = a20 * a33 - a23 * a30, b09 = a21 * a32 - a22 * a31, b10 = a21 * a33 - a23 * a31, b11 = a22 * a33 - a23 * a32;
      let d = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06; if (!d) return M.ident(); d = 1 / d;
      o[0] = (a11 * b11 - a12 * b10 + a13 * b09) * d; o[1] = (a02 * b10 - a01 * b11 - a03 * b09) * d; o[2] = (a31 * b05 - a32 * b04 + a33 * b03) * d; o[3] = (a22 * b04 - a21 * b05 - a23 * b03) * d;
      o[4] = (a12 * b08 - a10 * b11 - a13 * b07) * d; o[5] = (a00 * b11 - a02 * b08 + a03 * b07) * d; o[6] = (a32 * b02 - a30 * b05 - a33 * b01) * d; o[7] = (a20 * b05 - a22 * b02 + a23 * b01) * d;
      o[8] = (a10 * b10 - a11 * b08 + a13 * b06) * d; o[9] = (a01 * b08 - a00 * b10 - a03 * b06) * d; o[10] = (a30 * b04 - a31 * b02 + a33 * b00) * d; o[11] = (a21 * b02 - a20 * b04 - a23 * b00) * d;
      o[12] = (a11 * b07 - a10 * b09 - a12 * b06) * d; o[13] = (a00 * b09 - a01 * b07 + a02 * b06) * d; o[14] = (a31 * b01 - a30 * b03 - a32 * b00) * d; o[15] = (a20 * b03 - a21 * b01 + a22 * b00) * d;
      return o;
    },
    normal(m) { const i = M.inv(m); return new Float32Array([i[0], i[4], i[8], i[1], i[5], i[9], i[2], i[6], i[10]]); },
    xf(m, p) { const [x, y, z] = p; const w = m[3] * x + m[7] * y + m[11] * z + m[15] || 1; return [(m[0] * x + m[4] * y + m[8] * z + m[12]) / w, (m[1] * x + m[5] * y + m[9] * z + m[13]) / w, (m[2] * x + m[6] * y + m[10] * z + m[14]) / w]; },
    xd(m, d) { return [m[0] * d[0] + m[4] * d[1] + m[8] * d[2], m[1] * d[0] + m[5] * d[1] + m[9] * d[2], m[2] * d[0] + m[6] * d[1] + m[10] * d[2]]; }
  };
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], scl = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const len = a => Math.hypot(a[0], a[1], a[2]), norm = a => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  const V = { sub, add, scl, dot, cross, len, norm };
  const hex = c => { if (Array.isArray(c)) return c; let s = String(c || '#888').replace('#', ''); if (s.length === 3) s = s.split('').map(x => x + x).join(''); const n = parseInt(s, 16); return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]; };

  // ---------- geometry ----------
  // a grid of (u, v) → point and normal, closed around u; used for spheres, superellipsoids, tubes and lathes
  function gridGeo(nu, nv, fn, closeU = true) {
    const pos = [], nrm = [], idx = [];
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { const [p, n] = fn(i / nu, j / nv); pos.push(...p); nrm.push(...n); }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1; idx.push(a, c, b, b, c, d); }
    return { pos: new Float32Array(pos), nrm: new Float32Array(nrm), idx: new Uint32Array(idx) };
  }
  // normals worked out from the surface itself (for any shape function), by small differences
  function surfGeo(nu, nv, P) {
    const e = 1e-3;
    return gridGeo(nu, nv, (u, v) => {
      const p = P(u, v), pu = P(u + e, v), pv = P(u, Math.min(1, v + e)), pv2 = P(u, Math.max(0, v - e));
      let n = cross(sub(pu, p), sub(pv, pv2)); if (len(n) < 1e-9) { const q = P(u, v < 0.5 ? v + 0.02 : v - 0.02), q2 = P(u + 0.25, v < 0.5 ? v + 0.02 : v - 0.02); n = cross(sub(q, p), sub(q2, p)); if (dot(n, sub(p, P(u, 0.5))) < 0) n = scl(n, -1); } n = norm(n);
      return [p, n];
    });
  }
  const sgnPow = (x, e) => Math.sign(x) * Math.pow(Math.abs(x), e);
  const GEO = {
    sphere: (nu = 48, nv = 32) => gridGeo(nu, nv, (u, v) => { const t = u * Math.PI * 2, p = v * Math.PI, n = [Math.sin(p) * Math.cos(t), Math.cos(p), Math.sin(p) * Math.sin(t)]; return [n, n]; }),
    // superellipsoid: e1 shapes the top-to-bottom profile, e2 the round-the-middle one (1 = round, small = boxy)
    superellipsoid(e1, e2, nu = 64, nv = 40, bump) {
      if (!bump) return gridGeo(nu, nv, (u, v) => {
        // exact normals from the shape's own equation (smooth at the poles too)
        const t = u * Math.PI * 2 - Math.PI, p = v * Math.PI - Math.PI / 2, cp = Math.cos(p), sp = Math.sin(p);
        const x = sgnPow(cp, e1) * sgnPow(Math.cos(t), e2), y = sgnPow(sp, e1), z = sgnPow(cp, e1) * sgnPow(Math.sin(t), e2);
        const nx = sgnPow(cp, 2 - e1) * sgnPow(Math.cos(t), 2 - e2), ny = sgnPow(sp, 2 - e1), nz = sgnPow(cp, 2 - e1) * sgnPow(Math.sin(t), 2 - e2);
        return [[x, y, z], norm([nx, ny, nz])];
      });
      return surfGeo(nu, nv, (u, v) => {
        const t = u * Math.PI * 2 - Math.PI, p = v * Math.PI - Math.PI / 2;
        const cp = Math.cos(p), sp = Math.sin(p), x = sgnPow(cp, e1) * sgnPow(Math.cos(t), e2), y = sgnPow(sp, e1), z = sgnPow(cp, e1) * sgnPow(Math.sin(t), e2);
        const k = bump ? 1 + bump(t, p) : 1; return [x * k, y * k, z * k];
      });
    },
    // a solid of revolution around y from a profile of [radius, y] points
    lathe(profile, nu = 40) {
      const L = profile.length - 1;
      return surfGeo(nu, L, (u, v) => { const t = u * Math.PI * 2, f = v * L, i = Math.min(L - 1, Math.floor(f)), w = f - i, r = profile[i][0] * (1 - w) + profile[i + 1][0] * w, y = profile[i][1] * (1 - w) + profile[i + 1][1] * w; return [r * Math.cos(t), y, r * Math.sin(t)]; });
    },
    capsule(r, h, nu = 32) { const prof = []; for (let i = 0; i <= 10; i++) { const a = -Math.PI / 2 + i / 10 * Math.PI / 2; prof.push([r * Math.cos(a), -h / 2 + r * Math.sin(a)]); } for (let i = 0; i <= 10; i++) { const a = i / 10 * Math.PI / 2; prof.push([r * Math.cos(a), h / 2 + r * Math.sin(a)]); } prof[0][0] = 0.0001; prof[prof.length - 1][0] = 0.0001; return GEO.lathe(prof, nu); },
    torus(R, r, nu = 48, nv = 16) { return gridGeo(nu, nv, (u, v) => { const t = u * Math.PI * 2, p = v * Math.PI * 2, n = [Math.cos(p) * Math.cos(t), Math.sin(p), Math.cos(p) * Math.sin(t)]; return [[(R + r * Math.cos(p)) * Math.cos(t), r * Math.sin(p), (R + r * Math.cos(p)) * Math.sin(t)], n]; }); },
    cylinder(r, h, nu = 32) { return GEO.lathe([[0.0001, -h / 2], [r, -h / 2], [r, -h / 2], [r, h / 2], [r, h / 2], [0.0001, h / 2]], nu); },
    // a tube along a path of points
    tube(path, r, nu = 10) {
      const N = path.length - 1, frames = [];
      let prevN = null;
      for (let i = 0; i <= N; i++) {
        const t = norm(sub(path[Math.min(N, i + 1)], path[Math.max(0, i - 1)]));
        let n = prevN ? norm(sub(prevN, scl(t, dot(prevN, t)))) : norm(cross(t, Math.abs(t[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
        prevN = n; frames.push([t, n, cross(t, n)]);
      }
      const rad = typeof r === 'function' ? r : () => r;
      return gridGeo(nu, N, (u, v) => { const i = Math.round(v * N), [, n, b] = frames[i], a = u * Math.PI * 2, d = add(scl(n, Math.cos(a)), scl(b, Math.sin(a))); return [add(path[i], scl(d, rad(v))), d]; });
    },
    // a curved sheet: part of a sphere shell (for ER sheets and Golgi stacks)
    cap(R, angle, thick, nu = 40, nv = 12) {
      const prof = []; const A = angle;
      for (let i = 0; i <= nv; i++) { const a = A * i / nv; prof.push([Math.sin(a) * (R + thick / 2), Math.cos(a) * (R + thick / 2)]); }
      for (let i = 0; i <= 3; i++) { const a = A + (i / 3) * 0; prof.push([Math.sin(A) * (R + thick / 2 - thick * i / 3), Math.cos(A) * (R + thick / 2 - thick * i / 3)]); }
      for (let i = nv; i >= 0; i--) { const a = A * i / nv; prof.push([Math.sin(a) * (R - thick / 2), Math.cos(a) * (R - thick / 2)]); }
      prof[0][0] = 0.0001; prof[prof.length - 1][0] = 0.0001;
      return GEO.lathe(prof, nu);
    },
    merge(list) { // [{geo, m}] → one geometry
      let n = 0; for (const { geo } of list) n += geo.pos.length / 3;
      const pos = new Float32Array(n * 3), nrm = new Float32Array(n * 3), idx = []; let o = 0;
      for (const { geo, m } of list) {
        const nm = m ? M.normal(m) : null;
        for (let i = 0; i < geo.pos.length; i += 3) {
          const p = m ? M.xf(m, [geo.pos[i], geo.pos[i + 1], geo.pos[i + 2]]) : [geo.pos[i], geo.pos[i + 1], geo.pos[i + 2]];
          let q = [geo.nrm[i], geo.nrm[i + 1], geo.nrm[i + 2]]; if (nm) q = norm([nm[0] * q[0] + nm[3] * q[1] + nm[6] * q[2], nm[1] * q[0] + nm[4] * q[1] + nm[7] * q[2], nm[2] * q[0] + nm[5] * q[1] + nm[8] * q[2]]);
          pos.set(p, o * 3 + i); nrm.set(q, o * 3 + i);
        }
        for (const k of geo.idx) idx.push(k + o);
        o += geo.pos.length / 3;
      }
      return { pos, nrm, idx: new Uint32Array(idx) };
    }
  };

  // ---------- shaders ----------
  const MESH_VS = `#version 300 es
in vec3 aPos; in vec3 aNrm;
uniform mat4 uModel, uVP; uniform mat3 uNM;
out vec3 vW; out vec3 vN;
void main(){ vec4 w = uModel * vec4(aPos,1.0); vW = w.xyz; vN = normalize(uNM * aNrm); gl_Position = uVP * w; }`;
  const LIGHT = `
uniform vec3 uCam; uniform float uToon; uniform vec3 uKey; uniform vec3 uBg;
vec3 shade(vec3 base, vec3 N, vec3 V, float rim, float spec){
  float d = max(dot(N, uKey), 0.0), back = max(dot(N, -uKey), 0.0) * 0.18, hemi = 0.5 + 0.5 * N.y;
  if (uToon > 0.5) { d = d > 0.55 ? 1.0 : d > 0.12 ? 0.62 : 0.32; return base * (0.42 + 0.62 * d); }
  vec3 c = base * (0.24 + 0.18 * hemi + 0.72 * d + back);
  vec3 H = normalize(uKey + V); c += vec3(1.0) * pow(max(dot(N, H), 0.0), 48.0) * spec;
  c += base * pow(1.0 - max(dot(N, V), 0.0), 2.5) * rim;
  return c;
}`;
  const MESH_FS = `#version 300 es
precision highp float;
in vec3 vW; in vec3 vN; out vec4 o;
uniform vec3 uColor; uniform float uOpacity, uRim, uSpec, uClipOn, uInside; uniform vec4 uClip;
${LIGHT}
void main(){
  if (uClipOn > 0.5 && dot(vec4(vW,1.0), uClip) > 0.0) discard;
  vec3 V = normalize(uCam - vW), N = normalize(vN);
  float inside = 0.0; if (!gl_FrontFacing) { N = -N; inside = 1.0; }
  vec3 base = uColor * (inside > 0.5 ? uInside : 1.0);
  vec3 c = shade(base, N, V, uRim, uSpec);
  float a = uOpacity;
  if (uOpacity < 0.99) { float f = pow(1.0 - abs(dot(N, V)), 2.0); a = clamp(uOpacity + f * 0.55, 0.0, 1.0); }
  o = vec4(c, a);
}`;
  // spheres drawn as screen-facing squares that work out their own surface, depth and lighting
  const SPH_VS = `#version 300 es
in vec2 aCorner; in vec3 aC; in float aR; in vec3 aCol;
uniform mat4 uMV, uP; uniform float uScale, uSize;
out vec3 vCV; out float vR; out vec3 vCol; out vec3 vPV;
void main(){
  vec4 cv = uMV * vec4(aC,1.0); float r = aR * uScale * uSize; vec3 pv = cv.xyz + vec3(aCorner * r * 1.5, 0.0);
  // pull the square towards the eye so the sphere's front isn't clipped by it
  pv.z += r;
  vCV = cv.xyz; vR = r; vCol = aCol; vPV = pv; gl_Position = uP * vec4(pv,1.0);
}`;
  const SPH_FS = `#version 300 es
precision highp float;
in vec3 vCV; in float vR; in vec3 vCol; in vec3 vPV; out vec4 o;
uniform mat4 uP; uniform float uClipOn, uOutline; uniform vec4 uClipV; uniform float uOrtho;
uniform vec3 uKeyV; uniform float uToon;
void main(){
  vec3 ro = uOrtho > 0.5 ? vec3(vPV.xy, 0.0) : vec3(0.0); vec3 rd = uOrtho > 0.5 ? vec3(0.0,0.0,-1.0) : normalize(vPV);
  vec3 oc = ro - vCV; float b = dot(oc, rd), c = dot(oc, oc) - vR*vR, h = b*b - c;
  if (h < 0.0) discard;
  float t = -b - sqrt(h); vec3 hit = ro + rd * t;
  if (uClipOn > 0.5 && dot(vec4(hit,1.0), uClipV) > 0.0) { t = -b + sqrt(h); hit = ro + rd * t; if (dot(vec4(hit,1.0), uClipV) > 0.0) discard; }
  vec3 N = normalize(hit - vCV);
  vec4 cp = uP * vec4(hit,1.0); gl_FragDepth = (cp.z / cp.w) * 0.5 + 0.5;
  float d = max(dot(N, uKeyV), 0.0);
  vec3 col;
  if (uToon > 0.5) { float q = d > 0.5 ? 1.0 : d > 0.1 ? 0.78 : 0.6; col = vCol * q; }
  else { col = vCol * (0.3 + 0.75 * d) + pow(max(dot(N, normalize(uKeyV + vec3(0,0,1))), 0.0), 40.0) * 0.25; }
  if (uOutline > 0.0 && N.z < uOutline) col *= 0.18;
  o = vec4(col, 1.0);
}`;

  function create(canvas, opts = {}) {
    const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, preserveDrawingBuffer: !!opts.keep, premultipliedAlpha: false });
    if (!gl) return null;
    gl.getExtension('OES_element_index_uint');
    const prog = (vs, fs) => {
      const p = gl.createProgram();
      for (const [t, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) { const s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); gl.attachShader(p, s); }
      gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
      const U = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); for (let i = 0; i < n; i++) { const u = gl.getActiveUniform(p, i); U[u.name] = gl.getUniformLocation(p, u.name); }
      return { p, U, a: name => gl.getAttribLocation(p, name) };
    };
    const MP = prog(MESH_VS, MESH_FS), SP = prog(SPH_VS, SPH_FS);
    const quad = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, quad); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

    function upload(geo) {
      if (geo._gl && geo._gl.gl === gl) return geo._gl;
      const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
      const b1 = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b1); gl.bufferData(gl.ARRAY_BUFFER, geo.pos, gl.STATIC_DRAW); gl.enableVertexAttribArray(MP.a('aPos')); gl.vertexAttribPointer(MP.a('aPos'), 3, gl.FLOAT, false, 0, 0);
      const b2 = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b2); gl.bufferData(gl.ARRAY_BUFFER, geo.nrm, gl.STATIC_DRAW); gl.enableVertexAttribArray(MP.a('aNrm')); gl.vertexAttribPointer(MP.a('aNrm'), 3, gl.FLOAT, false, 0, 0);
      const ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, geo.idx, gl.STATIC_DRAW);
      gl.bindVertexArray(null);
      return (geo._gl = { gl, vao, n: geo.idx.length, bufs: [b1, b2, ib] });
    }
    // sphere sets: data = Float32Array of [x, y, z, r, R, G, B] per sphere
    function uploadSpheres(set) {
      if (set._gl && set._gl.gl === gl && set._gl.v === set.version) return set._gl;
      if (set._gl && set._gl.gl === gl) { gl.deleteBuffer(set._gl.buf); gl.deleteVertexArray(set._gl.vao); }
      const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, quad); const ac = SP.a('aCorner'); gl.enableVertexAttribArray(ac); gl.vertexAttribPointer(ac, 2, gl.FLOAT, false, 0, 0);
      const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, set.data, gl.STATIC_DRAW);
      const st = 28;
      for (const [nm, size, off] of [['aC', 3, 0], ['aR', 1, 12], ['aCol', 3, 16]]) { const l = SP.a(nm); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, size, gl.FLOAT, false, st, off); gl.vertexAttribDivisor(l, 1); }
      gl.bindVertexArray(null);
      return (set._gl = { gl, vao, buf, n: set.data.length / 7, v: set.version });
    }

    const R = {
      gl, canvas,
      cam: { target: [0, 0, 0], yaw: -0.5, pitch: 0.35, dist: 30, fov: 40 * Math.PI / 180, ortho: false },
      bg: [0.07, 0.07, 0.09], toon: false, outline: 0, sphereSize: 1,
      clip: { on: false, plane: [0, 0, 1, 0] },
      items: [],           // { kind:'mesh', geo, model, color, opacity, rim, spec, inside, hidden, order } | { kind:'spheres', set:{data, version}, model, scale, hidden }
      eye() { const c = R.cam, cp = Math.cos(c.pitch); return add(c.target, [Math.sin(c.yaw) * cp * c.dist, Math.sin(c.pitch) * c.dist, Math.cos(c.yaw) * cp * c.dist]); },
      matrices(w, h) {
        const c = R.cam, e = R.eye(), view = M.lookAt(e, c.target, [0, 1, 0]);
        const near = Math.max(0.01, c.dist * 0.01), far = c.dist * 20 + 100;
        const proj = c.ortho ? M.ortho(c.dist * Math.tan(c.fov / 2) * 2 * w / h, c.dist * Math.tan(c.fov / 2) * 2, near - c.dist * 5, far) : M.persp(c.fov, w / h, near, far);
        return { view, proj, vp: M.mul(proj, view), eye: e };
      },
      size() { const d = Math.min(2, devicePixelRatio || 1), w = Math.max(1, Math.round(canvas.clientWidth * d)), h = Math.max(1, Math.round(canvas.clientHeight * d)); if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; } return [w, h]; },
      render(w0, h0) {
        const [w, h] = w0 ? [w0, h0] : R.size();
        gl.viewport(0, 0, w, h); gl.clearColor(R.bg[0], R.bg[1], R.bg[2], 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL);
        const { view, proj, vp, eye } = R.matrices(w, h);
        // a key light from up and to the left of where you're looking from
        const fwd = norm(sub(R.cam.target, eye)), right = norm(cross(fwd, [0, 1, 0])), up = cross(right, fwd);
        const key = norm(add(add(scl(right, -0.55), scl(up, 0.75)), scl(fwd, -0.6)));
        const keyV = norm(M.xd(view, key));
        const clipOn = R.clip.on ? 1 : 0, plane = R.clip.plane;
        const iv = M.inv(view), clipV = [0, 1, 2, 3].map(j => plane[0] * iv[j * 4] + plane[1] * iv[j * 4 + 1] + plane[2] * iv[j * 4 + 2] + plane[3] * iv[j * 4 + 3]);
        const vis = R.items.filter(it => !it.hidden);
        // opaque meshes, then spheres, then see-through meshes from back to front
        const opaque = vis.filter(it => it.kind === 'mesh' && (it.opacity == null || it.opacity >= 0.99)), clear = vis.filter(it => it.kind === 'mesh' && it.opacity < 0.99), sph = vis.filter(it => it.kind === 'spheres');
        gl.useProgram(MP.p);
        gl.uniformMatrix4fv(MP.U.uVP, false, vp); gl.uniform3fv(MP.U.uCam, eye); gl.uniform3fv(MP.U.uKey, key); gl.uniform1f(MP.U.uToon, R.toon ? 1 : 0); gl.uniform1f(MP.U.uClipOn, clipOn); gl.uniform4fv(MP.U.uClip, plane); gl.uniform3fv(MP.U.uBg, R.bg);
        const drawMesh = it => {
          const g = upload(it.geo), m = it.model || M.ident();
          gl.uniformMatrix4fv(MP.U.uModel, false, m); gl.uniformMatrix3fv(MP.U.uNM, false, M.normal(m));
          gl.uniform3fv(MP.U.uColor, hex(it.color)); gl.uniform1f(MP.U.uOpacity, it.opacity == null ? 1 : it.opacity); gl.uniform1f(MP.U.uRim, it.rim == null ? 0.35 : it.rim); gl.uniform1f(MP.U.uSpec, it.spec == null ? 0.25 : it.spec); gl.uniform1f(MP.U.uInside, it.inside == null ? 0.55 : it.inside);
          gl.bindVertexArray(g.vao); gl.drawElements(gl.TRIANGLES, g.n, gl.UNSIGNED_INT, 0);
        };
        gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE); gl.depthMask(true);
        for (const it of opaque) drawMesh(it);
        if (sph.length) {
          gl.useProgram(SP.p);
          gl.uniformMatrix4fv(SP.U.uP, false, proj); gl.uniform1f(SP.U.uClipOn, clipOn); gl.uniform4fv(SP.U.uClipV, clipV); gl.uniform1f(SP.U.uOrtho, R.cam.ortho ? 1 : 0); gl.uniform3fv(SP.U.uKeyV, keyV); gl.uniform1f(SP.U.uToon, R.toon ? 1 : 0); gl.uniform1f(SP.U.uSize, R.sphereSize);
          for (const it of sph) {
            const g = uploadSpheres(it.set); if (!g.n) continue;
            gl.uniformMatrix4fv(SP.U.uMV, false, M.mul(view, it.model || M.ident())); gl.uniform1f(SP.U.uScale, it.scale || 1); gl.uniform1f(SP.U.uOutline, it.outline != null ? it.outline : R.outline);
            gl.bindVertexArray(g.vao); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, g.n);
          }
          gl.useProgram(MP.p);
        }
        if (clear.length) {
          gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
          const d = it => { const m = it.model || M.ident(); return len(sub([m[12], m[13], m[14]], eye)); };
          clear.sort((a, b) => d(b) - d(a));
          for (const it of clear) { gl.enable(gl.CULL_FACE); gl.cullFace(gl.FRONT); drawMesh(it); gl.cullFace(gl.BACK); drawMesh(it); gl.disable(gl.CULL_FACE); }
          gl.depthMask(true); gl.disable(gl.BLEND);
        }
        gl.bindVertexArray(null);
        R.last = { view, proj, vp, w, h, eye };
      },
      // a ray through a point on the canvas (CSS pixels), in world space
      ray(x, y) {
        const r = canvas.getBoundingClientRect(), L = R.last || R.matrices(canvas.width, canvas.height);
        const nx = (x - r.left) / r.width * 2 - 1, ny = 1 - (y - r.top) / r.height * 2, ivp = M.inv(L.vp);
        const a = M.xf(ivp, [nx, ny, -1]), b = M.xf(ivp, [nx, ny, 1]);
        return { o: a, d: norm(sub(b, a)) };
      },
      // world point → CSS pixels on the canvas (and whether it's in front)
      project(p) {
        const L = R.last; if (!L) return null; const r = canvas.getBoundingClientRect();
        const v = M.xf(L.vp, p), w = L.vp[3] * p[0] + L.vp[7] * p[1] + L.vp[11] * p[2] + L.vp[15];
        return { x: (v[0] * 0.5 + 0.5) * r.width, y: (0.5 - v[1] * 0.5) * r.height, front: w > 0 && Math.abs(v[2]) <= 1.2 };
      },
      dispose(it) { const g = it.geo && it.geo._gl; if (g && g.gl === gl) { for (const b of g.bufs) gl.deleteBuffer(b); gl.deleteVertexArray(g.vao); it.geo._gl = null; } const s = it.set && it.set._gl; if (s && s.gl === gl) { gl.deleteBuffer(s.buf); gl.deleteVertexArray(s.vao); it.set._gl = null; } }
    };
    return R;
  }

  // ---------- a seeded random number generator, so a cell looks the same every time it opens ----------
  function rng(seed) { let a = (seed >>> 0) || 1; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  // smooth value noise in 3D, for organic bumps
  function noise3(seed) {
    const r = rng(seed), P = new Uint8Array(512), G = []; for (let i = 0; i < 256; i++) { P[i] = i; G.push(r() * 2 - 1); } for (let i = 255; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [P[i], P[j]] = [P[j], P[i]]; } for (let i = 0; i < 256; i++) P[i + 256] = P[i];
    const f = t => t * t * (3 - 2 * t), h = (x, y, z) => G[P[P[P[x & 255] + (y & 255)] + (z & 255)]];
    return (x, y, z) => { const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z), u = f(x - X), v = f(y - Y), w = f(z - Z), L = (a, b, t) => a + (b - a) * t;
      return L(L(L(h(X, Y, Z), h(X + 1, Y, Z), u), L(h(X, Y + 1, Z), h(X + 1, Y + 1, Z), u), v), L(L(h(X, Y, Z + 1), h(X + 1, Y, Z + 1), u), L(h(X, Y + 1, Z + 1), h(X + 1, Y + 1, Z + 1), u), v), w); };
  }
  window.CellaGL = { create, M, V, GEO, hex, rng, noise3 };
})();
