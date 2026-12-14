/* Phase 15: notices in English, Hindi and Gujarati. */
(function () {
  'use strict';
  var U = HR.util, h = HR.h;
  var LANGS = [['En', 'en', 'English', 'Notice', 'Date'], ['Hi', 'hi', 'Hindi', 'सूचना', 'दिनांक'], ['Gu', 'gu', 'Gujarati', 'સૂચના', 'તારીખ']];

  function print(n) {
    var buttons = LANGS.filter(function (l) { return n['body' + l[0]]; }).map(function (l) {
      return { id: l[1], label: l[2], onClick: function () {
        d.close();
        HR.print.page({ title: l[3], subtitle: l[4] + ': ' + U.fmtDate(n.date), orientation: 'portrait', body: h('div', { lang: l[1] }, [
          h('h3', { text: n['title' + l[0]] || n.titleEn }),
          h('p', { text: n['body' + l[0]], style: { whiteSpace: 'pre-wrap', lineHeight: '1.7' } })
        ]) });
      } };
    });
    var d = HR.ui.dialog({ title: 'Print notice', body: h('p', { text: 'Choose a language.' }), buttons: buttons });
  }

  var fields = [{ key: 'date', label: 'Notice date', type: 'date', required: true }, { key: 'validUntil', label: 'Valid until', type: 'date' }];
  LANGS.forEach(function (l, i) {
    fields.push({ key: 'title' + l[0], label: 'Title (' + l[2] + ')', type: 'text', required: i === 0, span: 2 },
      { key: 'body' + l[0], label: 'Text (' + l[2] + ')', type: 'textarea', required: i === 0, span: 2 });
  });

  HR.registerModule({
    id: 'notices', name: 'Notices', menuGroup: 'Notices', order: 930,
    stores: [{ name: 'notices' }],
    menu: [{ screen: 'list', label: 'Notices', icon: '📢' }],
    screens: { list: HR.crud.screen({
      store: 'notices', title: 'Notices', singular: 'notice', fields: fields, importable: false, exportName: 'notices',
      labelOf: function (r) { return 'Notice ' + r.titleEn; }, defaultSort: { key: 'date', dir: 'desc' }, searchFields: ['titleEn', 'titleHi', 'titleGu'],
      columns: [{ key: 'date', label: 'Date', type: 'date' }, { key: 'titleEn', label: 'Title' }, { key: 'validUntil', label: 'Valid until', type: 'date' }],
      rowActions: [{ label: 'Print', onClick: print }]
    }) }
  });
})();
