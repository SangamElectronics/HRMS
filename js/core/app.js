/* Core: module registration, left menu, routing and start-up.
   Routes look like #/<moduleId>/<screenId>. #/home is the home screen. */
(function () {
  'use strict';
  var h = HR.h, App = HR.app = {};
  HR.modules = [];

  /* def: {id, name, menuGroup, order, stores:[{name,indexes}], settings:[..], lists:[..],
           menu:[{screen,label,icon}], screens:{id:{title, render(container)}}, homeWidgets:[{title, render(el)}]} */
  HR.registerModule = function (def) {
    if (!def || !def.id) throw new Error('Module needs an id');
    if (HR.modules.some(function (m) { return m.id === def.id; })) throw new Error('Module "' + def.id + '" is registered twice');
    var m = Object.assign({ name: def.id, order: 500, stores: [], settings: [], lists: [], menu: [], screens: {}, homeWidgets: [] }, def);
    m.menuGroup = m.menuGroup || m.name;
    m.stores.forEach(function (s) { HR.db.defineStore(s); });
    m.settings.forEach(function (s) { HR.settings.define(Object.assign({ group: m.name }, s)); });
    m.lists.forEach(function (l) { HR.lists.define(l); });
    m.menu.forEach(function (it) { if (!m.screens[it.screen]) console.error('Module ' + m.id + ': menu screen "' + it.screen + '" does not exist'); });
    HR.modules.push(m);
    return m;
  };

  /* Consistent feature icon system. Uses lightweight text glyphs; no external icon library. */
  var GROUP_ICONS = {
    'dashboard': '▦', 'employees': '♙', 'attendance': '◷', 'leave': '◫',
    'register': '▤', 'payroll': '₹', 'salary': '₹', 'recruitment': '✚',
    'exit': '↗', 'training': '▣', 'assets': '◇', 'notices': '▧',
    'reminders': '◷', 'onboarding': '✓', 'daily walk-round': '◎',
    'safety': '⚑', 'quality': '✧', 'kaizen': '↗', 'rewards': '★',
    'discipline': '⚖', 'system': '⚙'
  };
  var FEATURE_ALIASES = {
    dashboard: 'overview home attendance summary report',
    employees: 'employee staff worker people employee master profile personal details',
    shifts: 'shift timing roster work hours',
    attendance: 'present absent punch biometric late early overtime working hours',
    attendance_upload: 'attendance import excel upload biometric report',
    attendance_correct: 'attendance correction regularisation edit punch',
    attendance_review: 'attendance review missing punch exception',
    leave: 'leave request holiday vacation balance approval',
    register: 'monthly register muster roll wage register payable days',
    payroll: 'salary wages payslip payment bank transfer pf esic statutory',
    salary: 'salary wages payslip compensation',
    recruit: 'recruitment hiring vacancy candidate interview applicant',
    onboarding: 'joining new employee documents checklist appointment letter',
    exit: 'resignation separation clearance full and final settlement',
    training: 'training learning development attendance',
    asset_issue: 'assets issue return uniform id card safety shoes',
    uniform: 'uniform shoes id card discrepancy',
    notices: 'notice announcement circular',
    reminders: 'reminder expiry renewal alerts',
    safety: 'safety incident ppe hazard violation',
    quality: 'quality inspection defect',
    kaizen: 'improvement suggestion kaizen',
    rewards: 'reward award recognition employee of month',
    discipline: 'discipline warning grievance complaint action',
    walkround: 'daily walk-round factory inspection 5s electricity safety zone coverage',
    system: 'settings audit log backup restore configuration'
  };
  function iconFor(moduleId, groupName, label) {
    var id = String(moduleId || '').toLowerCase(), group = String(groupName || '').toLowerCase();
    var labelText = String(label || '').toLowerCase();
    if (GROUP_ICONS[id]) return GROUP_ICONS[id];
    if (GROUP_ICONS[group]) return GROUP_ICONS[group];
    if (/attendance|punch|shift|late|early/.test(labelText)) return '◷';
    if (/leave|holiday/.test(labelText)) return '◫';
    if (/salary|payroll|payslip|bank|statutory/.test(labelText)) return '₹';
    if (/employee|staff|people|profile/.test(labelText)) return '♙';
    if (/safety|incident|ppe/.test(labelText)) return '⚑';
    if (/setting|backup|audit/.test(labelText)) return '⚙';
    if (/training|learning/.test(labelText)) return '▣';
    if (/notice|announcement/.test(labelText)) return '▧';
    if (/reward|award/.test(labelText)) return '★';
    return '◇';
  }

  /* Menu groups and searchable feature directory, both generated from registered modules. */
  App.menuGroups = function () {
    var groups = [], byName = {};
    HR.modules.slice().sort(function (a, b) { return a.order - b.order; }).forEach(function (m) {
      m.menu.forEach(function (it) {
        if (!byName[m.menuGroup]) {
          byName[m.menuGroup] = { name: m.menuGroup, icon: iconFor(m.id, m.menuGroup, m.name), items: [] };
          groups.push(byName[m.menuGroup]);
        }
        byName[m.menuGroup].items.push({
          href: '#/' + m.id + '/' + it.screen,
          icon: iconFor(m.id, m.menuGroup, it.label),
          label: it.label,
          moduleId: m.id,
          moduleName: m.name,
          group: m.menuGroup,
          title: (m.screens[it.screen] && m.screens[it.screen].title) || it.label,
          aliases: FEATURE_ALIASES[m.id] || ''
        });
      });
    });
    return groups;
  };

  function navLink(item) {
    return h('a', { class: 'nav-item', href: item.href, title: item.label }, [
      h('span', { class: 'ico', 'aria-hidden': 'true', text: item.icon }),
      h('span', { class: 'nav-label', text: item.label })
    ]);
  }

  App.buildMenu = function () {
    var nav = document.getElementById('nav');
    nav.innerHTML = '';
    nav.appendChild(navLink({ href: '#/home', icon: '⌂', label: 'Home' }));
    App.menuGroups().forEach(function (g, index) {
      var section = h('section', { class: 'nav-category', 'data-category': g.name });
      var heading = h('button', {
        type: 'button', class: 'nav-group', 'aria-expanded': 'false',
        'aria-controls': 'nav-category-items-' + index
      }, [
        h('span', { class: 'nav-group-icon', 'aria-hidden': 'true', text: g.icon }),
        h('span', { class: 'nav-group-label', text: g.name }),
        h('span', { class: 'nav-group-count', text: String(g.items.length) }),
        h('span', { class: 'nav-group-chevron', 'aria-hidden': 'true', text: '⌄' })
      ]);
      var items = h('div', { class: 'nav-category-items', id: 'nav-category-items-' + index, hidden: true });
      heading.addEventListener('click', function () {
        var opening = items.hidden;
        items.hidden = !opening;
        heading.setAttribute('aria-expanded', opening ? 'true' : 'false');
      });
      g.items.forEach(function (it) { items.appendChild(navLink(it)); });
      section.appendChild(heading);
      section.appendChild(items);
      nav.appendChild(section);
    });
    App.initFeatureSearch();
  };

  /* Global search opens any registered screen, not employee/data records. */
  App.initFeatureSearch = function () {
    var wrap = document.getElementById('feature-search');
    if (!wrap || wrap.getAttribute('data-ready') === '1') return;
    wrap.setAttribute('data-ready', '1');
    var input = wrap.querySelector('input'), results = wrap.querySelector('.feature-search-results');
    if (!input || !results) return;
    var features = [];
    features.push({ href: '#/home', icon: '⌂', label: 'Home', title: 'Home', group: 'Start', moduleName: 'Home', aliases: 'home start dashboard overview' });
    App.menuGroups().forEach(function (g) { g.items.forEach(function (it) { features.push(it); }); });
    var active = -1, shown = [];

    function close() {
      results.hidden = true; input.setAttribute('aria-expanded', 'false'); active = -1;
    }
    function choose(item) {
      if (!item) return;
      close(); input.value = ''; location.hash = item.href;
      input.blur();
    }
    function paint() {
      var q = HR.util.norm(input.value), terms = q.split(/\s+/).filter(Boolean);
      results.innerHTML = ''; active = -1;
      if (!q) {
        results.appendChild(h('div', { class: 'feature-search-hint', text: 'Type a feature name, task or keyword to search all HRMS functions.' }));
        results.hidden = false; input.setAttribute('aria-expanded', 'true'); shown = []; return;
      }
      var ranked = features.map(function (it) {
        var hay = HR.util.norm([it.label, it.title, it.moduleName, it.group, it.aliases].join(' '));
        var complete = terms.every(function (term) { return hay.indexOf(term) >= 0; });
        var score = complete ? terms.reduce(function (sum, term) {
          if (HR.util.norm(it.label).indexOf(term) === 0) return sum + 8;
          if (HR.util.norm(it.label).indexOf(term) >= 0) return sum + 5;
          return sum + 2;
        }, 0) : -1;
        return { item: it, score: score };
      }).filter(function (x) { return x.score > 0; })
        .sort(function (a, b) { return b.score - a.score || HR.util.collator.compare(a.item.label, b.item.label); });
      shown = ranked.map(function (x) { return x.item; });
      if (!shown.length) {
        results.appendChild(h('div', { class: 'feature-search-empty', text: 'No matching feature found. Try another keyword.' }));
      } else {
        shown.forEach(function (it, i) {
          var b = h('button', {
            type: 'button', class: 'feature-result', role: 'option', 'aria-selected': 'false',
            onClick: function () { choose(it); }
          }, [
            h('span', { class: 'feature-result-icon', 'aria-hidden': 'true', text: it.icon }),
            h('span', { class: 'feature-result-copy' }, [
              h('span', { class: 'feature-result-title', text: it.label }),
              h('span', { class: 'feature-result-meta', text: it.group + ' · ' + it.moduleName })
            ]),
            h('span', { class: 'feature-result-arrow', 'aria-hidden': 'true', text: '↗' })
          ]);
          b.setAttribute('data-index', i); results.appendChild(b);
        });
      }
      results.hidden = false; input.setAttribute('aria-expanded', 'true');
    }
    function mark(next) {
      var nodes = results.querySelectorAll('.feature-result');
      if (!nodes.length) return;
      active = Math.max(0, Math.min(nodes.length - 1, next));
      Array.prototype.forEach.call(nodes, function (node, i) {
        node.classList.toggle('selected', i === active);
        node.setAttribute('aria-selected', i === active ? 'true' : 'false');
      });
      nodes[active].scrollIntoView({ block: 'nearest' });
    }
    input.addEventListener('focus', function () { paint(); });
    input.addEventListener('input', HR.util.debounce(paint, 90));
    input.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown') { e.preventDefault(); if (results.hidden) paint(); mark(active + 1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); mark(active < 0 ? 0 : active - 1); }
      else if (e.key === 'Enter') { if (active >= 0 && shown[active]) { e.preventDefault(); choose(shown[active]); } else if (shown.length === 1) { e.preventDefault(); choose(shown[0]); } }
      else if (e.key === 'Escape') close();
    });
    document.addEventListener('click', function (e) { if (!wrap.contains(e.target)) close(); });
    document.addEventListener('keydown', function (e) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); input.focus(); input.select(); }
      if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) { e.preventDefault(); input.focus(); }
    });
  };
  /* Company logo and name at the top of the menu. Call again after Settings change. */
  App.refreshBrand = function () {
    var S = HR.settings, logo = S.get('company.logo') || 'assets/sun-power-logo.svg', b = document.getElementById('brand');
    b.innerHTML = '';
    if (logo) b.appendChild(h('img', { src: logo, alt: '' }));
    b.appendChild(h('div', { class: 'brand-name', text: S.get('company.name') || 'HR System' }));
    b.appendChild(h('div', { class: 'brand-sub', text: 'HR System' }));
  };

  function find() {
    var p = (location.hash || '').replace(/^#\/?/, '').split('/'), mod = p[0] || 'home';
    if (mod === 'home') return { screen: HR.home, href: '#/home' };
    var m = HR.modules.filter(function (x) { return x.id === mod; })[0], s = m && m.screens[p[1]];
    return s ? { screen: s, href: '#/' + mod + '/' + p[1] } : null;
  }

  function showError(box, e) {
    box.appendChild(h('div', { class: 'err-box', text: 'This screen could not be shown: ' + (e && e.message ? e.message : e) }));
    console.error(e);
  }

  function route() {
    var r = find();
    if (!r) { if (location.hash && location.hash !== '#/home') { location.replace('#/home'); return; } r = { screen: HR.home, href: '#/home' }; }
    var title = r.screen.title || 'Home', box = document.getElementById('screen');
    document.getElementById('page-title').textContent = title;
    document.title = (HR.settings.get('company.name') || 'HRMS') + ' \u2013 ' + title;
    Array.prototype.forEach.call(document.querySelectorAll('#nav .nav-item'), function (a) {
      var active = a.getAttribute('href') === r.href;
      a.classList.toggle('active', active);
      if (active) {
        var section = a.closest('.nav-category');
        if (section) {
          var items = section.querySelector('.nav-category-items');
          var toggle = section.querySelector('.nav-group');
          if (items) items.hidden = false;
          if (toggle) toggle.setAttribute('aria-expanded', 'true');
        }
      }
    });
    box.innerHTML = '';
    document.getElementById('main').scrollTop = 0;
    try {
      var res = r.screen.render(box);
      if (res && res.catch) res.catch(function (e) { showError(box, e); });
    } catch (e) { showError(box, e); }
  }
  App.route = route;

  function fatal(e) {
    var b = document.getElementById('boot');
    b.hidden = false; b.className = 'fatal';
    b.innerHTML = '';
    b.appendChild(h('h3', { text: 'The HR system could not start' }));
    b.appendChild(h('p', { text: (e && e.message) || String(e) }));
    b.appendChild(h('p', { class: 'muted', text: 'Use Chrome or Edge, and do not use a private / incognito window.' }));
    console.error(e);
  }

  /* Opens the database, loads settings, adds starting lists, draws the menu and shows the first screen. */
  HR.start = function () {
    if (!window.indexedDB) { fatal(new Error('This browser cannot store data.')); return; }
    HR.db.open().then(function () { return HR.cloud ? HR.cloud.begin() : null; }).then(function () { return HR.settings.load(); }).then(HR.lists.seed).then(function () {
      document.getElementById('boot').hidden = true;
      document.getElementById('shell').hidden = false;
      App.refreshBrand(); App.buildMenu();
      window.addEventListener('hashchange', route);
      route();
      if (!HR.excel.available()) HR.ui.toast('Excel library missing: Import and Export Excel will not work (see HANDOVER.md).', 'warn');
    }).catch(fatal);
  };
})();
