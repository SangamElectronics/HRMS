/* Core: home screen - company header, warnings, shortcut tiles, module widgets. */
(function () {
  'use strict';
  var h = HR.h, U = HR.util;

  HR.home = {
    title: 'Home',
    render: function (box) {
      var S = HR.settings, logo = S.get('company.logo');
      box.appendChild(h('div', { class: 'home-head' }, [
        logo ? h('img', { src: logo, alt: '' }) : null,
        h('div', {}, [h('h2', { text: S.get('company.name') || 'HR System' }), h('div', { class: 'muted', text: 'Today: ' + U.fmtDate(Date.now()) })])
      ]));

      if (!HR.excel.available()) {
        box.appendChild(h('div', { class: 'err-box', text: 'Excel library missing. Save xlsx.full.min.js in the lib folder to use Excel import and export.' }));
      }
      if (HR.backup.isDue()) {
        var t = HR.backup.lastBackup();
        box.appendChild(h('div', { class: 'warn-box' }, [
          t ? 'Last backup was on ' + U.fmtDate(t) + '. ' : 'No backup has been taken yet. ',
          h('a', { href: '#/system/backup', text: 'Take a backup now' })
        ]));
      }

      // Pending actions: each module adds a source to HR.pendingSources
      var pend = h('div', { class: 'muted', text: 'Loading\u2026' });
      box.appendChild(h('h3', { class: 'sec', text: 'Pending actions' }));
      box.appendChild(h('div', { class: 'card' }, [pend]));
      var failed = 0;
      Promise.all((HR.pendingSources || []).map(function (src) {
        return Promise.resolve().then(src).catch(function () { failed++; return []; });
      })).then(function (lists) {
        var items = [].concat.apply([], lists).sort(function (a, b) { return String(a.due).localeCompare(String(b.due)); });
        pend.textContent = ''; pend.className = '';
        if (failed) { pend.appendChild(h('div', { class: 'bad-text', text: 'Some reminders could not be loaded.' })); }
        if (!items.length && !failed) { pend.appendChild(h('div', { class: 'muted', text: 'Nothing is due.' })); }
        items.forEach(function (i) {
          pend.appendChild(h('div', { class: i.due < U.today() ? 'bad-text' : '' }, [
            h('a', { href: i.href, text: U.fmtDate(i.due) + ' | ' + i.type + ' | ' + i.text })
          ]));
        });
      });

      HR.app.menuGroups().forEach(function (g, index) {
        var section = h('section', { class: 'home-category' });
        var content = h('div', { class: 'tiles home-category-items', id: 'home-category-items-' + index, hidden: true },
          g.items.map(function (it) {
            return h('a', { class: 'tile', href: it.href }, [
              h('span', { class: 'feature-icon', 'aria-hidden': 'true', text: it.icon }),
              h('span', { text: it.label })
            ]);
          })
        );
        var heading = h('button', {
          type: 'button', class: 'home-category-toggle', 'aria-expanded': 'false',
          'aria-controls': 'home-category-items-' + index
        }, [
          h('span', { class: 'home-category-icon', 'aria-hidden': 'true', text: HR.app.menuGroups()[index].icon }),
          h('span', { class: 'home-category-name', text: g.name }),
          h('span', { class: 'home-category-count', text: g.items.length + ' features' }),
          h('span', { class: 'home-category-chevron', 'aria-hidden': 'true', text: '⌄' })
        ]);
        heading.addEventListener('click', function () {
          var opening = content.hidden;
          content.hidden = !opening;
          heading.setAttribute('aria-expanded', opening ? 'true' : 'false');
        });
        section.appendChild(heading);
        section.appendChild(content);
        box.appendChild(section);
      });

      var cards = h('div', { class: 'cards' });
      HR.modules.forEach(function (m) {
        m.homeWidgets.forEach(function (w) {
          var body = h('div', { class: 'muted', text: 'Loading\u2026' });
          cards.appendChild(h('div', { class: 'card' }, [h('h4', { text: w.title }), body]));
          Promise.resolve().then(function () { body.textContent = ''; body.className = ''; return w.render(body); })
            .catch(function (e) { body.className = 'bad-text'; body.textContent = 'Could not load: ' + e.message; });
        });
      });
      if (cards.children.length) { box.appendChild(h('h3', { class: 'sec', text: 'Summary' })); box.appendChild(cards); }
    }
  };
})();
