/* Kaizen rules (no screens) - Sangam HRMS (Phase 10). Load after quality_rules.js. */
(function () {
  'use strict';
  var U = HR.util, D = HR.disc, S = HR.score, K = HR.kaizen = {};

  K.STATUS = ['Submitted', 'Under review', 'Accepted', 'Trial', 'Implemented', 'Rejected', 'Closed - not implemented'];
  K.OPEN = ['Submitted', 'Under review'];
  K.BENEFITS = ['Cost saving', 'Time saved', 'Quality better', 'Safety better', 'Other'];
  K.TRIAL_OK = 'Worked';
  K.TRIAL_BAD = 'Did not work';

  function r2(x) { return Math.round(x * 100) / 100; }

  /* Points by stage, from Settings. Kept in order: idea <= accepted <= implemented. */
  K.pts = function () {
    var i = D.num('kaizen.pointsIdea', 1), a = Math.max(i, D.num('kaizen.pointsAccepted', 3));
    return { idea: i, accepted: a, implemented: Math.max(a, D.num('kaizen.pointsImplemented', 6)) };
  };

  /* Submitter first, then team members. Codes are upper case and not repeated. */
  K.codes = function (idea) {
    var seen = {}, out = [];
    [idea.empCode].concat(String(idea.team || '').split(/[,;\s]+/)).forEach(function (c) {
      c = String(c || '').trim().toUpperCase();
      if (c && !seen[c]) { seen[c] = 1; out.push(c); }
    });
    return out;
  };

  /* Points the idea earns, by month. The idea earns "idea" points when sent, the extra for "accepted"
     in the month it was accepted, and the extra for "implemented" in the month of implementation.
     A rejected idea earns nothing. Total never goes above the implemented points. */
  K.accrual = function (i) {
    if (i.status === 'Rejected' || !i.submitDate) { return []; }
    var p = K.pts(), out = [{ month: String(i.submitDate).slice(0, 7), points: p.idea, stage: 'Idea' }];
    if (i.acceptDate) { out.push({ month: String(i.acceptDate).slice(0, 7), points: p.accepted - p.idea, stage: 'Accepted' }); }
    if (i.status === 'Implemented' && i.implementDate) {
      out.push({ month: String(i.implementDate).slice(0, 7), points: p.implemented - p.accepted, stage: 'Implemented' });
    }
    return out.filter(function (x) { return x.points > 0; });
  };
  K.total = function (i) { return r2(K.accrual(i).reduce(function (t, x) { return t + x.points; }, 0)); };

  /* Team credit: "Divide equally" (default) or "Full points to each". */
  K.share = function (n) { return HR.settings.get('kaizen.teamRule') === 'Full points to each' ? 1 : 1 / Math.max(1, n); };

  K.reviewDue = function (i) {
    return K.OPEN.indexOf(i.status) >= 0 && i.submitDate ? D.addDays(i.submitDate, D.num('kaizen.reviewDays', 15)) : '';
  };

  /* Text for reminders, or '' when nothing needs doing. */
  K.alert = function (i, today) {
    if (i.active === false) { return ''; }
    var due = K.reviewDue(i);
    if (due) {
      if (due < today) { return 'Review overdue since ' + U.fmtDate(due); }
      return due <= D.addDays(today, D.num('kaizen.remindDays', 3)) ? 'Review due ' + U.fmtDate(due) : '';
    }
    if (i.status === 'Trial' && !i.trialResult && i.trialEnd && i.trialEnd < today) { return 'Trial end date passed: record the result'; }
    return '';
  };

  /* Scorecard hook. Points go to the factor named Kaizen, which the scorecard adds as bonus (up to its maximum). */
  K.entries = function (month) {
    return Promise.all([HR.data.all('kaizen_ideas'), HR.data.all('employees')]).then(function (r) {
      var emp = {}, out = [];
      r[1].forEach(function (e) { emp[String(e.empCode).toUpperCase()] = e; });
      r[0].forEach(function (i) {
        if (i.active === false) { return; }
        var codes = K.codes(i), share = K.share(codes.length);
        K.accrual(i).forEach(function (x) {
          if (x.month !== month) { return; }
          codes.forEach(function (c) {
            if (!emp[c]) { return; }
            out.push({ empCode: c, name: emp[c].name, factor: 'Kaizen', points: r2(x.points * share), date: month + '-01',
              source: 'Kaizen idea #' + i.id, note: x.stage + ': ' + i.title });
          });
        });
      });
      return out;
    });
  };
  S.hooks.push(K.entries);
})();
