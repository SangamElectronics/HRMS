/* Core: HR.crud.screen(options) returns a ready screen {title, render} for a data store.
   Gives: list with search/filter/sort/paging, Add, Edit (with reason), View (with history),
   Deactivate / Activate (with reason), Excel import, Excel export, Print. All changes are audited.
   Options:
     store, title, singular ('employee'), columns, fields,
     filters, searchFields, defaultSort, exportName,
     fixed {..}      values forced on every saved record (e.g. {list:'departments'})
     defaults {..}   starting values of the Add form
     load()          custom loader (promise of rows); default = all rows of the store
     labelOf(rec)    text used in the audit log
     beforeSave(rec, isNew, old) -> error text | promise | nothing
     afterSave(rec, isNew)
     keyField        field used to find existing records during Excel import
     importFields    fields offered in Excel import (default: all fields except pictures)
     importRows(rows, existing) -> rows | promise   adjust Excel rows before they are saved
     viewFields      fields shown in View (default: fields)
     rowActions      extra buttons [{label, onClick(row, table), show(row)}]
     canAdd, canEdit, canDeactivate, importable   (all default true)
     note            short help text shown above the table
     cards(row)      optional: returns a Node for the card layout; adds a Cards / Table switch
     view(row, api)  optional: replaces the View dialog; api {edit(row), history(), labelOf(row)}
   A field with unique:true is checked for duplicates (case-insensitive) before saving. */
