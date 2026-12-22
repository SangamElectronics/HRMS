/* Corrections and missed-punch slips (shared helpers) - Sangam HRMS (Phase 4)
   Load after attendance.js, before attendance_review.js. */
(function () {
  'use strict';

  var U = HR.util, h = HR.h, A = HR.attendance;
  var blank = A.blank;
  var PUNCH = 'CORRECT IN/OUT';
  var DEFAULT_STATUSES = ['LEAVE-CL', 'LEAVE-SL', 'LEAVE-PL', 'LEAVE-UNPAID', 'ABSENT', 'WEEKLY_OFF', 'HOLIDAY'];
  A.PUNCH_ACTION = PUNCH;

  function mkErr(msg, field) { var e = new Error(msg); e.field = field; return e; }
  function setting(key, fallback) { var v = HR.settings.get(key); return blank(v) ? fallback : v; }
  function copy(o) { var c = {}, k; for (k in o) { c[k] = o[k]; } return c; }

  /* Make every correction status known to the register's status list (same array object). */
  function addStatuses(list) {
    list.forEach(function (s) { if (s && A.STATUSES.indexOf(s) < 0) { A.STATUSES.push(s); } });
  }
  addStatuses(DEFAULT_STATUSES);

  A.statusChoices = function () {
    var v = HR.settings.get('attendance.correctionStatuses');
    var list = blank(v) ? DEFAULT_STATUSES : String(v).split(',').map(function (s) { return s.trim().toUpperCase(); }).filter(Boolean);
    addStatuses(list);
    return list;
  };

  /* Date of an OUT punch typed by HR. Night shift: an OUT earlier than IN is next morning. */
  function outDateFor(rec, shift) {
    var o = A.toMin(rec.outTime), i = blank(rec.inTime) ? null : A.toMin(rec.inTime), next = false;
    if (shift && shift.night) { next = i === null ? o < A.toMin(shift.start) : o <= i; }
    return next ? A.addDays(rec.date, 1) : rec.date;
  }

  /* vals: {action, inTime, outTime, approverNote}. Returns recalculated copies. Corrected rows
     are marked manual, so a new upload keeps them. */
  A.applyCorrection = function (rows, vals, ctx) {
    return rows.map(function (src) {
      var rec = copy(src), shift = ctx.shifts[rec.shift];
      var newIn = vals.action === PUNCH && !blank(vals.inTime);
      var newOut = vals.action === PUNCH && !blank(vals.outTime);
      if (vals.action === PUNCH) {
        if (newIn) { rec.inTime = vals.inTime; rec.inDate = rec.date; }
        if (newOut) { rec.outTime = vals.outTime; }
        if (!blank(rec.outTime) && (newOut || (newIn && shift && shift.night))) { rec.outDate = outDateFor(rec, shift); }
        rec.statusOverride = '';
      } else if (vals.action !== 'IGNORE') {
        rec.statusOverride = vals.action;
      }
      rec.manual = true;
      rec.correction = vals.action;
      rec.approverNote = vals.approverNote;
      rec.correctedOn = U.today();
      A.compute(rec, ctx);
      /* Ignore closes the review item without changing its calculated attendance status. */
      if (vals.action === 'IGNORE') {
        rec.statusOverride = rec.computedStatus;
        A.compute(rec, ctx);
      }
      var extra = 'Corrected by HR: ' + (vals.action === 'IGNORE' ? 'Ignore (status unchanged)' : vals.action) + ' - ' + vals.approverNote;
      rec.note = blank(rec.note) ? extra : rec.note + '; ' + extra;
      return rec;
    });
  };

  /* One dialog for one row or many rows. onDone() runs after a successful save. */
  A.openCorrection = function (rows, onDone) {
    var one = rows.length === 1 ? rows[0] : null;
    var fields = [
      { key: 'action', label: 'Action', type: 'select', required: true, options: A.statusChoices().filter(function (s) { return s !== 'FULL_DAY'; }).concat([{ value: 'FULL_DAY', label: 'PRESENT' }, PUNCH, { value: 'IGNORE', label: 'Ignore' }]),
        hint: 'A leave, absent, weekly off or holiday choice sets the status by hand.' },
      { key: 'inTime', label: 'Corrected IN time', type: 'time', hint: 'Only for CORRECT IN/OUT. Blank keeps the saved time.' },
      { key: 'outTime', label: 'Corrected OUT time', type: 'time', hint: 'Only for CORRECT IN/OUT. Blank keeps the saved time.' },
      { key: 'approverNote', label: 'Approver note', type: 'text', required: true, maxLength: 200, span: 2,
        hint: 'Who approved this and why. It is saved with the record and in the audit log.' }
    ];
    HR.form.open({
      title: one ? 'Correct ' + one.empCode + ' ' + U.fmtDate(one.date) : 'Apply one action to ' + rows.length + ' records',
      fields: fields, askReason: false,
      values: one ? { inTime: one.inTime || '', outTime: one.outTime || '' } : {},
      onSave: function (vals) {
        if (vals.action === PUNCH && blank(vals.inTime) && blank(vals.outTime)) {
          throw mkErr('Enter the corrected IN or OUT time.', 'inTime');
        }
        return A.context().then(function (ctx) {
          var recs = A.applyCorrection(rows, vals, ctx);
          return HR.data.saveMany('attendance', recs, { merge: true, reason: vals.approverNote,
            label: function (x) { return x.empCode + ' ' + U.fmtDate(x.date); } }).then(function () {
            var left = recs.filter(function (r) { return r.review === 'Yes'; }).length;
            HR.ui.toast(recs.length + ' record(s) saved.' + (left ? ' ' + left + ' still need review.' : ''), left ? 'warn' : '');
            if (onDone) { onDone(); }
          });
        }).catch(function (e) { HR.ui.toast('Not saved: ' + e.message, 'err'); });
      }
    });
  };

  /* ---------- Missed-punch slip (print) ---------- */
  function cell(text, bold, height) {
    return h('td', { text: text, style: { border: '1px solid #666', padding: '7px 9px', height: height || 'auto',
      fontWeight: bold ? 'bold' : 'normal', width: bold ? '34%' : 'auto', verticalAlign: 'top' } });
  }

  function slipFor(r, ctx, isLast, declaration) {
    var shift = ctx.shifts[r.shift];
    var missing = blank(r.inTime) && blank(r.outTime) ? 'IN and OUT' : blank(r.inTime) ? 'IN' : 'OUT';
    var data = [
      ['Employee', r.name + ' (' + r.empCode + ')'],
      ['Department', r.department || ''],
      ['Date', U.fmtDate(r.date)],
      ['Shift', shift ? r.shift + ' (' + shift.start + ' to ' + shift.end + ')' : (r.shift || '')],
      ['IN punch in machine', r.inTime || 'MISSING'],
      ['OUT punch in machine', r.outTime ? (r.outDate && r.outDate !== r.date ? U.fmtDate(r.outDate) + ' ' : '') + r.outTime : 'MISSING'],
      ['Correct ' + missing + ' time (employee writes)', '', '42px'],
      ['Reason for missed punch', '', '64px']
    ];
    var rows = data.map(function (d) { return h('tr', {}, [cell(d[0], true, d[2]), cell(d[1], false, d[2])]); });
    function sign(label) {
      return h('div', { text: label, style: { borderTop: '1px solid #000', paddingTop: '4px', width: '30%', textAlign: 'center' } });
    }
    return h('div', { style: { pageBreakAfter: isLast ? 'auto' : 'always', padding: '8px 0' } }, [
      h('table', { style: { width: '100%', borderCollapse: 'collapse', margin: '10px 0' } }, rows),
      h('p', { text: declaration.replace(/\{punch\}/g, missing) }),
      h('div', { style: { display: 'flex', justifyContent: 'space-between', marginTop: '56px' } },
        [sign('Employee'), sign('Supervisor'), sign('HR')])
    ]);
  };

  A.printSlips = function (rows) {
    if (!rows.length) { HR.ui.toast('No records for a slip.', 'warn'); return; }
    A.context().then(function (ctx) {
      var declaration = setting('attendance.slipText',
        'I confirm that I was at work on this date and could not punch my {punch}. The details above are true.');
      var body = h('div', {}, rows.map(function (r, i) { return slipFor(r, ctx, i === rows.length - 1, declaration); }));
      HR.print.page({ title: setting('attendance.slipTitle', 'Missed punch slip'),
        subtitle: rows.length === 1 ? rows[0].empCode + ' - ' + U.fmtDate(rows[0].date) : rows.length + ' slips',
        body: body, orientation: 'portrait' });
    }).catch(function (e) { HR.ui.toast('Could not print: ' + e.message, 'err'); });
  };
})();
