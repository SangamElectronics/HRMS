/* Adjustments and arrears, overtime hours, advances and loans - Sangam HRMS (Phase 11). Needs payroll_data.js. */
(function () {
  'use strict';

  var U = HR.util, A = HR.attendance, L = HR.leave, P = HR.pay;
  var blank = A.blank, up = P.up, mkErr = P.mkErr;

  function merge(rec, old) { var k; if (old) { for (k in old) { if (rec[k] === undefined) { rec[k] = old[k]; } } } }
  function monthText(r) { return r.month ? L.monthLabel(r.month) : ''; }
  function wrap(screen) {
    return { title: screen.title, render: function (container) {
      P.refresh().then(function () { screen.render(container); })
        .catch(function (e) { HR.ui.toast('Could not open: ' + e.message, 'err'); });
    } };
  }
  function monthField(key, label, hint) {
    return { key: key, label: label, type: 'select', required: true, options: function () { return Promise.resolve(P.monthOptions()); }, hint: hint };
  }

  /* Set rec.month from the chosen text, and refuse changes to a month whose payroll is approved. */
  function checkMonth(rec, old, key) {
    rec.month = P.monthFromText(rec[key]);
    if (!rec.month) { throw mkErr('Choose a month.', key); }
    P.checkMonthOpen(rec.month, key);
    if (old && old.month) { P.checkMonthOpen(old.month, key); }
  }

  /* ---------- adjustments and arrears ---------- */
  var ADJ_FIELDS = [
    { key: 'empCode', label: 'Employee ID', type: 'text', required: true, maxLength: 20 },
    monthField('monthText', 'Paid in payroll month'),
    { key: 'kind', label: 'Type', type: 'select', required: true, options: P.ADJUST,
      hint: 'Arrears and Other earning are added. Other deduction is taken off.' },
    { key: 'amount', label: 'Amount (rupees)', type: 'money', required: true, min: 0.01 },
    { key: 'forPeriod', label: 'For period (arrears)', type: 'text', maxLength: 40, hint: 'For example: Oct 2026, or 01-10-2026 to 31-10-2026.' },
    { key: 'reason', label: 'Reason', type: 'text', required: true, maxLength: 200, span: 2,
      hint: 'Why this amount is added or taken off. It is printed on the payslip.' }
  ];

  function adjSave(rec, isNew, old) {
    merge(rec, old);
    rec.empCode = up(rec.empCode);
    var emp = P.checkEmp(rec.empCode);
    checkMonth(rec, old, 'monthText');
    rec.amount = Number(rec.amount);
    if (!(rec.amount > 0)) { throw mkErr('Enter an amount above 0.', 'amount'); }
    if (blank(rec.reason)) { throw mkErr('A reason is required.', 'reason'); }
    rec.name = emp.name;
    return rec;
  }

  var adjScreen = HR.crud.screen({
    store: 'pay_adjust', title: 'Adjustments and arrears', singular: 'adjustment', fields: ADJ_FIELDS, beforeSave: adjSave,
    columns: [
      { key: 'empCode', label: 'ID' }, { key: 'name', label: 'Name' },
      { key: 'month', label: 'Payroll month', value: function (r) { return r.month; }, render: monthText },
      { key: 'kind', label: 'Type' }, { key: 'amount', label: 'Amount', type: 'money' },
      { key: 'forPeriod', label: 'For period' }, { key: 'reason', label: 'Reason' }, { key: 'active', label: 'Status', type: 'active' }
    ],
    filters: [{ key: 'kind', label: 'Type', options: P.ADJUST }],
    searchFields: ['empCode', 'name', 'reason'], defaultSort: { key: 'month', dir: 'desc' }, exportName: 'payroll_adjustments',
    labelOf: function (r) { return r.empCode + ' ' + r.kind + ' ' + r.amount; },
    note: 'One-off amounts added to or taken off a single month. Use Arrears for pay owed from earlier months. ' +
      'An entry cannot be added or changed once payroll for its month is approved. Reopen the month first.'
  });

  /* ---------- overtime hours (counted only when overtime is ON in Settings) ---------- */
  var OT_FIELDS = [
    { key: 'empCode', label: 'Employee ID', type: 'text', required: true, maxLength: 20 },
    monthField('monthText', 'Payroll month'),
    { key: 'hours', label: 'Overtime hours', type: 'number', required: true, min: 0.25, max: 300 },
    { key: 'note', label: 'Note', type: 'text', maxLength: 200, span: 2 }
  ];

  function otSave(rec, isNew, old) {
    merge(rec, old);
    rec.empCode = up(rec.empCode);
    var emp = P.checkEmp(rec.empCode);
    checkMonth(rec, old, 'monthText');
    rec.hours = Number(rec.hours);
    if (!(rec.hours > 0)) { throw mkErr('Enter hours above 0.', 'hours'); }
    rec.name = emp.name;
    return rec;
  }

  var otScreen = HR.crud.screen({
    store: 'pay_ot', title: 'Overtime hours', singular: 'overtime entry', fields: OT_FIELDS, beforeSave: otSave,
    columns: [
      { key: 'empCode', label: 'ID' }, { key: 'name', label: 'Name' },
      { key: 'month', label: 'Payroll month', value: function (r) { return r.month; }, render: monthText },
      { key: 'hours', label: 'Hours', type: 'number' }, { key: 'note', label: 'Note' }, { key: 'active', label: 'Status', type: 'active' }
    ],
    searchFields: ['empCode', 'name'], defaultSort: { key: 'month', dir: 'desc' }, exportName: 'overtime_hours',
    labelOf: function (r) { return r.empCode + ' ' + r.hours + ' h'; },
    note: 'Overtime is OFF by default. It is paid only when you turn it on and enter the rate multiple in Settings > Payroll. ' +
      'Hours of several entries for the same month are added. Rate = (Basic or the heads named in Settings) / (days x hours per day) x multiple.'
  });

  /* ---------- advances and loans ---------- */
  function recovered(r) {
    return P.ctx.recoveries.filter(function (x) { return x.loanId === r.id; })
      .reduce(function (s, x) { return s + (Number(x.amount) || 0); }, 0);
  }

  var LOAN_FIELDS = [
    { key: 'empCode', label: 'Employee ID', type: 'text', required: true, maxLength: 20 },
    { key: 'kind', label: 'Type', type: 'select', required: true, options: P.LOAN_KINDS },
    { key: 'givenOn', label: 'Given on', type: 'date', required: true, max: 'today' },
    { key: 'amount', label: 'Amount given (rupees)', type: 'money', required: true, min: 1 },
    { key: 'instalments', label: 'Number of instalments', type: 'number', required: true, min: 1, max: 120 },
    { key: 'instalmentAmount', label: 'Instalment amount (rupees)', type: 'money', min: 1,
      hint: 'Blank = amount divided by instalments, rounded up. The last instalment is whatever is left.' },
    monthField('startText', 'First instalment in payroll month'),
    { key: 'status', label: 'Status', type: 'select', options: P.LOAN_STATUS,
      hint: 'On hold skips recovery until you set it back to Open. Closed stops recovery.' },
    { key: 'note', label: 'Note', type: 'text', maxLength: 200, span: 2 }
  ];

  function loanSave(rec, isNew, old) {
    merge(rec, old);
    rec.empCode = up(rec.empCode);
    var emp = P.checkEmp(rec.empCode), n, amt, inst;
    rec.startMonth = P.monthFromText(rec.startText);
    if (!rec.startMonth) { throw mkErr('Choose the first instalment month.', 'startText'); }
    amt = Number(rec.amount); n = Math.round(Number(rec.instalments));
    if (!(amt > 0)) { throw mkErr('Enter the amount.', 'amount'); }
    if (!(n >= 1)) { throw mkErr('Enter the number of instalments.', 'instalments'); }
    inst = blank(rec.instalmentAmount) ? Math.ceil(amt / n) : Number(rec.instalmentAmount);
    if (inst > amt) { throw mkErr('Instalment is more than the amount.', 'instalmentAmount'); }
    if (inst * n < amt - 0.004) { throw mkErr('Instalment x number is less than the amount given.', 'instalmentAmount'); }
    rec.amount = amt; rec.instalments = n; rec.instalmentAmount = inst;
    rec.status = rec.status || 'Open';
    if (old && recovered(old) > 0 && (Number(old.amount) !== amt || Number(old.instalments) !== n ||
        Number(old.instalmentAmount) !== inst || old.startMonth !== rec.startMonth)) {
      throw mkErr('Recoveries have already been made. Only the status and note can change. To change the plan, set this to Closed and add a new loan for the balance.', 'amount');
    }
    rec.name = emp.name;
    return rec;
  }

  var loanScreen = HR.crud.screen({
    store: 'pay_loans', title: 'Advances and loans', singular: 'advance or loan', fields: LOAN_FIELDS, beforeSave: loanSave,
    columns: [
      { key: 'empCode', label: 'ID' }, { key: 'name', label: 'Name' }, { key: 'kind', label: 'Type' },
      { key: 'givenOn', label: 'Given', type: 'date' }, { key: 'amount', label: 'Amount', type: 'money' },
      { key: 'instalmentAmount', label: 'Instalment', type: 'money' }, { key: 'instalments', label: 'Count', type: 'number' },
      { key: 'start', label: 'First month', value: function (r) { return r.startMonth || ''; },
        render: function (r) { return r.startMonth ? L.monthLabel(r.startMonth) : ''; } },
      { key: 'recovered', label: 'Recovered', type: 'money', value: recovered, render: function (r) { return P.money(recovered(r)); } },
      { key: 'outstanding', label: 'Outstanding', type: 'money',
        value: function (r) { return Math.max(0, Number(r.amount) - recovered(r)); },
        render: function (r) { return P.money(Math.max(0, Number(r.amount) - recovered(r))); } },
      { key: 'status', label: 'Loan status' }, { key: 'active', label: 'Record', type: 'active' }
    ],
    filters: [{ key: 'kind', label: 'Type', options: P.LOAN_KINDS }, { key: 'status', label: 'Loan status', options: P.LOAN_STATUS }],
    searchFields: ['empCode', 'name'], defaultSort: { key: 'givenOn', dir: 'desc' }, exportName: 'advances_loans',
    labelOf: function (r) { return r.empCode + ' ' + r.kind + ' ' + r.amount; },
    note: 'Instalments are proposed in each payroll month from the first instalment month while the status is Open, and are posted when payroll is approved. ' +
      'An instalment is cut down if it would make net pay negative. No interest is calculated.'
  });

  P.screens = P.screens || {};
  P.screens.adjust = wrap(adjScreen);
  P.screens.ot = wrap(otScreen);
  P.screens.loans = wrap(loanScreen);
})();
