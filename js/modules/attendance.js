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

  /* Employee-wise attendance profile: date-range view and attendance analysis. */
  function renderEmployeeProfile(container) {
    container.innerHTML = '';
    var employeeSearch = h('input', { type: 'text', placeholder: 'Search employee ID or name…', style: 'min-width:240px' });
    var employeeSelect = h('select', { style: 'min-width:260px' }, [h('option', { value: '', text: 'Select employee' })]);
    var from = h('input', {}), to = h('input', {});
    from.type = 'date'; to.type = 'date';
    var today = U.today(), monthStart = today.slice(0, 7) + '-01';
    from.value = monthStart; to.value = today;
    var statusLine = h('p', { class: 'hint', text: 'Select an employee and date range, then click View attendance. Analysis is calculated from saved attendance records in the selected range.' });
    var summary = h('div', {}, []), tableBox = h('div', {}, []);
    var employees = [], allAttendance = [];
    function fillEmployees(list) {
      employeeSelect.innerHTML = '';
      employeeSelect.appendChild(h('option', { value: '', text: 'Select employee' }));
      list.forEach(function (e) {
        employeeSelect.appendChild(h('option', { value: String(e.empCode).toUpperCase(), text: e.empCode + ' — ' + e.name + (e.department ? ' (' + e.department + ')' : '') }));
      });
    }
    function card(label, value) {
      return h('div', { class: 'card', style: 'padding:12px;min-width:130px;flex:1' }, [
        h('div', { class: 'muted', text: label }),
        h('strong', { text: String(value) })
      ]);
    }
    function show() {
      var code = String(employeeSelect.value || '').toUpperCase();
      if (!code) { HR.ui.toast('Select an employee first.', 'warn'); return; }
      if (!from.value || !to.value || from.value > to.value) { HR.ui.toast('Choose a valid date range.', 'err'); return; }
      summary.innerHTML = 'Calculating…'; tableBox.innerHTML = '';
      HR.data.all(STORE).then(function (all) {
        var rows = all.filter(function (r) {
          return r.active !== false && String(r.empCode || '').toUpperCase() === code && r.date >= from.value && r.date <= to.value;
        }).sort(function (a, b) { return b.date.localeCompare(a.date); });
        var emp = employees.filter(function (e) { return String(e.empCode).toUpperCase() === code; })[0] || {};
        var present = rows.filter(function (r) { return ['FULL_DAY', 'HALF_DAY', 'SHORT_HOURS'].indexOf(r.status) >= 0; }).length;
        var leave = rows.filter(function (r) { return String(r.status || '').indexOf('LEAVE-') === 0; }).length;
        var absent = rows.filter(function (r) { return r.status === 'ABSENT'; }).length;
        var review = rows.filter(function (r) { return r.review === 'Yes' || /REVIEW|INCOMPLETE/.test(String(r.status || '')); }).length;
        var lateRows = rows.filter(function (r) { return Number(r.lateMin) > 0; });
        var earlyRows = rows.filter(function (r) { return Number(r.earlyMin) > 0; });
        var work = rows.reduce(function (n, r) { return n + (Number(r.workMin) > 0 ? Number(r.workMin) : 0); }, 0);
        var late = lateRows.reduce(function (n, r) { return n + Number(r.lateMin || 0); }, 0);
        var early = earlyRows.reduce(function (n, r) { return n + Number(r.earlyMin || 0); }, 0);
        var punched = rows.filter(function (r) { return !blank(r.inTime); }).length;
        var onTimePct = punched ? Math.round((punched - lateRows.length) / punched * 1000) / 10 : 0;
        var latePct = punched ? Math.round(lateRows.length / punched * 1000) / 10 : 0;
        var earlyPct = punched ? Math.round(earlyRows.length / punched * 1000) / 10 : 0;
        var avgLate = lateRows.length ? Math.round(late / lateRows.length) : 0;
        var avgEarly = earlyRows.length ? Math.round(early / earlyRows.length) : 0;
        summary.innerHTML = '';
        summary.appendChild(h('h3', { text: (emp.name || code) + ' — Attendance Overview' }));
        summary.appendChild(h('p', { class: 'hint', text: (emp.empCode || code) + (emp.department ? ' | ' + emp.department : '') + ' | ' + U.fmtDate(from.value) + ' to ' + U.fmtDate(to.value) + ' | ' + rows.length + ' saved record(s)' }));
        summary.appendChild(h('div', { style: 'display:flex;flex-wrap:wrap;gap:10px;margin:12px 0' }, [
          card('Present records', present), card('Leave records', leave), card('Absent records', absent), card('Needs review', review),
          card('Late days', lateRows.length), card('Late % of IN days', latePct + '%'), card('Total late', A.hm(late)), card('Avg late', avgLate + ' min'),
          card('Early-out days', earlyRows.length), card('Early-out % of IN days', earlyPct + '%'), card('Total early', A.hm(early)), card('Avg early', avgEarly + ' min'),
          card('On-time %', onTimePct + '%'), card('Total work', A.hm(work))
        ]));
        if (!rows.length) {
          tableBox.appendChild(h('p', { class: 'hint', text: 'No saved attendance records were found for this employee in the selected date range.' }));
          return;
        }
        var attendanceTable = HR.table.create({
          container: tableBox, title: 'Date-wise attendance details',
          columns: [
            { key: 'date', label: 'Date', type: 'date' }, { key: 'shift', label: 'Shift' },
            punch('in', 'IN'), punch('out', 'OUT'), dur('workMin', 'Work'),
            dur('lateMin', 'Late'), dur('earlyMin', 'Early'),
            { key: 'status', label: 'Status', render: function (r) { return HR.ui.statusChip(r.status); }, value: function (r) { return r.status; } },
            { key: 'review', label: 'Review', render: function (r) { return r.review === 'Yes' ? 'Needs review' : 'OK'; } },
            { key: 'note', label: 'Remarks / calculation note' }, { key: 'approverNote', label: 'Approver note' }
          ],
          rows: rows, statusFilter: false, pageSize: 31, exportName: 'employee_attendance_' + code,
          printOrientation: 'landscape', searchFields: ['dateText', 'status', 'note', 'approverNote'],
          defaultSort: { key: 'date', dir: 'desc' },
          onExport: function (table) {
            var metrics = [
              ['Employee', emp.name || code], ['Employee ID', code], ['Department', emp.department || ''],
              ['Date range', U.fmtDate(from.value) + ' to ' + U.fmtDate(to.value)],
              ['Saved attendance records', rows.length], ['Present records', present], ['Leave records', leave],
              ['Absent records', absent], ['Needs review', review], ['Days with IN', punched],
              ['Late days', lateRows.length], ['Late % of IN days', latePct + '%'], ['Total late', A.hm(late)],
              ['Average late', avgLate + ' minutes'], ['Early-out days', earlyRows.length],
              ['Early-out % of IN days', earlyPct + '%'], ['Total early', A.hm(early)],
              ['Average early', avgEarly + ' minutes'], ['On-time %', onTimePct + '%'], ['Total work', A.hm(work)]
            ];
            var exportRows = metrics.map(function (m) {
              return { section: 'Attendance Analysis', metric: m[0], value: m[1] };
            });
            table.getFiltered().forEach(function (r) {
              exportRows.push({
                section: 'Date-wise Attendance', date: U.fmtDate(r.date), shift: r.shift || '',
                in: punch('in', 'IN').value(r), out: punch('out', 'OUT').value(r),
                work: A.hm(r.workMin), late: A.hm(r.lateMin), early: A.hm(r.earlyMin),
                status: r.status || '', review: r.review === 'Yes' ? 'Needs review' : 'OK',
                remarks: r.note || '', approverNote: r.approverNote || ''
              });
            });
            HR.excel.export({
              filename: 'employee_attendance_full_report_' + code,
              sheetName: 'Attendance Report',
              columns: [
                { label: 'Section', key: 'section' }, { label: 'Metric', key: 'metric' }, { label: 'Value', key: 'value' },
                { label: 'Date', key: 'date' }, { label: 'Shift', key: 'shift' }, { label: 'IN', key: 'in' },
                { label: 'OUT', key: 'out' }, { label: 'Work', key: 'work' }, { label: 'Late', key: 'late' },
                { label: 'Early', key: 'early' }, { label: 'Status', key: 'status' }, { label: 'Review', key: 'review' },
                { label: 'Remarks', key: 'remarks' }, { label: 'Approver note', key: 'approverNote' }
              ], rows: exportRows
            });
          },
          onPrint: function (table) {
            var metrics = [
              ['Employee', emp.name || code], ['Employee ID', code], ['Department', emp.department || '—'],
              ['Date range', U.fmtDate(from.value) + ' to ' + U.fmtDate(to.value)],
              ['Saved records', rows.length], ['Present records', present], ['Leave records', leave],
              ['Absent records', absent], ['Needs review', review], ['Days with IN', punched],
              ['Late days', lateRows.length], ['Late % of IN days', latePct + '%'],
              ['Total late', A.hm(late)], ['Average late', avgLate + ' min'],
              ['Early-out days', earlyRows.length], ['Early-out % of IN days', earlyPct + '%'],
              ['Total early', A.hm(early)], ['Average early', avgEarly + ' min'],
              ['On-time %', onTimePct + '%'], ['Total work', A.hm(work)]
            ];
            var body = h('div', {}, [
              h('h3', { text: 'Employee Attendance Analysis' }),
              h('table', { class: 'pr-table' }, [
                h('tbody', {}, metrics.map(function (m) {
                  return h('tr', {}, [h('th', { text: m[0] }), h('td', { text: String(m[1]) })]);
                }))
              ]),
              h('h3', { text: 'Date-wise Attendance Details' }),
              h('table', { class: 'pr-table' }, [
                h('thead', {}, [h('tr', {}, ['Date','Shift','IN','OUT','Work','Late','Early','Status','Review','Remarks','Approver note'].map(function (x) { return h('th', { text: x }); }))]),
                h('tbody', {}, table.getFiltered().map(function (r) {
                  return h('tr', {}, [
                    h('td', { text: U.fmtDate(r.date) }), h('td', { text: r.shift || '' }),
                    h('td', { text: punch('in', 'IN').value(r) }), h('td', { text: punch('out', 'OUT').value(r) }),
                    h('td', { text: A.hm(r.workMin) }), h('td', { text: A.hm(r.lateMin) }),
                    h('td', { text: A.hm(r.earlyMin) }), h('td', { text: r.status || '' }),
                    h('td', { text: r.review === 'Yes' ? 'Needs review' : 'OK' }),
                    h('td', { text: r.note || '' }), h('td', { text: r.approverNote || '' })
                  ]);
                }))
              ])
            ]);
            HR.print.page({
              title: 'Employee Attendance Report',
              subtitle: (emp.name || code) + ' (' + code + ') · ' + U.fmtDate(from.value) + ' to ' + U.fmtDate(to.value),
              body: body, orientation: 'landscape'
            });
          }
        });
        var reportActions = h('div', { style: 'display:flex;gap:10px;flex-wrap:wrap;margin:12px 0' }, [
          h('button', { type: 'button', class: 'btn primary', text: 'Export Full Report (Excel)', onClick: function () { attendanceTable.exportExcel(); } }),
          h('button', { type: 'button', class: 'btn', text: 'Print Full Report / Save PDF', onClick: function () { attendanceTable.print(); } })
        ]);
        summary.appendChild(reportActions);
      }).catch(function (e) { summary.innerHTML = ''; tableBox.innerHTML = ''; HR.ui.toast('Could not load employee attendance: ' + e.message, 'err'); });
    }
    employeeSearch.addEventListener('input', function () {
      var q = String(employeeSearch.value || '').trim().toLowerCase();
      fillEmployees(employees.filter(function (e) {
        return !q || String(e.empCode || '').toLowerCase().indexOf(q) >= 0 || String(e.name || '').toLowerCase().indexOf(q) >= 0;
      }));
    });
    container.appendChild(h('p', { text: 'Search an employee by ID or name to review their attendance history, punctuality and work-time analysis for any date range.' }));
    container.appendChild(h('div', { class: 'card', style: 'display:flex;flex-wrap:wrap;align-items:end;gap:12px;padding:14px' }, [
      h('label', {}, ['Search employee', employeeSearch]), h('label', {}, ['Employee', employeeSelect]),
      h('label', {}, ['From', from]), h('label', {}, ['To', to]),
      h('button', { class: 'btn primary', text: 'View attendance', onClick: show })
    ]));
    container.appendChild(statusLine);
    container.appendChild(summary);
    container.appendChild(tableBox);
    HR.data.all('employees').then(function (list) {
      employees = list.filter(function (e) { return e.active !== false; }).sort(function (a, b) { return U.collator.compare(a.name || '', b.name || ''); });
      fillEmployees(employees);
    }).catch(function (e) { HR.ui.toast('Could not load employees: ' + e.message, 'err'); });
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
      { screen: 'register', label: 'Attendance register', icon: '🗓️' },
      { screen: 'employeeProfile', label: 'Employee attendance profile', icon: '👤' }
    ],
    screens: {
      upload: A.uploadScreen,
      register: { title: 'Attendance register', render: renderRegister },
      employeeProfile: { title: 'Employee Attendance Profile', render: renderEmployeeProfile }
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
