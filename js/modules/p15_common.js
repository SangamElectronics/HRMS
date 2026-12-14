/* Phase 15: shared helpers and the "Pending actions" source list. Load before other Phase 15 files. */
(function () {
  'use strict';
  var U = HR.util, D = HR.data;
  var P = HR.p15 = {};
  HR.pendingSources = HR.pendingSources || [];
  HR.settings.define({ key: 'remind.days', label: 'Show reminders this many days before due', group: 'Reminders', type: 'number', default: 30, min: 0 });

  P.live = function (a) { return a.filter(function (r) { return r.active !== false; }); };
  P.limit = function (days) {
    var n = U.parseNumber(days === undefined || days === '' ? HR.settings.get('remind.days') : days);
    return new Date(Date.parse(U.today()) + (isNaN(n) ? 30 : n) * 86400000).toISOString().slice(0, 10);
  };
  P.label = function (e) { return e.empCode + ' - ' + e.name; };
  P.employees = function () {
    return D.all('employees').then(function (a) {
      var map = {};
      a.forEach(function (e) { map[e.empCode] = e; });
      return { all: a, map: map };
    });
  };
  P.empField = function (required) {
    return { key: 'employee', label: 'Employee', type: 'select', required: required, options: function () {
      return D.all('employees').then(function (a) { return a.map(P.label).sort(U.collator.compare); });
    } };
  };
  // Records of a store, with the "employee" select value filled in for editing
  P.load = function (store) {
    return Promise.all([D.all(store), P.employees()]).then(function (r) {
      r[0].forEach(function (x) { var e = r[1].map[x.empCode]; x.employee = e ? P.label(e) : ''; });
      return r[0];
    });
  };
  // Copies employee code and name into the record from the selected value
  P.setEmp = function (rec) {
    var v = String(rec.employee || ''), i = v.indexOf(' - ');
    rec.empCode = i < 0 ? '' : v.slice(0, i);
    rec.name = i < 0 ? '' : v.slice(i + 3);
    delete rec.employee;
    return rec;
  };
  P.fail = function (m, field) { var e = new Error(m); e.field = field; throw e; };
})();
