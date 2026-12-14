/* Scorecard screens: tick-sheet, monthly result, factor versions - Sangam HRMS (Phase 7) */
(function () {
  'use strict';
  var U = HR.util, h = HR.h, L = HR.leave, S = HR.score;

  function input(type, value) { var e = h('input', {}); e.type = type; e.value = value || ''; return e; }
  function select(list) { var e = h('select', {}, []); fill(e, list); return e; }
  function fill(e, list) { e.innerHTML = ''; list.forEach(function (x) { e.appendChild(h('option', { value: x, text: x })); }); }
  function btn(text, fn) { return h('button', { class: 'btn', text: text, onClick: fn }); }
  function fail(e) { HR.ui.toast(e.message, 'err'); }
  function label(r) { return r.empCode + ' ' + U.fmtDate(r.date) + ' ' + r.factor; }

  function tick(container) {
    container.innerHTML = '';
    var date = input('date', U.today()), factor = select([]), item = select([]), type = select(S.TYPES),
      points = input('number', '1'), note = input('text'), people = h('div', {}, []), log = h('div', {}, []),
      cfg, emps = [], boxes = [];
    note.size = 50; note.placeholder = 'Evidence: what was seen, where, by whom';

    function items() {
      var f = cfg.factors.filter(function (x) { return x.name === factor.value; })[0];
      fill(item, f ? f.items : ['Kaizen idea accepted']);
      boxes = []; people.innerHTML = '';
      emps.filter(function (e) { return S.typeOf(e.department) === type.value && (!f || f.types.indexOf(type.value) >= 0); })
        .forEach(function (e) {
          var c = input('checkbox'); boxes.push({ c: c, e: e });
          people.appendChild(h('label', { style: { display: 'inline-block', width: '240px' } }, [c, ' ' + e.empCode + ' ' + e.name]));
        });
    }
    function load() {
      var month = date.value.slice(0, 7);
      return Promise.all([S.config(month), HR.data.all('employees'), HR.data.all('score_marks')]).then(function (r) {
        cfg = r[0];
        emps = r[1].filter(function (e) { return e.active !== false; }).sort(function (a, b) { return U.collator.compare(a.empCode, b.empCode); });
        fill(factor, cfg.factors.filter(function (f) { return f.items[0] !== 'AUTO'; }).map(function (f) { return f.name; }).concat('Kaizen'));
        items(); log.innerHTML = '';
        HR.table.create({ container: log, title: 'Entries this month', statusFilter: false, exportName: 'score_entries_' + month,
          rows: r[2].filter(function (m) { return m.active !== false && m.month === month; }), searchFields: ['empCode', 'name', 'note'],
          columns: [{ key: 'date', label: 'Date', type: 'date' }, { key: 'empCode', label: 'ID' }, { key: 'name', label: 'Name' },
            { key: 'factor', label: 'Factor' }, { key: 'item', label: 'Item' }, { key: 'points', label: 'Points', type: 'number' },
            { key: 'note', label: 'Evidence' }],
          actions: [{ label: 'Deactivate', onClick: function (row) {
            S.closed(month).then(function (c) {
              if (c) { throw new Error('This month is closed.'); }
              return HR.ui.confirm({ title: 'Deactivate entry', message: label(row), askReason: true, danger: true });
            }).then(function (a) {
              if (a && a.ok) { return HR.data.setActive('score_marks', row.id, false, a.reason, label).then(load); }
            }).catch(fail);
          } }] });
      }).catch(fail);
    }
    function save() {
      var month = date.value.slice(0, 7), pts = Number(points.value), chosen = boxes.filter(function (b) { return b.c.checked; });
      if (!date.value || date.value > U.today() || !(pts > 0) || !note.value.trim() || !chosen.length) {
        HR.ui.toast('Give a date (not future), points above 0, an evidence note and tick at least one person.', 'err'); return;
      }
      S.closed(month).then(function (c) {
        if (c) { throw new Error('This month is closed.'); }
        return HR.data.saveMany('score_marks', chosen.map(function (b) {
          return { date: date.value, month: month, empCode: String(b.e.empCode).toUpperCase(), name: b.e.name,
            factor: factor.value, item: item.value, points: pts, note: note.value.trim() };
        }), { reason: note.value.trim(), label: label });
      }).then(function () { HR.ui.toast('Saved for ' + chosen.length + ' person(s).'); note.value = ''; return load(); }).catch(fail);
    }
    date.onchange = load; factor.onchange = items; type.onchange = items;
    container.appendChild(h('div', {}, [
      h('p', { text: 'Enter exceptions only. Everyone starts with full points. Points are taken off the factor for that month (Kaizen adds bonus).' }),
      h('p', {}, ['Date ', date, ' Work type ', type, ' Factor ', factor, ' ', item, ' Points ', points]),
      h('p', {}, [note, ' ', btn('Save entry', save)]), people, log]));
    load();
  }

  function monthly(container) {
    container.innerHTML = '';
    var m = input('month', U.today().slice(0, 7)), out = h('div', {}, []);
    function store(month, closed, rows, reason) {
      return HR.data.all('score_months').then(function (all) {
        var rec = { month: month, closed: closed, rows: rows }, old = all.filter(function (r) { return r.month === month; })[0];
        if (old) { rec.id = old.id; }
        return HR.data.save('score_months', rec, { reason: reason, label: function () { return 'Scorecard ' + month; } });
      }).then(show);
    }
    function show() {
      var month = m.value;
      if (!month) { return; }
      out.innerHTML = 'Calculating…';
      S.compute(month).then(function (res) {
        out.innerHTML = '';
        out.appendChild(h('p', {}, [res.closed ? 'Closed: saved figures. ' : 'Open: figures can still change. ',
          btn(res.closed ? 'Reopen month' : 'Close month', function () {
            if (!res.closed && month >= U.today().slice(0, 7)) { HR.ui.toast('This month has not ended.', 'err'); return; }
            HR.ui.confirm({ title: res.closed ? 'Reopen month' : 'Close month', askReason: true, danger: res.closed,
              message: res.closed ? 'It will be recalculated with current data and rules.' : 'These figures will be frozen.' })
              .then(function (a) { if (a && a.ok) { return store(month, !res.closed, res.rows, a.reason); } }).catch(fail);
          })]));
        var box = h('div', {}, []); out.appendChild(box);
        HR.table.create({ container: box, title: 'Scorecard ' + L.monthLabel(month), rows: res.rows, statusFilter: false,
          exportName: 'scorecard_' + month, printOrientation: 'landscape', defaultSort: { key: 'total', dir: 'desc' },
          searchFields: ['empCode', 'name'], filters: [{ key: 'grade', label: 'Grade', options: 'auto' },
            { key: 'type', label: 'Work type', options: 'auto' }, { key: 'department', label: 'Department', options: 'auto' }],
          columns: [{ key: 'empCode', label: 'ID' }, { key: 'name', label: 'Name' }, { key: 'department', label: 'Department' },
            { key: 'type', label: 'Work type' }, { key: 'score', label: 'Score /100', type: 'number' },
            { key: 'kaizen', label: 'Kaizen', type: 'number' }, { key: 'total', label: 'Total', type: 'number' },
            { key: 'grade', label: 'Grade' }, { key: 'detail', label: 'Factor points' }] });
      }).catch(function (e) { out.innerHTML = ''; fail(e); });
    }
    container.appendChild(h('div', {}, [h('p', {}, ['Month ', m, ' ', btn('Show', show)]), out]));
    show();
  }

  var versions = HR.crud.screen({
    store: 'score_versions', title: 'Scorecard factors', singular: 'version', exportName: 'scorecard_versions',
    note: 'One line per factor: Name | weight | Factory,Office,Field | checklist item; item. Use AUTO for attendance. ' +
      'Do not use the name Kaizen. With no version saved, the standard weights apply.',
    columns: [{ key: 'from', label: 'From month (MM-YYYY)' }, { key: 'factors', label: 'Factors' },
      { key: 'bands', label: 'Grade bands' }, { key: 'bonusMax', label: 'Kaizen max' }],
    fields: [{ key: 'from', label: 'Applies from (MM-YYYY)', type: 'text', required: true, unique: true,
        validate: function (v) { if (!S.key(v)) { return 'Use MM-YYYY'; } } },
      { key: 'factors', label: 'Factors and checklists', type: 'textarea', required: true, span: 2,
        validate: function (v) { try { S.parse({ factors: v, bands: 'D:0' }); } catch (e) { return e.message; } } },
      { key: 'bands', label: 'Grade bands (minimum total)', type: 'text', required: true,
        validate: function (v) { try { S.parse({ factors: S.DEFAULT.factors, bands: v }); } catch (e) { return e.message; } } },
      { key: 'bonusMax', label: 'Kaizen bonus maximum', type: 'number', required: true, min: 0 }],
    labelOf: function (r) { return 'Factors from ' + r.from; }
  });

  HR.registerModule({
    id: 'scorecard', name: 'Scorecard', menuGroup: 'Scorecard', order: 500,
    stores: [{ name: 'score_versions' }, { name: 'score_marks' }, { name: 'score_months' }],
    settings: [
      { key: 'score.officeDepts', label: 'Office departments (comma separated)', group: 'Scorecard', type: 'text', default: '' },
      { key: 'score.fieldDepts', label: 'Field departments (comma separated)', group: 'Scorecard', type: 'text', default: '' }],
    menu: [{ screen: 'tick', label: 'Daily tick-sheet', icon: '✅' }, { screen: 'month', label: 'Monthly scorecard', icon: '🏅' },
      { screen: 'factors', label: 'Factors and grades', icon: '⚖️' }],
    screens: { tick: { title: 'Daily tick-sheet', render: tick }, month: { title: 'Monthly scorecard', render: monthly }, factors: versions }
  });
})();
