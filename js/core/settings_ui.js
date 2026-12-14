/* Core: Settings screen. One tab per settings group, then one tab per pick-list
   (departments, designations, employee groups, and lists added by modules). */
(function () {
  'use strict';
  var h = HR.h, S = HR.settings, SU = HR.settingsUI = {};
  var STAT_NOTE = 'Confirm with CA / labour consultant';

  function groups() {
    var out = [];
    S.defs().forEach(function (d) { if (out.indexOf(d.group) < 0) out.push(d.group); });
    return out;
  }

  function fieldOf(d) {
    var f = Object.assign({}, d, { key: d.key, label: d.label });
    if (d.statutory) {
      f.note = STAT_NOTE;
      if (d.default !== '' && d.default != null) console.warn('Setting ' + d.key + ' is statutory; its default should be blank.');
    }
    return f;
  }

  function groupPanel(panel, group) {
    var defs = S.defs().filter(function (d) { return d.group === group; });
    HR.form.prepare(defs.map(fieldOf)).then(function (fields) {
      var values = {};
      fields.forEach(function (f) { values[f.key] = S.get(f.key); });
      var fb = HR.form.build(fields, values, { cols: 1, askReason: true });
      var saveBtn = h('button', { type: 'button', class: 'btn primary', text: 'Save settings', onClick: save });
      panel.innerHTML = '';
      panel.appendChild(h('div', { class: 'card', style: { maxWidth: '640px' } }, [
        h('h4', { text: group }), fb.el, h('div', { class: 'form-actions' }, [saveBtn])
      ]));

      function save() {
        fb.setFormError('');
        var r = fb.collect(true);
        if (!r.ok) return;
        var changes = fields.filter(function (f) { return JSON.stringify(S.get(f.key)) !== JSON.stringify(r.vals[f.key]); });
        if (!changes.length) { HR.ui.toast('Nothing was changed.', 'warn'); return; }
        if (HR.ui.reasonRequired() && !r.reason) { fb.setReasonError('Please enter a reason.'); return; }
        saveBtn.disabled = true;
        changes.reduce(function (p, f) {
          return p.then(function () { return S.set(f.key, r.vals[f.key], r.reason); });
        }, Promise.resolve()).then(function () {
          HR.ui.toast(changes.length + (changes.length === 1 ? ' setting saved.' : ' settings saved.'));
          HR.app.refreshBrand();
          groupPanel(panel, group);
        }).catch(function (e) { saveBtn.disabled = false; fb.setFormError('Could not save: ' + e.message); });
      }
    });
  }

  function listPanel(panel, def) {
    panel.innerHTML = '';
    HR.crud.screen({
      store: 'lists', title: def.label, singular: def.singular, exportName: 'List_' + def.key,
      fixed: { list: def.key }, keyField: 'name', defaultSort: { key: 'name', dir: 'asc' },
      load: function () { return HR.lists.rows(def.key); },
      note: 'Renaming does not change old records. To replace a value, deactivate it and add a new one.',
      columns: [{ key: 'name', label: 'Name' }],
      fields: [{ key: 'name', label: 'Name', required: true, maxLength: 60, unique: true, hint: 'Gujarati and Hindi names are fine.' }]
    }).render(panel);
  }

  SU.screen = function () {
    return {
      title: 'Settings',
      render: function (box) {
        var tabs = h('div', { class: 'tabs' }), panel = h('div');
        var all = groups().map(function (g) { return { label: g, open: function () { groupPanel(panel, g); } }; })
          .concat(HR.lists.defs().map(function (d) { return { label: d.label, open: function () { listPanel(panel, d); } }; }));
        var links = all.map(function (t) {
          var a = h('a', { class: 'tab', href: '#', text: t.label, onClick: function (e) { e.preventDefault(); select(t); } });
          tabs.appendChild(a);
          return a;
        });
        function select(t) {
          links.forEach(function (a, i) { a.classList.toggle('active', all[i] === t); });
          t.open();
        }
        box.appendChild(tabs); box.appendChild(panel);
        if (all.length) select(all[0]);
      }
    };
  };
})();
