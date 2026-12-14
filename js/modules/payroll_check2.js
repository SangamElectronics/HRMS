/* Worked example 2: statutory deductions and incentives, worked out by hand - Sangam HRMS (Phase 12).
   Uses its own EXAMPLE rates (made up, NOT real rates) and its own settings. It never reads or changes your data or Settings. */
(function () {
  'use strict';

  var h = HR.h, L = HR.leave, P = HR.pay;

  var CFG = { fixedBasis: false, fixedDays: 0, round: 'Nearest rupee', otOn: false, otMultiple: 0, otBase: ['basic'], otHours: 8,
    lateOn: false, lateGrace: 0, lateN: 3, lateDays: 1, footer: '' };
  var IC = { winner: 1000, runner: 600, perfect: 500, perfectOn: true, minPct: 80, minDays: 20, needMin: true, maxPL: 0, maxLate: 0 };
  var REG = { half: 0.5, short: 0, payOff: true };
  var MONTH = '2026-11', BASIS = 30;

  /* EXAMPLE rules. The numbers are invented so the example is easy to check by hand. */
  var RULES = [
    { name: 'Example fund (employee)', side: P.STAT_SIDE[0], method: P.STAT_METHOD[0], baseHeads: 'Basic', rate: 10, ceiling: 10000, ceilingMode: P.STAT_CEIL[0], confirmed: true, order: 10 },
    { name: 'Example fund (employer)', side: P.STAT_SIDE[1], method: P.STAT_METHOD[0], baseHeads: 'Basic', rate: 11, ceiling: 10000, ceilingMode: P.STAT_CEIL[0], confirmed: true, order: 11 },
    { name: 'Example insurance (employee)', side: P.STAT_SIDE[0], method: P.STAT_METHOD[0], baseHeads: 'Gross', rate: 2, ceiling: 20000, ceilingMode: P.STAT_CEIL[1], confirmed: true, order: 20 },
    { name: 'Example tax', side: P.STAT_SIDE[0], method: P.STAT_METHOD[1], baseHeads: 'Gross', confirmed: true, order: 30 }
  ];
  var SLABS = [{ wageFrom: 0, amount: 0, onlyMonth: '' }, { wageFrom: 12001, amount: 100, onlyMonth: '' }, { wageFrom: 18001, amount: 200, onlyMonth: '' }];

  function line(head, order, value) {
    return { head: head, kind: 'Earning', order: order, prorate: true, calc: 'Fixed amount', value: value, ofHead: '' };
  }

  var PEOPLE = [
    { code: 'S1', name: 'Anil (full attendance, below the ceiling)', lines: [line('Basic', 10, 8000), line('Allowance', 20, 2000)],
      row: { present: 24, half: 0, short: 0, paidLeave: 0, weeklyOff: 5, holiday: 1, absent: 0, unpaidLeave: 0 },
      expect: { gross: 10500, deductions: 1010, net: 9490, employer: 880 },
      how: 'Payable 30 of 30. Basic 8,000 + Allowance 2,000 = 10,000 + perfect attendance bonus 500 = 10,500. Fund 10% of Basic 8,000 = 800. ' +
        'Insurance 2% of gross 10,500 = 210 (gross is not above 20,000). Tax slab for 10,500 = 0. Deductions 1,010. Employer fund 11% of 8,000 = 880 (not in net pay).' },
    { code: 'S2', name: 'Bina (low attendance, runner-up not paid)', lines: [line('Basic', 10, 20000), line('Allowance', 20, 12000)],
      row: { present: 15, half: 0, short: 0, paidLeave: 0, weeklyOff: 5, holiday: 1, absent: 9, unpaidLeave: 0 },
      awards: [{ kind: 'Runner-up', amount: '' }],
      expect: { gross: 22400, deductions: 1200, net: 21200, employer: 1100 },
      how: 'Payable 21 of 30 = 0.7. Basic 14,000 + Allowance 8,400 = 22,400. Attendance 15 of 24 working days = 62.5%, below the minimum 80%, so the runner-up 600 is NOT paid and the salary is not reduced for it. ' +
        'Fund: Basic 14,000 is capped at 10,000, 10% = 1,000. Insurance: gross 22,400 is above 20,000, so it does not apply. Tax slab from 18,001 = 200. Deductions 1,200. Employer fund 1,100.' },
    { code: 'S3', name: 'Chirag (winner paid, loan)', lines: [line('Basic', 10, 14000), line('Allowance', 20, 4000)],
      row: { present: 22, half: 0, short: 0, paidLeave: 0, weeklyOff: 5, holiday: 1, absent: 2, unpaidLeave: 0 },
      awards: [{ kind: 'Winner', amount: '' }], loans: [{ id: 1, label: 'Advance instalment', amount: 1000 }],
      expect: { gross: 17800, deductions: 2456, net: 15344, employer: 1100 },
      how: 'Payable 28 of 30. Basic 13,067 + Allowance 3,733 = 16,800. Attendance 22 of 24 = 91.67%, so the winner incentive 1,000 is paid: gross 17,800. ' +
        'Fund: Basic 13,067 capped at 10,000 = 1,000. Insurance 2% of 17,800 = 356. Tax slab from 12,001 = 100. Advance 1,000. Deductions 2,456. Employer fund 1,100.' }
  ];

  function stat() {
    var rules = RULES.map(function (r) { return Object.assign({ effectiveFrom: '2026-01-01' }, r); });
    var slabs = SLABS.map(function (s) { return Object.assign({ rule: 'Example tax', effectiveFrom: '2026-01-01' }, s); });
    var st = P.statPick(rules, slabs, MONTH);
    return st;
  }

  P.exampleResults2 = function () {
    var st = stat();
    return PEOPLE.map(function (p) {
      var row = Object.assign({ empCode: p.code, review: 0, noRecord: 0 }, p.row);
      row.payable = P.payableFromCounts(row, REG);
      var g = { month: MONTH, incent: {}, reg: { byEmp: {} } };
      g.incent[p.code] = p.awards || [];
      var inc = P.incentives(g, row, { ic: IC, payOff: true, lateMarks: 0 });
      var s = P.compute({ cfg: CFG, basis: BASIS, payable: row.payable, lines: p.lines, loans: p.loans || [],
        extra: { earnings: inc.earnings, statutory: function (r) { return P.statCalc(st, p.code, r, CFG, MONTH); } } });
      var emp = (s.employer || []).reduce(function (t, e) { return t + e.amount; }, 0);
      s.month = MONTH; s.empCode = p.code; s.name = p.name; s.department = 'Example'; s.warnings = inc.warnings.concat(s.warnings);
      var ok = s.gross === p.expect.gross && s.deductions === p.expect.deductions && s.net === p.expect.net && emp === p.expect.employer;
      return { p: p, slip: s, employer: emp, ok: ok };
    });
  };

  function render(container) {
    container.innerHTML = '';
    var res = P.exampleResults2(), all = res.every(function (r) { return r.ok; });
    var rows = res.map(function (r) {
      var e = r.p.expect, s = r.slip;
      return h('tr', {}, [
        h('td', { text: r.p.name }), h('td', { text: P.money(e.gross) + ' / ' + P.money(s.gross) }),
        h('td', { text: P.money(e.deductions) + ' / ' + P.money(s.deductions) }), h('td', { text: P.money(e.net) + ' / ' + P.money(s.net) }),
        h('td', { text: P.money(e.employer) + ' / ' + P.money(r.employer) }), h('td', { text: r.ok ? 'MATCH' : 'DIFFERENT' })
      ]);
    });
    container.appendChild(h('div', {}, [
      h('p', { text: 'Statutory deductions and incentives for 3 employees (30-day month), worked out by hand. The rates here are MADE UP for the example. They are not real rates. ' +
        'Each cell shows expected / calculated. This screen uses its own settings and never changes your data.' }),
      h('p', { text: all ? 'All 3 employees MATCH.' : 'Some figures are DIFFERENT. Do not use payroll until this is fixed.', style: { fontWeight: 'bold' } }),
      h('p', { text: 'Example rules: fund 10% of Basic with wage capped at 10,000 (employer 11%); insurance 2% of gross, not applicable above 20,000 gross; ' +
        'tax slabs by gross: from 0 = 0, from 12,001 = 100, from 18,001 = 200. Incentives: winner 1,000, runner-up 600, perfect attendance 500, minimum attendance 80% and 20 days. ' +
        'A low score is never used to cut salary.' }),
      h('table', { class: 'tbl', style: { width: '100%' } }, [h('tr', {}, ['Employee', 'Gross', 'Deductions', 'Net pay', 'Employer cost', 'Result']
        .map(function (t) { return h('th', { text: t, style: { textAlign: 'left' } }); }))].concat(rows)),
      h('h3', { text: 'How each one is worked out' })
    ].concat(res.map(function (r) {
      return h('div', { style: { marginBottom: '12px' } }, [h('p', { text: r.p.name + ': ' + r.p.how }), P.slipNode(r.slip)]);
    }))));
  }

  P.s2 = P.s2 || {};
  P.s2.check2 = { title: 'Worked example 2', render: render };
})();
