/* Core: record storage with audit. Works on stores that use the auto number key "id".
   Every create, change, activate and deactivate is written to the audit log in the SAME transaction.
   Records get created_at, updated_at (timestamps) and active (true unless set). Nothing is deleted. */
(function () {
  'use strict';
  var D = HR.db, A = HR.audit, Dt = HR.data = {};

  function defaultLabel(r) { return r.name || r.title || r.code || ('#' + r.id); }
  function labelOf(opt) { return opt && typeof opt.label === 'function' ? opt.label : defaultLabel; }

  /* Runs inside a transaction. cb(record, changed). */
  function saveInTx(os, store, input, opt, merge, cb) {
    var lab = labelOf(opt), reason = opt.reason || '';
    function proceed(old) {
      var rec = merge && old ? Object.assign({}, old, input) : Object.assign({}, input), t = Date.now();
      rec.updated_at = t;
      if (!old) {
        if (input.id == null) delete rec.id;
        rec.created_at = rec.created_at || t;
        if (rec.active === undefined) rec.active = true;
        var rq = os(store).add(rec);
        rq.onsuccess = function () {
          rec.id = rq.result;
          os('audit').add(A.entry({ action: 'create', store: store, recordId: rec.id, label: lab(rec), newValue: A.diff(null, rec).new, reason: reason || 'New record' }));
          cb(rec, true);
        };
        return;
      }
      rec.created_at = old.created_at || t;
      if (rec.active === undefined) rec.active = old.active;
      var d = A.diff(old, rec);
      if (!Object.keys(d.new).length) { cb(old, false); return; }
      os(store).put(rec);
      os('audit').add(A.entry({ action: 'update', store: store, recordId: rec.id, label: lab(rec), oldValue: d.old, newValue: d.new, reason: reason }));
      cb(rec, true);
    }
    if (input.id == null) proceed(null);
    else { var g = os(store).get(input.id); g.onsuccess = function () { proceed(g.result || null); }; }
  }

  Dt.all = function (store) { return D.getAll(store); };
  Dt.get = function (store, id) { return D.get(store, id); };

  /* Saves one record. No id -> new. With id -> the record is replaced (only changed fields are audited).
     opt: {reason, label(rec)}. Resolves with the saved record (unchanged records are not written). */
  Dt.save = function (store, rec, opt) {
    opt = opt || {};
    return D.transact([store, 'audit'], function (os, setResult) {
      saveInTx(os, store, rec, opt, false, function (r) { setResult(r); });
    });
  };

  /* Saves many records in one transaction. Rows with id update that record (merged into the old one
     unless opt.merge === false); rows without id are created. Resolves with the saved records. */
  Dt.saveMany = function (store, rows, opt) {
    opt = opt || {};
    return D.transact([store, 'audit'], function (os, setResult) {
      var out = [], left = rows.length;
      if (!left) { setResult(out); return; }
      rows.forEach(function (r, i) {
        saveInTx(os, store, r, opt, opt.merge !== false, function (rec) { out[i] = rec; if (--left === 0) setResult(out); });
      });
    });
  };

  /* Activate (true) or deactivate (false) a record. labelOf is optional: function(rec) -> text. */
  Dt.setActive = function (store, id, active, reason, labelFn) {
    var lab = labelFn || defaultLabel;
    return D.transact([store, 'audit'], function (os, setResult, fail) {
      var g = os(store).get(id);
      g.onsuccess = function () {
        var rec = g.result;
        if (!rec) { fail(new Error('Record not found.')); return; }
        if ((rec.active !== false) === active) { setResult(rec); return; }
        rec.active = active; rec.updated_at = Date.now();
        os(store).put(rec);
        os('audit').add(A.entry({
          action: active ? 'activate' : 'deactivate', store: store, recordId: rec.id, label: lab(rec),
          oldValue: { active: !active }, newValue: { active: active }, reason: reason
        }));
        setResult(rec);
      };
    });
  };

  /* Permanent deletion. The old record is retained only as minimal audit metadata. */
  Dt.deleteMany = function (store, rows, opt) {
    opt = opt || {};
    if (store !== 'attendance') return Promise.reject(new Error('Permanent deletion is restricted to attendance records.'));
    rows = rows || [];
    if (!rows.length) return Promise.resolve(0);
    var months = {};
    rows.forEach(function (r) { if (r.date) months[r.date.slice(0, 7)] = true; });
    var monthKeys = Object.keys(months);
    return Promise.all([Dt.all('pay_runs'), HR.leave && HR.leave.lockedMonths ? HR.leave.lockedMonths() : Promise.resolve({})])
      .then(function (checks) {
        var approved = {};
        checks[0].forEach(function (r) { if (r.active !== false && r.status === 'Approved') approved[r.month] = true; });
        var paid = monthKeys.filter(function (m) { return approved[m]; });
        if (paid.length) throw new Error('Payroll is approved for ' + paid.join(', ') + '. Reopen payroll before deleting attendance.');
        var locked = checks[1] || {}, blocked = monthKeys.filter(function (m) { return locked[m]; });
        if (blocked.length) throw new Error('Attendance month ' + blocked.join(', ') + ' is locked. Unlock it before deleting attendance.');
        return HR.leave && HR.leave.guard ? HR.leave.guard(store, rows) : null;
      }).then(function () {
        return D.transact([store, 'audit'], function (os, setResult, fail) {
          var left = rows.length, removed = 0;
          rows.forEach(function (row) {
            var g = os(store).get(row.id);
            g.onsuccess = function () {
              var old = g.result;
              if (!old) { if (--left === 0) setResult(removed); return; }
              if (old.date !== row.date) { fail(new Error('An attendance record changed after preview. Preview the date range again before deleting.')); return; }
              os(store).delete(old.id);
              os('audit').add(A.entry({
                action: 'delete', store: store, recordId: old.id,
                label: opt.label ? opt.label(old) : defaultLabel(old),
                oldValue: { empCode: old.empCode || '', date: old.date || '' }, newValue: null,
                reason: opt.reason || 'Permanent attendance deletion'
              }));
              removed++;
              if (--left === 0) setResult(removed);
            };
          });
        });
      });
  };
})();
