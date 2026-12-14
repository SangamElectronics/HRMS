/* Core: IndexedDB wrapper. Stores are declared with defineStore() before HR.start().
   Upgrades are automatic: if a declared store or index is missing, the database version is raised
   by one and ONLY the missing stores/indexes are created. Nothing is ever deleted or changed. */
(function () {
  'use strict';
  var D = HR.db = {}, NAME = 'SangamHRMS', defs = {}, order = [], db = null;

  /* def: {name, keyPath:'id', autoIncrement:true, indexes:[{name, keyPath, unique}]}
     No keyPath given -> keyPath 'id' with auto numbers. keyPath given -> no auto numbers unless set. */
  D.defineStore = function (def) {
    if (!def || !def.name) throw new Error('Store needs a name');
    if (db) throw new Error('Define store "' + def.name + '" before HR.start().');
    var d = defs[def.name];
    if (!d) {
      d = defs[def.name] = {
        name: def.name, keyPath: def.keyPath || 'id',
        autoIncrement: def.autoIncrement !== undefined ? def.autoIncrement : !def.keyPath, indexes: []
      };
      order.push(def.name);
    }
    (def.indexes || []).forEach(function (ix) {
      if (!d.indexes.some(function (x) { return x.name === ix.name; })) d.indexes.push(ix);
    });
  };

  D.stores = function () { return order.slice(); };
  D.keyPathOf = function (name) { return defs[name] && defs[name].keyPath; };

  function ensure(d, tx) {
    order.forEach(function (n) {
      var s = defs[n], st;
      if (!d.objectStoreNames.contains(n)) st = d.createObjectStore(n, { keyPath: s.keyPath, autoIncrement: s.autoIncrement });
      else st = tx.objectStore(n);
      s.indexes.forEach(function (ix) {
        if (!st.indexNames.contains(ix.name)) st.createIndex(ix.name, ix.keyPath || ix.name, { unique: !!ix.unique });
      });
    });
  }

  function missing(d) {
    var have = order.filter(function (n) { return d.objectStoreNames.contains(n); });
    if (have.length < order.length) return true;
    if (!order.length) return false;
    var tx = d.transaction(order, 'readonly');
    return order.some(function (n) {
      return defs[n].indexes.some(function (ix) { return !tx.objectStore(n).indexNames.contains(ix.name); });
    });
  }

  function openRaw(version) {
    return new Promise(function (resolve, reject) {
      var r = version ? indexedDB.open(NAME, version) : indexedDB.open(NAME);
      r.onupgradeneeded = function () { ensure(r.result, r.transaction); };
      r.onsuccess = function () { resolve(r.result); };
      r.onerror = function () { reject(r.error || new Error('Could not open the database.')); };
      r.onblocked = function () { reject(new Error('Close other tabs of this HR system, then reload.')); };
    });
  }

  D.open = function () {
    return openRaw().then(function (d) {
      if (!missing(d)) return d;
      var v = d.version; d.close();
      return openRaw(v + 1);
    }).then(function (d) {
      db = d;
      d.onversionchange = function () {
        d.close(); db = null;
        if (HR.ui) HR.ui.toast('The database was updated in another tab. Please reload this page.', 'warn');
      };
      return d;
    });
  };

  function req(r) { return new Promise(function (res, rej) { r.onsuccess = function () { res(r.result); }; r.onerror = function () { rej(r.error); }; }); }
  function os(name, mode) { return db.transaction(name, mode).objectStore(name); }

  D.get = function (s, key) { return req(os(s, 'readonly').get(key)); };
  D.getAll = function (s) { return req(os(s, 'readonly').getAll()); };
  D.getByIndex = function (s, index, value) { return req(os(s, 'readonly').index(index).getAll(value)); };
  D.count = function (s) { return req(os(s, 'readonly').count()); };
  D.put = function (s, rec) { return req(os(s, 'readwrite').put(rec)); };
  D.add = function (s, rec) { return req(os(s, 'readwrite').add(rec)); };
  D.clear = function (s) { return req(os(s, 'readwrite').clear()); };

  /* One all-or-nothing transaction over several stores.
     fn(os, setResult, fail): os(name) gives the store, setResult(v) sets what the promise returns,
     fail(error) cancels everything. Work with requests only inside fn and its request callbacks. */
  D.transact = function (names, fn) {
    return new Promise(function (resolve, reject) {
      var result, failure = null, t;
      try { t = db.transaction(names, 'readwrite'); } catch (e) { reject(e); return; }
      t.oncomplete = function () { resolve(result); };
      t.onabort = function () { reject(failure || t.error || new Error('The change could not be saved.')); };
      function fail(e) { failure = e; try { t.abort(); } catch (x) { /* already ended */ } }
      try { fn(function (n) { return t.objectStore(n); }, function (v) { result = v; }, fail); }
      catch (e) { fail(e); }
    });
  };
})();
