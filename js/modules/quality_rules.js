/* Quality rules (no screens) - Sangam HRMS (Phase 10). Load after safety_rules.js. */
(function () {
  'use strict';
  var D = HR.disc, S = HR.score, Q = HR.quality = {};

  Q.KINDS = ['Rework', 'Rejection', 'Material waste'];
  Q.CAUSES = ['Employee', 'Design', 'Supplier', 'Machine', 'To be decided'];
  Q.NEED_SOURCE = ['Design', 'Supplier', 'Machine'];

  Q.factor = function () { return HR.settings.get('quality.factorName') || 'Quality and material care'; };

  /* Points taken off: the number typed on the record, else the Settings value for that kind. */
  Q.points = function (rec) {
    var own = Number(rec.points);
    if (rec.points !== '' && rec.points != null && own > 0) { return own; }
    var key = rec.kind === 'Rework' ? 'quality.pointsRework' : rec.kind === 'Rejection' ? 'quality.pointsRejection' : 'quality.pointsWaste';
    return D.num(key, { Rework: 2, Rejection: 3, 'Material waste': 2 }[rec.kind] || 0);
  };

  /* Only an employee-fault record with a named employee can change a score. */
  Q.counts = function (rec) { return rec.active !== false && rec.cause === 'Employee' && !!rec.empCode; };

  Q.effect = function (rec) {
    if (rec.cause === 'Employee') { return 'Score -' + Q.points(rec); }
    return rec.cause === 'To be decided' ? 'Pending: no score effect yet' : 'No score effect';
  };

  /* Scorecard hook: month 'YYYY-MM' -> promise of [{empCode, factor, points, ...}]. */
  Q.entries = function (month) {
    return HR.data.all('quality_records').then(function (rows) {
      return rows.filter(function (r) { return Q.counts(r) && String(r.date).slice(0, 7) === month; }).map(function (r) {
        return { empCode: r.empCode, name: r.name, factor: Q.factor(), points: Q.points(r), date: r.date,
          source: 'Quality record #' + r.id, note: r.kind + ': ' + r.item };
      });
    });
  };
  S.hooks.push(Q.entries);
})();
