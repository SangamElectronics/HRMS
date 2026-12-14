/* Payroll rules and calculation (no screens) - Sangam HRMS (Phase 11).
   Load after rewards.js. Needs the attendance, leave and register files. Nothing here reads the database. */
(function () {
  'use strict';

  var U = HR.util, A = HR.attendance, L = HR.leave;
  var blank = A.blank;
  var P = HR.pay = {};

  P.KINDS = ['Earning', 'Deduction'];
  P.CALCS = ['Fixed amount', 'Percent of another head'];
  P.ADJUST = ['Arrears', 'Other earning', 'Other deduction'];
  P.LOAN_KINDS = ['Advance', 'Loan'];
  P.LOAN_STATUS = ['Open', 'On hold', 'Closed'];
  P.LATE_STATUS = ['Proposed', 'Approved', 'Rejected'];
  P.BASIS = ['Calendar days in the month', 'Fixed days'];
  P.ROUND = ['Nearest rupee', 'Two decimals'];

  function num(v, fb) { return L.num(v, fb); }
  function yes(v) { return L.yes(v); }
  function norm(v) { return String(v === undefined || v === null ? '' : v).trim().toLowerCase(); }
  function act(r) { return r.active !== false; }
  P.norm = norm; P.act = act; P.yes = yes; P.num = num;
  P.up = function (v) { return String(v || '').trim().toUpperCase(); };
  P.money = function (n) { return U.fmtMoney(Number(n) || 0); };

  /* ---------- settings in one object ---------- */
  P.cfg = function () {
    var S = L.setting;
    return {
      fixedBasis: S('pay.daysBasis', P.BASIS[0]) === P.BASIS[1],
      fixedDays: num(S('pay.fixedDays', ''), 0),
      round: S('pay.roundMode', P.ROUND[0]),
      requireLock: yes(S('pay.requireLock', true)),
      otOn: yes(S('pay.otEnabled', false)),
      otMultiple: num(S('pay.otMultiple', ''), 0),
      otBase: String(S('pay.otBaseHeads', 'Basic')).split(',').map(norm).filter(Boolean),
      otHours: num(S('pay.otHoursPerDay', 8), 8),
      lateOn: yes(S('pay.lateEnabled', false)),
      lateGrace: num(S('pay.lateExtraGrace', 0), 0),
      lateN: num(S('pay.lateMarksPerUnit', 3), 3),
      lateDays: num(S('pay.lateDays', 1), 1),
      footer: S('pay.slipFooter', '')
    };
  };

  /* Half-up rounding, as the setting says. */
  P.round = function (n, cfg) {
    var x = Math.abs(Number(n) || 0);
    if (x === 0) { return 0; }
    var r = cfg && cfg.round === P.ROUND[1] ? Math.round(x * 100 + 1e-7) / 100 : Math.round(x + 1e-9);
    return Number(n) < 0 ? -r : r;
  };

  /* Days that salary is divided by. */
  P.basis = function (month, cfg) {
    var cal = L.monthDays(month).length;
    return cfg.fixedBasis && cfg.fixedDays > 0 ? cfg.fixedDays : cal;
  };

  /* Same formula as the Monthly register "Payable days". Used by the worked example only; real runs use the register. */
  P.payableFromCounts = function (row, o) {
    return L.round2(row.present + row.half * o.half + row.short * o.short + row.paidLeave +
      (o.payOff ? row.weeklyOff + row.holiday : 0));
  };

  /* ---------- salary structure: which lines apply in a month ---------- */
  /* rows = active structure rows of ONE employee. A structure starts on its effective date and runs until the next one.
     The structure in force on the 1st of the month is used for the whole month. */
  P.pickSet = function (rows, month) {
    var first = month + '-01', last = L.monthEnd(month), sets = {}, best = null, early = null;
    rows.forEach(function (r) {
      if (!r.effectiveFrom) { return; }
      (sets[r.effectiveFrom] = sets[r.effectiveFrom] || []).push(r);
    });
    Object.keys(sets).sort().forEach(function (d) {
      if (d <= first) { best = d; } else if (d <= last && early === null) { early = d; }
    });
    var use = best !== null ? best : early;
    return use === null ? null : { from: use, rows: sets[use], mid: best === null };
  };

  /* heads = map of lower-case head name -> head record. Returns {lines, problems}. */
  P.buildLines = function (rows, heads) {
    var by = {}, problems = [];
    rows.slice().sort(function (a, b) { return (a.id || 0) - (b.id || 0); }).forEach(function (r) {
      var hd = heads[norm(r.head)];
      if (!hd || !act(hd)) { problems.push('Head "' + r.head + '" is missing or inactive in Pay heads; line skipped.'); return; }
      if (by[norm(r.head)]) { problems.push('Head "' + r.head + '" appears twice; the later line is used.'); }
      by[norm(r.head)] = { head: hd.name, kind: hd.kind, order: num(hd.order, 100), prorate: yes(hd.prorate),
        calc: r.calc || P.CALCS[0], value: num(r.value, 0), ofHead: r.ofHead || '' };
    });
    return { lines: Object.keys(by).map(function (k) { return by[k]; }), problems: problems };
  };

  /* ---------- late marks ---------- */
  /* Days that count as a late mark: late beyond the attendance grace PLUS the extra grace in Settings.
     Days where HR set the status by hand are skipped, as in the register. */
  P.countLate = function (cells, cfg) {
    var n = 0;
    (cells || []).forEach(function (c) {
      var r = c.rec;
      if (r && !r.statusOverride && Number(r.lateMin) > cfg.lateGrace) { n++; }
    });
    return n;
  };

  /* N late marks = X day. Whole groups only. Pay for one day = full monthly earnings / divisor days. */
  P.lateProposal = function (marks, fullGross, basis, cfg) {
    var n = cfg.lateN > 0 ? cfg.lateN : 0;
    var days = n ? Math.floor(marks / n) * cfg.lateDays : 0;
    var perDay = basis > 0 ? fullGross / basis : 0;
    return { days: days, perDay: perDay, amount: P.round(perDay * days, cfg) };
  };

  /* ---------- the calculation for ONE employee ----------
     inp: {cfg, basis, payable, lines, otHours, adjustments:[{kind, amount, reason, forPeriod}],
           late:{amount, days, marks}|null, loans:[{id, label, amount}]}
     Returns {payable, basis, ratio, items:[{section, label, amount, note}], gross, deductions, net, fullGross, warnings, loanPosts} */
  P.compute = function (inp) {
    var cfg = inp.cfg, warn = [], basis = Number(inp.basis) || 0, payable = Number(inp.payable) || 0;
    var ratio = basis > 0 ? Math.min(1, Math.max(0, payable) / basis) : 0;
    var lines = (inp.lines || []).slice().sort(function (a, b) { return (a.order - b.order) || U.collator.compare(a.head, b.head); });
    var got = {}, todo = lines.slice(), moved = true, pass = 0;

    /* Fixed lines first; a percent line waits until its base head is worked out. */
    while (todo.length && moved && pass++ < 20) {
      moved = false;
      todo = todo.filter(function (l) {
        var full, earned;
        if (l.calc === P.CALCS[1]) {
          var b = got[norm(l.ofHead)];
          if (!b) { return true; }
          full = P.round(b.full * l.value / 100, cfg);
          earned = P.round(b.earned * l.value / 100, cfg);
        } else {
          full = P.round(l.value, cfg);
          earned = l.prorate ? P.round(l.value * ratio, cfg) : full;
        }
        got[norm(l.head)] = { full: full, earned: earned };
        moved = true;
        return false;
      });
    }
    todo.forEach(function (l) {
      warn.push(l.head + ': base head "' + l.ofHead + '" is not in this structure, so the amount is 0.');
    });

    var items = [], gross = 0, ded = 0, fullGross = 0, baseFull = 0;
    lines.forEach(function (l) {
      var g = got[norm(l.head)];
      if (!g) { return; }
      var note = l.calc === P.CALCS[1] ? L.fmt(l.value) + '% of ' + l.ofHead
        : (l.prorate && ratio < 1 ? 'Monthly ' + L.fmt(g.full) : '');
      if (l.kind === P.KINDS[0]) {
        gross += g.earned; fullGross += g.full;
        if (cfg.otBase.indexOf(norm(l.head)) >= 0) { baseFull += g.full; }
      } else { ded += g.earned; }
      items.push({ section: l.kind, label: l.head, amount: g.earned, note: note });
    });

    /* Overtime: off unless Settings turns it on and a multiple is entered. */
    var hours = Number(inp.otHours) || 0;
    if (hours > 0) {
      if (!cfg.otOn) { warn.push('Overtime hours were entered but overtime is OFF in Settings, so it is not paid.'); }
      else if (!(cfg.otMultiple > 0)) { warn.push('Overtime multiple is blank in Settings, so overtime is not paid.'); }
      else if (!(baseFull > 0) || !(basis > 0) || !(cfg.otHours > 0)) { warn.push('Overtime rate cannot be worked out (check overtime base heads and hours per day in Settings).'); }
      else {
        var rate = baseFull / (basis * cfg.otHours), ot = P.round(hours * rate * cfg.otMultiple, cfg);
        gross += ot;
        items.push({ section: P.KINDS[0], label: 'Overtime', amount: ot,
          note: L.fmt(hours) + ' h x ' + (Math.round(rate * 100) / 100) + ' x ' + L.fmt(cfg.otMultiple) });
      }
    }

    /* Manual adjustments (arrears, other earnings, other deductions). Each has a reason. */
    (inp.adjustments || []).forEach(function (a) {
      var amt = P.round(a.amount, cfg), label = a.kind + (blank(a.forPeriod) ? '' : ' (' + a.forPeriod + ')');
      if (!(amt > 0)) { return; }
      if (a.kind === P.ADJUST[2]) { ded += amt; items.push({ section: P.KINDS[1], label: label, amount: amt, note: a.reason || '' }); }
      else { gross += amt; items.push({ section: P.KINDS[0], label: label, amount: amt, note: a.reason || '' }); }
    });

    /* Late-mark deduction: only an APPROVED proposal is ever passed in. */
    if (inp.late && Number(inp.late.amount) > 0) {
      var la = P.round(inp.late.amount, cfg);
      ded += la;
      items.push({ section: P.KINDS[1], label: 'Late marks', amount: la,
        note: (inp.late.marks || 0) + ' late marks = ' + L.fmt(inp.late.days) + ' day(s)' });
    }

    /* Advance and loan instalments come last and never push net pay below zero. */
    var room = gross - ded, posts = [];
    (inp.loans || []).forEach(function (ln) {
      var want = P.round(ln.amount, cfg), give = Math.min(want, Math.max(0, room));
      if (give < want) {
        warn.push(ln.label + ': instalment cut from ' + L.fmt(want) + ' to ' + L.fmt(give) + ' because net pay is too low. The rest stays outstanding.');
      }
      if (give > 0) {
        room -= give; ded += give; posts.push({ loanId: ln.id, amount: give });
        items.push({ section: P.KINDS[1], label: ln.label, amount: give, note: '' });
      }
    });

    var net = gross - ded;
    if (net < 0) { warn.push('Net pay is below zero. Check deductions and adjustments.'); }
    return { payable: payable, basis: basis, ratio: ratio, items: items, gross: gross, deductions: ded, net: net,
      fullGross: fullGross, warnings: warn, loanPosts: posts };
  };
})();
