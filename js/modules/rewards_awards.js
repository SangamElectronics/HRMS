/* Award screens: Employee of the Month, quarterly, yearly, Best Idea, Safety Star, Cleanest Zone - Sangam HRMS (Phase 10).
   Load after rewards_special.js. A disqualified employee is never in the list; "Why is someone missing?" explains. */
(function () {
  'use strict';
  var U = HR.util, h = HR.h, D = HR.disc, R = HR.rewards;

  function fail(e) { HR.ui.toast(e.message, 'err'); }
  function r2(x) { return Math.round(x * 100) / 100; }
  function opt(sel, value, text) { sel.appendChild(h('option', { value: value, text: text })); }
  function money(key) { var v = HR.settings.get(key); return v === '' || v == null || isNaN(Number(v)) ? '' : Number(v); }
  function lab(r) { return r.awardKind + ' ' + r.periodLabel + ' ' + r.empCode; }

  /* Employee of the Month: leave out people who won within the gap (Settings), so the same person is not chosen again too soon. */
  function gap(res, key) {
    var g = D.num('rewards.eomGapMonths', 0);
    if (!(g > 0)) { return Promise.resolve(res); }
    var from = D.addMonths(key + '-01', -g).slice(0, 7);
    return HR.data.all('reward_awards').then(function (all) {
      var won = {};
      all.forEach(function (a) {
        if (a.active !== false && a.status !== 'Withdrawn' && a.awardKind === R.AWARDS.eom && a.periodKey < key && a.periodKey >= from) { won[a.empCode] = a.periodKey; }
      });
      var keep = [];
      res.listed.forEach(function (x) {
        if (won[x.empCode]) { res.not[x.empCode] = { name: x.name, type: x.type, why: 'Won Employee of the Month for ' + won[x.empCode] + ' (gap rule: ' + g + ' month(s))' }; }
        else { keep.push(x); }
      });
      res.listed = R.rankGroups(keep);
      return res;
    });
  }

  /* cfg: {title, awardName, scopes, build, columns, amountKey, records(row), intro, after, filters} */
  R.awardScreen = function (cfg) {
    return { title: cfg.title, render: function (c) {
      c.innerHTML = '';
      var scope = h('select', {}), period = h('select', {}), msg = h('p', {}), out = h('div', {}), why = h('p', {}), code = h('input', {}), current = null;
      code.size = 12; code.placeholder = 'Employee ID';
      cfg.scopes.forEach(function (s) { opt(scope, s, R.SCOPES[s]); });
      function periods() {
        period.innerHTML = '';
        R.keys(scope.value, U.today()).forEach(function (k) { opt(period, k, R.label(scope.value, k)); });
      }
      function build(sc, key, progress) {
        return cfg.build(sc, key, progress).then(function (res) { return cfg.after ? cfg.after(res, key) : res; });
      }

      function show() {
        var sc = scope.value, key = period.value;
        why.textContent = ''; out.innerHTML = ''; msg.textContent = 'Calculating…';
        build(sc, key, function (n, t) { msg.textContent = 'Calculating month ' + n + ' of ' + t + '…'; }).then(function (res) {
          return HR.data.all('reward_awards').then(function (all) {
            var mine = all.filter(function (a) { return a.active !== false && a.status !== 'Withdrawn' && a.awardKind === cfg.awardName && a.scope === sc && a.periodKey === key; });
            current = { sc: sc, key: key, res: res };
            res.listed.forEach(function (x) { x.awarded = mine.some(function (a) { return a.rowKey === x.key; }) ? 'Yes' : ''; });
            msg.textContent = R.label(sc, key) + ': ' + res.listed.length + ' listed.' + (R.end(sc, key) >= U.today() ? ' This period is not finished: the list can still change.' : '') +
              (res.months.length ? '' : ' No month in this period has started yet.') + ' ' + (cfg.intro || '');
            var box = h('div', {}); out.appendChild(box);
            HR.table.create({ container: box, title: cfg.title + ' - ' + R.label(sc, key), rows: res.listed, statusFilter: false, pageSize: 25,
              exportName: cfg.title.toLowerCase().replace(/[^a-z]+/g, '_') + '_' + key, printOrientation: 'landscape', searchFields: ['empCode', 'name', 'zone', 'title'],
              filters: cfg.filters || [], columns: cfg.columns.concat([{ key: 'awarded', label: 'Awarded' }]),
              actions: [{ label: 'Award', show: function (row) { return !row.awarded; }, onClick: function (row) { award(row); } }] });
          });
        }).catch(function (e) { msg.textContent = ''; fail(e); });
      }

      function award(row) {
        var sc = current.sc, key = current.key;
        build(sc, key).then(function (res) {
          if (!res.listed.some(function (x) { return x.key === row.key; })) { throw new Error('This person or idea is no longer eligible. Press Show again.'); }
          return HR.data.all('reward_awards');
        }).then(function (all) {
          var recs = cfg.records(row), group = recs[0].group || '';
          var open = all.filter(function (a) {
            return a.active !== false && a.status !== 'Withdrawn' && a.awardKind === cfg.awardName && a.scope === sc && a.periodKey === key && (a.group || '') === group;
          });
          var chosen = {}; open.forEach(function (a) { chosen[a.rowKey] = 1; });
          var ask = Object.keys(chosen).length >= R.winners() ? HR.ui.confirm({ title: 'Winner already chosen', confirmLabel: 'Award as well',
            message: Object.keys(chosen).length + ' winner(s) already chosen for ' + (group ? group + ' ' : '') + R.label(sc, key) +
              '. Award this one as well (for example a tie)? The number of winners is set in Settings.' }) : Promise.resolve({ ok: true });
          return ask.then(function (a) {
            if (!a || !a.ok) { return null; }
            HR.form.open({ title: 'Award: ' + cfg.awardName, askReason: false,
              fields: [{ key: 'amount', label: 'Reward amount in rupees (total for all winners of this entry)', type: 'money', min: 0,
                hint: 'Blank = no amount yet. Default comes from Settings.' }, { key: 'note', label: 'Note', type: 'text', maxLength: 200 }],
              values: { amount: money(cfg.amountKey) },
              onSave: function (v) {
                recs.forEach(function (x) {
                  if (open.some(function (a2) { return a2.rowKey === row.key && a2.empCode === x.empCode; })) { D.bad(x.empCode + ' already has this award.', 'amount'); }
                });
                var total = v.amount === '' || v.amount == null ? '' : Number(v.amount), each = total === '' ? '' : r2(total / recs.length);
                var rows = recs.map(function (x, n) {
                  return { awardKind: cfg.awardName, scope: sc, periodKey: key, periodLabel: R.label(sc, key), rowKey: row.key, group: x.group || '',
                    empCode: x.empCode, name: x.name, detail: x.detail, score: x.score, status: 'Confirmed', awardedOn: U.today(), paidOn: '',
                    note: String(v.note || '').trim(), amount: total === '' ? '' : n === 0 ? r2(total - each * (recs.length - 1)) : each };
                });
                return HR.data.saveMany('reward_awards', rows, { reason: 'Award confirmed', label: lab }).then(show);
              } });
            return null;
          });
        }).catch(fail);
      }

      function lookup() {
        var k = code.value.trim().toUpperCase();
        if (!current || !k) { why.textContent = 'Press Show first, then type an ID.'; return; }
        var n = current.res.not[k], l = current.res.listed.filter(function (x) { return String(x.empCode).toUpperCase() === k || String(x.zone || '').toUpperCase() === k; })[0];
        why.textContent = n ? k + ' ' + n.name + ' is not listed: ' + n.why + '.'
          : l ? k + ' is listed' + (l.rank ? ' at rank ' + l.rank : '') + '.'
          : k + ' has no score for this period (not active, joined later, no days worked, or the month has not started).';
      }

      scope.onchange = function () { periods(); };
      periods();
      var bar = [];
      if (cfg.scopes.length > 1) { bar.push('Look at ', scope, ' '); }
      bar.push(period, ' ', h('button', { class: 'btn', text: 'Show', onClick: show }));
      c.appendChild(h('p', {}, bar));
      c.appendChild(msg); c.appendChild(out);
      c.appendChild(h('p', {}, ['Why is someone missing? ', code, ' ', h('button', { class: 'btn', text: 'Check', onClick: lookup })]));
      c.appendChild(why);
    } };
  };

  var GROUP_COLS = [{ key: 'rank', label: 'Rank', type: 'number' }, { key: 'empCode', label: 'ID' }, { key: 'name', label: 'Name' },
    { key: 'department', label: 'Department' }, { key: 'type', label: 'Work type' }, { key: 'months', label: 'Months', type: 'number' },
    { key: 'total', label: 'Average score', type: 'number' }, { key: 'kaizen', label: 'Kaizen', type: 'number' }, { key: 'grade', label: 'Grade' },
    { key: 'note', label: 'Note' }];
  var TYPE_FILTER = [{ key: 'type', label: 'Work type', options: 'auto' }];
  function personAward(row) { return [{ empCode: row.empCode, name: row.name, group: row.type, detail: 'Average score ' + row.total, score: row.total }]; }
  function groupScreen(title, name, scope, amountKey) {
    return R.awardScreen({ title: title, awardName: name, scopes: [scope], columns: GROUP_COLS, filters: TYPE_FILTER, amountKey: amountKey, records: personAward,
      build: function (sc, key, progress) { return R.rank(name, sc, key, progress); }, after: scope === 'month' ? gap : null,
      intro: 'Ranked inside Factory, Office and Field. Disqualified employees are not listed.' });
  }

  R.screens = {
    eom: groupScreen('Employee of the Month', R.AWARDS.eom, 'month', 'rewards.amountEom'),
    quarter: groupScreen('Quarterly award', R.AWARDS.quarter, 'quarter', 'rewards.amountQuarter'),
    year: groupScreen('Yearly award', R.AWARDS.year, 'year', 'rewards.amountYear'),
    idea: R.awardScreen({ title: 'Best Idea', awardName: R.AWARDS.idea, scopes: ['month', 'quarter', 'year'], amountKey: 'rewards.amountIdea',
      build: R.ideas, intro: 'Only implemented ideas with proof. Highest benefit first.',
      columns: [{ key: 'rank', label: 'Rank', type: 'number' }, { key: 'id', label: 'Idea #', type: 'number' }, { key: 'title', label: 'Idea' },
        { key: 'people', label: 'Credit to' }, { key: 'date', label: 'Implemented', type: 'date' }, { key: 'benefit', label: 'Benefit', type: 'money' },
        { key: 'points', label: 'Points', type: 'number' }],
      records: function (row) {
        return row.list.map(function (p) { return { empCode: p.empCode, name: p.name, group: '', detail: 'Idea #' + row.id + ' ' + row.title, score: row.points }; });
      } }),
    safety: R.awardScreen({ title: 'Safety Star', awardName: R.AWARDS.safety, scopes: ['month', 'quarter', 'year'], amountKey: 'rewards.amountSafety',
      build: R.safety, intro: 'Best average Safety factor. Needs enough months and no conduct block.', filters: TYPE_FILTER,
      columns: [{ key: 'rank', label: 'Rank', type: 'number' }, { key: 'empCode', label: 'ID' }, { key: 'name', label: 'Name' },
        { key: 'department', label: 'Department' }, { key: 'type', label: 'Work type' }, { key: 'months', label: 'Months', type: 'number' },
        { key: 'pct', label: 'Safety %', type: 'number' }, { key: 'total', label: 'Average score', type: 'number' }],
      records: function (row) { return [{ empCode: row.empCode, name: row.name, group: row.type, detail: 'Safety average ' + row.pct + '%', score: row.pct }]; } }),
    zone: R.awardScreen({ title: 'Cleanest Zone', awardName: R.AWARDS.zone, scopes: ['month', 'quarter', 'year'], amountKey: 'rewards.amountZone',
      build: R.zones, intro: 'Best 5S audit pass rate. The zone owner receives the award. Type a zone name in the check box.',
      columns: [{ key: 'rank', label: 'Rank', type: 'number' }, { key: 'zone', label: 'Zone' }, { key: 'empCode', label: 'Owner ID' },
        { key: 'name', label: 'Owner' }, { key: 'audits', label: 'Audits', type: 'number' }, { key: 'passed', label: 'Passed', type: 'number' },
        { key: 'failed', label: 'Failed', type: 'number' }, { key: 'rate', label: 'Pass %', type: 'number' }],
      records: function (row) { return [{ empCode: row.empCode, name: row.name, group: '', detail: 'Zone ' + row.zone + ' pass rate ' + row.rate + '%', score: row.rate }]; } })
  };
})();
