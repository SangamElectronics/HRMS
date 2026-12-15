/* Daily walk-round screen - Sangam HRMS (Phase 17). Needs walkround_rules.js.
   Step 1: tick the zones walked. Step 2: add exceptions (people not following). Save once. Nothing typed = nothing wrong. */
(function () {
  'use strict';
  var U = HR.util, h = HR.h, W = HR.walk;

  function fail(e) { HR.ui.toast(e.message || String(e), 'err'); }
  function input(type, value, size) { var e = h('input', {}); e.type = type; e.value = value || ''; if (size) { e.size = size; } return e; }
  function datalist(id, values) {
    return h('datalist', { id: id }, values.map(function (v) { return h('option', { value: v }); }));
  }
  function fill(sel, list) { sel.innerHTML = ''; list.forEach(function (x) { sel.appendChild(h('option', { value: x, text: x })); }); }
  function label(r) { return 'Zone walked ' + r.zone + ' ' + U.fmtDate(r.date); }

  /* Save the ticked zones for a date. Unticked zones that were saved before are switched off (audited). */
  function saveCoverage(date, ticks, walker) {
    return W.walked().then(function (all) {
      var reason = 'Daily walk-round ' + U.fmtDate(date), chain = Promise.resolve(), recs = [];
      var mine = {};
      all.forEach(function (x) { if (x.date === date) { mine[x.zone] = x; } });
      ticks.forEach(function (t) {
        if (t.on && !mine[t.zone]) { recs.push({ key: date + '|' + t.zone, date: date, month: date.slice(0, 7), zone: t.zone, walker: walker }); }
        if (!t.on && mine[t.zone]) {
          chain = chain.then(function () { return HR.data.setActive('walk_coverage', mine[t.zone].id, false, 'Unticked: ' + reason, label); });
        }
      });
      return chain.then(function () {
        return HR.data.all('walk_coverage').then(function (every) {
          // a zone that was switched off earlier and is ticked again: switch it back on instead of adding a second record
          var off = {};
          every.forEach(function (x) { if (x.active === false && x.date === date) { off[x.zone] = x; } });
          var again = recs.filter(function (r) { return off[r.zone]; }), fresh = recs.filter(function (r) { return !off[r.zone]; }), c2 = Promise.resolve();
          again.forEach(function (r) { c2 = c2.then(function () { return HR.data.setActive('walk_coverage', off[r.zone].id, true, reason, label); }); });
          return c2.then(function () { return fresh.length ? HR.data.saveMany('walk_coverage', fresh, { reason: reason, label: label }) : null; });
        });
      });
    });
  }

  function daily(container) {
    container.innerHTML = '';
    var date = input('date', U.today()), walker = input('text', '', 18), zoneBox = h('div', {}), todayBox = h('div', {}),
      who = input('text', '', 32), todayHead = h('h3', { text: 'Saved for this date' }), cat = h('select', {}), item = input('text', '', 30), area = input('text', '', 18), note = input('text', '', 46),
      draft = [], draftBox = h('div', {}), emps = null, ticks = [], lists = h('div', {});
    fill(cat, W.CAT_LIST);
    who.placeholder = 'IDs, e.g. E001, E007 (or ID - Name)'; who.setAttribute('list', 'wr-people');
    item.placeholder = 'What was seen'; item.setAttribute('list', 'wr-items');
    area.placeholder = 'Area (electricity)'; area.setAttribute('list', 'wr-zones');
    note.placeholder = 'Evidence: what, where, by whom (not needed for electricity)';
    walker.placeholder = 'Walked by'; date.max = U.today();

    function isPower() { return W.cat(cat.value) === W.CATS.power; }
    function sync() { area.style.display = isPower() ? '' : 'none'; note.style.display = isPower() ? 'none' : ''; }

    function loadLists() {
      return Promise.all([W.employees(), W.zones(), W.items(cat.value, date.value.slice(0, 7))]).then(function (r) {
        emps = r[0];
        lists.innerHTML = '';
        lists.appendChild(datalist('wr-people', emps.list.map(function (e) { return e.empCode + ' - ' + e.name; })));
        lists.appendChild(datalist('wr-zones', r[1].map(function (z) { return z.zone; })));
        lists.appendChild(datalist('wr-items', r[2]));
        return r[1];
      });
    }

    function loadZones() {
      return Promise.all([W.zones(), W.walked()]).then(function (r) {
        var done = {};
        r[1].forEach(function (x) { if (x.date === date.value) { done[x.zone] = x; } });
        zoneBox.innerHTML = '';
        ticks = r[0].map(function (z) {
          var c = input('checkbox'); c.checked = !!done[z.zone];
          zoneBox.appendChild(h('label', { style: { display: 'inline-block', width: '230px' } }, [c, ' ' + z.zone + (z.name ? ' (' + z.name + ')' : '')]));
          return { zone: z.zone, box: c };
        });
        if (!ticks.length) {
          zoneBox.appendChild(h('p', { text: 'No zones yet. Add them in Safety, 5S, electricity > Zones, then tick them here each day.' }));
        } else {
          zoneBox.appendChild(h('p', {}, [h('button', { class: 'btn', text: 'Save zones walked', onClick: function () {
            if (date.value > U.today()) { HR.ui.toast('Date cannot be in the future.', 'err'); return; }
            saveCoverage(date.value, ticks.map(function (t) { return { zone: t.zone, on: t.box.checked }; }), walker.value.trim())
              .then(function () { HR.ui.toast('Zones walked saved.'); return loadZones(); }).catch(fail);
          } })]));
        }
      });
    }

    function showToday() {
      return W.forDate(date.value).then(function (rows) {
        todayBox.innerHTML = ''; todayHead.textContent = 'Saved for ' + U.fmtDate(date.value) + ' (' + rows.length + ')';
        var t = h('div', {}); todayBox.appendChild(t);
        HR.table.create({ container: t, title: 'Saved for ' + U.fmtDate(date.value) + ' (' + rows.length + ')', rows: rows, statusFilter: false,
          exportName: 'walkround_' + date.value, searchFields: ['empCode', 'name', 'item'],
          columns: [{ key: 'empCode', label: 'ID' }, { key: 'name', label: 'Name' }, { key: 'cat', label: 'Category' },
            { key: 'item', label: 'What was seen' }, { key: 'detail', label: 'Evidence / area' }],
          emptyText: 'No exceptions saved for this date.' });
      });
    }

    function drawDraft() {
      draftBox.innerHTML = '';
      if (!draft.length) { return; }
      var rows = draft.map(function (d, i) {
        return h('tr', {}, [d.who, d.cat, d.item, d.cat === W.CATS.power ? d.area : d.note].map(function (v) { return h('td', { text: v }); })
          .concat([h('td', {}, [h('button', { class: 'btn', text: 'Remove', onClick: function () { draft.splice(i, 1); drawDraft(); } })])]));
      });
      draftBox.appendChild(h('table', { class: 'dt' }, [h('thead', {}, [h('tr', {}, ['Who', 'Category', 'What was seen', 'Evidence / area', ''].map(function (t) { return h('th', { text: t }); }))]),
        h('tbody', {}, rows)]));
      draftBox.appendChild(h('p', {}, [h('button', { class: 'btn', text: 'Save ' + draft.length + ' exception line(s)', onClick: saveAll }),
        ' ', h('button', { class: 'btn', text: 'Clear list', onClick: function () { draft = []; drawDraft(); } })]));
    }

    function add() {
      var row = { who: who.value.trim(), date: date.value, cat: cat.value, item: item.value.trim(), area: area.value.trim(), note: note.value.trim() };
      var p = W.parseWho(row.who, emps), bad = W.check(row);
      if (!bad && !p.found.length) { bad = 'Employee not found' + (p.missing.length ? ': ' + p.missing.join(', ') : '. Type an ID.'); }
      if (!bad && p.missing.length) { bad = 'Not found: ' + p.missing.join(', '); }
      if (bad) { HR.ui.toast(bad, 'err'); return; }
      row.who = p.found.map(function (e) { return e.empCode; }).join(', ');
      draft.push(row); drawDraft();
      who.value = ''; item.value = ''; note.value = ''; who.focus();
    }

    function saveAll() {
      if (!draft.length) { return; }
      var rows = draft.slice();
      W.save(rows, 'Daily walk-round ' + U.fmtDate(date.value)).then(function (r) {
        draft = []; drawDraft();
        HR.ui.toast(r.saved + ' saved.' + (r.skipped.length ? ' Skipped ' + r.skipped.length + ' (see message).' : ''), r.skipped.length ? 'warn' : '');
        if (r.skipped.length) { HR.ui.alert('Some lines were skipped', r.skipped.join('\n')); }
        return showToday();
      }).catch(fail);
    }

    function reload() { return loadLists().then(function () { sync(); return Promise.all([loadZones(), showToday()]); }).catch(fail); }
    date.onchange = function () { draft = []; drawDraft(); reload(); };
    cat.onchange = function () { sync(); loadLists().catch(fail); };

    container.appendChild(h('div', {}, [
      h('p', { text: 'Walk the floor once. Tick the zones you walked, then add only the people who did not follow the rule. ' +
        'Everyone else keeps full points. Safety and Electricity entries go to the Safety module, 5S entries to the Scorecard tick-sheet.' }),
      h('p', {}, ['Date ', date, ' ', walker]),
      h('h3', { text: 'Step 1: zones walked' }), zoneBox,
      h('h3', { text: 'Step 2: exceptions' }),
      h('p', {}, [who, ' ', cat, ' ', item, ' ', area, ' ', note, ' ', h('button', { class: 'btn', text: 'Add to list', onClick: add })]),
      lists, draftBox, todayHead, todayBox]));
    reload();
  }

  W.dailyScreen = { title: 'Daily walk-round', render: daily };
})();