// Psi Phi backup: every app's saved work (all databases and settings) in one .zip file you keep in Files or iCloud,
// and restoring from one. The zip is plain "stored" (no compression), so it is quick to make and to read back.
(() => {
  'use strict';
  const KNOWN = ['psiphi-hub', 'psiphi-notes', 'psiphi-shelf', 'psiphi-logos', 'psiphi-calsheet', 'biostage-artwork', 'biostage-pixelart', 'clayframe', 'psiphi-final', 'bstudio-media', 'psiphi-cards', 'psiphi-cella'];
  const TAG = '__psb', FORMAT = 1, LAST = 'psiphi.lastBackup';
  const req = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

  // open a database only if it already exists (never creates one)
  function openExisting(name) {
    return new Promise(res => {
      let r; try { r = indexedDB.open(name); } catch (e) { return res(null); }
      r.onupgradeneeded = () => { try { r.transaction.abort(); } catch (e) { } };
      r.onerror = () => res(null); r.onblocked = () => { };
      r.onsuccess = () => res(r.result);
    });
  }
  async function dbNames() {
    const s = new Set(KNOWN);
    try { if (indexedDB.databases) for (const d of await indexedDB.databases()) if (d.name) s.add(d.name); } catch (e) { }
    return [...s];
  }

  // ---------- turning stored values into JSON plus binary pieces, and back ----------
  function encoder() {
    const bins = []; // {kind:'b'|'a', blob}
    const enc = v => {
      if (v === undefined) return { [TAG]: 'u' };
      if (typeof v === 'number') return isFinite(v) ? v : { [TAG]: 'num', v: String(v) };
      if (typeof v === 'bigint') return { [TAG]: 'big', v: String(v) };
      if (v === null || typeof v !== 'object') return v;
      if (typeof Blob !== 'undefined' && v instanceof Blob) {
        bins.push({ kind: 'b', blob: v }); const o = { [TAG]: 'blob', n: bins.length - 1, type: v.type };
        if (typeof File !== 'undefined' && v instanceof File) { o.name = v.name; o.lm = v.lastModified; } return o;
      }
      if (v instanceof ArrayBuffer) { bins.push({ kind: 'a', blob: new Blob([v]) }); return { [TAG]: 'ab', n: bins.length - 1 }; }
      if (ArrayBuffer.isView(v)) { bins.push({ kind: 'a', blob: new Blob([new Uint8Array(v.buffer, v.byteOffset, v.byteLength)]) }); return { [TAG]: 'ta', t: v.constructor.name, n: bins.length - 1 }; }
      if (v instanceof Date) return { [TAG]: 'date', v: v.getTime() };
      if (v instanceof Map) return { [TAG]: 'map', v: [...v].map(([k, x]) => [enc(k), enc(x)]) };
      if (v instanceof Set) return { [TAG]: 'set', v: [...v].map(enc) };
      if (v instanceof RegExp) return { [TAG]: 're', s: v.source, f: v.flags };
      if (Array.isArray(v)) return v.map(enc);
      const o = {}; for (const k of Object.keys(v)) o[k] = enc(v[k]); return o;
    };
    return { enc, bins };
  }
  function decoder(files, buffers) {
    const TA = { Int8Array, Uint8Array, Uint8ClampedArray, Int16Array, Uint16Array, Int32Array, Uint32Array, Float32Array, Float64Array, DataView };
    if (typeof BigInt64Array !== 'undefined') { TA.BigInt64Array = BigInt64Array; TA.BigUint64Array = BigUint64Array; }
    return (k, v) => {
      if (!v || typeof v !== 'object' || Array.isArray(v) || !(TAG in v)) return v;
      switch (v[TAG]) {
        case 'u': return undefined;
        case 'num': return Number(v.v);
        case 'big': return BigInt(v.v);
        case 'blob': { const e = files['b/' + v.n]; const b = e ? e.blob(v.type || '') : new Blob([], { type: v.type || '' }); return v.name != null ? new File([b], v.name, { type: v.type || '', lastModified: v.lm || Date.now() }) : b; }
        case 'ab': return (buffers['a/' + v.n] || new ArrayBuffer(0)).slice(0);
        case 'ta': { const C = TA[v.t] || Uint8Array, ab = (buffers['a/' + v.n] || new ArrayBuffer(0)).slice(0); return C === DataView ? new DataView(ab) : new C(ab); }
        case 'date': return new Date(v.v);
        case 'map': return new Map(v.v);
        case 'set': return new Set(v.v);
        case 're': return new RegExp(v.s, v.f);
      }
      return v;
    };
  }
  // a revived JSON array of [k,v] pairs for Map is already decoded bottom-up by JSON.parse, so Map/Set need nothing more

  // ---------- a small zip writer and reader ----------
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(u8, c = 0xFFFFFFFF) { for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 255] ^ (c >>> 8); return c; }
  async function crcOf(blob) {
    let c = 0xFFFFFFFF; const STEP = 8 << 20;
    for (let o = 0; o < blob.size; o += STEP) c = crc32(new Uint8Array(await blob.slice(o, o + STEP).arrayBuffer()), c);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }
  async function makeZip(entries, progress) { // entries [{name, blob}]
    const parts = [], central = []; let off = 0, done = 0; const total = entries.reduce((s, e) => s + e.blob.size, 0) || 1;
    const d = new Date(), dt = ((d.getFullYear() - 1980) << 9 | (d.getMonth() + 1) << 5 | d.getDate()), tm = (d.getHours() << 11 | d.getMinutes() << 5 | (d.getSeconds() >> 1));
    for (const e of entries) {
      const name = new TextEncoder().encode(e.name), size = e.blob.size, crc = await crcOf(e.blob);
      if (off + size > 0xFFFFFFF0) throw new Error('This backup is larger than 4 GB. Back up fewer books at a time.');
      const lh = new DataView(new ArrayBuffer(30));
      lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, 0, true); lh.setUint16(10, tm, true); lh.setUint16(12, dt, true);
      lh.setUint32(14, crc, true); lh.setUint32(18, size, true); lh.setUint32(22, size, true); lh.setUint16(26, name.length, true); lh.setUint16(28, 0, true);
      const ch = new DataView(new ArrayBuffer(46));
      ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true); ch.setUint16(10, 0, true); ch.setUint16(12, tm, true); ch.setUint16(14, dt, true);
      ch.setUint32(16, crc, true); ch.setUint32(20, size, true); ch.setUint32(24, size, true); ch.setUint16(28, name.length, true); ch.setUint32(42, off, true);
      parts.push(lh.buffer, name, e.blob); central.push(ch.buffer, name);
      off += 30 + name.length + size; done += size; progress && progress(done / total);
    }
    const cdSize = central.reduce((s, p) => s + (p.byteLength != null ? p.byteLength : p.length), 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, entries.length, true); end.setUint16(10, entries.length, true); end.setUint32(12, cdSize, true); end.setUint32(16, off, true);
    return new Blob([...parts, ...central, end.buffer], { type: 'application/zip' });
  }
  async function readZip(file) {
    const tail = new DataView(await file.slice(Math.max(0, file.size - 65558)).arrayBuffer());
    let e = -1; for (let i = tail.byteLength - 22; i >= 0; i--) if (tail.getUint32(i, true) === 0x06054b50) { e = i; break; }
    if (e < 0) throw new Error('That file is not a Psi Phi backup (not a zip).');
    const count = tail.getUint16(e + 10, true), cdSize = tail.getUint32(e + 12, true), cdOff = tail.getUint32(e + 16, true);
    const cd = new DataView(await file.slice(cdOff, cdOff + cdSize).arrayBuffer()), out = {};
    for (let p = 0, i = 0; i < count; i++) {
      const method = cd.getUint16(p + 10, true), csize = cd.getUint32(p + 20, true), nl = cd.getUint16(p + 28, true), xl = cd.getUint16(p + 30, true), cl = cd.getUint16(p + 32, true), lho = cd.getUint32(p + 42, true);
      const name = new TextDecoder().decode(new Uint8Array(cd.buffer, cd.byteOffset + p + 46, nl)); p += 46 + nl + xl + cl;
      out[name] = { method, csize, lho };
    }
    // where each entry's data starts (after its own local header)
    const files = {};
    for (const [name, en] of Object.entries(out)) {
      const lh = new DataView(await file.slice(en.lho, en.lho + 30).arrayBuffer());
      const start = en.lho + 30 + lh.getUint16(26, true) + lh.getUint16(28, true), raw = file.slice(start, start + en.csize);
      files[name] = en.method === 0 ? { blob: type => raw.slice(0, raw.size, type) }
        : { blob: () => { throw new Error('compressed'); }, inflate: async type => new Blob([await new Response(raw.stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()], { type }) };
    }
    // compressed entries (a zip re-saved by another program) are expanded up front
    for (const [name, f] of Object.entries(files)) if (f.inflate) { const b = await f.inflate(''); files[name] = { blob: type => b.slice(0, b.size, type) }; }
    return files;
  }

  // ---------- making a backup ----------
  async function make(progress) {
    progress = progress || (() => { });
    const { enc, bins } = encoder(), dbs = [], names = await dbNames();
    for (const name of names) {
      const db = await openExisting(name); if (!db) continue;
      const rec = { name, version: db.version, stores: [] };
      const stores = [...db.objectStoreNames];
      if (stores.length) {
        const tx = db.transaction(stores, 'readonly');
        for (const sn of stores) {
          const st = tx.objectStore(sn);
          const s = { name: sn, keyPath: st.keyPath, autoIncrement: st.autoIncrement, indexes: [...st.indexNames].map(n => { const ix = st.index(n); return { name: n, keyPath: ix.keyPath, unique: ix.unique, multiEntry: ix.multiEntry }; }) };
          const [keys, vals] = await Promise.all([req(st.getAllKeys()), req(st.getAll())]);
          s.keys = st.keyPath == null ? keys.map(enc) : null; s.values = vals.map(enc); s.count = vals.length;
          rec.stores.push(s);
        }
      }
      db.close(); dbs.push(rec); progress(0.05 + 0.15 * dbs.length / names.length, 'Reading ' + name);
    }
    const ls = {}; try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); ls[k] = localStorage.getItem(k); } } catch (e) { }
    const counts = {}; for (const d of dbs) for (const s of d.stores) counts[d.name + '/' + s.name] = s.count;
    const manifest = { app: 'psiphi', format: FORMAT, made: Date.now(), origin: location.origin, dbs, ls };
    const entries = [{ name: 'psiphi-backup.json', blob: new Blob([JSON.stringify(manifest)], { type: 'application/json' }) },
      { name: 'README.txt', blob: new Blob(['Psi Phi backup made ' + new Date().toString() + '.\nTo restore: open Psi Phi Home, tap Backup, then Restore from a backup, and choose this file.\n'], { type: 'text/plain' }) },
      ...bins.map((b, i) => ({ name: b.kind + '/' + i, blob: b.blob }))];
    const zip = await makeZip(entries, f => progress(0.2 + 0.8 * f, 'Packing'));
    return { zip, counts, made: manifest.made, items: summary(dbs, ls) };
  }
  function summary(dbs, ls) {
    const c = (db, st) => { const d = dbs.find(x => x.name === db); const s = d && d.stores.find(x => x.name === st); return s ? s.count : 0; };
    let studio = 0, clay = 0; try { studio = JSON.parse(ls['bstudio.index'] || '[]').length; } catch (e) { } try { clay = JSON.parse(ls['clayframe.projects'] || '[]').length; } catch (e) { }
    return [['Books on Shelf', c('psiphi-shelf', 'items')], ['Notes items', c('psiphi-notes', 'items')], ['Studio projects', studio], ['ClayForm sculpts', clay], ['Logos documents', c('psiphi-logos', 'docs')], ['Calsheet books', c('psiphi-calsheet', 'books')], ['Tabula artworks', c('biostage-artwork', 'projects')], ['8-Bit pictures', c('biostage-pixelart', 'projects')], ['Home folders', c('psiphi-hub', 'folders')]].filter(x => x[1]);
  }
  const fileName = t => { const d = new Date(t); const p = n => String(n).padStart(2, '0'); return `PsiPhi-backup-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.zip`; };

  // ---------- restoring ----------
  async function inspect(file) {
    const files = await readZip(file);
    if (!files['psiphi-backup.json']) throw new Error('That zip is not a Psi Phi backup.');
    const text = await files['psiphi-backup.json'].blob('').text(), probe = JSON.parse(text);
    if (probe.app !== 'psiphi') throw new Error('That zip is not a Psi Phi backup.');
    return { files, text, made: probe.made, items: summary(probe.dbs, probe.ls || {}) };
  }
  function openFor(name, version, stores, onBlocked) {
    return new Promise((res, rej) => {
      const r = version ? indexedDB.open(name, version) : indexedDB.open(name);
      r.onupgradeneeded = () => {
        const db = r.result, tx = r.transaction;
        for (const s of stores) {
          const st = db.objectStoreNames.contains(s.name) ? tx.objectStore(s.name) : db.createObjectStore(s.name, s.keyPath == null ? { autoIncrement: s.autoIncrement } : { keyPath: s.keyPath, autoIncrement: s.autoIncrement });
          for (const ix of s.indexes || []) if (!st.indexNames.contains(ix.name)) try { st.createIndex(ix.name, ix.keyPath, { unique: ix.unique, multiEntry: ix.multiEntry }); } catch (e) { }
        }
      };
      r.onblocked = () => onBlocked && onBlocked(name);
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    });
  }
  async function restore(info, mode, progress, onBlocked) { // mode 'replace' or 'merge'
    progress = progress || (() => { });
    const buffers = {};
    for (const name of Object.keys(info.files)) if (name.startsWith('a/')) buffers[name] = await info.files[name].blob('').arrayBuffer();
    const data = JSON.parse(info.text, decoder(info.files, buffers));
    let i = 0, skipped = [];
    for (const d of data.dbs) {
      progress(0.1 + 0.85 * i++ / data.dbs.length, 'Restoring ' + d.name);
      if (!d.stores.length) continue;
      let db = await openExisting(d.name), version = d.version;
      if (db) {
        const missing = d.stores.some(s => !db.objectStoreNames.contains(s.name) || (s.indexes || []).some(ix => !db.transaction(s.name).objectStore(s.name).indexNames.contains(ix.name)));
        const cur = db.version; db.close();
        if (!missing) version = null; // open as it is
        else if (cur >= d.version) version = null; // newer app here: fill the stores it has
      }
      db = await openFor(d.name, version, d.stores, onBlocked);
      for (const s of d.stores) {
        if (!db.objectStoreNames.contains(s.name)) { skipped.push(d.name + '/' + s.name); continue; }
        await new Promise((res, rej) => {
          const tx = db.transaction(s.name, 'readwrite'), st = tx.objectStore(s.name);
          if (mode === 'replace') st.clear();
          // replace: clear, then put everything. merge: only add what is missing, keeping anything already here as it is
          const quiet = r => { r.onerror = e => { e.preventDefault(); e.stopPropagation(); }; };
          s.values.forEach((v, j) => {
            try {
              const args = st.keyPath == null ? [v, s.keys[j]] : [v];
              if (mode === 'replace') st.put(...args); else quiet(st.add(...args));
            } catch (e) { skipped.push(d.name + '/' + s.name + ' #' + j); }
          });
          tx.oncomplete = res; tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error || new Error('Restore was interrupted'));
        });
      }
      db.close();
    }
    try {
      for (const [k, v] of Object.entries(data.ls || {})) {
        if (k === LAST || k === 'psiphi.backupSnooze') continue;
        const cur = localStorage.getItem(k);
        if (mode === 'replace' || cur == null) { localStorage.setItem(k, v); continue; }
        // merging a list of things with ids (like Studio's project list): keep both
        try { const a = JSON.parse(cur), b = JSON.parse(v); if (Array.isArray(a) && Array.isArray(b) && a.concat(b).every(x => x && typeof x === 'object' && 'id' in x)) { const ids = new Set(a.map(x => x.id)); localStorage.setItem(k, JSON.stringify(a.concat(b.filter(x => !ids.has(x.id))))); } } catch (e) { }
      }
    } catch (e) { skipped.push('settings'); }
    progress(1, 'Done');
    return { skipped };
  }

  // ---------- keeping storage ----------
  async function storageState() {
    const s = navigator.storage || {}; let persisted = null, usage = null, quota = null;
    try { if (s.persisted) persisted = await s.persisted(); } catch (e) { }
    if (persisted === false) try { if (s.persist) persisted = await s.persist(); } catch (e) { }
    try { if (s.estimate) { const e = await s.estimate(); usage = e.usage; quota = e.quota; } } catch (e) { }
    return { persisted, usage, quota, standalone: matchMedia('(display-mode: standalone)').matches || !!navigator.standalone };
  }
  const last = () => { try { return +localStorage.getItem(LAST) || 0; } catch (e) { return 0; } };
  const markSaved = t => { try { localStorage.setItem(LAST, String(t || Date.now())); } catch (e) { } };

  // ---------- saving the file: the Share sheet (Save to Files / iCloud) or a download ----------
  async function save(zip, made) {
    const name = fileName(made), file = new File([zip], name, { type: 'application/zip' });
    if (navigator.canShare && navigator.share) {
      try { if (navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: name }); markSaved(made); return 'shared'; } }
      catch (e) { if (e && e.name === 'AbortError') return 'cancelled'; }
    }
    download(zip, name); markSaved(made); return 'downloaded';
  }
  function download(zip, name) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(zip); a.download = name || fileName(Date.now());
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }

  window.PsiBackup = { make, save, download, inspect, restore, storageState, last, markSaved, fileName, readZip, makeZip };
})();
