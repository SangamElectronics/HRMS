/* Payroll month screen: calculate, review, approve, reopen - Sangam HRMS (Phase 11). Needs payroll_slip.js. */
(function () {
  'use strict';

  var U = HR.util, h = HR.h, A = HR.attendance, L = HR.leave, R = HR.register, P = HR.pay;
  var blank = A.blank;

  function sum(list, key) { return list.reduce(function (t, s) { return t + (Number(s[key]) || 0); }, 0); }
  function moneyCol(key, label) {
    return { key: key, label: label, type: 'money', align: 'right', value: function (s) { return s[key]; },
      render: function (s) { return P.money(s[key]); } };
  }

  function render(container) {
    container.innerHTML = '';
    var holder = h('div', {}, []), mon = R.monthBox(), current = null;

    function approve(month) {
      L.lockedMonths().then(function (locked) {
        var cfg = P.cfg(), msg;
        if (cfg.requireLock && !locked[month]) {
          HR.ui.alert('Lock the month first', 'Attendance and leave for ' + L.monthLabel(month) +
            ' must be locked before payroll is approved (Monthly reports > Month lock). You can change this in Settings > Payroll.');
          return;
        }
        var bad = current.slips.filter(function (s) { return s.net < 0; });
        if (bad.length) { HR.ui.alert('Net pay below zero', bad.map(function (s) { return s.empCode + ' ' + s.name; }).join(', ') + '. Fix these first.'); return; }
        msg = current.slips.length + ' payslip(s), total net pay ' + P.money(sum(current.slips, 'net')) + '. ' +
          'After approval the payslips are frozen and loan instalments are posted.';
        if (current.skipped.length) { msg += ' ' + current.skipped.length + ' employee(s) have no salary structure and are NOT in this payroll.'; }
        if (current.lateOpen) { msg += ' ' + current.lateOpen + ' late-mark proposal(s) are undecided and are NOT included.'; }
        var warned = current.slips.filter(function (s) { return s.warnings.length; }).length;
        if (warned) { msg += ' ' + warned + ' payslip(s) still show warnings.'; }
        return HR.ui.confirm({ title: 'Approve payroll ' + L.monthLabel(month), message: msg, confirmLabel: 'Approve payroll' })
          .then(function (r) {
            if (!r || !r.ok) { return; }
            return P.approve(month, '').then(function () { HR.ui.toast('Payroll approved.'); show(); });
          });
      }).catch(function (e) { HR.ui.toast('Not approved: ' + e.message, 'err'); });
    }

    function reopen(month) {
      HR.ui.confirm({
        title: 'Reopen payroll ' + L.monthLabel(month),
        message: 'The frozen payslips and loan recoveries of this month are switched off (kept in the audit log) and the month is worked out again from live data.',
        confirmLabel: 'Reopen', danger: true, askReason: true
      }).then(function (r) {
        if (!r || !r.ok) { return; }
        if (blank(r.reason)) { HR.ui.toast('Please enter a reason.', 'err'); return; }
        return P.reopen(month, r.reason).then(function () { HR.ui.toast('Payroll reopened.'); show(); });
      }).catch(function (e) { HR.ui.toast('Not reopened: ' + e.message, 'err'); });
    }

    function show() {
      if (!R.validMonth(mon.value)) { return; }
      var month = mon.value;
      holder.innerHTML = 'Calculating…';
      P.refresh().then(function () { return P.calcMonth(month); }).then(function (res) {
        current = res;
        var slips = res.slips, bar = [], box = h('div', {}, []), warned = slips.filter(function (s) { return s.warnings.length; }).length;
        holder.innerHTML = '';
        holder.appendChild(h('p', { text: 'Month ' + L.monthLabel(month) + ': ' + (res.approved ? 'APPROVED on ' + U.fmtDate(res.run.approvedOn) + ' (frozen).' : 'DRAFT, not approved.') +
          ' ' + slips.length + ' payslip(s), gross ' + P.money(sum(slips, 'gross')) + ', deductions ' + P.money(sum(slips, 'deductions')) +
          ', net ' + P.money(sum(slips, 'net')) + '. Days basis: ' + res.basis + '.' }));
        if (!res.approved && warned) { holder.appendChild(h('p', { text: warned + ' payslip(s) have warnings. Open View to read them.' })); }
        if (res.lateOpen) { holder.appendChild(h('p', { text: res.lateOpen + ' late-mark proposal(s) are undecided and are not included (Payroll > Late-mark proposals).' })); }
        if (res.skipped.length) {
          holder.appendChild(h('p', { text: 'Not in this payroll (no salary structure): ' + res.skipped.map(function (s) { return s.empCode + ' ' + s.name; }).join(', ') + '.' }));
        }
        if (res.approved) { bar.push(h('button', { class: 'btn', text: 'Reopen payroll', onClick: function () { reopen(month); } })); }
        else if (slips.length) { bar.push(h('button', { class: 'btn', text: 'Approve payroll', onClick: function () { approve(month); } })); }
        if (slips.length) { bar.push(h('button', { class: 'btn', text: 'Print all payslips', onClick: function () { P.printSlips(slips, month); } })); }
        holder.appendChild(h('p', {}, bar));
        holder.appendChild(box);
        HR.table.create({
          container: box, title: 'Payroll ' + L.monthLabel(month), rows: slips, statusFilter: false, pageSize: 50,
          exportName: 'payroll_' + month, printOrientation: 'landscape', searchFields: ['empCode', 'name', 'department'],
          defaultSort: { key: 'empCode', dir: 'asc' }, filters: [{ key: 'department', label: 'Department', options: 'auto' }],
          columns: [
            { key: 'empCode', label: 'ID' }, { key: 'name', label: 'Name' }, { key: 'department', label: 'Dept' },
            { key: 'payable', label: 'Payable days', type: 'number', align: 'right', render: function (s) { return L.fmt(s.payable); } },
            moneyCol('gross', 'Gross'), moneyCol('deductions', 'Deductions'), moneyCol('net', 'Net pay'),
            { key: 'warn', label: 'Warnings', type: 'number', align: 'right', value: function (s) { return s.warnings.length; },
              render: function (s) { return s.warnings.length ? String(s.warnings.length) : ''; } }
          ],
          actions: [
            { label: 'View', onClick: function (s) { P.viewSlip(s); } },
            { label: 'Print', onClick: function (s) { P.printSlips([s], month); } }
          ]
        });
      }).catch(function (e) { holder.innerHTML = ''; HR.ui.toast('Could not calculate: ' + e.message, 'err'); });
    }

    container.appendChild(h('div', {}, [
      h('p', { text: 'Works out pay for every employee from the Monthly register (payable days), salary structure, overtime, adjustments, approved late-mark deductions and loan instalments. ' +
        'Review the figures, then approve to freeze the payslips. Nothing is paid or fined automatically.' }),
      h('p', {}, ['Month ', mon, ' ', h('button', { class: 'btn', text: 'Calculate', onClick: show })]),
      holder
    ]));
  }

  P.screens = P.screens || {};
  P.screens.run = { title: 'Payroll month', render: render };
})();
