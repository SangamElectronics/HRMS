/* Salary and statutory module: registers menu, stores and settings - Sangam HRMS (Phase 12).
   Must load after all other payroll files and after payroll.js. */
(function () {
  'use strict';

  var P = HR.pay;
  var G = 'Payroll';

  function st(name, idx) { return { name: name, indexes: (idx || []).map(function (i) { return typeof i === 'string' ? { name: i } : i; }) }; }

  HR.registerModule({
    id: 'salary', name: 'Salary and statutory', menuGroup: 'Salary and statutory', order: 581,
    stores: [
      st('stat_rules', ['name', 'effectiveFrom']), st('stat_slabs', ['rule']), st('stat_exempt', ['empCode']),
      st('pay_incent', ['empCode', 'month']), st('pay_bank', ['empCode'])
    ],
    settings: [
      { key: 'pay.blockUnresolved', label: 'Do not approve payroll while attendance records are unresolved', group: G, type: 'checkbox', default: false,
        hint: 'OFF = payslips and sheets are only marked PROVISIONAL. ON = approval is refused until every record is resolved.' },
      { key: 'pay.bankNarration', label: 'Bank sheet narration ({month} = month name)', group: G, type: 'text', default: 'Salary {month}', maxLength: 60 },

      { key: 'inc.winnerAmount', label: 'Incentive: winner (rupees)', group: G, type: 'money', default: '', min: 0,
        hint: 'Blank = no amount, so a winner award with no amount of its own pays nothing.' },
      { key: 'inc.runnerAmount', label: 'Incentive: runner-up (rupees)', group: G, type: 'money', default: '', min: 0 },
      { key: 'inc.perfectOn', label: 'Pay perfect attendance bonus', group: G, type: 'checkbox', default: false,
        hint: 'OFF until HR confirms the rule. Perfect = no absent, unpaid leave, half day or short-hours day, and the limits below.' },
      { key: 'inc.perfectAmount', label: 'Perfect attendance bonus (rupees)', group: G, type: 'money', default: '', min: 0 },
      { key: 'inc.perfectMaxPaidLeave', label: 'Perfect attendance: paid leave days allowed', group: G, type: 'number', default: 0, min: 0, max: 31 },
      { key: 'inc.perfectMaxLate', label: 'Perfect attendance: late marks allowed', group: G, type: 'number', default: 0, min: 0, max: 31,
        hint: 'A late mark uses the grace in Settings > Payroll (late-mark rule), even when that rule is OFF.' },
      { key: 'inc.minAttPct', label: 'Minimum attendance % for winner and runner-up', group: G, type: 'number', default: '', min: 0, max: 100,
        hint: 'Days attended / working days (month days less weekly offs and holidays). Blank = not checked.' },
      { key: 'inc.minDays', label: 'Minimum days attended for winner and runner-up', group: G, type: 'number', default: '', min: 0, max: 31,
        hint: 'Blank = not checked.' },
      { key: 'inc.awardsNeedMin', label: 'Winner and runner-up must meet the minimum', group: G, type: 'checkbox', default: true,
        hint: 'If ticked, an award that fails the minimum is not paid and the payslip warns. Salary is never reduced.' }
    ],
    menu: [
      { screen: 'register', label: 'Salary register', icon: '📒' },
      { screen: 'bank', label: 'Bank transfer sheet', icon: '💳' },
      { screen: 'bankdetails', label: 'Bank details', icon: '🏛️' },
      { screen: 'statrules', label: 'Statutory rates', icon: '📐' },
      { screen: 'statslabs', label: 'Statutory slabs', icon: '📊' },
      { screen: 'statexempt', label: 'Statutory exemptions', icon: '🚫' },
      { screen: 'awards', label: 'Incentive awards', icon: '🏆' },
      { screen: 'inccheck', label: 'Incentive check', icon: '🔎' },
      { screen: 'check2', label: 'Worked example 2', icon: '✅' }
    ],
    screens: P.s2
  });
})();
