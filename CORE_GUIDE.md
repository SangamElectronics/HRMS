# CORE_GUIDE (Sangam HRMS)

Plain JS, classic `<script>` tags, global `HR`. Load order is fixed in `index.html`. Never rewrite core parts inside modules.

## Add a module (new file + one `<script>` line)
1. Copy `js/modules/sample.js` to `js/modules/<name>.js`.
2. Add `<script src="js/modules/<name>.js"></script>` in `index.html` under "3. Modules".
3. Call `HR.registerModule({...})` inside an IIFE.

```js
HR.registerModule({
  id: 'leave', name: 'Leave', menuGroup: 'Leave', order: 300,   // menu order; System is 1000
  stores:   [{ name: 'leave_requests', indexes: [{ name: 'empId' }] }],  // keyPath id, auto numbers
  settings: [{ key: 'leave.maxDays', label: 'Max days', group: 'Leave', type: 'number', default: '', statutory: true }],
  lists:    [{ key: 'leaveTypes', label: 'Leave types', singular: 'leave type', seed: [] }],
  menu:     [{ screen: 'requests', label: 'Requests', icon: '📅' }],
  screens:  { requests: HR.crud.screen({ /* see crud */ }) },       // screen = {title, render(container)}
  homeWidgets: [{ title: 'Pending', render: function (el) { el.textContent = '3'; } }]  // may return a promise
});
```
Route of a screen: `#/<moduleId>/<screenId>`. Stores must be declared before `HR.start()` (module load time).

## HR.util (utils.js)
- `HR.h(tag, attrs, kids)` build DOM. attrs: `class, text, html, style{}, onClick/onInput/onChange..., value, disabled, selected, checked`. kids: array of Node/text/null.
  `h('button', {class:'btn', text:'Go', onClick: fn})`
- `U.norm(s)` lower-case trimmed text. `U.collator` for sorting. `U.cap(s)`. `U.pad(n)`.
- `U.debounce(fn, ms)`. `U.today()` -> `'YYYY-MM-DD'`. `U.stamp()` -> `'DD-MM-YYYY'`.
- `U.parseDate(text)` -> `'YYYY-MM-DD'` or null (accepts DD-MM-YYYY, DD/MM/YYYY, YYYY-MM-DD).
- `U.fmtDate(v)` -> DD-MM-YYYY. `U.fmtDateTime(ts)` -> DD-MM-YYYY HH:MM. `U.fmtMoney(n)` -> `₹ 1,23,456.00`.
- `U.parseNumber(v)` -> number or NaN. `U.download(blob, filename)`.

## HR.db (db.js)
Dates are stored as `'YYYY-MM-DD'`, times as `'HH:MM'`, money as numbers. Upgrades are automatic and only add stores/indexes.
- `D.defineStore({name, keyPath:'id', autoIncrement:true, indexes:[{name, keyPath, unique}]})` before start.
- `D.get(store, key)`, `D.getAll(store)`, `D.getByIndex(store, index, value)`, `D.count(store)`, `D.put`, `D.add`, `D.clear`, `D.stores()` (all promises).
- `D.transact(['a','audit'], function (os, setResult, fail) { os('a').put(rec); setResult(x); })` one all-or-nothing transaction.
- Prefer `HR.data` below; raw `D.put` writes no audit entry.

## HR.data (data.js) - records with audit
- `HR.data.all(store)`, `HR.data.get(store, id)`.
- `HR.data.save(store, rec, {reason, label: fn(rec)})` no id = create, id = update (only changed fields audited). Adds `created_at, updated_at, active`.
- `HR.data.saveMany(store, rows, {merge:true, reason, label})` one transaction.
- `HR.data.setActive(store, id, false, reason, labelFn)` deactivate/activate. Nothing is ever deleted.

## HR.audit (audit.js)
- `A.entry({action, store, recordId, label, oldValue, newValue, reason})` build, `A.log(o)` save alone.
- `A.diff(old, new)`, `A.describe(entry)` text, `A.all()`, `A.recent(n)`, `A.forRecord(store, id, limit)`.

## HR.settings (settings.js)
- `S.define({key, label, group, type, default, hint, options, min, max, maxLength, required, statutory})`
  `type`: text, textarea, number, money, date, time, select, checkbox, image. `statutory:true` keeps default blank and shows "Confirm with CA / labour consultant".
