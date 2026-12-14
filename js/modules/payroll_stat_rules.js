/* Statutory deductions: rate tables and calculation (no screens) - Sangam HRMS (Phase 12).
   Needs payroll_rules.js. Every rate is typed by HR in Statutory rates. Nothing is pre-filled.
   A rule is ignored until HR ticks "Confirmed". This file also extends P.compute (see the end). */
(function () {
  'use strict';

  var L = HR.leave, A = HR.attendance, P = HR.pay;
  var blank = A.blank, norm = P.norm, num = P.num, yes = P.yes, act = P.act;

  P.STAT_SIDE = ['Employee deduction', 'Employer cost'];
  P.STAT_METHOD = ['Percent of wage', 'Slab table', 'Fixed amount'];
  P.STAT_CEIL = ['Cap the wage at the ceiling', 'Not applicable above the ceiling'];

  function r2(n) { return Math.round((Number(n) || 0) * 100) / 100; }
  P.r2 = r2;

  /* Rule in force for a month: per rule name, the confirmed-or-not row with the latest effective date on or before the 1st.
     Slabs: the rows of the latest effective date on or before the 1st. */
  P.statPick = function (rules, slabs, month) {
    var first = month + '-01', by = {}, list;
    rules.filter(act).forEach(function (r) {
      var k = norm(r.name);
      if (!r.effectiveFrom || r.effectiveFrom > first) { return; }
      if (!by[k] || r.effectiveFrom > by[k].effectiveFrom) { by[k] = r; }
    });
    list = Object.keys(by).map(function (k) {
      var best = '', mine = slabs.filter(function (s) { return act(s) && norm(s.rule) === k; });
      mine.forEach(function (s) { if (s.effectiveFrom && s.effectiveFrom <= first && s.effectiveFrom > best) { best = s.effectiveFrom; } });
      return { rule: by[k], slabs: mine.filter(function (s) { return s.effectiveFrom === best; }) };
    });
    list.sort(function (a, b) { return (num(a.rule.order, 100) - num(b.rule.order, 100)) || a.rule.name.localeCompare(b.rule.name); });
    return { list: list, exempt: {}, notConfirmed: list.filter(function (x) { return !yes(x.rule.confirmed); }).length };
  };

  /* Wage the rule is worked on: earned amounts of the named heads (or any line label such as Overtime), or "Gross". */
  P.statWage = function (r, rule) {
    var toks = String(rule.baseHeads || '').split(',').map(norm).filter(Boolean), t = 0;
    if (toks.indexOf('gross') >= 0) { return r.gross; }
    r.items.forEach(function (i) {
      if (i.section === P.KINDS[0] && toks.indexOf(norm(i.label)) >= 0) { t += Number(i.amount) || 0; }
    });
    return t;
  };

  /* Highest "wage from" at or below the wage. Month-specific rows win when one of them fits. */
  function pickSlab(slabs, wage, mn) {
    function best(list) {
      var b = null;
      list.forEach(function (s) {
        if (num(s.wageFrom, 0) <= wage + 1e-9 && (!b || num(s.wageFrom, 0) > num(b.wageFrom, 0))) { b = s; }
      });
      return b;
    }
    var m = slabs.filter(function (s) { return !blank(s.onlyMonth) && Number(s.onlyMonth) === mn; });
    return best(m) || best(slabs.filter(function (s) { return blank(s.onlyMonth); }));
  }

  /* Amount for one rule. Returns {amount, note, warn}. */
  P.statAmount = function (rule, wage, slabs, mn, cfg) {
    var amt = 0, note = '', rate = num(rule.rate, 0), ceil = num(rule.ceiling, 0), s;
    if (!(wage > 0)) { return { amount: 0, note: '' }; }
    if (num(rule.minWage, 0) > 0 && wage < num(rule.minWage, 0)) { return { amount: 0, note: '' }; }
    if (ceil > 0 && wage > ceil) {
      if (rule.ceilingMode === P.STAT_CEIL[1]) { return { amount: 0, note: '' }; }
      wage = ceil;
    }
    if (rule.method === P.STAT_METHOD[0]) {
      if (!(rate > 0)) { return { amount: 0, note: '' }; }
      amt = P.round(wage * rate / 100, cfg); note = L.fmt(rate) + '% of ' + L.fmt(wage);
    } else if (rule.method === P.STAT_METHOD[2]) {
      amt = P.round(num(rule.fixedAmount, 0), cfg);
    } else {
      s = pickSlab(slabs, wage, mn);
      if (!slabs.length) { return { amount: 0, note: '', warn: 'no slab rows for this month, so the amount is 0.' }; }
      amt = s ? P.round(num(s.amount, 0), cfg) : 0; note = 'Slab on ' + L.fmt(wage);
    }
    if (num(rule.maxAmount, 0) > 0 && amt > num(rule.maxAmount, 0)) { amt = P.round(num(rule.maxAmount, 0), cfg); }
    return { amount: amt, note: note };
  };

  /* All rules for one employee. r = result so far (items, gross). stat = {list, exempt}. */
  P.statCalc = function (stat, code, r, cfg, month) {
    var out = { deductions: [], employer: [], warnings: [] }, mn = Number(String(month).slice(5, 7));
    stat.list.forEach(function (x) {
      var rule = x.rule, res;
      if (!yes(rule.confirmed)) { return; }
      if (stat.exempt[code] && stat.exempt[code][norm(rule.name)]) { return; }
      res = P.statAmount(rule, P.statWage(r, rule), x.slabs, mn, cfg);
      if (res.warn) { out.warnings.push(rule.name + ': ' + res.warn); }
      if (res.amount > 0) {
        (rule.side === P.STAT_SIDE[1] ? out.employer : out.deductions).push({ label: rule.name, amount: res.amount, note: res.note });
      }
    });
    return out;
  };

  /* ---------- P.compute with extras ----------
     Same as before unless inp.extra is given: {earnings:[{label, amount, note}], statutory: function (result) -> {deductions, employer, warnings}}.
     Order: heads, overtime, adjustments, late, incentives, statutory, then loan instalments (cut so net never goes below zero).
     Statutory amounts are never cut. If they push net below zero, the payslip shows a warning and approval is blocked. */
  var baseCompute = P.compute;
  P.compute = function (inp) {
    if (!inp.extra) { return baseCompute(inp); }
    var cfg = inp.cfg, x = inp.extra, plain = {}, k, r, st, room, posts = [];
    for (k in inp) { if (k !== 'extra' && k !== 'loans') { plain[k] = inp[k]; } }
    plain.loans = [];
    r = baseCompute(plain);
    r.warnings = r.warnings.filter(function (w) { return w.indexOf('Net pay is below zero') !== 0; });
    (x.earnings || []).forEach(function (e) {
      var amt = P.round(e.amount, cfg);
      if (amt > 0) { r.gross += amt; r.items.push({ section: P.KINDS[0], label: e.label, amount: amt, note: e.note || '' }); }
    });
    st = x.statutory ? x.statutory(r) : { deductions: [], employer: [], warnings: [] };
    st.deductions.forEach(function (d) {
      r.deductions += d.amount; r.items.push({ section: P.KINDS[1], label: d.label, amount: d.amount, note: d.note || '' });
    });
    r.warnings = r.warnings.concat(st.warnings);
    room = r.gross - r.deductions;
    (inp.loans || []).forEach(function (ln) {
      var want = P.round(ln.amount, cfg), give = Math.min(want, Math.max(0, room));
      if (give < want) {
        r.warnings.push(ln.label + ': instalment cut from ' + L.fmt(want) + ' to ' + L.fmt(give) + ' because net pay is too low. The rest stays outstanding.');
      }
      if (give > 0) {
        room -= give; r.deductions += give; posts.push({ loanId: ln.id, amount: give });
        r.items.push({ section: P.KINDS[1], label: ln.label, amount: give, note: '' });
      }
    });
    r.gross = r2(r.gross); r.deductions = r2(r.deductions); r.net = r2(r.gross - r.deductions);
    r.loanPosts = posts; r.employer = st.employer;
    if (r.net < 0) { r.warnings.push('Net pay is below zero. Check deductions and adjustments.'); }
    return r;
  };
})();
