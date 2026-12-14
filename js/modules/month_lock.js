/* Month lock and unlock, and the guard that stops changes in a locked month - Sangam HRMS (Phase 5)
   Load last of the Phase 5 files. Registers the "month_lock" module. */
(function () {
  'use strict';

  var U = HR.util, h = HR.h, A = HR.attendance, L = HR.leave, D = HR.data;
  var blank = A.blank;
  var GUARDED = { attendance: 1, leave_requests: 1 };

  /* ---------- guard: wraps HR.data save functions for attendance and leave entries ---------- */
  function recMonths(store, rec) {
    if (!rec) { return []; }
    if (store === 'attendance') { return rec.date ? [L.monthOf(rec.date)] : []; }
    return L.monthsBetween(rec.fromDate, rec.toDate);
  }

  function guard(store, recs) {
    if (!GUARDED[store] || !recs.length) { return Promise.resolve(); }
    var withId = recs.filter(function (r) { return r && r.id !== undefined && r.id !== null; });
    var olds = !withId.length ? Promise.resolve([])
      : withId.length <= 20 ? Promise.all(withId.map(function (r) { return D.get(store, r.id); }))
      : D.all(store).then(function (all) {
        var ids = {}; withId.forEach(function (r) { ids[r.id] = 1; });
        return all.filter(function (r) { return ids[r.id]; });
      });
    return Promise.all([L.lockedMonths(), olds]).then(function (res) {
      var locked = res[0], bad = {};
      recs.concat(res[1].filter(Boolean)).forEach(function (r) {
        recMonths(store, r).forEach(function (m) { if (locked[m]) { bad[m] = 1; } });
      });
      var list = Object.keys(bad).sort();
      if (list.length) {
        throw new Error('Month ' + list.map(L.monthLabel).join(', ') + ' is locked. Unlock it first (Monthly reports > Month lock).');
      }
    });
  }

  function install() {
    if (D.lockGuardInstalled) { return; }
    D.lockGuardInstalled = true;
    var oSave = D.save, oMany = D.saveMany, oActive = D.setActive;
    D.save = function (store, rec) {
      var args = arguments;
      return guard(store, [rec]).then(function () { return oSave.apply(D, args); });
    };
    D.saveMany = function (store, rows) {
      var args = arguments;
      return guard(store, rows || []).then(function () { return oMany.apply(D, args); });
    };
    D.setActive = function (store, id) {
      var args = arguments;
      if (!GUARDED[store]) { return oActive.apply(D, args); }
      return D.get(store, id).then(function (rec) { return guard(store, [rec]); })
        .then(function () { return oActive.apply(D, args); });
    };
  }
  install();
  L.guard = guard;

  /* ---------- screen ---------- */
  function problems(row) {
    var msgs = [];
    if (!L.yes(L.setting('lock.allowBeforeMonthEnd', false)) && L.monthEnd(row.month) >= U.today()) { msgs.push('The month has not ended yet.'); }
    if (L.yes(L.setting('lock.blockOnReview', true)) && row.review) { msgs.push(row.review + ' attendance record(s) still need review.'); }
    if (L.yes(L.setting('lock.blockOnPending', true)) && row.pending) { msgs.push(row.pending + ' leave entry(ies) are still Pending.'); }
    return msgs;
  }

  function change(row, lock, done) {
    var label = L.monthLabel(row.month);
    if (lock) {
      var msgs = problems(row);
      if (msgs.length) { HR.ui.alert('Cannot lock ' + label, msgs.join(' ') + ' Fix these first.'); return; }
    }
    HR.ui.confirm({
      title: (lock ? 'Lock ' : 'Unlock ') + label,
      message: lock ? 'After locking, attendance records and leave entries of this month cannot be added, edited, corrected or cancelled.'
        : 'After unlocking, attendance and leave entries of this month can be changed again. The change is written to the audit log.',
      confirmLabel: lock ? 'Lock month' : 'Unlock month', danger: !lock, askReason: true
    }).then(function (r) {
      if (!r || !r.ok) { return; }
      if (blank(r.reason)) { HR.ui.toast('Please enter a reason.', 'err'); return; }
      var rec = row.rec ? JSON.parse(JSON.stringify(row.rec)) : { month: row.month };
      rec.locked = lock; rec.lastChange = U.today(); rec.lastReason = r.reason;
      return D.save('month_locks', rec, { reason: r.reason, label: function (x) { return 'Month ' + L.monthLabel(x.month); } })
        .then(function () { HR.ui.toast('Month ' + label + (lock ? ' locked.' : ' unlocked.')); done(); });
    }).catch(function (e) { HR.ui.toast('Not saved: ' + e.message, 'err'); });
  }

  function render(container) {
    container.innerHTML = '';
    var holder = h('div', {}, []);
    function build() {
      holder.innerHTML = 'Loading…';
      Promise.all([D.all('attendance'), D.all('leave_requests'), D.all('month_locks')]).then(function (res) {
        var m = {};
        function get(k) {
          return m[k] || (m[k] = { month: k, records: 0, review: 0, pending: 0, locked: false, state: 'Open', lastChange: '', lastReason: '', rec: null });
        }
        res[0].forEach(function (r) {
          if (r.active === false || !r.date) { return; }
          var x = get(L.monthOf(r.date)); x.records++;
          if (r.review === 'Yes') { x.review++; }
        });
        res[1].forEach(function (r) {
          if (r.active === false || r.status !== 'Pending') { return; }
          L.monthsBetween(r.fromDate, r.toDate).forEach(function (k) { get(k).pending++; });
        });
        res[2].forEach(function (r) {
          if (r.active === false) { return; }
          var x = get(r.month); x.rec = r; x.locked = L.yes(r.locked); x.state = x.locked ? 'Locked' : 'Open';
          x.lastChange = r.lastChange || ''; x.lastReason = r.lastReason || '';
        });
        var rows = Object.keys(m).map(function (k) { return m[k]; });
        holder.innerHTML = '';
        HR.table.create({
          container: holder, title: 'Months', rows: rows, statusFilter: false, pageSize: 24, exportName: 'month_lock',
          columns: [
            { key: 'month', label: 'Month', value: function (r) { return r.month; }, render: function (r) { return L.monthLabel(r.month); } },
            { key: 'state', label: 'State' },
            { key: 'records', label: 'Attendance records', type: 'number', align: 'right' },
            { key: 'review', label: 'Need review', type: 'number', align: 'right' },
            { key: 'pending', label: 'Pending leave', type: 'number', align: 'right' },
            { key: 'lastChange', label: 'Last change', type: 'date' }, { key: 'lastReason', label: 'Reason' }
          ],
          filters: [{ key: 'state', label: 'State', options: ['Open', 'Locked'] }],
          searchFields: ['lastReason'], defaultSort: { key: 'month', dir: 'desc' },
          actions: [
            { label: 'Lock', show: function (r) { return !r.locked; }, onClick: function (r) { change(r, true, build); } },
            { label: 'Unlock', show: function (r) { return r.locked; }, onClick: function (r) { change(r, false, build); } }
          ]
        });
      }).catch(function (e) { holder.innerHTML = ''; HR.ui.toast('Could not load: ' + e.message, 'err'); });
    }
    container.appendChild(h('div', {}, [
      h('p', { text: 'Lock a month when attendance and leave are final (for example before payroll). A locked month cannot be changed by upload, correction, ' +
        'night close, the register or leave entries. Unlocking needs a reason and is kept in the audit log.' }),
      holder
    ]));
    build();
  }

  HR.registerModule({
    id: 'month_lock', name: 'Month lock', menuGroup: 'Monthly reports', order: 225,
    stores: [{ name: 'month_locks', indexes: [{ name: 'month', unique: true }] }],
    settings: [
      { key: 'lock.blockOnReview', label: 'Do not lock while attendance records need review', group: 'Month lock', type: 'checkbox', default: true },
      { key: 'lock.blockOnPending', label: 'Do not lock while leave entries are Pending', group: 'Month lock', type: 'checkbox', default: true },
      { key: 'lock.allowBeforeMonthEnd', label: 'Allow locking before the month has ended', group: 'Month lock', type: 'checkbox', default: false }
    ],
    menu: [{ screen: 'lock', label: 'Month lock', icon: '🔒' }],
    screens: { lock: { title: 'Month lock', render: render } },
    homeWidgets: [{
      title: 'Month lock',
      render: function (el) {
        return D.all('month_locks').then(function (rows) {
          var l = rows.filter(function (r) { return r.active !== false && L.yes(r.locked); })
            .map(function (r) { return r.month; }).sort();
          el.textContent = l.length ? 'Latest locked month: ' + L.monthLabel(l[l.length - 1]) : 'No month is locked yet.';
        });
      }
    }]
  });
})();
