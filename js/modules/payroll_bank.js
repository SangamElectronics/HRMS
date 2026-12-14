/* Bank details and bank transfer sheet - Sangam HRMS (Phase 12). Needs payroll_hooks.js.
   Bank details are kept in their own list (pay_bank) so no Phase 2 file is touched. */
(function () {
  'use strict';

  var U = HR.util, h = HR.h, A = HR.attendance, L = HR.leave, R = HR.register, D = HR.data, P = HR.pay;
  var blank = A.blank, up = P.up, mkErr = P.mkErr;

  P.PAY_MODES = ['Bank transfer', 'Cash', 'Cheque'];

  function merge(rec, old) { var k; if (old) { for (k in old) { if (rec[k] === undefined) { rec[k] = old[k]; } } } }

  /* ---------- bank details ---------- */
  var FIELDS = [
    { key: 'empCode', label: 'Employee ID', type: 'text', required: true, maxLength: 20, example: 'E001' },
    { key: 'mode', label: 'How salary is paid', type: 'select', required: true, options: P.PAY_MODES, example: 'Bank transfer' },
    { key: 'holder', label: 'Account holder name', type: 'text', maxLength: 80, hint: 'Blank = the employee name.' },
    { key: 'bankName', label: 'Bank name', type: 'text', maxLength: 60, example: 'State Bank of India' },
    { key: 'account', label: 'Account number', type: 'text', maxLength: 25, example: '123456789012', hint: 'Digits only. Needed for Bank transfer.' },
    { key: 'ifsc', label: 'IFSC code', type: 'text', maxLength: 11, example: 'SBIN0001234', hint: '11 characters. Needed for Bank transfer.' },
    { key: 'note', label: 'Note', type: 'text', maxLength: 200, span: 2 }
  ];

  function save(rec, isNew, old) {
    var emp;
    merge(rec, old);
    rec.empCode = up(rec.empCode);
    emp = P.checkEmp(rec.empCode);
    rec.mode = rec.mode || P.PAY_MODES[0];
    rec.account = String(rec.account || '').replace(/\s+/g, '');
    rec.ifsc = String(rec.ifsc || '').replace(/\s+/g, '').toUpperCase();
    rec.bankName = String(rec.bankName || '').trim();
    if (rec.mode === P.PAY_MODES[0]) {
      if (!rec.bankName) { throw mkErr('Enter the bank name.', 'bankName'); }
      if (!/^\d{5,25}$/.test(rec.account)) { throw mkErr('Account number must be 5 to 25 digits.', 'account'); }
      if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(rec.ifsc)) { throw mkErr('IFSC must be 11 characters: 4 letters, 0, then 6 letters or digits.', 'ifsc'); }
    }
    if (P.sctx.banks.some(function (b) { return (!old || b.id !== old.id) && up(b.empCode) === rec.empCode; })) {
      throw mkErr('This employee already has bank details. Edit that row instead.', 'empCode');
    }
    if (rec.account && P.sctx.banks.some(function (b) { return (!old || b.id !== old.id) && b.account === rec.account && b.ifsc === rec.ifsc; })) {
      throw mkErr('Another employee already uses this account number and IFSC. Check it.', 'account');
    }
    rec.name = emp.name;
    return rec;
  }

  var bankScreen = HR.crud.screen({
    store: 'pay_bank', title: 'Bank details', singular: 'bank detail', fields: FIELDS, beforeSave: save,
    columns: [
      { key: 'empCode', label: 'ID' }, { key: 'name', label: 'Name' }, { key: 'mode', label: 'Paid by' }, { key: 'bankName', label: 'Bank' },
      { key: 'account', label: 'Account number' }, { key: 'ifsc', label: 'IFSC' }, { key: 'active', label: 'Status', type: 'active' }
    ],
    filters: [{ key: 'mode', label: 'Paid by', options: P.PAY_MODES }],
    searchFields: ['empCode', 'name', 'bankName', 'account'], defaultSort: { key: 'empCode', dir: 'asc' }, exportName: 'bank_details',
    afterSave: function () { P.statRefresh(); },
    labelOf: function (r) { return r.empCode + ' ' + r.mode; },
    note: 'One row per employee. Excel import is available. Account numbers are checked for format only, not with the bank. ' +
      'Employees paid by Cash or Cheque, or with no row here, are listed apart from the bank file.'
  });

  P.s2 = P.s2 || {};
  P.s2.bankdetails = { title: 'Bank details', render: function (container) {
    P.refresh().then(P.statRefresh).then(function () { bankScreen.render(container); })
      .catch(function (e) { HR.ui.toast('Could not open: ' + e.message, 'err'); });
  } };

  /* ---------- transfer sheet model ---------- */
  /* Every payslip lands in exactly one group: transfer (bank file), other (cash or cheque), or held (no bank details, or nothing to pay). */
  P.bankModel = function (slips, banks, month) {
    var narr = String(L.setting('pay.bankNarration', 'Salary {month}') || '').replace('{month}', L.monthLabel(month));
    var rows = slips.map(function (s) {
      var b = banks[up(s.empCode)], net = P.r2(s.net), group, issue = '';
      if (net <= 0) { group = 'held'; issue = 'Net pay is zero or below. Nothing to pay.'; }
      else if (!b) { group = 'held'; issue = 'No bank details.'; }
      else if (b.mode !== P.PAY_MODES[0]) { group = 'other'; issue = 'Paid by ' + b.mode + '.'; }
      else { group = 'transfer'; }
      return { empCode: s.empCode, name: s.name, department: s.department || '', holder: b && b.holder ? b.holder : s.name,
        bankName: b ? b.bankName : '', account: b ? b.account : '', ifsc: b ? b.ifsc : '', mode: b ? b.mode : '',
        net: net, group: group, issue: issue, narration: narr };
    });
    function total(g) { return P.r2(rows.filter(function (r) { return r.group === g; }).reduce(function (t, r) { return t + r.net; }, 0)); }
    var t = { transfer: total('transfer'), other: total('other'), held: total('held') };
    t.all = P.r2(t.transfer + t.other + t.held);
    return { rows: rows, totals: t, count: { transfer: rows.filter(function (r) { return r.group === 'transfer'; }).length } };
  };

  var GROUPS = { transfer: 'Bank file', other: 'Cash or cheque', held: 'Not paid now' };

  function render(container) {
    container.innerHTML = '';
    var holder = h('div', {}, []), mon = R.monthBox();

    function show() {
      if (!R.validMonth(mon.value)) { return; }
      var month = mon.value;
      holder.innerHTML = 'Working out…';
      P.refresh().then(P.statRefresh).then(function () { return P.calcMonth(month); }).then(function (res) {
        var m = P.bankModel(res.slips, (function () { var o = {}; P.sctx.banks.forEach(function (b) { o[up(b.empCode)] = b; }); return o; })(), month);
        var why = P.provisional(res), tot = P.sumSlips(res.slips), final = !why.length, box = h('div', {}, []), bar = [];
        holder.innerHTML = '';
        holder.appendChild(h('p', { style: { fontWeight: 'bold', color: final ? '#1b5e20' : '#b00020' },
          text: final ? 'FINAL: payroll is approved and attendance is resolved.' : 'PROVISIONAL, do not send to the bank: ' + why.join('; ') + '.' }));
        holder.appendChild(h('p', { text: 'Bank file: ' + m.count.transfer + ' employee(s), ' + P.money(m.totals.transfer) + '. Cash or cheque: ' + P.money(m.totals.other) +
          '. Not paid now: ' + P.money(m.totals.held) + '. All three together ' + P.money(m.totals.all) + ' vs payroll net pay ' + P.money(tot.net) + ': ' +
          (Math.abs(m.totals.all - tot.net) < 0.005 ? 'MATCH.' : 'DIFFERENT, do not use.') }));
        bar.push(h('button', { class: 'btn', text: 'Print bank sheet', onClick: function () { printSheet(m, month, final); } }));
        holder.appendChild(h('p', {}, bar));
        holder.appendChild(box);
        HR.table.create({
          container: box, title: 'Bank transfer ' + L.monthLabel(month), rows: m.rows, statusFilter: false, pageSize: 50,
          exportName: 'bank_transfer_' + month + (final ? '' : '_PROVISIONAL'), printOrientation: 'landscape',
          searchFields: ['empCode', 'name', 'bankName'], defaultSort: { key: 'empCode', dir: 'asc' },
          filters: [{ key: 'group', label: 'Group', options: ['Bank file', 'Cash or cheque', 'Not paid now'], match: function (r, v) { return GROUPS[r.group] === v; } }],
          columns: [
            { key: 'empCode', label: 'ID' }, { key: 'name', label: 'Name' }, { key: 'holder', label: 'Account holder' }, { key: 'bankName', label: 'Bank' },
            { key: 'account', label: 'Account number' }, { key: 'ifsc', label: 'IFSC' }, { key: 'net', label: 'Amount', type: 'money', align: 'right' },
            { key: 'narration', label: 'Narration' },
            { key: 'group', label: 'Group', value: function (r) { return GROUPS[r.group]; }, render: function (r) { return GROUPS[r.group]; } },
            { key: 'issue', label: 'Note' }
          ]
        });
      }).catch(function (e) { holder.innerHTML = ''; HR.ui.toast('Could not work out: ' + e.message, 'err'); });
    }

    container.appendChild(h('div', {}, [
      h('p', { text: 'The bank transfer sheet for a payroll month, from the payslips. It is FINAL only when payroll is approved and no attendance record is unresolved. ' +
        'Use Export to Excel on the table for the file to send to the bank, after checking it against your bank\'s format.' }),
      h('p', {}, ['Month ', mon, ' ', h('button', { class: 'btn', text: 'Show', onClick: show })]),
      holder
    ]));
  }

  function printSheet(m, month, final) {
    var rows = m.rows.filter(function (r) { return r.group === 'transfer'; });
    rows.push({ empCode: '', name: 'TOTAL (bank file)', holder: '', bankName: '', account: '', ifsc: '', net: m.totals.transfer, narration: '' });
    HR.print.table({
      title: 'Bank transfer ' + L.monthLabel(month) + (final ? '' : ' - PROVISIONAL'), orientation: 'landscape',
      subtitle: final ? 'Approved payroll' : 'Do not send to the bank. Payroll is not final.',
      columns: [
        { label: 'ID', text: function (r) { return r.empCode; } }, { label: 'Name', text: function (r) { return r.name; } },
        { label: 'Account holder', text: function (r) { return r.holder; } }, { label: 'Bank', text: function (r) { return r.bankName; } },
        { label: 'Account number', text: function (r) { return r.account; } }, { label: 'IFSC', text: function (r) { return r.ifsc; } },
        { label: 'Amount', align: 'right', text: function (r) { return P.money(r.net); } }, { label: 'Narration', text: function (r) { return r.narration; } }
      ], rows: rows
    });
  }

  P.s2.bank = { title: 'Bank transfer sheet', render: render };
})();
