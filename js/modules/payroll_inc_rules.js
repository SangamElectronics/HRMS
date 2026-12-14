/* Incentives: winner, runner-up, perfect attendance (no screens) - Sangam HRMS (Phase 12).
   Needs payroll_rules.js. All amounts and limits come from Settings > Payroll. Blank amount = nothing is paid.
   Incentives are only ever ADDED to pay. A low score or a missed incentive never reduces salary.
   Scores are not read anywhere in payroll. */
(function () {
  'use strict';

  var L = HR.leave, P = HR.pay;
  var norm = P.norm, num = P.num, yes = P.yes;

  P.INC_KINDS = ['Winner', 'Runner-up', 'Other incentive'];

  P.incCfg = function () {
    var S = L.setting;
    return {
      winner: num(S('inc.winnerAmount', ''), 0), runner: num(S('inc.runnerAmount', ''), 0),
      perfect: num(S('inc.perfectAmount', ''), 0), perfectOn: yes(S('inc.perfectOn', false)),
      minPct: num(S('inc.minAttPct', ''), 0), minDays: num(S('inc.minDays', ''), 0),
      needMin: yes(S('inc.awardsNeedMin', true)),
      maxPL: num(S('inc.perfectMaxPaidLeave', 0), 0), maxLate: num(S('inc.perfectMaxLate', 0), 0)
    };
  };

  /* Attendance figures for one register row.
     working = calendar days less weekly offs and holidays. attended = payable days less those offs (when they are paid). */
  P.attStats = function (row, month, payOff) {
    var cal = L.monthDays(month).length, off = (Number(row.weeklyOff) || 0) + (Number(row.holiday) || 0);
    var working = Math.max(0, cal - off), attended = Math.max(0, (Number(row.payable) || 0) - (payOff ? off : 0));
    attended = Math.min(attended, working);
    return { working: working, attended: attended, pct: working > 0 ? Math.round(attended / working * 10000) / 100 : 0 };
  };

  /* Reasons the minimum attendance and days are not met (empty list = met). */
  P.incMinWhy = function (st, ic) {
    var w = [];
    if (ic.minPct > 0 && st.pct < ic.minPct - 1e-9) { w.push('attendance ' + L.fmt(st.pct) + '% is below the minimum ' + L.fmt(ic.minPct) + '%'); }
    if (ic.minDays > 0 && st.attended < ic.minDays - 1e-9) { w.push(L.fmt(st.attended) + ' day(s) attended is below the minimum ' + L.fmt(ic.minDays)); }
    return w;
  };

  function perfectWhy(row, st, late, ic) {
    var w = [];
    if (!(st.working > 0)) { w.push('no working days'); }
    if (num(row.absent, 0) > 0) { w.push(L.fmt(row.absent) + ' absent day(s)'); }
    if (num(row.unpaidLeave, 0) > 0) { w.push(L.fmt(row.unpaidLeave) + ' unpaid leave day(s)'); }
    if (num(row.half, 0) > 0) { w.push(L.fmt(row.half) + ' half day(s)'); }
    if (num(row.short, 0) > 0) { w.push(L.fmt(row.short) + ' short-hours day(s)'); }
    if (num(row.paidLeave, 0) > ic.maxPL) { w.push('paid leave ' + L.fmt(row.paidLeave) + ' is more than the allowed ' + L.fmt(ic.maxPL)); }
    if (late > ic.maxLate) { w.push(late + ' late mark(s) is more than the allowed ' + L.fmt(ic.maxLate)); }
    if (st.working > 0 && st.pct < 100) { w.push('attendance is ' + L.fmt(st.pct) + '%, not 100%'); }
    return w.concat(P.incMinWhy(st, ic));
  }

  /* Incentive lines for one employee in a month.
     g: {month, incent:{CODE:[award rows]}, reg:{byEmp}}. row: Monthly register row.
     o (optional, used by the worked example): {ic, payOff, lateMarks}.
     Returns {earnings:[{label, amount, note}], warnings:[], stats}. */
  P.incentives = function (g, row, o) {
    o = o || {};
    var ic = o.ic || P.incCfg(), code = row.empCode, out = { earnings: [], warnings: [], stats: null };
    var payOff = o.payOff !== undefined ? o.payOff : yes(L.setting('register.payOffDays', true));
    var st = P.attStats(row, g.month, payOff), minWhy = P.incMinWhy(st, ic);
    var b = g.reg && g.reg.byEmp ? g.reg.byEmp[code] : null;
    var late = o.lateMarks !== undefined ? o.lateMarks : P.countLate(b ? b.cells : [], P.cfg());
    var unres = (Number(row.review) || 0) + (Number(row.noRecord) || 0), why;

    (g.incent && g.incent[code] || []).forEach(function (a) {
      var amt = num(a.amount, 0), label = a.kind + (a.kind === P.INC_KINDS[2] ? '' : ' incentive');
      if (!(amt > 0)) { amt = a.kind === P.INC_KINDS[0] ? ic.winner : a.kind === P.INC_KINDS[1] ? ic.runner : 0; }
      if (!(amt > 0)) {
        out.warnings.push(a.kind + ': no amount on the award and none in Settings > Payroll. Nothing is paid.');
      } else if (ic.needMin && a.kind !== P.INC_KINDS[2] && minWhy.length) {
        out.warnings.push(label + ' of ' + L.fmt(amt) + ' is NOT paid: ' + minWhy.join('; ') + '.');
      } else {
        out.earnings.push({ label: label, amount: amt, note: a.note || '' });
      }
    });

    why = perfectWhy(row, st, late, ic);
    if (ic.perfectOn && ic.perfect > 0 && !why.length) {
      if (unres > 0) { out.warnings.push('Perfect attendance bonus not paid yet: ' + unres + ' attendance record(s) are unresolved.'); }
      else { out.earnings.push({ label: 'Perfect attendance bonus', amount: ic.perfect, note: '' }); }
    }
    out.stats = { pct: st.pct, attended: st.attended, working: st.working, late: late, minWhy: minWhy, perfectWhy: why, unresolved: unres };
    return out;
  };
})();
