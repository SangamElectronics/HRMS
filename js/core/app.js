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

  /* Navigation sections. Every registered module screen lands in one of these; a module that is not listed
     (for example a future one) still appears, in its own group, so nothing is ever hidden.
     `modules` places all screens of a module, `items` places single screens as 'module/screen' (and may rename them). */
  var SECTIONS = [
    { id: 'dashboard', name: 'Dashboard', icon: 'layout-dashboard', modules: ['dashboard'], items: { 'dashboard/main': 'Daily attendance' } },
    { id: 'employees', name: 'Employee Management', icon: 'users', modules: ['employees', 'onboarding', 'exit'] },
    { id: 'attendance', name: 'Attendance Management', icon: 'calendar-check', modules: ['attendance', 'attendance_review', 'eom', 'astar'] },
    { id: 'leave', name: 'Leave Management', icon: 'calendar-off', modules: ['leave'] },
    { id: 'shifts', name: 'Shift Management', icon: 'clock', modules: ['shifts'] },
    { id: 'payroll', name: 'Payroll Management', icon: 'wallet', modules: ['payroll', 'salary'] },
    { id: 'recruitment', name: 'Recruitment', icon: 'user-plus', modules: ['recruit'] },
    { id: 'performance', name: 'Performance Management', icon: 'trending-up', modules: ['scorecard', 'rewards', 'kaizen', 'quality', 'training'] },
    { id: 'departments', name: 'Department Management', icon: 'building-2',
      items: { 'employees/summary': 'Headcount by department', 'monthly/department': 'Department attendance', 'astar/dept': 'Department dashboard' } },
    { id: 'reports', name: 'Reports & Analytics', icon: 'chart-column', modules: ['monthly', 'month_lock'],
      items: { 'astar/rollup': 'Year / quarter report', 'astar/trend': 'Employee trend', 'astar/history': 'History & archive' } },
    { id: 'policies', name: 'Policies & Documents', icon: 'file-text', modules: ['policies', 'notices'] },
    { id: 'workplace', name: 'Workplace & Safety', icon: 'shield-check', modules: ['walkround', 'safety', 'discipline', 'assets', 'uniform', 'reminders'] },
    { id: 'settings', name: 'Settings', icon: 'settings', modules: ['system'] }
  ];
  var EXTRA_ICON = 'layout-grid';

  /* Menu groups and searchable feature directory, both generated from registered modules. */
  App.menuGroups = function () {
    var groups = [], byId = {}, claimed = {};
    SECTIONS.forEach(function (sec) {
      byId[sec.id] = { id: sec.id, name: sec.name, icon: sec.icon, items: [] };
      groups.push(byId[sec.id]);
      Object.keys(sec.items || {}).forEach(function (k) { claimed[k] = sec; });
    });
    var ownerOfModule = {};
    SECTIONS.forEach(function (sec) { (sec.modules || []).forEach(function (id) { ownerOfModule[id] = sec; }); });
    var fallback = {};
    HR.modules.slice().sort(function (a, b) { return a.order - b.order; }).forEach(function (m) {
      m.menu.forEach(function (it) {
        var key = m.id + '/' + it.screen, sec = claimed[key] || ownerOfModule[m.id], g, label = it.label;
        if (sec) { g = byId[sec.id]; if (sec.items && sec.items[key]) label = sec.items[key]; }
        else {
          g = fallback[m.menuGroup] || (fallback[m.menuGroup] = { id: 'x-' + m.id, name: m.menuGroup, icon: EXTRA_ICON, items: [] });
          if (groups.indexOf(g) < 0) groups.splice(groups.length - 1, 0, g);
        }
        g.items.push({
          href: '#/' + m.id + '/' + it.screen, icon: g.icon, label: label, moduleId: m.id, moduleName: m.name, group: g.name,
          title: (m.screens[it.screen] && m.screens[it.screen].title) || it.label, aliases: FEATURE_ALIASES[m.id] || '', section: g.id
        });
      });
    });
    return groups.filter(function (g) { return g.items.length; });
  };
  var FEATURE_ALIASES = {
    dashboard: 'overview home attendance summary report',
    employees: 'employee staff worker people employee master profile personal details department headcount',
    shifts: 'shift timing roster work hours', attendance: 'present absent punch biometric late early overtime working hours',
    attendance_review: 'attendance review missing punch exception correction regularisation',
    leave: 'leave request holiday vacation balance approval', monthly: 'monthly register muster roll wage register payable days report',
    payroll: 'salary wages payslip payment bank transfer pf esic statutory', salary: 'salary wages payslip compensation',
    recruit: 'recruitment hiring vacancy candidate interview applicant', onboarding: 'joining new employee documents checklist appointment letter',
    exit: 'resignation separation clearance full and final settlement', training: 'training learning development attendance',
    assets: 'assets issue return uniform id card safety shoes', uniform: 'uniform shoes id card discrepancy',
    notices: 'notice announcement circular', reminders: 'reminder expiry renewal alerts', safety: 'safety incident ppe hazard violation',
    quality: 'quality inspection defect', kaizen: 'improvement suggestion kaizen', rewards: 'reward award recognition employee of month',
    discipline: 'discipline warning grievance complaint action', walkround: 'daily walk-round factory inspection 5s electricity safety zone coverage',
    system: 'settings audit log backup restore configuration', scorecard: 'performance score rating factors grades', eom: 'attendance star score winner',
    astar: 'attendance star closing report trend department', policies: 'policy handbook acknowledgement document'
  };

  function navLink(item, child) {
    return h('a', { class: 'nav-item', href: item.href, title: item.label }, [
      child ? null : HR.icon(item.icon, { size: 18 }),
      h('span', { class: 'nav-label', text: item.label })
    ]);
  }

  var NAV_KEY = 'hrms.nav', THEME_KEY = 'hrms.theme';
  function stored(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function store(k, v) { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { /* private mode: keep working */ } }
  function isNarrow() { return window.matchMedia && window.matchMedia('(max-width: 900px)').matches; }

  App.setCollapsed = function (on) {
    document.body.classList.toggle('nav-collapsed', !!on);
    store(NAV_KEY, on ? 'collapsed' : 'open');
    var b = document.getElementById('nav-toggle');
    if (b) b.setAttribute('aria-expanded', on ? 'false' : 'true');
  };
  App.openDrawer = function (on) {
    document.body.classList.toggle('nav-drawer', !!on);
    var b = document.getElementById('nav-toggle'); if (b && isNarrow()) b.setAttribute('aria-expanded', on ? 'true' : 'false');
  };
  App.setTheme = function (mode) {          /* 'light' | 'dark' | '' (follow the computer) */
    if (mode) document.documentElement.setAttribute('data-theme', mode); else document.documentElement.removeAttribute('data-theme');
    store(THEME_KEY, mode || null);
    var btn = document.getElementById('theme-toggle');
    if (btn) { btn.innerHTML = ''; btn.appendChild(HR.icon(App.isDark() ? 'sun' : 'moon', { size: 18 })); btn.title = App.isDark() ? 'Switch to light mode' : 'Switch to dark mode'; }
  };
  App.isDark = function () {
    var t = document.documentElement.getAttribute('data-theme');
    return t ? t === 'dark' : !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
  };

  function expandSection(section) {
    Array.prototype.forEach.call(document.querySelectorAll('#nav .nav-category'), function (sec) {
      var open = sec === section, items = sec.querySelector('.nav-category-items'), toggle = sec.querySelector('.nav-group');
      items.hidden = !open; toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
  }

  App.buildMenu = function () {
    var nav = document.getElementById('nav');
    nav.innerHTML = '';
    var groups = App.menuGroups();
    groups.forEach(function (g, index) {
      var section = h('section', { class: 'nav-category', 'data-category': g.name });
      var heading = h('button', {
        type: 'button', class: 'nav-group', 'aria-expanded': 'false', title: g.name,
        'aria-controls': 'nav-category-items-' + index
      }, [
        HR.icon(g.icon, { size: 18 }),
        h('span', { class: 'nav-group-label', text: g.name }),
        HR.icon('chevron-down', { size: 15, class: 'nav-group-chevron' })
      ]);
      var items = h('div', { class: 'nav-category-items', id: 'nav-category-items-' + index, hidden: true });
      heading.addEventListener('click', function () {
        if (document.body.classList.contains('nav-collapsed') && !isNarrow()) { location.hash = g.items[0].href; return; }
        expandSection(items.hidden ? section : null);
      });
      g.items.forEach(function (it) { items.appendChild(navLink(it, true)); });
      section.appendChild(heading); section.appendChild(items); nav.appendChild(section);
    });
    var overview = { href: '#/home', icon: 'house', label: 'Overview' };
    var first = nav.querySelector('.nav-category[data-category="Dashboard"] .nav-category-items');
    if (first) first.insertBefore(navLink(overview, true), first.firstChild);
    App.initFeatureSearch();
  };

  /* Top bar: collapse / drawer button, theme switch. Built once. */
  App.initChrome = function () {
    var t = document.getElementById('nav-toggle');
    if (t && !t.getAttribute('data-ready')) {
      t.setAttribute('data-ready', '1');
      t.appendChild(HR.icon('panel-left', { size: 20 }));
      t.addEventListener('click', function () {
        if (isNarrow()) App.openDrawer(!document.body.classList.contains('nav-drawer'));
        else App.setCollapsed(!document.body.classList.contains('nav-collapsed'));
      });
      var scrim = document.getElementById('nav-scrim'); if (scrim) scrim.addEventListener('click', function () { App.openDrawer(false); });
      document.addEventListener('keydown', function (e) { if (e.key === 'Escape') App.openDrawer(false); });
    }
    var th = document.getElementById('theme-toggle');
    if (th && !th.getAttribute('data-ready')) {
      th.setAttribute('data-ready', '1');
      th.addEventListener('click', function () { App.setTheme(App.isDark() ? 'light' : 'dark'); });
    }
    App.setTheme(stored(THEME_KEY) || '');
    if (stored(NAV_KEY) === 'collapsed' && !isNarrow()) App.setCollapsed(true);
  };

  /* Global search opens any registered screen, not employee/data records. */
  App.initFeatureSearch = function () {
    var wrap = document.getElementById('feature-search');
    if (!wrap || wrap.getAttribute('data-ready') === '1') return;
    wrap.setAttribute('data-ready', '1');
    var glass = wrap.querySelector('.feature-search-glass'); if (glass && !glass.firstChild) glass.appendChild(HR.icon('search', { size: 16 }));
    var input = wrap.querySelector('input'), results = wrap.querySelector('.feature-search-results');
    if (!input || !results) return;
    var features = [];
    features.push({ href: '#/home', icon: 'house', label: 'Overview', title: 'Overview', group: 'Dashboard', moduleName: 'Home', aliases: 'home start dashboard overview' });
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
        results.appendChild(h('div', { class: 'feature-search-hint', text: 'Search any screen or task, for example "leave balance", "payslip" or "upload attendance".' }));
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
        results.appendChild(h('div', { class: 'feature-search-empty', text: 'Nothing matches that. Try a shorter word, such as "leave" or "salary".' }));
      } else {
        shown.forEach(function (it, i) {
          var b = h('button', {
            type: 'button', class: 'feature-result', role: 'option', 'aria-selected': 'false',
            onClick: function () { choose(it); }
          }, [
            h('span', { class: 'feature-result-icon', 'aria-hidden': 'true' }, [HR.icon(it.icon, { size: 17 })]),
            h('span', { class: 'feature-result-copy' }, [
              h('span', { class: 'feature-result-title', text: it.label }),
              h('span', { class: 'feature-result-meta', text: it.group })
            ]),
            HR.icon('corner-down-left', { size: 14, class: 'feature-result-arrow' })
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
    var S = HR.settings, b = document.getElementById('brand'), name = S.get('company.name') || 'Sangam Electronics';
    var logo = S.get('company.logo');   /* set in Settings; without one the monogram is shown */
    b.innerHTML = '';
    b.classList.remove('no-logo');
    var img = null;
    if (logo) { img = h('img', { src: logo, alt: '' }); img.addEventListener('error', function () { b.classList.add('no-logo'); }); }
    else b.classList.add('no-logo');
    b.appendChild(h('div', { class: 'brand-mark', title: name }, [
      img,
      h('span', { class: 'brand-mono', 'aria-hidden': 'true', text: HR.ui.initials(String(name).replace(/\s+(co\.?|ltd\.?|pvt\.?|limited|company)\s*$/i, '')) })
    ]));
    b.appendChild(h('div', { class: 'brand-text' }, [
      h('div', { class: 'brand-name', text: name }),
      h('div', { class: 'brand-sub', text: 'HRMS' })
    ]));
    b.appendChild(h('img', { src: './sun-power-logo.svg?v=20261219', alt: 'Sun Power — Total Power Solution' }));
    b.appendChild(h('div', { class: 'brand-name', text: 'SUN POWER' }));
    b.appendChild(h('div', { class: 'brand-sub', text: 'Total Power Solution · HR System' }));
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
    var crumb = document.getElementById('page-crumb'); if (crumb) crumb.textContent = '';
    document.title = title + ' \u2013 ' + (HR.settings.get('company.name') || 'Sangam Electronics') + ' HRMS';
    var activeSection = null;
    Array.prototype.forEach.call(document.querySelectorAll('#nav .nav-item'), function (a) {
      var active = a.getAttribute('href') === r.href;
      a.classList.toggle('active', active);
      if (active) { a.setAttribute('aria-current', 'page'); activeSection = a.closest('.nav-category'); } else a.removeAttribute('aria-current');
    });
    Array.prototype.forEach.call(document.querySelectorAll('#nav .nav-category'), function (sec) { sec.classList.toggle('has-active', sec === activeSection); });
    if (activeSection) {
      expandSection(activeSection);
      if (crumb) crumb.textContent = activeSection.getAttribute('data-category');
    } else if (crumb && r.href === '#/home') crumb.textContent = 'Dashboard';
    App.openDrawer(false);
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
      App.refreshBrand(); App.buildMenu(); App.initChrome();
      window.addEventListener('hashchange', route);
      route();
      if (!HR.excel.available()) HR.ui.toast('Excel library missing: Import and Export Excel will not work (see HANDOVER.md).', 'warn');
    }).catch(fatal);
  };
})();
