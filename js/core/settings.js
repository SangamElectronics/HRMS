/* Core: settings. Modules define their settings; values are editable in the Settings screen.
   Blank means "not configured yet" (get() returns ''). Modules must handle blank. */
(function () {
  'use strict';
  var D = HR.db, A = HR.audit, S = HR.settings = {};
  var defs = {}, order = [], cache = {};

  D.defineStore({ name: 'settings', keyPath: 'key', autoIncrement: false });

  /* def: {key, label, group, type:'text|textarea|number|money|date|time|select|checkbox|image',
           default, hint, options, min, max, maxLength, required, statutory:true}
     statutory:true shows "Confirm with CA / labour consultant" and the default must stay blank. */
  S.define = function (def) {
    if (!def || !def.key) throw new Error('Setting needs a key');
    if (!defs[def.key]) order.push(def.key);
    defs[def.key] = Object.assign({ type: 'text', default: '' }, def);
  };

  S.defs = function () { return order.map(function (k) { return defs[k]; }); };

  S.load = function () {
    return D.getAll('settings').then(function (rows) {
      cache = {};
      rows.forEach(function (r) { cache[r.key] = r.value; });
    });
  };

  /* Synchronous (values are loaded at start). */
  S.get = function (key) {
    if (Object.prototype.hasOwnProperty.call(cache, key)) return cache[key];
    return defs[key] ? defs[key].default : undefined;
  };

  /* Saves one value and writes an audit entry. Resolves true if changed, false if same. */
  S.set = function (key, value, reason) {
    var def = defs[key], old = S.get(key);
    if (JSON.stringify(old) === JSON.stringify(value)) return Promise.resolve(false);
    return D.transact(['settings', 'audit'], function (os, setResult) {
      os('settings').put({ key: key, value: value, updated_at: Date.now() });
      os('audit').add(A.entry({
        action: 'setting', store: 'settings', recordId: key, label: def ? def.label : key,
        oldValue: A.safe(old), newValue: A.safe(value), reason: reason
      }));
      setResult(true);
    }).then(function () { cache[key] = value; return true; });
  };

  /* ---- Core settings ---- */
  S.define({ key: 'company.name', label: 'Company name', group: 'Company', default: 'Sangam Electronics Co.', required: true, maxLength: 80 });
  S.define({ key: 'company.address', label: 'Address', group: 'Company', type: 'textarea', default: 'Surat, Gujarat', hint: 'Shown on printed pages. [HR TO CONFIRM] full address.' });
  S.define({ key: 'company.phone', label: 'Phone', group: 'Company', maxLength: 40 });
  S.define({ key: 'company.logo', label: 'Logo', group: 'Company', type: 'image', hint: 'Shown in the menu and on printed pages. Picture is shrunk to fit.' });

  S.define({ key: 'core.requireReason', label: 'Ask for a reason when changing or deactivating', group: 'General', type: 'checkbox', default: true, hint: 'Reason is saved in the audit log.' });
  S.define({ key: 'core.rowsPerPage', label: 'Rows per page in lists', group: 'General', type: 'number', default: 25, min: 5, max: 500 });
  S.define({ key: 'core.backupReminderDays', label: 'Remind to take a backup after (days)', group: 'General', type: 'number', default: 7, min: 1, max: 365 });
})();
