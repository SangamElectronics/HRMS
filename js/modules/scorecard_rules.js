/* Monthly scorecard rules (no screens) - Sangam HRMS (Phase 7, hook added in Phase 8). Needs HR.eom and HR.register. */
(function () {
  'use strict';
  var L = HR.leave, E = HR.eom, S = HR.score = {};
  S.TYPES = ['Factory', 'Office', 'Field'];
  S.DEFAULT = { from: '', bands: 'A:85, B:70, C:55, D:0', bonusMax: 15, factors: [
    'Regularity | 25 | Factory,Office,Field | AUTO',
    'Discipline and teamwork | 20 | Factory,Office,Field | Followed instructions; Behaviour and teamwork; Uniform and ID',
    'Safety | 15 | Factory,Field | PPE used; Safe working; Unsafe condition ignored',
    'Quality and material care | 15 | Factory,Office,Field | Rework or error; Material damaged or wasted',
    'Cleanliness and 5S | 15 | Factory,Office | Work area not clean; Tools not in place',
    'Electricity and resource saving | 10 | Factory,Office,Field | Lights, fan or machine left on; Resource wasted'
  ].join('\n') };

  /* Other modules add a function here: fn(month 'YYYY-MM') -> promise of [{empCode, factor, points, note}].
     Those points are taken off the named factor, like tick-sheet entries. */
  S.hooks = [];

  function list(t) { return String(t || '').split(/[,;]/).map(function (x) { return x.trim(); }).filter(Boolean); }
  S.key = function (mmYyyy) { var p = /^(0[1-9]|1[0-2])-(\d{4})$/.exec(mmYyyy || ''); return p ? p[2] + '-' + p[1] : ''; };

  /* Text of a version -> usable config. Throws on a bad line. */
  S.parse = function (v) {
    var factors = String(v.factors).split('\n').filter(function (x) { return x.trim(); }).map(function (line) {
      var p = line.split('|').map(function (x) { return x.trim(); });
      var f = { name: p[0], weight: Number(p[1]), types: list(p[2]), items: list(p[3]) };
      if (p.length !== 4 || !f.name || !(f.weight > 0) || !f.items.length ||
          !f.types.length || f.types.some(function (t) { return S.TYPES.indexOf(t) < 0; })) {
        throw new Error('Check this factor line: ' + line);
      }
      return f;
    });
    var bands = list(v.bands).map(function (b) {
      var p = b.split(':');
      if (!/^[A-D]$/.test(p[0].trim()) || !p[1] || isNaN(Number(p[1]))) { throw new Error('Bands must look like A:85, B:70, C:55, D:0'); }
      return [p[0].trim(), Number(p[1])];
    }).sort(function (a, b) { return b[1] - a[1]; });
    if (!factors.length || !bands.length) { throw new Error('Factors and bands are needed.'); }
    return { from: v.from, factors: factors, bands: bands, bonusMax: Number(v.bonusMax) || 0 };
  };

  S.config = function (month) {
    return HR.data.all('score_versions').then(function (all) {
      var ok = all.filter(function (v) { return v.active !== false && S.key(v.from) && S.key(v.from) <= month; })
        .sort(function (a, b) { return S.key(b.from).localeCompare(S.key(a.from)); });
      return S.parse(ok[0] || S.DEFAULT);
    });
  };

  S.typeOf = function (dept) {
    var has = function (k) { return list(HR.settings.get(k)).some(function (d) { return d.toLowerCase() === String(dept || '').toLowerCase(); }); };
    return has('score.officeDepts') ? 'Office' : has('score.fieldDepts') ? 'Field' : 'Factory';
  };

  S.closed = function (month) {
    return HR.data.all('score_months').then(function (all) {
      return all.filter(function (r) { return r.month === month && r.closed; })[0] || null;
    });
  };

  function extras(month) {
    return Promise.all(S.hooks.map(function (f) { return Promise.resolve().then(function () { return f(month); }); }))
      .then(function (r) { return [].concat.apply([], r); });
  }

  /* A closed month returns its saved copy, so later changes never alter it. */
  S.compute = function (month) {
    return S.closed(month).then(function (saved) {
      if (saved) { return { closed: true, rows: saved.rows }; }
      return Promise.all([HR.register.build(month), S.config(month), HR.data.all('score_marks'), extras(month)]).then(function (res) {
        var cfg = res[1], marks = res[2].filter(function (m) { return m.active !== false && m.month === month; }), ex = res[3];
        var rows = E.month(res[0]).rows.filter(function (m) { return m.active && m.days > m.beforeJoin; }).map(function (m) {
          var type = S.typeOf(m.department), got = 0, of = 0, parts = [];
          var mine = marks.filter(function (k) { return k.empCode === m.empCode; });
          var more = ex.filter(function (k) { return String(k.empCode).toUpperCase() === String(m.empCode).toUpperCase(); });
          function sum(name) {
            return mine.concat(more).reduce(function (t, k) { return t + (k.factor === name ? Number(k.points) : 0); }, 0);
          }
          cfg.factors.forEach(function (f) {
            var auto = f.items[0] === 'AUTO';
            if (f.types.indexOf(type) < 0 || (auto && !(m.expected > 0))) { return; }
            var p = auto ? f.weight * m.total / 100 : Math.max(0, f.weight - sum(f.name));
            got += p; of += f.weight; parts.push(f.name + ' ' + L.fmt(L.round2(p)) + '/' + f.weight);
          });
          var score = of ? L.round2(100 * got / of) : 0, bonus = Math.min(cfg.bonusMax, sum('Kaizen')), total = L.round2(score + bonus);
          var band = cfg.bands.filter(function (b) { return total >= b[1]; })[0];
          return { empCode: m.empCode, name: m.name, department: m.department, type: type, score: score, kaizen: bonus,
            total: total, grade: more.some(function (k) { return k.block; }) ? 'No reward' : of && band ? band[0] : '', detail: parts.join(', ') };
        });
        return { closed: false, rows: rows };
      });
    });
  };
})();
