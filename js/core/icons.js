/* Core: icons. HR.icon('users') returns an inline SVG from the bundled Lucide library (lib/lucide.min.js).
   Works offline. If the library file is missing, a blank span keeps the layout intact. */
(function () {
  'use strict';
  var NS = 'http://www.w3.org/2000/svg';

  function pascal(name) {
    return String(name || '').split('-').map(function (p) { return p.charAt(0).toUpperCase() + p.slice(1); }).join('');
  }

  /* name: Lucide icon name in kebab-case, e.g. 'calendar-check'. o: {size, stroke, class} */
  HR.icon = function (name, o) {
    o = o || {};
    var size = o.size || 18, lib = window.lucide && window.lucide.icons, node = lib && lib[pascal(name)];
    var svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'lc' + (o.class ? ' ' + o.class : ''));
    svg.setAttribute('width', size); svg.setAttribute('height', size);
    svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor'); svg.setAttribute('stroke-width', o.stroke || 1.75);
    svg.setAttribute('stroke-linecap', 'round'); svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('focusable', 'false');
    if (!node) return svg;
    node.forEach(function (part) {
      var el = document.createElementNS(NS, part[0]);
      Object.keys(part[1]).forEach(function (k) { el.setAttribute(k, part[1][k]); });
      svg.appendChild(el);
    });
    return svg;
  };
})();
