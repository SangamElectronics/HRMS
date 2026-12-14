/* Payroll data: lists, month calculation, approve and reopen - Sangam HRMS (Phase 11). Needs payroll_rules.js. */
(function () {
  'use strict';

  var U = HR.util, A = HR.attendance, L = HR.leave, R = HR.register, D = HR.data, P = HR.pay;
  var blank = A.blank, act = P.act, norm = P.norm, up = P.up;

  function copy(o) { return JSON.parse(JSON.stringify(o)); }
  function mkErr(msg, field) { var e = new Error(msg); e.field = field; return e; }
  P.mkErr = mkErr; P.copy = copy;

  /* ---------- small lists kept ready for forms (sync checks inside beforeSave) ---------- */
  P.ctx = { emps: {}, heads: {}, approved: {}, recoveries: [], structure: [] };

  P.refresh = function () {
    return Promise.all([D.all('employees'), D.all('pay_heads'), D.all('pay_runs'), D.all('pay_recoveries'), D.all('pay_structure')])
      .then(function (r) {
        var c = P.ctx;
        c.emps = {}; c.heads = {}; c.approved = {};
        r[0].forEach(function (e) { c.emps[up(e.empCode)] = e; });
        r[1].forEach(function (x) { c.heads[norm(x.name)] = x; });
        r[2].forEach(function (x) { if (act(x) && x.status === 'Approved') { c.approved[x.month] = true; } });
        c.recoveries = r[3].filter(act);
        c.structure = r[4].filter(act);
        return c;
      });
  };

  P.checkEmp = function (code) {
    var e = P.ctx.emps[up(code)];
    if (!e || e.active === false) { throw mkErr('This ID is not an active employee.', 'empCode'); }
    return e;
  };
  P.checkMonthOpen = function (month, field) {
    if (month && P.ctx.approved[month]) {
      throw mkErr('Payroll for ' + L.monthLabel(month) + ' is approved. Reopen it first (Payroll > Payroll month).', field);
    }
  };

  /* Months offered in forms, newest first, as MM-YYYY. Stored as YYYY-MM. */
  P.monthOptions = function () {
    var now = U.today(), y = +now.slice(0, 4), m = +now.slice(5, 7) - 24, out = [], i, mm, yy;
    for (i = 0; i < 28; i++) {
      mm = m + i; yy = y;
      while (mm < 1) { mm += 12; yy--; }
      while (mm > 12) { mm -= 12; yy++; }
      out.push(U.pad(mm) + '-' + yy);
    }
    return out.reverse();
  };
  P.monthFromText = function (t) {
    var m = /^(\d{2})-(\d{4})$/.exec(String(t || '').trim());
    return m ? m[2] + '-' + m[1] : '';
  };

  /* ---------- collect everything one month needs ---------- */
  P.gather = function (month) {
    return Promise.all([R.build(month), D.all('pay_heads'), D.all('pay_structure'), D.all('pay_adjust'), D.all('pay_ot'),
      D.all('pay_loans'), D.all('pay_recoveries'), D.all('pay_late')]).then(function (r) {
      var g = { month: month, reg: r[0], heads: {}, struct: {}, adjust: {}, ot: {}, loans: [], recov: {}, late: {}, lateAll: [] };
      r[1].forEach(function (x) { g.heads[norm(x.name)] = x; });
      r[2].filter(act).forEach(function (s) { var c = up(s.empCode); (g.struct[c] = g.struct[c] || []).push(s); });
      r[3].filter(function (x) { return act(x) && x.month === month; }).forEach(function (x) {
        var c = up(x.empCode); (g.adjust[c] = g.adjust[c] || []).push(x);
      });
      r[4].filter(function (x) { return act(x) && x.month === month; }).forEach(function (x) {
        var c = up(x.empCode); g.ot[c] = (g.ot[c] || 0) + (Number(x.hours) || 0);
      });
      g.loans = r[5].filter(act);
      r[6].filter(function (x) { return act(x) && x.month !== month; }).forEach(function (x) {
        g.recov[x.loanId] = (g.recov[x.loanId] || 0) + (Number(x.amount) || 0);
      });
      r[7].filter(function (x) { return act(x) && x.month === month; }).forEach(function (x) {
        g.late[up(x.empCode)] = x; g.lateAll.push(x);
      });
      return g;
    });
  };

  /* Structure lines in force for one employee: {from, mid, lines, problems} or null. */
  P.setFor = function (g, code) {
    var set = P.pickSet(g.struct[code] || [], g.month);
    if (!set) { return null; }
    var b = P.buildLines(set.rows, g.heads);
    return { from: set.from, mid: set.mid, lines: b.lines, problems: b.problems };
  };

  /* Employees whose late marks reach the rule, with the proposed deduction. */
  P.lateRows = function (g) {
    var cfg = P.cfg(), basis = P.basis(g.month, cfg), out = [];
    g.reg.rows.forEach(function (row) {
      var code = row.empCode, b = g.reg.byEmp[code], marks = P.countLate(b ? b.cells : [], cfg), set, full, prop;
      if (!marks) { return; }
      set = P.setFor(g, code);
      if (!set) { return; }
      full = P.compute({ cfg: cfg, basis: basis, payable: basis, lines: set.lines }).fullGross;
      prop = P.lateProposal(marks, full, basis, cfg);
      if (prop.days > 0) {
        out.push({ empCode: code, name: row.name, department: row.department, marks: marks, fullGross: full,
          days: prop.days, perDay: prop.perDay, amount: prop.amount });
      }
    });
    return out;
  };

  /* ---------- month result from live data ---------- */
  P.fromGather = function (g) {
    var cfg = P.cfg(), basis = P.basis(g.month, cfg), slips = [], skipped = [];
    g.reg.rows.forEach(function (row) {
      var code = row.empCode, set = P.setFor(g, code), loans = [], late = g.late[code], s;
      if (!set) { skipped.push({ empCode: code, name: row.name, reason: 'No salary structure in force for this month' }); return; }
      g.loans.forEach(function (ln) {
        if (up(ln.empCode) !== code || ln.status !== 'Open' || blank(ln.startMonth) || ln.startMonth > g.month) { return; }
        var out = Number(ln.amount) - (g.recov[ln.id] || 0), amt = Math.min(Number(ln.instalmentAmount) || 0, out);
        if (amt > 0.004) { loans.push({ id: ln.id, label: ln.kind + ' instalment (' + U.fmtDate(ln.givenOn) + ')', amount: amt }); }
      });
      s = P.compute({ cfg: cfg, basis: basis, payable: row.payable, lines: set.lines, otHours: g.ot[code] || 0,
        adjustments: g.adjust[code] || [], loans: loans,
        late: cfg.lateOn && late && late.status === 'Approved' ? { amount: late.amount, days: late.days, marks: late.marks } : null });
      s.warnings = set.problems.concat(s.warnings);
      if (set.mid) { s.warnings.unshift('Structure starts on ' + U.fmtDate(set.from) + ' (not the 1st); it is used for the whole month.'); }
      if (row.review) { s.warnings.push(row.review + ' attendance record(s) still need review.'); }
      if (row.noRecord) { s.warnings.push(row.noRecord + ' day(s) have no attendance record and are not paid.'); }
      s.month = g.month; s.empCode = code; s.name = row.name; s.department = row.department; s.structureFrom = set.from;
      s.days = { present: row.present, half: row.half, short: row.short, absent: row.absent, paidLeave: row.paidLeave,
        unpaidLeave: row.unpaidLeave, weeklyOff: row.weeklyOff, holiday: row.holiday };
      slips.push(s);
    });
    slips.sort(function (a, b) { return U.collator.compare(a.empCode, b.empCode); });
    return { month: g.month, approved: false, basis: basis, slips: slips, skipped: skipped,
      lateOpen: cfg.lateOn ? g.lateAll.filter(function (x) { return x.status === 'Proposed'; }).length : 0 };
  };

  /* Approved month: saved payslips are shown as they were. Otherwise worked out now. */
  P.calcMonth = function (month) {
    return Promise.all([D.all('pay_runs'), D.all('pay_slips')]).then(function (r) {
      var run = r[0].filter(function (x) { return act(x) && x.month === month && x.status === 'Approved'; })[0];
      if (run) {
        var slips = r[1].filter(function (x) { return act(x) && x.month === month; })
          .sort(function (a, b) { return U.collator.compare(a.empCode, b.empCode); });
        return { month: month, approved: true, run: run, basis: slips.length ? slips[0].basis : 0, slips: slips, skipped: [], lateOpen: 0 };
      }
      return P.gather(month).then(P.fromGather);
    });
  };

  /* ---------- approve: freeze payslips, post loan recoveries ---------- */
  P.approve = function (month, note) {
    return P.calcMonth(month).then(function (res) {
      if (res.approved) { throw new Error('Payroll for this month is already approved.'); }
      if (!res.slips.length) { throw new Error('There are no payslips to approve.'); }
      var bad = res.slips.filter(function (s) { return s.net < 0; });
      if (bad.length) { throw new Error('Net pay is below zero for ' + bad.map(function (s) { return s.empCode; }).join(', ') + '. Fix it first.'); }
      return Promise.all([D.all('pay_slips'), D.all('pay_recoveries'), D.all('pay_runs'), D.all('pay_loans')]).then(function (r) {
        var oldSlip = {}, oldRec = {}, run = null, paid = {}, slipRows, recRows = [], total = 0, reason = 'Payroll approved ' + L.monthLabel(month);
        r[0].forEach(function (x) { if (act(x) && x.month === month) { oldSlip[x.empCode] = x; } });
        r[1].forEach(function (x) {
          if (!act(x)) { return; }
          if (x.month === month) { oldRec[x.loanId] = x; } else { paid[x.loanId] = (paid[x.loanId] || 0) + (Number(x.amount) || 0); }
        });
        r[2].forEach(function (x) { if (x.month === month && !run) { run = x; } });
        slipRows = res.slips.map(function (s) {
          var x = copy(s);
          x.status = 'Approved'; x.approvedOn = U.today(); total += s.net;
          if (oldSlip[s.empCode]) { x.id = oldSlip[s.empCode].id; }
          s.loanPosts.forEach(function (p) {
            var rec = { loanId: p.loanId, empCode: s.empCode, month: month, amount: p.amount };
            if (oldRec[p.loanId]) { rec.id = oldRec[p.loanId].id; }
            recRows.push(rec);
          });
          return x;
        });
        var chain = D.saveMany('pay_slips', slipRows, { merge: true, reason: reason,
          label: function (x) { return x.empCode + ' ' + L.monthLabel(x.month) + ' net ' + x.net; } });
        if (recRows.length) {
          chain = chain.then(function () {
            return D.saveMany('pay_recoveries', recRows, { merge: true, reason: reason,
              label: function (x) { return 'Loan ' + x.loanId + ' ' + x.empCode + ' ' + L.monthLabel(x.month); } });
          });
        }
        r[3].filter(act).forEach(function (ln) {
          var posted = recRows.filter(function (x) { return x.loanId === ln.id; })[0];
          if (!posted) { return; }
          if (Number(ln.amount) - (paid[ln.id] || 0) - posted.amount <= 0.004) {
            chain = chain.then(function () {
              var c = copy(ln); c.status = 'Closed'; c.autoClosed = true;
              return D.save('pay_loans', c, { reason: 'Fully recovered in ' + L.monthLabel(month),
                label: function (x) { return x.empCode + ' ' + x.kind; } });
            });
          }
        });
        return chain.then(function () {
          var rr = run ? copy(run) : { month: month };
          rr.status = 'Approved'; rr.approvedOn = U.today(); rr.count = slipRows.length; rr.totalNet = total; rr.note = note || '';
          return D.save('pay_runs', rr, { reason: reason, label: function (x) { return 'Payroll ' + L.monthLabel(x.month); } });
        });
      });
    }).then(function () { return P.refresh(); });
  };

  /* ---------- reopen: payslips and recoveries of the month are switched off, nothing is deleted ---------- */
  P.reopen = function (month, reason) {
    return Promise.all([D.all('pay_slips'), D.all('pay_recoveries'), D.all('pay_runs'), D.all('pay_loans')]).then(function (r) {
      var slips = r[0].filter(function (x) { return act(x) && x.month === month; });
      var recs = r[1].filter(function (x) { return act(x) && x.month === month; });
      var run = r[2].filter(function (x) { return x.month === month; })[0];
      var chain = Promise.resolve();
      if (!run || run.status !== 'Approved') { throw new Error('This month is not approved.'); }
      slips.forEach(function (x) {
        chain = chain.then(function () { return D.setActive('pay_slips', x.id, false, reason, function (y) { return y.empCode + ' ' + L.monthLabel(y.month); }); });
      });
      recs.forEach(function (x) {
        chain = chain.then(function () { return D.setActive('pay_recoveries', x.id, false, reason, function (y) { return 'Loan ' + y.loanId + ' ' + y.empCode; }); });
        var ln = r[3].filter(function (l) { return l.id === x.loanId; })[0];
        if (ln && ln.status === 'Closed' && ln.autoClosed) {
          chain = chain.then(function () {
            var c = copy(ln); c.status = 'Open'; c.autoClosed = false;
            return D.save('pay_loans', c, { reason: 'Payroll reopened: ' + reason, label: function (y) { return y.empCode + ' ' + y.kind; } });
          });
        }
      });
      return chain.then(function () {
        var rr = copy(run);
        rr.status = 'Reopened'; rr.reopenedOn = U.today(); rr.reopenReason = reason;
        return D.save('pay_runs', rr, { reason: reason, label: function (x) { return 'Payroll ' + L.monthLabel(x.month); } });
      });
    }).then(function () { return P.refresh(); });
  };
})();
