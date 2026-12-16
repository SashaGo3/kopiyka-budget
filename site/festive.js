(function () {
  var NS = 'http://www.w3.org/2000/svg';
  var root = document.documentElement;
  var still = window.matchMedia('(prefers-reduced-motion: reduce)');

  function el(name, attrs, parent) {
    var node = document.createElementNS(NS, name);
    for (var k in attrs) node.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(node);
    return node;
  }

  function svg(cls, viewBox) {
    var s = el('svg', { class: 'festive ' + cls, 'aria-hidden': 'true', focusable: 'false' });
    if (viewBox) s.setAttribute('viewBox', viewBox);
    return s;
  }

  var BULB_GAP = 34, SWAG = 6, WIRE_TOP = 4, SAG = 9, PAD = 16;

  function garland(host) {
    var s = svg('festive-garland');
    host.appendChild(s);
    function draw() {
      var w = host.clientWidth;
      if (!w) return;
      while (s.firstChild) s.removeChild(s.firstChild);
      s.setAttribute('viewBox', '0 0 ' + w + ' 38');
      var count = Math.max(2, Math.round((w - 2 * PAD) / BULB_GAP) + 1);
      var step = (w - 2 * PAD) / (count - 1);
      var span = step * (SWAG - 1);
      var y = function (x) { return WIRE_TOP + SAG * Math.sin(Math.PI * (((x - PAD) % span) / span)); };
      var d = 'M' + PAD + ' ' + WIRE_TOP;
      for (var x = PAD + 2; x <= w - PAD; x += 2) d += ' L' + x.toFixed(1) + ' ' + y(x).toFixed(2);
      el('path', { d: d, class: 'festive-wire' }, s);
      for (var i = 0; i < count; i++) {
        var bx = PAD + i * step, by = i === count - 1 ? WIRE_TOP : y(bx);
        var g = el('g', { transform: 'translate(' + bx.toFixed(1) + ' ' + by.toFixed(2) + ')', class: 'festive-bulb festive-c' + (i % 4) }, s);
        var halo = el('g', { class: 'festive-halo', style: 'animation-delay:' + (-(i % 4) * 0.6) + 's' }, g);
        el('circle', { cx: 0, cy: 10, r: 14, opacity: 0.12 }, halo);
        el('circle', { cx: 0, cy: 10, r: 10, opacity: 0.2 }, halo);
        el('ellipse', { cx: 0, cy: 10, rx: 7, ry: 8, opacity: 0.35 }, halo);
        el('rect', { x: -2.5, y: 0, width: 5, height: 4, rx: 1, class: 'festive-cap' }, g);
        el('rect', { x: -5, y: 4, width: 10, height: 13, rx: 5 }, g);
        el('rect', { x: -3, y: 7, width: 6, height: 9, rx: 3, class: 'festive-core' }, g);
        el('rect', { x: -3, y: 6, width: 3, height: 4, rx: 1.5, class: 'festive-shine' }, g);
      }
    }
    draw();
    if (window.ResizeObserver) new ResizeObserver(draw).observe(host);
    else window.addEventListener('resize', draw);
  }

  var TIERS = [{ w: 44, h: 28 }, { w: 62, h: 32 }, { w: 80, h: 36 }];
  var BAUBLES = [{ x: 34, y: 30 }, { x: 46, y: 50 }, { x: 28, y: 64 }, { x: 52, y: 74 }, { x: 20, y: 76 }, { x: 38, y: 74 }];

  function star(cx, cy, r) {
    var p = [];
    for (var i = 0; i < 10; i++) {
      var a = -Math.PI / 2 + (i * Math.PI) / 5, rr = i % 2 ? r * 0.45 : r;
      p.push((cx + rr * Math.cos(a)).toFixed(2) + ',' + (cy + rr * Math.sin(a)).toFixed(2));
    }
    return p.join(' ');
  }

  function tree() {
    var s = svg('festive-tree', '0 0 80 100');
    var top = 16;
    TIERS.forEach(function (t, i) {
      if (i) top -= 12;
      el('polygon', { points: [40, top, 40 + t.w / 2, top + t.h, 40 - t.w / 2, top + t.h].join(' '), class: 'festive-pine' }, s);
      top += t.h;
    });
    el('rect', { x: 33, y: top, width: 14, height: 12, rx: 3, class: 'festive-trunk' }, s);
    BAUBLES.forEach(function (b, i) {
      el('circle', { cx: b.x + 4, cy: b.y + 4, r: 4, class: 'festive-glow festive-bauble-' + (i % 4), style: 'animation-delay:' + (-(i / BAUBLES.length) * 2.4) + 's' }, s);
    });
    el('polygon', { points: star(40, 10, 10), class: 'festive-glow festive-star' }, s);
    return s;
  }

  function santa() {
    var s = svg('festive-santa', '0 0 100 160');
    var clip = el('clipPath', { id: 'festive-canopy' }, el('defs', {}, s));
    var dome = 'M10 42 Q10 4 50 4 Q90 4 90 42 Q83.3 36 76.7 42 Q70 36 63.3 42 Q56.7 36 50 42 Q43.3 36 36.7 42 Q30 36 23.3 42 Q16.7 36 10 42Z';
    el('path', { d: dome }, clip);
    [[10, 42, 42, 94], [36.7, 42, 42, 94], [63.3, 42, 58, 94], [90, 42, 58, 94]].forEach(function (l) {
      el('line', { x1: l[0], y1: l[1], x2: l[2], y2: l[3], class: 'festive-line' }, s);
    });
    el('path', { d: dome, class: 'festive-santa-canopy' }, s);
    var gores = el('g', { 'clip-path': 'url(#festive-canopy)', class: 'festive-santa-gore' }, s);
    el('polygon', { points: '50,0 20,46 30,46' }, gores);
    el('polygon', { points: '50,0 45,46 55,46' }, gores);
    el('polygon', { points: '50,0 70,46 80,46' }, gores);
    el('path', { d: 'M38 108 L41 94', class: 'festive-santa-arm' }, s);
    el('path', { d: 'M62 108 L59 94', class: 'festive-santa-arm' }, s);
    el('circle', { cx: 41.5, cy: 93, r: 3.6, class: 'festive-santa-dark' }, s);
    el('circle', { cx: 58.5, cy: 93, r: 3.6, class: 'festive-santa-dark' }, s);
    el('rect', { x: 40, y: 128, width: 8, height: 14, class: 'festive-santa-suit' }, s);
    el('rect', { x: 52, y: 128, width: 8, height: 14, class: 'festive-santa-suit' }, s);
    el('rect', { x: 37, y: 140, width: 12, height: 7, rx: 3.5, class: 'festive-santa-dark' }, s);
    el('rect', { x: 51, y: 140, width: 12, height: 7, rx: 3.5, class: 'festive-santa-dark' }, s);
    el('rect', { x: 35, y: 103, width: 30, height: 30, rx: 13, class: 'festive-santa-suit' }, s);
    el('rect', { x: 35, y: 120, width: 30, height: 5, class: 'festive-santa-dark' }, s);
    el('rect', { x: 46.5, y: 119, width: 7, height: 7, rx: 1.5, class: 'festive-santa-buckle' }, s);
    el('path', { d: 'M39 94 Q39 117 50 119 Q61 117 61 94 Q56 101 50 100 Q44 101 39 94Z', class: 'festive-santa-fur' }, s);
    el('circle', { cx: 50, cy: 92, r: 10, class: 'festive-santa-skin' }, s);
    el('path', { d: 'M40 95 Q40 108 50 109 Q60 108 60 95 Q55 100 50 99 Q45 100 40 95Z', class: 'festive-santa-fur' }, s);
    el('circle', { cx: 44, cy: 94, r: 2.2, class: 'festive-santa-cheek' }, s);
    el('circle', { cx: 56, cy: 94, r: 2.2, class: 'festive-santa-cheek' }, s);
    el('circle', { cx: 46.5, cy: 90.5, r: 1.3, class: 'festive-santa-dark' }, s);
    el('circle', { cx: 53.5, cy: 90.5, r: 1.3, class: 'festive-santa-dark' }, s);
    el('path', { d: 'M44 97 Q47 95 50 97 Q53 95 56 97 Q53 100 50 98.5 Q47 100 44 97Z', class: 'festive-santa-fur' }, s);
    el('path', { d: 'M39 84 Q42 70 55 68 Q66 68 72 76 Q64 74 61 84Z', class: 'festive-santa-suit' }, s);
    el('rect', { x: 37, y: 81, width: 26, height: 6, rx: 3, class: 'festive-santa-fur' }, s);
    el('circle', { cx: 72, cy: 77, r: 4, class: 'festive-santa-fur' }, s);
    return s;
  }

  function fall(figure) {
    var y = 0, tilt = 0, last = window.scrollY, ticking = false;
    function frame() {
      ticking = false;
      if (root.getAttribute('data-theme') !== 'santa' || still.matches) return;
      var max = document.documentElement.scrollHeight - window.innerHeight;
      var p = max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
      var bar = document.querySelector('.site-header');
      var start = (bar ? bar.getBoundingClientRect().bottom : 0) + 12;
      var room = window.innerHeight - figure.getBoundingClientRect().height - 24;
      var targetY = start + p * Math.max(0, room - start);
      var speed = window.scrollY - last;
      last = window.scrollY;
      var targetTilt = Math.max(-14, Math.min(14, -speed * 0.35)) + 5 * Math.sin(window.scrollY / 160);
      y += (targetY - y) * 0.18;
      tilt += (targetTilt - tilt) * 0.12;
      figure.style.transform = 'translate3d(0,' + y.toFixed(1) + 'px,0) rotate(' + tilt.toFixed(2) + 'deg)';
      if (Math.abs(targetY - y) > 0.3 || Math.abs(targetTilt - tilt) > 0.05) request();
    }
    function request() {
      if (!ticking) { ticking = true; requestAnimationFrame(frame); }
    }
    window.addEventListener('scroll', request, { passive: true });
    window.addEventListener('resize', request);
    new MutationObserver(request).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
    y = 0;
    request();
  }

  var header = document.querySelector('.site-header');
  if (header) {
    var lights = document.createElement('div');
    lights.className = 'festive festive-lights';
    lights.setAttribute('aria-hidden', 'true');
    header.parentNode.insertBefore(lights, header.nextSibling);
    garland(lights);
  }

  var footer = document.querySelector('.site-footer');
  if (footer) {
    var stand = document.createElement('div');
    stand.className = 'festive festive-stand';
    stand.setAttribute('aria-hidden', 'true');
    stand.appendChild(tree());
    footer.parentNode.insertBefore(stand, footer);
  }

  var lines = document.querySelectorAll('[data-santa]');
  function words() {
    var on = root.getAttribute('data-theme') === 'santa';
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      if (!line.hasAttribute('data-usual')) line.setAttribute('data-usual', line.textContent);
      line.textContent = line.getAttribute(on ? 'data-santa' : 'data-usual');
    }
  }
  var shots = document.querySelectorAll('img[data-santa-src]');
  function pictures() {
    var on = root.getAttribute('data-theme') === 'santa';
    for (var i = 0; i < shots.length; i++) {
      var img = shots[i];
      if (!img.hasAttribute('data-usual-src')) img.setAttribute('data-usual-src', img.getAttribute('src'));
      var want = img.getAttribute(on ? 'data-santa-src' : 'data-usual-src');
      if (img.getAttribute('src') !== want) img.setAttribute('src', want);
    }
  }
  function seasonal() {
    pictures();
    words();
  }
  seasonal();
  new MutationObserver(seasonal).observe(root, { attributes: true, attributeFilter: ['data-theme'] });

  var sky = document.createElement('div');
  sky.className = 'festive festive-sky';
  sky.setAttribute('aria-hidden', 'true');
  sky.appendChild(santa());
  document.body.appendChild(sky);
  fall(sky);
})();
