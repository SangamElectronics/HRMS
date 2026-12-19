/* Daily walk-round module: registers menu, store and settings - Sangam HRMS (Phase 17).
   Must load after walkround_rules.js, walkround_daily.js and walkround_tools.js. */
(function () {
  'use strict';
  var U = HR.util, W = HR.walk, G = 'Daily walk-round';

  function num(key, label, d, extra) { return Object.assign({ key: 'walk.' + key, label: label, group: G, type: 'number', default: d, min: 0 }, extra); }

  HR.registerModule({
    id: 'walkround', name: 'Daily walk-round', menuGroup: 'Daily walk-round', order: 535,
    stores: [{ name: 'walk_coverage' }],
    settings: [
      num('points5S', '5S points off a person for a work-area exception', 3),
      num('alertDays', 'Warn when a zone has not been walked for (days)', 3, { min: 1 }),
      num('minCoveragePct', 'Month-end check: lowest zone coverage (%)', 80, { max: 100 }),
      num('sheetRows', 'Blank lines on the printed exception sheet', 25, { min: 5, max: 60 }),
      { key: 'walk.skipSunday', label: 'Do not count Sundays as walk-round days', group: G, type: 'select', default: 'Yes', options: ['Yes', 'No'] }],
    menu: [{ screen: 'daily', label: 'Daily walk-round', icon: '📝' }, { screen: 'import', label: 'Import exception sheet', icon: '📥' },
      { screen: 'sheet', label: 'Printable sheet', icon: '🖨️' }, { screen: 'coverage', label: 'Coverage and month-end', icon: '📊' }],
    screens: { daily: W.dailyScreen, import: W.importScreen, sheet: W.sheetScreen, coverage: W.coverageScreen },
    homeWidgets: [{ title: 'Walk-round today', render: function (el) {
      var today = U.today();
      return Promise.all([W.zones(), W.walked(), W.forDate(today)]).then(function (r) {
        var done = r[1].filter(function (x) { return x.date === today; }).length;
        el.textContent = 'Zones walked: ' + done + ' of ' + r[0].length + ' | Exceptions today: ' + r[2].length;
      });
    } }]
  });
})();