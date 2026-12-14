/* Kaizen ideas: list, reminders, points. Registers "Quality and Kaizen" menu items - Sangam HRMS (Phase 10).
   Load after kaizen_steps.js. */
(function () {
  'use strict';
  var U = HR.util, h = HR.h, D = HR.disc, K = HR.kaizen;

  function btn(text, fn) { return h('button', { class: 'btn', text: text, onClick: fn }); }
  function fail(e) { HR.ui.toast(e.message, 'err'); }
  function lab(r) { return 'Kaizen idea #' + (r.id || '') + ' ' + r.title; }

  function fields() {
    return [
      { key: 'employee', label: 'Idea given by', type: 'select', required: true, options: D.empOptions },
      { key: 'team', label: 'Team members (IDs, comma separated)', type: 'text', maxLength: 120,
        hint: 'Optional. Do not repeat the person above. Points are shared as set in Settings.' },
      { key: 'submitDate', label: 'Date given', type: 'date', required: true, max: 'today' },
      { key: 'title', label: 'Idea title', type: 'text', required: true, maxLength: 100 },
      { key: 'area', label: 'Department or area', type: 'select', options: HR.lists.optionsFn('departments') },
      { key: 'problem', label: 'Problem today', type: 'textarea', required: true, span: 2 },
      { key: 'idea', label: 'Your idea', type: 'textarea', required: true, span: 2 },
      { key: 'expected', label: 'Expected benefit', type: 'textarea', required: true, span: 2 }
    ];
  }

  function edit(old, reload) {
    HR.form.open({
      title: old ? 'Edit idea' : 'Add idea', fields: fields(), askReason: HR.ui.reasonRequired() || !!old,
      values: old ? Object.assign({}, old, { employee: old.empCode + ' - ' + old.name }) : { submitDate: U.today() },
      onSave: function (v, reason) {
        var code = D.empCode(v.employee);
        if (v.submitDate > U.today()) { D.bad('Date cannot be in the future.', 'submitDate'); }
        return HR.data.all('employees').then(function (all) {
          var active = {};
          all.forEach(function (e) { if (e.active !== false) { active[String(e.empCode).toUpperCase()] = e; } });
          if (!active[code]) { D.bad('Employee not found.', 'employee'); }
          var team = K.codes({ empCode: '', team: v.team }).filter(function (c) { return c !== code; });
          team.forEach(function (c) { if (!active[c]) { D.bad('Team member ' + c + ' is not an active employee.', 'team'); } });
          var rec = Object.assign({}, old || {}, { empCode: code, name: active[code].name, department: active[code].department || '',
            team: team.join(', '), submitDate: v.submitDate, title: v.title.trim(), area: v.area || '', problem: v.problem.trim(),
            idea: v.idea.trim(), expected: v.expected.trim(), status: old ? old.status : 'Submitted' });
          return HR.data.save('kaizen_ideas', rec, { reason: reason || 'Idea recorded', label: lab });
        }).then(function () { reload(); });
      }
    });
  }

  function ideas(container) {
    container.innerHTML = '';
    var box = h('div', {});
    function load() {
      HR.data.all('kaizen_ideas').then(function (all) {
        var today = U.today();
        var rows = all.map(function (i) {
          return Object.assign({}, i, { due: K.reviewDue(i), reminder: K.alert(i, today), points: K.total(i), people: K.codes(i).join(', ') });
        });
        box.innerHTML = '';
        function toggle(on) {
          return function (row) {
            HR.ui.confirm({ title: on ? 'Activate idea' : 'Deactivate idea', message: lab(row), askReason: true, danger: !on }).then(function (a) {
              if (a && a.ok) { return HR.data.setActive('kaizen_ideas', row.id, on, a.reason, lab).then(load); }
            }).catch(fail);
          };
        }
        HR.table.create({ container: box, title: 'Kaizen ideas', rows: rows, exportName: 'kaizen_ideas', printOrientation: 'landscape',
          defaultSort: { key: 'submitDate', dir: 'desc' }, searchFields: ['title', 'name', 'empCode', 'people'],
          filters: [{ key: 'status', label: 'Status', options: K.STATUS }],
          columns: [{ key: 'id', label: '#', type: 'number' }, { key: 'submitDate', label: 'Given', type: 'date' }, { key: 'empCode', label: 'ID' },
            { key: 'name', label: 'Name' }, { key: 'title', label: 'Idea' }, { key: 'status', label: 'Status' },
            { key: 'due', label: 'Review due', type: 'date' }, { key: 'points', label: 'Points', type: 'number' },
            { key: 'benefitAmount', label: 'Benefit', type: 'money' }, { key: 'reminder', label: 'Reminder' }],
          actions: [
            { label: 'Open', onClick: function (row) { K.file(row.id, load); } },
            { label: 'Edit', show: function (r) { return r.active !== false && K.OPEN.indexOf(r.status) >= 0; },
              onClick: function (row) { HR.data.get('kaizen_ideas', row.id).then(function (i) { edit(i, load); }).catch(fail); } },
            { label: 'Deactivate', show: function (r) { return r.active !== false; }, onClick: toggle(false) },
            { label: 'Activate', show: function (r) { return r.active === false; }, onClick: toggle(true) }] });
      }).catch(fail);
    }
    container.appendChild(h('p', {}, [btn('Add idea', function () { edit(null, load); }), ' ',
      'Every idea gets a review within ' + D.num('kaizen.reviewDays', 15) + ' days. Open an idea to accept, trial, show proof and implement it.']));
    container.appendChild(box);
    load();
  }

  /* Ideas that need action: review due or overdue, and trials past their end date. */
  function due(container) {
    container.innerHTML = '';
    HR.data.all('kaizen_ideas').then(function (all) {
      var today = U.today();
      var rows = all.filter(function (i) { return K.alert(i, today); }).map(function (i) {
        return { id: i.id, submitDate: i.submitDate, empCode: i.empCode, name: i.name, title: i.title, status: i.status,
          due: K.reviewDue(i) || i.trialEnd || '', reminder: K.alert(i, today) };
      });
      container.appendChild(h('p', { text: rows.length ? rows.length + ' idea(s) need action.' : 'Nothing is due. Every idea is reviewed in time.' }));
      var box = h('div', {}); container.appendChild(box);
      HR.table.create({ container: box, title: 'Reviews and trials to act on', rows: rows, statusFilter: false, exportName: 'kaizen_reminders',
        defaultSort: { key: 'due', dir: 'asc' }, searchFields: ['title', 'name', 'empCode'],
        columns: [{ key: 'id', label: '#', type: 'number' }, { key: 'submitDate', label: 'Given', type: 'date' }, { key: 'empCode', label: 'ID' },
          { key: 'name', label: 'Name' }, { key: 'title', label: 'Idea' }, { key: 'status', label: 'Status' },
          { key: 'due', label: 'Due', type: 'date' }, { key: 'reminder', label: 'Reminder' }],
        actions: [{ label: 'Open', onClick: function (row) { K.file(row.id, function () { due(container); }); } }] });
    }).catch(fail);
  }

  /* Kaizen points for one month, and any older tick-sheet Kaizen entries (possible double counting). */
  function points(container) {
    container.innerHTML = '';
    var m = h('input', {}), box = h('div', {});
    m.type = 'month'; m.value = U.today().slice(0, 7);
    function show() {
      var month = m.value;
      Promise.all([K.entries(month), HR.data.all('score_marks')]).then(function (r) {
        var rows = r[0].map(function (x, n) { return { id: n + 1, empCode: x.empCode, name: x.name, points: x.points, source: x.source, note: x.note, check: '' }; });
        r[1].forEach(function (x) {
          if (x.active !== false && x.month === month && x.factor === 'Kaizen') {
            rows.push({ id: rows.length + 1, empCode: x.empCode, name: x.name, points: x.points, source: 'Scorecard tick-sheet #' + x.id,
              note: x.note, check: 'CHECK: old tick-sheet entry; do not count the same idea twice' });
          }
        });
        box.innerHTML = '';
        box.appendChild(h('p', { text: 'These points are added to the scorecard as Kaizen bonus (up to the maximum in Scorecard factors). ' +
          'Use this screen instead of tick-sheet Kaizen entries.' }));
        var t = h('div', {}); box.appendChild(t);
        HR.table.create({ container: t, title: 'Kaizen points', rows: rows, statusFilter: false, exportName: 'kaizen_points_' + month,
          searchFields: ['empCode', 'name', 'note'], defaultSort: { key: 'empCode', dir: 'asc' },
          columns: [{ key: 'empCode', label: 'ID' }, { key: 'name', label: 'Name' }, { key: 'points', label: 'Points', type: 'number' },
            { key: 'source', label: 'Record' }, { key: 'note', label: 'Idea' }, { key: 'check', label: 'Check' }] });
      }).catch(fail);
    }
    m.onchange = show;
    container.appendChild(h('p', {}, ['Month ', m]));
    container.appendChild(box);
    show();
  }

  function num(key, label, d) { return { key: 'kaizen.' + key, label: label, group: 'Kaizen', type: 'number', default: d, min: 0 }; }

  HR.registerModule({
    id: 'kaizen', name: 'Kaizen ideas', menuGroup: 'Quality and Kaizen', order: 555,
    stores: [{ name: 'kaizen_ideas' }],
    settings: [num('reviewDays', 'Review every idea within (days)', 15), num('remindDays', 'Remind this many days before review is due', 3),
      num('pointsIdea', 'Points: idea given', 1), num('pointsAccepted', 'Points: idea accepted (total)', 3),
      num('pointsImplemented', 'Points: idea implemented (total)', 6),
      { key: 'kaizen.teamRule', label: 'Team credit', group: 'Kaizen', type: 'select', default: 'Divide equally', options: ['Divide equally', 'Full points to each'] },
      { key: 'kaizen.trialRequired', label: 'Trial needed before implementing', group: 'Kaizen', type: 'select', default: 'Yes', options: ['Yes', 'No'] }],
    menu: [{ screen: 'ideas', label: 'Kaizen ideas', icon: '💡' }, { screen: 'due', label: 'Reviews due', icon: '⏰' },
      { screen: 'points', label: 'Kaizen points', icon: '➕' }],
    screens: { ideas: { title: 'Kaizen ideas', render: ideas }, due: { title: 'Kaizen reviews due', render: due },
      points: { title: 'Kaizen points', render: points } },
    homeWidgets: [{ title: 'Kaizen', render: function (el) {
      return HR.data.all('kaizen_ideas').then(function (all) {
        var t = U.today(), on = all.filter(function (i) { return i.active !== false; });
        var over = on.filter(function (i) { return K.reviewDue(i) && K.reviewDue(i) < t; }).length;
        el.textContent = 'Reviews overdue: ' + over + ' | Needing action: ' + on.filter(function (i) { return K.alert(i, t); }).length +
          ' | Ideas this month: ' + on.filter(function (i) { return String(i.submitDate).slice(0, 7) === t.slice(0, 7); }).length;
      });
    } }]
  });
})();
