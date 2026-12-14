/* Phase 14: exit records, notice, clearance and assets, exit interview, completing the exit. */
(function () {
  'use strict';
  var U = HR.util, S = HR.settings, D = HR.data, h = HR.h, STORE = 'exits';
  var X = HR.exit = {}, emps = {}, exits = [];

  X.code = function (v) { return String(v || '').split(' - ')[0].trim().toUpperCase(); };
  X.names = function (text) { return String(text || '').split(';').map(function (s) { return s.trim(); }).filter(Boolean); };
  X.days = function (a, b) { return a && b ? Math.round((Date.parse(b) - Date.parse(a)) / 86400000) : 0; };
  function addDays(d, n) { return new Date(Date.parse(d) + n * 86400000).toISOString().slice(0, 10); }
  function label(r) { return 'Exit ' + r.empCode + ' ' + r.name; }
  function save(r, patch, reason) { return D.save(STORE, Object.assign({}, r, patch), { reason: reason, label: label }); }
  function fail(e) { HR.ui.toast(e.message || String(e), 'err'); }

  // Items still not ticked in the clearance and asset lists
  X.pending = function (r) {
    return Promise.all([HR.lists.names('exitClearance'), HR.lists.names('exitAssets')]).then(function (l) {
      var done = X.names(r.cleared);
      return l[0].concat(l[1]).filter(function (n) { return done.indexOf(n) < 0; });
    });
  };

  function checklist(r, table) {
    Promise.all([HR.lists.names('exitClearance'), HR.lists.names('exitAssets')]).then(function (l) {
      var all = l[0].concat(l[1]), done = X.names(r.cleared), values = { assetNote: r.assetNote };
      var fields = all.map(function (n, i) {
        values['c' + i] = done.indexOf(n) >= 0;
        return { key: 'c' + i, type: 'checkbox', label: (i < l[0].length ? 'Clearance: ' : 'Asset returned or not issued: ') + n };
      });
      fields.push({ key: 'assetNote', label: 'Notes (damage, missing items)', type: 'textarea', span: 2 });
      HR.form.open({ title: 'Clearance and assets: ' + r.name, fields: fields, values: values, onSave: function (v, reason) {
        var ticked = all.filter(function (n, i) { return v['c' + i] === true || v['c' + i] === 'Yes'; });
        return save(r, { cleared: ticked.join('; '), assetNote: v.assetNote }, reason).then(function () { table.reload(); });
      } });
    }).catch(fail);
  }

  function interview(r, table) {
    HR.lists.names('exitQuestions').then(function (qs) {
      var old = String(r.interview || '').split('\n'), values = { interviewDate: r.interviewDate || U.today() };
      var fields = [{ key: 'interviewDate', label: 'Interview date', type: 'date', required: true }].concat(qs.map(function (q, i) {
        var line = old.filter(function (s) { return s.indexOf(q + ': ') === 0; })[0];
        values['q' + i] = line ? line.slice(q.length + 2) : '';
        return { key: 'q' + i, label: q, type: 'textarea', span: 2 };
      }));
      HR.form.open({ title: 'Exit interview: ' + r.name, fields: fields, values: values, onSave: function (v, reason) {
        var text = qs.map(function (q, i) { return q + ': ' + String(v['q' + i] || '').replace(/\s*\n\s*/g, ' '); }).join('\n');
        return save(r, { interviewDate: v.interviewDate, interview: text }, reason).then(function () { table.reload(); });
      } });
    }).catch(fail);
  }

  function complete(r, table) {
    if (r.lastDay > U.today()) { HR.ui.toast('The last working day has not arrived yet.', 'warn'); return; }
    var emp = emps[r.empCode];
    if (!emp) { HR.ui.toast('Employee not found.', 'err'); return; }
    X.pending(r).then(function (p) {
      return HR.ui.confirm({ title: 'Complete exit: ' + r.name, danger: true, askReason: true, confirmLabel: 'Mark as exited',
        message: (p.length ? 'PENDING: ' + p.join(', ') + '. ' : '') +
          'The employee is deactivated and leaves daily lists, the monthly register and payroll for months not yet approved. ' +
          'Approve the last month\'s payroll first, or enter the unpaid salary in the settlement sheet.' });
    }).then(function (c) {
      if (!c || !c.ok) { return; }
      var reason = c.reason || 'Exit completed';
      return D.save('employees', Object.assign({}, emp, { leftDate: r.lastDay, exitReason: r.exitReason }), { reason: reason, label: label })
        .then(function () { return D.setActive('employees', emp.id, false, reason, label); })
        .then(function () { return save(r, { status: 'Exited' }, reason); })
        .then(function () { emp.active = false; table.reload(); HR.ui.toast('Exit completed.'); });
    }).catch(fail);
  }

  function beforeSave(rec, isNew, old) {
    function bad(m, f) { var e = new Error(m); e.field = f; throw e; }
    if (rec.employee) { rec.empCode = X.code(rec.employee); }
    var e = emps[rec.empCode];
    if (!e) { bad('Choose an employee.', 'employee'); }
    if (isNew && exits.some(function (x) { return x.active !== false && x.empCode === rec.empCode && (x.status !== 'Exited' || e.active === false); })) {
      bad('This employee already has an exit record.', 'employee');
    }
    if (old && old.status === 'Exited' && (rec.lastDay !== old.lastDay || rec.empCode !== old.empCode)) {
      bad('The exit is complete. Employee and last working day cannot change.', 'lastDay');
    }
    var need = U.parseNumber(S.get('exit.noticeDays'));
    if (!rec.lastDay && !isNaN(need)) { rec.lastDay = addDays(rec.noticeDate, need); }
    if (!rec.lastDay) { bad('Enter the last working day.', 'lastDay'); }
    if (rec.lastDay < rec.noticeDate || (e.joinDate && rec.lastDay < e.joinDate)) { bad('Last working day is too early.', 'lastDay'); }
    rec.name = e.name; rec.department = e.department || ''; rec.status = rec.status || 'Open';
    rec.shortDays = isNaN(need) ? '' : Math.max(0, need - X.days(rec.noticeDate, rec.lastDay));
    delete rec.employee;
    return rec;
  }

  var FIELDS = [
    { key: 'employee', label: 'Employee', type: 'select', required: true, options: function () {
      return D.all('employees').then(function (a) {
        return a.map(function (e) { return e.empCode + ' - ' + e.name; }).sort(U.collator.compare);
      });
    } },
    { key: 'type', label: 'Exit type', type: 'select', required: true, options: ['Resignation', 'Termination', 'Retirement', 'End of contract', 'Other'] },
    { key: 'noticeDate', label: 'Resignation / notice date', type: 'date', required: true },
    { key: 'lastDay', label: 'Last working day', type: 'date', hint: 'Blank = notice date + notice days in Settings.' },
    { key: 'exitReason', label: 'Exit reason', type: 'select', required: true, options: HR.lists.optionsFn('exitReasons') },
    { key: 'note', label: 'Details', type: 'textarea', span: 2 }
  ];

  var screen = HR.crud.screen({
    store: STORE, title: 'Exits', singular: 'exit', fields: FIELDS, importable: false, labelOf: label,
    exportName: 'exits', defaultSort: { key: 'lastDay', dir: 'desc' }, searchFields: ['empCode', 'name', 'department', 'type'],
    columns: [{ key: 'empCode', label: 'ID' }, { key: 'name', label: 'Name' }, { key: 'department', label: 'Department' },
      { key: 'type', label: 'Type' }, { key: 'noticeDate', label: 'Notice', type: 'date' }, { key: 'lastDay', label: 'Last day', type: 'date' },
      { key: 'shortDays', label: 'Notice short (days)', type: 'number' }, { key: 'status', label: 'Status' }],
    load: function () {
      return Promise.all([D.all(STORE), D.all('employees')]).then(function (r) {
        exits = r[0]; emps = {};
        r[1].forEach(function (e) { emps[X.code(e.empCode)] = e; });
        exits.forEach(function (x) { var e = emps[x.empCode]; x.employee = e ? e.empCode + ' - ' + e.name : ''; });
        return exits;
      });
    },
    beforeSave: beforeSave,
    rowActions: [
      { label: 'Clearance', onClick: checklist },
      { label: 'Interview', onClick: interview },
      { label: 'Settlement', onClick: function (r, t) { X.settlement(r, t); } },
      { label: 'Letters', show: function (r) { return r.status === 'Exited'; }, onClick: function (r) { X.letters(r, emps[r.empCode]); } },
      { label: 'Complete exit', show: function (r) { return r.status !== 'Exited' && r.active !== false; }, onClick: complete }
    ]
  });

  HR.registerModule({
    id: 'exit', name: 'Exit and settlement', menuGroup: 'Exit', order: 900,
    stores: [{ name: STORE, indexes: [{ name: 'empCode' }] }],
    lists: [
      { key: 'exitClearance', label: 'Exit clearance items', singular: 'clearance item', seed: ['Work handover', 'Department', 'Stores', 'Accounts', 'HR'] },
      { key: 'exitAssets', label: 'Exit assets to return', singular: 'asset', seed: ['ID card', 'Uniform', 'Tools', 'Mobile / SIM', 'Laptop'] },
      { key: 'exitQuestions', label: 'Exit interview questions', singular: 'question', seed: ['Main reason for leaving', 'What did you like', 'What should improve', 'Would you return'] }
    ],
    settings: [{ key: 'exit.noticeDays', label: 'Notice period (days)', group: 'Exit', type: 'number', default: '', statutory: true }],
    menu: [{ screen: 'list', label: 'Exits', icon: '🚪' }, { screen: 'attrition', label: 'Attrition report', icon: '📉' }],
    screens: { list: screen, attrition: { title: 'Attrition report', render: function (el) { X.attrition(el); } } }
  });
})();
