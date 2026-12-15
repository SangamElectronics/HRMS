/* Daily walk-round rules (no screens) - Sangam HRMS (Phase 17). Load after rewards.js.
   Idea: enter EXCEPTIONS only. Each exception is saved into the store the Safety / Scorecard modules already read,
   so no scoring code changes. "Zones walked" is logged too, so a day with no exception means "checked, fine". */
(function () {
  'use strict';
  var U = HR.util, D = HR.disc, F = HR.safety, S = HR.score, W = HR.walk = {};

  W.CATS = { safety: 'Safety fault', serious: 'Serious safety violation', five: '5S (work area)', power: 'Electricity left on' };
  W.CAT_LIST = [W.CATS.safety, W.CATS.serious, W.CATS.five, W.CATS.power];
  W.FIVE_ITEMS = ['Work area not clean', 'Tools not in place'];

  W.num = function (key, dflt) { return D.num('walk.' + key, dflt); };

  /* Free text ("S", "SS", "5S", "E", "Safety", "Electricity"...) -> one of W.CAT_LIST, or '' */
  W.cat = function (text) {
    var s = U.norm(text).replace(/[^a-z0-9 ]/g, '').trim();
    if (!s) { return ''; }
    if (s === 'ss' || /^serious/.test(s)) { return W.CATS.serious; }
    if (s === 's' || /^safety/.test(s)) { return W.CATS.safety; }
    if (/^5s/.test(s) || /^(clean|housekeep)/.test(s)) { return W.CATS.five; }
    if (s === 'e' || /^(electric|power|light|fan|switch)/.test(s)) { return W.CATS.power; }
    return '';
  };

  function key(cat, code, item) {
    var c = cat === W.CATS.serious ? W.CATS.safety : cat;
    return c + '|' + String(code).toUpperCase() + '|' + U.norm(item);
  }

  /* ---------- people ---------- */
  W.employees = function () {
    return HR.data.all('employees').then(function (all) {
      var map = {}, list = all.filter(function (e) { return e.active !== false; });
      list.forEach(function (e) { map[String(e.empCode).toUpperCase()] = e; });
      list.sort(function (a, b) { return U.collator.compare(String(a.empCode), String(b.empCode)); });
      return { list: list, map: map };
    });
  };

  /* "E001, E007 - Name" -> {found:[emp], missing:[token]}. A token is an ID, "ID - Name", or a full name. */
  W.parseWho = function (text, emps) {
    var out = { found: [], missing: [] }, seen = {};
    String(text || '').split(/[,;\n]+/).map(function (t) { return t.trim(); }).filter(Boolean).forEach(function (tok) {
      var code = tok.split(' - ')[0].trim().toUpperCase(), e = emps.map[code];
      if (!e) {
        var hit = emps.list.filter(function (x) { return U.norm(x.name) === U.norm(tok); });
        e = hit.length === 1 ? hit[0] : null;
      }
      if (!e) { out.missing.push(tok); return; }
      var c = String(e.empCode).toUpperCase();
      if (!seen[c]) { seen[c] = 1; out.found.push(e); }
    });
    return out;
  };

  /* ---------- item lists ---------- */
  W.items = function (cat, month) {
    if (cat === W.CATS.power) { return HR.lists.names('switchItems'); }
    if (cat === W.CATS.five) {
      return S.config(month).then(function (cfg) {
        var f = cfg.factors.filter(function (x) { return x.name === F.factor.audit(); })[0];
        return f && f.items.length && f.items[0] !== 'AUTO' ? f.items : W.FIVE_ITEMS;
      }).catch(function () { return W.FIVE_ITEMS; });
    }
    return HR.lists.names('safetyChecks');
  };

  /* Message when a row cannot be saved, else ''. row: {date, cat, item, area, note} (people are checked separately). */
  W.check = function (row) {
    var cat = W.cat(row.cat);
    if (!U.parseDate(row.date)) { return 'Date must be like DD-MM-YYYY.'; }
    if (U.parseDate(row.date) > U.today()) { return 'Date cannot be in the future.'; }
    if (!cat) { return 'Category must be Safety, Serious safety, 5S or Electricity.'; }
    if (!String(row.item || '').trim()) { return 'What was seen (item) is needed.'; }
    if (cat !== W.CATS.power && !String(row.note || '').trim()) { return 'Evidence note is needed: what was seen, where, by whom.'; }
    if (cat === W.CATS.power && !String(row.area || '').trim()) { return 'Area is needed for an electricity entry.'; }
    return '';
  };

  /* One saved record per person, in the store the existing modules read. */
  function record(cat, row, e, month) {
    var code = String(e.empCode).toUpperCase(), date = U.parseDate(row.date), item = String(row.item).trim(), note = String(row.note || '').trim();
    var who = { empCode: code, name: e.name, employee: code + ' - ' + e.name };
    if (cat === W.CATS.power) {
      return { store: 'switch_checks', rec: Object.assign({ date: date, area: String(row.area).trim(), item: item, result: 'Left on', via: 'Daily walk-round' }, who) };
    }
    if (cat === W.CATS.five) {
      return { store: 'score_marks', rec: { date: date, month: month, empCode: code, name: e.name, factor: F.factor.audit(), item: item,
        points: W.num('points5S', 3), note: note, via: 'Daily walk-round' } };
    }
    return { store: 'safety_faults', rec: Object.assign({ date: date, check: item, serious: cat === W.CATS.serious ? 'Yes' : 'No', evidence: note,
      via: 'Daily walk-round' }, who) };
  }

  /* Keys of exceptions already saved (so the same thing is not entered twice). */
  W.existing = function () {
    return Promise.all(['safety_faults', 'switch_checks', 'score_marks'].map(function (s) { return HR.data.all(s); })).then(function (r) {
      var seen = {};
      r[0].forEach(function (x) { if (x.active !== false) { seen[key(W.CATS.safety, x.empCode, x.check) + '|' + x.date] = 1; } });
      r[1].forEach(function (x) { if (x.active !== false && x.result === 'Left on') { seen[key(W.CATS.power, x.empCode, x.item) + '|' + x.date] = 1; } });
      r[2].forEach(function (x) { if (x.active !== false && x.factor === F.factor.audit()) { seen[key(W.CATS.five, x.empCode, x.item) + '|' + x.date] = 1; } });
      return seen;
    });
  };

  /* rows: [{who, date, cat, item, area, note}]. Saves what is valid, returns {saved, skipped:[text]}. */
  W.save = function (rows, reason) {
    return Promise.all([W.employees(), W.existing(), HR.data.all('score_months')]).then(function (r) {
      var emps = r[0], seen = r[1], closed = {}, skipped = [], out = {}, saved = 0;
      r[2].forEach(function (m) { if (m.closed) { closed[m.month] = 1; } });
      rows.forEach(function (row, i) {
        var tag = 'Row ' + (i + 1) + ': ', bad = W.check(row), p = W.parseWho(row.who, emps), cat = W.cat(row.cat);
        if (!bad && !p.found.length) { bad = 'Employee not found' + (p.missing.length ? ': ' + p.missing.join(', ') : '.'); }
        if (!bad && closed[U.parseDate(row.date).slice(0, 7)]) { bad = 'That month is closed in the Scorecard.'; }
        if (bad) { skipped.push(tag + bad); return; }
        p.missing.forEach(function (m) { skipped.push(tag + 'Employee not found: ' + m); });
        p.found.forEach(function (e) {
          var k = key(cat, e.empCode, row.item) + '|' + U.parseDate(row.date);
          if (seen[k]) { skipped.push(tag + e.empCode + ' already has this entry on ' + U.fmtDate(U.parseDate(row.date)) + '.'); return; }
          seen[k] = 1;
          var x = record(cat, row, e, U.parseDate(row.date).slice(0, 7));
          (out[x.store] = out[x.store] || []).push(x.rec); saved++;
        });
      });
      var chain = Promise.resolve();
      Object.keys(out).forEach(function (store) {
        chain = chain.then(function () {
          return HR.data.saveMany(store, out[store], { reason: reason || 'Daily walk-round',
            label: function (x) { return 'Walk-round ' + (x.empCode || '') + ' ' + U.fmtDate(x.date); } });
        });
      });
      return chain.then(function () { return { saved: saved, skipped: skipped }; });
    });
  };

  /* Exceptions saved for one date, from the three stores, as table rows. */
  W.forDate = function (date) {
    return Promise.all(['safety_faults', 'switch_checks', 'score_marks'].map(function (s) { return HR.data.all(s); })).then(function (r) {
      var rows = [];
      function live(x) { return x.active !== false && x.date === date; }
      r[0].filter(live).forEach(function (x) { rows.push({ empCode: x.empCode, name: x.name, cat: x.serious === 'Yes' ? W.CATS.serious : W.CATS.safety, item: x.check, detail: x.evidence }); });
      r[1].filter(live).filter(function (x) { return x.result === 'Left on'; }).forEach(function (x) { rows.push({ empCode: x.empCode, name: x.name, cat: W.CATS.power, item: x.item, detail: x.area }); });
      r[2].filter(live).filter(function (x) { return x.factor === F.factor.audit(); }).forEach(function (x) { rows.push({ empCode: x.empCode, name: x.name, cat: W.CATS.five, item: x.item, detail: x.note }); });
      return rows;
    });
  };

  /* ---------- coverage ---------- */
  W.zones = function () {
    return HR.data.all('zones').then(function (z) {
      return z.filter(function (x) { return x.active !== false; }).sort(function (a, b) { return U.collator.compare(a.zone, b.zone); });
    });
  };
  W.walked = function () {
    return HR.data.all('walk_coverage').then(function (a) { return a.filter(function (x) { return x.active !== false; }); });
  };

  /* Working days of a month up to a date: no Sundays (Settings) and no holidays from the Holidays list. */
  W.workDays = function (month, upTo) {
    return HR.data.all('holidays').then(function (hol) {
      var off = {}, out = [], last = D.monthEnd(month), d;
      hol.forEach(function (x) { if (x.active !== false && x.type === 'HOLIDAY') { off[x.date] = 1; } });
      for (d = month + '-01'; d <= last && d <= upTo; d = D.addDays(d, 1)) {
        var sun = new Date(d + 'T12:00').getDay() === 0;
        if (!off[d] && !(sun && HR.settings.get('walk.skipSunday') !== 'No')) { out.push(d); }
      }
      return out;
    });
  };

  /* One row per zone for a month: days walked, coverage %, days since last walk. */
  W.coverage = function (month) {
    var today = U.today(), upTo = today < D.monthEnd(month) ? today : D.monthEnd(month);
    return Promise.all([W.zones(), W.walked(), W.workDays(month, upTo)]).then(function (r) {
      var need = W.num('alertDays', 3), min = W.num('minCoveragePct', 80);
      return r[0].map(function (z) {
        var mine = r[1].filter(function (x) { return x.zone === z.zone; }), days = {}, last = '';
        mine.forEach(function (x) { if (x.date > last) { last = x.date; } if (x.date.slice(0, 7) === month) { days[x.date] = 1; } });
        var n = Object.keys(days).length, exp = r[2].length, gap = last ? Math.round((Date.parse(today) - Date.parse(last)) / 86400000) : null;
        var pct = exp ? Math.round(1000 * Math.min(n, exp) / exp) / 10 : '';
        return { zone: z.zone, owner: z.name || '', walked: n, expected: exp, pct: pct, last: last, gap: gap,
          status: gap === null ? 'Never walked' : gap >= need ? 'Not walked for ' + gap + ' days' : pct !== '' && pct < min ? 'Coverage low' : 'OK' };
      });
    });
  };

  /* Exception counts for a month by category. */
  W.stats = function (month) {
    return Promise.all(['safety_faults', 'switch_checks', 'score_marks'].map(function (s) { return HR.data.all(s); })).then(function (r) {
      function live(x) { return x.active !== false && String(x.date).slice(0, 7) === month; }
      var s = {}; s[W.CATS.safety] = 0; s[W.CATS.serious] = 0; s[W.CATS.five] = 0; s[W.CATS.power] = 0;
      r[0].filter(live).forEach(function (x) { s[x.serious === 'Yes' ? W.CATS.serious : W.CATS.safety]++; });
      r[1].filter(live).forEach(function (x) { if (x.result === 'Left on') { s[W.CATS.power]++; } });
      r[2].filter(live).forEach(function (x) { if (x.factor === F.factor.audit()) { s[W.CATS.five]++; } });
      return s;
    });
  };

  /* Home "Pending actions": zones not walked for a while. One line only, so the list stays short. */
  HR.pendingSources = HR.pendingSources || [];
  HR.pendingSources.push(function () {
    return W.coverage(U.today().slice(0, 7)).then(function (rows) {
      var late = rows.filter(function (x) { return x.status === 'Never walked' || /^Not walked/.test(x.status); });
      if (!late.length) { return []; }
      return [{ due: U.today(), type: 'Walk-round', text: late.length + ' zone(s) not walked: ' + late.slice(0, 4).map(function (x) { return x.zone; }).join(', ') +
        (late.length > 4 ? '…' : ''), href: '#/walkround/daily' }];
    });
  });
})();