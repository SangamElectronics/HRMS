/* Core: reusable table with search, filters, sort, paging, Excel export and print.
   Column: {key, label, type:'text|date|money|number|bool|active', render(row) -> text or Node,
            value(row) -> sort/export value, align:'right', noSearch, noExport, noPrint, sortable:false}
   Filter: {key, label, options:'auto' | [..] | fn, match(row, value), value (start value)} */
(function () {
  'use strict';
  var h = HR.h, U = HR.util;
  HR.table = {};

  HR.table.create = function (o) {
    var T = {}, rows = [], cols = o.columns, cache = new WeakMap(), filterEls = {}, loaded = false;
    var sort = o.defaultSort ? { key: o.defaultSort.key, dir: o.defaultSort.dir || 'asc' } : null;
    var state = { q: '', page: 1, pageSize: o.pageSize || HR.settings.get('core.rowsPerPage') || 25, status: 'active', filters: {} };

    function rawValue(c, r) { return c.value ? c.value(r) : r[c.key]; }

    /* Display text of a cell (also used for search, export and print). */
    function textOf(c, r) {
      if (c.render) { var x = c.render(r); return x && x.nodeType ? x.textContent : (x == null ? '' : String(x)); }
      var v = r[c.key];
      switch (c.type) {
        case 'date': return U.fmtDate(v);
        case 'money': return U.fmtMoney(v);
        case 'bool': return v ? 'Yes' : 'No';
        case 'active': return v === false ? 'Inactive' : 'Active';
        default: return v == null ? '' : String(v);
      }
    }
    function cellNode(c, r) {
      if (c.render) { var x = c.render(r); return x == null ? '' : x; }
      if (c.type === 'active') return HR.ui.badge(textOf(c, r), r.active === false ? 'off' : 'ok');
      return textOf(c, r);
    }
    function searchText(r) {
      var s = cache.get(r);
      if (s === undefined) {
        s = cols.filter(function (c) { return c.noSearch !== true; }).map(function (c) { return U.norm(textOf(c, r)); }).join(' | ') +
          ' ' + (o.searchFields || []).map(function (k) { return U.norm(r[k]); }).join(' ');
        cache.set(r, s);
      }
      return s;
    }

    /* ---- toolbar ---- */
    var root = h('div', { class: 'tbl-wrap' });
    var toolbar = h('div', { class: 'toolbar' });
    var search = h('input', {
      class: 'inp search', type: 'search', placeholder: 'Search…',
      onInput: U.debounce(function () { state.q = search.value; state.page = 1; draw(); }, 150)
    });
    toolbar.appendChild(search);

    (o.filters || []).forEach(function (f) {
      var sel = h('select', { class: 'inp sm', onChange: function () { state.filters[f.key] = sel.value; state.page = 1; draw(); } });
      filterEls[f.key] = sel;
      state.filters[f.key] = f.value || '';
      toolbar.appendChild(h('label', { class: 'tb-lbl' }, [f.label + ': ', sel]));
      if (typeof f.options === 'function') {
        Promise.resolve(f.options()).then(function (l) { f.resolved = HR.form.normOptions(l); fillFilters(); });
      } else if (Array.isArray(f.options)) f.resolved = HR.form.normOptions(f.options);
    });

    var statusSel = null;
    if (o.statusFilter !== false) {
      statusSel = h('select', { class: 'inp sm', onChange: function () { state.status = statusSel.value; state.page = 1; draw(); } }, [
        h('option', { value: 'active', text: 'Active' }), h('option', { value: 'inactive', text: 'Inactive' }), h('option', { value: 'all', text: 'All' })
      ]);
      toolbar.appendChild(h('label', { class: 'tb-lbl' }, ['Status: ', statusSel]));
    }

    toolbar.appendChild(h('span', { class: 'grow' }));
    (o.toolbarExtra || []).forEach(function (b) {
      toolbar.appendChild(h('button', { type: 'button', class: 'btn ' + (b.kind || ''), text: b.label, onClick: function () { b.onClick(T); } }));
    });
    toolbar.appendChild(h('button', { type: 'button', class: 'btn', text: 'Export Excel', onClick: function () { T.exportExcel(); } }));
    toolbar.appendChild(h('button', { type: 'button', class: 'btn', text: 'Print', onClick: function () { T.print(); } }));

    var scroller = h('div', { class: 'tbl-scroll' }), pager = h('div', { class: 'pager' });
    root.appendChild(toolbar); root.appendChild(scroller); root.appendChild(pager);

    function fillFilters() {
      (o.filters || []).forEach(function (f) {
        var sel = filterEls[f.key], cur = state.filters[f.key] || '', opts;
        if (f.options === 'auto') {
          var seen = {};
          rows.forEach(function (r) { var v = r[f.key]; if (v != null && v !== '') seen[v] = 1; });
          opts = Object.keys(seen).sort(U.collator.compare).map(function (x) { return { value: x, label: x }; });
        } else opts = f.resolved || [];
        sel.innerHTML = '';
        sel.appendChild(h('option', { value: '', text: 'All' }));
        opts.forEach(function (op) { sel.appendChild(h('option', { value: String(op.value), text: op.label })); });
        sel.value = cur;
      });
    }

    /* ---- data ---- */
    function visibleRows() {
      var words = U.norm(state.q).split(/\s+/).filter(Boolean);
      var list = rows.filter(function (r) {
        if (statusSel && state.status !== 'all' && r.active !== undefined) {
          if ((r.active !== false) !== (state.status === 'active')) return false;
        }
        for (var i = 0; i < (o.filters || []).length; i++) {
          var f = o.filters[i], val = state.filters[f.key];
          if (val === '' || val === undefined) continue;
          if (f.match) { if (!f.match(r, val)) return false; }
          else if (String(r[f.key] == null ? '' : r[f.key]) !== val) return false;
        }
        if (words.length) { var st = searchText(r); for (var j = 0; j < words.length; j++) if (st.indexOf(words[j]) < 0) return false; }
        return true;
      });
      if (sort) {
        var c = cols.filter(function (x) { return x.key === sort.key; })[0];
        if (c) {
          var dir = sort.dir === 'desc' ? -1 : 1;
          list.sort(function (a, b) {
            var x = rawValue(c, a), y = rawValue(c, b);
            var xe = x == null || x === '', ye = y == null || y === '';
            if (xe || ye) return xe && ye ? 0 : (xe ? 1 : -1);
            if (typeof x === 'number' && typeof y === 'number') return (x - y) * dir;
            return U.collator.compare(String(x), String(y)) * dir;
          });
        }
      }
      return list;
    }

    /* ---- drawing ---- */
    function draw() {
      var list = visibleRows(), total = list.length, ps = state.pageSize;
      var pages = ps ? Math.max(1, Math.ceil(total / ps)) : 1;
      if (state.page > pages) state.page = pages;
      var slice = ps ? list.slice((state.page - 1) * ps, state.page * ps) : list;
      T._filtered = list;

      var hr = h('tr');
      cols.forEach(function (c) {
        var arrow = sort && sort.key === c.key ? (sort.dir === 'asc' ? ' ▲' : ' ▼') : '';
        var th = h('th', { class: (c.align === 'right' ? 'r ' : '') + (c.sortable === false ? '' : 'sortable'), text: c.label + arrow });
        if (c.sortable !== false) th.addEventListener('click', function () {
          sort = sort && sort.key === c.key ? { key: c.key, dir: sort.dir === 'asc' ? 'desc' : 'asc' } : { key: c.key, dir: 'asc' };
          draw();
        });
        hr.appendChild(th);
      });
      if (o.actions && o.actions.length) hr.appendChild(h('th', { class: 'act-col', text: '' }));

      var tb = h('tbody');
      slice.forEach(function (r) {
        var tr = h('tr', { class: (o.rowClass ? o.rowClass(r) : '') + (r.active === false ? ' inactive' : '') });
        cols.forEach(function (c) { tr.appendChild(h('td', { class: c.align === 'right' ? 'r' : '' }, [cellNode(c, r)])); });
        if (o.actions && o.actions.length) {
          var td = h('td', { class: 'act-col' });
          o.actions.forEach(function (a) {
            if (a.show && !a.show(r)) return;
            td.appendChild(h('button', { type: 'button', class: 'btn sm ' + (a.kind || ''), text: a.label, onClick: function (e) { e.stopPropagation(); a.onClick(r, T); } }));
          });
          tr.appendChild(td);
        }
        if (o.onRowClick) { tr.className += ' clickable'; tr.addEventListener('click', function () { o.onRowClick(r, T); }); }
        tb.appendChild(tr);
      });
      var table = h('table', { class: 'dt' }, [h('thead', {}, [hr]), tb]);
      scroller.innerHTML = '';
      scroller.appendChild(table);
      if (!slice.length) scroller.appendChild(h('div', { class: 'empty', text: !loaded ? 'Loading…' : (rows.length ? 'No records match your search or filters.' : (o.emptyText || 'No records yet.')) }));

      pager.innerHTML = '';
      var from = total ? (ps ? (state.page - 1) * ps + 1 : 1) : 0, to = ps ? Math.min(total, state.page * ps) : total;
      pager.appendChild(h('span', { class: 'muted', text: 'Showing ' + from + '–' + to + ' of ' + total + (total !== rows.length ? ' (total ' + rows.length + ')' : '') }));
      pager.appendChild(h('span', { class: 'grow' }));
      var sz = h('select', { class: 'inp sm', onChange: function () { state.pageSize = +sz.value; state.page = 1; draw(); } },
        [10, 25, 50, 100, 0].map(function (n) { return h('option', { value: n, text: n ? n + ' per page' : 'All rows', selected: n === ps }); }));
      pager.appendChild(sz);
      if (pages > 1) {
        pager.appendChild(h('button', { type: 'button', class: 'btn sm', text: 'Previous', disabled: state.page <= 1, onClick: function () { state.page--; draw(); } }));
        pager.appendChild(h('span', { text: 'Page ' + state.page + ' of ' + pages }));
        pager.appendChild(h('button', { type: 'button', class: 'btn sm', text: 'Next', disabled: state.page >= pages, onClick: function () { state.page++; draw(); } }));
      }
    }

    /* ---- public API ---- */
    T.el = root;
    T.getRows = function () { return rows; };
    T.getFiltered = function () { return T._filtered || []; };
    T.draw = draw;
    T.setRows = function (list) { rows = list || []; cache = new WeakMap(); loaded = true; fillFilters(); draw(); };
    T.reload = function () {
      if (!o.load) return Promise.resolve();
      return Promise.resolve(o.load()).then(function (list) { T.setRows(list); });
    };

    function exportCols() {
      return cols.filter(function (c) { return !c.noExport; }).map(function (c) {
        return {
          label: c.label, type: c.type,
          value: function (r) {
            if (c.type === 'money' || c.type === 'number') { var v = rawValue(c, r); return typeof v === 'number' ? v : textOf(c, r); }
            return textOf(c, r);
          }
        };
      });
    }
    T.exportExcel = function () {
      HR.excel.export({ filename: o.exportName || o.title || 'export', sheetName: o.title || 'Sheet1', columns: exportCols(), rows: T.getFiltered() });
    };
    T.print = function () {
      var pc = cols.filter(function (c) { return !c.noPrint; });
      HR.print.table({
        title: o.title || 'List', subtitle: T.getFiltered().length + ' records',
        columns: pc.map(function (c) { return { label: c.label, align: c.align || (c.type === 'money' || c.type === 'number' ? 'right' : ''), text: function (r) { return textOf(c, r); } }; }),
        rows: T.getFiltered(), orientation: o.printOrientation || (pc.length > 6 ? 'landscape' : 'portrait')
      });
    };

    if (o.container) o.container.appendChild(root);
    if (o.rows) T.setRows(o.rows); else draw();
    if (o.load) T.reload().catch(function (e) { HR.ui.toast('Could not load data: ' + e.message, 'err'); });
    return T;
  };
})();
