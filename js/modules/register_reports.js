/* Department summary, punctuality report, employee attendance view - Sangam HRMS (Phase 5)
   Registers the "Monthly reports" module. Load after register.js. */
(function () {
  'use strict';

  var U = HR.util, h = HR.h, A = HR.attendance, L = HR.leave, R = HR.register;
  var blank = A.blank;

  function opt(v, t) { return h('option', { value: v, text: t }); }
  function pctOf(a, b) { return b ? Math.round(a / b * 1000) / 10 : ''; }
  function monthPage(container, intro, draw, extra) {
    container.innerHTML = '';
    var holder = h('div', {}, []), mon = R.monthBox();
    function show() {
      if (!R.validMonth(mon.value)) { return; }
      holder.innerHTML = 'Building…';
      R.build(mon.value).then(function (b) { holder.innerHTML = ''; draw(holder, b); })
        .catch(function (e) { holder.innerHTML = ''; HR.ui.toast('Could not build: ' + e.message, 'err'); });
    }
    container.appendChild(h('div', {}, [h('p', { text: intro }),
      h('p', {}, ['Month ', mon, ' '].concat(extra && extra.el ? [extra.label, extra.el, ' '] : [],
        [h('button', { class: 'btn', text: 'Show', onClick: show })])), holder]));
    return show;
  }

  /* ---------- department summary ---------- */
  function deptRows(rows, o) {
    var map = {}, all = { department: '(All departments)', employees: 0 };
    function add(x, r) { x.employees++; R.COUNTS.forEach(function (f) { x[f] = (x[f] || 0) + r[f]; }); }
    R.COUNTS.forEach(function (f) { all[f] = 0; });
    rows.forEach(function (r) {
      var k = r.department || '(no department)';
      if (!map[k]) { map[k] = { department: k, employees: 0 }; R.COUNTS.forEach(function (f) { map[k][f] = 0; }); }
      add(map[k], r); add(all, r);
    });
    var out = Object.keys(map).sort(U.collator.compare).map(function (k) { return map[k]; }).concat(all.employees ? [all] : []);
    out.forEach(function (x) {
      x.pct = pctOf(x.present + x.half * o.half + x.short * o.short + x.paidLeave, x.scheduled);
    });
    return out;
  }

  function deptScreen(container) {
    monthPage(container, 'Totals by department for the month. Attendance % = (present + half days + paid leave) / working days of the employees, ' +
      'where working days exclude weekly offs and holidays.', function (holder, b) {
      HR.table.create({
        container: holder, title: 'Department summary ' + L.monthLabel(b.month),
        columns: [{ key: 'department', label: 'Department' }, R.numCol('employees', 'Employees'), R.numCol('present', 'Present days'),
          R.numCol('half', 'Half days'), R.numCol('short', 'Short hours'), R.numCol('absent', 'Absent days'),
          R.numCol('paidLeave', 'Paid leave'), R.numCol('unpaidLeave', 'Unpaid leave'), R.numCol('weeklyOff', 'Weekly off'),
          R.numCol('holiday', 'Holiday'), R.numCol('review', 'To review'), R.numCol('noRecord', 'No record'),
          R.numCol('lateCount', 'Late (times)'), R.hmCol('lateMin', 'Late (total)'), R.numCol('pct', 'Attendance %')],
        rows: deptRows(b.rows, R.options()), statusFilter: false, pageSize: 50,
        exportName: 'department_summary_' + b.month, printOrientation: 'landscape', searchFields: ['department']
      });
    });
  }

  /* ---------- punctuality ---------- */
  function punctualityScreen(container) {
    var min = h('input', { value: '1' });
    min.type = 'number'; min.min = '0'; min.style.width = '60px';
    monthPage(container, 'Late and early-leave record per employee. Days marked by hand (leave, absent and so on) are not counted as late. ' +
      'Lateness uses the grace minutes in Shifts and Settings.', function (holder, b) {
      var n = Number(min.value) || 0;
      var rows = b.rows.filter(function (r) { return r.lateCount >= n; }).map(function (r) {
        return { empCode: r.empCode, name: r.name, department: r.department, punched: r.punched, lateCount: r.lateCount,
          lateMin: r.lateMin, avgLate: r.lateCount ? Math.round(r.lateMin / r.lateCount) : '',
          earlyCount: r.earlyCount, earlyMin: r.earlyMin, onTime: pctOf(r.punched - r.lateCount, r.punched) };
      });
      HR.table.create({
        container: holder, title: 'Punctuality ' + L.monthLabel(b.month) + ' (' + rows.length + ' employees)',
        columns: [{ key: 'empCode', label: 'ID' }, { key: 'name', label: 'Name' }, { key: 'department', label: 'Department' },
          R.numCol('punched', 'Days with IN'), R.numCol('lateCount', 'Late (times)'), R.hmCol('lateMin', 'Late (total)'),
          R.numCol('avgLate', 'Avg late (min)'), R.numCol('earlyCount', 'Early (times)'), R.hmCol('earlyMin', 'Early (total)'),
          R.numCol('onTime', 'On-time %')],
        rows: rows, statusFilter: false, pageSize: 50, exportName: 'punctuality_' + b.month, printOrientation: 'landscape',
        filters: [{ key: 'department', label: 'Department', options: 'auto' }],
        searchFields: ['empCode', 'name'], defaultSort: { key: 'lateCount', dir: 'desc' }
      });
    }, { label: 'Show employees late at least (times) ', el: min });
  }

  /* ---------- employee attendance view ---------- */
  function punch(rec, p) {
    var t = rec ? rec[p + 'Time'] : '', d = rec ? rec[p + 'Date'] : '';
    return !t ? '' : (d && d !== rec.date ? U.fmtDate(d) + ' ' : '') + t;
  }

  function employeeScreen(container) {
    container.innerHTML = '';
    var holder = h('div', {}, []), mon = R.monthBox(), sel = h('select', {}, []);
    HR.data.all('employees').then(function (list) {
      list.filter(function (e) { return e.active !== false; })
        .sort(function (a, b) { return U.collator.compare(String(a.empCode), String(b.empCode)); })
        .forEach(function (e) { sel.appendChild(opt(String(e.empCode).toUpperCase(), e.empCode + ' - ' + e.name)); });
    });

    function box() { var d = h('div', { style: { margin: '18px 0' } }, []); holder.appendChild(d); return d; }

    function show() {
      if (!R.validMonth(mon.value)) { return; }
      var code = sel.value;
      if (!code) { HR.ui.toast('Choose an employee.', 'err'); return; }
      holder.innerHTML = 'Building…';
      R.build(mon.value).then(function (b) {
        holder.innerHTML = '';
        var x = b.byEmp[code];
        if (!x) { holder.appendChild(h('p', { text: 'This employee has no days in ' + L.monthLabel(b.month) + '.' })); return; }
        var r = x.row;
        holder.appendChild(h('h3', { text: x.emp.name + ' (' + code + ') - ' + (x.emp.department || 'no department') + ' - ' + L.monthLabel(b.month) }));
        holder.appendChild(h('p', { text: 'Present ' + L.fmt(r.present) + ' | Half ' + L.fmt(r.half) + ' | Short ' + L.fmt(r.short) + ' | Absent ' + L.fmt(r.absent) +
          ' | Paid leave ' + L.fmt(r.paidLeave) + ' | Unpaid leave ' + L.fmt(r.unpaidLeave) + ' | Weekly off ' + L.fmt(r.weeklyOff) +
          ' | Holiday ' + L.fmt(r.holiday) + ' | To review ' + L.fmt(r.review) + ' | Late ' + r.lateCount + ' time(s), ' + (r.lateMin ? A.hm(r.lateMin) : '00:00') +
          ' | Payable days ' + L.fmt(r.payable) }));

        var dayRows = x.cells.map(function (c) {
          var rec = c.rec;
          return { date: c.date, day: U.cap(L.dayName(c.date)), code: c.code, shift: rec ? rec.shift : '', inT: punch(rec, 'in'), outT: punch(rec, 'out'),
            work: rec && rec.workMin ? A.hm(rec.workMin) : '', late: rec && rec.lateMin ? A.hm(rec.lateMin) : '',
            early: rec && rec.earlyMin ? A.hm(rec.earlyMin) : '', status: rec ? rec.status : '', note: rec ? rec.note : '' };
        });
        HR.table.create({
          container: box(), title: 'Day by day', rows: dayRows, statusFilter: false, pageSize: 40,
          exportName: 'employee_' + code + '_' + b.month, defaultSort: { key: 'date', dir: 'asc' },
          columns: [{ key: 'date', label: 'Date', type: 'date' }, { key: 'day', label: 'Day' }, { key: 'code', label: 'Code' },
            { key: 'shift', label: 'Shift' }, { key: 'inT', label: 'IN' }, { key: 'outT', label: 'OUT' }, { key: 'work', label: 'Work' },
            { key: 'late', label: 'Late' }, { key: 'early', label: 'Early' }, { key: 'status', label: 'Status' }, { key: 'note', label: 'Note' }]
        });

        var leaves = b.d.requests.filter(function (q) {
          return q.empCode === code && L.monthsBetween(q.fromDate, q.toDate).indexOf(b.month) >= 0;
        });
        if (leaves.length) {
          HR.table.create({
            container: box(), title: 'Leave entries touching this month', rows: leaves, statusFilter: false, pageSize: 20,
            columns: [{ key: 'fromDate', label: 'From', type: 'date' }, { key: 'toDate', label: 'To', type: 'date' }, { key: 'type', label: 'Type' },
              R.numCol('days', 'Days'), { key: 'status', label: 'Status' }, { key: 'reason', label: 'Reason' }]
          });
        }

        var idx = L.index(b.d), year = L.yearOf(b.days[b.days.length - 1]), bal = [];
        b.d.typeList.forEach(function (t) {
          var q = L.balance(b.d, idx, code, t.code, year);
          if (q && (L.limited(t) || q.used || q.pending)) {
            bal.push({ type: t.code, name: t.name, entitlement: q.entitlement, brought: q.brought, used: q.used,
              balance: L.limited(t) ? q.balance : '', pending: q.pending });
          }
        });
        if (bal.length) {
          HR.table.create({
            container: box(), title: 'Leave balance - leave year ' + L.yearLabel(year), rows: bal, statusFilter: false, pageSize: 20,
            columns: [{ key: 'type', label: 'Type' }, { key: 'name', label: 'Name' }, R.numCol('entitlement', 'Entitlement'),
              R.numCol('brought', 'Brought forward'), R.numCol('used', 'Used'), R.numCol('balance', 'Balance'), R.numCol('pending', 'Pending')]
          });
        }
      }).catch(function (e) { holder.innerHTML = ''; HR.ui.toast('Could not build: ' + e.message, 'err'); });
    }

    container.appendChild(h('div', {}, [
      h('p', { text: 'Everything about one employee for one month: each day, leave entries and leave balance.' }),
      h('p', {}, ['Employee ', sel, ' Month ', mon, ' ', h('button', { class: 'btn', text: 'Show', onClick: show })]),
      holder
    ]));
  }

  HR.registerModule({
    id: 'monthly', name: 'Monthly reports', menuGroup: 'Monthly reports', order: 220,
    stores: [],
    settings: [
      { key: 'register.halfDayValue', label: 'Payable value of a half day', group: 'Monthly register', type: 'number', default: 0.5, min: 0, max: 1 },
      { key: 'register.shortHoursValue', label: 'Payable value of a short-hours day', group: 'Monthly register', type: 'number', default: 0, min: 0, max: 1,
        hint: 'Confirm the company rule. 0 = not payable until HR reviews it.' },
      { key: 'register.payOffDays', label: 'Count weekly offs and holidays as payable days', group: 'Monthly register', type: 'checkbox', default: true }
    ],
    menu: [
      { screen: 'register', label: 'Monthly register', icon: '🗓️' },
      { screen: 'department', label: 'Department summary', icon: '🏢' },
      { screen: 'punctuality', label: 'Punctuality report', icon: '⏰' },
      { screen: 'employee', label: 'Employee attendance view', icon: '🧑' }
    ],
    screens: {
      register: R.screen,
      department: { title: 'Department summary', render: deptScreen },
      punctuality: { title: 'Punctuality report', render: punctualityScreen },
      employee: { title: 'Employee attendance view', render: employeeScreen }
    }
  });
})();
