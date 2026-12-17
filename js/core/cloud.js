/* Core: cloud sync with Supabase (login, save-through, reconcile). Plain fetch, no library, works offline.
   IndexedDB stays the working copy. Every change is saved locally AND queued in the "_outbox" store in the SAME
   transaction, then pushed to Supabase table hrms_records. At sign-in the app reconciles local and cloud data:
   a record missing on one side is copied, otherwise the newer change wins. Attendance deletions use cloud tombstones
   so another browser cannot resurrect a permanently removed attendance row. */
(function () {
  'use strict';
  var D = HR.db, C = HR.cloud = {}, CFG = window.HR_CLOUD || null;
  var OUT = '_outbox', NOSYNC = {}, SKEY = 'hrms.cloud.session', LINK = 'hrms.cloud.linked';
  NOSYNC[OUT] = 1;
  var session = null, pending = 0, busy = false, timer = null, state = 'idle', statusEl = null, lastError = '';

  function off() { try { return localStorage.getItem('hrms.cloud.off') === '1'; } catch (e) { return false; } }
  C.enabled = !!(CFG && CFG.url && CFG.key) && !off();

  D.defineStore({ name: OUT, keyPath: 'k' });

  /* ---------- small helpers ---------- */
  function ts(store, rec) { return (store === 'audit' ? rec.ts : (rec.updated_at || rec.created_at)) || 0; }
  function iso(t) { var d = new Date(+t || 0); return isNaN(d) ? new Date(0).toISOString() : d.toISOString(); }
  function sid(key) { return String(key); }
  function saveSession(s) { try { s ? localStorage.setItem(SKEY, JSON.stringify(s)) : localStorage.removeItem(SKEY); } catch (e) { /* ignore */ } }
  function loadSession() { try { return JSON.parse(localStorage.getItem(SKEY) || 'null'); } catch (e) { return null; } }
  function isNet(e) { return e && (e.name === 'TypeError' || e.netError); }

  /* ---------- Supabase REST ---------- */
  function raw(path, opt) {
    opt = opt || {};
    var headers = Object.assign({ apikey: CFG.key, 'Content-Type': 'application/json' }, opt.headers || {});
    return fetch(CFG.url + path, { method: opt.method || 'GET', headers: headers, body: opt.body }).then(function (r) {
      return r.text().then(function (t) {
        var j = null; try { j = t ? JSON.parse(t) : null; } catch (e) { j = null; }
        if (!r.ok) { var err = new Error((j && (j.msg || j.message || j.error_description || j.error)) || ('Server error ' + r.status)); err.status = r.status; throw err; }
        return { json: j, headers: r.headers };
      });
    });
  }

  function adopt(j) {
    session = { access: j.access_token, refresh: j.refresh_token, exp: Date.now() + (j.expires_in || 3600) * 1000, uid: j.user && j.user.id, email: j.user && j.user.email };
    if (!session.uid && loadSession()) session.uid = loadSession().uid;
    saveSession(session);
    return session;
  }

  function refresh() {
    return raw('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: JSON.stringify({ refresh_token: session.refresh }) })
      .then(function (r) { var old = session; adopt(r.json); if (!session.uid) session.uid = old.uid; if (!session.email) session.email = old.email; saveSession(session); return session; });
  }

  function token() {
    if (session.exp - Date.now() > 60000) return Promise.resolve(session.access);
    return refresh().then(function () { return session.access; }).catch(function (e) {
      if (e.status === 400 || e.status === 401 || e.status === 403) { expired(); }
      throw e;
    });
  }

  function expired() { saveSession(null); alert('Your sign-in has expired. Please sign in again.'); location.reload(); }

  function rest(path, opt) {
    return token().then(function (t) {
      opt = opt || {};
      opt.headers = Object.assign({ Authorization: 'Bearer ' + t }, opt.headers || {});
      return raw('/rest/v1/' + path, opt);
    });
  }

  /* ---------- login screen ---------- */
  function login() {
    return new Promise(function (resolve) {
      var box = document.getElementById('boot'), h = HR.h;
      box.hidden = false; box.className = ''; box.innerHTML = '';
      var msg = h('p', { class: 'err-box', text: '', style: 'display:none' });
      var email = h('input', { type: 'email', class: 'inp', placeholder: 'Email', autocomplete: 'username', required: 'required', style: 'width:100%;margin:6px 0' });
      var pass = h('input', { type: 'password', class: 'inp', placeholder: 'Password', autocomplete: 'current-password', required: 'required', style: 'width:100%;margin:6px 0' });
      var btn = h('button', { type: 'submit', class: 'btn primary', text: 'Sign in', style: 'width:100%;margin-top:8px' });
      var form = h('form', { style: 'max-width:340px;margin:12vh auto;text-align:left;background:#fff;padding:26px;border:1px solid #d9dde8;border-radius:8px' }, [
        h('h3', { text: 'Sangam HRMS', style: 'margin:0 0 4px' }),
        h('p', { class: 'muted', text: 'HR admin sign-in', style: 'margin:0 0 10px' }), msg, email, pass, btn
      ]);
      form.addEventListener('submit', function (ev) {
        ev.preventDefault(); btn.disabled = true; btn.textContent = 'Signing in\u2026'; msg.style.display = 'none';
        raw('/auth/v1/token?grant_type=password', { method: 'POST', body: JSON.stringify({ email: email.value.trim(), password: pass.value }) })
          .then(function (r) { adopt(r.json); box.innerHTML = 'Loading HR system\u2026'; resolve(session); })
          .catch(function (e) {
            btn.disabled = false; btn.textContent = 'Sign in'; msg.style.display = '';
            msg.textContent = isNet(e) ? 'No internet connection. Sign-in needs internet the first time.' : (e.status === 400 ? 'Wrong email or password.' : e.message);
          });
      });
      box.appendChild(form); email.focus();
    });
  }

  function ensureSession() {
    session = loadSession();
    if (!session || !session.refresh) return login();
    if (session.exp - Date.now() > 60000) return Promise.resolve(session);
    return refresh().catch(function (e) {
      if (isNet(e)) return session;              /* offline: keep working locally */
      saveSession(null); session = null; return login();
    });
  }

  /* ---------- save-through: every local write is queued in the same transaction ---------- */
  var rawTransact = D.transact;
  D.transact = function (names, fn) {
    if (!C.enabled) return rawTransact(names, fn);
    var tracked = names.some(function (n) { return !NOSYNC[n]; });
    var list = tracked && names.indexOf(OUT) < 0 ? names.concat([OUT]) : names;
    return rawTransact(list, function (os, setResult, fail) {
      function mark(store, key) { if (key != null && key !== '') os(OUT).put({ k: store + '|' + sid(key), store: store, key: key, n: Date.now() + Math.random() }); }
      function wrap(name) {
        var st = os(name);
        if (NOSYNC[name]) return st;
        var kp = D.keyPathOf(name);
        return new Proxy(st, { get: function (t, p) {
          var v = t[p];
          if (p === 'put' || p === 'add') {
            return function (rec) {
              var r = t[p].apply(t, arguments);
              if (rec && rec[kp] != null) mark(name, rec[kp]);
              else r.addEventListener('success', function () { mark(name, r.result); });
              return r;
            };
          }
          if (p === 'delete') {
            return function (key) {
              var r = t.delete(key);
              os(OUT).put({ k: name + '|' + sid(key), store: name, key: key, op: 'delete', n: Date.now() + Math.random() });
              return r;
            };
          }
          return typeof v === 'function' ? v.bind(t) : v;
        } });
      }
      return fn(wrap, setResult, fail);
    }).then(function (res) { if (tracked) schedule(1500); return res; });
  };
  D.put = function (s, rec) { return D.transact([s], function (os, set) { var r = os(s).put(rec); r.onsuccess = function () { set(r.result); }; }); };
  D.add = function (s, rec) { return D.transact([s], function (os, set) { var r = os(s).add(rec); r.onsuccess = function () { set(r.result); }; }); };

  /* ---------- push (outbox -> cloud) ---------- */
  function setState(s, err) { state = s; lastError = err || ''; paint(); }

  function countPending() { return D.count(OUT).then(function (n) { pending = n; paint(); return n; }); }

  function chunks(rows) {
    var out = [], cur = [], size = 0;
    rows.forEach(function (r) {
      var len = JSON.stringify(r).length;
      if (cur.length && (size + len > 900000 || cur.length >= 1000)) { out.push(cur); cur = []; size = 0; }
      cur.push(r); size += len;
    });
    if (cur.length) out.push(cur);
    return out;
  }

  function clearSent(entries) {
    return rawTransact([OUT], function (os) {
      entries.forEach(function (e) {
        var g = os(OUT).get(e.k);
        g.onsuccess = function () { if (g.result && g.result.n === e.n) os(OUT).delete(e.k); };
      });
    });
  }

  function flush() {
    if (!C.enabled || !session || busy) return Promise.resolve();
    if (typeof navigator !== 'undefined' && navigator.onLine === false) { return countPending().then(function () { setState('offline'); }); }
    busy = true; setState('saving');
    var entries;
    return D.getAll(OUT).then(function (list) {
      entries = list;
      return Promise.all(list.map(function (e) { return D.get(e.store, e.key); }));
    }).then(function (recs) {
      var rows = [], sent = [];
      entries.forEach(function (e, i) {
        var rec = recs[i];
        if (e.op === 'delete') {
          var now = Date.now();
          rows.push({ owner_id: session.uid, store_name: e.store, record_id: sid(e.key),
            data: { _deleted: true, deleted_at: iso(now) }, updated_at: iso(now) });
          sent.push(e);
          return;
        }
        if (!rec) { sent.push(e); return; }
        rows.push({ owner_id: session.uid, store_name: e.store, record_id: sid(e.key), data: rec, updated_at: iso(ts(e.store, rec)) });
        sent.push(e);
      });
      var seq = Promise.resolve();
      chunks(rows).forEach(function (part) {
        seq = seq.then(function () {
          return rest('hrms_records?on_conflict=owner_id,store_name,record_id', { method: 'POST', body: JSON.stringify(part), headers: { Prefer: 'resolution=merge-duplicates,return=minimal' } });
        });
      });
      return seq.then(function () { return clearSent(sent); });
    }).then(countPending).then(function () { busy = false; setState(pending ? 'saving' : 'synced'); if (pending) schedule(3000); })
      .catch(function (e) {
        busy = false;
        return countPending().then(function () { setState(isNet(e) ? 'offline' : 'error', e.message); schedule(30000); });
      });
  }

  function schedule(ms) { if (!C.enabled || !session) return; clearTimeout(timer); timer = setTimeout(flush, ms); }
  C.flush = flush;

  /* ---------- reconcile (first load and "Sync now") ---------- */
  function fetchAll() {
    var out = [], size = 500;
    function page(from) {
      return rest('hrms_records?select=store_name,record_id,data&order=store_name,record_id', { headers: { Range: from + '-' + (from + size - 1), 'Range-Unit': 'items' } }).then(function (r) {
        var rows = r.json || []; out = out.concat(rows);
        return rows.length === size ? page(from + size) : out;
      });
    }
    return page(0);
  }

  C.sync = function () {
    var names = D.stores().filter(function (n) { return !NOSYNC[n]; }), local = {}, cloud, pendingDeletes = {}, report = { pulled: 0, pushed: 0, same: 0, conflicts: 0 };
    return Promise.all([fetchAll(), D.getAll(OUT), Promise.all(names.map(function (n) { return D.getAll(n).then(function (rows) { local[n] = rows; }); }))]).then(function (res) {
      cloud = res[0];
      res[1].forEach(function (e) { if (e.op === 'delete') pendingDeletes[e.store + '|' + sid(e.key)] = true; });
      var localCount = 0; names.forEach(function (n) { localCount += local[n].length; });
      var linked = null; try { linked = localStorage.getItem(LINK); } catch (e) { /* ignore */ }
      if (cloud.length && localCount && linked !== session.uid) {
        var go = confirm('This browser already has HR data (' + localCount + ' records) and the cloud also has data (' + cloud.length + ' records).\n\n' +
          'Merge them? For records that exist on both sides the NEWER change is kept. Nothing is deleted.\n\nTake a backup first if unsure. OK = merge, Cancel = sign out.');
        if (!go) { saveSession(null); location.reload(); return new Promise(function () { /* page reloads */ }); }
      }
      var byKey = {}; names.forEach(function (n) { var kp = D.keyPathOf(n); byKey[n] = {}; local[n].forEach(function (r) { byKey[n][sid(r[kp])] = r; }); });
      var toLocal = [], toDelete = [], toCloud = [], seen = {};
      cloud.forEach(function (row) {
        var s = row.store_name; if (!byKey[s]) return;
        var key = s + '|' + row.record_id;
        seen[key] = 1;
        if (pendingDeletes[key]) return;
        var lr = byKey[s][row.record_id], cr = row.data;
        if (cr && cr._deleted === true) { if (lr) toDelete.push([s, row.record_id]); return; }
        if (!lr) { toLocal.push([s, cr]); return; }
        var lt = ts(s, lr), ct = ts(s, cr);
        if (ct > lt) toLocal.push([s, cr]);
        else if (lt > ct) toCloud.push([s, lr]);
        else if (JSON.stringify(lr) !== JSON.stringify(cr)) report.conflicts++;
        else report.same++;
      });
      names.forEach(function (n) { var kp = D.keyPathOf(n); local[n].forEach(function (r) { if (!seen[n + '|' + sid(r[kp])]) toCloud.push([n, r]); }); });
      report.pulled = toLocal.length + toDelete.length; report.pushed = toCloud.length;
      if (!toLocal.length && !toDelete.length && !toCloud.length) return null;
      var touched = {}; toLocal.concat(toDelete).concat(toCloud).forEach(function (x) { touched[x[0]] = 1; });
      return rawTransact(Object.keys(touched).concat([OUT]), function (os) {
        toLocal.forEach(function (x) { os(x[0]).put(x[1]); });
        toDelete.forEach(function (x) { os(x[0]).delete(isNaN(Number(x[1])) ? x[1] : Number(x[1])); });
        toCloud.forEach(function (x) { var kp = D.keyPathOf(x[0]); os(OUT).put({ k: x[0] + '|' + sid(x[1][kp]), store: x[0], key: x[1][kp], n: Date.now() + Math.random() }); });
      });
    }).then(function () {
      try { localStorage.setItem(LINK, session.uid); } catch (e) { /* ignore */ }
      C.lastReport = report;
      countPending().then(flush);          /* push runs in the background; the outbox survives a closed tab */
      return report;
    });
  };

  /* ---------- status + sign-out in the top bar ---------- */
  var LABEL = { idle: '', saving: 'Saving\u2026', synced: '\u2601 Saved to cloud', offline: 'Offline \u2013 will save when online', error: 'Cloud save problem \u2013 click to retry' };
  function paint() {
    if (!statusEl) return;
    var t = LABEL[state] || '';
    if (pending && state !== 'synced') t += ' (' + pending + ' waiting)';
    statusEl.textContent = t; statusEl.title = lastError || 'Click to sync now';
    statusEl.style.color = state === 'error' ? '#b3261e' : (state === 'offline' ? '#8a5a00' : '#4a5570');
  }
  function mountBar() {
    var bar = document.getElementById('topbar'), h = HR.h; if (!bar) return;
    bar.style.display = 'flex'; bar.style.alignItems = 'center'; bar.style.gap = '14px';
    var title = document.getElementById('page-title'); if (title) title.style.flex = '1';
    statusEl = h('button', { type: 'button', class: 'btn', style: 'border:0;background:none;font-size:13px', onClick: function () { C.sync().then(function (r) { if (r && r.pulled) { location.reload(); } }).catch(function (e) { setState(isNet(e) ? 'offline' : 'error', e.message); }); } });
    bar.appendChild(statusEl);
    bar.appendChild(h('span', { class: 'muted', style: 'font-size:13px', text: session && session.email || '' }));
    bar.appendChild(h('button', { type: 'button', class: 'btn', text: 'Sign out', onClick: signOut }));
    paint();
  }
  function signOut() {
    flush().then(countPending).then(function (n) {
      if (n && !confirm(n + ' change(s) are not saved to the cloud yet. Sign out anyway? They stay in this browser and are sent at the next sign-in.')) return;
      saveSession(null); location.reload();
    });
  }

  /* ---------- start-up hook (called by HR.start after the database opens) ---------- */
  C.begin = function () {
    if (!C.enabled) return Promise.resolve();
    return ensureSession().then(function () {
      return C.sync().catch(function (e) {
        if (!isNet(e)) throw e;
        return countPending().then(function () { setState('offline'); HR.ui && HR.ui.toast && HR.ui.toast('No internet: working from this browser\u2019s saved data.', 'warn'); });
      });
    }).then(function () {
      setTimeout(mountBar, 0);
      window.addEventListener('online', function () { flush(); });
      setInterval(flush, 60000);
      window.addEventListener('beforeunload', function (ev) { if (pending) { ev.preventDefault(); ev.returnValue = ''; } });
      return countPending();
    });
  };
})();
