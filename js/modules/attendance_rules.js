/* Attendance calculations (no screens) - Sangam HRMS (Phase 3)
   Load before attendance_upload.js and attendance.js. */
(function () {
  'use strict';

  var U = HR.util, S = HR.settings;
  var A = HR.attendance = {};

  A.STATUSES = ['FULL_DAY', 'HALF_DAY', 'SHORT_HOURS', 'INCOMPLETE_PUNCH', 'HOLIDAY', 'WEEKLY_OFF',
    'NO_PUNCH_REVIEW', 'ABSENT', 'SHIFT_REVIEW', 'NEXT_DAY_REVIEW', 'TIME_REVIEW'];

  function blank(v) { return v === undefined || v === null || String(v).trim() === ''; }
  A.blank = blank;

  A.toMin = function (t) {
    var m = /^(\d{1,2}):(\d{2})/.exec(String(t || '').trim());
    return m ? +m[1] * 60 + +m[2] : null;
  };
  A.hm = function (n) {
    return blank(n) ? '' : U.pad(Math.floor(n / 60)) + ':' + U.pad(n % 60);
  };
  function dayNo(iso) {
    var p = String(iso).split('-');
    return Math.round(Date.UTC(+p[0], +p[1] - 1, +p[2]) / 86400000);
  }
  A.isoFromDayNo = function (n) {
    var d = new Date(n * 86400000);
    return d.getUTCFullYear() + '-' + U.pad(d.getUTCMonth() + 1) + '-' + U.pad(d.getUTCDate());
  };
  A.addDays = function (iso, n) { return A.isoFromDayNo(dayNo(iso) + n); };
  A.key = function (code, date) { return code + '|' + date; };

  function setting(key, fallback) {
    var v = S.get(key);
    return blank(v) ? fallback : v;
  }
  function numOr(v, fallback) {
    var n = blank(v) ? NaN : U.parseNumber(v);
    return isNaN(n) ? fallback : n;
  }
  var DAY_NAMES = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  function low(v) { return String(v || '').trim().toLowerCase(); }
  /* emp (optional) = employee record. The employee's own weekly off 1 / 2 replace the company default.
     Nth-weekday off (e.g. 2nd and 4th Saturday) and alternate-week off are added on top. */
  function isWeeklyOff(iso, emp) {
    var day = DAY_NAMES[new Date(dayNo(iso) * 86400000).getUTCDay()];
    var own = emp ? [low(emp.weeklyOff1), low(emp.weeklyOff2)].filter(Boolean) : [];
    var base = own.length ? own : String(setting('attendance.weeklyOff', '')).split(',').map(low);
    if (base.indexOf(day) >= 0) { return true; }
    if (!emp) { return false; }
    if (low(emp.nthOffDay) === day) {
      var nth = String(Math.floor((Number(iso.slice(8, 10)) - 1) / 7) + 1);
      if (String(emp.nthOffWeeks || '').split(/[^1-5]+/).indexOf(nth) >= 0) { return true; }
    }
    if (low(emp.altOffDay) === day && !blank(emp.altOffRef)) {
      var weeks = Math.floor((dayNo(iso) - dayNo(emp.altOffRef)) / 7);
      if (((weeks % 2) + 2) % 2 === 0) { return true; }
    }
    return false;
  }
  A.isWeeklyOff = isWeeklyOff;

  /* shifts and holidays as quick lookup maps (active rows only) */
  A.context = function () {
    return Promise.all([HR.data.all('shifts'), HR.data.all('holidays'), HR.data.all('employees')]).then(function (res) {
      var ctx = { shifts: {}, holidays: {}, emps: {} };
      res[2].forEach(function (e) { ctx.emps[String(e.empCode).toUpperCase()] = e; });
      res[0].forEach(function (s) { if (s.active !== false) { ctx.shifts[String(s.code).toUpperCase()] = s; } });
      res[1].forEach(function (h) { if (h.active !== false) { ctx.holidays[h.date] = h; } });
      return ctx;
    });
  };

  /* Sets every calculated field on rec from date, shift, punches and flags. */
  A.compute = function (rec, ctx) {
    var shift = ctx.shifts[rec.shift] || null;
    var hol = ctx.holidays[rec.date] || null;
    var offDay = (hol && hol.type === 'HOLIDAY') ? 'HOLIDAY' : '';
    var trustWo = String(setting('attendance.trustWoFlag', false)) === 'true';
    var woFlag = trustWo && (rec.flag1 === 'WO' || rec.flag2 === 'WO');
    if (!offDay && (isWeeklyOff(rec.date, ctx.emps && ctx.emps[String(rec.empCode).toUpperCase()]) || woFlag)) { offDay = 'WEEKLY_OFF'; }

    var hasIn = !blank(rec.inTime), hasOut = !blank(rec.outTime);
    var inAbs = hasIn ? (dayNo(rec.inDate || rec.date) - dayNo(rec.date)) * 1440 + A.toMin(rec.inTime) : null;
    var outAbs = hasOut ? (dayNo(rec.outDate || rec.date) - dayNo(rec.date)) * 1440 + A.toMin(rec.outTime) : null;

    var status = '', notes = [];
    var workMin = '', lateMin = '', earlyMin = '', rawLate = '', rawEarly = '';
    if (hasIn && hasOut) {
      workMin = outAbs - inAbs;
      if (workMin < 0) { status = 'TIME_REVIEW'; notes.push('OUT is before IN'); workMin = ''; }
      else if (workMin > 1440 && shift && shift.night) { status = 'TIME_REVIEW'; notes.push('More than 24 hours between IN and OUT'); }
    }
    if (hasIn && (rec.inDate || rec.date) !== rec.date && !(shift && shift.night)) {
      notes.push('IN date differs from report date');
    }

    if (shift) {
      var start = A.toMin(shift.start), end = A.toMin(shift.end);
      if (shift.night || end <= start) { end += 1440; }
      var halfDayEnd = null;
      if (hol && hol.type === 'HALF') {
        halfDayEnd = A.toMin(hol.endTime);
        if (halfDayEnd <= start) { halfDayEnd += 1440; }
        end = Math.min(end, halfDayEnd);
        notes.push('Half day: ends ' + hol.endTime);
      }
      var lateGrace = numOr(shift.lateGrace, numOr(S.get('attendance.lateGrace'), 0));
      var earlyGrace = numOr(shift.earlyGrace, numOr(S.get('attendance.earlyGrace'), 0));
      var waived = !!(hol && hol.type === 'WAIVE'); /* Attendance Star: only a WAIVE holiday waives late / early-out */
      if (hasIn) { rawLate = Math.max(0, inAbs - start); lateMin = !waived && rawLate > lateGrace ? rawLate : 0; }
      if (hasOut) { rawEarly = Math.max(0, end - outAbs); earlyMin = !waived && rawEarly > earlyGrace ? rawEarly : 0; }

      if (!status && hasIn && hasOut) {
        var full = Number(shift.fullMin), half = Number(shift.halfMin);
        if (halfDayEnd !== null) { full = Math.min(full, end - start - lateGrace - earlyGrace); }
        status = workMin >= full ? 'FULL_DAY' : workMin >= half ? 'HALF_DAY' : 'SHORT_HOURS';
        if (!shift.night && (rec.outDate || rec.date) > (rec.inDate || rec.date)) {
          status = 'NEXT_DAY_REVIEW'; notes.push('OUT is on the next date for a day shift');
        }
      }
    } else if (hasIn || hasOut) {
      status = status || 'SHIFT_REVIEW';
      notes.push('Unknown shift "' + (rec.shift || 'blank') + '"');
    }

    if (hasIn !== hasOut) {
      if (shift) { status = 'INCOMPLETE_PUNCH'; }
      notes.push(hasIn ? 'OUT punch missing' : 'IN punch missing');
    } else if (!hasIn) {
      status = offDay || setting('attendance.noPunchStatus', 'NO_PUNCH_REVIEW');
    }
    if (offDay && (hasIn || hasOut)) { notes.push('Worked on ' + (offDay === 'HOLIDAY' ? 'holiday' : 'weekly off')); }
    if (hol && hol.type === 'WAIVE') { notes.push('Late/early waived'); }

    var computed = status;
    status = rec.statusOverride || status;
    var p = rec.date.split('-');
    rec.key = A.key(rec.empCode, rec.date);
    rec.dateText = U.fmtDate(rec.date);
    rec.month = p[1] + '-' + p[0];
    rec.computedStatus = computed;
    rec.status = status;
    rec.workMin = workMin;
    rec.lateMin = lateMin;
    rec.earlyMin = earlyMin;
    rec.rawLateMin = rawLate;
    rec.rawEarlyMin = rawEarly;
    rec.review = !rec.statusOverride && /REVIEW|INCOMPLETE/.test(status) ? 'Yes' : 'No';
    rec.note = notes.join('; ');
    return rec;
  };
})();
