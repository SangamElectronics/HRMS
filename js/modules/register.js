/* Monthly register (employee x day): data builder and screen - Sangam HRMS (Phase 5)
   Load after leave.js, before register_reports.js. */
(function () {
  'use strict';

  var U = HR.util, h = HR.h, A = HR.attendance, L = HR.leave;
  var blank = A.blank;
  var R = HR.register = {};

  var CODE = { FULL_DAY: 'P', HALF_DAY: 'HD', SHORT_HOURS: 'SH', INCOMPLETE_PUNCH: 'MP', HOLIDAY: 'H', WEEKLY_OFF: 'WO',
    NO_PUNCH_REVIEW: '?', ABSENT: 'A', SHIFT_REVIEW: 'SR', NEXT_DAY_REVIEW: 'NR', TIME_REVIEW: 'TR' };
  var WORKED = { FULL_DAY: 1, HALF_DAY: 1, SHORT_HOURS: 1 };
  var REVIEW = { NO_PUNCH_REVIEW: 1, INCOMPLETE_PUNCH: 1, SHIFT_REVIEW: 1, NEXT_DAY_REVIEW: 1, TIME_REVIEW: 1 };
  var COUNTS = ['present', 'half', 'short', 'absent', 'paidLeave', 'unpaidLeave', 'weeklyOff', 'holiday', 'review', 'noRecord',
    'lateCount', 'lateMin', 'earlyCount', 'earlyMin', 'workMin', 'punched', 'scheduled'];
  R.COUNTS = COUNTS;

  function opt(v, t) { return h('option', { value: v, text: t }); }

  R.options = function () {
    return {
      half: L.num(L.setting('register.halfDayValue', 0.5), 0.5),
      short: L.num(L.setting('register.shortHoursValue', 0), 0),
      payOff: L.yes(L.setting('register.payOffDays', true))
    };
  };

  /* What one cell shows. kind is the attendance status, or LEAVE, NONE, NA. */
  R.cell = function (emp, date, rec, lv, d) {
    if ((!blank(emp.joinDate) && emp.joinDate > date) || (!blank(emp.leftDate) && emp.leftDate < date)) { return { code: '', kind: 'NA' }; }
    var st = rec ? String(rec.status || '') : '';
    if (WORKED[st] || st === 'HOLIDAY' || st === 'WEEKLY_OFF') { return { code: CODE[st], kind: st }; }
    if (lv) {
      var half = L.yes(lv.half);
      return { code: lv.type + (half ? '/2' : ''), kind: 'LEAVE', type: lv.type, w: half ? 0.5 : 1, leave: lv };
    }
    if (st.indexOf('LEAVE-') === 0) { return { code: st.slice(6), kind: 'LEAVE', type: st.slice(6), w: 1, label: true }; }
    if (st) { return { code: CODE[st] || st, kind: st }; }
    var hol = d.holidays[date];
    if (hol && hol.type === 'HOLIDAY') { return { code: 'H', kind: 'HOLIDAY' }; }
    if (L.isWeeklyOff(date, emp)) { return { code: 'WO', kind: 'WEEKLY_OFF' }; }
    return { code: '-', kind: 'NONE' };
  };

  function tally(row, c, rec, d) {
    var k = c.kind;
    if (k === 'NA') { return; }
    if (k === 'WEEKLY_OFF') { row.weeklyOff++; } else if (k === 'HOLIDAY') { row.holiday++; } else { row.scheduled++; }
    if (k === 'FULL_DAY') { row.present++; }
    else if (k === 'HALF_DAY') { row.half++; }
    else if (k === 'SHORT_HOURS') { row.short++; }
    else if (k === 'ABSENT') { row.absent++; }
    else if (k === 'LEAVE') {
      var t = d.types[c.type];
      if (t && L.yes(t.paid)) { row.paidLeave += c.w; } else { row.unpaidLeave += c.w; }
    }
    else if (k === 'NONE') { row.noRecord++; }
    else if (REVIEW[k]) { row.review++; }
    if (!rec) { return; }
    if (!blank(rec.inTime)) { row.punched++; }
    if (!rec.statusOverride) {
      if (Number(rec.lateMin) > 0) { row.lateCount++; row.lateMin += Number(rec.lateMin); }
      if (Number(rec.earlyMin) > 0) { row.earlyCount++; row.earlyMin += Number(rec.earlyMin); }
    }
    if (Number(rec.workMin) > 0) { row.workMin += Number(rec.workMin); }
  }

  /* month = 'YYYY-MM'. Returns {month, days, rows, byEmp, d}. */
  R.build = function (month) {
    var days = L.monthDays(month), first = days[0], last = days[days.length - 1];
    return Promise.all([L.load(), HR.data.all('attendance')]).then(function (res) {
      var d = res[0], att = {}, lv = {}, opt2 = R.options(), rows = [], byEmp = {};
      res[1].forEach(function (r) {
        if (r.active !== false && r.date >= first && r.date <= last) { att[String(r.empCode).toUpperCase() + '|' + r.date] = r; }
      });
      d.requests.forEach(function (r) {
        if (r.status !== 'Approved') { return; }
        String(r.dayList || '').split(',').forEach(function (day) {
          day = day.trim();
          if (day >= first && day <= last) { lv[r.empCode + '|' + day] = r; }
        });
      });
      d.empList.forEach(function (e) {
        var code = e.empCode;
        if ((!blank(e.joinDate) && e.joinDate > last) || (!blank(e.leftDate) && e.leftDate < first)) { return; }
        var recs = days.map(function (date) { return att[code + '|' + date]; });
        if (e.active === false && !recs.some(Boolean)) { return; }
        var row = { empCode: code, name: e.name, department: e.department || '' }, cells = [];
        COUNTS.forEach(function (f) { row[f] = 0; });
        days.forEach(function (date, i) {
          var c = R.cell(e, date, recs[i], lv[code + '|' + date], d);
          row['d' + (i + 1)] = c.code;
          cells.push({ date: date, code: c.code, kind: c.kind, rec: recs[i] || null, leave: c.leave || null });
          tally(row, c, recs[i], d);
        });
        row.payable = L.round2(row.present + row.half * opt2.half + row.short * opt2.short + row.paidLeave +
          (opt2.payOff ? row.weeklyOff + row.holiday : 0));
        byEmp[code] = { emp: e, cells: cells, row: row };
        rows.push(row);
      });
      return { month: month, days: days, rows: rows, byEmp: byEmp, d: d };
    });
  };

  /* A month input that starts on the latest month with attendance. */
  R.monthBox = function () {
    var el = h('input', {}), touched = false;
    el.type = 'month'; el.value = U.today().slice(0, 7);
    el.onchange = function () { touched = true; };
    HR.data.all('attendance').then(function (all) {
      var m = all.reduce(function (a, r) { return r.date && r.date.slice(0, 7) > a ? r.date.slice(0, 7) : a; }, '');
      if (m && !touched) { el.value = m; }
    });
    return el;
  };
  R.validMonth = function (v) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(v || ''))) { HR.ui.toast('Choose a month.', 'err'); return false; }
    return true;
  };

  R.numCol = function (key, label) {
    return { key: key, label: label, type: 'number', align: 'right',
      value: function (r) { return r[key]; }, render: function (r) { return L.fmt(r[key]); } };
  };
  R.hmCol = function (key, label) {
    return { key: key, label: label, value: function (r) { return r[key] ? A.hm(r[key]) : ''; },
      render: function (r) { return r[key] ? A.hm(r[key]) : ''; } };
  };

  /* ---------- screen ---------- */
  function registerScreen(container) {
    container.innerHTML = '';
    var holder = h('div', {}, []), mon = R.monthBox();

    function show() {
      if (!R.validMonth(mon.value)) { return; }
      var month = mon.value;
      holder.innerHTML = 'Building…';
      Promise.all([R.build(month), L.lockedMonths()]).then(function (res) {
        var b = res[0];
        holder.innerHTML = '';
        var cols = [{ key: 'empCode', label: 'ID' }, { key: 'name', label: 'Name' }, { key: 'department', label: 'Dept' }];
        b.days.forEach(function (date, i) {
          cols.push({ key: 'd' + (i + 1), label: String(i + 1), sortable: false, noSearch: true });
        });
        cols = cols.concat([R.numCol('present', 'Present'), R.numCol('half', 'Half'), R.numCol('short', 'Short'),
          R.numCol('absent', 'Absent'), R.numCol('paidLeave', 'Paid leave'), R.numCol('unpaidLeave', 'Unpaid leave'),
          R.numCol('weeklyOff', 'WO'), R.numCol('holiday', 'Holiday'), R.numCol('review', 'To review'),
          R.numCol('payable', 'Payable days')]);
        holder.appendChild(h('p', { text: 'Month ' + L.monthLabel(month) + ' is ' + (res[1][month] ? 'LOCKED. No changes are possible.' : 'open.') +
          ' ' + b.rows.length + ' employees.' }));
        holder.appendChild(h('p', { text: 'P present, HD half day, SH short hours, A absent, MP missed punch, ? no punch (review), SR/NR/TR needs review, ' +
          'WO weekly off, H holiday, other letters = leave type (CL/2 = half-day leave), - = no record.' }));
        var box = h('div', {}, []);
        holder.appendChild(box);
        HR.table.create({
          container: box, title: 'Monthly register ' + L.monthLabel(month), columns: cols, rows: b.rows,
          statusFilter: false, pageSize: 50, exportName: 'monthly_register_' + month, printOrientation: 'landscape',
          filters: [{ key: 'department', label: 'Department', options: 'auto' }],
          searchFields: ['empCode', 'name'], defaultSort: { key: 'empCode', dir: 'asc' }
        });
      }).catch(function (e) { holder.innerHTML = ''; HR.ui.toast('Could not build: ' + e.message, 'err'); });
    }

    container.appendChild(h('div', {}, [
      h('p', { text: 'One row per employee, one column per day, built from saved attendance and approved leave entries. ' +
        'Payable days = present + half days + paid leave + weekly offs and holidays (see Settings > Monthly register).' }),
      h('p', {}, ['Month ', mon, ' ', h('button', { class: 'btn', text: 'Show register', onClick: show })]),
      holder
    ]));
  }

  R.screen = { title: 'Monthly register', render: registerScreen };
})();
