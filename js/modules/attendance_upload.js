/* Attendance report upload, preview and recalculation - Sangam HRMS (Phase 3) */
(function () {
  'use strict';

  var U = HR.util, h = HR.h, A = HR.attendance, L = HR.leave;
  var STORE = 'attendance';
  var blank = A.blank;
  var COMPARE = ['name', 'shift', 'inDate', 'inTime', 'outDate', 'outTime', 'flag1', 'flag2',
    'status', 'workMin', 'lateMin', 'earlyMin', 'note'];
  var NAMES = { name: 'Name', shift: 'Shift', inDate: 'IN date', inTime: 'IN', outDate: 'OUT date', outTime: 'OUT',
    flag1: '1st half', flag2: '2nd half', status: 'Status', workMin: 'Work', lateMin: 'Late',
    earlyMin: 'Early', note: 'Note' };

  function text(v) { return blank(v) ? '' : String(v).trim(); }

  /* Excel serial number or "DD/MM/YYYY HH:MM:SS" text -> {date, time}. Seconds are dropped. */
  function dateTime(v, fallbackDate) {
    if (blank(v)) { return { date: '', time: '' }; }
    if (typeof v === 'number') {
      var secs = Math.round(v * 86400);
      var day = Math.floor(secs / 86400);
      var min = Math.floor((secs - day * 86400) / 60);
      return { date: day ? A.isoFromDayNo(day - 25569) : fallbackDate, time: A.hm(min) };
    }
    var m = /^(?:(\d{1,2}[\/-]\d{1,2}[\/-]\d{4}|\d{4}-\d{2}-\d{2})\s+)?(\d{1,2}):(\d{2})(?::\d{2})?\s*([AP]M)?$/i.exec(text(v));
    if (!m) { return null; }
    var hr = +m[2];
    if (m[4]) { hr = (hr % 12) + (m[4].toUpperCase() === 'PM' ? 12 : 0); }
    var date = m[1] ? U.parseDate(m[1].replace(/\//g, '-')) : fallbackDate;
    return date && hr < 24 && +m[3] < 60 ? { date: date, time: U.pad(hr) + ':' + m[3] } : null;
  }

  /* A row that has only a date in column A starts a new day. */
  function sectionDate(row) {
    for (var i = 1; i < row.length; i++) { if (!blank(row[i])) { return null; } }
    var v = row[0];
    if (typeof v === 'number') { return v > 30000 && v < 80000 ? A.isoFromDayNo(Math.floor(v) - 25569) : null; }
    var m = /^(\d{1,2}[\/-]\d{1,2}[\/-]\d{4}|\d{4}-\d{2}-\d{2})(\s*\(.*\))?$/.exec(text(v));
    return m ? U.parseDate(m[1].replace(/\//g, '-')) : null;
  }

  function machineTime(v) {
    return typeof v === 'number' ? A.hm(Math.floor(Math.round(v * 86400) / 60)) : text(v);
  }

  /* rows = array of arrays (columns A..K) */
  function parseRows(rows) {
    var date = '', out = {}, problems = [];
    var okFlags = String(HR.settings.get('attendance.flags') || '').toUpperCase().split(',')
      .map(function (s) { return s.trim(); }).filter(Boolean);
    rows.forEach(function (row, i) {
      var line = i + 1;
      var d = sectionDate(row);
      if (d) { date = d; return; }
      if (!date) { return; } // title and header rows above the first date
      var code = text(row[0]).toUpperCase();
      if (!code || code === 'ID' || code === 'USER') { return; }
      if (blank(row[1]) && blank(row[2])) { problems.push({ line: line, problem: 'Row skipped: "' + code + '"' }); return; }
      var inP = dateTime(row[3], date), outP = dateTime(row[4], date);
      if (!inP) { problems.push({ line: line, problem: code + ': IN not understood, treated as blank' }); inP = { date: '', time: '' }; }
      if (!outP) { problems.push({ line: line, problem: code + ': OUT not understood, treated as blank' }); outP = { date: '', time: '' }; }
      var rec = {
        empCode: code, name: text(row[1]), date: date, shift: text(row[2]).toUpperCase(),
        inDate: inP.date, inTime: inP.time, outDate: outP.date, outTime: outP.time,
        flag1: text(row[5]).toUpperCase(), flag2: text(row[6]).toUpperCase(),
        machineLate: machineTime(row[7]), machineEarly: machineTime(row[8]),
        machineOT: machineTime(row[9]), machineWork: machineTime(row[10])
      };
      [rec.flag1, rec.flag2].forEach(function (f) {
        if (f && okFlags.indexOf(f) < 0) { problems.push({ line: line, problem: code + ': unknown machine flag "' + f + '"' }); }
      });
      var key = A.key(code, date);
      if (out[key]) { problems.push({ line: line, problem: code + ' appears twice on ' + U.fmtDate(date) + '; last row used' }); }
      out[key] = rec;
    });
    return { records: Object.keys(out).map(function (k) { return out[k]; }), problems: problems };
  }
  A.parseRows = parseRows;

  function readFile(file) {
    return new Promise(function (resolve, reject) {
      var fr = new FileReader();
      fr.onerror = function () { reject(new Error('Could not read the file.')); };
      fr.onload = function () {
        try {
          var wb = XLSX.read(new Uint8Array(fr.result), { type: 'array' });
          resolve(XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: null, blankrows: true, range: 0 }));
        } catch (e) { reject(new Error('This is not a readable Excel file.')); }
      };
      fr.readAsArrayBuffer(file);
    });
  }

  function show(key, v) {
    if (blank(v)) { return '-'; }
    if (/Date$/.test(key)) { return U.fmtDate(v); }
    return /Min$/.test(key) ? A.hm(v) : String(v);
  }

  /* Compare incoming records with saved ones. Manual corrections are kept unless overwrite is true. */
  function plan(incoming, overwrite) {
    return Promise.all([A.context(), HR.data.all(STORE), HR.data.all('employees')]).then(function (res) {
      var ctx = res[0], saved = {}, emps = {};
      res[1].forEach(function (r) { saved[r.key] = r; });
      res[2].forEach(function (e) { emps[String(e.empCode).toUpperCase()] = e; });
      var p = { save: [], changes: [], added: 0, changed: 0, same: 0, kept: 0, review: [], newEmp: {}, inactive: {}, shifts: {}, missing: [], total: incoming.length };
      var seen = {}, dates = {};
      incoming.forEach(function (src) {
        var rec = {}, k;
        for (k in src) { rec[k] = src[k]; }
        var emp = emps[rec.empCode];
        if (emp) { rec.name = emp.name; }
        if (!emp) { p.newEmp[rec.empCode] = { empCode: rec.empCode, name: rec.name, shift: rec.shift }; }
        else if (emp.active === false) { p.inactive[rec.empCode] = { empCode: rec.empCode, name: rec.name }; }
        rec.department = emp ? (emp.department || '') : '';
        if (!ctx.shifts[rec.shift]) {
          var u = p.shifts[rec.shift] = p.shifts[rec.shift] || { shift: rec.shift || '(blank)', count: 0 };
          u.count++;
        }
        var old = saved[A.key(rec.empCode, rec.date)];
        seen[A.key(rec.empCode, rec.date)] = true;
        dates[rec.date] = true;
        if (old) {
          rec.id = old.id;
          rec.statusOverride = (overwrite ? src.statusOverride : old.statusOverride) || '';
        }
        A.compute(rec, ctx);
        if (old && old.manual && !overwrite) {
          p.kept++;
          p.changes.push(row(rec, 'Kept (corrected by HR)', 'Saved record not changed'));
          if (old.review === 'Yes') { p.review.push(old); }
          return;
        }
        if (rec.review === 'Yes') { p.review.push(rec); }
        if (!old) {
          rec.manual = false; p.added++; p.save.push(rec);
          p.changes.push(row(rec, 'New', rec.status));
          return;
        }
        var diff = COMPARE.filter(function (f) { return String(blank(old[f]) ? '' : old[f]) !== String(blank(rec[f]) ? '' : rec[f]); });
        if (!diff.length) { p.same++; return; }
        rec.manual = false; p.changed++; p.save.push(rec);
        p.changes.push(row(rec, 'Changed', diff.map(function (f) { return NAMES[f] + ': ' + show(f, old[f]) + ' → ' + show(f, rec[f]); }).join('; ')));
      });
      Object.keys(dates).forEach(function (d) {
        res[2].forEach(function (e) {
          if (e.active !== false && (!e.joinDate || e.joinDate <= d) && (!e.leftDate || e.leftDate >= d) && !seen[A.key(String(e.empCode).toUpperCase(), d)]) {
            p.missing.push({ date: d, empCode: e.empCode, name: e.name });
          }
        });
      });
      p.dates = Object.keys(dates).sort();
      return p;
    });
  }
  A.plan = plan;

  function row(rec, type, detail) {
    return { date: rec.date, empCode: rec.empCode, name: rec.name, type: type, detail: detail };
  }

  function values(map) { return Object.keys(map).map(function (k) { return map[k]; }); }

  function box(wrap, title, columns, rows, exportName) {
    if (!rows.length) { return; }
    var d = h('div', { style: { margin: '18px 0' } }, []);
    wrap.appendChild(d);
    HR.table.create({ container: d, title: title + ' (' + rows.length + ')', columns: columns, rows: rows,
      statusFilter: false, pageSize: 25, exportName: exportName });
  }

  var C_DATE = { key: 'date', label: 'Date', type: 'date' };
  var C_CODE = { key: 'empCode', label: 'ID' };
  var C_NAME = { key: 'name', label: 'Name' };

  function showPlan(wrap, p, reasonText) {
    wrap.innerHTML = '';
    wrap.appendChild(h('p', { text: 'Dates: ' + p.dates.map(U.fmtDate).join(', ') }));
    wrap.appendChild(h('p', { text: p.total + ' rows | New: ' + p.added + ' | Changed: ' + p.changed +
      ' | No change: ' + p.same + ' | HR corrections kept: ' + p.kept + ' | Need review: ' + p.review.length }));
    if (p.save.length) {
      var btn = h('button', { class: 'btn', text: 'Save ' + p.save.length + ' records', onClick: function () {
        HR.ui.confirm({ title: 'Save attendance', message: p.added + ' new and ' + p.changed + ' changed records will be saved.',
          confirmLabel: 'Save', askReason: p.changed > 0 }).then(function (r) {
          if (!r || !r.ok) { return; }
          if (p.changed > 0 && HR.ui.reasonRequired() && blank(r.reason)) { HR.ui.toast('Please enter a reason.', 'err'); return; }
          btn.disabled = true;
          HR.data.saveMany(STORE, p.save, { merge: true, reason: r.reason || reasonText,
            label: function (x) { return x.empCode + ' ' + U.fmtDate(x.date); } }).then(function () {
            HR.ui.toast('Attendance saved.');
            btn.textContent = 'Saved';
          }).catch(function (e) { btn.disabled = false; HR.ui.toast('Not saved: ' + e.message, 'err'); });
        });
      } });
      wrap.appendChild(btn);
    } else {
      wrap.appendChild(h('p', { text: 'Nothing to save. Saved records already match.' }));
    }
    box(wrap, 'Unknown shifts - add them in Shifts, then preview again',
      [{ key: 'shift', label: 'Shift ID' }, { key: 'count', label: 'Rows', type: 'number' }], values(p.shifts), 'unknown_shifts');
    box(wrap, 'New employees - not in employee master', [C_CODE, C_NAME, { key: 'shift', label: 'Shift' }], values(p.newEmp), 'new_employees');
    box(wrap, 'Inactive employees present in the data', [C_CODE, C_NAME], values(p.inactive), 'inactive_in_report');
    box(wrap, 'Changes', [C_DATE, C_CODE, C_NAME, { key: 'type', label: 'Type' }, { key: 'detail', label: 'What changed' }], p.changes, 'attendance_changes');
    box(wrap, 'Need review', [C_DATE, C_CODE, C_NAME, { key: 'status', label: 'Status' }, { key: 'note', label: 'Note' }], p.review, 'attendance_review');
  }

  function render(container) {
    container.innerHTML = '';
    var result = h('div', {}, []);
    var fileInput = h('input', {}); fileInput.type = 'file'; fileInput.accept = '.xlsx,.xls';
    var over = h('input', {}); over.type = 'checkbox';
    var from = h('input', {}); from.type = 'date';
    var to = h('input', {}); to.type = 'date';
    var delFrom = h('input', {}); delFrom.type = 'date';
    var delTo = h('input', {}); delTo.type = 'date';
    var deletePreview = h('div', {}, []);

    function fail(e) { result.innerHTML = ''; result.appendChild(h('p', { text: e.message })); HR.ui.toast(e.message, 'err'); }

    function preview() {
      var file = fileInput.files[0];
      if (!file) { HR.ui.toast('Choose the attendance report first.', 'err'); return; }
      if (!HR.excel.available()) { HR.ui.toast('Excel library missing. See HANDOVER.md setup.', 'err'); return; }
      result.innerHTML = 'Reading…';
      readFile(file).then(function (rows) {
        var parsed = parseRows(rows);
        if (!parsed.records.length) { throw new Error('No attendance rows found. Check that the report has a date row above the employees.'); }
        return plan(parsed.records, over.checked).then(function (p) {
          showPlan(result, p, 'Upload: ' + file.name);
          box(result, 'Rows with problems', [{ key: 'line', label: 'Excel row', type: 'number' }, { key: 'problem', label: 'Problem' }],
            parsed.problems, 'upload_problems');
          box(result, 'Active employees missing from the report', [C_DATE, C_CODE, C_NAME], p.missing, 'missing_from_report');
        });
      }).catch(fail);
    }

    function recalc() {
      if (!from.value || !to.value || from.value > to.value) { HR.ui.toast('Choose a valid From and To date.', 'err'); return; }
      result.innerHTML = 'Calculating…';
      HR.data.all(STORE).then(function (all) {
        var list = all.filter(function (r) { return r.active !== false && r.date >= from.value && r.date <= to.value; });
        if (!list.length) { throw new Error('No saved attendance in these dates.'); }
        return plan(list, true).then(function (p) {
          p.save.forEach(function (rec) { // recalculation does not change who corrected the record
            var old = list.filter(function (r) { return r.id === rec.id; })[0];
            rec.manual = !!(old && old.manual);
          });
          showPlan(result, p, 'Recalculation');
        });
      }).catch(fail);
    }

    container.appendChild(h('div', {}, [
      h('p', { text: 'Choose the report from the attendance machine. Nothing is saved until you press Save.' }),
      h('p', {}, [fileInput, ' ', h('button', { class: 'btn', text: 'Preview', onClick: preview })]),
      h('p', {}, [h('label', {}, [over, ' Also overwrite records corrected by HR'])]),
      h('p', {}, ['Recalculate saved records (after changing shifts or holidays): From ', from, ' To ', to, ' ',
        h('button', { class: 'btn', text: 'Recalculate', onClick: recalc })]),
      result,
      h('section', { class: 'card', style: 'margin-top:22px;border:1px solid #d9a0a0' }, [
        h('h3', { text: 'Permanently delete attendance by date range' }),
        h('p', { class: 'hint', text: 'This removes every saved attendance record whose attendance date falls within the selected range, including inactive records. This action cannot be undone from the HRMS. Take a backup first.' }),
        h('p', {}, ['From ', delFrom, ' To ', delTo]),
        h('button', { class: 'btn', text: 'Preview records to delete', onClick: function () {
          if (!delFrom.value || !delTo.value || delFrom.value > delTo.value) { HR.ui.toast('Choose a valid deletion date range.', 'err'); return; }
          deletePreview.innerHTML = 'Checking records…';
          HR.data.all(STORE).then(function (all) {
            var list = all.filter(function (r) { return r.date >= delFrom.value && r.date <= delTo.value; });
            deletePreview.innerHTML = '';
            deletePreview.appendChild(h('p', { text: list.length + ' attendance record(s) found from ' + U.fmtDate(delFrom.value) + ' to ' + U.fmtDate(delTo.value) + '.' }));
            if (list.length) {
              deletePreview.appendChild(h('button', { class: 'btn danger', text: 'Delete ' + list.length + ' records permanently', onClick: function () {
                var months = {};
                list.forEach(function (r) { months[r.date.slice(0, 7)] = true; });
                var monthList = Object.keys(months);
                Promise.all([HR.data.all('pay_runs'), L.lockedMonths()]).then(function (checks) {
                  var approved = {};
                  checks[0].forEach(function (r) { if (r.active !== false && r.status === 'Approved') approved[r.month] = true; });
                  var paid = monthList.filter(function (m) { return approved[m]; });
                  if (paid.length) throw new Error('Payroll is approved for ' + paid.join(', ') + '. Reopen payroll before deleting attendance.');
                  return L.guard ? L.guard(STORE, list) : Promise.resolve();
                }).then(function () {
                  return HR.ui.confirm({ title: 'Permanently delete attendance?', danger: true, askReason: true,
                    confirmLabel: 'Delete permanently',
                    message: 'You are about to permanently remove ' + list.length + ' attendance record(s) dated ' +
                      U.fmtDate(delFrom.value) + ' through ' + U.fmtDate(delTo.value) +
                      '. Approved payroll and locked months are protected. A backup is strongly recommended.' });
                }).then(function (r) {
                  if (!r || !r.ok) return;
                  if (blank(r.reason)) { HR.ui.toast('Please enter a deletion reason.', 'err'); return; }
                  var btn = deletePreview.querySelector('button'); if (btn) btn.disabled = true;
                  return HR.data.deleteMany(STORE, list, { reason: r.reason,
                    label: function (x) { return x.empCode + ' ' + U.fmtDate(x.date); } }).then(function (n) {
                    HR.ui.toast(n + ' attendance record(s) permanently deleted.');
                    deletePreview.innerHTML = '';
                    deletePreview.appendChild(h('p', { text: n + ' record(s) permanently deleted. Cloud synchronization is queued where enabled.' }));
                  });
                });
              } }));
            }
          }).catch(function (e) { deletePreview.innerHTML = ''; HR.ui.toast('Could not prepare deletion: ' + e.message, 'err'); });
        } }),
        deletePreview
      ])
    ]));
  }

  A.uploadScreen = { title: 'Upload attendance report', render: render };
})();
