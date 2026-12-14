/* Core: audit log. Every change is stored with what, when, old value, new value, reason. */
(function () {
  'use strict';
  var A = HR.audit = {};
  var SKIP = { id: 1, created_at: 1, updated_at: 1 };

  HR.db.defineStore({ name: 'audit', indexes: [{ name: 'ts' }, { name: 'store' }, { name: 'recordId' }] });

  /* Keeps big values (images) out of the log. */
  A.safe = function (v) {
    if (typeof v === 'string' && v.length > 200 && v.indexOf('data:') === 0) return '[image]';
    return v === undefined ? null : v;
  };

  /* Changed fields only: {old:{field:oldValue}, new:{field:newValue}}. */
  A.diff = function (oldRec, newRec) {
    var o = {}, n = {}, keys = {};
    Object.keys(oldRec || {}).concat(Object.keys(newRec || {})).forEach(function (k) { keys[k] = 1; });
    Object.keys(keys).forEach(function (k) {
      if (SKIP[k]) return;
      var a = oldRec ? oldRec[k] : undefined, b = newRec ? newRec[k] : undefined;
      if (JSON.stringify(a) !== JSON.stringify(b)) { o[k] = A.safe(a); n[k] = A.safe(b); }
    });
    return { old: o, new: n };
  };

  /* Build one audit record (not saved). o: {action, store, recordId, label, oldValue, newValue, reason} */
  A.entry = function (o) {
    return {
      ts: Date.now(),
      action: o.action,
      store: o.store || '',
      recordId: o.recordId == null ? '' : o.recordId,
      label: o.label || '',
      oldValue: o.oldValue === undefined ? null : o.oldValue,
      newValue: o.newValue === undefined ? null : o.newValue,
      reason: o.reason || ''
    };
  };

  /* Save one audit record on its own (for actions that change no data store). */
  A.log = function (o) { return HR.db.put('audit', A.entry(o)); };

  A.all = function () {
    return HR.db.getAll('audit').then(function (list) {
      return list.sort(function (a, b) { return b.ts - a.ts || b.id - a.id; });
    });
  };

  A.recent = function (n) { return A.all().then(function (l) { return l.slice(0, n); }); };

  A.forRecord = function (store, id, limit) {
    return HR.db.getByIndex('audit', 'recordId', id).then(function (list) {
      list = list.filter(function (e) { return e.store === store; })
        .sort(function (a, b) { return b.ts - a.ts || b.id - a.id; });
      return limit ? list.slice(0, limit) : list;
    });
  };

  function show(v) { return v === null || v === undefined || v === '' ? '(blank)' : (typeof v === 'object' ? JSON.stringify(v) : String(v)); }

  /* Plain-text summary of one entry, e.g. "phone: 98xxxx → 97xxxx; city: Surat → Vapi". */
  A.describe = function (e) {
    if (e.action === 'setting') return show(e.oldValue) + ' → ' + show(e.newValue);
    var nv = e.newValue || {}, ov = e.oldValue || {}, keys = Object.keys(nv).filter(function (k) { return k !== 'list'; });
    if (!keys.length) return e.action === 'restore' && nv.records != null ? nv.records + ' records restored' : '';
    if (e.action === 'create') return keys.map(function (k) { return k + ': ' + show(nv[k]); }).join('; ');
    if (e.action === 'delete') return 'Removed record';
    return keys.map(function (k) { return k + ': ' + show(ov[k]) + ' → ' + show(nv[k]); }).join('; ');
  };
})();
