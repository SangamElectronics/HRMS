/* Leave types, leave entries with approval, opening balances - Sangam HRMS (Phase 5)
   Registers the "Leave" module. Load after leave_balance.js. */
(function () {
  'use strict';

  var U = HR.util, h = HR.h, A = HR.attendance, L = HR.leave;
  var blank = A.blank;
  var data = null;   // last loaded context (types, employees, requests, openings, holidays)

  function mkErr(msg, field) { var e = new Error(msg); e.field = field; return e; }
  function copy(o) { var c = {}, k; for (k in o) { c[k] = o[k]; } return c; }
  function upper(v) { return String(v || '').trim().toUpperCase(); }
  function labelOf(r) { return r.empCode + ' ' + r.type + ' ' + U.fmtDate(r.fromDate); }
  function addStatus(code) { var s = 'LEAVE-' + code; if (A.STATUSES.indexOf(s) < 0) { A.STATUSES.push(s); } }

  /* ---------- leave types ---------- */
  var SEED = [
    { code: 'CL', name: 'Casual leave', paid: true }, { code: 'SL', name: 'Sick leave', paid: true },
    { code: 'PL', name: 'Privilege leave', paid: true }, { code: 'UNPAID', name: 'Leave without pay', paid: false }
  ].map(function (t) { t.yearlyDays = ''; t.proRata = false; t.carryForward = false; t.maxCarry = ''; return t; });

  var TYPE_FIELDS = [
    { key: 'code', label: 'Leave code', type: 'text', required: true, maxLength: 10, unique: true, example: 'CL',
      hint: 'Capital letters and digits. Cannot be changed later. Attendance shows it as LEAVE-<code>.' },
    { key: 'name', label: 'Leave name', type: 'text', required: true, maxLength: 60, example: 'Casual leave' },
    { key: 'paid', label: 'Paid leave', type: 'checkbox', hint: 'Paid days count as payable days in the monthly register.' },
    { key: 'yearlyDays', label: 'Yearly entitlement (days)', type: 'number', min: 0, max: 366,
      hint: 'Blank = no yearly limit (use for unpaid leave). Enter the days only after confirming with CA / labour consultant.' },
    { key: 'proRata', label: 'Pro-rata for new joiners', type: 'checkbox', hint: 'In the joining year, entitlement is reduced for months before joining (see Settings > Leave).' },
    { key: 'carryForward', label: 'Carry forward to next year', type: 'checkbox' },
    { key: 'maxCarry', label: 'Maximum days carried forward', type: 'number', min: 0, max: 366, hint: 'Blank = carry the whole balance.' },
    { key: 'notes', label: 'Notes', type: 'textarea', span: 2, maxLength: 300 }
  ];

  function typeSave(rec, isNew, old) {
    rec.code = upper(rec.code);
    if (!/^[A-Z0-9_]{1,10}$/.test(rec.code)) { throw mkErr('Use capital letters, digits or _ only.', 'code'); }
    if (old && upper(old.code) !== rec.code) {
      throw mkErr('The code cannot be changed. Deactivate this type and add a new one.', 'code');
    }
    ['paid', 'proRata', 'carryForward'].forEach(function (k) { rec[k] = L.yes(rec[k]); });
    if (rec.proRata && blank(rec.yearlyDays)) { throw mkErr('Pro-rata needs the yearly entitlement.', 'yearlyDays'); }
    addStatus(rec.code);
    return rec;
  }

  var typeScreen = HR.crud.screen({
    store: 'leave_types', title: 'Leave types', singular: 'leave type', fields: TYPE_FIELDS,
    columns: [
      { key: 'code', label: 'Code' }, { key: 'name', label: 'Name' }, { key: 'paid', label: 'Paid', type: 'bool' },
      { key: 'yearlyDays', label: 'Yearly days', type: 'number' }, { key: 'proRata', label: 'Pro-rata', type: 'bool' },
      { key: 'carryForward', label: 'Carry forward', type: 'bool' }, { key: 'maxCarry', label: 'Max carry', type: 'number' },
      { key: 'active', label: 'Status', type: 'active' }
    ],
    searchFields: ['code', 'name'], exportName: 'leave_types', keyField: 'code', beforeSave: typeSave,
    labelOf: function (r) { return r.code + ' - ' + r.name; },
    note: 'Yearly days are blank until you enter them. To use a new type in attendance corrections, add LEAVE-<code> to Settings > Attendance > Statuses offered in review.'
  });

  function renderTypes(container) {
    HR.data.all('leave_types').then(function (rows) {
      rows.forEach(function (t) { addStatus(upper(t.code)); });
      if (rows.length) { return null; }
      return HR.data.saveMany('leave_types', SEED.map(copy), { merge: true, reason: 'Standard leave types added',
        label: function (r) { return r.code + ' - ' + r.name; } });
    }).then(function () { typeScreen.render(container); })
      .catch(function (e) { HR.ui.toast('Could not open leave types: ' + e.message, 'err'); });
  }

  /* ---------- leave entries ---------- */
  function overlap(d, code, list, selfId) {
    var hit = null;
    d.requests.forEach(function (r) {
      if (hit || r.empCode !== code || r.id === selfId || (r.status !== 'Pending' && r.status !== 'Approved')) { return; }
      var days = String(r.dayList || '').split(',');
      if (list.some(function (x) { return days.indexOf(x) >= 0; })) { hit = r; }
    });
    return hit;
  }

  function daysByYear(row) {
    var m = {}, w = L.yes(row.half) ? 0.5 : 1;
    String(row.dayList || '').split(',').forEach(function (day) {
      day = day.trim();
      if (day) { var y = L.yearOf(day); m[y] = (m[y] || 0) + w; }
    });
    return m;
  }

  /* Returns a message when approving would take a limited paid type below zero. */
  function balanceProblem(d, row) {
    var type = d.types[row.type];
    if (!type || !L.limited(type) || L.yes(L.setting('leave.allowNegative', false))) { return ''; }
    var idx = L.index(d), need = daysByYear(row), msg = '';
    Object.keys(need).forEach(function (y) {
      var b = L.balance(d, idx, row.empCode, row.type, Number(y));
      if (!msg && b.balance - need[y] < -0.001) {
        msg = 'Leave year ' + L.yearLabel(Number(y)) + ': balance is ' + L.fmt(b.balance) + ' day(s) and this entry needs ' + L.fmt(need[y]) + '. ' +
          'Add an opening balance, or allow negative balance in Settings > Leave.';
      }
    });
    return msg;
  }

  function openForm(row, done) {
    var d = data;
    var fields = [
      { key: 'empCode', label: 'Employee ID', type: 'text', required: true, maxLength: 20 },
      { key: 'type', label: 'Leave type', type: 'select', required: true, options: d.typeList.map(function (t) { return t.code; }),
        hint: d.typeList.map(function (t) { return t.code + ' = ' + t.name; }).join(', ') },
      { key: 'fromDate', label: 'From date', type: 'date', required: true },
      { key: 'toDate', label: 'To date', type: 'date', required: true },
      { key: 'half', label: 'Half day', type: 'checkbox', hint: 'Only when From and To are the same date.' },
      { key: 'reason', label: 'Reason', type: 'text', required: true, maxLength: 200, span: 2 }
    ];
    HR.form.open({
      title: row ? 'Edit leave entry' : 'New leave entry', fields: fields, askReason: !!row,
      values: row ? { empCode: row.empCode, type: row.type, fromDate: row.fromDate, toDate: row.toDate, half: L.yes(row.half), reason: row.reason } : {},
      onSave: function (vals, reason) {
        var code = upper(vals.empCode), emp = d.emps[code], type = d.types[upper(vals.type)], half = L.yes(vals.half);
        if (!emp || emp.active === false) { throw mkErr('This ID is not an active employee.', 'empCode'); }
        if (!type || type.active === false) { throw mkErr('Choose a leave type.', 'type'); }
        if (vals.toDate < vals.fromDate) { throw mkErr('To date is before From date.', 'toDate'); }
        if (vals.toDate > A.addDays(vals.fromDate, 365)) { throw mkErr('A leave entry cannot be longer than a year.', 'toDate'); }
        if (half && vals.fromDate !== vals.toDate) { throw mkErr('A half day must be a single date.', 'half'); }
        if (!blank(emp.joinDate) && vals.fromDate < emp.joinDate) { throw mkErr('Leave starts before the joining date (' + U.fmtDate(emp.joinDate) + ').', 'fromDate'); }
        var cnt = L.countDays(vals.fromDate, vals.toDate, half, d.holidays, emp);
        if (!cnt.list.length) { throw mkErr('All these dates are weekly offs or holidays, so no leave day is used.', 'fromDate'); }
        var clash = overlap(d, code, cnt.list, row ? row.id : null);
        if (clash) { throw mkErr('Overlaps an existing ' + clash.status + ' entry (' + U.fmtDate(clash.fromDate) + ' to ' + U.fmtDate(clash.toDate) + ').', 'fromDate'); }
        var rec = row ? copy(row) : { status: 'Pending', approverNote: '', decidedOn: '' };
        rec.empCode = code; rec.name = emp.name; rec.department = emp.department || '';
        rec.type = type.code; rec.fromDate = vals.fromDate; rec.toDate = vals.toDate; rec.half = half;
        rec.days = cnt.days; rec.dayList = cnt.list.join(','); rec.reason = vals.reason;
        rec.month = L.monthLabel(L.monthOf(vals.fromDate)); rec.leaveYear = L.yearLabel(L.yearOf(vals.fromDate));
        return HR.data.save('leave_requests', rec, { reason: row ? (reason || 'Leave entry edited') : 'New leave entry', label: labelOf })
          .then(function () { HR.ui.toast('Leave entry saved (' + L.fmt(cnt.days) + ' day(s)).'); done(); })
          .catch(function (e) { HR.ui.toast('Not saved: ' + e.message, 'err'); });
      }
    });
  }

  function decide(row, status, done) {
    if (status === 'Approved') {
      var msg = balanceProblem(data, row);
      if (msg) { HR.ui.alert('Not enough leave balance', msg); return; }
    }
    HR.form.open({
      title: status + ': ' + row.empCode + ' ' + row.type + ' ' + U.fmtDate(row.fromDate), askReason: false,
      fields: [{ key: 'approverNote', label: 'Approver note', type: 'text', required: true, maxLength: 200, span: 2,
        hint: 'Who decided and why. Saved with the entry and in the audit log.' }],
      values: {},
      onSave: function (vals) {
        var rec = copy(row);
        rec.status = status; rec.approverNote = vals.approverNote; rec.decidedOn = U.today();
        return HR.data.save('leave_requests', rec, { reason: vals.approverNote, label: labelOf })
          .then(function () { HR.ui.toast('Leave entry marked ' + status + '.'); done(); })
          .catch(function (e) { HR.ui.toast('Not saved: ' + e.message, 'err'); });
      }
    });
  }

  function history(row) {
    HR.audit.forRecord('leave_requests', row.id, 50).then(function (list) {
      var body = h('div', {}, list.length ? list.map(function (e) { return h('p', { text: HR.audit.describe(e) }); })
        : [h('p', { text: 'No history yet.' })]);
      HR.ui.dialog({ title: 'History: ' + labelOf(row), body: body, size: 'lg',
        buttons: [{ id: 'close', label: 'Close', onClick: function (api) { api.close(); } }] });
    }).catch(function (e) { HR.ui.toast(e.message, 'err'); });
  }

  function renderRequests(container) {
    container.innerHTML = '';
    var holder = h('div', {}, []);
    function build() {
      holder.innerHTML = 'Loading…';
      L.load().then(function (d) {
        data = d; holder.innerHTML = '';
        HR.table.create({
          container: holder, title: 'Leave entries',
          columns: [
            { key: 'fromDate', label: 'From', type: 'date' }, { key: 'toDate', label: 'To', type: 'date' },
            { key: 'empCode', label: 'ID' }, { key: 'name', label: 'Name' }, { key: 'department', label: 'Department' },
            { key: 'type', label: 'Type' },
            { key: 'days', label: 'Days', type: 'number', align: 'right', render: function (r) { return L.fmt(r.days); } },
            { key: 'status', label: 'Status' }, { key: 'reason', label: 'Reason' }, { key: 'approverNote', label: 'Approver note' }
          ],
          rows: d.requests, statusFilter: false, pageSize: 50, exportName: 'leave_entries',
          defaultSort: { key: 'fromDate', dir: 'desc' },
          filters: [{ key: 'status', label: 'Status', options: ['Pending', 'Approved', 'Rejected', 'Cancelled'] },
            { key: 'type', label: 'Type', options: 'auto' }, { key: 'department', label: 'Department', options: 'auto' },
            { key: 'month', label: 'Month', options: 'auto' }, { key: 'leaveYear', label: 'Leave year', options: 'auto' }],
          searchFields: ['empCode', 'name', 'reason', 'approverNote'],
          actions: [
            { label: 'Approve', show: function (r) { return r.status === 'Pending'; }, onClick: function (r) { decide(r, 'Approved', build); } },
            { label: 'Reject', show: function (r) { return r.status === 'Pending'; }, onClick: function (r) { decide(r, 'Rejected', build); } },
            { label: 'Edit', show: function (r) { return r.status === 'Pending'; }, onClick: function (r) { openForm(r, build); } },
            { label: 'Cancel entry', show: function (r) { return r.status === 'Pending' || r.status === 'Approved'; },
              onClick: function (r) { decide(r, 'Cancelled', build); } },
            { label: 'History', onClick: history }
          ]
        });
      }).catch(function (e) { holder.innerHTML = ''; HR.ui.toast('Could not load: ' + e.message, 'err'); });
    }
    container.appendChild(h('div', {}, [
      h('p', { text: 'New entries start as Pending. Balances change only when an entry is Approved. Cancelling an approved entry gives the days back. ' +
        'Weekly offs and holidays inside the dates are not counted (Settings > Leave).' }),
      h('p', {}, [h('button', { class: 'btn', text: 'Add leave entry', onClick: function () {
        L.load().then(function (d) { data = d; openForm(null, build); }).catch(function (e) { HR.ui.toast(e.message, 'err'); });
      } })]),
      holder
    ]));
    build();
  }

  /* ---------- opening balances ---------- */
  var cache = { emps: {}, types: {}, openings: [] };
  function refresh() { return L.load().then(function (d) { cache = d; return d; }); }

  function openingSave(rec, isNew, old) {
    rec.empCode = upper(rec.empCode); rec.type = upper(rec.type);
    var emp = cache.emps[rec.empCode];
    if (!emp) { throw mkErr('This ID is not in the employee master.', 'empCode'); }
    if (!cache.types[rec.type]) { throw mkErr('Unknown leave type.', 'type'); }
    rec.name = emp.name; rec.department = emp.department || '';
    rec.year = Math.round(Number(rec.year)); rec.days = Number(rec.days);
    var dup = cache.openings.filter(function (o) {
      return o.empCode === rec.empCode && o.type === rec.type && Number(o.year) === rec.year && !(old && o.id === old.id);
    })[0];
    if (dup) { throw mkErr('An opening balance already exists for this employee, type and year. Edit that one.', 'type'); }
    return rec;
  }

  var openingScreen = HR.crud.screen({
    store: 'leave_opening', title: 'Opening balances', singular: 'opening balance',
    fields: [
      { key: 'empCode', label: 'Employee ID', type: 'text', required: true, maxLength: 20, aliases: ['ID', 'Employee'] },
      { key: 'type', label: 'Leave type', type: 'text', required: true, maxLength: 10, example: 'CL', hint: 'Leave code, for example CL.' },
      { key: 'year', label: 'Leave year (starting year)', type: 'number', required: true, min: 2000, max: 2100, example: 2026,
        hint: 'For an April-March year that starts in 2026 enter 2026.' },
      { key: 'days', label: 'Days brought forward', type: 'number', required: true, min: -366, max: 366, example: 3,
        hint: 'Balance at the start of that leave year, before the yearly entitlement. It replaces automatic carry forward for that year.' },
      { key: 'remarks', label: 'Remarks', type: 'textarea', span: 2, maxLength: 300 }
    ],
    columns: [
      { key: 'empCode', label: 'ID' }, { key: 'name', label: 'Name' }, { key: 'department', label: 'Department' },
      { key: 'type', label: 'Type' }, { key: 'year', label: 'Leave year', render: function (r) { return L.yearLabel(Number(r.year)); },
        value: function (r) { return r.year; } },
      { key: 'days', label: 'Days', type: 'number', align: 'right' }, { key: 'remarks', label: 'Remarks' },
      { key: 'active', label: 'Status', type: 'active' }
    ],
    filters: [{ key: 'type', label: 'Type', options: 'auto' }, { key: 'department', label: 'Department', options: 'auto' }],
    searchFields: ['empCode', 'name', 'remarks'], exportName: 'leave_opening', keyField: 'empCode',
    beforeSave: openingSave, afterSave: function () { refresh(); },
    labelOf: function (r) { return r.empCode + ' ' + r.type + ' ' + r.year; },
    note: 'Use this when you start the system, or to correct a brought-forward balance. If no opening balance is entered for a year, carry forward is calculated from the year before.'
  });

  function renderOpening(container) {
    refresh().then(function () { openingScreen.render(container); })
      .catch(function (e) { HR.ui.toast('Could not open: ' + e.message, 'err'); });
  }

  /* ---------- module ---------- */
  HR.registerModule({
    id: 'leave', name: 'Leave', menuGroup: 'Leave', order: 300,
    stores: [
      { name: 'leave_types', indexes: [{ name: 'code' }] },
      { name: 'leave_requests', indexes: [{ name: 'empCode' }, { name: 'fromDate' }] },
      { name: 'leave_opening', indexes: [{ name: 'empCode' }] }
    ],
    settings: [
      { key: 'leave.yearStartMonth', label: 'Leave year starts in month (1-12)', group: 'Leave', type: 'number', default: 1, min: 1, max: 12,
        hint: '1 = January (calendar year), 4 = April (April-March).' },
      { key: 'leave.countOffDays', label: 'Count weekly offs and holidays inside a leave as leave days', group: 'Leave', type: 'checkbox', default: false },
      { key: 'leave.allowNegative', label: 'Allow approval beyond the balance', group: 'Leave', type: 'checkbox', default: false },
      { key: 'leave.proRataCutoffDay', label: 'Pro-rata: joining after this day of the month counts from next month', group: 'Leave',
        type: 'number', default: 15, min: 1, max: 31 },
      { key: 'leave.roundStep', label: 'Pro-rata rounding step (days)', group: 'Leave', type: 'number', default: 0.5, min: 0.25, max: 1 }
    ],
    menu: [
      { screen: 'entries', label: 'Leave entries', icon: '📅' },
      { screen: 'balance', label: 'Leave balance report', icon: '📊' },
      { screen: 'opening', label: 'Opening balances', icon: '🧮' },
      { screen: 'types', label: 'Leave types', icon: '🏷️' },
      { screen: 'check', label: 'Leave and attendance check', icon: '🔍' }
    ],
    screens: {
      entries: { title: 'Leave entries', render: renderRequests },
      balance: L.balanceScreen,
      opening: { title: 'Opening balances', render: renderOpening },
      types: { title: 'Leave types', render: renderTypes },
      check: L.checkScreen
    },
    homeWidgets: [{
      title: 'Leave waiting for approval',
      render: function (el) {
        return HR.data.all('leave_requests').then(function (rows) {
          var n = rows.filter(function (r) { return r.active !== false && r.status === 'Pending'; }).length;
          el.textContent = n + ' leave entries are Pending';
        });
      }
    }]
  });
})();
