/* Dashboard day figures, daily star and monthly score rules (no screens) - Sangam HRMS (Phase 6)
   Load after month_lock.js. Needs HR.register (register.js) and HR.leave (leave_rules.js). */
(function () {
  'use strict';

  var U = HR.util, A = HR.attendance, L = HR.leave;
  var E = HR.eom = {};
  var blank = A.blank;

  function n(key, fb) { return L.num(L.setting(key, fb), fb); }
  function r2(x) { return L.round2(x); }
  function f(x) { return L.fmt(x); }

  /* All business values come from Settings (group "Employee of the month"). */
  E.options = function () {
    return {
      top: Math.max(1, Math.round(n('eom.starCount', 5))), cap: Math.max(0, n('eom.earlyCap', 30)),
      wAtt: n('eom.wAttendance', 30), wPun: n('eom.wPunctuality', 25), wFull: n('eom.wFullDay', 20),
      wStar: n('eom.wStars', 20), wEarly: n('eom.wNoEarly', 5),
      minPct: n('eom.minAttendancePct', 90), minDays: n('eom.minPresentDays', 10)
    };
  };

  /* '' | 'HOLIDAY' | 'WEEKLY_OFF' for a date (calendar, or machine WO flag when Settings trusts it) */
  E.offType = function (date, rec, d, emp) {
    var hol = d.holidays[date];
    if (hol && hol.type === 'HOLIDAY') { return 'HOLIDAY'; }
    var flag = L.yes(L.setting('attendance.trustWoFlag', false)) && rec && (rec.flag1 === 'WO' || rec.flag2 === 'WO');
    return L.isWeeklyOff(date, emp) || flag ? 'WEEKLY_OFF' : '';
  };
  E.late = function (rec) { return !!rec && !rec.statusOverride && Number(rec.lateMin) > 0; };
  E.early = function (rec) { return !!rec && !rec.statusOverride && Number(rec.earlyMin) > 0; };

  function punch(rec, p) {
    var t = rec ? rec[p + 'Time'] : '', d = rec ? rec[p + 'Date'] : '';
    return !t ? '' : (d && d !== rec.date ? U.fmtDate(d) + ' ' : '') + t;
  }

  /* ---------- daily star ----------
     recs = attendance records of ONE date. Returns stars with rank (ties share a rank and are all kept). Rule from Attendance Star. */
  E.dailyStars = function (recs, d, o) {
    var c = [];
    recs.forEach(function (r) {
      if (!r || r.active === false) { return; }
      var code = String(r.empCode).toUpperCase(), emp = d.emps[code], shift = d.shifts[r.shift];
      if (emp && emp.active === false) { return; }
      if (r.statusOverride || r.status !== 'FULL_DAY' || !shift || blank(r.inTime)) { return; }
      if (E.offType(r.date, r, d, emp) || E.late(r) || E.early(r)) { return; }
      var inAbs = ((r.inDate || r.date) > r.date ? 1440 : 0) + A.toMin(r.inTime), startMin = A.toMin(shift.start);
      /* Arrival offset: IN - shift start, capped at `cap` minutes early; tie = more work beyond full-day minimum. */
      /* Attendance Star rule: arrival offset = IN - shift start, never counted more than `cap` minutes early.
         Smaller offset ranks first; a tie goes to more work beyond the full-day minimum. */
      c.push({ date: r.date, empCode: code, name: r.name, department: r.department || (emp && emp.department) || '',
        shift: r.shift, inTime: r.inTime, outTime: r.outTime, workMin: Number(r.workMin) || 0,
        offset: Math.max(inAbs - startMin, -o.cap), extra: (Number(r.workMin) || 0) - (Number(shift.fullMin) || 0),
        credit: Math.min(o.cap, Math.max(0, startMin - inAbs)) });
    });
    function better(x, y) { return x.offset < y.offset || (x.offset === y.offset && x.extra > y.extra); }
    var out = [];
    c.forEach(function (x) {
      x.rank = 1 + c.filter(function (y) { return better(y, x); }).length;
      if (x.rank <= o.top) { out.push(x); }
    });
    out.sort(function (a, b) { return (a.rank - b.rank) || (a.empCode < b.empCode ? -1 : a.empCode > b.empCode ? 1 : 0); });
    return out;
  };

  /* ---------- dashboard figures for day index i of a register build b ---------- */
  E.dayRows = function (b, i) {
    var out = [];
    Object.keys(b.byEmp).forEach(function (code) {
      var x = b.byEmp[code], c = x.cells[i];
      if (!c || c.kind === 'NA') { return; }
      var k = c.kind, rec = c.rec, cat;
      if (k === 'FULL_DAY' || k === 'HALF_DAY' || k === 'SHORT_HOURS') { cat = 'Present'; }
      else if (k === 'ABSENT') { cat = 'Absent'; }
      else if (k === 'LEAVE') { cat = 'Leave'; }
      else if (k === 'WEEKLY_OFF' || k === 'HOLIDAY') { cat = 'Off day'; }
      else if (k === 'NONE') { cat = 'No record'; }
      else { cat = 'To review'; }
      var late = E.late(rec), early = E.early(rec);
      out.push({ empCode: code, name: x.emp.name, department: x.emp.department || '', category: cat,
        late: late ? 'Yes' : 'No', lateMin: late ? Number(rec.lateMin) : 0, early: early ? 'Yes' : 'No',
        earlyMin: early ? Number(rec.earlyMin) : 0, shift: rec ? rec.shift : '', inTime: punch(rec, 'in'),
        outTime: punch(rec, 'out'), workMin: rec && rec.workMin ? rec.workMin : '', code: c.code,
        status: rec ? rec.status : '', hasRec: !!rec });
    });
    return out;
  };

  E.summary = function (rows) {
    var s = { total: rows.length, present: 0, absent: 0, leave: 0, off: 0, review: 0, noRecord: 0, late: 0, lateMin: 0, early: 0, records: 0 };
    rows.forEach(function (r) {
      if (r.category === 'Present') { s.present++; } else if (r.category === 'Absent') { s.absent++; }
      else if (r.category === 'Leave') { s.leave++; } else if (r.category === 'Off day') { s.off++; }
      else if (r.category === 'No record') { s.noRecord++; } else { s.review++; }
      if (r.late === 'Yes') { s.late++; s.lateMin += r.lateMin; }
      if (r.early === 'Yes') { s.early++; }
      if (r.hasRec) { s.records++; }
    });
    s.working = s.total - s.off;
    s.pct = s.working > 0 ? Math.round(1000 * s.present / s.working) / 10 : '';
    return s;
  };

  E.deptRows = function (rows) {
    var map = {}, all = [];
    rows.forEach(function (r) {
      var k = r.department || '(no department)';
      (map[k] = map[k] || []).push(r);
    });
    Object.keys(map).sort(U.collator.compare).forEach(function (k) { all.push([k, map[k]]); });
    if (rows.length) { all.push(['(All departments)', rows]); }
    return all.map(function (p) {
      var s = E.summary(p[1]);
      s.department = p[0];
      return s;
    });
  };

  /* ---------- monthly score ----------
     b = HR.register.build(month). Returns {rows, options, maxStars}; rows ranked (eligible first). */
  E.month = function (b) {
    var o = E.options(), d = b.d, codes = Object.keys(b.byEmp), perDay = b.days.map(function () { return []; }), res = {}, rows = [];
    codes.forEach(function (code) {
      var x = b.byEmp[code];
      var m = { empCode: code, name: x.emp.name, department: x.emp.department || '', active: x.emp.active !== false,
        days: b.days.length, beforeJoin: 0, noRecord: 0, leave: 0, weeklyOff: 0, holiday: 0, full: 0, half: 0, short: 0,
        absent: 0, review: 0, inDays: 0, lateDays: 0, earlyDays: 0, stars: 0 };
      x.cells.forEach(function (c, i) {
        var rec = c.rec, k = c.kind, off;
        if (k === 'NA') { m.beforeJoin++; return; }
        if (rec) { perDay[i].push(rec); }
        if (k === 'LEAVE') { m.leave += c.leave && L.yes(c.leave.half) ? 0.5 : 1; return; }
        off = k === 'HOLIDAY' || k === 'WEEKLY_OFF' ? k : ''; /* Work on an off day is counted by what was worked. */
        off = k === 'HOLIDAY' || k === 'WEEKLY_OFF' ? k : ''; /* Attendance Star: work on an off day is counted by what was worked */
        if (off === 'HOLIDAY') { m.holiday++; return; }
        if (off === 'WEEKLY_OFF') { m.weeklyOff++; return; }
        if (k === 'NONE') { m.noRecord++; return; }
        var worked = k === 'FULL_DAY' || k === 'HALF_DAY' || k === 'SHORT_HOURS';
        if (k === 'FULL_DAY') { m.full++; } else if (k === 'HALF_DAY') { m.half++; } else if (k === 'SHORT_HOURS') { m.short++; }
        else if (k === 'ABSENT') { m.absent++; } else { m.review++; }
        if (rec && !blank(rec.inTime)) { m.inDays++; if (E.late(rec)) { m.lateDays++; } }
        if (worked && E.early(rec)) { m.earlyDays++; }
      });
      res[code] = m; rows.push(m);
    });
    perDay.forEach(function (recs) {
      E.dailyStars(recs, d, o).forEach(function (s) { if (res[s.empCode]) { res[s.empCode].stars++; } });
    });
    rows.forEach(function (m) {
      m.expected = m.days - m.beforeJoin - m.noRecord - m.leave - m.weeklyOff - m.holiday;
      m.present = m.full + m.half + m.short;
      m.credit = m.full + 0.5 * m.half;
      m.attRaw = m.expected > 0 ? 100 * m.credit / m.expected : 0;
      m.attPct = r2(m.attRaw);
      var why = [];
      if (!m.active) { why.push('Not active'); }
      if (m.expected <= 0) { why.push('No expected days'); }
      if (m.absent > 0) { why.push(f(m.absent) + ' absent day(s)'); }
      if (m.review > 0) { why.push(f(m.review) + ' unresolved day(s)'); }
      if (m.attRaw < o.minPct) { why.push('Attendance below ' + o.minPct + '%'); }
      if (m.present < o.minDays) { why.push('Less than ' + o.minDays + ' days present'); }
      m.eligible = !why.length; m.why = why.join('; ');
    });
    var maxStars = 0;
    rows.forEach(function (m) { if (m.eligible && m.stars > maxStars) { maxStars = m.stars; } });
    rows.forEach(function (m) {
      m.onTime = m.inDays - m.lateDays; m.maxStars = maxStars;
      m.pAtt = r2(m.expected > 0 ? o.wAtt * m.credit / m.expected : 0);
      m.pPun = r2(m.inDays > 0 ? o.wPun * m.onTime / m.inDays : 0);
      m.pFull = r2(m.expected > 0 ? o.wFull * m.full / m.expected : 0);
      m.pStar = r2(maxStars > 0 ? o.wStar * Math.min(1, m.stars / maxStars) : 0);
      m.pEarly = r2(m.present > 0 ? o.wEarly * (1 - m.earlyDays / m.present) : 0);
      /* Add unrounded components and round the total once to 2 decimals. */
      /* Attendance Star: add the unrounded points, round the total once to 2 decimals */
      m.total = r2((m.expected > 0 ? o.wAtt * m.credit / m.expected + o.wFull * m.full / m.expected : 0) +
        (m.inDays > 0 ? o.wPun * m.onTime / m.inDays : 0) + (maxStars > 0 ? o.wStar * Math.min(1, m.stars / maxStars) : 0) +
        (m.present > 0 ? o.wEarly * (1 - m.earlyDays / m.present) : 0));
    });
    function better(a, c) { // tie order: score, more stars, fewer late days, more full days
      return (c.total - a.total) || (c.stars - a.stars) || (a.lateDays - c.lateDays) || (c.full - a.full);
    }
    var el = rows.filter(function (m) { return m.eligible; }).sort(function (a, c) { return better(a, c) || U.collator.compare(a.empCode, c.empCode); });
    var rest = rows.filter(function (m) { return !m.eligible; }).sort(function (a, c) { return (c.total - a.total) || U.collator.compare(a.empCode, c.empCode); });
    el.forEach(function (m, i) {
      m.rank = i && better(el[i - 1], m) === 0 ? el[i - 1].rank : i + 1;
      m.order = i + 1;
    });
    rest.forEach(function (m, i) { m.rank = ''; m.order = 10000 + i; });
    return { rows: el.concat(rest), options: o, maxStars: maxStars };
  };

  /* Step-by-step lines for a hand check: [label, text] */
  E.working = function (m, o) {
    var q = '(' + f(m.full) + ' + 0.5 x ' + f(m.half) + ')';
    return [
      ['Days in month', f(m.days)],
      ['Not counted: before joining or after leaving / no record', f(m.beforeJoin) + ' / ' + f(m.noRecord)],
      ['Leave days / weekly offs / holidays', f(m.leave) + ' / ' + f(m.weeklyOff) + ' / ' + f(m.holiday)],
      ['Expected days', f(m.days) + ' - ' + f(m.beforeJoin + m.noRecord) + ' - ' + f(m.leave) + ' - ' + f(m.weeklyOff) + ' - ' + f(m.holiday) + ' = ' + f(m.expected)],
      ['Full / half / short / absent / to review', f(m.full) + ' / ' + f(m.half) + ' / ' + f(m.short) + ' / ' + f(m.absent) + ' / ' + f(m.review)],
      ['Attendance %', q + ' / ' + f(m.expected) + ' x 100 = ' + f(m.attPct) + '% (needs ' + o.minPct + '%)'],
      ['Attendance points', o.wAtt + ' x ' + q + ' / ' + f(m.expected) + ' = ' + f(m.pAtt)],
      ['Days with IN / late days / on time', f(m.inDays) + ' / ' + f(m.lateDays) + ' / ' + f(m.onTime)],
      ['Punctuality points', o.wPun + ' x ' + f(m.onTime) + ' / ' + f(m.inDays) + ' = ' + f(m.pPun)],
      ['Full-day points', o.wFull + ' x ' + f(m.full) + ' / ' + f(m.expected) + ' = ' + f(m.pFull)],
      ['Star days / highest among eligible', f(m.stars) + ' / ' + f(m.maxStars)],
      ['Star points', o.wStar + ' x ' + f(m.stars) + ' / ' + f(m.maxStars) + ' = ' + f(m.pStar)],
      ['Present days / early-leave days', f(m.present) + ' / ' + f(m.earlyDays)],
      ['No-early-leave points', o.wEarly + ' x (1 - ' + f(m.earlyDays) + ' / ' + f(m.present) + ') = ' + f(m.pEarly)],
      ['Total score', f(m.pAtt) + ' + ' + f(m.pPun) + ' + ' + f(m.pFull) + ' + ' + f(m.pStar) + ' + ' + f(m.pEarly) + ' = ' + f(m.total)],
      ['Eligible', m.eligible ? 'Yes' : 'No: ' + m.why]
    ];
  };
})();
