/* Rewards module: registers menu, stores and settings - Sangam HRMS (Phase 10). Must load after all other rewards_*.js files. */
(function () {
  'use strict';
  var U = HR.util, R = HR.rewards, G = 'Rewards';

  function num(key, label, d, extra) { return Object.assign({ key: 'rewards.' + key, label: label, group: G, type: 'number', default: d, min: 0 }, extra); }
  function pick(key, label, d, options, hint) { return { key: 'rewards.' + key, label: label, group: G, type: 'select', default: d, options: options, hint: hint }; }
  function amount(key, label) {
    return { key: 'rewards.' + key, label: label, group: G, type: 'money', default: '',
      hint: 'Blank = no amount. Ask the CA about tax on rewards before paying.' };
  }

  HR.registerModule({
    id: 'rewards', name: 'Rewards', menuGroup: 'Rewards', order: 570,
    stores: [{ name: 'reward_awards' }, { name: 'reward_appeals' }],
    settings: [
      pick('minGrade', 'Lowest grade that can win', 'B', ['A', 'B', 'C', 'D'], 'Grades come from the Scorecard grade bands.'),
      pick('warningBlock', 'Live warnings that stop a reward', 'Written and final', ['None', 'Written and final', 'Any warning']),
      pick('useAttendance', 'Apply the attendance rules of Employee of the Month', 'Yes', ['Yes', 'No'], 'Uses the minimum attendance and no-absence rules in "Employee of the month" settings.'),
      pick('periodStrict', 'Quarter and year: one disqualified month removes the person', 'Yes', ['Yes', 'No'],
        'No = disqualified months are left out and the average uses the other months.'),
      num('minMonthsQuarter', 'Months needed for a quarterly award', 3, { max: 3 }), num('minMonthsYear', 'Months needed for a yearly award', 10, { max: 12 }),
      num('winners', 'Winners per work type (Factory, Office, Field) for each award', 1, { min: 1 }),
      num('yearStart', 'First month of the reward year (1 = January, 4 = April)', 1, { min: 1, max: 12 }),
      num('eomGapMonths', 'Employee of the Month cannot win again within (months, 0 = no limit)', 0),
      num('safetyMinPct', 'Safety Star: lowest average Safety percent', 100, { max: 100 }),
      num('zoneMinAudits', 'Cleanest Zone: completed audits needed per month', 2),
      num('appealDays', 'Appeal allowed within (days after the period ends, 0 = no limit)', 15),
      amount('amountEom', 'Reward amount: Employee of the Month'), amount('amountQuarter', 'Reward amount: quarterly award'),
      amount('amountYear', 'Reward amount: yearly award'), amount('amountIdea', 'Reward amount: Best Idea (total for the team)'),
      amount('amountSafety', 'Reward amount: Safety Star'), amount('amountZone', 'Reward amount: Cleanest Zone')],
    menu: [{ screen: 'eom', label: 'Employee of the Month', icon: '🏆' }, { screen: 'quarter', label: 'Quarterly award', icon: '🥈' },
      { screen: 'year', label: 'Yearly award', icon: '🥇' }, { screen: 'idea', label: 'Best Idea', icon: '💡' },
      { screen: 'safety', label: 'Safety Star', icon: '🦺' }, { screen: 'zone', label: 'Cleanest Zone', icon: '🧹' },
      { screen: 'register', label: 'Awards register', icon: '📒' }, { screen: 'appeals', label: 'Reward appeals', icon: '⚖️' },
      { screen: 'sheet', label: 'Combined score sheet', icon: '📑' }],
    screens: { eom: R.screens.eom, quarter: R.screens.quarter, year: R.screens.year, idea: R.screens.idea, safety: R.screens.safety, zone: R.screens.zone,
      register: R.registerScreen, appeals: R.appealScreen, sheet: R.sheetScreen },
    homeWidgets: [{ title: 'Rewards', render: function (el) {
      return Promise.all([HR.data.all('reward_awards'), HR.data.all('reward_appeals')]).then(function (r) {
        el.textContent = 'Awards to pay: ' + r[0].filter(function (a) { return a.active !== false && a.status === 'Confirmed'; }).length +
          ' | Appeals pending: ' + r[1].filter(function (a) { return a.active !== false && a.status === 'Pending'; }).length;
      });
    } }]
  });
})();
