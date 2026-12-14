/* Pay heads and salary structure screens - Sangam HRMS (Phase 11). Needs payroll_data.js. */
(function () {
  'use strict';

  var U = HR.util, h = HR.h, A = HR.attendance, L = HR.leave, D = HR.data, P = HR.pay;
  var blank = A.blank, norm = P.norm, up = P.up, mkErr = P.mkErr;

  function labelOf(r) { return r.empCode + ' ' + r.head + ' from ' + U.fmtDate(r.effectiveFrom); }

  /* ---------- pay heads ---------- */
  var SEED = [
    { name: 'Basic', kind: 'Earning', prorate: true, order: 10, notes: 'Starter head. Change or deactivate as needed.' },
    { name: 'Allowance', kind: 'Earning', prorate: true, order: 20, notes: 'Starter head. Change or deactivate as needed.' }
  ];

  var HEAD_FIELDS = [
    { key: 'name', label: 'Head name', type: 'text', required: true, maxLength: 40, unique: true, example: 'Basic',
      hint: 'Cannot be changed later because salary structures use the name.' },
    { key: 'kind', label: 'Earning or deduction', type: 'select', required: true, options: P.KINDS },
    { key: 'prorate', label: 'Pay in proportion to payable days', type: 'checkbox',
      hint: 'Tick for salary heads. Leave blank for fixed deductions that do not change with attendance.' },
    { key: 'order', label: 'Print order', type: 'number', min: 0, max: 999, hint: 'Lower numbers come first. Blank = 100.' },
    { key: 'notes', label: 'Notes', type: 'textarea', span: 2, maxLength: 300 }
  ];

  function headSave(rec, isNew, old) {
    var k;
    if (old) { for (k in old) { if (rec[k] === undefined) { rec[k] = old[k]; } } }
    rec.name = String(rec.name || '').trim();
    if (!rec.name) { throw mkErr('Enter the head name.', 'name'); }
    if (old && norm(old.name) !== norm(rec.name)) { throw mkErr('The name cannot be changed. Deactivate this head and add a new one.', 'name'); }
    if (old && old.kind !== rec.kind && P.ctx.structure.some(function (s) { return norm(s.head) === norm(old.name); })) {
      throw mkErr('This head is already used in salary structures, so earning/deduction cannot be changed.', 'kind');
    }
    rec.prorate = P.yes(rec.prorate);
    rec.order = blank(rec.order) ? 100 : Number(rec.order);
    return rec;
  }

  var headScreen = HR.crud.screen({
    store: 'pay_heads', title: 'Pay heads', singular: 'pay head', fields: HEAD_FIELDS, beforeSave: headSave, keyField: 'name',
    columns: [
      { key: 'name', label: 'Head' }, { key: 'kind', label: 'Type' }, { key: 'prorate', label: 'By payable days', type: 'bool' },
      { key: 'order', label: 'Order', type: 'number' }, { key: 'active', label: 'Status', type: 'active' }
    ],
    filters: [{ key: 'kind', label: 'Type', options: P.KINDS }],
    searchFields: ['name'], defaultSort: { key: 'order', dir: 'asc' }, exportName: 'pay_heads',
    afterSave: function () { P.refresh(); },
    labelOf: function (r) { return r.name + ' (' + r.kind + ')'; },
    note: 'Define each earning and deduction once here, then give each employee amounts in Salary structure. ' +
      'No statutory deductions are pre-filled. Add them yourself after confirming the rates with CA / labour consultant.'
  });

  function renderHeads(container) {
    D.all('pay_heads').then(function (rows) {
      if (rows.length) { return null; }
      return D.saveMany('pay_heads', SEED.map(P.copy), { merge: true, reason: 'Starter pay heads added',
        label: function (r) { return r.name + ' (' + r.kind + ')'; } });
    }).then(P.refresh).then(function () { headScreen.render(container); })
      .catch(function (e) { HR.ui.toast('Could not open pay heads: ' + e.message, 'err'); });
  }

  /* ---------- salary structure (one row per employee, effective date and head) ---------- */
  function headNames(kind) {
    return D.all('pay_heads').then(function (rows) {
      return rows.filter(function (r) { return P.act(r) && (!kind || r.kind === kind); })
        .sort(function (a, b) { return (Number(a.order) - Number(b.order)) || U.collator.compare(a.name, b.name); })
        .map(function (r) { return r.name; });
    });
  }

  var ST_FIELDS = [
    { key: 'empCode', label: 'Employee ID', type: 'text', required: true, maxLength: 20, example: 'E001' },
    { key: 'effectiveFrom', label: 'Effective from', type: 'date', required: true, example: '01-11-2026',
      hint: 'Use the 1st of a month. For a change from mid-month, start it next month and add the difference as Arrears.' },
    { key: 'head', label: 'Pay head', type: 'select', required: true, options: function () { return headNames(); }, example: 'Basic' },
    { key: 'calc', label: 'How the amount is worked out', type: 'select', required: true, options: P.CALCS, example: 'Fixed amount' },
    { key: 'value', label: 'Amount (rupees) or percent', type: 'number', required: true, min: 0, example: '15000',
      hint: 'Fixed amount: the FULL MONTH amount in rupees. Percent: a number such as 40.' },
    { key: 'ofHead', label: 'Percent of which head', type: 'select', options: function () { return headNames(); },
      hint: 'Only for "Percent of another head". The percent is taken on the amount actually earned that month.' },
    { key: 'note', label: 'Note', type: 'text', span: 2, maxLength: 200 }
  ];

  function stSave(rec, isNew, old) {
    var k, emp, hd, base;
    if (old) { for (k in old) { if (rec[k] === undefined) { rec[k] = old[k]; } } }
    rec.empCode = up(rec.empCode);
    emp = P.checkEmp(rec.empCode);
    if (blank(rec.effectiveFrom) || String(rec.effectiveFrom).slice(8, 10) !== '01') {
      throw mkErr('Effective date must be the 1st of a month.', 'effectiveFrom');
    }
    hd = P.ctx.heads[norm(rec.head)];
    if (!hd || hd.active === false) { throw mkErr('Choose a pay head from the list (Payroll > Pay heads).', 'head'); }
    rec.head = hd.name; rec.kind = hd.kind;
    rec.value = Number(rec.value);
    if (isNaN(rec.value) || rec.value < 0) { throw mkErr('Enter an amount of 0 or more.', 'value'); }
    if (rec.calc === P.CALCS[1]) {
      base = P.ctx.heads[norm(rec.ofHead)];
      if (!base || base.active === false) { throw mkErr('Choose the head this percent is taken on.', 'ofHead'); }
      if (norm(base.name) === norm(hd.name)) { throw mkErr('A head cannot be a percent of itself.', 'ofHead'); }
      if (rec.value > 100) { throw mkErr('Percent cannot be more than 100.', 'value'); }
      rec.ofHead = base.name;
    } else { rec.calc = P.CALCS[0]; rec.ofHead = ''; }
    if (P.ctx.structure.some(function (s) {
      return (!old || s.id !== old.id) && up(s.empCode) === rec.empCode && s.effectiveFrom === rec.effectiveFrom && norm(s.head) === norm(rec.head);
    })) { throw mkErr('This employee already has this head from this date. Edit that line instead.', 'head'); }
    rec.name = emp.name;
    return rec;
  }

  var stScreen = HR.crud.screen({
    store: 'pay_structure', title: 'Salary structure', singular: 'salary line', fields: ST_FIELDS, beforeSave: stSave,
    columns: [
      { key: 'empCode', label: 'ID' }, { key: 'name', label: 'Name' }, { key: 'effectiveFrom', label: 'From', type: 'date' },
      { key: 'head', label: 'Head' }, { key: 'kind', label: 'Type' }, { key: 'calc', label: 'Method' },
      { key: 'value', label: 'Amount / %', type: 'number', align: 'right',
        render: function (r) { return r.calc === P.CALCS[1] ? L.fmt(r.value) + '%' : P.money(r.value); } },
      { key: 'ofHead', label: 'Percent of' }, { key: 'active', label: 'Status', type: 'active' }
    ],
    filters: [{ key: 'kind', label: 'Type', options: P.KINDS }, { key: 'head', label: 'Head', options: 'auto' }],
    searchFields: ['empCode', 'name', 'head'], defaultSort: { key: 'empCode', dir: 'asc' }, exportName: 'salary_structure',
    afterSave: function () { P.refresh(); }, labelOf: labelOf,
    note: 'One line per employee, head and effective date. A new structure starts on its effective date and replaces the old one from then on. ' +
      'The structure in force on the 1st of a month is used for that whole month. Changing a structure never changes an approved payslip. ' +
      'Amounts are for a FULL month. They are reduced by payable days when the head is set that way.'
  });

  function renderStructure(container) {
    P.refresh().then(function () { stScreen.render(container); })
      .catch(function (e) { HR.ui.toast('Could not open salary structure: ' + e.message, 'err'); });
  }

  P.screens = P.screens || {};
  P.screens.heads = { title: 'Pay heads', render: renderHeads };
  P.screens.structure = { title: 'Salary structure', render: renderStructure };
})();
