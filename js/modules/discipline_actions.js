/* Conduct steps and appeals - Sangam HRMS (Phase 8). Needs discipline_rules.js. */
(function () {
  'use strict';
  var U = HR.util, D = HR.disc, bad = D.bad;
  function lab(r) { return r.empCode + ' ' + (r.type || 'Appeal') + ' ' + U.fmtDate(r.date); }
  function why(r, dflt) { return r || dflt; }

  /* Add one step to an open incident. */
  D.addAction = function (inc, done) {
    HR.form.open({
      title: 'Add step: ' + inc.empCode + ' ' + inc.name, askReason: HR.ui.reasonRequired(),
      values: { type: D.TYPES[0], date: U.today() },
      fields: [
        { key: 'type', label: 'Step', type: 'select', required: true, options: D.TYPES },
        { key: 'date', label: 'Date', type: 'date', required: true, max: 'today' },
        { key: 'note', label: 'Details (what was said, the reply, findings or decision)', type: 'textarea', required: true, span: 2 },
        { key: 'expiryDate', label: 'Warning valid until', type: 'date',
          hint: 'Warnings only. Leave blank to use the validity months in Settings.' },
        { key: 'dueDate', label: 'Reply due by', type: 'date', hint: 'Show-cause notice only. Blank = days in Settings.' }
      ],
      onSave: function (v, reason) {
        var p = D.poshCheck(v.note);
        if (p) { bad(p, 'note'); }
        if (v.date > U.today()) { bad('Date cannot be in the future.', 'date'); }
        if (v.date < inc.date) { bad('Date is before the incident date.', 'date'); }
        return Promise.all([HR.data.get('incidents', inc.id), HR.data.all('disc_actions')]).then(function (r) {
          var cur = r[0], mine = r[1].filter(function (a) { return a.incidentId === inc.id && a.active !== false; });
          if (cur.status !== 'Open') { bad('This incident is ' + cur.status + '. Steps cannot be added.', 'type'); }
          if (v.type === 'Show-cause reply' && !mine.some(function (a) { return a.type === 'Show-cause notice'; })) {
            bad('Record the show-cause notice first.', 'type');
          }
          var rec = { incidentId: inc.id, empCode: inc.empCode, name: inc.name, type: v.type, date: v.date,
            note: v.note.trim(), status: 'Active' };
          if (D.WARNINGS.indexOf(v.type) >= 0) {
            rec.expiryDate = v.expiryDate || D.addMonths(v.date, D.validMonths(v.type));
            if (rec.expiryDate < v.date) { bad('Valid-until date is before the warning date.', 'expiryDate'); }
          }
          if (v.type === 'Show-cause notice') { rec.dueDate = v.dueDate || D.addDays(v.date, D.num('disc.replyDays', 3)); }
          return HR.data.save('disc_actions', rec, { reason: why(reason, 'Conduct step added'), label: lab }).then(function () {
            if (v.type !== 'Decision') { return null; }
            return HR.data.save('incidents', Object.assign({}, cur, { status: 'Closed', closedOn: v.date, outcome: rec.note }),
              { reason: 'Decision recorded', label: function (x) { return 'Incident ' + x.empCode + ' ' + x.date; } });
          });
        }).then(function () { if (done) { done(); } });
      }
    });
  };

  /* Appeal against a warning or decision. */
  D.addAppeal = function (act, inc, done) {
    HR.form.open({
      title: 'Appeal against ' + act.type, askReason: HR.ui.reasonRequired(), values: { date: U.today() },
      fields: [
        { key: 'date', label: 'Appeal date', type: 'date', required: true, max: 'today' },
        { key: 'grounds', label: 'Grounds of appeal', type: 'textarea', required: true, span: 2 }
      ],
      onSave: function (v, reason) {
        var p = D.poshCheck(v.grounds);
        if (p) { bad(p, 'grounds'); }
        if (v.date < act.date) { bad('Appeal date is before the step date.', 'date'); }
        var lim = D.num('disc.appealDays', 15);
        if (lim > 0 && v.date > D.addDays(act.date, lim)) {
          bad('The appeal period of ' + lim + ' days is over. Change it in Settings if the company allows this appeal.', 'date');
        }
        return HR.data.all('disc_appeals').then(function (all) {
          if (all.some(function (a) { return a.actionId === act.id && a.active !== false && a.status === 'Pending'; })) {
            bad('An appeal on this step is already pending.', 'date');
          }
          return HR.data.save('disc_appeals', { actionId: act.id, incidentId: inc.id, empCode: act.empCode, name: act.name,
            actionType: act.type, date: v.date, grounds: v.grounds.trim(), status: 'Pending' },
            { reason: why(reason, 'Appeal recorded'), label: lab });
        }).then(function () { if (done) { done(); } });
      }
    });
  };

  /* Decide a pending appeal. "Set aside" removes the warning (it no longer counts). */
  D.decideAppeal = function (app, done) {
    HR.form.open({
      title: 'Decide appeal: ' + app.empCode + ' ' + app.name, askReason: false, values: { result: 'Upheld', decidedOn: U.today() },
      fields: [
        { key: 'result', label: 'Result', type: 'select', required: true, options: ['Upheld', 'Set aside'],
          hint: 'Upheld = the step stands. Set aside = the step no longer counts.' },
        { key: 'withdraw', label: 'Also withdraw the whole incident (no score effect)', type: 'checkbox' },
        { key: 'decidedOn', label: 'Decided on', type: 'date', required: true, max: 'today' },
        { key: 'decisionNote', label: 'Reason for the decision', type: 'textarea', required: true, span: 2 }
      ],
      onSave: function (v) {
        var p = D.poshCheck(v.decisionNote);
        if (p) { bad(p, 'decisionNote'); }
        if (v.decidedOn < app.date) { bad('Decision date is before the appeal date.', 'decidedOn'); }
        if (v.withdraw && v.result !== 'Set aside') { bad('Withdraw the incident only when the result is Set aside.', 'withdraw'); }
        var note = v.decisionNote.trim();
        return HR.data.save('disc_appeals', Object.assign({}, app, { status: 'Decided', result: v.result, decidedOn: v.decidedOn,
          decisionNote: note }), { reason: note, label: lab }).then(function () {
          if (v.result !== 'Set aside') { return null; }
          return HR.data.get('disc_actions', app.actionId).then(function (a) {
            return HR.data.save('disc_actions', Object.assign({}, a, { status: 'Set aside' }), { reason: 'Appeal: ' + note, label: lab });
          }).then(function () {
            if (!v.withdraw) { return null; }
            return HR.data.get('incidents', app.incidentId).then(function (i) {
              return HR.data.save('incidents', Object.assign({}, i, { status: 'Withdrawn' }),
                { reason: 'Appeal: ' + note, label: function (x) { return 'Incident ' + x.empCode + ' ' + x.date; } });
            });
          });
        }).then(function () { if (done) { done(); } });
      }
    });
  };
})();
