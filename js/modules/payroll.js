/* Payroll module: registers menu, stores and settings - Sangam HRMS (Phase 11).
   Must load after all other payroll_*.js files. */
(function () {
  'use strict';

  var L = HR.leave, P = HR.pay;
  var G = 'Payroll';

  function st(name, idx) { return { name: name, indexes: (idx || []).map(function (i) { return typeof i === 'string' ? { name: i } : i; }) }; }

  HR.registerModule({
    id: 'payroll', name: 'Payroll', menuGroup: 'Payroll', order: 580,
    stores: [
      st('pay_heads', ['name']), st('pay_structure', ['empCode', 'effectiveFrom']), st('pay_adjust', ['empCode', 'month']),
      st('pay_ot', ['empCode', 'month']), st('pay_loans', ['empCode']), st('pay_recoveries', ['loanId', 'month']),
      st('pay_late', ['empCode', 'month']), st('pay_runs', [{ name: 'month', unique: true }]), st('pay_slips', ['month', 'empCode'])
    ],
    settings: [
      { key: 'pay.daysBasis', label: 'Divide monthly pay by', group: G, type: 'select', options: P.BASIS, default: P.BASIS[0],
        hint: 'Payable days / this number = share of monthly pay earned. Never more than the full month.' },
      { key: 'pay.fixedDays', label: 'Fixed days (only if "Fixed days" is chosen)', group: G, type: 'number', default: '', min: 1, max: 31,
        hint: 'For example 26. Blank = calendar days.' },
      { key: 'pay.roundMode', label: 'Rounding of each pay line', group: G, type: 'select', options: P.ROUND, default: P.ROUND[0] },
      { key: 'pay.requireLock', label: 'Approve payroll only after the month is locked', group: G, type: 'checkbox', default: true },
      { key: 'pay.slipFooter', label: 'Payslip footer text', group: G, type: 'text', default: 'This is a computer generated payslip.', maxLength: 200 },

      { key: 'pay.otEnabled', label: 'Pay overtime', group: G, type: 'checkbox', default: false,
        hint: 'OFF until HR confirms the overtime policy.' },
      { key: 'pay.otMultiple', label: 'Overtime rate multiple', group: G, type: 'number', default: '', min: 0, max: 10, statutory: true,
        hint: 'For example 2 = double rate. Overtime is not paid while this is blank.' },
      { key: 'pay.otBaseHeads', label: 'Heads used for the overtime hourly rate (comma separated)', group: G, type: 'text', default: 'Basic', maxLength: 200 },
      { key: 'pay.otHoursPerDay', label: 'Hours per day for the overtime hourly rate', group: G, type: 'number', default: 8, min: 1, max: 24 },

      { key: 'pay.lateEnabled', label: 'Propose late-mark deductions', group: G, type: 'checkbox', default: false,
        hint: 'OFF until HR confirms the rule. Even when ON, nothing is deducted until you approve each proposal.' },
      { key: 'pay.lateExtraGrace', label: 'Extra grace for a late mark (minutes)', group: G, type: 'number', default: 0, min: 0, max: 240,
        hint: 'On top of the attendance grace already in Settings > Attendance.' },
      { key: 'pay.lateMarksPerUnit', label: 'Late marks that make one deduction (N)', group: G, type: 'number', default: 3, min: 1, max: 31 },
      { key: 'pay.lateDays', label: 'Days of pay deducted for each N late marks (X)', group: G, type: 'number', default: 1, min: 0, max: 5 }
    ],
    menu: [
      { screen: 'run', label: 'Payroll month', icon: '💰' },
      { screen: 'structure', label: 'Salary structure', icon: '🧾' },
      { screen: 'heads', label: 'Pay heads', icon: '🏷️' },
      { screen: 'adjust', label: 'Adjustments and arrears', icon: '✏️' },
      { screen: 'ot', label: 'Overtime hours', icon: '⏱️' },
      { screen: 'loans', label: 'Advances and loans', icon: '🏦' },
      { screen: 'late', label: 'Late-mark proposals', icon: '⏰' },
      { screen: 'check', label: 'Worked example', icon: '✅' }
    ],
    screens: P.screens,
    homeWidgets: [{
      title: 'Payroll',
      render: function (el) {
        return HR.data.all('pay_runs').then(function (rows) {
          var m = rows.filter(function (r) { return r.active !== false && r.status === 'Approved'; })
            .map(function (r) { return r.month; }).sort();
          el.textContent = m.length ? 'Latest approved payroll: ' + L.monthLabel(m[m.length - 1]) : 'No payroll approved yet.';
        });
      }
    }]
  });
})();
