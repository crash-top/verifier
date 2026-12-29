/* The drawn parts of a certificate: the landscape of rounds, the seal and the QR code. The
   landscape is the replay itself. Each ridge is one round of the chain, climbing to its result
   and dropping where it crashed; the round being checked stands in front. None of this is a
   check; verify.js does the checking. */
(function (root) {
  'use strict';

  var TAU = Math.PI * 2;
  var NS = 'http://www.w3.org/2000/svg';
  var RIDGES = 50;
  var RISE = 1300;

  function node(name, attributes) {
    var made = document.createElementNS(NS, name);
    Object.keys(attributes).forEach(function (key) { made.setAttribute(key, attributes[key]); });
    return made;
  }

  /* Results run from 1x to thousands, so length and height follow the logarithm. */
  function reach(result, most) {
    return Math.pow(Math.log(Math.max(1, result)) / Math.log(most), 0.56);
  }

  function paint(ctx, width, height, results, state, grown) {
    ctx.clearRect(0, 0, width, height);
    var small = width < 640;
    var most = Math.max(30, Math.max.apply(null, results.concat([1])));
    var step = Math.min(small ? 118 : 196, height - 40) / RIDGES;
    var front = height - 26;
    var peak = front - step * RIDGES - 8;
    var left = small ? 20 : 56;
    var span = width - left * 2;

    for (var i = RIDGES - 1; i >= 0; i--) {
      var deep = i / (RIDGES - 1);
      var base = front - i * step;
      var from = left + i * (small ? 0.5 : 1.6);
      var to = left + span - i * (small ? 0.5 : 1.6);
      var result = results[i];
      var part = result == null ? 0 : reach(result, most);
      /* The front ridge rises last. */
      var time = Math.min(1, Math.max(0, grown * 1.7 - (1 - deep) * 0.7));
      part *= 1 - Math.pow(1 - time, 3);
      var end = from + (to - from) * part;
      var top = part * peak * (1 - deep * 0.35);

      ctx.beginPath();
      ctx.moveTo(from, base);
      if (part > 0) {
        for (var s = 1; s <= 60; s++) {
          var at = s / 60;
          ctx.lineTo(from + (end - from) * at, base - top * (Math.exp(3.1 * at) - 1) / (Math.exp(3.1) - 1));
        }
        ctx.lineTo(end, base);
      }
      ctx.lineTo(to, base);

      ctx.save();
      ctx.lineTo(to, base + step + 1);
      ctx.lineTo(from, base + step + 1);
      ctx.closePath();
      ctx.fillStyle = '#161718';
      ctx.fill();
      ctx.restore();

      ctx.beginPath();
      ctx.moveTo(from, base);
      if (part > 0) {
        for (var p = 1; p <= 60; p++) {
          var along = p / 60;
          ctx.lineTo(from + (end - from) * along, base - top * (Math.exp(3.1 * along) - 1) / (Math.exp(3.1) - 1));
        }
        ctx.lineTo(end, base);
      }
      ctx.lineTo(to, base);
      ctx.lineJoin = 'round';
      if (i === 0 && state === 'ok') {
        var heat = ctx.createLinearGradient(from, 0, Math.max(end, from + 1), 0);
        heat.addColorStop(0, '#8a3d00');
        heat.addColorStop(0.6, '#ff7700');
        heat.addColorStop(1, '#ffb15c');
        ctx.strokeStyle = heat;
        ctx.lineWidth = small ? 2.4 : 3.2;
      } else if (i === 0 && state === 'bad') {
        ctx.strokeStyle = '#ff6b5c';
        ctx.lineWidth = small ? 2.4 : 3.2;
        ctx.setLineDash([10, 8]);
      } else {
        /* The climb is bright and the floor after a crash falls away, so the rounds stand out. */
        var light = 0.72 - deep * 0.55;
        var fade = ctx.createLinearGradient(from, 0, to, 0);
        var turn = Math.min(0.96, Math.max(0.02, (end - from) / (to - from)));
        fade.addColorStop(0, 'rgba(236, 234, 228, ' + (light * 0.45).toFixed(3) + ')');
        if (part > 0) fade.addColorStop(turn, 'rgba(236, 234, 228, ' + light.toFixed(3) + ')');
        fade.addColorStop(part > 0 ? Math.min(0.98, turn + 0.012) : 0.4, 'rgba(236, 234, 228, ' + (light * 0.3).toFixed(3) + ')');
        fade.addColorStop(1, 'rgba(236, 234, 228, 0.03)');
        ctx.strokeStyle = fade;
        ctx.lineWidth = 1.1;
      }
      ctx.stroke();
      ctx.setLineDash([]);

      if (i === 0 && part > 0 && state === 'ok') {
        ctx.beginPath();
        ctx.arc(end, base - top, small ? 4 : 5.5, 0, TAU);
        ctx.fillStyle = '#fff';
        ctx.fill();
      }
    }
  }

  function landscape(canvas, results, state, animate) {
    canvas.landscapeRun = (canvas.landscapeRun || 0) + 1;
    var run = canvas.landscapeRun;
    var width = canvas.clientWidth;
    var height = canvas.clientHeight;
    if (!width || !height) return;
    var scale = Math.max(2, Math.min(root.devicePixelRatio || 1, 3));
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    var ctx = canvas.getContext('2d');
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    var still = root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!animate || still || !results.length) { paint(ctx, width, height, results, state, 1); return; }
    var start = null;
    root.requestAnimationFrame(function frame(time) {
      if (canvas.landscapeRun !== run) return;
      if (start === null) start = time;
      var part = Math.min(1, (time - start) / RISE);
      paint(ctx, width, height, results, state, part);
      if (part < 1) root.requestAnimationFrame(frame);
    });
  }

  /* The lettering and the milled edge of the seal. The foil under it is CSS. */
  function seal(svg, upper, lower) {
    svg.setAttribute('viewBox', '0 0 200 200');
    svg.replaceChildren();
    for (var i = 0; i < 120; i++) {
      var angle = i / 120 * TAU;
      svg.appendChild(node('line', {
        x1: (100 + Math.cos(angle) * 95.5).toFixed(2), y1: (100 + Math.sin(angle) * 95.5).toFixed(2),
        x2: (100 + Math.cos(angle) * 99.5).toFixed(2), y2: (100 + Math.sin(angle) * 99.5).toFixed(2)
      }));
    }
    svg.append(
      node('circle', { cx: 100, cy: 100, r: 92.5 }),
      node('path', { id: 'sealTop', d: 'M 24.5 100 A 75.5 75.5 0 0 1 175.5 100' }),
      node('path', { id: 'sealLow', d: 'M 15 100 A 85 85 0 0 0 185 100' })
    );
    svg.appendChild(node('path', { 'class': 'tick', d: 'M 74 101.5 L 92 119.5 L 127 82' }));
    [['sealTop', upper], ['sealLow', lower]].forEach(function (pair) {
      var type = node('text', { 'text-anchor': 'middle' });
      var along = node('textPath', { href: '#' + pair[0], startOffset: '50%' });
      along.textContent = pair[1];
      type.appendChild(along);
      svg.appendChild(type);
    });
  }

  function qr(svg, address) {
    var code = root.qrcode(0, 'L');
    code.addData(address, 'Byte');
    code.make();
    var count = code.getModuleCount();
    var path = '';
    for (var y = 0; y < count; y++) {
      for (var x = 0; x < count; x++) {
        if (!code.isDark(y, x)) continue;
        var run = 1;
        while (x + run < count && code.isDark(y, x + run)) run++;
        path += 'M' + x + ' ' + y + 'h' + run + 'v1h-' + run + 'z';
        x += run;
      }
    }
    svg.setAttribute('viewBox', '-3 -3 ' + (count + 6) + ' ' + (count + 6));
    svg.setAttribute('shape-rendering', 'crispEdges');
    svg.replaceChildren(node('path', { d: path }));
  }

  root.CTCertificate = { landscape: landscape, seal: seal, qr: qr, ridges: RIDGES };
})(window);
