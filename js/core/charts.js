/* Core: small dependency-free charts (work offline, follow the light and dark theme through CSS variables).
   HR.charts.muster(segments)  one proportional bar, e.g. today's attendance
   HR.charts.donut(segments, {size, centerValue, centerLabel})
   HR.charts.hbars(items, {max, unit})  horizontal bars, e.g. department headcount
   HR.charts.trend(points, {height, suffix})  line + area, points [{label, value}]
   segment: {label, value, tone} where tone is one of ok, late, leave, bad, off, review, a, b, c, d */
(function () {
  'use strict';
  var h = HR.h, NS = 'http://www.w3.org/2000/svg', C = HR.charts = {};

  function svgEl(tag, attrs) {
    var e = document.createElementNS(NS, tag);
    Object.keys(attrs || {}).forEach(function (k) { e.setAttribute(k, attrs[k]); });
    return e;
  }
  function sum(list) { return list.reduce(function (t, s) { return t + (Number(s.value) || 0); }, 0); }
  function legend(list, total) {
    return h('ul', { class: 'legend' }, list.map(function (s) {
      var pct = total ? Math.round(100 * s.value / total) : 0;
      return h('li', {}, [
        h('span', { class: 'dot tone-' + s.tone }), h('span', { class: 'legend-label', text: s.label }),
        h('span', { class: 'legend-val', text: String(s.value) }), h('span', { class: 'legend-pct', text: pct + '%' })
      ]);
    }));
  }

  C.muster = function (segments, o) {
    o = o || {};
    var total = o.total || sum(segments), box = h('div', { class: 'muster' });
    var bar = h('div', { class: 'muster-bar', role: 'img',
      'aria-label': segments.map(function (s) { return s.label + ' ' + s.value; }).join(', ') });
    segments.forEach(function (s) {
      if (!(s.value > 0)) return;
      bar.appendChild(h('span', { class: 'seg tone-' + s.tone, style: { flexGrow: String(s.value) }, title: s.label + ': ' + s.value }));
    });
    if (!total) bar.appendChild(h('span', { class: 'seg tone-off', style: { flexGrow: '1' } }));
    box.appendChild(bar);
    box.appendChild(legend(segments.filter(function (s) { return s.value > 0; }), total));
    return box;
  };

  C.donut = function (segments, o) {
    o = o || {};
    var size = o.size || 168, r = size / 2 - 14, circ = 2 * Math.PI * r, total = sum(segments), off = 0;
    var svg = svgEl('svg', { viewBox: '0 0 ' + size + ' ' + size, width: size, height: size, role: 'img', class: 'donut' });
    svg.appendChild(svgEl('circle', { cx: size / 2, cy: size / 2, r: r, class: 'donut-track', fill: 'none', 'stroke-width': 18 }));
    segments.forEach(function (s) {
      if (!(s.value > 0) || !total) return;
      var len = circ * s.value / total;
      var c = svgEl('circle', { cx: size / 2, cy: size / 2, r: r, fill: 'none', 'stroke-width': 18, class: 'donut-seg tone-' + s.tone,
        'stroke-dasharray': Math.max(0, len - 2) + ' ' + (circ - Math.max(0, len - 2)), 'stroke-dashoffset': -off,
        transform: 'rotate(-90 ' + size / 2 + ' ' + size / 2 + ')' });
      var t = svgEl('title'); t.textContent = s.label + ': ' + s.value; c.appendChild(t);
      svg.appendChild(c); off += len;
    });
    var t1 = svgEl('text', { x: size / 2, y: size / 2 + 2, 'text-anchor': 'middle', class: 'donut-num' });
    t1.textContent = o.centerValue != null ? o.centerValue : String(total);
    var t2 = svgEl('text', { x: size / 2, y: size / 2 + 20, 'text-anchor': 'middle', class: 'donut-cap' });
    t2.textContent = o.centerLabel || '';
    svg.appendChild(t1); svg.appendChild(t2);
    return h('div', { class: 'donut-wrap' }, [svg, legend(segments, total)]);
  };

  C.hbars = function (items, o) {
    o = o || {};
    var max = o.max || items.reduce(function (m, i) { return Math.max(m, i.value); }, 0) || 1;
    return h('div', { class: 'hbars' }, items.map(function (i) {
      return h('div', { class: 'hbar' }, [
        h('span', { class: 'hbar-label', text: i.label, title: i.label }),
        h('span', { class: 'hbar-track' }, [h('span', { class: 'hbar-fill', style: { width: Math.max(2, Math.round(100 * i.value / max)) + '%' } })]),
        h('span', { class: 'hbar-val', text: String(i.value) + (o.unit || '') })
      ]);
    }));
  };

  C.trend = function (points, o) {
    o = o || {};
    var W = 640, H = o.height || 190, pl = 36, pr = 24, pt = 12, pb = 26, n = points.length;
    var svg = svgEl('svg', { viewBox: '0 0 ' + W + ' ' + H, class: 'trend', role: 'img', preserveAspectRatio: 'none' });
    if (!n) return h('div', { class: 'trend-wrap' }, [svg]);
    var vals = points.map(function (p) { return Number(p.value) || 0; });
    var top = Math.max(100, Math.ceil(Math.max.apply(null, vals) / 10) * 10), bottom = Math.max(0, Math.floor((Math.min.apply(null, vals) - 5) / 10) * 10);
    if (top - bottom < 20) bottom = Math.max(0, top - 20);
    function x(i) { return pl + (n === 1 ? (W - pl - pr) / 2 : i * (W - pl - pr) / (n - 1)); }
    function y(v) { return pt + (H - pt - pb) * (1 - (v - bottom) / (top - bottom)); }
    [bottom, (bottom + top) / 2, top].forEach(function (g) {
      svg.appendChild(svgEl('line', { x1: pl, x2: W - pr, y1: y(g), y2: y(g), class: 'grid' }));
      var t = svgEl('text', { x: pl - 6, y: y(g) + 4, 'text-anchor': 'end', class: 'axis' }); t.textContent = Math.round(g) + (o.suffix || ''); svg.appendChild(t);
    });
    var line = vals.map(function (v, i) { return (i ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(v).toFixed(1); }).join(' ');
    svg.appendChild(svgEl('path', { d: line + ' L' + x(n - 1).toFixed(1) + ' ' + (H - pb) + ' L' + x(0).toFixed(1) + ' ' + (H - pb) + ' Z', class: 'area' }));
    svg.appendChild(svgEl('path', { d: line, class: 'line', fill: 'none' }));
    var every = Math.ceil(n / 7);
    points.forEach(function (p, i) {
      var c = svgEl('circle', { cx: x(i), cy: y(vals[i]), r: 3.5, class: 'pt' });
      var t = svgEl('title'); t.textContent = p.label + ': ' + vals[i] + (o.suffix || ''); c.appendChild(t); svg.appendChild(c);
      if (i % every === 0 || i === n - 1) {
        var l = svgEl('text', { x: x(i), y: H - 8, 'text-anchor': 'middle', class: 'axis' }); l.textContent = p.label; svg.appendChild(l);
      }
    });
    return h('div', { class: 'trend-wrap' }, [svg]);
  };
})();
