// Home: the Backup button, the "your work is safe?" bar, and the backup / restore panel.
(() => {
  'use strict';
  const B = window.PsiBackup; if (!B) return;
  const $ = s => document.querySelector(s);
  function h(tag, a, ...kids) {
    const el = document.createElement(tag);
    if (a) for (const k in a) { const v = a[k]; if (v == null || v === false) continue; if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v); else el.setAttribute(k, v === true ? '' : v); }
    for (const c of kids.flat(5)) if (c != null && c !== false) el.append(c.nodeType ? c : String(c));
    return el;
  }
  const mb = n => n == null ? '' : n < 1 << 20 ? Math.max(1, Math.round(n / 1024)) + ' KB' : n < 1 << 30 ? (n / (1 << 20)).toFixed(n < 10 << 20 ? 1 : 0) + ' MB' : (n / (1 << 30)).toFixed(2) + ' GB';
  const ago = t => { if (!t) return 'never'; const d = (Date.now() - t) / 864e5; return d < 1 / 24 ? 'just now' : d < 1 ? Math.round(d * 24) + ' h ago' : d < 2 ? 'yesterday' : Math.round(d) + ' days ago'; };
  const when = t => new Date(t).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

  // header button
  const btn = h('button', { class: 'btn', id: 'backupBtn', type: 'button', title: 'Back up or restore all your work', onclick: () => panel() }, '🛟 Backup');
  const q = $('#q'); if (q) q.before(btn); else document.body.append(btn);

  // the bar under the header: shown when a backup is due (never, or over a week)
  async function bar() {
    const old = $('#safebar'); if (old) old.remove();
    const st = await B.storageState(), last = B.last(), due = !last || Date.now() - last > 7 * 864e5;
    btn.classList.toggle('on', due);
    let snooze = 0; try { snooze = +localStorage.getItem('psiphi.backupSnooze') || 0; } catch (e) { }
    if (!due || Date.now() < snooze || (st.usage != null && st.usage < 200 * 1024 && !last)) return;
    const b = h('div', { class: 'tipbar', id: 'safebar', style: { borderColor: '#6b5330' } }, h('span', {}, '🛟'),
      h('span', { class: 'grow' }, h('b', {}, last ? 'Last backup ' + ago(last) + '. ' : 'No backup yet. '), 'Your work is saved only on this device. A backup file in Files or iCloud keeps it safe if Safari ever clears it.'),
      h('button', { class: 'btn primary', type: 'button', onclick: () => panel(true) }, 'Back up now'),
      h('button', { class: 'btn', type: 'button', title: 'Remind me tomorrow', onclick: () => { try { localStorage.setItem('psiphi.backupSnooze', String(Date.now() + 864e5)); } catch (e) { } b.remove(); } }, 'Later'));
    $('#tip').append(b);
  }

  function dialog() {
    const d = h('dialog', { style: { background: '#26262d', color: 'var(--ink)', border: '1px solid var(--rule)', borderRadius: '16px', padding: '18px 20px', width: 'min(520px,94vw)', maxHeight: '88vh', overflow: 'auto' } });
    d.addEventListener('close', () => setTimeout(() => d.remove(), 50));
    document.body.append(d); d.showModal(); return d;
  }
  const row = (...k) => h('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', justifyContent: 'flex-end', marginTop: '14px' } }, ...k);
  const p = (t, muted) => h('p', { style: { margin: '8px 0', color: muted ? 'var(--muted)' : 'inherit', fontSize: muted ? '13.5px' : '15px' } }, t);
  const list = items => h('ul', { style: { margin: '6px 0', paddingLeft: '20px', columns: 2, fontSize: '14px' } }, items.map(([k, n]) => h('li', {}, h('span', { style: { color: 'var(--muted)' } }, k + ': '), n)));
  function bar2() { const o = h('div', { style: { height: '8px', borderRadius: '4px', background: 'var(--panel)', overflow: 'hidden', margin: '12px 0 4px' } }); const i = h('div', { style: { height: '100%', width: '0%', background: 'var(--accent)', transition: 'width .15s' } }); o.append(i); return { el: o, set: f => { i.style.width = Math.round(f * 100) + '%'; } }; }

  async function panel(start) {
    const d = dialog(), st = await B.storageState(), last = B.last();
    const kept = st.persisted === true ? '✓ Safari has agreed to keep Psi Phi’s storage.' : st.standalone ? 'Safari may still clear storage if the iPad runs very low on space.' : 'Opened in a Safari tab, storage can be cleared after a few weeks unused. Adding Psi Phi to the Home Screen helps a lot.';
    d.append(h('div', { style: { fontWeight: 700, fontSize: '18px' } }, '🛟 Backup'),
      p('Everything you make in every Psi Phi app is saved on this device' + (st.usage != null ? ' (' + mb(st.usage) + ' used)' : '') + '. Last backup: ' + (last ? when(last) + ' (' + ago(last) + ')' : 'never') + '.'),
      p(kept, true),
      p('A backup is one .zip file with all your books, notes, sculpts, projects, folders and settings. Save it to Files → iCloud Drive and it is safe even if this iPad is lost.', true),
      row(h('button', { class: 'btn', type: 'button', onclick: () => { d.close(); restorePanel(); } }, '⤒ Restore from a backup…'), h('button', { class: 'btn', type: 'button', onclick: () => d.close() }, 'Close'), h('button', { class: 'btn primary', type: 'button', id: 'bkGo', onclick: () => { d.close(); backupNow(); } }, 'Back up everything')));
    if (start) { d.close(); backupNow(); }
  }

  async function backupNow(then) {
    const d = dialog(), pr = bar2(), msg = p('Gathering your work…', true);
    d.append(h('div', { style: { fontWeight: 700, fontSize: '18px' } }, '🛟 Making a backup'), pr.el, msg);
    let r;
    try { r = await B.make((f, m) => { pr.set(f); if (m) msg.textContent = m + '…'; }); }
    catch (e) { msg.textContent = 'The backup could not be made: ' + (e && e.message || e); d.append(row(h('button', { class: 'btn', type: 'button', onclick: () => d.close() }, 'Close'))); return false; }
    pr.set(1); msg.remove();
    const done = new Promise(res => {
      d.append(p('Ready: ' + B.fileName(r.made) + ' · ' + mb(r.zip.size)), r.items.length ? list(r.items) : p('(Nothing has been made yet, but settings are included.)', true),
        p('Tap Save, then choose “Save to Files” and pick iCloud Drive (a folder like “Psi Phi backups” is handy).', true),
        row(h('button', { class: 'btn', type: 'button', onclick: () => { d.close(); res(false); } }, 'Cancel'),
          h('button', { class: 'btn', type: 'button', title: 'Download the file instead', onclick: () => { B.download(r.zip, B.fileName(r.made)); B.markSaved(r.made); d.close(); res(true); } }, 'Download'),
          h('button', { class: 'btn primary', type: 'button', onclick: async () => { const how = await B.save(r.zip, r.made); if (how !== 'cancelled') { d.close(); res(true); } } }, 'Save…')));
    });
    const ok = await done; bar(); if (ok && then) then(); return ok;
  }

  function restorePanel() {
    const d = dialog(), inp = h('input', { type: 'file', accept: '.zip,application/zip', style: { display: 'none' } });
    const body = h('div');
    d.append(h('div', { style: { fontWeight: 700, fontSize: '18px' } }, '⤒ Restore from a backup'), inp, body);
    body.append(p('Choose a Psi Phi backup .zip from Files.', true), row(h('button', { class: 'btn', type: 'button', onclick: () => d.close() }, 'Cancel'), h('button', { class: 'btn primary', type: 'button', onclick: () => inp.click() }, 'Choose backup file…')));
    inp.addEventListener('change', async () => {
      const f = inp.files && inp.files[0]; if (!f) return;
      body.textContent = ''; body.append(p('Reading ' + f.name + '…', true));
      let info; try { info = await B.inspect(f); } catch (e) { body.textContent = ''; body.append(p(e.message || String(e)), row(h('button', { class: 'btn', type: 'button', onclick: () => d.close() }, 'Close'))); return; }
      body.textContent = '';
      let mode = 'merge';
      const opt = (v, t, sub) => h('label', { style: { display: 'flex', gap: '10px', alignItems: 'flex-start', padding: '8px 10px', border: '1px solid var(--rule)', borderRadius: '10px', marginTop: '8px', cursor: 'pointer' } }, h('input', { type: 'radio', name: 'rmode', value: v, checked: v === mode, onchange: () => { mode = v; } }), h('span', {}, h('b', {}, t), h('br'), h('span', { style: { color: 'var(--muted)', fontSize: '13.5px' } }, sub)));
      body.append(p('Backup from ' + when(info.made) + ' (' + mb(f.size) + '):'), info.items.length ? list(info.items) : p('(empty)', true),
        opt('merge', 'Add to what’s here', 'Brings back anything that’s missing. Everything already here stays exactly as it is.'),
        opt('replace', 'Replace with the backup', 'Makes each app exactly as it was in the backup. Anything made since is removed.'),
        p('Close any other Psi Phi windows first. To be extra safe, back up what’s here now before restoring.', true),
        row(h('button', { class: 'btn', type: 'button', onclick: () => d.close() }, 'Cancel'),
          h('button', { class: 'btn', type: 'button', onclick: () => { d.close(); backupNow(() => run(info, mode)); } }, 'Back up current first'),
          h('button', { class: 'btn primary', type: 'button', onclick: () => { d.close(); run(info, mode); } }, 'Restore')));
    });
  }
  async function run(info, mode) {
    const d = dialog(), pr = bar2(), msg = p('Restoring…', true), warn = p('', true);
    d.append(h('div', { style: { fontWeight: 700, fontSize: '18px' } }, '⤒ Restoring'), pr.el, msg, warn);
    try {
      const r = await B.restore(info, mode, (f, m) => { pr.set(f); if (m) msg.textContent = m + '…'; }, () => { warn.textContent = 'Waiting for other Psi Phi windows to close…'; });
      B.markSaved(info.made);
      msg.textContent = r.skipped.length ? 'Restored, apart from: ' + r.skipped.slice(0, 6).join(', ') + (r.skipped.length > 6 ? '…' : '') : 'Everything is back.'; warn.textContent = '';
      d.append(row(h('button', { class: 'btn primary', type: 'button', onclick: () => location.reload() }, 'Done')));
    } catch (e) { msg.textContent = 'Restore stopped: ' + (e && e.message || e); d.append(row(h('button', { class: 'btn', type: 'button', onclick: () => location.reload() }, 'Close'))); }
  }

  bar();
  window.PsiHomeBackup = { panel, backupNow, restorePanel, bar };
})();
