/* Core: editable pick-lists (departments, designations, employee groups, and any a module adds).
   All lists share one store "lists": {id, list:'departments', name, active}. Lists are edited in Settings.
   Fields keep the NAME as text, so renaming an item does not change old records. */
(function () {
  'use strict';
  var D = HR.db, U = HR.util, L = HR.lists = {}, defs = {}, order = [];

  D.defineStore({ name: 'lists', indexes: [{ name: 'list' }] });

  /* def: {key, label, singular, seed:['A','B']}. Seed values are added once, on first start. */
  L.define = function (def) {
    if (!def || !def.key) throw new Error('List needs a key');
    if (!defs[def.key]) order.push(def.key);
    defs[def.key] = Object.assign({ label: def.key, singular: 'item', seed: [] }, def);
  };
  L.defs = function () { return order.map(function (k) { return defs[k]; }); };

  /* All rows of a list (active and inactive). */
  L.rows = function (key) { return D.getByIndex('lists', 'list', key); };

  /* Names (text), sorted. Active only unless withInactive is true. */
  L.names = function (key, withInactive) {
    return L.rows(key).then(function (rows) {
      return rows.filter(function (r) { return withInactive || r.active !== false; })
        .map(function (r) { return r.name; }).sort(U.collator.compare);
    });
  };

  /* For form select fields: {type:'select', options: HR.lists.optionsFn('departments')} */
  L.optionsFn = function (key) { return function () { return L.names(key); }; };

  /* Adds seed values once per list (remembered in settings, so deleted values never come back). */
  L.seed = function () {
    return order.reduce(function (p, key) {
      return p.then(function () {
        var d = defs[key], flag = 'lists.seeded.' + key;
        if (!d.seed.length) return null;
        return D.get('settings', flag).then(function (done) {
          if (done) return null;
          var rows = d.seed.map(function (n) { return { list: key, name: n }; });
          return HR.data.saveMany('lists', rows, { reason: 'Starting list', label: function (r) { return r.name; } })
            .then(function () { return D.put('settings', { key: flag, value: true, updated_at: Date.now() }); });
        });
      });
    }, Promise.resolve());
  };

  /* [HR TO CONFIRM] starting departments and designations. Groups are fixed by the brief. */
  L.define({ key: 'departments', label: 'Departments', singular: 'department',
    seed: ['Production', 'Quality', 'Stores', 'Maintenance', 'Accounts', 'HR and Admin', 'Sales', 'Service'] });
  L.define({ key: 'designations', label: 'Designations', singular: 'designation', seed: [] });
  L.define({ key: 'groups', label: 'Employee groups', singular: 'group', seed: ['Factory', 'Office', 'Field'] });
})();
