/* Night shift close - Sangam HRMS (Phase 4)
   A night-shift day with IN but no OUT is closed by the next morning's punch,
   when that punch is within N hours of the shift end (Settings: attendance.nightCloseHours). */
(function () {
  'use strict';

  var U = HR.util, h = HR.h, A = HR.attendance;
  var blank = A.blank;

  function copy(o) { var c = {}, k; for (k in o) { c[k] = o[k]; } return c; }
  function values(map) { return Object.keys(map).map(function (k) { return map[k]; }); }
  function limitHours() {
    var v = HR.settings.get('attendance.nightCloseHours'), n = blank(v) ? NaN : U.parseNumber(v);
    return isNaN(n) ? 6 : n;
  }

  /* Works on copies. Nothing is saved here. */
  function plan(from, to) {
    var limit = limitHours();
    return Promise.all([A.context(), HR.data.all('attendance')]).then(function (res) {
      var ctx = res[0], work = {}, touched = {}, closed = [], skipped = [], notes = {};
      var all = res[1].filter(function (r) { return r.active !== false; });
      all.forEach(function (r) { work[r.key] = r; });

      function mod(key) {
        if (!touched[key]) {
          var c = copy(work[key]);
          c.manual = true; c.correction = 'NIGHT_CLOSE'; c.correctedOn = U.today();
          work[key] = touched[key] = c;
        }
        return work[key];
      }
      function skip(rec, why) { skipped.push({ date: rec.date, empCode: rec.empCode, name: rec.name, reason: why }); }

      all.filter(function (r) { return r.date >= from && r.date <= to; })
        .sort(function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; })
        .forEach(function (orig) {
          var rec = work[orig.key], shift = ctx.shifts[rec.shift];
          if (!shift || !shift.night || blank(rec.inTime) || !blank(rec.outTime) || rec.statusOverride) { return; }
          var nextDate = A.addDays(rec.date, 1), nk = A.key(rec.empCode, nextDate), next = work[nk];
          if (!next) { skip(rec, 'No saved record for ' + U.fmtDate(nextDate)); return; }
          if (next.statusOverride) { skip(rec, 'Next day was set by hand (' + next.statusOverride + ')'); return; }
          if (blank(next.inTime) || (next.inDate || next.date) !== nextDate) { skip(rec, 'No morning punch on ' + U.fmtDate(nextDate)); return; }

          var endAbs = 1440 + A.toMin(shift.end), punchAbs = 1440 + A.toMin(next.inTime);
          var inAbs = (rec.inDate === nextDate ? 1440 : 0) + A.toMin(rec.inTime);
          if (punchAbs <= inAbs) { skip(rec, 'Morning punch ' + next.inTime + ' is not after IN'); return; }
          if (Math.abs(punchAbs - endAbs) > limit * 60) {
            skip(rec, 'Morning punch ' + next.inTime + ' is more than ' + limit + ' hours from shift end ' + shift.end); return;
          }
          var hasNextOut = !blank(next.outTime), nShift = ctx.shifts[next.shift];
          if (hasNextOut && !(nShift && nShift.night)) { skip(rec, 'Next day has IN and OUT and is not a night shift. Check by hand.'); return; }
          if (hasNextOut && (next.outDate || next.date) !== nextDate) { skip(rec, 'Next day OUT is on another date. Check by hand.'); return; }

          var d = mod(rec.key), n = mod(nk), punch = n.inTime;
          d.outTime = punch; d.outDate = nextDate;
          if (hasNextOut) { n.inTime = n.outTime; n.inDate = nextDate; n.outTime = ''; n.outDate = ''; }
          else { n.inTime = ''; n.inDate = ''; }
          notes[d.key] = 'Night shift closed with punch ' + punch + ' on ' + U.fmtDate(nextDate);
          notes[n.key] = 'Morning punch ' + punch + ' used to close ' + U.fmtDate(rec.date);
          closed.push({ key: d.key, nk: n.key, punch: punch });
        });

      Object.keys(touched).forEach(function (k) {
        var rec = A.compute(touched[k], ctx);
        if (notes[k]) { rec.note = blank(rec.note) ? notes[k] : rec.note + '; ' + notes[k]; }
      });
      var rows = closed.map(function (c) {
        var d = work[c.key], n = work[c.nk];
        return { date: d.date, empCode: d.empCode, name: d.name, shift: d.shift, inTime: d.inTime,
          closing: c.punch + ' on ' + U.fmtDate(n.date), status: d.status, nextStatus: n.status };
      });
      return { records: values(touched), rows: rows, skipped: skipped, limit: limit };
    });
  }

  function box(wrap, title, columns, rows, exportName) {
    if (!rows.length) { return; }
    var d = h('div', { style: { margin: '18px 0' } }, []);
    wrap.appendChild(d);
    HR.table.create({ container: d, title: title + ' (' + rows.length + ')', columns: columns, rows: rows,
      statusFilter: false, pageSize: 25, exportName: exportName });
  }

  function show(wrap, p) {
    wrap.innerHTML = '';
    wrap.appendChild(h('p', { text: p.rows.length + ' night shift day(s) can be closed. ' + p.skipped.length +
      ' could not be closed. Window: punch within ' + p.limit + ' hours of shift end.' }));
    if (p.records.length) {
      var btn = h('button', { class: 'btn', text: 'Save ' + p.records.length + ' records', onClick: function () {
        HR.ui.confirm({ title: 'Save night shift closing',
          message: p.rows.length + ' night shift day(s) will be closed. Their next-day records change too (' + p.records.length + ' records in all).',
          confirmLabel: 'Save', askReason: true }).then(function (r) {
          if (!r || !r.ok) { return; }
          if (blank(r.reason)) { HR.ui.toast('Please enter an approver note.', 'err'); return; }
          p.records.forEach(function (rec) { rec.approverNote = r.reason; });
          btn.disabled = true;
          HR.data.saveMany('attendance', p.records, { merge: true, reason: r.reason,
            label: function (x) { return x.empCode + ' ' + U.fmtDate(x.date); } }).then(function () {
            HR.ui.toast('Night shifts closed.'); btn.textContent = 'Saved';
          }).catch(function (e) { btn.disabled = false; HR.ui.toast('Not saved: ' + e.message, 'err'); });
        });
      } });
      wrap.appendChild(btn);
    }
    box(wrap, 'Will be closed', [{ key: 'date', label: 'Date', type: 'date' }, { key: 'empCode', label: 'ID' },
      { key: 'name', label: 'Name' }, { key: 'shift', label: 'Shift' }, { key: 'inTime', label: 'IN' },
      { key: 'closing', label: 'Closing punch' }, { key: 'status', label: 'Status' }, { key: 'nextStatus', label: 'Next day status' }],
      p.rows, 'night_close');
    box(wrap, 'Not closed', [{ key: 'date', label: 'Date', type: 'date' }, { key: 'empCode', label: 'ID' },
      { key: 'name', label: 'Name' }, { key: 'reason', label: 'Reason' }], p.skipped, 'night_not_closed');
    if (!p.rows.length && !p.skipped.length) { wrap.appendChild(h('p', { text: 'No night shift records with a missing OUT in these dates.' })); }
  }

  function render(container) {
    container.innerHTML = '';
    var from = h('input', {}), to = h('input', {}), result = h('div', {}, []);
    from.type = 'date'; to.type = 'date';
    HR.data.all('attendance').then(function (all) {
      var last = all.reduce(function (m, r) { return r.date > m ? r.date : m; }, '');
      if (last && !from.value) { from.value = A.addDays(last, -7); to.value = last; }
    });
    container.appendChild(h('div', {}, [
      h('p', { text: 'Finds night shift days with an IN but no OUT, and closes them with the next morning\'s punch. ' +
        'Upload the next day\'s report first. Nothing is saved until you press Save.' }),
      h('p', {}, ['From ', from, ' To ', to, ' ', h('button', { class: 'btn', text: 'Preview', onClick: function () {
        if (!from.value || !to.value || from.value > to.value) { HR.ui.toast('Choose a valid From and To date.', 'err'); return; }
        result.innerHTML = 'Checking…';
        plan(from.value, to.value).then(function (p) { show(result, p); })
          .catch(function (e) { result.innerHTML = ''; HR.ui.toast(e.message, 'err'); });
      } })]),
      result
    ]));
  }

  A.planNightClose = plan;
  A.nightScreen = { title: 'Night shift close', render: render };
})();