(function () {
  'use strict';
  var h = HR.h, U = HR.util, C = HR.crud = {};

  C.screen = function (opt) {
    var o = Object.assign({ singular: 'record', canAdd: true, canEdit: true, canDeactivate: true, importable: true, fixed: {} }, opt);
    var loader = o.load || function () { return HR.data.all(o.store); };
    function labelOf(r) { return o.labelOf ? o.labelOf(r) : (r.name || r.title || r.code || ('#' + r.id)); }

    return {
      title: o.title,
      render: function (container) {
        var table;
        if (o.note) container.appendChild(h('p', { class: 'hint', text: o.note }));

        function reload() { return table.reload(); }

        function saveRecord(base, vals, reason, isNew) {
          var rec = Object.assign({}, base, vals, o.fixed), rows = table.getRows(), err = null;
          o.fields.forEach(function (f) {
            if (!f.unique || err) return;
            var v = U.norm(rec[f.key]);
            if (v !== '' && rows.some(function (r) { return r.id !== rec.id && U.norm(r[f.key]) === v; })) {
              err = new Error(f.label + ' "' + rec[f.key] + '" already exists.');
              err.field = f.key;
            }
          });
          if (err) return Promise.reject(err);
          return Promise.resolve(o.beforeSave ? o.beforeSave(rec, isNew, base) : null).then(function (msg) {
            if (msg) throw new Error(msg);
            return HR.data.save(o.store, rec, { reason: reason || (isNew ? 'New record' : ''), label: labelOf });
          }).then(function (saved) {
            if (o.afterSave) o.afterSave(saved, isNew);
            reload();
            HR.ui.toast(U.cap(o.singular) + ' saved.');
            return saved;
          });
        }

        function add() {
          HR.form.open({
            title: 'Add ' + o.singular, fields: o.fields, values: Object.assign({}, o.defaults),
            onSave: function (vals) { return saveRecord({}, vals, '', true); }
          });
        }
        function edit(row) {
          HR.form.open({
            title: 'Edit ' + o.singular, fields: o.fields, values: row, askReason: true,
            onSave: function (vals, reason) { return saveRecord(row, vals, reason, false); }
          });
        }
        function view(row) {
          if (o.view) return o.view(row, { edit: edit, history: function () { return HR.audit.forRecord(o.store, row.id, 8); }, labelOf: labelOf });
          var extra = HR.audit.forRecord(o.store, row.id, 8).then(function (list) {
            var box = h('div', { class: 'hist' }, [h('h4', { text: 'Recent history' })]);
            if (!list.length) box.appendChild(h('div', { class: 'muted', text: 'No history yet.' }));
            list.forEach(function (e) {
              var d = HR.audit.describe(e);
              box.appendChild(h('div', { class: 'hist-row' }, [
                h('span', { class: 'muted', text: U.fmtDateTime(e.ts) + ' · ' + e.action + ': ' }),
                d + (e.reason ? ' (Reason: ' + e.reason + ')' : '')
              ]));
            });
            return box;
          });
          HR.form.view({
            title: U.cap(o.singular) + ': ' + labelOf(row), fields: o.viewFields || o.fields, values: row, extra: extra,
            buttons: o.canEdit ? [{ label: 'Edit', kind: 'primary', onClick: function (api) { api.close(); edit(row); } }] : []
          });
        }
        function deactivate(row) {
          HR.ui.confirm({
            title: 'Deactivate ' + o.singular, danger: true, askReason: true, confirmLabel: 'Deactivate',
            message: labelOf(row) + ' will be hidden from normal lists. Nothing is deleted and you can activate it again.'
          }).then(function (r) {
            if (!r.ok) return;
            HR.data.setActive(o.store, row.id, false, r.reason, labelOf).then(function () { HR.ui.toast('Deactivated.'); reload(); })
              .catch(function (e) { HR.ui.toast(e.message, 'err'); });
          });
        }
        function activate(row) {
          HR.ui.confirm({ title: 'Activate ' + o.singular, message: 'Activate ' + labelOf(row) + ' again?', confirmLabel: 'Activate' }).then(function (r) {
            if (!r.ok) return;
            HR.data.setActive(o.store, row.id, true, 'Activated again', labelOf).then(function () { HR.ui.toast('Activated.'); reload(); })
              .catch(function (e) { HR.ui.toast(e.message, 'err'); });
          });
        }
        function importXl() {
          HR.excel.import({
            title: 'Import ' + o.title + ' from Excel',
            fields: o.importFields || o.fields.filter(function (f) { return f.import !== false && f.type !== 'image'; }),
            keyField: o.keyField,
            loadExisting: function () { return table.getRows(); },
            onImport: function (rows, info) {
              return Promise.resolve(o.importRows ? o.importRows(rows, table.getRows()) : rows).then(function (list) {
                list = list.map(function (r) { return Object.assign({}, r, o.fixed); });
                return HR.data.saveMany(o.store, list, { merge: true, reason: 'Excel import: ' + info.fileName, label: labelOf });
              });
            },
            onDone: reload
          });
        }

        var actions = [{ label: 'View', onClick: view }];
        if (o.canEdit) actions.push({ label: 'Edit', onClick: edit });
        if (o.canDeactivate) {
          actions.push({ label: 'Deactivate', kind: 'danger', show: function (r) { return r.active !== false; }, onClick: deactivate });
          actions.push({ label: 'Activate', show: function (r) { return r.active === false; }, onClick: activate });
        }
        actions = actions.concat(o.rowActions || []);

        var extra = [];
        if (o.canAdd) extra.push({ label: '+ Add ' + o.singular, kind: 'primary', onClick: add });
        if (o.importable && o.canAdd) extra.push({ label: 'Import Excel', onClick: importXl });

        var columns = o.columns.some(function (c) { return c.type === 'active'; })
          ? o.columns : o.columns.concat([{ key: 'active', label: 'Status', type: 'active' }]);

        table = HR.table.create({
          container: container, title: o.title, exportName: o.exportName || o.title, columns: columns, load: loader,
          filters: o.filters, searchFields: o.searchFields, defaultSort: o.defaultSort,
          actions: actions, toolbarExtra: extra, cards: o.cards, emptyText: o.emptyText || ('No ' + o.singular + ' records yet. Use "Add ' + o.singular + '" or "Import Excel".')
        });
      }
    };
  };
})();
