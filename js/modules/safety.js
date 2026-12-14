/* Safety, 5S, electricity screens - Sangam HRMS (Phase 9). Needs safety_rules.js. */
(function () {
  'use strict';
  var U = HR.util, h = HR.h, D = HR.disc, S = HR.score, F = HR.safety;

  function f(key, label, type, extra) { return Object.assign({ key: key, label: label, type: type || 'text' }, extra); }
  function req(key, label, type, extra) { return f(key, label, type, Object.assign({ required: true }, extra)); }
  function emp(label, optional) { return f('employee', label, 'select', { required: !optional, options: D.empOptions }); }
  function day(label) { return req('date', label || 'Date', 'date', { max: 'today' }); }
  function list(key, label, listKey) { return req(key, label, 'select', { options: HR.lists.optionsFn(listKey) }); }
  function person(rec) {
    var s = String(rec.employee || ''), i = s.indexOf(' - ');
    rec.empCode = s ? D.empCode(s) : ''; rec.name = i < 0 ? '' : s.slice(i + 3).trim();
    return rec;
  }
  /* cols: 'key:Label:type' */
  function screen(store, title, singular, cols, fields, more) {
    return HR.crud.screen(Object.assign({ store: store, title: title, singular: singular, exportName: store, importable: false,
      fields: fields, beforeSave: person, defaultSort: { key: cols[0].split(':')[0], dir: 'desc' },
      columns: cols.map(function (c) { var p = c.split(':'); return { key: p[0], label: p[1], type: p[2] || 'text' }; }),
      labelOf: function (r) { return singular + ' ' + (r.date ? U.fmtDate(r.date) : r.name || r.job || r.month || ''); } }, more));
  }
  var WHO = ['empCode:ID', 'name:Name'];

  var matrix = screen('ppe_matrix', 'PPE matrix by job', 'PPE rule', ['job:Job', 'item:PPE item', 'months:Replace after (months):number'],
    [list('job', 'Job (designation)', 'designations'), list('item', 'PPE item', 'ppeItems'), f('months', 'Replace after (months)', 'number', { min: 0 })]);
  var issue = screen('ppe_issues', 'PPE issue register', 'PPE issue',
    ['date:Issued:date'].concat(WHO, ['item:Item', 'qty:Qty:number', 'due:Replace by:date']),
    [day('Issue date'), emp('Employee'), list('item', 'PPE item', 'ppeItems'), req('qty', 'Quantity', 'number', { min: 1 }),
      f('due', 'Replace by', 'date')], { note: 'PPE is free to employees. No cost or recovery is recorded.' });
  var faults = screen('safety_faults', 'Daily safety tick-sheet', 'safety fault',
    ['date:Date:date'].concat(WHO, ['check:Check', 'serious:Serious', 'evidence:Evidence']),
    [day(), emp('Employee'), list('check', 'What failed', 'safetyChecks'),
      req('serious', 'Serious violation (removes this month\u2019s rewards)', 'select', { options: ['No', 'Yes'] }),
      req('evidence', 'Evidence: what was seen, where, by whom', 'textarea', { span: 2 })],
    { note: 'Enter failures only. Do not enter the same mistake again in the Scorecard tick-sheet or Conduct.' });
  var reports = screen('safety_reports', 'Near-miss and incident reports', 'report',
    ['date:Date:date', 'kind:Type', 'place:Place', 'details:What happened', 'action:Action taken', 'status:Status'],
    [day(), req('kind', 'Type', 'select', { options: ['Near-miss', 'Incident'] }), req('place', 'Place'),
      emp('Reported by (optional)', true), req('details', 'What happened', 'textarea', { span: 2 }),
      f('action', 'Action taken', 'textarea', { span: 2 }), req('status', 'Status', 'select', { options: ['Open', 'Closed'] })],
    { note: 'Reporting never lowers a score.' });
  var zones = screen('zones', 'Zones and owners', 'zone', ['zone:Zone'].concat(WHO),
    [req('zone', 'Zone name', 'text', { unique: true }), emp('Zone owner')]);
  var audits = screen('audits', '5S audits', 'audit', ['date:Date:date', 'zone:Zone'].concat(WHO, ['result:Result', 'remarks:Remarks']),
    [req('date', 'Audit date', 'date'), req('zone', 'Zone', 'select', { options: function () {
      return HR.data.all('zones').then(function (z) { return z.filter(function (x) { return x.active !== false; }).map(function (x) { return x.zone; }); });
    } }), emp('Zone owner'), req('result', 'Result', 'select', { options: ['Planned', 'Passed', 'Failed'] }),
      f('before', 'Before photo', 'image'), f('after', 'After photo', 'image'), f('remarks', 'Remarks', 'textarea', { span: 2 })]);
  var switches = screen('switch_checks', 'Switch-off checklist', 'switch-off check',
    ['date:Date:date', 'area:Area', 'item:Item', 'result:Result'].concat(WHO),
    [day(), req('area', 'Area'), list('item', 'Item', 'switchItems'), req('result', 'Result', 'select', { options: ['Switched off', 'Left on'] }),
      emp('Person responsible (needed for a deduction)', true)]);
  var power = screen('power_months', 'Electricity against production', 'month',
    ['month:Month (MM-YYYY)', 'units:Electricity units:number', 'production:Production:number', 'ratio:Units per piece:number'],
    [req('month', 'Month (MM-YYYY)', 'text', { unique: true, validate: function (v) { if (!S.key(v)) { return 'Use MM-YYYY'; } } }),
      req('units', 'Electricity units', 'number', { min: 0 }), req('production', 'Production (pieces)', 'number', { min: 0 })],
    { beforeSave: function (r) { r.ratio = r.production > 0 ? Math.round(100 * r.units / r.production) / 100 : ''; return r; },
      defaultSort: { key: 'ratio', dir: 'desc' }, note: 'For review only. It does not change any person\u2019s score.' });

  function plan() {
    var month = U.today().slice(0, 7), last = Number(D.monthEnd(month).slice(8)), from = Number(U.today().slice(8));
    return Promise.all([HR.data.all('zones'), HR.data.all('audits')]).then(function (r) {
      var rows = [];
      r[0].filter(function (z) { return z.active !== false; }).forEach(function (z) {
        var used = r[1].filter(function (a) { return a.active !== false && a.zone === z.zone && a.date.slice(0, 7) === month; })
          .map(function (a) { return a.date; });
        var free = [];
        for (var d = from; d <= last; d++) {
          var iso = month + '-' + U.pad(d);
          if (used.indexOf(iso) < 0 && new Date(iso + 'T12:00').getDay() !== 0) { free.push(iso); }
        }
        for (var n = used.length; n < D.num('safety.auditsPerMonth', 2) && free.length; n++) {
          rows.push({ date: free.splice(Math.floor(Math.random() * free.length), 1)[0], zone: z.zone, empCode: z.empCode, name: z.name,
            employee: z.employee, result: 'Planned' });
        }
      });
      if (rows.length) { return HR.data.saveMany('audits', rows, { reason: 'Random audit dates', label: function (x) { return 'Audit ' + x.zone; } }).then(function () { return rows.length; }); }
      return 0;
    });
  }
  var auditScreen = { title: '5S audits', render: function (c) {
    c.innerHTML = '';
    var box = h('div', {});
    c.appendChild(h('p', {}, [h('button', { class: 'btn', text: 'Pick random audit dates for this month', onClick: function () {
      plan().then(function (n) { HR.ui.toast(n + ' audit date(s) added.'); audits.render(box); }).catch(function (e) { HR.ui.toast(e.message, 'err'); });
    } })]));
    c.appendChild(box); audits.render(box);
  } };

  function trace(c) {
    c.innerHTML = '';
    var m = h('input', {}), box = h('div', {});
    m.type = 'month'; m.value = U.today().slice(0, 7);
    function show() {
      var month = m.value, names = [F.factor.fault(), F.factor.audit(), F.factor.power()];
      Promise.all([F.entries(month), HR.data.all('score_marks'), S.closed(month)]).then(function (r) {
        var ticks = r[1].filter(function (x) { return x.active !== false && x.month === month && names.indexOf(x.factor) >= 0; })
          .map(function (x) { return { empCode: x.empCode, name: x.name, factor: x.factor, points: x.points, date: x.date,
            source: 'Scorecard tick-sheet #' + x.id, note: x.note }; });
        var all = r[0].concat(ticks), seen = {};
        all.forEach(function (x) { var k = x.empCode + x.date + x.factor; seen[k] = (seen[k] || 0) + 1; });
        all.forEach(function (x, i) {
          x.id = i + 1; x.check = seen[x.empCode + x.date + x.factor] > 1 ? 'CHECK: two entries same day' : '';
          x.reward = x.block ? 'Rewards removed' : '';
        });
        box.innerHTML = '';
        if (r[2]) { box.appendChild(h('p', { text: 'This month is closed. Later entries here do not change its saved scores.' })); }
        var t = h('div', {}); box.appendChild(t);
        HR.table.create({ container: t, title: 'Score trace', rows: all, statusFilter: false, exportName: 'score_trace_' + month,
          searchFields: ['empCode', 'name', 'note'], filters: [{ key: 'factor', label: 'Factor', options: 'auto' }],
          columns: [{ key: 'empCode', label: 'ID' }, { key: 'name', label: 'Name' }, { key: 'factor', label: 'Factor' },
            { key: 'points', label: 'Points off', type: 'number' }, { key: 'date', label: 'Date', type: 'date' }, { key: 'source', label: 'Record' },
            { key: 'note', label: 'Evidence' }, { key: 'reward', label: 'Reward' }, { key: 'check', label: 'Check' }] });
      }).catch(function (e) { HR.ui.toast(e.message, 'err'); });
    }
    m.onchange = show;
    c.appendChild(h('p', {}, ['Month ', m])); c.appendChild(box); show();
  }

  function num(key, label, d) { return { key: 'safety.' + key, label: label, group: 'Safety and 5S', type: 'number', default: d, min: 0 }; }
  function txt(key, label, d) { return { key: 'safety.' + key, label: label, group: 'Safety and 5S', type: 'text', default: d }; }
  var menu = [['faults', 'Safety tick-sheet', faults], ['reports', 'Near-miss reports', reports], ['matrix', 'PPE matrix', matrix],
    ['issue', 'PPE issue', issue], ['zones', 'Zones', zones], ['audits', '5S audits', auditScreen], ['switches', 'Switch-off', switches],
    ['power', 'Electricity', power], ['trace', 'Score trace', { title: 'Score trace', render: trace }]];
  var screens = {};
  menu.forEach(function (x) { screens[x[0]] = x[2]; });

  HR.registerModule({
    id: 'safety', name: 'Safety, 5S, electricity', menuGroup: 'Safety and 5S', order: 540,
    stores: ['ppe_matrix', 'ppe_issues', 'safety_faults', 'safety_reports', 'zones', 'audits', 'switch_checks', 'power_months']
      .map(function (n) { return { name: n }; }),
    lists: [{ key: 'ppeItems', label: 'PPE items', singular: 'PPE item', seed: ['Safety shoes', 'Gloves', 'Goggles', 'Helmet', 'Ear plugs', 'Mask'] },
      { key: 'safetyChecks', label: 'Safety checks', singular: 'check', seed: ['PPE not used', 'Unsafe working', 'Unsafe condition ignored'] },
      { key: 'switchItems', label: 'Switch-off items', singular: 'item', seed: ['Lights', 'Fans', 'Machine', 'Computer', 'AC', 'Soldering station'] }],
    settings: [num('pointsFault', 'Safety points off: fault', 3), num('pointsSerious', 'Safety points off: serious violation', 15),
      num('pointsAudit', '5S points off zone owner: failed audit', 3), num('pointsSwitch', 'Electricity points off: left on', 2),
      num('auditsPerMonth', 'Random audits per zone per month', 2), txt('factorSafety', 'Safety factor name', 'Safety'),
      txt('factor5S', '5S factor name', 'Cleanliness and 5S'), txt('factorPower', 'Electricity factor name', 'Electricity and resource saving')],
    menu: menu.map(function (x) { return { screen: x[0], label: x[1], icon: '🦺' }; }),
    screens: screens
  });
})();
