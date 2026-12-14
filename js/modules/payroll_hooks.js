/* Phase 12 hooks into the Phase 11 payroll - Sangam HRMS.
   Load AFTER payroll.js. It replaces four functions of HR.pay so the Phase 11 screens pick up
   statutory deductions, incentives and the provisional warning without any change to those files:
   P.gather (loads the Phase 12 data), P.fromGather (month calculation), P.approve (optional block), P.slipNode (notices). */
(function () {
  'use strict';

  var U = HR.util, h = HR.h, A = HR.attendance, L = HR.leave, D = HR.data, P = HR.pay;
  var blank = A.blank, act = P.act, norm = P.norm, up = P.up, yes = P.yes;

  /* Lists kept ready for forms (sync checks inside beforeSave). */
  P.sctx = { rules: [], slabs: [], exempt: [], incent: [], banks: [] };

  P.statRefresh = function () {
    return Promise.all([D.all('stat_rules'), D.all('stat_slabs'), D.all('stat_exempt'), D.all('pay_incent'), D.all('pay_bank')])
      .then(function (r) {
        var c = P.sctx;
        c.rules = r[0].filter(act); c.slabs = r[1].filter(act); c.exempt = r[2].filter(act);
        c.incent = r[3].filter(act); c.banks = r[4].filter(act);
        return c;
      });
  };

  /* Unresolved attendance records of a payslip (numbers are saved on the slip from Phase 12 on). */
  P.unresolved = function (s) { return (Number(s.review) || 0) + (Number(s.noRecord) || 0); };

  /* ---------- gather: add rules, exemptions, awards and bank details ---------- */
  var baseGather = P.gather;
  P.gather = function (month) {
    return baseGather(month).then(function (g) {
      return Promise.all([D.all('stat_rules'), D.all('stat_slabs'), D.all('stat_exempt'), D.all('pay_incent'), D.all('pay_bank')])
        .then(function (r) {
          g.stat = P.statPick(r[0], r[1], month);
          r[2].filter(act).forEach(function (x) {
            var c = up(x.empCode);
            (g.stat.exempt[c] = g.stat.exempt[c] || {})[norm(x.rule)] = true;
          });
          g.incent = {};
          r[3].filter(function (x) { return act(x) && x.month === month; }).forEach(function (x) {
            var c = up(x.empCode); (g.incent[c] = g.incent[c] || []).push(x);
          });
          g.banks = {};
          r[4].filter(act).forEach(function (x) { g.banks[up(x.empCode)] = x; });
          return g;
        });
    });
  };

  /* ---------- month calculation (Phase 11 logic plus incentives and statutory) ---------- */
  P.fromGather = function (g) {
    var cfg = P.cfg(), basis = P.basis(g.month, cfg), slips = [], skipped = [];
    g.reg.rows.forEach(function (row) {
      var code = row.empCode, set = P.setFor(g, code), loans = [], late = g.late[code], s, inc;
      if (!set) { skipped.push({ empCode: code, name: row.name, reason: 'No salary structure in force for this month' }); return; }
      g.loans.forEach(function (ln) {
        if (up(ln.empCode) !== code || ln.status !== 'Open' || blank(ln.startMonth) || ln.startMonth > g.month) { return; }
        var out = Number(ln.amount) - (g.recov[ln.id] || 0), amt = Math.min(Number(ln.instalmentAmount) || 0, out);
        if (amt > 0.004) { loans.push({ id: ln.id, label: ln.kind + ' instalment (' + U.fmtDate(ln.givenOn) + ')', amount: amt }); }
      });
      inc = P.incentives(g, row);
      s = P.compute({ cfg: cfg, basis: basis, payable: row.payable, lines: set.lines, otHours: g.ot[code] || 0,
        adjustments: g.adjust[code] || [], loans: loans,
        late: cfg.lateOn && late && late.status === 'Approved' ? { amount: late.amount, days: late.days, marks: late.marks } : null,
        extra: { earnings: inc.earnings, statutory: function (r) { return P.statCalc(g.stat, code, r, cfg, g.month); } } });
      s.warnings = set.problems.concat(inc.warnings, s.warnings);
      if (set.mid) { s.warnings.unshift('Structure starts on ' + U.fmtDate(set.from) + ' (not the 1st); it is used for the whole month.'); }
      if (row.review) { s.warnings.push(row.review + ' attendance record(s) still need review.'); }
      if (row.noRecord) { s.warnings.push(row.noRecord + ' day(s) have no attendance record and are not paid.'); }
      s.month = g.month; s.empCode = code; s.name = row.name; s.department = row.department; s.structureFrom = set.from;
      s.review = Number(row.review) || 0; s.noRecord = Number(row.noRecord) || 0; s.live = true;
      s.days = { present: row.present, half: row.half, short: row.short, absent: row.absent, paidLeave: row.paidLeave,
        unpaidLeave: row.unpaidLeave, weeklyOff: row.weeklyOff, holiday: row.holiday };
      slips.push(s);
    });
    slips.sort(function (a, b) { return U.collator.compare(a.empCode, b.empCode); });
    return { month: g.month, approved: false, basis: basis, slips: slips, skipped: skipped,
      lateOpen: cfg.lateOn ? g.lateAll.filter(function (x) { return x.status === 'Proposed'; }).length : 0 };
  };

  /* ---------- approve: optional block while attendance records are unresolved ---------- */
  var baseApprove = P.approve;
  P.approve = function (month, note) {
    if (!yes(L.setting('pay.blockUnresolved', false))) { return baseApprove(month, note); }
    return P.calcMonth(month).then(function (res) {
      var bad = res.approved ? [] : res.slips.filter(function (s) { return P.unresolved(s) > 0; });
      if (bad.length) {
        throw new Error('Attendance records are unresolved for ' + bad.map(function (s) { return s.empCode; }).join(', ') +
          '. Resolve them first, or switch off this check in Settings > Payroll.');
      }
      return baseApprove(month, note);
    });
  };

  /* ---------- payslip: draft and provisional notices ---------- */
  var baseSlip = P.slipNode;
  P.slipNode = function (slip) {
    var node = baseSlip(slip), notes = [], un = P.unresolved(slip);
    if (slip.live && slip.status !== 'Approved') { notes.push('DRAFT: payroll for this month is not approved yet.'); }
    if (un > 0) { notes.push('PROVISIONAL: ' + un + ' attendance record(s) were unresolved when this payslip was worked out.'); }
    if (notes.length) {
      node.insertBefore(h('p', { text: notes.join(' '), style: { fontWeight: 'bold', color: '#b00020' } }), node.children[1] || null);
    }
    return node;
  };

  /* ---------- totals and reconciliation shared by the register and the bank sheet ---------- */
  P.sumSlips = function (slips) {
    var t = { count: slips.length, gross: 0, deductions: 0, net: 0, employer: 0 };
    slips.forEach(function (s) {
      t.gross += Number(s.gross) || 0; t.deductions += Number(s.deductions) || 0; t.net += Number(s.net) || 0;
      (s.employer || []).forEach(function (e) { t.employer += Number(e.amount) || 0; });
    });
    t.gross = P.r2(t.gross); t.deductions = P.r2(t.deductions); t.net = P.r2(t.net); t.employer = P.r2(t.employer);
    return t;
  };

  /* Month is final only when approved and no punch is unresolved. */
  P.provisional = function (res) {
    var why = [];
    if (!res.approved) { why.push('payroll is not approved'); }
    var un = res.slips.filter(function (s) { return P.unresolved(s) > 0; }).length;
    if (un) { why.push(un + ' payslip(s) have unresolved attendance records'); }
    return why;
  };
})();
