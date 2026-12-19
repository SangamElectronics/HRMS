/* Attendance register, settings and menu - Sangam HRMS (Phase 3) */
(function () {
  'use strict';

  var U = HR.util, h = HR.h, A = HR.attendance;
  var STORE = 'attendance';
  var blank = A.blank;
  var ctx = { shifts: {}, holidays: {} }, emps = {};

  function mkErr(msg, field) { var e = new Error(msg); e.field = field; return e; }

  var FIELDS = [
    { key: 'empCode', label: 'Employee ID', type: 'text', required: true, maxLength: 20 },
    { key: 'date', label: 'Attendance date', type: 'date', required: true, max: 'today' },
    { key: 'shift', label: 'Shift', type: 'select', required: true, options: function () {
      return A.context().then(function (c) { return Object.keys(c.shifts).sort(U.collator.compare); });
    } },
    { key: 'inDate', label: 'IN date', type: 'date', hint: 'Blank = attendance date.' },
    { key: 'inTime', label: 'IN time', type: 'time' },
    { key: 'outDate', label: 'OUT date', type: 'date', hint: 'Blank = same day (next day for night shift).' },
    { key: 'outTime', label: 'OUT time', type: 'time' },
    { key: 'statusOverride', label: 'Set status by hand', type: 'select', options: A.STATUSES,
      hint: 'Leave blank to calculate automatically.' },
    { key: 'remarks', label: 'Remarks', type: 'textarea', span: 2, maxLength: 300 }
  ];

  function beforeSave(rec, isNew, old) {
    var k;
    if (old) { for (k in old) { if (rec[k] === undefined) { rec[k] = old[k]; } } }
    rec.empCode = String(rec.empCode || '').trim().toUpperCase();
    var emp = emps[rec.empCode];
    if (!emp && isNew) { throw mkErr('This ID is not in the employee master.', 'empCode'); }
    if (emp) { rec.name = emp.name; rec.department = emp.department || ''; }
    var shift = ctx.shifts[rec.shift];
    if (blank(rec.inTime)) { rec.inDate = ''; } else { rec.inDate = rec.inDate || rec.date; }
    if (blank(rec.outTime)) { rec.outDate = ''; }
    else if (!rec.outDate) {
      var nextDay = shift && shift.night && !blank(rec.inTime) && A.toMin(rec.outTime) <= A.toMin(rec.inTime);
      rec.outDate = nextDay ? A.addDays(rec.date, 1) : rec.date;
    }
    rec.manual = true;
    return A.compute(rec, ctx);
  }

  function dur(key, label) {
    return { key: key, label: label, value: function (r) { return A.hm(r[key]); }, render: function (r) { return A.hm(r[key]); } };
  }
  function punch(prefix, label) {
    function show(r) {
      var d = r[prefix + 'Date'], t = r[prefix + 'Time'];
      return !t ? '' : (d && d !== r.date ? U.fmtDate(d) + ' ' : '') + t;
    }
    return { key: prefix + 'Time', label: label, value: show, render: show };
  }

  var register = HR.crud.screen({
    store: STORE, title: 'Attendance register', singular: 'attendance record', fields: FIELDS,
    columns: [
      { key: 'date', label: 'Date', type: 'date' }, { key: 'empCode', label: 'ID' }, { key: 'name', label: 'Name' },
      { key: 'shift', label: 'Shift' }, punch('in', 'IN'), punch('out', 'OUT'),
      dur('workMin', 'Work'), dur('lateMin', 'Late'), dur('earlyMin', 'Early'),
      { key: 'status', label: 'Status', render: function (r) { return HR.ui.statusChip(r.status); }, value: function (r) { return r.status; } }, { key: 'note', label: 'Note' },
      { key: 'active', label: 'Record', type: 'active' }
    ],
    filters: [
      { key: 'month', label: 'Month', options: 'auto' },
      { key: 'dateText', label: 'Date', options: 'auto' },
      { key: 'status', label: 'Status', options: 'auto' },
      { key: 'review', label: 'Needs review', options: 'auto' },
      { key: 'shift', label: 'Shift', options: 'auto' },
      { key: 'department', label: 'Department', options: 'auto' }
    ],
    searchFields: ['empCode', 'name', 'dateText', 'status', 'note'],
    exportName: 'attendance', importable: false, beforeSave: beforeSave,
    labelOf: function (r) { return r.empCode + ' ' + U.fmtDate(r.date); },
    note: 'Editing a record marks it as corrected by HR. A new upload will not overwrite it unless you ask.'
  });

  function renderDeleteRange(container) {
    var from = h('input', {}), to = h('input', {}), result = h('div', {}, []);
    from.type = 'date'; to.type = 'date';
    var panel = h('section', { class: 'card', style: 'margin-top:22px;border:1px solid #d9a0a0' }, [
      h('h3', { text: 'Permanently delete attendance by date range' }),
      h('p', { class: 'hint', text: 'Removes every saved attendance record whose attendance date falls within the selected range, including inactive records. This cannot be undone from the HRMS. Take a backup first.' }),
      h('p', {}, ['From ', from, ' To ', to]),
      h('button', { class: 'btn', text: 'Preview records to delete', onClick: function () {
        if (!from.value || !to.value || from.value > to.value) { HR.ui.toast('Choose a valid deletion date range.', 'err'); return; }
        result.innerHTML = 'Checking records…';
        HR.data.all(STORE).then(function (all) {
          var rows = all.filter(function (r) { return r.date >= from.value && r.date <= to.value; });
          result.innerHTML = '';
          result.appendChild(h('p', { text: rows.length + ' attendance record(s) found from ' + U.fmtDate(from.value) + ' to ' + U.fmtDate(to.value) + '.' }));
          if (!rows.length) return;
          result.appendChild(h('button', { class: 'btn danger', text: 'Delete ' + rows.length + ' records permanently', onClick: function () {
            HR.ui.confirm({ title: 'Permanently delete attendance?', danger: true, askReason: true,
              confirmLabel: 'Delete permanently',
              message: 'Permanently remove ' + rows.length + ' attendance record(s) dated ' + U.fmtDate(from.value) +
                ' through ' + U.fmtDate(to.value) + '? Approved payroll and locked months are protected. Take a backup first.' })
              .then(function (confirm) {
                if (!confirm || !confirm.ok) return;
                if (blank(confirm.reason)) { HR.ui.toast('Please enter a deletion reason.', 'err'); return; }
                return HR.data.deleteMany(STORE, rows, { reason: confirm.reason,
                  label: function (r) { return r.empCode + ' ' + U.fmtDate(r.date); } }).then(function (n) {
                  HR.ui.toast(n + ' attendance record(s) permanently deleted.');
                  result.innerHTML = '';
                  result.appendChild(h('p', { text: n + ' record(s) permanently deleted. Cloud synchronization is queued where enabled.' }));
                });
              }).catch(function (e) { HR.ui.toast('Deletion failed: ' + e.message, 'err'); });
          } }));
        }).catch(function (e) { result.innerHTML = ''; HR.ui.toast('Could not prepare deletion: ' + e.message, 'err'); });
      } }),
      result
    ]);
    container.appendChild(panel);
  }

  function renderRegister(container) {
    Promise.all([A.context(), HR.data.all('employees')]).then(function (res) {
      ctx = res[0];
      emps = {};
      res[1].forEach(function (e) { emps[String(e.empCode).toUpperCase()] = e; });
      register.render(container);
      renderDeleteRange(container);
    }).catch(function (e) { HR.ui.toast('Could not open attendance: ' + e.message, 'err'); });
  }

  HR.registerModule({
    id: 'attendance', name: 'Attendance', menuGroup: 'Attendance', order: 190,
    stores: [{ name: STORE, indexes: [{ name: 'key', unique: true }, { name: 'date' }, { name: 'empCode' }] }],
    settings: [
      { key: 'attendance.lateGrace', label: 'Default late grace (minutes)', group: 'Attendance', type: 'number',
        default: 5, min: 0, max: 240, hint: 'Used when the shift has no value.' },
      { key: 'attendance.earlyGrace', label: 'Default early grace (minutes)', group: 'Attendance', type: 'number',
        default: 5, min: 0, max: 240, hint: 'Used when the shift has no value.' },
      { key: 'attendance.weeklyOff', label: 'Weekly off days', group: 'Attendance', type: 'text', default: 'Sunday',
        hint: 'English day names, separated by commas.' },
      { key: 'attendance.trustWoFlag', label: 'Treat machine flag WO as weekly off', group: 'Attendance',
        type: 'checkbox', default: true },
      { key: 'attendance.noPunchStatus', label: 'Status when there is no punch', group: 'Attendance', type: 'select',
        options: ['NO_PUNCH_REVIEW', 'ABSENT'], default: 'NO_PUNCH_REVIEW' },
      { key: 'attendance.flags', label: 'Accepted machine flags', group: 'Attendance', type: 'text', default: 'PR,AB,WO,IN' }
    ],
    menu: [
      { screen: 'upload', label: 'Upload report', icon: '⬆️' },
      { screen: 'register', label: 'Attendance register', icon: '🗓️' }
    ],
    screens: {
      upload: A.uploadScreen,
      register: { title: 'Attendance register', render: renderRegister }
    },
    homeWidgets: [{
      title: 'Attendance to review',
      render: function (el) {
        return HR.data.all(STORE).then(function (rows) {
          var n = rows.filter(function (r) { return r.active !== false && r.review === 'Yes'; }).length;
          el.textContent = n + ' records need review';
        });
      }
    }]
  });
})();
