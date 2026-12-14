/* Statutory rates, slabs and exemptions screens - Sangam HRMS (Phase 12). Needs payroll_hooks.js.
   Nothing is pre-filled. Rates must be confirmed with the CA / labour consultant before HR ticks "Confirmed". */
(function () {
  'use strict';

  var U = HR.util, A = HR.attendance, L = HR.leave, D = HR.data, P = HR.pay;
  var blank = A.blank, norm = P.norm, up = P.up, mkErr = P.mkErr, yes = P.yes, act = P.act;

  function merge(rec, old) { var k; if (old) { for (k in old) { if (rec[k] === undefined) { rec[k] = old[k]; } } } }
  function wrap(getScreen, what) {
    return { title: what, render: function (container) {
      P.refresh().then(P.statRefresh).then(function () { getScreen().render(container); })
        .catch(function (e) { HR.ui.toast('Could not open: ' + e.message, 'err'); });
    } };
  }
  function ruleNames() {
    return D.all('stat_rules').then(function (rows) {
      var seen = {}, out = [];
      rows.filter(act).forEach(function (r) { if (!seen[norm(r.name)]) { seen[norm(r.name)] = 1; out.push(r.name); } });
      return out.sort(U.collator.compare);
    });
  }
  function optNum(rec, key, label, max) {
    if (blank(rec[key])) { rec[key] = ''; return; }
    rec[key] = Number(rec[key]);
    if (isNaN(rec[key]) || rec[key] < 0 || (max && rec[key] > max)) { throw mkErr(label + ' must be a number of 0' + (max ? ' to ' + max : ' or more') + '.', key); }
  }
  function first(rec) {
    if (blank(rec.effectiveFrom) || String(rec.effectiveFrom).slice(8, 10) !== '01') { throw mkErr('Effective date must be the 1st of a month.', 'effectiveFrom'); }
  }

  /* ---------- rates ---------- */
  var RULE_FIELDS = [
    { key: 'name', label: 'Name on the payslip', type: 'text', required: true, maxLength: 40, example: 'Provident fund (employee)',
      hint: 'Use a separate row for the employee share and the employer share.' },
    { key: 'side', label: 'Who pays', type: 'select', required: true, options: P.STAT_SIDE,
      hint: 'Employer cost is shown in the Salary register but is not taken from the employee.' },
    { key: 'method', label: 'How it is worked out', type: 'select', required: true, options: P.STAT_METHOD },
    { key: 'baseHeads', label: 'Wage = which pay heads (comma separated, or Gross)', type: 'text', maxLength: 200, example: 'Basic, Allowance',
      hint: 'Earned amounts of these heads. "Gross" means the whole month\'s earnings. You may also name Overtime. Needed for Percent and Slab.' },
    { key: 'rate', label: 'Percent', type: 'number', min: 0, max: 100, hint: 'Only for "Percent of wage". Blank until confirmed.' },
    { key: 'fixedAmount', label: 'Fixed amount (rupees)', type: 'number', min: 0, hint: 'Only for "Fixed amount".' },
    { key: 'ceiling', label: 'Wage ceiling (rupees)', type: 'number', min: 0, hint: 'Blank = no ceiling.' },
    { key: 'ceilingMode', label: 'When wage is above the ceiling', type: 'select', options: P.STAT_CEIL },
    { key: 'minWage', label: 'Not applicable below this wage (rupees)', type: 'number', min: 0, hint: 'Blank = applies at any wage.' },
    { key: 'maxAmount', label: 'Highest amount per month (rupees)', type: 'number', min: 0, hint: 'Blank = no limit.' },
    { key: 'effectiveFrom', label: 'Effective from', type: 'date', required: true, example: '01-04-2026',
      hint: 'Use the 1st of a month. To change a rate, add a new row with a later date. Old payslips never change.' },
    { key: 'order', label: 'Print order', type: 'number', min: 0, max: 999, hint: 'Lower numbers come first. Blank = 100.' },
    { key: 'confirmed', label: 'Confirmed with CA / labour consultant', type: 'checkbox',
      hint: 'Not applied to any payslip until this is ticked.' },
    { key: 'confirmedBy', label: 'Confirmed by and on', type: 'text', maxLength: 100, hint: 'Required when confirmed. Example: CA Shah, 05-04-2026.' },
    { key: 'notes', label: 'Notes', type: 'textarea', span: 2, maxLength: 300 }
  ];

  function ruleSave(rec, isNew, old) {
    var toks, bad, c = P.ctx;
    merge(rec, old);
    rec.name = String(rec.name || '').trim();
    if (!rec.name) { throw mkErr('Enter the name.', 'name'); }
    first(rec);
    toks = String(rec.baseHeads || '').split(',').map(function (t) { return t.trim(); }).filter(Boolean);
    bad = toks.filter(function (t) { return norm(t) !== 'gross' && norm(t) !== 'overtime' && !(c.heads[norm(t)] && c.heads[norm(t)].active !== false); });
    if (bad.length) { throw mkErr('Not a pay head: ' + bad.join(', ') + '. Use names from Pay heads, Gross or Overtime.', 'baseHeads'); }
    rec.baseHeads = toks.map(function (t) { return norm(t) === 'gross' ? 'Gross' : norm(t) === 'overtime' ? 'Overtime' : c.heads[norm(t)].name; }).join(', ');
    optNum(rec, 'rate', 'Percent', 100); optNum(rec, 'fixedAmount', 'Fixed amount'); optNum(rec, 'ceiling', 'Wage ceiling');
    optNum(rec, 'minWage', 'Minimum wage'); optNum(rec, 'maxAmount', 'Highest amount');
    rec.ceilingMode = rec.ceilingMode || P.STAT_CEIL[0];
    rec.order = blank(rec.order) ? 100 : Number(rec.order);
    rec.confirmed = yes(rec.confirmed);
    if (rec.method !== P.STAT_METHOD[2] && !toks.length) { throw mkErr('Choose the heads the wage is taken from.', 'baseHeads'); }
    if (rec.confirmed) {
      if (blank(rec.confirmedBy)) { throw mkErr('Enter who confirmed this and when.', 'confirmedBy'); }
      if (rec.method === P.STAT_METHOD[0] && !(rec.rate > 0)) { throw mkErr('Enter the percent before confirming.', 'rate'); }
      if (rec.method === P.STAT_METHOD[2] && !(rec.fixedAmount > 0)) { throw mkErr('Enter the fixed amount before confirming.', 'fixedAmount'); }
      if (rec.method === P.STAT_METHOD[1] && !c2().slabs.some(function (s) { return norm(s.rule) === norm(rec.name); })) {
        throw mkErr('Add the slab rows (Statutory slabs) before confirming.', 'confirmed');
      }
    }
    if (c2().rules.some(function (r) { return (!old || r.id !== old.id) && norm(r.name) === norm(rec.name) && r.effectiveFrom === rec.effectiveFrom; })) {
      throw mkErr('This rule already has a row from this date. Edit that row instead.', 'effectiveFrom');
    }
    return rec;
  }
  function c2() { return P.sctx; }

  var ruleScreen = HR.crud.screen({
    store: 'stat_rules', title: 'Statutory rates', singular: 'statutory rate', fields: RULE_FIELDS, beforeSave: ruleSave,
    columns: [
      { key: 'name', label: 'Name' }, { key: 'side', label: 'Who pays' }, { key: 'method', label: 'Method' }, { key: 'baseHeads', label: 'Wage from' },
      { key: 'rate', label: 'Percent', type: 'number', align: 'right', render: function (r) { return blank(r.rate) ? '' : L.fmt(r.rate) + '%'; } },
      { key: 'ceiling', label: 'Ceiling', type: 'number', align: 'right', render: function (r) { return blank(r.ceiling) ? '' : P.money(r.ceiling); } },
      { key: 'effectiveFrom', label: 'From', type: 'date' }, { key: 'confirmed', label: 'Confirmed', type: 'bool' },
      { key: 'active', label: 'Status', type: 'active' }
    ],
    filters: [{ key: 'side', label: 'Who pays', options: P.STAT_SIDE }, { key: 'method', label: 'Method', options: P.STAT_METHOD }],
    searchFields: ['name', 'baseHeads'], defaultSort: { key: 'name', dir: 'asc' }, exportName: 'statutory_rates',
    afterSave: function () { P.statRefresh(); },
    labelOf: function (r) { return r.name + ' from ' + U.fmtDate(r.effectiveFrom); },
    note: 'No rate is pre-filled. Enter PF, ESIC, professional tax and any other deduction only after your CA / labour consultant confirms the rates, ' +
      'then tick Confirmed. A row that is not confirmed is ignored. The row with the latest date on or before the 1st of the month is used. ' +
      'Rates are applied to the EARNED amounts of the month, rounded as in Settings > Payroll. Changing a rate never changes an approved payslip.'
  });

  /* ---------- slabs ---------- */
  var SLAB_FIELDS = [
    { key: 'rule', label: 'Statutory rate (method: Slab table)', type: 'select', required: true, options: ruleNames },
    { key: 'effectiveFrom', label: 'Effective from', type: 'date', required: true, hint: 'The 1st of a month. Use the same date as the rate row.' },
    { key: 'wageFrom', label: 'Wage from (rupees)', type: 'number', required: true, min: 0,
      hint: 'This amount applies from this wage upwards, until the next slab starts. Add a row starting at 0 for the lowest wages.' },
    { key: 'amount', label: 'Amount per month (rupees)', type: 'number', required: true, min: 0 },
    { key: 'onlyMonth', label: 'Only in calendar month (1-12)', type: 'number', min: 1, max: 12,
      hint: 'Blank = every month. A month-specific row is used instead of the normal rows when it fits the wage.' },
    { key: 'note', label: 'Note', type: 'text', span: 2, maxLength: 200 }
  ];

  function slabSave(rec, isNew, old) {
    var rule;
    merge(rec, old);
    rule = c2().rules.filter(function (r) { return norm(r.name) === norm(rec.rule); })[0];
    if (!rule) { throw mkErr('Choose a rate from the list (Statutory rates).', 'rule'); }
    rec.rule = rule.name;
    first(rec);
    rec.wageFrom = Number(rec.wageFrom); rec.amount = Number(rec.amount);
    if (isNaN(rec.wageFrom) || rec.wageFrom < 0) { throw mkErr('Enter a wage of 0 or more.', 'wageFrom'); }
    if (isNaN(rec.amount) || rec.amount < 0) { throw mkErr('Enter an amount of 0 or more.', 'amount'); }
    rec.onlyMonth = blank(rec.onlyMonth) ? '' : Math.round(Number(rec.onlyMonth));
    if (c2().slabs.some(function (s) {
      return (!old || s.id !== old.id) && norm(s.rule) === norm(rec.rule) && s.effectiveFrom === rec.effectiveFrom &&
        Number(s.wageFrom) === rec.wageFrom && String(s.onlyMonth) === String(rec.onlyMonth);
    })) { throw mkErr('There is already a slab starting at this wage for this rate, date and month.', 'wageFrom'); }
    return rec;
  }

  var slabScreen = HR.crud.screen({
    store: 'stat_slabs', title: 'Statutory slabs', singular: 'slab', fields: SLAB_FIELDS, beforeSave: slabSave,
    columns: [
      { key: 'rule', label: 'Rate' }, { key: 'effectiveFrom', label: 'From', type: 'date' },
      { key: 'wageFrom', label: 'Wage from', type: 'money', align: 'right' }, { key: 'amount', label: 'Amount', type: 'money', align: 'right' },
      { key: 'onlyMonth', label: 'Only month' }, { key: 'active', label: 'Status', type: 'active' }
    ],
    filters: [{ key: 'rule', label: 'Rate', options: 'auto' }],
    searchFields: ['rule'], defaultSort: { key: 'wageFrom', dir: 'asc' }, exportName: 'statutory_slabs',
    afterSave: function () { P.statRefresh(); },
    labelOf: function (r) { return r.rule + ' from wage ' + r.wageFrom; },
    note: 'For rates whose method is "Slab table", such as professional tax. Nothing is pre-filled. ' +
      'Enter the amounts only after they are confirmed with the CA / labour consultant.'
  });

  /* ---------- exemptions ---------- */
  var EX_FIELDS = [
    { key: 'empCode', label: 'Employee ID', type: 'text', required: true, maxLength: 20, example: 'E001' },
    { key: 'rule', label: 'Statutory rate that does NOT apply', type: 'select', required: true, options: ruleNames },
    { key: 'reason', label: 'Reason', type: 'text', required: true, maxLength: 200, span: 2, hint: 'For example: not covered, opted out, or wage above the limit.' }
  ];

  function exSave(rec, isNew, old) {
    var emp;
    merge(rec, old);
    rec.empCode = up(rec.empCode);
    emp = P.checkEmp(rec.empCode);
    if (!c2().rules.some(function (r) { return norm(r.name) === norm(rec.rule); })) { throw mkErr('Choose a rate from the list.', 'rule'); }
    if (blank(rec.reason)) { throw mkErr('A reason is required.', 'reason'); }
    if (c2().exempt.some(function (x) { return (!old || x.id !== old.id) && up(x.empCode) === rec.empCode && norm(x.rule) === norm(rec.rule); })) {
      throw mkErr('This employee is already exempt from this rate.', 'rule');
    }
    rec.name = emp.name;
    return rec;
  }

  var exScreen = HR.crud.screen({
    store: 'stat_exempt', title: 'Statutory exemptions', singular: 'exemption', fields: EX_FIELDS, beforeSave: exSave,
    columns: [
      { key: 'empCode', label: 'ID' }, { key: 'name', label: 'Name' }, { key: 'rule', label: 'Rate not applied' },
      { key: 'reason', label: 'Reason' }, { key: 'active', label: 'Status', type: 'active' }
    ],
    filters: [{ key: 'rule', label: 'Rate', options: 'auto' }],
    searchFields: ['empCode', 'name', 'rule'], defaultSort: { key: 'empCode', dir: 'asc' }, exportName: 'statutory_exemptions',
    afterSave: function () { P.statRefresh(); },
    labelOf: function (r) { return r.empCode + ' not on ' + r.rule; },
    note: 'Every confirmed rate applies to every employee in payroll. List here the employees a rate does NOT apply to. ' +
      'Deactivate the row to start applying the rate again from the next calculation.'
  });

  P.s2 = P.s2 || {};
  P.s2.statrules = wrap(function () { return ruleScreen; }, 'Statutory rates');
  P.s2.statslabs = wrap(function () { return slabScreen; }, 'Statutory slabs');
  P.s2.statexempt = wrap(function () { return exScreen; }, 'Statutory exemptions');
})();
