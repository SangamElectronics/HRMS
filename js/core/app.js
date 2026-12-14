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

  /* Menu groups in order: [{name, items:[{href, icon, label}]}] */
  App.menuGroups = function () {
    var groups = [], byName = {};
    HR.modules.slice().sort(function (a, b) { return a.order - b.order; }).forEach(function (m) {
      m.menu.forEach(function (it) {
        if (!byName[m.menuGroup]) { byName[m.menuGroup] = { name: m.menuGroup, items: [] }; groups.push(byName[m.menuGroup]); }
        byName[m.menuGroup].items.push({ href: '#/' + m.id + '/' + it.screen, icon: it.icon || '\u2022', label: it.label });
      });
    });
    return groups;
  };

  function navLink(href, icon, label) {
    return h('a', { class: 'nav-item', href: href }, [h('span', { class: 'ico', text: icon }), h('span', { text: label })]);
  }

  App.buildMenu = function () {
    var nav = document.getElementById('nav');
    nav.innerHTML = '';
    nav.appendChild(navLink('#/home', '\uD83C\uDFE0', 'Home'));
    App.menuGroups().forEach(function (g) {
      nav.appendChild(h('div', { class: 'nav-group', text: g.name }));
      g.items.forEach(function (it) { nav.appendChild(navLink(it.href, it.icon, it.label)); });
    });
  };

  /* Company logo and name at the top of the menu. Call again after Settings change. */
  App.refreshBrand = function () {
    var S = HR.settings, logo = S.get('company.logo'), b = document.getElementById('brand');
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
      a.classList.toggle('active', a.getAttribute('href') === r.href);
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
