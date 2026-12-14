/* Leave calculations (no screens) - Sangam HRMS (Phase 5)
   Load after the attendance files, before leave_balance.js and leave.js. */
(function () {
  'use strict';

  var U = HR.util, S = HR.settings, A = HR.attendance;
  var L = HR.leave = {};
  var blank = A.blank;
  var DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

  function yes(v) { return v === true || /^(yes|true|y|1)$/i.test(String(v === undefined || v === null ? '' : v)); }
  function num(v, fb) { var n = blank(v) ? NaN : U.parseNumber(v); return isNaN(n) ? fb : n; }
  function setting(key, fb) { var v = S.get(key); return blank(v) ? fb : v; }
  function round2(n) { return Math.round(n * 100) / 100; }
  function act(r) { return r.active !== false; }
  L.yes = yes; L.num = num; L.setting = setting; L.round2 = round2;
  L.fmt = function (n) { return blank(n) ? '' : String(round2(Number(n))); };
  L.limited = function (type) { return num(type.yearlyDays, 0) > 0; };

  /* ---------- months and days ---------- */
  L.monthOf = function (iso) { return String(iso).slice(0, 7); };
  L.monthLabel = function (m) { return m.slice(5, 7) + '-' + m.slice(0, 4); };
  L.monthDays = function (m) {
    var n = new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 0)).getUTCDate(), out = [];
    for (var i = 1; i <= n; i++) { out.push(m + '-' + U.pad(i)); }
    return out;
  };
  L.monthEnd = function (m) { var d = L.monthDays(m); return d[d.length - 1]; };
  L.monthsBetween = function (from, to) {
    var out = [];
    if (blank(from) || blank(to)) { return out; }
    var m = L.monthOf(from), last = L.monthOf(to), y, mo;
    while (m <= last && out.length < 600) {
      out.push(m);
      y = +m.slice(0, 4); mo = +m.slice(5, 7) + 1;
      if (mo > 12) { mo = 1; y++; }
      m = y + '-' + U.pad(mo);
    }
    return out;
  };
  L.dayName = function (iso) {
    var p = String(iso).split('-');
    return DAYS[new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])).getUTCDay()];
  };
  L.isWeeklyOff = A.isWeeklyOff;

  /* ---------- leave year ---------- */
  L.startMonth = function () {
    var n = Math.round(num(setting('leave.yearStartMonth', 1), 1));
    return n >= 1 && n <= 12 ? n : 1;
  };
  L.yearOf = function (iso) {
    var y = +String(iso).slice(0, 4), m = +String(iso).slice(5, 7);
    return m >= L.startMonth() ? y : y - 1;
  };
  L.yearStart = function (y) { return y + '-' + U.pad(L.startMonth()) + '-01'; };
  L.yearEnd = function (y) { return A.addDays(L.yearStart(y + 1), -1); };
  L.yearLabel = function (y) { return L.startMonth() === 1 ? String(y) : y + '-' + String(y + 1).slice(2); };

  /* Days a leave entry uses. Weekly offs and holidays inside it are skipped unless Settings says to count them. */
  L.countDays = function (from, to, half, holidays, emp) {
    var countOff = yes(setting('leave.countOffDays', false)), list = [], d = from, n = 0;
    while (d <= to && n++ < 400) {
      var hol = holidays && holidays[d];
      var off = L.isWeeklyOff(d, emp) || !!(hol && hol.type === 'HOLIDAY');
      if (countOff || !off) { list.push(d); }
      d = A.addDays(d, 1);
    }
    return { list: list, days: half ? (list.length ? 0.5 : 0) : list.length };
  };

  /* Yearly days for one employee in leave year y. Pro-rata only for the year the employee joined. */
  L.entitlement = function (type, emp, y) {
    var full = num(type.yearlyDays, 0);
    if (!(full > 0)) { return 0; }
    if (!yes(type.proRata) || !emp || blank(emp.joinDate)) { return full; }
    var js = L.yearStart(y), je = L.yearEnd(y), jd = emp.joinDate;
    if (jd <= js) { return full; }
    if (jd > je) { return 0; }
    var idx = (+jd.slice(0, 4) * 12 + +jd.slice(5, 7) - 1) - (+js.slice(0, 4) * 12 + +js.slice(5, 7) - 1);
    var months = 12 - idx;
    if (+jd.slice(8, 10) > num(setting('leave.proRataCutoffDay', 15), 15)) { months -= 1; }
    months = Math.max(0, months);
    var step = num(setting('leave.roundStep', 0.5), 0.5);
    if (!(step > 0)) { step = 0.5; }
    return round2(Math.round(full * months / 12 / step) * step);
  };

  /* ---------- data ---------- */
  L.load = function () {
    return Promise.all([HR.data.all('leave_types'), HR.data.all('leave_requests'), HR.data.all('leave_opening'),
      HR.data.all('employees'), A.context()]).then(function (res) {
      var d = { types: {}, typeList: [], requests: res[1].filter(act), openings: res[2].filter(act),
        emps: {}, empList: [], shifts: res[4].shifts, holidays: res[4].holidays };
      res[0].sort(function (a, b) { return a.id - b.id; }).forEach(function (t) {
        t.code = String(t.code).toUpperCase();
        d.types[t.code] = t;
        if (act(t)) { d.typeList.push(t); }
      });
      res[3].forEach(function (e) { e.empCode = String(e.empCode).toUpperCase(); d.emps[e.empCode] = e; d.empList.push(e); });
      d.empList.sort(function (a, b) { return U.collator.compare(a.empCode, b.empCode); });
      d.requests.forEach(function (r) { r.empCode = String(r.empCode).toUpperCase(); });
      d.openings.forEach(function (o) { o.empCode = String(o.empCode).toUpperCase(); });
      return d;
    });
  };

  function k3(e, t, y) { return e + '|' + t + '|' + y; }

  /* Totals by employee|type|leave year. Only Approved leave is deducted. */
  L.index = function (d) {
    var idx = { used: {}, pending: {}, open: {}, first: {} };
    function first(e, t, y) {
      var k = e + '|' + t;
      if (idx.first[k] === undefined || y < idx.first[k]) { idx.first[k] = y; }
    }
    d.requests.forEach(function (r) {
      var map = r.status === 'Approved' ? idx.used : r.status === 'Pending' ? idx.pending : null;
      if (!map) { return; }
      var w = yes(r.half) ? 0.5 : 1;
      String(r.dayList || '').split(',').forEach(function (day) {
        day = day.trim();
        if (!day) { return; }
        var y = L.yearOf(day), key = k3(r.empCode, r.type, y);
        map[key] = (map[key] || 0) + w;
        if (map === idx.used) { first(r.empCode, r.type, y); }
      });
    });
    d.openings.forEach(function (o) {
      var y = Number(o.year);
      idx.open[k3(o.empCode, o.type, y)] = Number(o.days) || 0;
      first(o.empCode, o.type, y);
    });
    return idx;
  };

  /* Balance of one employee and type at the end of leave year `year`.
     Brought forward = opening balance entered by HR for that year, else carry forward from the year before. */
  L.balance = function (d, idx, empCode, typeCode, year) {
    var type = d.types[typeCode], emp = d.emps[empCode];
    if (!type) { return null; }
    var f = idx.first[empCode + '|' + typeCode], y = (f === undefined || f > year) ? year : f;
    if (year - y > 30) { y = year - 30; }
    var carry = 0, res = null;
    for (; y <= year; y++) {
      var key = k3(empCode, typeCode, y);
      var bf = idx.open[key] !== undefined ? idx.open[key] : carry;
      var ent = L.entitlement(type, emp, y), used = idx.used[key] || 0, pend = idx.pending[key] || 0;
      var closing = round2(ent + bf - used);
      res = { year: y, entitlement: ent, brought: round2(bf), used: round2(used), pending: round2(pend),
        balance: closing, available: round2(closing - pend) };
      carry = yes(type.carryForward) ? Math.max(0, closing) : 0;
      if (carry > 0 && !blank(type.maxCarry)) { carry = Math.min(carry, num(type.maxCarry, carry)); }
    }
    return res;
  };

  L.years = function (d) {
    var cur = L.yearOf(U.today()), lo = cur, out = [];
    d.requests.forEach(function (r) { if (r.fromDate) { lo = Math.min(lo, L.yearOf(r.fromDate)); } });
    d.openings.forEach(function (o) { if (Number(o.year)) { lo = Math.min(lo, Number(o.year)); } });
    for (var y = lo; y <= cur + 1; y++) { out.push(y); }
    return out;
  };

  /* {'YYYY-MM': true} for every locked month */
  L.lockedMonths = function () {
    return HR.data.all('month_locks').then(function (rows) {
      var m = {};
      rows.forEach(function (r) { if (r.active !== false && yes(r.locked)) { m[r.month] = true; } });
      return m;
    });
  };
})();
