/* Incentive awards and incentive check screens - Sangam HRMS (Phase 12). Needs payroll_hooks.js. */
(function () {
  'use strict';

  var U = HR.util, h = HR.h, A = HR.attendance, L = HR.leave, R = HR.register, P = HR.pay;
  var blank = A.blank, up = P.up, mkErr = P.mkErr;

  function merge(rec, old) { var k; if (old) { for (k in old) { if (rec[k] === undefined) { rec[k] = old[k]; } } } }
  function monthText(r) { return r.month ? L.monthLabel(r.month) : ''; }

  /* ---------- awards: who won, who was runner-up ---------- */
  var FIELDS = [
    { key: 'empCode', label: 'Employee ID', type: 'text', required: true, maxLength: 20 },
    { key: 'monthText', label: 'Paid in payroll month', type: 'select', required: true,
      options: function () { return Promise.resolve(P.monthOptions()); } },
    { key: 'kind', label: 'Type', type: 'select', required: true, options: P.INC_KINDS,
      hint: 'Winner and Runner-up need the minimum attendance (Settings > Payroll). Other incentive is always paid.' },
    { key: 'amount', label: 'Amount (rupees)', type: 'money', min: 0.01,
      hint: 'Blank = the amount for this type in Settings > Payroll. Other incentive needs an amount.' },
    { key: 'group', label: 'Department or group', type: 'text', maxLength: 60, hint: 'Optional. Use it when there is one winner per department or group.' },
    { key: 'note', label: 'Note', type: 'text', maxLength: 200, span: 2, hint: 'Printed on the payslip. Example: Employee of the month.' }
  ];

  function save(rec, isNew, old) {
    var emp;
    merge(rec, old);
    rec.empCode = up(rec.empCode);
    emp = P.checkEmp(rec.empCode);
    rec.month = P.monthFromText(rec.monthText);
    if (!rec.month) { throw mkErr('Choose a month.', 'monthText'); }
    P.checkMonthOpen(rec.month, 'monthText');
    if (old && old.month) { P.checkMonthOpen(old.month, 'monthText'); }
    if (blank(rec.amount)) {
      rec.amount = '';
      if (rec.kind === P.INC_KINDS[2]) { throw mkErr('Enter the amount for an other incentive.', 'amount'); }
    } else {
      rec.amount = Number(rec.amount);
      if (!(rec.amount > 0)) { throw mkErr('Enter an amount above 0, or leave it blank.', 'amount'); }
    }
    if (P.sctx.incent.some(function (x) {
      return (!old || x.id !== old.id) && up(x.empCode) === rec.empCode && x.month === rec.month && x.kind === rec.kind &&
        String(x.group || '') === String(rec.group || '');
    })) { throw mkErr('This employee already has this award for this month.', 'kind'); }
    rec.name = emp.name;
    return rec;
  }

  var awardScreen = HR.crud.screen({
    store: 'pay_incent', title: 'Incentive awards', singular: 'incentive award', fields: FIELDS, beforeSave: save,
    columns: [
      { key: 'empCode', label: 'ID' }, { key: 'name', label: 'Name' },
      { key: 'month', label: 'Payroll month', value: function (r) { return r.month; }, render: monthText },
      { key: 'kind', label: 'Type' }, { key: 'amount', label: 'Amount', type: 'money', render: function (r) { return blank(r.amount) ? 'Settings amount' : P.money(r.amount); } },
      { key: 'group', label: 'Group' }, { key: 'note', label: 'Note' }, { key: 'active', label: 'Status', type: 'active' }
    ],
    filters: [{ key: 'kind', label: 'Type', options: P.INC_KINDS }],
    searchFields: ['empCode', 'name', 'group'], defaultSort: { key: 'month', dir: 'desc' }, exportName: 'incentive_awards',
    afterSave: function () { P.statRefresh(); },
    labelOf: function (r) { return r.empCode + ' ' + r.kind; },
    note: 'Enter the winner and runner-up of the month here (take them from Employee of the Month). They are added to pay as earnings. ' +
      'Amounts and the minimum attendance and days are in Settings > Payroll. An award that fails the minimum is NOT paid and the payslip says why. ' +
      'A low score never reduces salary. Awards for an approved month cannot be changed until payroll is reopened.'
  });

  P.s2 = P.s2 || {};
  P.s2.awards = { title: 'Incentive awards', render: function (container) {
    P.refresh().then(P.statRefresh).then(function () { awardScreen.render(container); })
      .catch(function (e) { HR.ui.toast('Could not open: ' + e.message, 'err'); });
  } };

  /* ---------- incentive check: who qualifies this month ---------- */
  function render(container) {
    container.innerHTML = '';
    var holder = h('div', {}, []), mon = R.monthBox();

    function show() {
      if (!R.validMonth(mon.value)) { return; }
      var month = mon.value, ic = P.incCfg();
      holder.innerHTML = 'Working out…';
      P.refresh().then(function () { return P.gather(month); }).then(function (g) {
        var rows = g.reg.rows.map(function (row) {
          var inc = P.incentives(g, row), st = inc.stats, total = 0, aw = (g.incent[row.empCode] || []).map(function (a) { return a.kind; }).join(', ');
          inc.earnings.forEach(function (e) { total += e.amount; });
          return { empCode: row.empCode, name: row.name, department: row.department, attended: st.attended, working: st.working, pct: st.pct,
            late: st.late, awards: aw, perfect: !st.perfectWhy.length ? (st.unresolved ? 'Waiting: unresolved records' : 'Yes') : 'No: ' + st.perfectWhy.join('; '),
            total: total, notes: inc.warnings.join(' ') };
        });
        holder.innerHTML = '';
        holder.appendChild(h('p', { text: 'Rules now: winner ' + (ic.winner > 0 ? P.money(ic.winner) : 'not set') + ', runner-up ' + (ic.runner > 0 ? P.money(ic.runner) : 'not set') +
          ', perfect attendance ' + (ic.perfectOn && ic.perfect > 0 ? P.money(ic.perfect) : 'OFF') + '. Minimum attendance ' + (ic.minPct > 0 ? L.fmt(ic.minPct) + '%' : 'not set') +
          ', minimum days ' + (ic.minDays > 0 ? L.fmt(ic.minDays) : 'not set') + '. Attendance % = days attended / working days (month days less weekly offs and holidays). ' +
          'This only shows what payroll will add. It never reduces salary.' }));
        var box = h('div', {}, []);
        holder.appendChild(box);
        HR.table.create({
          container: box, title: 'Incentives ' + L.monthLabel(month), rows: rows, statusFilter: false, pageSize: 50, exportName: 'incentive_check_' + month,
          searchFields: ['empCode', 'name', 'department'], defaultSort: { key: 'empCode', dir: 'asc' },
          filters: [{ key: 'department', label: 'Department', options: 'auto' }],
          columns: [
            { key: 'empCode', label: 'ID' }, { key: 'name', label: 'Name' }, { key: 'department', label: 'Dept' },
            { key: 'attended', label: 'Days attended', type: 'number', align: 'right', render: function (r) { return L.fmt(r.attended); } },
            { key: 'working', label: 'Working days', type: 'number', align: 'right', render: function (r) { return L.fmt(r.working); } },
            { key: 'pct', label: 'Attendance %', type: 'number', align: 'right', render: function (r) { return L.fmt(r.pct) + '%'; } },
            { key: 'late', label: 'Late marks', type: 'number', align: 'right' }, { key: 'awards', label: 'Awards entered' },
            { key: 'perfect', label: 'Perfect attendance' }, { key: 'total', label: 'Incentives to pay', type: 'money', align: 'right' },
            { key: 'notes', label: 'Notes' }
          ]
        });
      }).catch(function (e) { holder.innerHTML = ''; HR.ui.toast('Could not work out: ' + e.message, 'err'); });
    }

    container.appendChild(h('div', {}, [
      h('p', { text: 'Shows, for each employee, the attendance figures and the incentives payroll will add for the month.' }),
      h('p', {}, ['Month ', mon, ' ', h('button', { class: 'btn', text: 'Show', onClick: show })]),
      holder
    ]));
  }

  P.s2.inccheck = { title: 'Incentive check', render: render };
})();
