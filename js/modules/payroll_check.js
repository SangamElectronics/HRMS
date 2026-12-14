/* Worked example: 3 employees worked out by hand, compared with the calculator - Sangam HRMS (Phase 11).
   Uses its own fixed example settings, so it does not read or change your data or your Settings. */
(function () {
  'use strict';

  var U = HR.util, h = HR.h, L = HR.leave, P = HR.pay;

  /* Example settings, written here on purpose. Month: 30 days (November 2026). */
  var CFG = { fixedBasis: false, fixedDays: 0, round: 'Nearest rupee', otOn: true, otMultiple: 2, otBase: ['basic'], otHours: 8,
    lateOn: true, lateGrace: 0, lateN: 3, lateDays: 1, footer: '' };
  var REG = { half: 0.5, short: 0, payOff: true };
  var BASIS = 30;

  function line(head, kind, order, prorate, calc, value, ofHead) {
    return { head: head, kind: kind, order: order, prorate: prorate, calc: calc, value: value, ofHead: ofHead || '' };
  }
  var FIX = 'Fixed amount', PCT = 'Percent of another head';
  function lines(basic, conv) {
    return [line('Basic', 'Earning', 10, true, FIX, basic), line('HRA', 'Earning', 20, true, PCT, 40, 'Basic'),
      line('Conveyance', 'Earning', 30, true, FIX, conv), line('Canteen', 'Deduction', 40, false, FIX, 300),
      line('Welfare fund', 'Deduction', 50, false, PCT, 1, 'Basic')];
  }

  /* Register counts for a 30-day month with 5 Sundays (weekly off) and 1 holiday. */
  var PEOPLE = [
    { code: 'E1', name: 'Ravi (full month, advance)', counts: { present: 24, half: 0, short: 0, paidLeave: 0, weeklyOff: 5, holiday: 1 },
      lines: lines(15000, 1600), loans: [{ id: 1, label: 'Advance instalment', amount: 2000 }],
      expect: { payable: 30, gross: 22600, deductions: 2450, net: 20150 },
      how: 'Basic 15,000 + HRA 40% 6,000 + Conveyance 1,600 = 22,600. Canteen 300 + Welfare 1% of Basic 150 + advance 2,000 = 2,450.' },
    { code: 'E2', name: 'Meena (part month, arrears, late marks)', counts: { present: 17, half: 3, short: 0, paidLeave: 1, weeklyOff: 5, holiday: 1 },
      lines: lines(12000, 1600), adjustments: [{ kind: 'Arrears', amount: 500, forPeriod: 'Oct 2026', reason: 'Example arrears' }],
      lateMarks: 7,
      expect: { payable: 25.5, gross: 16140, deductions: 1629, net: 14511 },
      how: 'Payable 17 + 3 x 0.5 + 1 + 5 + 1 = 25.5 of 30 = 0.85. Basic 10,200 + HRA 4,080 + Conveyance 1,360 = 15,640, + arrears 500 = 16,140. ' +
        'Canteen 300 + Welfare 102 + late (7 marks = 2 days x 18,400/30 = 1,227) = 1,629.' },
    { code: 'E3', name: 'Sunil (joined mid-month, overtime, loan)', counts: { present: 10, half: 0, short: 0, paidLeave: 0, weeklyOff: 2, holiday: 0 },
      lines: lines(9000, 1000), otHours: 10, adjustments: [{ kind: 'Other deduction', amount: 200, forPeriod: '', reason: 'Example tool recovery' }],
      loans: [{ id: 2, label: 'Loan instalment', amount: 1000 }],
      expect: { payable: 12, gross: 6190, deductions: 1536, net: 4654 },
      how: 'Payable 12 of 30 = 0.4. Basic 3,600 + HRA 1,440 + Conveyance 400 = 5,440. Overtime 10 h x (9,000/(30x8) = 37.5) x 2 = 750, gross 6,190. ' +
        'Canteen 300 + Welfare 36 + tool recovery 200 + loan 1,000 = 1,536.' }
  ];

  P.exampleResults = function () {
    return PEOPLE.map(function (p) {
      var payable = P.payableFromCounts(p.counts, REG), full = P.compute({ cfg: CFG, basis: BASIS, payable: BASIS, lines: p.lines }).fullGross;
      var late = null, prop;
      if (p.lateMarks) { prop = P.lateProposal(p.lateMarks, full, BASIS, CFG); late = { amount: prop.amount, days: prop.days, marks: p.lateMarks }; }
      var s = P.compute({ cfg: CFG, basis: BASIS, payable: payable, lines: p.lines, otHours: p.otHours || 0,
        adjustments: p.adjustments || [], late: late, loans: p.loans || [] });
      s.month = '2026-11'; s.empCode = p.code; s.name = p.name; s.department = 'Example';
      var ok = s.payable === p.expect.payable && s.gross === p.expect.gross && s.deductions === p.expect.deductions && s.net === p.expect.net;
      return { p: p, slip: s, ok: ok };
    });
  };

  function render(container) {
    container.innerHTML = '';
    var res = P.exampleResults(), all = res.every(function (r) { return r.ok; });
    var rows = res.map(function (r) {
      var e = r.p.expect, s = r.slip;
      return h('tr', {}, [
        h('td', { text: r.p.name }), h('td', { text: L.fmt(e.payable) + ' / ' + L.fmt(s.payable) }),
        h('td', { text: P.money(e.gross) + ' / ' + P.money(s.gross) }), h('td', { text: P.money(e.deductions) + ' / ' + P.money(s.deductions) }),
        h('td', { text: P.money(e.net) + ' / ' + P.money(s.net) }), h('td', { text: r.ok ? 'MATCH' : 'DIFFERENT' })
      ]);
    });
    container.appendChild(h('div', {}, [
      h('p', { text: 'Three employees were worked out by hand for a 30-day month (rounded to the rupee). This screen runs the real calculator on the same inputs ' +
        'and compares. Each cell shows expected / calculated. It uses its own example settings, so it never changes your data or Settings.' }),
      h('p', { text: all ? 'All 3 employees MATCH.' : 'Some figures are DIFFERENT. Do not use payroll until this is fixed.', style: { fontWeight: 'bold' } }),
      h('table', { class: 'tbl', style: { width: '100%' } }, [h('tr', {}, ['Employee', 'Payable days', 'Gross', 'Deductions', 'Net pay', 'Result']
        .map(function (t) { return h('th', { text: t, style: { textAlign: 'left' } }); }))].concat(rows)),
      h('h3', { text: 'How each one is worked out' })
    ].concat(res.map(function (r) {
      return h('div', { style: { marginBottom: '12px' } }, [h('p', { text: r.p.name + ': ' + r.p.how }), P.slipNode(r.slip)]);
    }))));
  }

  P.screens = P.screens || {};
  P.screens.check = { title: 'Worked example', render: render };
})();
