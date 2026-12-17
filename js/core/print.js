/* Core: printing through the browser (also "Save as PDF" in the print window).
   Content is placed in #print-area, which css/print.css shows only when printing. */
(function () {
  'use strict';
  var h = HR.h, U = HR.util, P = HR.print = {};

  function pageStyle(orientation) {
    var st = document.getElementById('print-page-style');
    if (!st) { st = document.createElement('style'); st.id = 'print-page-style'; document.head.appendChild(st); }
    st.textContent = '@page { size: A4 ' + (orientation === 'landscape' ? 'landscape' : 'portrait') + '; margin: 12mm; }';
  }

  /* Company header + title block. */
  P.header = function (title, subtitle) {
    var S = HR.settings, logo = 'assets/sun-power-logo.svg';
    return h('div', { class: 'pr-head' }, [
      h('div', { class: 'pr-company' }, [
        logo ? h('img', { src: logo, alt: '' }) : null,
        h('div', {}, [
          h('div', { class: 'pr-name', text: S.get('company.name') || '' }),
          h('div', { text: S.get('company.address') || '' }),
          h('div', { text: S.get('company.phone') || '' })
        ])
      ]),
      h('h2', { class: 'pr-title', text: title || '' }),
      h('div', { class: 'pr-sub', text: (subtitle ? subtitle + ' \u00B7 ' : '') + 'Printed on ' + U.fmtDateTime(Date.now()) })
    ]);
  };

  /* o: {title, subtitle, body: Node, orientation:'portrait|landscape'} */
  P.page = function (o) {
    var area = document.getElementById('print-area');
    area.innerHTML = '';
    area.appendChild(P.header(o.title, o.subtitle));
    area.appendChild(o.body);
    pageStyle(o.orientation);
    document.body.classList.add('printing');
    window.print();
  };

  /* o: {title, subtitle, orientation, rows, columns:[{label, align:'right', text(row)}]} */
  P.table = function (o) {
    var head = h('tr', {}, o.columns.map(function (c) { return h('th', { class: c.align === 'right' ? 'r' : '', text: c.label }); }));
    var body = h('tbody');
    o.rows.forEach(function (r) {
      body.appendChild(h('tr', {}, o.columns.map(function (c) { return h('td', { class: c.align === 'right' ? 'r' : '', text: c.text(r) }); })));
    });
    P.page({
      title: o.title, subtitle: o.subtitle, orientation: o.orientation,
      body: h('table', { class: 'pr-table' }, [h('thead', {}, [head]), body])
    });
  };

  window.addEventListener('afterprint', function () {
    document.body.classList.remove('printing');
    var area = document.getElementById('print-area');
    if (area) area.innerHTML = '';
  });
})();
