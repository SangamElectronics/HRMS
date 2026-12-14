/* Leave balance report and leave-versus-attendance check - Sangam HRMS (Phase 5)
   Load after leave_rules.js, before leave.js. */
(function () {
  'use strict';

  var U = HR.util, h = HR.h, A = HR.attendance, L = HR.leave;
  var blank = A.blank;
  var WORKED = { FULL_DAY: 1, HALF_DAY: 1, SHORT_HOURS: 1 };

  function opt(v, t) { return h('option', { value: String(v), text: t }); }
  function numCol(key, label) {
    return { key: key, label: label, type: 'number', align: 'right',
      value: function (r) { return r[key]; }, render: function (r) { return L.fmt(r[key]); } };
  }

  function balanceRows(d, year) {
    var idx = L.index(d), end = L.yearEnd(year), rows = [];
    d.empList.forEach(function (e) {
      if (e.active === false || (!blank(e.joinDate) && e.joinDate > end)) { return; }
      d.typeList.forEach(function (t) {
        var b = L.balance(d, idx, e.empCode, t.code, year), limited = L.limited(t);
        if (!limited && !b.used && !b.pending && !b.brought) { return; }
        rows.push({ empCode: e.empCode, name: e.name, department: e.department || '', type: t.code,
          entitlement: b.entitlement, brought: b.brought, used: b.used,
          balance: limited ? b.balance : '', pending: b.pending, available: limited ? b.available : '' });
      });
    });
    return rows;
  }

  /* One select of leave years; calls draw(year) now and on change. */
  function withYear(container, intro, draw) {
    container.innerHTML = '';
    var holder = h('div', {}, []), sel = h('select', {}, []);
    container.appendChild(h('div', {}, [h('p', { text: intro }), h('p', {}, ['Leave year: ', sel]), holder]));
    L.load().then(function (d) {
      L.years(d).forEach(function (y) { sel.appendChild(opt(y, L.yearLabel(y) + ' (' + HR.util.fmtDate(L.yearStart(y)) + ' to ' + HR.util.fmtDate(L.yearEnd(y)) + ')')); });
      sel.value = String(L.yearOf(U.today()));
      function go() { holder.innerHTML = ''; draw(holder, d, Number(sel.value)); }
      sel.onchange = go;
      go();
    }).catch(function (e) { HR.ui.toast('Could not load: ' + e.message, 'err'); });
  }

  function balanceScreen(container) {
    withYear(container, 'Balance = yearly entitlement + brought forward - approved leave. Pending entries are shown separately and are not deducted until approved. ' +
      'Types with no yearly days (for example unpaid leave) show usage only.', function (holder, d, year) {
      HR.table.create({
        container: holder, title: 'Leave balance - ' + L.yearLabel(year),
        columns: [
          { key: 'empCode', label: 'ID' }, { key: 'name', label: 'Name' }, { key: 'department', label: 'Department' },
          { key: 'type', label: 'Type' }, numCol('entitlement', 'Entitlement'), numCol('brought', 'Brought forward'),
          numCol('used', 'Used (approved)'), numCol('balance', 'Balance'), numCol('pending', 'Pending'),
          numCol('available', 'Balance after pending')
        ],
        rows: balanceRows(d, year), statusFilter: false, pageSize: 50, exportName: 'leave_balance',
        filters: [{ key: 'type', label: 'Type', options: 'auto' }, { key: 'department', label: 'Department', options: 'auto' }],
        searchFields: ['empCode', 'name'], defaultSort: { key: 'empCode', dir: 'asc' }
      });
    });
  }

  function item(r, text) {
    return { date: r.date, empCode: r.empCode, name: r.name, status: r.status, problem: text };
  }

  function checkRows(d, year, att) {
    var from = L.yearStart(year), to = L.yearEnd(year), cover = {}, out = [];
    d.requests.forEach(function (r) {
      if (r.status !== 'Approved') { return; }
      String(r.dayList || '').split(',').forEach(function (day) { day = day.trim(); if (day) { cover[r.empCode + '|' + day] = r; } });
    });
    att.forEach(function (r) {
      if (r.active === false || r.date < from || r.date > to) { return; }
      var code = String(r.empCode).toUpperCase(), lv = cover[code + '|' + r.date], st = String(r.status || '');
      if (st.indexOf('LEAVE-') === 0) {
        if (!lv) { out.push(item(r, 'Attendance says ' + st + ' but there is no approved leave entry')); }
        else if ('LEAVE-' + lv.type !== st) { out.push(item(r, 'Attendance says ' + st + ' but the leave entry is ' + lv.type)); }
      } else if (lv && WORKED[st] && !L.yes(lv.half)) {
        out.push(item(r, 'Worked (' + st + ') on a day of approved ' + lv.type + ' leave'));
      }
    });
    return out.sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; });
  }

  function checkScreen(container) {
    withYear(container, 'Finds days where attendance and leave entries disagree. Balances use leave entries only, so fix these before the month is locked: ' +
      'either add the leave entry, or change the attendance record.', function (holder, d, year) {
      holder.appendChild(h('p', { text: 'Checking…' }));
      HR.data.all('attendance').then(function (att) {
        holder.innerHTML = '';
        var rows = checkRows(d, year, att);
        if (!rows.length) { holder.appendChild(h('p', { text: 'No differences found in leave year ' + L.yearLabel(year) + '.' })); return; }
        HR.table.create({
          container: holder, title: 'Leave and attendance differences (' + rows.length + ')',
          columns: [{ key: 'date', label: 'Date', type: 'date' }, { key: 'empCode', label: 'ID' }, { key: 'name', label: 'Name' },
            { key: 'status', label: 'Attendance status' }, { key: 'problem', label: 'Problem' }],
          rows: rows, statusFilter: false, pageSize: 50, exportName: 'leave_attendance_check',
          searchFields: ['empCode', 'name', 'problem'], defaultSort: { key: 'date', dir: 'asc' }
        });
      }).catch(function (e) { holder.innerHTML = ''; HR.ui.toast(e.message, 'err'); });
    });
  }

  L.balanceScreen = { title: 'Leave balance report', render: balanceScreen };
  L.checkScreen = { title: 'Leave and attendance check', render: checkScreen };
})();