- `S.get(key)` sync; blank = `''`, handle it. `S.set(key, value, reason)` audited. `S.load()`.
- Core keys: `company.name, company.address, company.phone, company.logo, core.requireReason, core.rowsPerPage, core.backupReminderDays`.

## HR.lists (lists.js)
- `L.define({key, label, singular, seed:[]})` (or `lists:[...]` in a module). Built in: `departments, designations, groups`.
- `L.names(key, withInactive)` promise of sorted names. `L.rows(key)`. `L.optionsFn(key)` for select fields:
  `{key:'department', label:'Department', type:'select', options: HR.lists.optionsFn('departments')}`
- Lists are edited in Settings. Records store the name as text.

## HR.ui (ui.js)
- `HR.ui.toast(msg, 'err'|'warn'|'')`, `HR.ui.badge(text, 'ok'|'off')`, `HR.ui.reasonRequired()`.
- `HR.ui.dialog({title, body, size:'lg', persistent, onClose, buttons:[{id,label,kind,onClick(api, btn)}]})` -> `api{close(), setTitle(), body, <id>}`.
- `HR.ui.confirm({title, message, confirmLabel, danger, askReason})` -> promise `{ok, reason}`.
- `HR.ui.alert(title, message)`.

## HR.form (form.js)
Field: `{key,label,type,required,maxLength,min,max,options,hint,note,span:2,unique,validate(v, all),import:false,example,aliases}`
Types: text, textarea, number, money, date, time, select, checkbox, phone, email, image. `max:'today'` works for dates.
- `HR.form.open({title, fields, values, askReason, onSave(vals, reason)})` add/edit dialog. Throw `Error` (set `err.field`) to show errors.
- `HR.form.view({title, fields, values, extra, buttons})` read-only dialog.
- `HR.form.prepare(fields)` -> promise of fields with resolved select options.
- `HR.form.build(preparedFields, values, {cols, askReason})` -> `{el, collect(noReason) -> {ok, vals, reason}, setError, setFormError}` inline form.
- `HR.form.validateValue(field, raw)` -> `{value}` or `{error}`. `HR.form.display(field, value)` -> text. `HR.form.normOptions(list)`.

## HR.table (table.js)
`HR.table.create({container, title, columns, load | rows, filters, actions, toolbarExtra, defaultSort, searchFields, statusFilter:false, pageSize, exportName, rowClass, onRowClick, printOrientation, emptyText})`
- Column `{key, label, type:'text|date|money|number|bool|active', render(row), value(row), align:'right', noSearch, noExport, noPrint, sortable:false}`
- Filter `{key, label, options:'auto'|[..]|fn, match(row, value), value}`. Action `{label, kind, show(row), onClick(row, table)}`.
- Returns `T{el, getRows(), getFiltered(), setRows(list), reload(), draw(), exportExcel(), print()}`.

## HR.crud (crud.js)
`HR.crud.screen({store, title, singular, columns, fields, filters, searchFields, defaultSort, exportName, fixed, defaults, load, labelOf, beforeSave(rec,isNew,old), afterSave, keyField, importFields, viewFields, rowActions, canAdd, canEdit, canDeactivate, importable, note})`
-> screen with list, Add, Edit (reason), View (history), Deactivate/Activate (reason), Excel import, export, print.

## HR.excel (excel.js) - needs `lib/xlsx.full.min.js`
- `HR.excel.export({filename, sheetName, columns:[{label, key|value(row), type}], rows})` -> `<filename>_DD-MM-YYYY.xlsx`.
- `HR.excel.import({title, fields, keyField, loadExisting(), onImport(rows, {fileName, mode}), onDone()})` column mapping + preview.
- `HR.excel.template(fields, name)`, `HR.excel.available()`.

## HR.print (print.js)
- `HR.print.table({title, subtitle, columns:[{label, align, text(row)}], rows, orientation})`.
- `HR.print.page({title, subtitle, body: Node, orientation})`. Header uses company name, address, phone, logo from Settings.

## HR.backup (backup.js)
`B.download()`, `B.restore(parsed, reason)`, `B.isDue()`, `B.lastBackup()`, `B.make()`.

## HR.app (app.js)
`HR.registerModule(def)`, `HR.start()` (in boot.js), `HR.app.refreshBrand()`, `HR.app.menuGroups()`, `HR.app.route()`.
