/* Attendance Star parity module - Sangam HRMS (Phase 16)
   Adds the features of Attendance_Star.xlsm that the earlier phases did not have:
     Data check (validation panel), Month-end closing checklist, History and archive, Year / quarter / custom report,
     Employee trend, Punctuality and discipline (top 10 lists), Department dashboard, Weekly star recognition,
     Payroll inputs with CSV export, Troubleshooting guide, plus the Settings the workbook had
     (stars on off days, score penalties, overtime bonus weight, payroll rules).
   LOAD ORDER: load this file LAST (after rewards_*.js, payroll_*.js, register*.js, eom_*.js, month_lock.js),
   because it extends HR.eom and needs HR.register, HR.leave and HR.attendance.
   New stores: astar_close, astar_history, astar_eom. No other file is changed. */
(function () {
  'use strict';

  if (!HR.attendance || !HR.leave || !HR.register || !HR.eom) {
    throw new Error('attendance_star_parity.js must be loaded after the attendance, leave, register and eom files.');
  }

  var U = HR.util, h = HR.h, A = HR.attendance, L = HR.leave, R = HR.register, E = HR.eom, D = HR.data;
  var blank = A.blank;
  var S_CLOSE = 'astar_close', S_HIST = 'astar_history', S_EOM = 'astar_eom', S_WIN = 'eom_winners';
  var X = HR.astar = {};

  /* ---------- storage for the three new stores ----------
     If the browser database was created before this file was added, the new stores do not exist and every read fails.
     In that case the data is kept in this browser's local storage instead, so the screens still work. */
  var FALLBACK = {};
  function lsKey(n) { return 'astar:' + n; }
  function lsRead(n) { try { return JSON.parse(window.localStorage.getItem(lsKey(n)) || '[]'); } catch (e) { return []; } }
  function lsWrite(n, rows) { window.localStorage.setItem(lsKey(n), JSON.stringify(rows)); }
  function lsAdd(n, rec) {
    var rows = lsRead(n), i;
    if (rec.id !== undefined && rec.id !== null) {
      for (i = 0; i < rows.length; i++) { if (rows[i].id === rec.id) { rows[i] = rec; lsWrite(n, rows); return rec; } }
    }
    rec.id = rows.reduce(function (m, x) { return Math.max(m, Number(x.id) || 0); }, 0) + 1;
    if (rec.active === undefined) { rec.active = true; }
    rows.push(rec); lsWrite(n, rows); return rec;
  }
  function sAll(n) {
    if (FALLBACK[n]) { return Promise.resolve(lsRead(n)); }
    return D.all(n).catch(function (e) { if (window.console) { console.warn('[astar] store ' + n + ' unavailable, using local storage:', e); } FALLBACK[n] = true; return lsRead(n); });
  }
  function sSave(n, rec, o) {
    return sAll(n).then(function () { return FALLBACK[n] ? lsAdd(n, rec) : D.save(n, rec, o); });
  }
  function sSaveMany(n, rows, o) {
    return sAll(n).then(function () {
      if (!FALLBACK[n]) { return D.saveMany(n, rows, o); }
      rows.forEach(function (r) { lsAdd(n, r); });
    });
  }
  function sDelete(n, rows, o) {
    return sAll(n).then(function () {
      if (!FALLBACK[n]) { return D.deleteMany(n, rows, o); }
      var ids = {}; rows.forEach(function (r) { ids[r.id] = 1; });
      lsWrite(n, lsRead(n).filter(function (x) { return !ids[x.id]; }));
    });
  }
  /* Read of an existing store: an unreadable store counts as empty instead of stopping the screen. */
  function rAll(n) { return D.all(n).catch(function () { return []; }); }
  function fbNote() {
    return Object.keys(FALLBACK).length ? h('p', { style: { color: '#8a5a00' }, text: 'Note: the database stores for archive and closing were not found, so this data is kept in this browser\'s local storage. ' +
      'Reload the whole app (Ctrl+F5) once after installing the new file; if this note stays, ask for the database version to be raised.' }) : null;
  }
  var WORKED = { FULL_DAY: 1, HALF_DAY: 1, SHORT_HOURS: 1 };

  /* ---------- small helpers ---------- */
  function sv(k, fb) { return L.setting(k, fb); }
  function nv(k, fb) { return L.num(sv(k, fb), fb); }
  function yv(k, fb) { return L.yes(sv(k, fb)); }
  function r2(x) { return L.round2(x); }
  function pct(a, b) { return b > 0 ? Math.round(a / b * 1000) / 10 : ''; }
  function opt(v, t) { return h('option', { value: v, text: t }); }
  function box(parent) { var d = h('div', { style: { margin: '18px 0' } }, []); parent.appendChild(d); return d; }
  function fail(e) { if (window.console) { console.error('[astar]', e); } HR.ui.toast(e && e.message ? e.message : String(e), 'err'); }
  /* Show the real error inside the screen (a toast disappears too quickly to read). */
  function errIn(el, e, name) {
    if (window.console) { console.error('[astar] ' + (name || ''), e); }
    el.innerHTML = '';
    el.appendChild(h('div', { style: { padding: '10px 14px', border: '1px solid #e29a9a', background: '#fde8e8', borderRadius: '8px', margin: '10px 0' } }, [
      h('strong', { text: (name ? name + ' could not open. ' : 'Could not complete. ') }),
      h('div', { text: (e && e.message) ? e.message : String(e) }),
      h('div', { class: 'hint', text: 'Open Attendance Star > Self-test to see which step fails, and send that result.' })]));
  }
  function guarded(name, fn) {
    return function (container) { try { return fn(container); } catch (e) { errIn(container, e, name); } };
  }
  function up(v) { return String(v || '').trim().toUpperCase(); }
  function dayNo(iso) { var p = String(iso).split('-'); return Math.round(Date.UTC(+p[0], +p[1] - 1, +p[2]) / 86400000); }
  function validIso(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ''));
    if (!m) { return false; }
    var d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
  }
  function validTime(t) {
    var m = /^(\d{1,2}):(\d{2})(:\d{2})?$/.exec(String(t || '').trim());
    return !!m && +m[1] < 24 && +m[2] < 60;
  }
  function addMonth(m, n) {
    var y = +m.slice(0, 4), mo = +m.slice(5, 7) - 1 + n;
    y += Math.floor(mo / 12); mo = ((mo % 12) + 12) % 12;
    return y + '-' + U.pad(mo + 1);
  }
  function monthRange(a, b) {
    var out = [];
    for (var m = a; m <= b && out.length < 240; m = addMonth(m, 1)) { out.push(m); }
    return out;
  }
  function go(hash) { window.location.hash = hash; }
  function live(rows) { return rows.filter(function (r) { return r.active !== false; }); }
  function today() { return U.today(); }

  /* Generic month page: month box, optional extra inputs [{label, el}], draw(holder, build). */
  function monthPage(container, intro, draw, extras) {
    container.innerHTML = '';
    var holder = h('div', {}, []), mon = R.monthBox(), bar = ['Month ', mon, ' '];
    (extras || []).forEach(function (x) { bar.push(x.label, x.el, ' '); });
    function show() {
      if (!R.validMonth(mon.value)) { return; }
      holder.innerHTML = 'Building…';
      R.build(mon.value).then(function (b) { holder.innerHTML = ''; return draw(holder, b); })
        .catch(function (e) { errIn(holder, e); });
    }
    bar.push(h('button', { class: 'btn', text: 'Show', onClick: show }));
    container.appendChild(h('div', {}, [h('p', { text: intro }), h('p', {}, bar), holder]));
    return show;
  }

  function T(holder, title, cols, rows, name, o) {
    o = o || {};
    var cfg = { container: holder, title: title, columns: cols, rows: rows, statusFilter: false, pageSize: o.pageSize || 50,
      exportName: name, printOrientation: 'landscape', searchFields: o.search || ['empCode', 'name'] };
    if (o.filters) { cfg.filters = o.filters; }
    if (o.sort) { cfg.defaultSort = o.sort; }
    HR.table.create(cfg);
  }
  function C(key, label) { return { key: key, label: label }; }
  var N = R.numCol, HM = R.hmCol;
  function deptFilter() { return [{ key: 'department', label: 'Department', options: 'auto' }]; }
  function note(text) { return h('p', { class: 'hint', text: text }); }

  function download(name, text, mime, bom) {
    var blob = new Blob([(bom ? '\ufeff' : '') + text], { type: mime || 'text/plain' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); if (a.parentNode) { a.parentNode.removeChild(a); } }, 500);
  }
  function csvCell(v) {
    var s = v === undefined || v === null ? '' : String(v);
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  /* ---------- overtime minutes of one record: OUT after the shift end (Calc sheet "OT min") ---------- */
  X.otMin = function (rec, shift) {
    if (!rec || !shift || blank(rec.inTime) || blank(rec.outTime) || !validTime(rec.outTime)) { return 0; }
    var start = A.toMin(shift.start), end = A.toMin(shift.end);
    if (start === null || end === null) { return 0; }
    if (shift.night || end <= start) { end += 1440; }
    var out = (dayNo(rec.outDate || rec.date) - dayNo(rec.date)) * 1440 + A.toMin(rec.outTime);
    return Math.max(0, out - end);
  };

  /* ================================================================
     1. SETTINGS that the workbook had (Settings sheet) - extend HR.eom
     ================================================================ */
  var origStars = E.dailyStars, origMonth = E.month, origWorking = E.working;

  /* Settings B9: allow stars for work on a holiday / weekly off. */
  E.dailyStars = function (recs, d, o) {
    if (!yv('astar.offDayStars', false)) { return origStars(recs, d, o); }
    var saved = E.offType;
    E.offType = function () { return ''; };
    try { return origStars(recs, d, o); } finally { E.offType = saved; }
  };

  function adj() {
    return { pa: nv('astar.penAbsent', 0), pl: nv('astar.penLate', 0), pe: nv('astar.penEarly', 0), wOT: nv('astar.wOT', 0) };
  }
  function rerank(res) {
    function better(a, c) { return (c.total - a.total) || (c.stars - a.stars) || (a.lateDays - c.lateDays) || (c.full - a.full); }
    var el = res.rows.filter(function (m) { return m.eligible; })
      .sort(function (a, c) { return better(a, c) || U.collator.compare(a.empCode, c.empCode); });
    var rest = res.rows.filter(function (m) { return !m.eligible; })
      .sort(function (a, c) { return (c.total - a.total) || U.collator.compare(a.empCode, c.empCode); });
    el.forEach(function (m, i) { m.rank = i && better(el[i - 1], m) === 0 ? el[i - 1].rank : i + 1; m.order = i + 1; });
    rest.forEach(function (m, i) { m.rank = ''; m.order = 10000 + i; });
    res.rows = el.concat(rest);
  }

  /* Settings B25 (overtime bonus weight) and B31-B33 (penalty points). Off by default, so results are unchanged until set. */
  E.month = function (b) {
    var res = origMonth(b), a = adj();
    if (!a.pa && !a.pl && !a.pe && !a.wOT) { return res; }
    res.rows.forEach(function (m) {
      var x = b.byEmp[m.empCode], ot = 0;
      if (x) { x.cells.forEach(function (c) { if (c.rec) { ot += X.otMin(c.rec, b.d.shifts[c.rec.shift]); } }); }
      m.otMin = ot;
      m.pOT = r2(a.wOT && m.present > 0 ? a.wOT * Math.min(1, (ot / m.present) / 60) : 0);
      m.penalty = r2(a.pa * m.absent + a.pl * m.lateDays + a.pe * m.earlyDays);
      m.total = r2(Math.max(0, m.total + m.pOT - m.penalty));
    });
    rerank(res);
    return res;
  };
  E.working = function (m, o) {
    var lines = origWorking(m, o);
    if (m.pOT !== undefined) {
      lines.push(['Overtime minutes / overtime points', L.fmt(m.otMin) + ' / ' + L.fmt(m.pOT)]);
      lines.push(['Penalty points (absent, late, early-out)', L.fmt(m.penalty)]);
      lines.push(['Total after overtime and penalty', L.fmt(m.total)]);
    }
    return lines;
  };

  X.payOptions = function () {
    return {
      halfPay: nv('astar.halfDayPays', 0.5), shortPay: nv('astar.shortDayPays', 0),
      payWO: yv('astar.paidWeeklyOff', true), payHol: yv('astar.paidHoliday', true),
      lateN: Math.max(0, Math.round(nv('astar.lateMarksPerHalfDay', 3))),
      otPaid: yv('astar.otPaid', false), otMult: nv('astar.otMultiple', 2)
    };
  };

  /* ================================================================
     2. DATA CHECK (Check sheet): validation before closing
     ================================================================ */
  /* Pure model: att = attendance rows, emps / shiftsAll / hols = master rows, b = HR.register.build(month). */
  X.checkModel = function (month, att, emps, shiftsAll, hols, b, basis) {
    var d = b.d, days = b.days, first = days[0], last = days[days.length - 1];
    var issues = [], c = {};
    function add(type, r, detail, fix) {
      issues.push({ type: type, date: r.date || '', dateText: r.date && validIso(r.date) ? U.fmtDate(r.date) : (r.date || ''), empCode: r.empCode || '', name: r.name || '', detail: detail, fix: fix });
    }
    function inc(k, n) { c[k] = (c[k] || 0) + (n === undefined ? 1 : n); }
    var liveAtt = live(att);

    /* bad dates (all months) */
    liveAtt.forEach(function (r) {
      if (!validIso(r.date)) { inc('badValue'); add('BAD_DATE', r, 'Attendance date "' + (r.date || '') + '" is not a valid date.', 'Correct the date in the attendance register.'); }
    });
    var inMonth = liveAtt.filter(function (r) { return validIso(r.date) && String(r.date).slice(0, 7) === month; });

    /* duplicates, unknown shift, unknown IDs, bad times, out before in, review rows */
    var seen = {}, unknownIds = {}, unknownShifts = {}, dates = {}, people = {};
    inMonth.forEach(function (r) {
      var code = up(r.empCode), key = code + '|' + r.date;
      dates[r.date] = 1; people[code] = 1;
      if (seen[key]) { inc('dup'); add('DUPLICATE', r, 'More than one record for this employee and date.', 'Keep one record, deactivate or delete the extra one.'); }
      seen[key] = 1;
      if (!d.emps[code]) {
        if (!unknownIds[code]) { unknownIds[code] = { empCode: code, name: r.name || '', shift: r.shift || '', first: r.date, records: 0 }; }
        unknownIds[code].records++;
        if (r.date < unknownIds[code].first) { unknownIds[code].first = r.date; }
      }
      if (blank(r.shift) || !d.shifts[r.shift]) {
        var sc = blank(r.shift) ? '(blank)' : r.shift;
        if (!unknownShifts[sc]) { unknownShifts[sc] = 0; }
        unknownShifts[sc]++; inc('unknownShift');
        add('UNKNOWN_SHIFT', r, 'Shift code "' + sc + '" is not on the Shifts list.', 'Add the shift on Shifts, or correct the code.');
      }
      var badT = false;
      ['inTime', 'outTime'].forEach(function (f) { if (!blank(r[f]) && !validTime(r[f])) { badT = true; } });
      ['inDate', 'outDate'].forEach(function (f) { if (!blank(r[f]) && !validIso(r[f])) { badT = true; } });
      if (badT) { inc('badValue'); add('BAD_VALUE', r, 'IN / OUT date or time cannot be read.', 'Correct the punch in the review queue.'); }
      else if (!blank(r.inTime) && !blank(r.outTime)) {
        var i1 = (dayNo(r.inDate || r.date) - dayNo(r.date)) * 1440 + A.toMin(r.inTime);
        var o1 = (dayNo(r.outDate || r.date) - dayNo(r.date)) * 1440 + A.toMin(r.outTime);
        if (o1 < i1) { inc('outBeforeIn'); add('OUT_BEFORE_IN', r, 'OUT (' + r.outTime + ') is earlier than IN (' + r.inTime + ').', 'Correct the OUT date or time.'); }
      }
      if (r.review === 'Yes') {
        if (r.status === 'NO_PUNCH_REVIEW') { inc('noPunch'); }
        else if (r.status === 'INCOMPLETE_PUNCH') { inc('incomplete'); }
        else { inc('otherReview'); }
        add('REVIEW', r, String(r.status || '') + (r.note ? ': ' + r.note : ''), 'Resolve in Attendance > Review queue.');
      }
      if (shiftIsNight(d, r) && !blank(r.inTime) && blank(r.outTime) && r.date === last) { inc('nightPending'); }
    });
    function shiftIsNight(dd, r) { var s = dd.shifts[r.shift]; return !!(s && s.night); }
    Object.keys(unknownIds).forEach(function (k) {
      var u = unknownIds[k]; inc('unknownId');
      add('UNKNOWN_ID', { empCode: u.empCode, name: u.name, date: u.first }, 'ID is in attendance (' + u.records + ' record(s)) but not in the employee master.', 'Add the employee (button above) or correct the ID.');
    });

    /* missing working days */
    var dateList = Object.keys(dates).sort(), firstDate = dateList[0] || '', lastDate = dateList[dateList.length - 1] || '';
    var missing = [];
    if (dateList.length) {
      var from = basis === 'Month end' ? first : firstDate, to = basis === 'Month end' ? last : lastDate;
      for (var n = dayNo(from); n <= dayNo(to); n++) {
        var iso = A.isoFromDayNo(n);
        if (dates[iso]) { continue; }
        var hol = d.holidays[iso];
        if (hol && hol.type === 'HOLIDAY') { continue; }
        var someoneWorks = d.empList.some(function (e) {
          if (e.active === false) { return false; }
          if ((!blank(e.joinDate) && e.joinDate > iso) || (!blank(e.leftDate) && e.leftDate < iso)) { return false; }
          return !L.isWeeklyOff(iso, e);
        });
        if (someoneWorks) { missing.push(iso); inc('missingDay'); add('MISSING_DAY', { date: iso }, 'No attendance was imported for this working day (' + L.dayName(iso) + ').', 'Import the report for this date, or add it on Holidays as HOLIDAY if the office was closed.'); }
      }
    }

    /* shifts */
    shiftsAll.filter(function (s) { return s.active !== false; }).forEach(function (s) {
      var st = A.toMin(s.start), en = A.toMin(s.end), why = [];
      if (st === null || en === null) { why.push('start or end time unreadable'); }
      else if (en <= st && !s.night) { why.push('End is before Start but the shift is not marked Night'); }
      if (!(Number(s.fullMin) > 0)) { why.push('full-day minutes missing'); }
      if (!(Number(s.halfMin) > 0)) { why.push('half-day minutes missing'); }
      if (Number(s.halfMin) > Number(s.fullMin)) { why.push('half-day minutes are more than full-day minutes'); }
      if (why.length) { inc('shiftProblem'); add('SHIFT_SETUP', { empCode: '', name: 'Shift ' + s.code }, why.join('; ') + '.', 'Correct the shift on Attendance > Shifts.'); }
    });

    /* master data: employees, holidays, leave entries */
    var codeSeen = {};
    live(emps).forEach(function (e) {
      var code = up(e.empCode);
      if (codeSeen[code]) { inc('masterProblem'); add('MASTER', e, 'Employee ID appears more than once in the employee master.', 'Deactivate the duplicate.'); }
      codeSeen[code] = 1;
      if (!blank(e.joinDate) && !validIso(e.joinDate)) { inc('masterProblem'); add('MASTER', e, 'Joining date is not a valid date.', 'Correct it on the employee.'); }
      if (!blank(e.leftDate) && !validIso(e.leftDate)) { inc('masterProblem'); add('MASTER', e, 'Leaving date is not a valid date.', 'Correct it on the employee.'); }
      if (validIso(e.joinDate) && validIso(e.leftDate) && e.leftDate < e.joinDate) { inc('masterProblem'); add('MASTER', e, 'Leaving date is before joining date.', 'Correct the dates.'); }
    });
    var holSeen = {};
    live(hols).forEach(function (x) {
      if (!validIso(x.date)) { inc('masterProblem'); add('MASTER', { name: 'Holiday ' + (x.label || '') }, 'Holiday date "' + (x.date || '') + '" is not a valid date.', 'Correct it on Holidays.'); return; }
      if (holSeen[x.date]) { inc('masterProblem'); add('MASTER', { date: x.date, name: 'Holiday' }, 'Two holiday rows share this date.', 'Delete one row on Holidays.'); }
      holSeen[x.date] = 1;
    });
    d.requests.forEach(function (q) {
      if (!d.emps[q.empCode]) { inc('masterProblem'); add('MASTER', q, 'Leave entry belongs to an ID that is not in the employee master.', 'Correct the leave entry.'); }
      else if (q.fromDate && q.toDate && q.toDate < q.fromDate) { inc('masterProblem'); add('MASTER', q, 'Leave entry ends before it starts.', 'Correct the leave dates.'); }
    });

    /* negative leave balances (current leave year) */
    try {
      var idx = L.index(d), yr = L.yearOf(today());
      d.empList.forEach(function (e) {
        if (e.active === false) { return; }
        d.typeList.forEach(function (t) {
          if (!L.limited(t)) { return; }
          var bal = L.balance(d, idx, e.empCode, t.code, yr);
          if (bal && bal.balance < 0) { inc('negLeave'); add('NEGATIVE_LEAVE', e, t.code + ' balance is ' + L.fmt(bal.balance) + ' days.', 'Correct leave entries or the entitlement.'); }
        });
      });
    } catch (ex) { /* leave setup incomplete: nothing to check */ }

    /* employees with no punch all month (info) */
    b.rows.forEach(function (row) {
      var e = d.emps[row.empCode];
      if (e && e.active !== false && row.punched === 0 && row.scheduled > 0) { inc('noPunchAll'); }
    });

    var wsum = 100;
    try { var o = E.options(); wsum = o.wAtt + o.wPun + o.wFull + o.wStar + o.wEarly + nv('astar.wOT', 0); } catch (ex) { wsum = 100; }
    var weightsOk = Math.abs(wsum - 100) < 0.001;
    function res(n) { return n === 0 ? 'OK' : 'CHECK'; }
    var lines = [
      { n: 1, label: 'Attendance records in the month', count: inMonth.length, result: 'info', todo: '' },
      { n: 2, label: 'Distinct dates imported' + (dateList.length ? ' (' + U.fmtDate(firstDate) + ' to ' + U.fmtDate(lastDate) + ')' : ''), count: dateList.length, result: 'info', todo: '' },
      { n: 3, label: 'Employees with attendance records', count: Object.keys(people).length, result: 'info', todo: '' },
      { n: 4, label: 'Invalid dates, or IN / OUT values that cannot be read', count: c.badValue || 0, result: res(c.badValue || 0), todo: 'Correct the listed records.' },
      { n: 5, label: 'Duplicate employee + date records', count: c.dup || 0, result: res(c.dup || 0), todo: 'Keep one record per employee per date.' },
      { n: 6, label: 'Records with an unknown shift code', count: c.unknownShift || 0, result: res(c.unknownShift || 0), todo: 'Add the shift on Shifts or correct the code.' },
      { n: 7, label: 'Employee IDs not in the employee master', count: c.unknownId || 0, result: res(c.unknownId || 0), todo: 'Add them to the master (button above) or correct the IDs.' },
      { n: 8, label: 'Records where OUT is before IN', count: c.outBeforeIn || 0, result: res(c.outBeforeIn || 0), todo: 'Correct the OUT date or time.' },
      { n: 9, label: 'Missing working days (' + (basis === 'Month end' ? 'to month end' : 'up to last imported date') + ')', count: c.missingDay || 0, result: res(c.missingDay || 0), todo: 'Import the missing date, or mark the day as a holiday.' },
      { n: 10, label: 'Records with a missing IN or OUT (incomplete punch)', count: c.incomplete || 0, result: res(c.incomplete || 0), todo: 'Correct in the review queue.' },
      { n: 11, label: 'No-punch records waiting for review', count: c.noPunch || 0, result: res(c.noPunch || 0), todo: 'Mark leave, absent, weekly off or holiday in the review queue.' },
      { n: 12, label: 'Other records needing review (shift, time, next day)', count: c.otherReview || 0, result: res(c.otherReview || 0), todo: 'Resolve in the review queue.' },
      { n: 13, label: 'Active employees with no punch all month', count: c.noPunchAll || 0, result: 'info', todo: 'Check if they left, were on leave, or the report missed them.' },
      { n: 14, label: 'Shift set-up problems', count: c.shiftProblem || 0, result: res(c.shiftProblem || 0), todo: 'Correct the shift.' },
      { n: 15, label: 'Night-shift records on the last date waiting for the OUT', count: c.nightPending || 0, result: 'info', todo: 'Import the next date, then use Night shift close.' },
      { n: 16, label: 'Employee, holiday or leave data problems', count: c.masterProblem || 0, result: res(c.masterProblem || 0), todo: 'Fix the listed rows.' },
      { n: 17, label: 'Employees with a negative leave balance', count: c.negLeave || 0, result: res(c.negLeave || 0), todo: 'Correct leave entries or the entitlement.' },
      { n: 18, label: 'Monthly score weights total (should be 100): ' + r2(wsum), count: weightsOk ? 0 : 1, result: weightsOk ? 'OK' : 'CHECK', todo: 'Set the weights on Settings (Employee of the month, Attendance Star).' }
    ];
    var bad = lines.filter(function (x) { return x.result === 'CHECK'; }).length;
    var ready = inMonth.length > 0 && bad === 0;
    var why = inMonth.length === 0 ? 'No attendance has been imported for this month.'
      : bad ? 'Fix first: ' + lines.filter(function (x) { return x.result === 'CHECK'; }).map(function (x) { return x.label.replace(/ \(.*$/, '').toLowerCase() + ' (' + x.count + ')'; }).join('; ') + '.'
        : 'All checks are OK. Every expected working day is imported.';
    return { month: month, lines: lines, issues: issues, ready: ready, bad: bad, why: why, counts: c, missing: missing,
      unknownIds: Object.keys(unknownIds).map(function (k) { return unknownIds[k]; }), records: inMonth.length,
      reviewPending: (c.noPunch || 0) + (c.incomplete || 0) + (c.otherReview || 0), pendingNoPunchIncomplete: (c.noPunch || 0) + (c.incomplete || 0) };
  };

  X.runChecks = function (month, build) {
    return Promise.all([D.all('attendance'), D.all('employees'), rAll('shifts'), rAll('holidays'), build || R.build(month)]).then(function (r) {
      return X.checkModel(month, r[0], r[1], r[2], r[3], r[4], String(sv('astar.missingDayBasis', 'Last pasted date')));
    });
  };

  /* Excel macro "AddNewEmployees": create master rows for IDs found in attendance but not in the master. */
  X.addUnknownEmployees = function (model) {
    if (!model.unknownIds.length) { return Promise.resolve(0); }
    var rows = model.unknownIds.map(function (u) {
      return { empCode: u.empCode, name: u.name || u.empCode, shift: u.shift && u.shift !== '(blank)' ? u.shift : '', department: '',
        joinDate: u.first, active: true, remarks: 'Added from attendance data. Please complete the profile.' };
    });
    return D.saveMany('employees', rows, { reason: 'Added from attendance check', label: function (r) { return r.empCode + ' - ' + r.name; } })
      .then(function () { return rows.length; });
  };

  function checkScreen(container) {
    container.innerHTML = '';
    var holder = h('div', {}, []), mon = R.monthBox();
    function show() {
      if (!R.validMonth(mon.value)) { return; }
      holder.innerHTML = 'Checking…';
      X.runChecks(mon.value).then(function (m) {
        holder.innerHTML = '';
        holder.appendChild(h('div', { style: { padding: '12px 16px', borderRadius: '8px', margin: '10px 0', fontWeight: 'bold',
          background: m.ready ? '#e3f6e5' : '#fde8e8', border: '1px solid ' + (m.ready ? '#7cc38a' : '#e29a9a') } },
          [m.records === 0 ? 'NO - NOTHING IMPORTED' : m.ready ? 'YES - READY' : 'NO - NOT READY', h('div', { style: { fontWeight: 'normal', marginTop: '4px' }, text: m.why })]));
        var bar = [];
        if (m.unknownIds.length) {
          bar.push(h('button', { class: 'btn', text: 'Add ' + m.unknownIds.length + ' unknown employee(s) to the master', onClick: function () {
            HR.ui.confirm({ title: 'Add employees', message: 'Create ' + m.unknownIds.length + ' employee record(s) from the attendance data (name and shift as reported, joining date = first attendance date, no department). Complete their profiles afterwards.', confirmLabel: 'Add' })
              .then(function (a) { if (a && a.ok) { return X.addUnknownEmployees(m).then(function (n) { HR.ui.toast(n + ' employee(s) added.'); show(); }); } })
              .catch(fail);
          } }), ' ');
        }
        bar.push(h('button', { class: 'btn', text: 'Open review queue', onClick: function () { go('#/attendance_review/queue'); } }), ' ',
          h('button', { class: 'btn', text: 'Import attendance', onClick: function () { go('#/attendance/upload'); } }), ' ',
          h('button', { class: 'btn', text: 'Month-end closing', onClick: function () { go('#/astar/close'); } }));
        holder.appendChild(h('p', {}, bar));
        var b1 = box(holder), b2 = box(holder);
        T(b1, 'What was checked', [N('n', '#'), C('label', 'What was checked'), N('count', 'Count'), C('result', 'Result'), C('todo', 'What to do')],
          m.lines, 'data_check_' + m.month, { search: ['label'], sort: { key: 'n', dir: 'asc' } });
        T(b2, 'Problem list (' + m.issues.length + ')', [C('type', 'Type'), C('dateText', 'Date'), C('empCode', 'ID'), C('name', 'Name'), C('detail', 'Problem'), C('fix', 'What to do')],
          m.issues, 'data_check_problems_' + m.month, { filters: [{ key: 'type', label: 'Type', options: 'auto' }], search: ['empCode', 'name', 'detail'] });
      }).catch(function (e) { errIn(holder, e); });
    }
    container.appendChild(h('div', {}, [
      h('p', { text: 'Validation panel (Check sheet). Run it after every import and before closing the month. CHECK means something needs attention before the numbers can be trusted. The missing-day rule is set in Settings > Attendance Star.' }),
      h('p', {}, ['Month ', mon, ' ', h('button', { class: 'btn', text: 'Run check', onClick: show })]), holder]));
  }

  /* ================================================================
     3. PAYROLL INPUTS and CSV (Payroll_Summary / Payroll_CSV sheets)
     ================================================================ */
  X.PAY_COLS = ['emp_id', 'name', 'month', 'days_in_month', 'working_days', 'present_days', 'half_days', 'short_hours_days',
    'paid_leave_days', 'unpaid_leave_days', 'absent_days', 'weekly_offs', 'holidays', 'not_employed_days', 'unresolved_days',
    'not_pasted_days', 'late_count', 'late_penalty_days', 'ot_hours', 'ot_pay_hours', 'paid_days', 'lop_days', 'check', 'status',
    'half_leave_worked_days'];

  X.payroll = function (b, o) {
    var out = [], days = b.days.length;
    Object.keys(b.byEmp).forEach(function (code) {
      var x = b.byEmp[code], row = x.row, notEmp = 0, leaveRest = 0, otMin = 0;
      x.cells.forEach(function (c) {
        if (c.kind === 'NA') { notEmp++; }
        if (c.kind === 'LEAVE' && c.leave && L.yes(c.leave.half)) { leaveRest += 0.5; }
        if (c.rec) { otMin += X.otMin(c.rec, b.d.shifts[c.rec.shift]); }
      });
      var latePen = o.lateN > 0 ? Math.floor(row.lateCount / o.lateN) * 0.5 : 0;
      var paid = row.present + row.half * o.halfPay + row.short * o.shortPay + row.paidLeave + leaveRest +
        (o.payWO ? row.weeklyOff : 0) + (o.payHol ? row.holiday : 0) - latePen;
      paid = r2(Math.max(0, paid));
      var lop = r2(days - notEmp - paid);
      var parts = row.present + row.half + row.short + row.paidLeave + row.unpaidLeave + leaveRest + row.absent + row.weeklyOff +
        row.holiday + notEmp + row.review + row.noRecord;
      var check = Math.abs(parts - days) < 0.001 && lop >= -0.001 ? 'OK' : 'MISMATCH';
      var unresolved = row.review + row.noRecord;
      var otH = r2(otMin / 60);
      out.push({ emp_id: code, name: x.emp.name, department: x.emp.department || '', month: b.month, days_in_month: days,
        working_days: row.scheduled, present_days: row.present, half_days: row.half, short_hours_days: row.short,
        paid_leave_days: r2(row.paidLeave), unpaid_leave_days: r2(row.unpaidLeave), absent_days: row.absent, weekly_offs: row.weeklyOff,
        holidays: row.holiday, not_employed_days: notEmp, unresolved_days: row.review, not_pasted_days: row.noRecord,
        late_count: row.lateCount, late_penalty_days: latePen, ot_hours: otH, ot_pay_hours: o.otPaid ? r2(otH * o.otMult) : 0,
        paid_days: paid, lop_days: lop < 0 ? 0 : lop, check: check, status: unresolved > 0 ? 'UNRESOLVED' : 'OK',
        half_leave_worked_days: leaveRest });
    });
    out.sort(function (a, c) { return U.collator.compare(a.emp_id, c.emp_id); });
    return out;
  };

  X.payCsv = function (rows) {
    var lines = [X.PAY_COLS.join(',')];
    rows.forEach(function (r) { lines.push(X.PAY_COLS.map(function (k) { return csvCell(r[k]); }).join(',')); });
    return lines.join('\r\n');
  };

  function payrollScreen(container) {
    var onlyOk = h('input', {});
    onlyOk.type = 'checkbox';
    monthPage(container, 'Attendance-based payroll inputs (paid days, loss-of-pay days, late penalty, overtime). It prepares payable days only; salary heads and deductions are worked out in the Payroll module. ' +
      'Rules come from Settings > Attendance Star (paid weekly off and holiday, half-day pay, late marks per half day, overtime).', function (holder, b) {
      var o = X.payOptions(), rows = X.payroll(b, o);
      var mism = rows.filter(function (r) { return r.check !== 'OK'; }).length, unres = rows.filter(function (r) { return r.status !== 'OK'; }).length;
      holder.appendChild(h('p', { text: 'Employees: ' + rows.length + '   |   Mismatches: ' + mism + '   |   With unresolved days: ' + unres +
        '   |   Total paid days: ' + L.fmt(rows.reduce(function (s, r) { return s + r.paid_days; }, 0)) +
        '   |   Total LOP days: ' + L.fmt(rows.reduce(function (s, r) { return s + r.lop_days; }, 0)) }));
      holder.appendChild(h('p', { class: 'hint', text: 'Rules in use: weekly off ' + (o.payWO ? 'paid' : 'LOP') + ', holiday ' + (o.payHol ? 'paid' : 'LOP') +
        ', half day pays ' + o.halfPay + ', short-hours day pays ' + o.shortPay + ', ' + (o.lateN ? o.lateN + ' late marks = 1 half day' : 'late rule off') +
        ', overtime ' + (o.otPaid ? 'paid at ' + o.otMult + 'x' : 'shown only') + '. A half-day leave counts 0.5 leave and 0.5 worked.' }));
      holder.appendChild(h('p', {}, [
        h('button', { class: 'btn', text: 'Download payroll CSV (all)', onClick: function () { download('payroll_' + b.month + '.csv', X.payCsv(rows), 'text/csv', true); } }), ' ',
        h('button', { class: 'btn', text: 'Download CSV (only OK rows)', onClick: function () {
          var ok = rows.filter(function (r) { return r.check === 'OK' && r.status === 'OK'; });
          download('payroll_' + b.month + '_ok.csv', X.payCsv(ok), 'text/csv', true);
          HR.ui.toast(ok.length + ' of ' + rows.length + ' rows exported.');
        } })]));
      var cols = [C('emp_id', 'ID'), C('name', 'Name'), C('department', 'Department')].concat(
        ['days_in_month:Days', 'working_days:Working', 'present_days:Full', 'half_days:Half', 'short_hours_days:Short', 'paid_leave_days:Paid leave',
          'unpaid_leave_days:Unpaid leave', 'absent_days:Absent', 'weekly_offs:WO', 'holidays:Holiday', 'not_employed_days:Not employed',
          'unresolved_days:Unresolved', 'not_pasted_days:Not imported', 'late_count:Late', 'late_penalty_days:Late penalty days', 'ot_hours:OT hours',
          'ot_pay_hours:OT pay hours', 'paid_days:PAID DAYS', 'lop_days:LOP DAYS'].map(function (s) { var p = s.split(':'); return N(p[0], p[1]); }),
        [C('check', 'Check'), C('status', 'Status')]);
      T(holder, 'Payroll inputs ' + L.monthLabel(b.month), cols, rows.map(function (r) { r.empCode = r.emp_id; return r; }), 'payroll_inputs_' + b.month,
        { filters: deptFilter().concat([{ key: 'status', label: 'Status', options: 'auto' }, { key: 'check', label: 'Check', options: 'auto' }]), sort: { key: 'emp_id', dir: 'asc' }, search: ['emp_id', 'name'] });
    });
  }

  /* ================================================================
     4. HISTORY: archive a closed month, Employee of the Month history, validation
     ================================================================ */
  function histLabel(r) { return 'Archive ' + r.month + ' ' + r.empCode; }
  function eomLabel(r) { return 'EOM history ' + r.month; }

  X.archiveRows = function (b, res) {
    var stamp = today();
    return res.rows.filter(function (m) { return m.expected > 0 || m.present > 0; }).map(function (m) {
      var x = b.byEmp[m.empCode];
      return { key: b.month + '|' + m.empCode, month: b.month, monthText: L.monthLabel(b.month), empCode: m.empCode, name: m.name,
        department: m.department, days: m.days, expected: m.expected, present: m.present, full: m.full, half: m.half, short: m.short,
        absent: m.absent, leave: m.leave, weeklyOff: m.weeklyOff, holiday: m.holiday, inDays: m.inDays, lateDays: m.lateDays,
        earlyDays: m.earlyDays, lateMin: x ? x.row.lateMin : 0, stars: m.stars, score: m.total, rank: m.rank, eligible: m.eligible ? 'Yes' : 'No',
        attPct: m.attPct, payable: x ? x.row.payable : '', archivedOn: stamp };
    });
  };

  X.archiveMonth = function (month) {
    return Promise.all([R.build(month), rAll(S_WIN), sAll(S_HIST)]).then(function (r) {
      var b = r[0];
      if (live(r[2]).some(function (x) { return x.month === month; })) {
        throw new Error('Month ' + L.monthLabel(month) + ' is already archived. Remove the archive first if you need to replace it.');
      }
      var res = E.month(b), rows = X.archiveRows(b, res);
      if (!rows.length) { throw new Error('Nothing to archive: there is no attendance for ' + L.monthLabel(month) + '.'); }
      var saved = live(r[1]).filter(function (w) { return w.month === month; })[0];
      var ranked = res.rows.filter(function (m) { return m.eligible; });
      var win = saved ? { empCode: saved.empCode, name: saved.name, score: saved.total, note: saved.note || '', source: 'Confirmed' }
        : ranked[0] ? { empCode: ranked[0].empCode, name: ranked[0].name, score: ranked[0].total, note: '', source: 'Rank 1' } : null;
      var runners = ranked.filter(function (m) { return !win || m.empCode !== win.empCode; }).slice(0, 2);
      return sSaveMany(S_HIST, rows, { reason: 'Archive ' + L.monthLabel(month), label: histLabel }).then(function () {
        if (!win) { return rows.length; }
        var eom = { month: month, monthText: L.monthLabel(month), winnerId: win.empCode, winnerName: win.name, score: win.score, note: win.note,
          source: win.source, runnerUp1: runners[0] ? runners[0].empCode + ' ' + runners[0].name : '',
          runnerUp2: runners[1] ? runners[1].empCode + ' ' + runners[1].name : '', archivedOn: today() };
        return sSave(S_EOM, eom, { reason: 'Archive ' + L.monthLabel(month), label: eomLabel }).then(function () { return rows.length; });
      });
    });
  };

  X.removeArchive = function (month, reason) {
    return Promise.all([sAll(S_HIST), sAll(S_EOM)]).then(function (r) {
      var rows = r[0].filter(function (x) { return x.month === month; }), eom = r[1].filter(function (x) { return x.month === month; });
      return sDelete(S_HIST, rows, { reason: reason, label: histLabel }).then(function () {
        return eom.length ? sDelete(S_EOM, eom, { reason: reason, label: eomLabel }) : null;
      });
    });
  };

  /* Repeat-winner figures from EOM history rows (EOM_History sheet) */
  X.eomStats = function (eom) {
    var rows = live(eom).slice().sort(function (a, c) { return a.month < c.month ? -1 : a.month > c.month ? 1 : 0; }), wins = {}, out = [], prev = '';
    rows.forEach(function (x) {
      wins[x.winnerId] = (wins[x.winnerId] || 0) + 1;
      out.push({ month: x.month, monthText: x.monthText || L.monthLabel(x.month), winnerId: x.winnerId, winnerName: x.winnerName, score: x.score,
        source: x.source || '', runnerUp1: x.runnerUp1 || '', runnerUp2: x.runnerUp2 || '', note: x.note || '', winsToDate: wins[x.winnerId],
        sameAsLast: prev && prev === x.winnerId && rows.length ? 'Yes' : 'No' });
      prev = x.winnerId;
    });
    var distinct = Object.keys(wins).length, twice = Object.keys(wins).filter(function (k) { return wins[k] >= 2; }).length;
    return { rows: out, months: rows.length, distinct: distinct, repeat: twice, wins: wins };
  };

  /* Validate history: duplicate rows, archive vs live rebuild, winner vs archive. Returns list of {month, check, result, note}. */
  X.validateHistory = function () {
    return Promise.all([sAll(S_HIST), sAll(S_EOM)]).then(function (r) {
      var hist = live(r[0]), eom = live(r[1]), months = {}, out = [], key = {};
      hist.forEach(function (x) {
        months[x.month] = 1;
        if (key[x.key]) { out.push({ month: x.month, check: 'Duplicate archive row', result: 'CHECK', note: x.empCode + ' is archived more than once.' }); }
        key[x.key] = 1;
      });
      var list = Object.keys(months).sort();
      eom.forEach(function (e) {
        var row = hist.filter(function (x) { return x.month === e.month && x.empCode === e.winnerId; })[0];
        if (!row) { out.push({ month: e.month, check: 'Winner in archive', result: 'CHECK', note: 'Winner ' + e.winnerId + ' has no archive row for this month.' }); }
        else if (e.source !== 'Confirmed' && row.rank !== 1) { out.push({ month: e.month, check: 'Winner is rank 1', result: 'CHECK', note: 'Winner ' + e.winnerId + ' has rank ' + row.rank + ' and was not confirmed by hand.' }); }
        else { out.push({ month: e.month, check: 'Winner matches archive', result: 'OK', note: e.winnerId + ' ' + e.winnerName }); }
      });
      return list.reduce(function (p, m) {
        return p.then(function () {
          return R.build(m).then(function (b) {
            var rec = 0; Object.keys(b.byEmp).forEach(function (c) { rec += b.byEmp[c].row.punched; });
            if (!rec) { out.push({ month: m, check: 'Archive vs live data', result: 'info', note: 'Live attendance for this month is no longer present, so it cannot be compared.' }); return; }
            var res = E.month(b), by = {}, bad = [];
            res.rows.forEach(function (x) { by[x.empCode] = x; });
            hist.filter(function (x) { return x.month === m; }).forEach(function (a) {
              var x = by[a.empCode];
              if (!x) { bad.push(a.empCode + ' missing live'); return; }
              if (x.present !== a.present || x.full !== a.full || x.lateDays !== a.lateDays || x.stars !== a.stars || Math.abs(x.total - a.score) > 0.01) { bad.push(a.empCode); }
            });
            out.push({ month: m, check: 'Archive vs live data', result: bad.length ? 'CHECK' : 'OK',
              note: bad.length ? bad.length + ' employee(s) differ: ' + bad.slice(0, 8).join(', ') + (bad.length > 8 ? '…' : '') + '. Live data changed after archiving.' : 'Archive equals a fresh calculation.' });
          });
        });
      }, Promise.resolve()).then(function () { return out; });
    });
  };

  function historyScreen(container) {
    container.innerHTML = '';
    var holder = h('div', {}, []), mon = R.monthBox();
    function refresh() {
      holder.innerHTML = 'Loading…';
      Promise.all([sAll(S_HIST), sAll(S_EOM)]).then(function (r) {
        holder.innerHTML = '';
        if (fbNote()) { holder.appendChild(fbNote()); }
        var hist = live(r[0]), st = X.eomStats(r[1]), byM = {};
        hist.forEach(function (x) { (byM[x.month] = byM[x.month] || []).push(x); });
        var months = Object.keys(byM).sort().reverse().map(function (m) {
          var e = st.rows.filter(function (x) { return x.month === m; })[0];
          return { month: m, monthText: L.monthLabel(m), employees: byM[m].length, winner: e ? e.winnerId + ' ' + e.winnerName : '', score: e ? e.score : '',
            archivedOn: byM[m][0].archivedOn || '' };
        });
        var b1 = box(holder), b2 = box(holder), b3 = box(holder), b4 = box(holder);
        b1.appendChild(h('p', { text: 'Archived months: ' + months.length + '. Employee of the Month recorded: ' + st.months + ' month(s), ' + st.distinct +
          ' different winner(s), ' + st.repeat + ' employee(s) won 2 or more times.' }));
        T(b2, 'Archived months', [C('monthText', 'Month'), N('employees', 'Employees'), C('winner', 'Employee of the Month'), N('score', 'Score'), C('archivedOn', 'Archived on')],
          months, 'archived_months', { search: ['monthText', 'winner'] });
        b2.appendChild(h('p', {}, [h('button', { class: 'btn danger', text: 'Remove archive of the month chosen above', onClick: function () {
          if (!R.validMonth(mon.value)) { return; }
          var m = mon.value;
          HR.ui.confirm({ title: 'Remove archive', danger: true, askReason: true, confirmLabel: 'Remove',
            message: 'Remove the archived records of ' + L.monthLabel(m) + '? The month can be archived again afterwards.' }).then(function (a) {
            if (!a || !a.ok) { return; }
            if (blank(a.reason)) { HR.ui.toast('Please enter a reason.', 'err'); return; }
            return X.removeArchive(m, a.reason).then(function () { HR.ui.toast('Archive removed.'); refresh(); });
          }).catch(fail);
        } })]));
        T(b3, 'Employee of the Month history', [C('monthText', 'Month'), C('winnerId', 'Winner ID'), C('winnerName', 'Winner'), N('score', 'Score'), C('source', 'Source'),
          C('runnerUp1', 'Runner-up 1'), C('runnerUp2', 'Runner-up 2'), N('winsToDate', 'Wins to date'), C('sameAsLast', 'Same as last month?'), C('note', 'Note')],
          st.rows.slice().reverse(), 'eom_history', { search: ['winnerId', 'winnerName'] });
        b4.appendChild(h('p', {}, [h('button', { class: 'btn', text: 'Validate history (rollup check)', onClick: function () {
          b4.innerHTML = 'Validating…';
          X.validateHistory().then(function (rows) {
            b4.innerHTML = '';
            var bad = rows.filter(function (x) { return x.result === 'CHECK'; }).length;
            b4.appendChild(h('p', { text: rows.length ? (bad ? bad + ' problem(s) found.' : 'All checks passed.') : 'Nothing archived yet.' }));
            if (rows.length) { T(b4, 'History validation', [C('month', 'Month'), C('check', 'Check'), C('result', 'Result'), C('note', 'Note')], rows, 'history_validation', { search: ['month', 'check', 'note'] }); }
          }).catch(fail);
        } })]));
      }).catch(function (e) { errIn(holder, e); });
    }
    container.appendChild(h('div', {}, [
      h('p', { text: 'Archived months are stored separately from the live attendance, so they stay the same even if the live data is changed later. Archive a month after it is closed (Month-end closing).' }),
      h('p', {}, ['Month ', mon, ' ', h('button', { class: 'btn', text: 'Archive this month', onClick: function () {
        if (!R.validMonth(mon.value)) { return; }
        var m = mon.value;
        X.runChecks(m).then(function (chk) {
          return HR.ui.confirm({ title: 'Archive ' + L.monthLabel(m), confirmLabel: 'Archive',
            message: (chk.ready ? 'The data check is clean. ' : 'WARNING: the data check is not clean (' + chk.why + ') ') +
              'This copies every employee\'s monthly figures and the Employee of the Month into the history.' });
        }).then(function (a) {
          if (!a || !a.ok) { return; }
          return X.archiveMonth(m).then(function (n) { HR.ui.toast(n + ' employee rows archived.'); refresh(); });
        }).catch(fail);
      } })]), holder]));
    refresh();
  }

  /* ================================================================
     5. YEAR / QUARTER / CUSTOM REPORT and EMPLOYEE TREND (Year_Rollup sheet)
     ================================================================ */
  X.period = function (type, year, startMonth, from, to) {
    if (type === 'Custom') { return { from: from || '', to: to || '' }; }
    var s = year + '-' + U.pad(startMonth);
    if (type === 'Year') { return { from: s, to: addMonth(s, 11) }; }
    var f = addMonth(s, 3 * (Number(type.slice(1)) - 1));
    return { from: f, to: addMonth(f, 2) };
  };

  /* hist = astar_history rows, eom = astar_eom rows. from/to = 'YYYY-MM' ('' = open). */
  X.rollup = function (hist, eom, from, to) {
    var rows = live(hist).filter(function (x) { return (!from || x.month >= from) && (!to || x.month <= to); });
    var wins = {}, byEmp = {}, byMonth = {};
    live(eom).forEach(function (e) { if ((!from || e.month >= from) && (!to || e.month <= to)) { wins[e.winnerId] = (wins[e.winnerId] || 0) + 1; } });
    rows.forEach(function (x) {
      var e = byEmp[x.empCode] = byEmp[x.empCode] || { empCode: x.empCode, name: x.name, department: x.department, months: 0, expected: 0, present: 0, full: 0,
        half: 0, absent: 0, leave: 0, inDays: 0, lateDays: 0, earlyDays: 0, stars: 0, scoreSum: 0, best: 0, payable: 0 };
      e.name = x.name; e.department = x.department;
      e.months++; e.expected += x.expected; e.present += x.present; e.full += x.full; e.half += x.half; e.absent += x.absent; e.leave += x.leave;
      e.inDays += x.inDays || 0; e.lateDays += x.lateDays; e.earlyDays += x.earlyDays; e.stars += x.stars; e.scoreSum += Number(x.score) || 0;
      e.best = Math.max(e.best, Number(x.score) || 0); e.payable += Number(x.payable) || 0;
      var m = byMonth[x.month] = byMonth[x.month] || { month: x.month, monthText: L.monthLabel(x.month), employees: 0, expected: 0, credit: 0, lateDays: 0, inDays: 0, scoreSum: 0 };
      m.employees++; m.expected += x.expected; m.credit += x.full + 0.5 * x.half; m.lateDays += x.lateDays; m.inDays += x.inDays || 0; m.scoreSum += Number(x.score) || 0;
    });
    var emps = Object.keys(byEmp).map(function (k) {
      var e = byEmp[k];
      e.attPct = pct(e.full + 0.5 * e.half, e.expected); e.onTimePct = pct(e.inDays - e.lateDays, e.inDays);
      e.avgScore = r2(e.scoreSum / e.months); e.best = r2(e.best); e.wins = wins[k] || 0; e.payable = r2(e.payable);
      return e;
    }).sort(function (a, c) { return (c.avgScore - a.avgScore) || U.collator.compare(a.empCode, c.empCode); });
    emps.forEach(function (e, i) { e.order = i + 1; });
    var months = Object.keys(byMonth).sort().map(function (k) {
      var m = byMonth[k]; m.attPct = pct(m.credit, m.expected); m.onTimePct = pct(m.inDays - m.lateDays, m.inDays); m.avgScore = r2(m.scoreSum / m.employees); return m;
    });
    return { emps: emps, months: months };
  };

  function rollupScreen(container) {
    container.innerHTML = '';
    var holder = h('div', {}, []);
    var type = h('select', {}, ['Year', 'Q1', 'Q2', 'Q3', 'Q4', 'Custom'].map(function (t) { return opt(t, t === 'Year' ? 'Year' : t === 'Custom' ? 'Custom' : t + ' (3 months)'); }));
    var year = h('input', {}), sm = h('input', {}), from = h('input', {}), to = h('input', {});
    year.type = 'number'; year.style.width = '80px'; year.value = String(new Date().getFullYear());
    sm.type = 'number'; sm.min = '1'; sm.max = '12'; sm.style.width = '60px'; sm.value = String(L.startMonth ? L.startMonth() : 1);
    from.type = 'month'; to.type = 'month';
    function show() {
      var p = X.period(type.value, Number(year.value), Math.min(12, Math.max(1, Number(sm.value) || 1)), from.value, to.value);
      holder.innerHTML = 'Building…';
      Promise.all([sAll(S_HIST), sAll(S_EOM)]).then(function (r) {
        holder.innerHTML = '';
        if (fbNote()) { holder.appendChild(fbNote()); }
        var res = X.rollup(r[0], r[1], p.from, p.to), have = {};
        res.months.forEach(function (m) { have[m.month] = 1; });
        var gaps = p.from && p.to ? monthRange(p.from, p.to).filter(function (m) { return !have[m]; }) : [];
        holder.appendChild(h('p', { text: 'Period: ' + (p.from ? L.monthLabel(p.from) : 'first month') + ' to ' + (p.to ? L.monthLabel(p.to) : 'last month') + '. Months archived: ' + res.months.length +
          '. Employees: ' + res.emps.length + (gaps.length ? '. NOT archived yet: ' + gaps.map(L.monthLabel).join(', ') : '.') }));
        var b1 = box(holder), b2 = box(holder);
        T(b1, 'Month by month', [C('monthText', 'Month'), N('employees', 'Employees'), N('attPct', 'Attendance %'), N('onTimePct', 'On-time %'), N('lateDays', 'Late days'), N('avgScore', 'Average score')],
          res.months, 'period_months', { search: ['monthText'] });
        T(b2, 'Employees', [N('order', '#'), C('empCode', 'ID'), C('name', 'Name'), C('department', 'Department'), N('months', 'Months'), N('expected', 'Expected days'),
          N('present', 'Days present'), N('full', 'Full days'), N('half', 'Half days'), N('absent', 'Absent'), N('attPct', 'Attendance %'), N('onTimePct', 'On-time %'),
          N('lateDays', 'Late days'), N('earlyDays', 'Early-out days'), N('stars', 'Star days'), N('avgScore', 'Average score'), N('best', 'Best score'), N('wins', 'EOM wins')],
          res.emps, 'period_employees', { filters: deptFilter(), sort: { key: 'order', dir: 'asc' } });
      }).catch(function (e) { errIn(holder, e); });
    }
    container.appendChild(h('div', {}, [
      h('p', { text: 'Totals, averages and trend from the archived months. Year and quarters follow the start month below. Custom with both months blank = all history.' }),
      h('p', {}, ['Period ', type, ' Year (the year it starts in) ', year, ' Year starts in month (1-12) ', sm, ' Custom from ', from, ' to ', to, ' ',
        h('button', { class: 'btn', text: 'Show', onClick: show })]), holder]));
  }

  function trendScreen(container) {
    container.innerHTML = '';
    var holder = h('div', {}, []), sel = h('select', {}, []), from = h('input', {}), to = h('input', {}), liveBox = h('input', {});
    from.type = 'month'; to.type = 'month'; liveBox.type = 'checkbox';
    to.value = today().slice(0, 7); from.value = addMonth(to.value, -11);
    HR.data.all('employees').then(function (list) {
      live(list).sort(function (a, c) { return U.collator.compare(String(a.empCode), String(c.empCode)); })
        .forEach(function (e) { sel.appendChild(opt(up(e.empCode), e.empCode + ' - ' + e.name)); });
    });
    function show() {
      if (!sel.value || !from.value || !to.value || from.value > to.value) { HR.ui.toast('Choose an employee and a valid month range.', 'err'); return; }
      holder.innerHTML = 'Building…';
      var months = monthRange(from.value, to.value);
      sAll(S_HIST).then(function (hist) {
        var mine = {};
        live(hist).filter(function (x) { return x.empCode === sel.value; }).forEach(function (x) { mine[x.month] = x; });
        return months.reduce(function (p, m) {
          return p.then(function (acc) {
            if (mine[m]) { acc.push({ month: m, source: 'Archive', r: mine[m] }); return acc; }
            if (!liveBox.checked) { return acc; }
            return R.build(m).then(function (b) {
              var x = b.byEmp[sel.value]; if (!x) { return acc; }
              var res = E.month(b), mm = res.rows.filter(function (q) { return q.empCode === sel.value; })[0];
              if (mm && (mm.expected > 0 || mm.present > 0)) {
                acc.push({ month: m, source: 'Live', r: { expected: mm.expected, present: mm.present, full: mm.full, half: mm.half, lateDays: mm.lateDays, earlyDays: mm.earlyDays,
                  stars: mm.stars, score: mm.total, rank: mm.rank, inDays: mm.inDays, attPct: mm.attPct } });
              }
              return acc;
            });
          });
        }, Promise.resolve([]));
      }).then(function (list) {
        holder.innerHTML = '';
        if (!list.length) { holder.appendChild(h('p', { text: 'No archived months for this employee in the range. Archive months first, or tick "include months not archived".' })); return; }
        var rows = list.map(function (x) {
          var r = x.r;
          return { month: x.month, monthText: L.monthLabel(x.month), source: x.source, expected: r.expected, present: r.present, full: r.full, lateDays: r.lateDays,
            earlyDays: r.earlyDays, stars: r.stars, score: r.score, rank: r.rank, attPct: r.attPct !== undefined ? r.attPct : pct(r.full + 0.5 * r.half, r.expected),
            onTime: pct((r.inDays || 0) - r.lateDays, r.inDays || 0) };
        });
        var sc = rows.map(function (x) { return Number(x.score) || 0; }), n = sc.length, k = Math.min(3, Math.floor(n / 2));
        function avg(a) { return a.length ? a.reduce(function (s, v) { return s + v; }, 0) / a.length : 0; }
        var trend = k >= 1 ? (avg(sc.slice(-k)) - avg(sc.slice(0, k)) > 1 ? 'Improving' : avg(sc.slice(-k)) - avg(sc.slice(0, k)) < -1 ? 'Declining' : 'Steady') : 'Not enough months';
        holder.appendChild(h('p', { text: rows.length + ' month(s). Average score ' + r2(avg(sc)) + '. Trend (last ' + (k || '-') + ' vs first ' + (k || '-') + ' months): ' + trend + '.' }));
        var bars = h('div', {}, rows.map(function (x) {
          return h('div', { style: { display: 'flex', alignItems: 'center', margin: '2px 0' } }, [
            h('span', { text: x.monthText, style: { width: '80px', fontSize: '12px' } }),
            h('div', { style: { height: '12px', width: Math.max(1, Math.min(100, Number(x.score) || 0)) * 3 + 'px', background: '#4a7bd0', borderRadius: '3px' } }, []),
            h('span', { text: ' ' + L.fmt(x.score), style: { marginLeft: '6px', fontSize: '12px' } })]);
        }));
        holder.appendChild(bars);
        var b1 = box(holder);
        T(b1, 'Trend of ' + sel.value, [C('monthText', 'Month'), C('source', 'Source'), N('expected', 'Expected'), N('present', 'Present'), N('full', 'Full'), N('attPct', 'Attendance %'),
          N('onTime', 'On-time %'), N('lateDays', 'Late days'), N('earlyDays', 'Early-out days'), N('stars', 'Stars'), N('score', 'Score'), N('rank', 'Rank')], rows, 'trend_' + sel.value, { search: ['monthText'] });
      }).catch(function (e) { errIn(holder, e); });
    }
    container.appendChild(h('div', {}, [
      h('p', { text: 'Month-by-month attendance performance of one employee, from the archive. Tick the box to also calculate months that are not archived yet.' }),
      h('p', {}, ['Employee ', sel, ' From ', from, ' To ', to, ' ', liveBox, ' include months not archived ', h('button', { class: 'btn', text: 'Show', onClick: show })]), holder]));
  }

  /* ================================================================
     6. PUNCTUALITY & DISCIPLINE (top 10 lists) and DEPARTMENT DASHBOARD
     ================================================================ */
  X.punctualityRows = function (b, res) {
    var att = {};
    res.rows.forEach(function (m) { att[m.empCode] = m; });
    return b.rows.map(function (r) {
      var m = att[r.empCode] || {};
      return { empCode: r.empCode, name: r.name, department: r.department, punched: r.punched, lateCount: r.lateCount, lateMin: r.lateMin,
        avgLate: r.lateCount ? Math.round(r.lateMin / r.lateCount) : '', earlyCount: r.earlyCount, earlyMin: r.earlyMin,
        avgEarly: r.earlyCount ? Math.round(r.earlyMin / r.earlyCount) : '', lateRate: pct(r.lateCount, r.punched), earlyRate: pct(r.earlyCount, r.punched),
        onTime: pct(r.punched - r.lateCount, r.punched), attPct: m.attPct !== undefined ? m.attPct : '', stars: m.stars !== undefined ? m.stars : '' };
    });
  };

  function disciplineScreen(container) {
    monthPage(container, 'Who is late or leaves early most often, how that compares with their attendance, and the repeat offenders. The list size and repeat limits are in Settings > Attendance Star.', function (holder, b) {
      var topN = Math.max(1, Math.round(nv('astar.topN', 10))), rep = Math.max(1, Math.round(nv('astar.repeatLimit', 3))), res = E.month(b), rows = X.punctualityRows(b, res);
      var late = rows.filter(function (r) { return r.lateCount > 0; }).sort(function (a, c) { return (c.lateCount - a.lateCount) || (c.lateMin - a.lateMin) || U.collator.compare(a.empCode, c.empCode); });
      var early = rows.filter(function (r) { return r.earlyCount > 0; }).sort(function (a, c) { return (c.earlyCount - a.earlyCount) || (c.earlyMin - a.earlyMin) || U.collator.compare(a.empCode, c.empCode); });
      var totP = rows.reduce(function (s, r) { return s + r.punched; }, 0), totL = rows.reduce(function (s, r) { return s + r.lateCount; }, 0), totE = rows.reduce(function (s, r) { return s + r.earlyCount; }, 0);
      holder.appendChild(h('p', { text: 'Company on-time rate ' + L.fmt(pct(totP - totL, totP)) + '%. Early-out rate ' + L.fmt(pct(totE, totP)) + '%. Repeat latecomers (' + rep + ' or more late days): ' +
        rows.filter(function (r) { return r.lateCount >= rep; }).length + '. Repeat early-leavers (' + rep + ' or more): ' + rows.filter(function (r) { return r.earlyCount >= rep; }).length + '.' }));
      late.forEach(function (r, i) { r.order = i + 1; r.repeat = r.lateCount >= rep ? 'Repeat' : ''; });
      early.forEach(function (r, i) { r.order = i + 1; r.repeat = r.earlyCount >= rep ? 'Repeat' : ''; });
      var b1 = box(holder), b2 = box(holder), b3 = box(holder);
      b1.appendChild(h('h3', { text: '1. Late Arrival Report' }));
      b1.appendChild(note('Identifies employees who arrive after their scheduled shift start. The list is ranked by the number of late days; use it to spot recurring late arrivals.'));
      b1.appendChild(note('How to read: Late days = number of late check-ins; Total late = accumulated delay; Avg late (min) = average delay per late day; On-time % = days without a late check-in as a share of days with an IN punch; Attendance % = attendance for the selected month; Repeat = late on the configured repeat-limit number of days or more.'));
      T(b1, 'Employees with Frequent Late Arrivals — Top ' + topN, [N('order', '#'), C('empCode', 'ID'), C('name', 'Name'), C('department', 'Department'), N('lateCount', 'Late days'), HM('lateMin', 'Total late'),
        N('avgLate', 'Avg late (min)'), N('onTime', 'On-time %'), N('attPct', 'Attendance %'), C('repeat', 'Repeat?')], late.slice(0, topN), 'top_latecomers_' + b.month, { pageSize: topN });
      b2.appendChild(h('h3', { text: '2. Early Departure Report' }));
      b2.appendChild(note('Identifies employees who leave before their scheduled shift end. The list is ranked by the number of early departures; use it to spot recurring early-outs.'));
      b2.appendChild(note('How to read: Early-out days = number of early departures; Total early = accumulated time left early; Avg early (min) = average minutes left early; Early-out % of days = early-out days divided by days with an IN punch; Attendance % = attendance for the selected month; Repeat = early-out on the configured repeat-limit number of days or more.'));
      T(b2, 'Employees with Frequent Early Departures — Top ' + topN, [N('order', '#'), C('empCode', 'ID'), C('name', 'Name'), C('department', 'Department'), N('earlyCount', 'Early-out days'), HM('earlyMin', 'Total early'),
        N('avgEarly', 'Avg early (min)'), N('earlyRate', 'Early-out % of days'), N('attPct', 'Attendance %'), C('repeat', 'Repeat?')], early.slice(0, topN), 'top_early_leavers_' + b.month, { pageSize: topN });
      b3.appendChild(h('h3', { text: '3. Overall Punctuality Report' }));
      b3.appendChild(note('Shows every employee with an IN punch in the selected month and compares late arrivals and early departures against attendance. Use the Department filter to narrow the comparison.'));
      b3.appendChild(note('How to read: Days with IN = days with a recorded check-in; Late days / Late % = count and share of check-in days with late arrival; Early-out days / Early-out % = count and share of check-in days with early departure; On-time % = check-in days without a late arrival; Attendance % = monthly attendance; Star days = days that earned an attendance star.'));
      T(b3, 'Employee-wise Punctuality Performance', [C('empCode', 'ID'), C('name', 'Name'), C('department', 'Department'), N('punched', 'Days with IN'), N('lateCount', 'Late days'),
        N('lateRate', 'Late %'), N('earlyCount', 'Early-out days'), N('earlyRate', 'Early-out %'), N('onTime', 'On-time %'), N('attPct', 'Attendance %'), N('stars', 'Star days')],
        rows, 'punctuality_vs_attendance_' + b.month, { filters: deptFilter(), sort: { key: 'lateCount', dir: 'desc' } });
    });
  }

  function deptScreen(container) {
    var dateBox = h('input', {});
    dateBox.type = 'date';
    monthPage(container, 'Department view: month totals with punctuality, then one day broken down by department, with the people who are absent or unresolved. Leave the date blank to use the latest date that has attendance.', function (holder, b) {
      var rows = {}, empCat = {};
      Object.keys(b.byEmp).forEach(function (code) {
        var x = b.byEmp[code], k = x.emp.department || '(no department)', r = x.row;
        var t = rows[k] = rows[k] || { department: k, employees: 0, scheduled: 0, present: 0, absent: 0, punched: 0, lateCount: 0, earlyCount: 0, noPunch: 0 };
        t.employees++; t.scheduled += r.scheduled; t.present += r.present + r.half * 1 + r.short * 1; t.credit = (t.credit || 0) + r.present + 0.5 * r.half + r.paidLeave;
        t.absent += r.absent; t.punched += r.punched; t.lateCount += r.lateCount; t.earlyCount += r.earlyCount;
        x.cells.forEach(function (c) { if (c.kind === 'NO_PUNCH_REVIEW') { t.noPunch++; } });
      });
      var list = Object.keys(rows).sort(U.collator.compare).map(function (k) {
        var t = rows[k]; t.attPct = pct(t.credit || 0, t.scheduled); t.onTime = pct(t.punched - t.lateCount, t.punched); return t;
      });
      var b1 = box(holder), b2 = box(holder), b3 = box(holder);
      T(b1, 'Department month summary ' + L.monthLabel(b.month), [C('department', 'Department'), N('employees', 'Employees'), N('scheduled', 'Expected days'), N('present', 'Days present'),
        N('attPct', 'Attendance %'), N('lateCount', 'Late arrivals'), N('onTime', 'Punctuality %'), N('earlyCount', 'Early departures'), N('absent', 'Absent days'), N('noPunch', 'Unresolved no-punch')],
        list, 'dept_month_' + b.month, { search: ['department'] });
      var iso = dateBox.value && b.days.indexOf(dateBox.value) >= 0 ? dateBox.value : '';
      if (!iso) {
        for (var i = b.days.length - 1; i >= 0; i--) {
          if (Object.keys(b.byEmp).some(function (c) { return b.byEmp[c].cells[i] && b.byEmp[c].cells[i].rec; })) { iso = b.days[i]; break; }
        }
      }
      if (!iso) { b2.appendChild(h('p', { text: 'No attendance in this month yet.' })); return; }
      var idx = b.days.indexOf(iso), dayRows = E.dayRows(b, idx), by = {};
      dayRows.forEach(function (r) { (by[r.department || '(no department)'] = by[r.department || '(no department)'] || []).push(r); });
      var drows = Object.keys(by).sort(U.collator.compare).map(function (k) {
        var s = E.summary(by[k]);
        return { department: k, expected: s.working, present: s.present, absent: s.absent, leave: s.leave, off: s.off, noPunch: s.review + s.noRecord, late: s.late, early: s.early, pct: s.pct };
      });
      T(b2, 'Department status on ' + U.fmtDate(iso), [C('department', 'Department'), N('expected', 'Expected'), N('present', 'Present'), N('absent', 'Absent'), N('leave', 'Leave'),
        N('off', 'Off day'), N('noPunch', 'No punch / review'), N('late', 'Late'), N('early', 'Early-out'), N('pct', 'Present %')], drows, 'dept_day_' + iso, { search: ['department'] });
      var who = dayRows.filter(function (r) { return r.category === 'Absent' || r.category === 'To review'; });
      T(b3, 'Absent or unresolved on ' + U.fmtDate(iso) + ' (' + who.length + ')', [C('department', 'Department'), C('empCode', 'ID'), C('name', 'Name'), C('category', 'Category'), C('status', 'Status')],
        who, 'dept_absent_' + iso, { filters: deptFilter(), search: ['empCode', 'name'], sort: { key: 'department', dir: 'asc' } });
    }, [{ label: 'Date ', el: dateBox }]);
  }

  /* ================================================================
     7. WEEKLY STAR RECOGNITION (Settings B89)
     ================================================================ */
  function mondayOf(iso) { var dow = new Date(dayNo(iso) * 86400000).getUTCDay(); return A.addDays(iso, -((dow + 6) % 7)); }

  X.weeklyStars = function (b, min) {
    var perDay = b.days.map(function () { return []; }), o = E.options(), counts = {};
    Object.keys(b.byEmp).forEach(function (code) { b.byEmp[code].cells.forEach(function (c, i) { if (c.rec) { perDay[i].push(c.rec); } }); });
    perDay.forEach(function (recs, i) {
      var wk = mondayOf(b.days[i]);
      E.dailyStars(recs, b.d, o).forEach(function (s) {
        var k = wk + '|' + s.empCode;
        counts[k] = counts[k] || { week: wk, empCode: s.empCode, name: s.name, department: s.department, stars: 0, dates: [] };
        counts[k].stars++; counts[k].dates.push(b.days[i].slice(8));
      });
    });
    return Object.keys(counts).map(function (k) {
      var c = counts[k], from = c.week < b.days[0] ? b.days[0] : c.week, to = A.addDays(c.week, 6);
      if (to > b.days[b.days.length - 1]) { to = b.days[b.days.length - 1]; }
      c.weekText = U.fmtDate(from) + ' to ' + U.fmtDate(to); c.recognised = c.stars >= min ? 'Yes' : 'No'; c.days = c.dates.join(', ');
      return c;
    }).sort(function (a, c) { return a.week < c.week ? -1 : a.week > c.week ? 1 : (c.stars - a.stars) || U.collator.compare(a.empCode, c.empCode); });
  };

  function weeklyScreen(container) {
    monthPage(container, 'Employees who won the daily star several times in one week (Monday to Sunday, inside the month). Recognition list only; no amount is paid from here. The number of stars is in Settings > Attendance Star.', function (holder, b) {
      var min = Math.max(1, Math.round(nv('astar.weekStars', 3))), rows = X.weeklyStars(b, min);
      holder.appendChild(h('p', { text: 'Stars needed in one week: ' + min + '. Recognised this month: ' + rows.filter(function (r) { return r.recognised === 'Yes'; }).length + ' (employee-weeks).' }));
      T(holder, 'Weekly stars ' + L.monthLabel(b.month), [C('weekText', 'Week'), C('empCode', 'ID'), C('name', 'Name'), C('department', 'Department'), N('stars', 'Stars in the week'),
        C('days', 'Star dates (day of month)'), C('recognised', 'Recognised')], rows, 'weekly_stars_' + b.month,
        { filters: deptFilter().concat([{ key: 'recognised', label: 'Recognised', options: 'auto' }]), pageSize: 50 });
    });
  }

  /* ================================================================
     8. MONTH-END CLOSING (Reset_Control sheet): checklist, live status, backup, archive, next month
     ================================================================ */
  X.CHECKLIST = [
    { key: 'a1', label: '1. All working days of the month imported', todo: 'Compare with the dates in the data check. Import any missing day.' },
    { key: 'a2', label: '2. Data check: every line OK', todo: 'Fix every CHECK line on Attendance Star > Data check.' },
    { key: 'a3', label: '3. Review queue empty for the month', todo: 'Resolve no-punch and incomplete-punch rows in Attendance > Review queue.' },
    { key: 'a4', label: '4. Employee of the Month confirmed', todo: 'Confirm the winner on Attendance score > Monthly score (add a note if not rank 1).' },
    { key: 'a5', label: '5. Employee of the Month report saved as PDF', todo: 'Use the Print button below, then choose Save as PDF.' },
    { key: 'a6', label: '6. Payroll inputs checked', todo: 'Open Payroll inputs & CSV: no mismatch and no unresolved days.' },
    { key: 'a7', label: '7. Incentives finalised', todo: 'Finalise on Payroll / Salary and statutory > Incentives.' },
    { key: 'a8', label: '8. Backup copy saved', todo: 'Use the Download backup button below.' }
  ];

  var BACKUP_STORES = ['employees', 'shifts', 'holidays', 'attendance', 'leave_types', 'leave_requests', 'leave_opening', 'eom_winners', 'stars',
    'month_locks', S_CLOSE, S_HIST, S_EOM];

  X.backup = function (month) {
    return Promise.all(BACKUP_STORES.map(function (s) { return (/^astar_/.test(s) ? sAll(s) : rAll(s)); })).then(function (all) {
      var stores = {}, count = 0;
      BACKUP_STORES.forEach(function (s, i) { stores[s] = all[i]; count += all[i].length; });
      var text = JSON.stringify({ app: 'Sangam HRMS - Attendance Star data', month: month, createdOn: today(), stores: stores });
      download('Attendance_Star_Backup_' + month + '_' + today() + '.json', text, 'application/json', false);
      return count;
    });
  };

  function closeRec(all, month) { return live(all).filter(function (x) { return x.month === month; })[0]; }

  function closeScreen(container) {
    container.innerHTML = '';
    var holder = h('div', {}, []), mon = R.monthBox();
    function show() {
      if (!R.validMonth(mon.value)) { return; }
      var month = mon.value;
      holder.innerHTML = 'Checking…';
      R.build(month).then(function (b) {
        return Promise.all([X.runChecks(month, b), sAll(S_CLOSE), rAll(S_WIN), sAll(S_HIST), L.lockedMonths()]).then(function (r) {
          var chk = r[0], rec = closeRec(r[1], month) || {}, win = live(r[2]).filter(function (w) { return w.month === month; })[0];
          var archived = live(r[3]).some(function (x) { return x.month === month; }), locked = !!r[4][month];
          var res = E.month(b), top = res.rows.filter(function (m) { return m.eligible; })[0];
          var pay = X.payroll(b, X.payOptions()), payBad = pay.filter(function (p) { return p.check !== 'OK' || p.status !== 'OK'; }).length;
          var yes = X.CHECKLIST.filter(function (c) { return rec[c.key] === 'Yes'; }).length, total = X.CHECKLIST.length;
          var pending = chk.pendingNoPunchIncomplete;
          var ready = chk.records > 0 && yes === total && chk.bad === 0 && pending === 0;
          var reason = ready ? 'All checklist items are Yes, the data check is clean and the review queue is empty. The month can be closed.'
            : 'Still open: ' + [chk.records === 0 ? 'no attendance imported' : '', yes < total ? (total - yes) + ' checklist item(s) not answered Yes' : '',
              chk.bad ? chk.bad + ' CHECK line(s) in the data check' : '', pending ? pending + ' review-queue row(s) pending' : ''].filter(Boolean).join('; ') + '.';
          var live2 = {
            a1: chk.missing.length ? chk.missing.length + ' working day(s) missing' : chk.records ? 'no missing days (' + chk.lines[1].count + ' dates imported)' : 'no dates found',
            a2: chk.bad ? chk.bad + ' CHECK line(s)' : 'all OK',
            a3: pending ? pending + ' row(s) pending' : 'nothing pending',
            a4: win ? 'ID ' + win.empCode + ' confirmed' : top ? 'rank 1 would be used: ' + top.empCode + ' ' + top.name : 'no eligible employee',
            a5: 'print from the button below', a6: payBad ? payBad + ' row(s) with mismatch or unresolved days' : 'clean (' + pay.length + ' employees)',
            a7: 'check on the incentive screens', a8: 'use the button below'
          };
          holder.innerHTML = '';
          if (fbNote()) { holder.appendChild(fbNote()); }
          holder.appendChild(h('div', { style: { padding: '12px 16px', borderRadius: '8px', margin: '10px 0', fontWeight: 'bold',
            background: ready ? '#e3f6e5' : '#fde8e8', border: '1px solid ' + (ready ? '#7cc38a' : '#e29a9a') } },
            [(ready ? 'READY TO CLOSE' : 'NOT READY') + ' - ' + L.monthLabel(month) + (locked ? ' (locked)' : '') + (archived ? ' (archived)' : ''),
              h('div', { style: { fontWeight: 'normal', marginTop: '4px' }, text: reason })]));
          var rows = X.CHECKLIST.map(function (c) {
            var sel = h('select', {}, [opt('No', 'No'), opt('Yes', 'Yes')]);
            sel.value = rec[c.key] === 'Yes' ? 'Yes' : 'No';
            sel.onchange = function () {
              var cur = closeRec(r[1], month) || { month: month, monthText: L.monthLabel(month) };
              sAll(S_CLOSE).then(function (all) {
                var x = closeRec(all, month) || cur; x[c.key] = sel.value;
                return sSave(S_CLOSE, x, { reason: 'Closing checklist ' + c.key + ' = ' + sel.value, label: function (q) { return 'Closing checklist ' + q.monthText; } });
              }).then(show).catch(fail);
            };
            return h('tr', {}, [h('td', { text: c.label }), h('td', {}, [sel]), h('td', { text: live2[c.key] }), h('td', { text: c.todo })]);
          });
          holder.appendChild(h('table', { class: 'print-table', style: { width: '100%', margin: '10px 0' } },
            [h('tr', {}, ['Item', 'Answer', 'Live value', 'What to do'].map(function (t) { return h('th', { text: t, style: { textAlign: 'left' } }); }))].concat(rows)));
          holder.appendChild(h('p', { text: 'Answered Yes: ' + yes + ' of ' + total + '.' }));
          holder.appendChild(h('p', {}, [
            h('button', { class: 'btn', text: 'Open data check', onClick: function () { go('#/astar/check'); } }), ' ',
            h('button', { class: 'btn', text: 'Print Employee of the Month report', onClick: function () { printEom(month, res, win); } }), ' ',
            h('button', { class: 'btn', text: 'Download backup (JSON)', onClick: function () { X.backup(month).then(function (n) { HR.ui.toast('Backup saved: ' + n + ' records.'); }).catch(fail); } }), ' ',
            h('button', { class: 'btn', text: 'Payroll inputs', onClick: function () { go('#/astar/payroll'); } })]));
          holder.appendChild(h('p', {}, [
            h('button', { class: 'btn', text: archived ? 'Already archived' : 'Archive this month', onClick: function () {
              if (archived) { HR.ui.toast('This month is already archived. Use History & archive to replace it.', 'err'); return; }
              if (!ready) { HR.ui.toast('The month is not ready. Archive anyway from History & archive if you are sure.', 'err'); return; }
              X.archiveMonth(month).then(function (n) { HR.ui.toast(n + ' employee rows archived.'); show(); }).catch(fail);
            } }), ' ',
            h('button', { class: 'btn', text: 'Lock this month', onClick: function () { go('#/month_lock/lock'); } }), ' ',
            h('button', { class: 'btn', text: 'Print closing summary', onClick: function () { printClose(month, ready, reason, rows, live2, yes, total, archived, locked); } })]));
          holder.appendChild(nextMonthPanel(month, rec, { backup: rec.a8 === 'Yes', archived: archived, locked: locked, show: show }));
        });
      }).catch(function (e) { errIn(holder, e); });
    }
    container.appendChild(h('div', {}, [
      h('p', { text: 'Month-end close. Answer the checklist, watch the live values, then archive the month, take a backup and lock it. READY TO CLOSE needs every answer Yes, a clean data check and an empty review queue.' }),
      h('p', {}, ['Month ', mon, ' ', h('button', { class: 'btn', text: 'Show', onClick: show })]), holder]));
  }

  function printEom(month, res, saved) {
    var top = res.rows.filter(function (m) { return m.eligible; }).slice(0, 10);
    var head = ['Rank', 'ID', 'Name', 'Department', 'Score', 'Stars', 'Late days', 'Full days'];
    HR.print.page({ title: 'Employee of the Month report', subtitle: L.monthLabel(month), orientation: 'portrait', body: h('div', {}, [
      h('p', { text: saved ? 'Confirmed: ' + saved.name + ' (' + saved.empCode + '), score ' + saved.total + (saved.note ? '. Note: ' + saved.note : '') : 'No winner confirmed yet. Rank 1 is shown first.' }),
      h('table', { class: 'print-table', style: { width: '100%' } }, [h('tr', {}, head.map(function (t) { return h('th', { text: t }); }))].concat(top.map(function (m) {
        return h('tr', {}, [m.rank, m.empCode, m.name, m.department, m.total, m.stars, m.lateDays, m.full].map(function (v) { return h('td', { text: String(v) }); }));
      })))]) });
  }

  function printClose(month, ready, reason, rows, live2, yes, total, archived, locked) {
    var lines = X.CHECKLIST.map(function (c) { return h('tr', {}, [c.label, (yes === total ? 'Yes' : ''), live2[c.key]].map(function (v, i) { return h('td', { text: i === 1 ? '' : v }); })); });
    HR.print.page({ title: 'Month-end closing summary', subtitle: L.monthLabel(month), orientation: 'portrait', body: h('div', {}, [
      h('p', { text: (ready ? 'READY TO CLOSE. ' : 'NOT READY. ') + reason }),
      h('p', { text: 'Archived: ' + (archived ? 'Yes' : 'No') + '. Locked: ' + (locked ? 'Yes' : 'No') + '. Checklist items answered Yes: ' + yes + ' of ' + total + '.' }),
      h('table', { class: 'print-table', style: { width: '100%' } }, [h('tr', {}, ['Item', '', 'Live value'].map(function (t) { return h('th', { text: t }); }))].concat(lines))]) });
  }

  function nextMonthPanel(month, rec, st) {
    var next = addMonth(month, 1), wrap = h('div', { style: { margin: '14px 0', padding: '10px 14px', border: '1px solid #ccd', borderRadius: '8px' } }, []);
    wrap.appendChild(h('p', { text: 'Starting ' + L.monthLabel(next) + ' (new month reset)' }));
    wrap.appendChild(note('Unlike the Excel file, nothing has to be cleared: each month\'s attendance stays in the database and the view simply moves to the next month. The steps below are the parts of the Excel reset that still matter.'));
    Promise.all([D.all('holidays'), D.all('employees')]).then(function (r) {
      var nh = live(r[0]).filter(function (x) { return String(x.date || '').slice(0, 7) === next; }).length;
      var leavers = live(r[1]).filter(function (e) { return !blank(e.leftDate) && e.leftDate <= L.monthEnd(month) && e.active !== false; }).length;
      var steps = [
        ['Backup saved', st.backup ? 'Done' : 'Pending'], ['Month archived', st.archived ? 'Done' : 'Pending'], ['Month locked', st.locked ? 'Done' : 'Pending'],
        ['Holidays for ' + L.monthLabel(next) + ' entered', nh ? 'Done (' + nh + ' row(s))' : 'None entered yet - add them on Shifts & holidays'],
        ['Leavers marked inactive', leavers ? leavers + ' employee(s) have a leaving date but are still Active - set Active = No' : 'Done'],
        ['Leave balances carry forward', 'Automatic in this app (opening balances are carried by the leave rules)']];
      wrap.appendChild(h('table', { class: 'print-table', style: { width: '100%' } }, steps.map(function (s) { return h('tr', {}, [h('td', { text: s[0] }), h('td', { text: s[1] })]); })));
      wrap.appendChild(h('p', {}, [h('button', { class: 'btn', text: 'Record the reset and start ' + L.monthLabel(next), onClick: function () {
        sAll(S_CLOSE).then(function (all) {
          var x = closeRec(all, month) || { month: month, monthText: L.monthLabel(month) };
          x.lastReset = today();
          var n = closeRec(all, next);
          return sSave(S_CLOSE, x, { reason: 'Reset recorded', label: function (q) { return 'Closing checklist ' + q.monthText; } }).then(function () {
            return n ? null : sSave(S_CLOSE, { month: next, monthText: L.monthLabel(next) }, { reason: 'New month started', label: function (q) { return 'Closing checklist ' + q.monthText; } });
          });
        }).then(function () { HR.ui.toast('Recorded. Choose ' + L.monthLabel(next) + ' to continue.'); st.show(); }).catch(fail);
      } }), rec.lastReset ? ' Last reset recorded on ' + U.fmtDate(rec.lastReset) + '.' : '']));
    }).catch(fail);
    return wrap;
  }

  /* ================================================================
     9. TROUBLESHOOTING (Troubleshooting sheet)
     ================================================================ */
  var TROUBLE = [
    ['Data check says duplicate records.', 'The same day was imported twice, or two records exist for one employee and date.', 'Open Data check > Problem list, filter Type = DUPLICATE, keep one record and deactivate or delete the other.', 'Data check'],
    ['Data check says unknown shift code.', 'The report uses a shift that is not on the Shifts list.', 'Add the shift on Attendance > Shifts (code must match the report), then Attendance > Upload report > Recalculate.', 'Shifts, Upload report'],
    ['Data check says employee IDs not in the master.', 'A new joiner appears in the report but has no employee record.', 'Press "Add unknown employees" on the Data check screen, then complete the profile and department.', 'Data check, Employees'],
    ['Dashboard shows an old date.', 'The dashboard date was set by hand, or the newest day was not imported.', 'Pick the newest date on the Dashboard, or import the latest day.', 'Dashboard, Upload report'],
    ['Many NO_PUNCH_REVIEW rows.', 'Employees with no punch: leave, off, absent, or left the company.', 'Use the Review queue to mark leave, absent, weekly off or holiday. Mark leavers inactive. Add whole-company holidays on Holidays.', 'Review queue, Holidays'],
    ['A row shows INCOMPLETE_PUNCH.', 'The person forgot to punch once.', 'Correct the IN or OUT in the Review queue with the approver note. For night shifts use Night shift close after the next day is imported.', 'Review queue, Night shift close'],
    ['Data check says missing working days.', 'A working day between the first and last imported date was never imported.', 'Import the missing day. If the office was closed, add it on Holidays as HOLIDAY. While the month runs keep the missing-day rule on "Last pasted date"; use "Month end" only when closing.', 'Upload report, Holidays, Settings'],
    ['A bad entry is flagged (unknown ID, bad date, duplicate).', 'Invalid master or attendance data.', 'Read the Problem column on Data check and correct the entry.', 'Data check'],
    ['Month-end closing says NOT READY.', 'A checklist item is not Yes, a data check line says CHECK, or the review queue still has rows.', 'Read the reason line on Month-end closing - it names what is still open. Fix it and answer the checklist.', 'Month-end closing'],
    ['A month cannot be changed.', 'The month is locked.', 'Unlock it on Monthly reports > Month lock (a reason is needed and is kept in the audit log).', 'Month lock'],
    ['A leave balance is negative.', 'More leave was entered than the entitlement.', 'Correct the leave entries or the entitlement on Leave.', 'Leave'],
    ['Month archived twice or the archive looks wrong.', 'The archive can only exist once per month.', 'History & archive > Validate history shows differences. Remove the archive of the month and archive again.', 'History & archive'],
    ['Scores or stars look wrong.', 'Score weights do not total 100, or the star rules were changed.', 'Check Settings > Employee of the month and Attendance Star. Open Monthly score > Hand check for the step-by-step working.', 'Settings, Monthly score']
  ];

  function helpScreen(container) {
    container.innerHTML = '';
    var live3 = h('div', {}, []);
    container.appendChild(h('div', {}, [
      h('p', { text: 'Find the line that matches what you see. Every fix uses only screens of this system.' }),
      h('p', {}, [h('button', { class: 'btn', text: 'Check the latest month now', onClick: function () {
        live3.innerHTML = 'Checking…';
        D.all('attendance').then(function (all) {
          var m = live(all).reduce(function (a, r) { return r.date && validIso(r.date) && r.date.slice(0, 7) > a ? r.date.slice(0, 7) : a; }, '');
          if (!m) { live3.innerHTML = 'No attendance saved yet.'; return; }
          return X.runChecks(m).then(function (c) {
            live3.innerHTML = '';
            live3.appendChild(h('p', { text: L.monthLabel(m) + ': ' + (c.ready ? 'ready, no problems found.' : c.why) }));
          });
        }).catch(function (e) { errIn(live3, e); });
      } })]), live3]));
    var b = box(container);
    T(b, 'Top problems and fixes', [N('n', '#'), C('see', 'What you see'), C('why', 'Why it happens'), C('fix', 'What to do'), C('where', 'Where')],
      TROUBLE.map(function (t, i) { return { n: i + 1, see: t[0], why: t[1], fix: t[2], where: t[3] }; }), 'troubleshooting', { search: ['see', 'why', 'fix'] });
    container.appendChild(h('div', {}, [
      h('p', { text: 'Also good to know:' }),
      h('p', { text: '- Settings changes (grace minutes, star count, early-arrival credit) affect new calculations; use Attendance > Upload report > Recalculate to apply them to saved attendance.' }),
      h('p', { text: '- A red or CHECK row is not an error in the app: it is a data entry that needs your decision.' }),
      h('p', { text: '- Backups: use Download backup on Month-end closing, and also the regular backup of the whole system.' })]));
  }



  /* ================================================================
     READABLE SAVE ERRORS
     Some failures (cloud sync, database, validation) reject with a plain object, and the forms then print "[object Object]".
     This wrapper turns such a rejection into a normal Error whose message is the real text. Normal Errors pass through unchanged.
     ================================================================ */
  function readable(e) {
    if (e instanceof Error) { return e; }
    var src = e && e.target && e.target.error ? e.target.error : e, msg = '';
    if (src && typeof src === 'object') {
      msg = src.message || src.error_description || src.msg || (typeof src.error === 'string' ? src.error : '') || src.details || src.hint || src.reason || '';
      if (!msg && src.errors) { try { msg = JSON.stringify(src.errors); } catch (x) { msg = ''; } }
      if (!msg) { try { msg = JSON.stringify(src); } catch (x) { msg = String(src); } }
    } else { msg = String(src); }
    var err = new Error(typeof msg === 'string' ? msg : JSON.stringify(msg));
    if (e && e.field) { err.field = e.field; }
    err.original = e;
    if (window.console) { console.error('[astar] save failed with a non-Error value:', e); }
    return err;
  }
  if (!D.astarReadable) {
    D.astarReadable = true;
    ['save', 'saveMany', 'setActive', 'deleteMany'].forEach(function (fn) {
      var orig = D[fn];
      if (typeof orig !== 'function') { return; }
      D[fn] = function () {
        var args = arguments;
        try { return Promise.resolve(orig.apply(D, args)).catch(function (e) { throw readable(e); }); }
        catch (e) { return Promise.reject(readable(e)); }
      };
    });
  }

  /* ================================================================
     SELF-TEST: shows exactly which step fails on this installation
     ================================================================ */
  function selfTestScreen(container) {
    container.innerHTML = '';
    var out = h('div', {}, []);
    function run() {
      out.innerHTML = 'Running…';
      var rows = [], ctx = {};
      function step(name, fn) {
        return function () {
          var t = Date.now();
          return Promise.resolve().then(fn).then(function (detail) { rows.push([name, 'OK', (Date.now() - t) + ' ms', detail || '']); },
            function (e) { rows.push([name, 'FAILED', (Date.now() - t) + ' ms', (e && e.message ? e.message : String(e))]); if (window.console) { console.error('[astar self-test] ' + name, e); } });
        };
      }
      var deps = ['attendance.compute', 'attendance.context', 'attendance.toMin', 'leave.load', 'leave.index', 'leave.balance', 'leave.lockedMonths', 'leave.monthDays',
        'leave.isWeeklyOff', 'register.build', 'register.monthBox', 'register.numCol', 'eom.options', 'eom.month', 'eom.dailyStars', 'eom.dayRows', 'eom.summary', 'eom.working'];
      var stores = ['attendance', 'employees', 'shifts', 'holidays', 'leave_types', 'leave_requests', 'leave_opening', 'eom_winners', S_CLOSE, S_HIST, S_EOM];
      var chain = Promise.resolve();
      chain = chain.then(step('Functions this module needs', function () {
        var missing = deps.filter(function (d) { var p = d.split('.'); return typeof HR[p[0]] !== 'object' && typeof HR[p[0]] !== 'function' || typeof HR[p[0]][p[1]] !== 'function'; });
        if (missing.length) { throw new Error('Missing: ' + missing.map(function (m) { return 'HR.' + m; }).join(', ') + '. Load this file after the attendance, leave, register and eom files.'); }
        return 'all ' + deps.length + ' present';
      }));
      stores.forEach(function (n) {
        chain = chain.then(step('Store ' + n, function () {
          return D.all(n).then(function (r) { return r.length + ' record(s)'; }, function (e) {
            if (/^astar_/.test(n)) { return 'NOT AVAILABLE in the database (' + (e && e.message ? e.message : e) + '). Local storage fallback is used.'; }
            throw e;
          });
        }));
      });
      chain = chain.then(step('Find latest month with attendance', function () {
        return D.all('attendance').then(function (all) {
          ctx.month = live(all).reduce(function (a, r) { return r.date && validIso(r.date) && r.date.slice(0, 7) > a ? r.date.slice(0, 7) : a; }, '');
          if (!ctx.month) { throw new Error('No attendance saved yet.'); }
          return L.monthLabel(ctx.month) + ' (' + live(all).filter(function (r) { return String(r.date).slice(0, 7) === ctx.month; }).length + ' records)';
        });
      }));
      chain = chain.then(step('Build monthly register', function () { return R.build(ctx.month).then(function (b) { ctx.b = b; return b.rows.length + ' employees, ' + b.days.length + ' days'; }); }));
      chain = chain.then(step('Data check', function () { return X.runChecks(ctx.month, ctx.b).then(function (c) { return (c.ready ? 'ready' : c.bad + ' CHECK line(s)') + ', ' + c.issues.length + ' problem rows'; }); }));
      chain = chain.then(step('Monthly score (stars, ranking)', function () { ctx.res = E.month(ctx.b); return ctx.res.rows.length + ' rows, ' + ctx.res.rows.filter(function (m) { return m.eligible; }).length + ' eligible'; }));
      chain = chain.then(step('Weekly stars', function () { return X.weeklyStars(ctx.b, 3).length + ' employee-weeks'; }));
      chain = chain.then(step('Punctuality lists', function () { return X.punctualityRows(ctx.b, ctx.res).length + ' rows'; }));
      chain = chain.then(step('Payroll inputs', function () { return X.payroll(ctx.b, X.payOptions()).length + ' rows'; }));
      chain = chain.then(step('Archive rows', function () { return X.archiveRows(ctx.b, ctx.res).length + ' rows would be archived'; }));
      chain = chain.then(step('Write test (closing store)', function () {
        var rec = { month: '0000-00', monthText: 'self-test' };
        return sSave(S_CLOSE, rec, { reason: 'Self-test', label: function () { return 'self-test'; } }).then(function (saved) {
          return sAll(S_CLOSE).then(function (all) {
            var mine = all.filter(function (x) { return x.month === '0000-00'; });
            return sDelete(S_CLOSE, mine, { reason: 'Self-test', label: function () { return 'self-test'; } }).then(function () { return 'saved and removed' + (FALLBACK[S_CLOSE] ? ' (local storage)' : ''); });
          });
        });
      }));
      chain.then(function () {
        out.innerHTML = '';
        var bad = rows.filter(function (r) { return r[1] !== 'OK'; }).length;
        out.appendChild(h('p', { style: { fontWeight: 'bold' }, text: bad ? bad + ' step(s) FAILED. Copy the table and send it.' : 'All steps passed.' }));
        out.appendChild(h('table', { class: 'print-table', style: { width: '100%' } }, [h('tr', {}, ['Step', 'Result', 'Time', 'Detail'].map(function (t) { return h('th', { text: t, style: { textAlign: 'left' } }); }))]
          .concat(rows.map(function (r) { return h('tr', {}, r.map(function (v, i) { return h('td', { text: v, style: i === 1 && v !== 'OK' ? { color: '#b00020', fontWeight: 'bold' } : {} }); })); }))));
      });
    }
    container.appendChild(h('div', {}, [h('p', { text: 'Runs every part of the Attendance Star tools on your latest month, one step at a time, and shows the exact message of any step that fails.' }),
      h('p', {}, [h('button', { class: 'btn', text: 'Run self-test', onClick: run })]), out]));
  }

  /* ================================================================
     10. MODULE REGISTRATION
     ================================================================ */
  HR.registerModule({
    id: 'astar', name: 'Attendance Star tools', menuGroup: 'Attendance Star', order: 235,
    stores: [
      { name: S_CLOSE, indexes: [{ name: 'month', unique: true }] },
      { name: S_HIST, indexes: [{ name: 'key', unique: true }, { name: 'month' }, { name: 'empCode' }] },
      { name: S_EOM, indexes: [{ name: 'month', unique: true }] }
    ],
    settings: [
      { key: 'astar.missingDayBasis', label: 'Missing-day check covers', group: 'Attendance Star', type: 'select', options: ['Last pasted date', 'Month end'], default: 'Last pasted date',
        hint: 'Last pasted date = only working days up to the newest imported date (use while the month runs). Month end = every working day to month end (use before closing).' },
      { key: 'astar.offDayStars', label: 'Allow daily stars for work on a holiday or weekly off', group: 'Attendance Star', type: 'checkbox', default: false },
      { key: 'astar.weekStars', label: 'Stars in one week for recognition', group: 'Attendance Star', type: 'number', default: 3, min: 1, max: 7 },
      { key: 'astar.topN', label: 'Size of the top latecomers / early-leavers lists', group: 'Attendance Star', type: 'number', default: 10, min: 1, max: 100 },
      { key: 'astar.repeatLimit', label: 'Late or early-out days that make a repeat offender', group: 'Attendance Star', type: 'number', default: 3, min: 1, max: 31 },
      { key: 'astar.wOT', label: 'Monthly score weight: overtime bonus', group: 'Attendance Star', type: 'number', default: 0, min: 0, max: 100,
        hint: 'Off at 0. Full marks = average 1 hour of overtime per day present. Include it when checking that the weights total 100.' },
      { key: 'astar.penAbsent', label: 'Score penalty points per absent day', group: 'Attendance Star', type: 'number', default: 0, min: 0, max: 100 },
      { key: 'astar.penLate', label: 'Score penalty points per late day', group: 'Attendance Star', type: 'number', default: 0, min: 0, max: 100 },
      { key: 'astar.penEarly', label: 'Score penalty points per early-out day', group: 'Attendance Star', type: 'number', default: 0, min: 0, max: 100 },
      { key: 'astar.paidWeeklyOff', label: 'Payroll inputs: weekly off is a paid day', group: 'Attendance Star', type: 'checkbox', default: true },
      { key: 'astar.paidHoliday', label: 'Payroll inputs: holiday is a paid day', group: 'Attendance Star', type: 'checkbox', default: true },
      { key: 'astar.halfDayPays', label: 'Payroll inputs: pay for one half day (days)', group: 'Attendance Star', type: 'number', default: 0.5, min: 0, max: 1 },
      { key: 'astar.shortDayPays', label: 'Payroll inputs: pay for a short-hours day (days)', group: 'Attendance Star', type: 'number', default: 0, min: 0, max: 1 },
      { key: 'astar.lateMarksPerHalfDay', label: 'Payroll inputs: late marks that cost one half day (0 = off)', group: 'Attendance Star', type: 'number', default: 3, min: 0, max: 31 },
      { key: 'astar.otPaid', label: 'Payroll inputs: overtime is paid', group: 'Attendance Star', type: 'checkbox', default: false },
      { key: 'astar.otMultiple', label: 'Payroll inputs: overtime rate multiple', group: 'Attendance Star', type: 'number', default: 2, min: 1, max: 5 }
    ],
    menu: [
      { screen: 'check', label: 'Data check', icon: '🧪' },
      { screen: 'close', label: 'Month-end closing', icon: '🔚' },
      { screen: 'history', label: 'History & archive', icon: '🗄️' },
      { screen: 'rollup', label: 'Year / quarter report', icon: '📈' },
      { screen: 'trend', label: 'Employee trend', icon: '📉' },
      { screen: 'discipline', label: 'Punctuality & attendance analysis', icon: '⏱️' },
      { screen: 'dept', label: 'Department dashboard', icon: '🏢' },
      { screen: 'weekly', label: 'Weekly star recognition', icon: '⭐' },
      { screen: 'payroll', label: 'Payroll inputs & CSV', icon: '💰' },
      { screen: 'help', label: 'Troubleshooting', icon: '🛠️' },
      { screen: 'selftest', label: 'Self-test', icon: '🩺' }
    ],
    screens: {
      check: { title: 'Data check', render: guarded('check', checkScreen) },
      close: { title: 'Month-end closing', render: guarded('close', closeScreen) },
      history: { title: 'History & archive', render: guarded('history', historyScreen) },
      rollup: { title: 'Year / quarter / custom report', render: guarded('rollup', rollupScreen) },
      trend: { title: 'Employee trend', render: guarded('trend', trendScreen) },
      discipline: { title: 'Punctuality & Attendance Analysis', render: guarded('discipline', disciplineScreen) },
      dept: { title: 'Department dashboard', render: guarded('dept', deptScreen) },
      weekly: { title: 'Weekly star recognition', render: guarded('weekly', weeklyScreen) },
      payroll: { title: 'Payroll inputs & CSV', render: guarded('payroll', payrollScreen) },
      help: { title: 'Troubleshooting', render: guarded('help', helpScreen) },
      selftest: { title: 'Self-test', render: guarded('selftest', selfTestScreen) }
    },
    homeWidgets: [{
      title: 'Attendance data check',
      render: function (el) {
        return D.all('attendance').then(function (all) {
          var m = live(all).reduce(function (a, r) { return r.date && validIso(r.date) && r.date.slice(0, 7) > a ? r.date.slice(0, 7) : a; }, '');
          if (!m) { el.textContent = 'No attendance saved yet.'; return; }
          return X.runChecks(m).then(function (c) {
            el.textContent = L.monthLabel(m) + ': ' + (c.ready ? 'ready, no problems' : c.bad + ' check line(s) need attention, ' + c.reviewPending + ' record(s) to review');
          });
        });
      }
    }]
  });
})();