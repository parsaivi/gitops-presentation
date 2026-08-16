/* =============================================================================
   wires.js — سیم‌کشی شماتیک بین جعبه‌های شبیه‌ساز
   -----------------------------------------------------------------------------
   مسیرها از روی هندسهٔ واقعیِ عناصر اندازه‌گیری و رسم می‌شوند، نه با مختصات ثابت.
   بنابراین با هر تغییر چیدمان یا اندازهٔ پنجره، خودشان را اصلاح می‌کنند.
   جهت هر سیم معنا دارد: آرگو از مخزن «می‌خواند»، پایپلاین به کلاستر دست نمی‌زند.
   ========================================================================== */
window.Wires = (function () {
  'use strict';

  var NS = 'http://www.w3.org/2000/svg';
  var rig = document.getElementById('rig');
  var svg = document.getElementById('wires');
  if (!rig || !svg) return { flow: function () {}, redraw: function () {} };

  /* هر سیم: از کدام لبهٔ کدام جعبه، به کدام لبهٔ کدام جعبه، با چه برچسبی */
  var LINKS = [
    /* جعبهٔ git بلند است، پس سیم push از بالای لبهٔ راستش می‌رود تا موازی بماند */
    { id: 'push',  from: ['git', 'right', 0.22], to: ['ci', 'left', 0.5],  label: 'push' },
    { id: 'image', from: ['ci', 'right', 0.5],   to: ['reg', 'left', 0.5], label: 'image' },
    { id: 'pull',  from: ['argo', 'top', 0.5],   to: ['git', 'bottom', 0.5],
      label: 'pull', dashed: true },
    { id: 'apply', from: ['argo', 'bottom', 0.5], to: ['cluster', 'top', 0.5], label: 'apply' },
    { id: 'kubelet', from: ['reg', 'bottom', 0.5], to: ['cluster', 'top', 0.82],
      label: 'image pull', dashed: true }
  ];

  var paths = {};

  function anchor(name, side, offset) {
    var node = rig.querySelector('[data-node="' + name + '"]');
    if (!node) return null;
    var r = node.getBoundingClientRect();
    var o = rig.getBoundingClientRect();
    var x = r.left - o.left, y = r.top - o.top, w = r.width, h = r.height;
    var t = offset == null ? 0.5 : offset;
    switch (side) {
      case 'left':   return { x: x,       y: y + h * t, dir: 'x-' };
      case 'right':  return { x: x + w,   y: y + h * t, dir: 'x+' };
      case 'top':    return { x: x + w * t, y: y,       dir: 'y-' };
      default:       return { x: x + w * t, y: y + h,   dir: 'y+' };
    }
  }

  /* مسیر متعامد با گوشه‌های نرم — زبان نقشهٔ فنی، نه منحنی تزئینی */
  function route(a, b) {
    var R = 8, d;
    var horizontal = a.dir === 'x+' || a.dir === 'x-';

    if (horizontal && Math.abs(a.y - b.y) < 3) {
      return 'M' + a.x + ' ' + a.y + ' L' + b.x + ' ' + b.y;
    }
    if (!horizontal && Math.abs(a.x - b.x) < 3) {
      return 'M' + a.x + ' ' + a.y + ' L' + b.x + ' ' + b.y;
    }

    if (horizontal) {
      var mx = (a.x + b.x) / 2;
      var sy = b.y > a.y ? 1 : -1;
      var sx = b.x > a.x ? 1 : -1;
      d = 'M' + a.x + ' ' + a.y +
          ' L' + (mx - R * sx) + ' ' + a.y +
          ' Q' + mx + ' ' + a.y + ' ' + mx + ' ' + (a.y + R * sy) +
          ' L' + mx + ' ' + (b.y - R * sy) +
          ' Q' + mx + ' ' + b.y + ' ' + (mx + R * sx) + ' ' + b.y +
          ' L' + b.x + ' ' + b.y;
    } else {
      var my = (a.y + b.y) / 2;
      var tx = b.x > a.x ? 1 : -1;
      var ty = b.y > a.y ? 1 : -1;
      d = 'M' + a.x + ' ' + a.y +
          ' L' + a.x + ' ' + (my - R * ty) +
          ' Q' + a.x + ' ' + my + ' ' + (a.x + R * tx) + ' ' + my +
          ' L' + (b.x - R * tx) + ' ' + my +
          ' Q' + b.x + ' ' + my + ' ' + b.x + ' ' + (my + R * ty) +
          ' L' + b.x + ' ' + b.y;
    }
    return d;
  }

  function arrowAt(b) {
    var s = 4.5, p;
    if (b.dir === 'x-')      p = [b.x, b.y, b.x - s * 1.6, b.y - s, b.x - s * 1.6, b.y + s];
    else if (b.dir === 'x+') p = [b.x, b.y, b.x + s * 1.6, b.y - s, b.x + s * 1.6, b.y + s];
    else if (b.dir === 'y-') p = [b.x, b.y, b.x - s, b.y - s * 1.6, b.x + s, b.y - s * 1.6];
    else                     p = [b.x, b.y, b.x - s, b.y + s * 1.6, b.x + s, b.y + s * 1.6];
    return p.reduce(function (acc, v, i) {
      return acc + (i % 2 ? ',' + v.toFixed(1) + ' ' : v.toFixed(1));
    }, '').trim();
  }

  function redraw() {
    if (!rig.offsetParent && rig.offsetHeight === 0) return;
    if (getComputedStyle(svg).display === 'none') return;

    var box = rig.getBoundingClientRect();
    svg.setAttribute('viewBox', '0 0 ' + box.width + ' ' + box.height);
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    paths = {};

    LINKS.forEach(function (link) {
      var a = anchor(link.from[0], link.from[1], link.offset);
      var b = anchor(link.to[0], link.to[1], link.offset);
      if (!a || !b) return;

      var d = route(a, b);

      var base = document.createElementNS(NS, 'path');
      base.setAttribute('d', d);
      if (link.dashed) base.setAttribute('class', 'wire-hit');
      svg.appendChild(base);

      var head = document.createElementNS(NS, 'polygon');
      head.setAttribute('points', arrowAt(b));
      head.setAttribute('class', 'arrowhead');
      svg.appendChild(head);

      /* مسیر روشن‌شونده هنگام عبور داده */
      var pulse = document.createElementNS(NS, 'path');
      pulse.setAttribute('d', d);
      pulse.setAttribute('class', 'pulse');
      svg.appendChild(pulse);
      paths[link.id] = pulse;

      if (link.label) {
        var mid = base.getPointAtLength(base.getTotalLength() / 2);
        var t = document.createElementNS(NS, 'text');
        t.setAttribute('x', mid.x);
        t.setAttribute('y', mid.y - 6);
        t.textContent = link.label;
        svg.appendChild(t);
      }
    });
  }

  /** یک بستهٔ داده را روی سیم مشخص حرکت می‌دهد */
  function flow(id) {
    var p = paths[id];
    if (!p) return;
    p.classList.remove('run');
    void p.getBoundingClientRect();
    p.classList.add('run');
  }

  var raf;
  function schedule() {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(redraw);
  }

  if ('ResizeObserver' in window) new ResizeObserver(schedule).observe(rig);
  window.addEventListener('resize', schedule);
  document.fonts && document.fonts.ready.then(schedule);
  setTimeout(redraw, 60);

  return { flow: flow, redraw: schedule };
})();
