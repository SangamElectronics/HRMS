/* Core: Excel export and import (SheetJS, saved locally as lib/xlsx.full.min.js). */
(function () {
  'use strict';
  var h = HR.h, U = HR.util, X = HR.excel = {};

  X.available = function () { return typeof XLSX !== 'undefined'; };
  function need() {
    if (X.available()) return true;
    HR.ui.toast('Excel library missing. Save xlsx.full.min.js in the lib folder (see HANDOVER.md).', 'err');
    return false;
  }
  function sheetName(s) { return String(s || 'Sheet1').replace(/[\[\]:*?\/\\]/g, ' ').trim().slice(0, 31) || 'Sheet1'; }
  function fileName(s) { return String(s || 'export').replace(/[^A-Za-z0-9_\-\u0900-\u0DFF]+/g, '_'); }

  /* o: {filename, sheetName, columns:[{label, key | value(row), type:'money'}], rows}
     Saves <filename>_DD-MM-YYYY.xlsx to the Downloads folder. */
  X.export = function (o) {
    if (!need()) return false;
    var cols = o.columns, aoa = [cols.map(function (c) { return c.label; })];
    o.rows.forEach(function (r) {
      aoa.push(cols.map(function (c) { var v = c.value ? c.value(r) : r[c.key]; return v == null ? '' : v; }));
    });
    var ws = XLSX.utils.aoa_to_sheet(aoa);
    ws['!cols'] = cols.map(function (c, i) {
      var w = String(c.label).length;
      aoa.slice(1, 300).forEach(function (row) { w = Math.max(w, String(row[i]).length); });
      return { wch: Math.min(50, w + 2) };
    });
    cols.forEach(function (c, i) {
      if (c.type !== 'money') return;
      for (var r = 1; r < aoa.length; r++) {
        var a = XLSX.utils.encode_cell({ r: r, c: i });
        if (ws[a] && ws[a].t === 'n') ws[a].z = '#,##0.00';
      }
    });
    var wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, sheetName(o.sheetName));
    XLSX.writeFile(wb, fileName(o.filename) + '_' + U.stamp() + '.xlsx');
    return true;
  };

  /* Empty import sheet with the right column headings. fields: same as import fields. */
  X.template = function (fields, name) {
    X.export({
      filename: 'Template_' + (name || 'import'), sheetName: 'Data',
      columns: fields.map(function (f, i) { return { label: f.label, value: function (r) { return r[i]; } }; }),
      rows: [fields.map(function (f) { return f.example || (f.type === 'date' ? 'DD-MM-YYYY' : ''); })]
    });
  };

  /* Sheet -> [{n: excel row number, cells: [...]}], skipping empty rows. Dates become YYYY-MM-DD. */
  function sheetToRows(ws) {
    if (!ws || !ws['!ref']) return [];
    var rg = XLSX.utils.decode_range(ws['!ref']), out = [], R, C;
    for (R = rg.s.r; R <= rg.e.r; R++) {
      var cells = [], any = false;
      for (C = rg.s.c; C <= rg.e.c; C++) {
        var c = ws[XLSX.utils.encode_cell({ r: R, c: C })], v = '';
        if (c) {
          if (c.t === 'n') {
            if (c.z && XLSX.SSF.is_date(c.z)) { var p = XLSX.SSF.parse_date_code(c.v); v = p.y + '-' + U.pad(p.m) + '-' + U.pad(p.d); }
            else v = c.v;
          } else if (c.t === 'd' && c.v instanceof Date) v = c.v.getFullYear() + '-' + U.pad(c.v.getMonth() + 1) + '-' + U.pad(c.v.getDate());
          else if (c.t === 'b') v = c.v;
          else v = c.v == null ? '' : String(c.v).trim();
        }
        if (v !== '') any = true;
        cells.push(v);
      }
      if (any) out.push({ n: R + 1, cells: cells });
    }
    return out;
  }

  /* Import dialog.
     o: {title, fields:[{key,label,type,required,options,aliases:[], example}], keyField, loadExisting() -> rows,
         onImport(rows, {fileName, mode}) -> promise, onDone()}
     Steps shown in one dialog: choose file -> match columns -> check preview -> Import.
     Rows with errors are skipped. Only matched columns are written (other fields are left alone). */
  X.import = function (o) {
    if (!need()) return;
    Promise.all([HR.form.prepare(o.fields), o.keyField && o.loadExisting ? Promise.resolve(o.loadExisting()) : []]).then(function (res) {
      open(res[0], res[1]);
    });

    function open(fields, existingRows) {
      var wb = null, fname = '', headers = [], data = [], good = [], bad = [], sel = {};
      var existing = {};
      existingRows.forEach(function (r) { existing[U.norm(r[o.keyField])] = r; });

      var fileIn = h('input', { type: 'file', accept: '.xlsx,.xls,.csv', class: 'inp' });
      var sheetSel = h('select', { class: 'inp sm' });
      var sheetBox = h('label', { class: 'tb-lbl', style: { display: 'none' } }, ['Sheet: ', sheetSel]);
      var mapBox = h('div'), sumBox = h('div', { class: 'imp-sum' }), prevBox = h('div'), modeBox = h('label', { class: 'tb-lbl', style: { display: 'none' } });
      var modeSel = h('select', { class: 'inp sm' }, [
        h('option', { value: 'skip', text: 'Skip them (keep existing data)' }),
        h('option', { value: 'update', text: 'Update them with the Excel values' })
      ]);
      modeBox.appendChild(h('span', { text: 'Records that already exist: ' }));
      modeBox.appendChild(modeSel);

      var body = h('div', {}, [
        h('p', { class: 'hint', text: 'Step 1: choose an Excel (.xlsx) or CSV file. The first row must have column headings.' }),
        h('div', { class: 'toolbar' }, [fileIn, sheetBox, h('button', { type: 'button', class: 'btn sm', text: 'Download blank template', onClick: function () { X.template(fields, o.title); } })]),
        mapBox, sumBox, modeBox, prevBox
      ]);
      var dlg = HR.ui.dialog({
        title: o.title || 'Import from Excel', size: 'lg', body: body, persistent: true,
        buttons: [
          { label: 'Cancel', onClick: function (api) { api.close(); } },
          { id: 'go', label: 'Import', kind: 'primary', onClick: doImport }
        ]
      });
      dlg.go.disabled = true;

      fileIn.addEventListener('change', function () {
        var f = fileIn.files[0];
        if (!f) return;
        fname = f.name;
        var fr = new FileReader();
        fr.onerror = function () { HR.ui.toast('Could not read the file.', 'err'); };
        fr.onload = function () {
          try { wb = XLSX.read(fr.result, { type: 'array' }); }
          catch (e) { HR.ui.toast('This file could not be opened as Excel.', 'err'); return; }
          sheetSel.innerHTML = '';
          wb.SheetNames.forEach(function (n) { sheetSel.appendChild(h('option', { value: n, text: n })); });
          sheetBox.style.display = wb.SheetNames.length > 1 ? '' : 'none';
          loadSheet();
        };
        fr.readAsArrayBuffer(f);
      });
      sheetSel.addEventListener('change', loadSheet);

      function norm(s) { return U.norm(s).replace(/[^a-z0-9\u0900-\u0DFF]+/g, ''); }

      function loadSheet() {
        var all = sheetToRows(wb.Sheets[sheetSel.value]);
        mapBox.innerHTML = ''; sumBox.textContent = ''; prevBox.innerHTML = ''; dlg.go.disabled = true;
        if (all.length < 2) { sumBox.textContent = 'This sheet has no data rows (needs a heading row and at least one data row).'; return; }
        headers = all[0].cells.map(function (x) { return String(x); });
        data = all.slice(1);
        sel = {};
        var grid = h('div', { class: 'map-grid' });
        grid.appendChild(h('div', { class: 'lbl', text: 'Step 2: match columns' }));
        grid.appendChild(h('div', { class: 'lbl', text: 'Column in your file' }));
        fields.forEach(function (f) {
          var s = h('select', { class: 'inp sm', onChange: recompute }), auto = '';
          s.appendChild(h('option', { value: '', text: '— not in file —' }));
          headers.forEach(function (hd, i) {
            s.appendChild(h('option', { value: String(i), text: hd || 'Column ' + (i + 1) }));
            var names = [f.label, f.key].concat(f.aliases || []).map(norm);
            if (auto === '' && hd && names.indexOf(norm(hd)) >= 0) auto = String(i);
          });
          s.value = auto;
          sel[f.key] = s;
          grid.appendChild(h('div', {}, [f.label, f.required ? h('span', { class: 'req', text: ' *' }) : null]));
          grid.appendChild(s);
        });
        mapBox.appendChild(grid);
        recompute();
      }

      function recompute() {
        good = []; bad = [];
        var seen = {};
        data.forEach(function (row) {
          var obj = {}, errs = [];
          fields.forEach(function (f) {
            var idx = sel[f.key].value;
            if (idx === '') { if (f.required) errs.push(f.label + ' column is not matched.'); return; }
            var r = HR.form.validateValue(f, row.cells[+idx]);
            if (r.error) errs.push(r.error); else obj[f.key] = r.value;
          });
          var dup = null;
          if (!errs.length && o.keyField && obj[o.keyField] !== undefined && obj[o.keyField] !== '') {
            var k = U.norm(obj[o.keyField]);
            if (seen[k]) errs.push('Repeated in this file (' + obj[o.keyField] + ').');
            else { seen[k] = 1; dup = existing[k] || null; }
          }
          if (errs.length) bad.push({ n: row.n, errs: errs }); else good.push({ n: row.n, obj: obj, dup: dup });
        });
        var dups = good.filter(function (g) { return g.dup; }).length;
        sumBox.innerHTML = '';
        sumBox.appendChild(h('div', {}, [data.length + ' rows read. ', h('strong', { text: good.length + ' ready' }), ' (' + (good.length - dups) + ' new, ' + dups + ' already exist). ', bad.length ? h('strong', { class: 'bad-text', text: bad.length + ' with errors will be skipped.' }) : '']));
        bad.slice(0, 10).forEach(function (b) { sumBox.appendChild(h('div', { class: 'ferr', text: 'Row ' + b.n + ': ' + b.errs.join(' ') })); });
        if (bad.length > 10) sumBox.appendChild(h('div', { class: 'muted', text: '… and ' + (bad.length - 10) + ' more rows with errors.' }));
        modeBox.style.display = dups ? '' : 'none';

        var shown = fields.filter(function (f) { return sel[f.key].value !== ''; });
        prevBox.innerHTML = '';
        if (good.length && shown.length) {
          var tb = h('tbody');
          good.slice(0, 8).forEach(function (g) {
            tb.appendChild(h('tr', {}, shown.map(function (f) { return h('td', { text: HR.form.display(f, g.obj[f.key]) }); })));
          });
          prevBox.appendChild(h('div', { class: 'lbl', text: 'Step 3: check the first ' + Math.min(8, good.length) + ' rows' }));
          prevBox.appendChild(h('div', { class: 'tbl-scroll' }, [h('table', { class: 'dt' }, [h('thead', {}, [h('tr', {}, shown.map(function (f) { return h('th', { text: f.label }); }))]), tb])]));
        }
        dlg.go.textContent = 'Import ' + good.length + ' rows';
        dlg.go.disabled = !good.length;
      }

      function doImport(api, btn) {
        var mode = modeSel.value, toSave = [], dups = 0;
        good.forEach(function (g) {
          if (g.dup) { dups++; if (mode === 'update') toSave.push(Object.assign({}, g.obj, { id: g.dup.id })); }
          else toSave.push(g.obj);
        });
        if (!toSave.length) { HR.ui.toast('Nothing to import.', 'warn'); return; }
        var ask = mode === 'update' && dups ? HR.ui.confirm({ title: 'Update existing records?', message: dups + ' existing records will be changed with the Excel values. The old values stay in the audit log.', confirmLabel: 'Yes, update', danger: true }) : Promise.resolve({ ok: true });
        ask.then(function (a) {
          if (!a.ok) return null;
          btn.disabled = true;
          return Promise.resolve(o.onImport(toSave, { fileName: fname, mode: mode })).then(function () {
            HR.ui.toast(toSave.length + ' records imported.');
            api.close();
            if (o.onDone) o.onDone();
          }).catch(function (e) { btn.disabled = false; HR.ui.toast('Import failed: ' + e.message, 'err'); });
        });
      }
    }
  };
})();
