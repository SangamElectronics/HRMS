/* Safety, 5S, electricity rules (no screens) - Sangam HRMS (Phase 9). Load after discipline_rules.js. */
(function () {
  'use strict';
  var U = HR.util, D = HR.disc, S = HR.score, F = HR.safety = {};

  F.factor = {
    fault: function () { return HR.settings.get('safety.factorSafety') || 'Safety'; },
    audit: function () { return HR.settings.get('safety.factor5S') || 'Cleanliness and 5S'; },
    power: function () { return HR.settings.get('safety.factorPower') || 'Electricity and resource saving'; }
  };

  /* Every deduction from Phase 9 records. near-miss reports are never read here. */
  F.entries = function (month) {
    return Promise.all(['safety_faults', 'audits', 'switch_checks'].map(function (s) { return HR.data.all(s); })).then(function (r) {
      var out = [];
      function each(rows, source, test, factor, points, note) {
        rows.forEach(function (x) {
          if (x.active === false || String(x.date).slice(0, 7) !== month || !x.empCode || !test(x)) { return; }
          out.push({ empCode: x.empCode, name: x.name, factor: factor, points: points(x), date: x.date,
            source: source + ' #' + x.id, note: note(x), block: x.serious === 'Yes' });
        });
      }
      each(r[0], 'Safety tick-sheet', function () { return true; }, F.factor.fault(),
        function (x) { return D.num(x.serious === 'Yes' ? 'safety.pointsSerious' : 'safety.pointsFault', x.serious === 'Yes' ? 15 : 3); },
        function (x) { return x.check + ': ' + x.evidence; });
      each(r[1], '5S audit', function (x) { return x.result === 'Failed'; }, F.factor.audit(),
        function () { return D.num('safety.pointsAudit', 3); }, function (x) { return x.zone + ': ' + (x.remarks || ''); });
      each(r[2], 'Switch-off check', function (x) { return x.result === 'Left on'; }, F.factor.power(),
        function () { return D.num('safety.pointsSwitch', 2); }, function (x) { return x.area + ': ' + x.item; });
      return out;
    });
  };
  S.hooks.push(F.entries);
})();
