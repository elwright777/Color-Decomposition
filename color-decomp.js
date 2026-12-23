(function () {
	'use strict'; // turn on stricter rules

	var $ = function (id) { return document.getElementById(id); }; // $ is a short name for document.getElementById. Calling $('stage') find the html element that has id="stage" 

	var canvas = $('stage'), ctx = canvas.getContext('2d'); // drawing area is a canvas element. getContext('2d') gives "ctx", the pen used to draw on it (ctx.fillRect, ctx.arc, ctx.stroke...). One "var" can declare several variables, separated by commas

	var thumb = $('thumb'), tctx = thumb.getContext('2d'); // small preview picture in the side panel is a canvas with its own pen

	var off = document.createElement('canvas'); // "off" is a hidden canvas that is never put on the page. Draw the uploaded image onto it so we can read the pixels. "willReadFrequently" tells browser that we'll be reading pixel data back
	var octx = off.getContext('2d', { willReadFrequently: true});

	var reduceMotion = window.matchMedia('(preefers-reduced-motion: reduce)').matches; // can turn on "reduce motion" in operating system. Asks browser whether they did (t or f) so we can skip auto-rotation


// Camera and state:

// A 3D view needs two angles and a zoom: 
// yaw = how far it is tilted up or down
// zoom = how close we are (1 is normal)
// This ia an "object": named values grouped inside { }.
	var DEFAULT_VIEW = { yaw: -0.62, pitch: 0.38, zoom: 1};

// "view" is the camera. It starts as a copy of DEFAULT_VIEW, so when the user drags and changes view, DEFAULT_VIEW stays safe for "Reset view". 
	var view = { yaw: DEFAULT_VIEW.yaw, pitch: DEFAULT_VIEW.pitch, zoom:DEFAULT_VIEW.zoom };

// More state, declared together:
// auto = is auto-rotate on? "!reduceMotion" means "NOT reduceMotion", so it starts on unless the person asked their device for less motion.  
// mode = 'grouped' (similar colors merged into one dot) or 'individual'
// sizeMul = dot-size multiplier from the slider
// dirty = "the picture is out of date, redrraw it". Many functions set this to true, and the animation loop reedraws when it sees it. 
// dragging = true while the mouse of finger is held down
	var auto = !reduceMotion, mode = 'grouped', sizeMul = 1, dirty = true, dragging = false;

// W and H = the canvas size in CSS pixels. dpr = "device pixel ratio"/how many real screen pixels per CSS pixel; high-res screens have 2 or more. 
// These are placeholder starting values; resize() fills in the real ones. 
	var W = 300, H = 300, dpr = 1;

// How far the camera sits from the center of the scene. This is used for perspective, as smaller numbers make near things look much bigger than far ones. 
	var CAM = 4.6; 

// Holds the analyzed image (color data) once an image has been loaded. 
	var data = null;

// which view is showing ('cube', 'terrain', 'chand', or 'sphere'), plus settings for line-based views:
// hang = do lines hnag from the ceiling (true) or rise form the floor (false)
// hm = height multiplier from the Height slider
// showCh = an array (list) of three t/f values: show r, g, b?
	var layout = 'cube', hang = false, hm = 0.9, showCh = [true, true, true]

// each layout has its own best starting angle. an object whose values are themselves objects. 
	var DEFAULTS = { cube: { yaw: -0.62, pitch: 0.38 }, terrain: { yaw: -0.4, pitch: 0.8 }, chand: { yaw: -0.6, pitch: 0.2 }, sphere: { yaw: -0.5, pitch: 0.3 } }; 

// which layouts start with lkines hanging down. Only the chandelier does. 
	var DEFHANG = { cube: false, terrain: false, chand: true, sphere: false};

// The explanation text shown under the plot for each layout. 
// The backslash in color\'s : it "escpaes" the apostrophe so JS doesn't think the string ends there
	var CAPS = {
	cube: 'Each dot is a color found in the image. Its position is how much red, green, and blue it contains, from 0 to 255 along each axis. In grouped view, a bigger dot means more pixels share that color.',
	terrain: 'The floor is your image, seen from above. Every pixel raises one line per channel, as tall as its red, green, or blue value (0 to 255). The three surfaces overlap and cross, and where they overlap the light adds up, so red with green glows yellow.',
	chand: 'Every color in the image hangs at its own red and green position. Red runs left to right and green runs front to back. The line is as long as that color\'s blue value, and the blub at the end is the color itself. In grouped view a bigger bulb means more pixels share that color.', 
	sphere: 'Hue goes around the equator, lightness runs from black at the bottom pole to white at the top pole, and saturation is the distance from the gray axis through the middle. Fully saturated colors sit on the surface and grays sit on the axis. In grouped view a bigger dot means more pixels share that color.'
	};

// colors used for the canvas background, grid lines and text. These are fallback values; readTheme() below replaces them with the page's real colors. 
	var theme = { bg: '#14161b', line: 'rgba(255,255,255,0.2)', text: '#c9cdd8' };

// the colors of the rgb axis lines on the cube (hex codes)
	var AXIS = { r: '#ff6b6b', g: '#5be08a', b: '#6ea0ff' };

// Make the auto-rotate checkbox on the page match the "auto" variable 
	$('auto').checked = auto;

// small helper functions 

// clamp: force a number v to stay between a (min) and b (max)
// Math.min(v,b) caps it from above; Math.max(a, ...) raises it from below. 
// exapmle: clamp(12,0,10) gives 10. clamp(-3,0,10) gives 0. 
	function clamp(v,a,b) { return Math.max(a, Math.min(b,v)); }

// hex2: turn a number from 0 to 255 into two hexadecimal digits. 
// n.toString(16) converts to base 16 (255 becomes 'ff'; 10 becomes 'a'). 
// Numbers under 16 give only one digit, so we put a '0' in front. 
// The "(condition ? A : B)" form is a "ternary": use A if true, otherwise B. 
	function hex2(n) { return (n < 16 ? '0' : '') + n.toString(16); }

// toHex: build a color code like '#ff8800' from rgb numbers. 
// Using + on strings sticks them together. 
	function toHex(r,g,b) { return '#' + hex2(r) + hex2(g) + hex2(b); }

// ------ light/dark theme ------

// The page's CSS defines colors as vars like --stage-bg. This function reads their current values so the canvas drawing can use the same colors. 
	function readTheme() {
	// getComputedStyle gives the final CSS values the browser is using. 
		var s = getComputedStyle(document.documentElement);
	// g(name, fallback): read one CSS var. .trim() removes stray spaces. 
	// "A | B" means "use A, unless it's empty, then use B". 
		function g(n, f) { return s.getPropertyValue(n).trim() || f; }
		theme = { bg: g('--stage-bg', theme.bg), line: g('--stage-line', theme.line), text: g('--stage-text', theme.text) }; dirty = true; 
} // colors changed, so redraw

// run it once now: 
	readTheme();
	
	// and run again whenever the device switches between light and dark mode. 
	// addEventListener('change', readTheme) means "call readTheme when this changes".
	// The "if" checks protect older browser that lack these features
	if (window.matchMedia) {
		var mq = window.matchMedia('(prefers-color-scheme: dark)');
		if (mq.addEventListener) mq.addEventListener('change', readTheme);
	}

	// A MutationObserver watches for changes to the page itself. Here it calls readTheme whenever the html element's data-theme attribute changes
	new MutationObserver(readTheme).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

// --------- keeping the canvas sharp at any size ---------

// a canvas has two sizes: how big it looks on the page (CSS size), and how many real pixels it holds inside (canvas.width and canvas.height). If we don't match them, drawing looks blurry, resize() fixes it. 
	function resize() {
		// getBoundginClientRect() reports the size the canvas is displayed at. 
		var r = canvas.getBoundingClientRect();
		// how many real pixels per CSS pixel. Capped at 2 to keep drawing fast. 
		// "window.devicePixelRatio || 1" falls back to 1 if the browser gives nothing. 
		dpr = Math.min(window.devicePixelRatio || 1, 2);
		// Store the display size, but never smaller than 100 so math stays safe. 
		W = Math.max(100, r.width);
		H = Math.max(100, r.height);
		// Set the internal pixel size. Math.round makes it a whole number. 
		// Setting canvas.width also erases the canvas, which is why we redraw
		canvas.width = Math.round(W * dpr);
		canvas.height = Math.round(H * dpr); 
		dirty = true;
	}
	
	// A ResizeObserver calls resize() automatically whenever the canvas changes size, for example when the window is resized or a phone is rotated. 
	new ResizeObserver(resize).observe(canvas);

// ------- Example image (generated here, not a real image) -------

function makeSample() {
	var w = 360, h = 270, c = document.createElement('canvas');
	c.width = w; c.height = h;
	var g = c.getContext('2d');
	var s = 7;
	function rnd() {
		s |= 0; s = s + 0x6D2B79F5 | 0;
		var t = Math.imul(s ^ s >>> 15, 1 | s);
		t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
		return ((t ^ t >>> 14) >>> 0) / 4294967296;
	}

	var grad = g.createLinearGradient(0,0,0,h);
	grad.addColorStop(0, '#0a1640'); grad.addColorStop(0.5, '#1d4a86');
	grad.addColorStop(0.85, '#2d6c80'); grad.addColorStop(1, '#1a3a3f');
	g.fillStyle = grad; g.fillRect(0,0,w,h);
	var pal = ['#f1d66a', '#9ad0e6', '#3e7fc1', '#fff3b8', '#5fa3c9', '#1c3f79'];
	
	g.lineCap = 'round';
	var i;
	for (i = 0; i < 1500; i++) {
		var t = rnd(), x = t * w;
		var y = h * 0.34 + Math.sin(t * 10 + rnd()) * h * 0.13 + (rnd() - 0.5) * h * 0.3;
		var a = Math.sin(t * 10) * 0.8 + (rnd() - 0.5), l = 6 + rnd() * 14;
		g.strokeStyle = pal[(rnd() * pal.length) | 0];
		g.globalAlpha = 0.25 + rnd() * 0.35;
		g.lineWidth = 1.5 + rnd() * 2.5;
		g.beginPath(); g.moveTo(x,y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
	g.stroke();
	}

	g.globalAlpha = 1;
	[[60,50], [130,28], [210,62], [290, 36], [320,90], [40,110]].forEach(function (p) {
		var r = g.createRadialGradient(p[0], p[1], 0, p[0], p[1], 16);
		r.addColorStop(0, '#fff6c4'); r.addColorStop(0.3, '#f3d65f'); r.addColorStop(1, 'rgba(243,214,95,0)');
	g.fillStyle = r; g.beginPath(); g.arc(p[0], p[1], 16, 0, 7); g.fill();
	});
	g.fillStyle = '#14283a';
	g.beginPath(); g.moveTo(0, h * 0.78);
	for (var hx = 0; hx <= w; hx += 12) g.lineTo(hx, h * 0.78 + Math.sin(hx / 38) * 10);
	g.lineTo(w,h); g.lineTo(0,h); g.fill();
	for (i = 0; i < 45; i++) {
		g.fillStyle = rnd() > 0.4 ? '#e9b44c' : '#c97a34';
		g.fillRect(150 + rnd() * 190, h * 0.8 + rnd() * 34, 2, 3);
	}
	g.fillStyle = '#0b1714';
	g.beginPath(); g.moveTo(70,h);
	g.bezierCurveTo(36, h * 0.7, 60, h * 0.35, 80, h * 0.1);
	g.bezierCurveTo(100, h * 0.4, 116, h * 0.72, 94, h);
	g.fill();
	
	for (i = 0; i < 160; i++) {
		g.fillStyle = rnd() > 0.5 ? '#1f3d2f' : '$163026';
		g.globalAlpha = 0.6; 
		g.fillRect(58 + rnd() * 36, h * 0.18 + rnd() * h * 0.8, 3, 2); 
	}
	g.globalAopha = 1;
	return c;
}

  /* ---------- Analysis ---------- */
  function buildSets(px, n) {
    // Individual: one point per pixel (capped for speed)
    var stride = Math.max(1, Math.ceil(n / 30000));
    var m = Math.ceil(n / stride);
    var ind = { n: m, x: new Float32Array(m), y: new Float32Array(m), z: new Float32Array(m), rad: new Float32Array(m), css: new Array(m) };
    var i, k = 0;
    for (i = 0; i < n; i += stride) {
      var r = px[i * 3], g = px[i * 3 + 1], b = px[i * 3 + 2];
      ind.x[k] = r / 127.5 - 1; ind.y[k] = g / 127.5 - 1; ind.z[k] = b / 127.5 - 1;
      ind.rad[k] = 1.1; ind.css[k] = 'rgb(' + r + ',' + g + ',' + b + ')';
      k++;
    }
    // Grouped: 32 levels per channel, centroid of each bin
    var cnt = new Uint32Array(32768), sr = new Uint32Array(32768), sg = new Uint32Array(32768), sb = new Uint32Array(32768);
    for (i = 0; i < n; i++) {
      var R = px[i * 3], G = px[i * 3 + 1], B = px[i * 3 + 2];
      var key = ((R >> 3) << 10) | ((G >> 3) << 5) | (B >> 3);
      cnt[key]++; sr[key] += R; sg[key] += G; sb[key] += B;
    }
    var keys = [], max = 0;
    for (i = 0; i < 32768; i++) { if (cnt[i]) { keys.push(i); if (cnt[i] > max) max = cnt[i]; } }
    var gp = { n: keys.length, x: new Float32Array(keys.length), y: new Float32Array(keys.length), z: new Float32Array(keys.length), rad: new Float32Array(keys.length), css: new Array(keys.length) };
    keys.forEach(function (key2, j) {
      var c = cnt[key2];
      var r2 = Math.round(sr[key2] / c), g2 = Math.round(sg[key2] / c), b2 = Math.round(sb[key2] / c);
      gp.x[j] = r2 / 127.5 - 1; gp.y[j] = g2 / 127.5 - 1; gp.z[j] = b2 / 127.5 - 1;
      gp.rad[j] = 1.3 + 4.7 * Math.pow(c / max, 0.4);
      gp.css[j] = 'rgb(' + r2 + ',' + g2 + ',' + b2 + ')';
    });
    return { grouped: gp, individual: ind };
  }

  function dominant(px, n) {
    var cnt = new Uint32Array(512), sr = new Float64Array(512), sg = new Float64Array(512), sb = new Float64Array(512);
    var i;
    for (i = 0; i < n; i++) {
      var R = px[i * 3], G = px[i * 3 + 1], B = px[i * 3 + 2];
      var key = ((R >> 5) << 6) | ((G >> 5) << 3) | (B >> 5);
      cnt[key]++; sr[key] += R; sg[key] += G; sb[key] += B;
    }
    var bins = [];
    for (i = 0; i < 512; i++) if (cnt[i]) bins.push({ c: cnt[i], r: sr[i] / cnt[i], g: sg[i] / cnt[i], b: sb[i] / cnt[i] });
    bins.sort(function (a, b) { return b.c - a.c; });
    var centers = [];
    bins.forEach(function (bn) {
      if (centers.length >= 6) return;
      var far = centers.every(function (c) { return Math.hypot(c.r - bn.r, c.g - bn.g, c.b - bn.b) > 70; });
      if (far) centers.push({ r: bn.r, g: bn.g, b: bn.b, c: 0 });
    });
    bins.forEach(function (bn) {
      var best = 0, bd = 1e9;
      centers.forEach(function (c, idx) {
        var d = Math.hypot(c.r - bn.r, c.g - bn.g, c.b - bn.b);
        if (d < bd) { bd = d; best = idx; }
      });
      centers[best].c += bn.c;
    });
    centers.sort(function (a, b) { return b.c - a.c; });
    return centers.map(function (c) {
      var r = Math.round(c.r), g = Math.round(c.g), b = Math.round(c.b);
      return { hex: toHex(r, g, b), rgb: 'rgb(' + r + ',' + g + ',' + b + ')', pct: c.c / n * 100 };
    });
  }

  function setStatus(msg) { $('status').textContent = msg || ''; }

  function analyze(source, label) {
    var sw = source.naturalWidth || source.width, sh = source.naturalHeight || source.height;
    if (!sw || !sh) { setStatus('That image has no size. Try another file.'); return; }
    var k = Math.min(1, 220 / Math.max(sw, sh));
    var w = Math.max(1, Math.round(sw * k)), h = Math.max(1, Math.round(sh * k));
    off.width = w; off.height = h;
    octx.clearRect(0, 0, w, h);
    octx.drawImage(source, 0, 0, w, h);
    var d;
    try { d = octx.getImageData(0, 0, w, h).data; }
    catch (e) { setStatus('The browser would not let this page read that image.'); return; }

    var px = new Uint8Array(w * h * 3), n = 0, i;
    var tr = 0, tg = 0, tb = 0, uniq = new Set();
    for (i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 16) continue;
      var r = d[i], g = d[i + 1], b = d[i + 2];
      px[n * 3] = r; px[n * 3 + 1] = g; px[n * 3 + 2] = b;
      tr += r; tg += g; tb += b; uniq.add((r << 16) | (g << 8) | b);
      n++;
    }
    if (!n) { setStatus('That image is fully transparent.'); return; }

    data = buildSets(px, n);
    addSphere(data.grouped); addSphere(data.individual);
    data.grid = buildGrid(source);
    thumb.width = w; thumb.height = h;
    tctx.drawImage(off, 0, 0);
    $('fname').textContent = label;
    $('sN').textContent = n.toLocaleString();
    $('sU').textContent = uniq.size.toLocaleString();
    var ar = Math.round(tr / n), ag = Math.round(tg / n), ab = Math.round(tb / n);
    $('sAvg').textContent = toHex(ar, ag, ab);
    $('sAvgDot').style.background = 'rgb(' + ar + ',' + ag + ',' + ab + ')';
    renderPalette(dominant(px, n));
    ensureBuffers();
    setStatus('');
    dirty = true;
  }

  function renderPalette(list) {
    var bar = $('palBar'), ul = $('pal');
    bar.textContent = ''; ul.textContent = '';
    list.forEach(function (c) {
      var seg = document.createElement('span');
      seg.style.width = c.pct + '%'; seg.style.background = c.rgb;
      bar.appendChild(seg);
      var li = document.createElement('li');
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.title = 'Copy ' + c.hex;
      var sw = document.createElement('span'); sw.className = 'sw'; sw.style.background = c.rgb;
      var hx = document.createElement('span'); hx.className = 'hex'; hx.textContent = c.hex;
      var pc = document.createElement('span'); pc.className = 'pct'; pc.textContent = c.pct.toFixed(1) + '%';
      btn.appendChild(sw); btn.appendChild(hx); btn.appendChild(pc);
      btn.addEventListener('click', function () {
        var done = function () { setStatus('Copied ' + c.hex); };
        var fail = function () { setStatus('Color ' + c.hex); };
        try { navigator.clipboard.writeText(c.hex).then(done, fail); } catch (e) { fail(); }
      });
      li.appendChild(btn); ul.appendChild(li);
    });
  }	

  /* ---------- Rendering ---------- */
  var sx, sy, sz, sf, order, cbx, cby, cki, bucketCount = new Uint32Array(97);
  function ensureBuffers() {
    var m = Math.max(data.grouped.n, data.individual.n);
    if (!sx || sx.length < m) {
      sx = new Float32Array(m); sy = new Float32Array(m); sz = new Float32Array(m); sf = new Float32Array(m);
      order = new Uint32Array(m);
      cbx = new Float32Array(m); cby = new Float32Array(m); cki = new Uint32Array(m);
    }
  }

  var cy, sy_, cp, sp, scale;
  var tmp = [0, 0, 0, 0];
  function proj(x, y, z, out) {
    var x1 = x * cy + z * sy_, z1 = -x * sy_ + z * cy;
    var y1 = y * cp - z1 * sp, z2 = y * sp + z1 * cp;
    var f = CAM / (CAM - z2);
    out[0] = W / 2 + x1 * scale * f; out[1] = H / 2 - y1 * scale * f; out[2] = z2; out[3] = f;
  }

  function render() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = theme.bg;
    ctx.fillRect(0, 0, W, H);
    cy = Math.cos(view.yaw); sy_ = Math.sin(view.yaw); cp = Math.cos(view.pitch); sp = Math.sin(view.pitch);
    scale = Math.min(W, H) * 0.3 * view.zoom;
    if (layout === 'sphere') { renderSphere(); return; }
    if (layout !== 'cube') { if (!data) return; renderLines(); return; }

    // corners: bit0 = red, bit1 = green, bit2 = blue
    var corners = [], i, c;
    for (i = 0; i < 8; i++) {
      var p = [0, 0, 0, 0];
      proj((i & 1) ? 1 : -1, (i & 2) ? 1 : -1, (i & 4) ? 1 : -1, p);
      corners.push(p);
    }
    ctx.lineWidth = 1; ctx.strokeStyle = theme.line;
    ctx.beginPath();
    for (i = 0; i < 8; i++) {
      [1, 2, 4].forEach(function (bit) {
        if (!(i & bit)) { var j = i | bit; ctx.moveTo(corners[i][0], corners[i][1]); ctx.lineTo(corners[j][0], corners[j][1]); }
      });
    }
    ctx.stroke();
    ctx.lineWidth = 2;
    [[1, AXIS.r], [2, AXIS.g], [4, AXIS.b]].forEach(function (a) {
      ctx.strokeStyle = a[1]; ctx.beginPath();
      ctx.moveTo(corners[0][0], corners[0][1]); ctx.lineTo(corners[a[0]][0], corners[a[0]][1]); ctx.stroke();
    });

    if (data) {
      var set = data[mode], n = set.n, k;
      for (k = 0; k < n; k++) {
        var x = set.x[k], y = set.y[k], z = set.z[k];
        var x1 = x * cy + z * sy_, z1 = -x * sy_ + z * cy;
        var y1 = y * cp - z1 * sp, z2 = y * sp + z1 * cp;
        var f = CAM / (CAM - z2);
        sx[k] = W / 2 + x1 * scale * f; sy[k] = H / 2 - y1 * scale * f; sz[k] = z2; sf[k] = f;
      }
      // counting sort by depth, far to near
      bucketCount.fill(0);
      var bk = new Uint8Array(n);
      for (k = 0; k < n; k++) {
        var b = clamp(((sz[k] + 1.8) / 3.6 * 95) | 0, 0, 95);
        bk[k] = b; bucketCount[b + 1]++;
      }
      for (k = 1; k < 97; k++) bucketCount[k] += bucketCount[k - 1];
      for (k = 0; k < n; k++) order[bucketCount[bk[k]]++] = k;

      var zoomK = 0.75 + 0.25 * view.zoom;
      ctx.globalAlpha = mode === 'grouped' ? 0.92 : 0.85;
      for (i = 0; i < n; i++) {
        k = order[i];
        var r = set.rad[k] * sizeMul * sf[k] * zoomK;
        ctx.fillStyle = set.css[k];
        if (r < 1.7) { ctx.fillRect(sx[k] - r, sy[k] - r, r * 2, r * 2); }
        else { ctx.beginPath(); ctx.arc(sx[k], sy[k], r, 0, 6.2832); ctx.fill(); }
      }
      ctx.globalAlpha = 1;
    }

    // corner swatches (the eight pure colors) and axis labels
    var cc = ['#000000', '#ff0000', '#00ff00', '#ffff00', '#0000ff', '#ff00ff', '#00ffff', '#ffffff'];
    for (i = 0; i < 8; i++) {
      c = corners[i];
      ctx.fillStyle = cc[i]; ctx.strokeStyle = theme.text; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(c[0], c[1], 3.5 * c[3], 0, 6.2832); ctx.fill(); ctx.stroke();
    }
    ctx.font = '500 12px "JetBrains Mono", ui-monospace, Menlo, Consolas, monospace';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    [['R 255', 1.26, -1, -1, AXIS.r], ['G 255', -1, 1.26, -1, AXIS.g], ['B 255', -1, -1, 1.26, AXIS.b], ['0', -1.18, -1.18, -1.18, theme.text]].forEach(function (L) {
      proj(L[1], L[2], L[3], tmp);
      ctx.fillStyle = L[4]; ctx.fillText(L[0], tmp[0], tmp[1]);
    });
  }

  var last = performance.now();
  function tick(t) {
    var dt = Math.min(0.05, (t - last) / 1000); last = t;
    if (auto && !dragging) { view.yaw += dt * 0.3; dirty = true; }
    if (dirty && data) { dirty = false; render(); }
    else if (dirty) { dirty = false; render(); }
    requestAnimationFrame(tick);
  }

  /* ---------- Terrain layout ---------- */
  var CHC = ['255,70,70', '70,235,120', '90,140,255'];
  var CHN = ['R', 'G', 'B'];
  var gbx, gby, gtx, gty;

  function buildGrid(source) {
    var sw = source.naturalWidth || source.width, sh = source.naturalHeight || source.height;
    var k = Math.min(1, 72 / Math.max(sw, sh));
    var gw = Math.max(2, Math.round(sw * k)), gh = Math.max(2, Math.round(sh * k));
    var c = document.createElement('canvas');
    c.width = gw; c.height = gh;
    var g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(source, 0, 0, gw, gh);
    var d = g.getImageData(0, 0, gw, gh).data, N = gw * gh, i;
    var ch = [new Uint8Array(N), new Uint8Array(N), new Uint8Array(N)];
    for (i = 0; i < N; i++) { ch[0][i] = d[i * 4]; ch[1][i] = d[i * 4 + 1]; ch[2][i] = d[i * 4 + 2]; }
    if (!gbx || gbx.length < N) { gbx = new Float32Array(N); gby = new Float32Array(N); gtx = new Float32Array(N); gty = new Float32Array(N); }
    return { gw: gw, gh: gh, ch: ch };
  }

  function label(text, x, y, z, color) {
    proj(x, y, z, tmp);
    ctx.fillStyle = color; ctx.fillText(text, tmp[0], tmp[1]);
  }

  function renderLines() {
    var gy = hang ? 1 : -1, dir = hang ? -1 : 1, i, j, c, b, idx;
    var G = data && data.grid;
    var ax = 1, az = 0.6;
    if (layout === 'terrain' && G) {
      if (G.gw >= G.gh) { az = G.gh / G.gw; } else { az = 1; ax = G.gw / G.gh; }
    } else { az = 1; }

    // floor (or ceiling) grid and the four posts between them
    ctx.lineWidth = 1; ctx.strokeStyle = theme.line; ctx.beginPath();
    for (i = 0; i <= 8; i++) {
      var u = i / 4 - 1;
      proj(u * ax, gy, -az, tmp); ctx.moveTo(tmp[0], tmp[1]); proj(u * ax, gy, az, tmp); ctx.lineTo(tmp[0], tmp[1]);
      proj(-ax, gy, u * az, tmp); ctx.moveTo(tmp[0], tmp[1]); proj(ax, gy, u * az, tmp); ctx.lineTo(tmp[0], tmp[1]);
    }
    ctx.stroke();
    ctx.globalAlpha = 0.4; ctx.beginPath();
    [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(function (q) {
      proj(q[0] * ax, gy, q[1] * az, tmp); ctx.moveTo(tmp[0], tmp[1]);
      proj(q[0] * ax, -gy, q[1] * az, tmp); ctx.lineTo(tmp[0], tmp[1]);
    });
    ctx.stroke(); ctx.globalAlpha = 1;

    ctx.globalCompositeOperation = 'lighter';
    if (layout === 'terrain' && G) {
      var gw = G.gw, gh = G.gh;
      for (j = 0; j < gh; j++) {
        for (i = 0; i < gw; i++) {
          idx = j * gw + i;
          proj((i / (gw - 1) * 2 - 1) * ax, gy, (j / (gh - 1) * 2 - 1) * az, tmp);
          gbx[idx] = tmp[0]; gby[idx] = tmp[1];
        }
      }
      for (c = 0; c < 3; c++) {
        if (!showCh[c]) continue;
        var vals = G.ch[c];
        for (j = 0; j < gh; j++) {
          for (i = 0; i < gw; i++) {
            idx = j * gw + i;
            proj((i / (gw - 1) * 2 - 1) * ax, gy + dir * vals[idx] / 255 * 2 * hm, (j / (gh - 1) * 2 - 1) * az, tmp);
            gtx[idx] = tmp[0]; gty[idx] = tmp[1];
          }
        }
        ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(' + CHC[c] + ',0.16)'; ctx.beginPath();
        for (idx = 0; idx < gw * gh; idx++) { ctx.moveTo(gbx[idx], gby[idx]); ctx.lineTo(gtx[idx], gty[idx]); }
        ctx.stroke();
        ctx.strokeStyle = 'rgba(' + CHC[c] + ',0.5)'; ctx.beginPath();
        for (j = 0; j < gh; j++) {
          for (i = 0; i < gw; i++) { idx = j * gw + i; if (i) ctx.lineTo(gtx[idx], gty[idx]); else ctx.moveTo(gtx[idx], gty[idx]); }
        }
        for (i = 0; i < gw; i++) {
          for (j = 0; j < gh; j++) { idx = j * gw + i; if (j) ctx.lineTo(gtx[idx], gty[idx]); else ctx.moveTo(gtx[idx], gty[idx]); }
        }
        ctx.stroke();
      }
    }
    ctx.globalCompositeOperation = 'source-over';
    if (layout === 'chand' && data) drawStems(gy, dir);

    // labels and the vertical scale
    ctx.font = '500 12px "JetBrains Mono", ui-monospace, Menlo, Consolas, monospace';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineWidth = 1; ctx.strokeStyle = theme.line; ctx.beginPath();
    proj(-ax - 0.06, gy, az, tmp); ctx.moveTo(tmp[0], tmp[1]);
    proj(-ax - 0.06, gy + dir * 2 * hm, az, tmp); ctx.lineTo(tmp[0], tmp[1]);
    ctx.stroke();
    label('0', -ax - 0.16, gy, az, theme.text);
    label(layout === 'terrain' ? '255' : layout === 'chand' ? 'B 255' : 'max', -ax - 0.2, gy + dir * 2 * hm, az, layout === 'chand' ? 'rgb(' + CHC[2] + ')' : theme.text);
    if (layout === 'terrain') {
      label('top of image', 0, gy, -az - 0.16, theme.text);
      label('bottom of image', 0, gy, az + 0.16, theme.text);
    } else if (layout === 'chand') {
      label('R 0', -ax, gy, az + 0.16, 'rgb(' + CHC[0] + ')');
      label('R 255', ax, gy, az + 0.16, 'rgb(' + CHC[0] + ')');
      label('G 0', ax + 0.2, gy, -az, 'rgb(' + CHC[1] + ')');
      label('G 255', ax + 0.24, gy, az, 'rgb(' + CHC[1] + ')');
    }
  }

  /* ---------- Chandelier: red/green position on a plane, blue as line length ---------- */
  function drawStems(gy, dir) {
    var set = data[mode], n = set.n;
    var stride = Math.max(1, Math.ceil(n / (mode === 'individual' ? 8000 : 12000)));
    var m = 0, k, j;
    for (k = 0; k < n; k += stride) {
      var px = set.x[k], pz = set.y[k], len = (set.z[k] + 1) * hm;
      proj(px, gy, pz, tmp); cbx[m] = tmp[0]; cby[m] = tmp[1];
      proj(px, gy + dir * len, pz, tmp); sx[m] = tmp[0]; sy[m] = tmp[1]; sz[m] = tmp[2]; sf[m] = tmp[3];
      cki[m] = k; m++;
    }
    ctx.lineWidth = 1; ctx.globalAlpha = 0.5;
    for (j = 0; j < m; j++) {
      ctx.strokeStyle = set.css[cki[j]];
      ctx.beginPath(); ctx.moveTo(cbx[j], cby[j]); ctx.lineTo(sx[j], sy[j]); ctx.stroke();
    }
    bucketCount.fill(0);
    var bk = new Uint8Array(m);
    for (j = 0; j < m; j++) {
      var b = clamp(((sz[j] + 1.8) / 3.6 * 95) | 0, 0, 95);
      bk[j] = b; bucketCount[b + 1]++;
    }
    for (j = 1; j < 97; j++) bucketCount[j] += bucketCount[j - 1];
    for (j = 0; j < m; j++) order[bucketCount[bk[j]]++] = j;
    var zoomK = 0.75 + 0.25 * view.zoom;
    ctx.globalAlpha = 0.95;
    for (var q = 0; q < m; q++) {
      j = order[q];
      var o = cki[j], r = set.rad[o] * sizeMul * sf[j] * zoomK;
      ctx.fillStyle = set.css[o];
      if (r < 1.7) { ctx.fillRect(sx[j] - r, sy[j] - r, r * 2, r * 2); }
      else { ctx.beginPath(); ctx.arc(sx[j], sy[j], r, 0, 6.2832); ctx.fill(); }
    }
    ctx.globalAlpha = 1;
  }

  /* ---------- Sphere: hue around the equator, lightness pole to pole, saturation from the axis ---------- */
  function addSphere(set) {
    var n = set.n, i;
    set.px = new Float32Array(n); set.py = new Float32Array(n); set.pz = new Float32Array(n);
    for (i = 0; i < n; i++) {
      var r = (set.x[i] + 1) / 2, g = (set.y[i] + 1) / 2, b = (set.z[i] + 1) / 2;
      var mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
      var l = (mx + mn) / 2, s = 0, h = 0;
      if (d > 1e-4) {
        s = d / (1 - Math.abs(2 * l - 1));
        if (mx === r) h = ((g - b) / d + 6) % 6;
        else if (mx === g) h = (b - r) / d + 2;
        else h = (r - g) / d + 4;
        h = h / 6 * 6.2832;
      }
      var yy = 2 * l - 1, rad = Math.min(1, s) * Math.sqrt(Math.max(0, 1 - yy * yy));
      set.px[i] = rad * Math.cos(h); set.py[i] = yy; set.pz[i] = rad * Math.sin(h);
    }
  }

  function drawDots(set, X, Y, Z) {
    var n = set.n, k, i;
    for (k = 0; k < n; k++) {
      proj(X[k], Y[k], Z[k], tmp);
      sx[k] = tmp[0]; sy[k] = tmp[1]; sz[k] = tmp[2]; sf[k] = tmp[3];
    }
    bucketCount.fill(0);
    var bk = new Uint8Array(n);
    for (k = 0; k < n; k++) {
      var b = clamp(((sz[k] + 1.8) / 3.6 * 95) | 0, 0, 95);
      bk[k] = b; bucketCount[b + 1]++;
    }
    for (k = 1; k < 97; k++) bucketCount[k] += bucketCount[k - 1];
    for (k = 0; k < n; k++) order[bucketCount[bk[k]]++] = k;
    var zoomK = 0.75 + 0.25 * view.zoom;
    ctx.globalAlpha = mode === 'grouped' ? 0.92 : 0.85;
    for (i = 0; i < n; i++) {
      k = order[i];
      var r = set.rad[k] * sizeMul * sf[k] * zoomK;
      ctx.fillStyle = set.css[k];
      if (r < 1.7) { ctx.fillRect(sx[k] - r, sy[k] - r, r * 2, r * 2); }
      else { ctx.beginPath(); ctx.arc(sx[k], sy[k], r, 0, 6.2832); ctx.fill(); }
    }
    ctx.globalAlpha = 1;
  }

  function renderSphere() {
    var i, a, t, p0, p1;
    // meridians and two latitude rings
    ctx.lineWidth = 1; ctx.strokeStyle = theme.line; ctx.beginPath();
    for (a = 0; a < 6; a++) {
      var ca = Math.cos(a * Math.PI / 6), sa = Math.sin(a * Math.PI / 6);
      for (i = 0; i <= 48; i++) {
        t = i / 48 * 6.2832;
        var ux = Math.cos(t);
        proj(ux * ca, Math.sin(t), ux * sa, tmp);
        if (i) ctx.lineTo(tmp[0], tmp[1]); else ctx.moveTo(tmp[0], tmp[1]);
      }
    }
    [-0.5, 0.5].forEach(function (yy) {
      var rr = Math.sqrt(1 - yy * yy);
      for (i = 0; i <= 64; i++) {
        t = i / 64 * 6.2832;
        proj(rr * Math.cos(t), yy, rr * Math.sin(t), tmp);
        if (i) ctx.lineTo(tmp[0], tmp[1]); else ctx.moveTo(tmp[0], tmp[1]);
      }
    });
    ctx.stroke();

    // hue ring on the equator
    for (i = 0; i < 72; i++) {
      t = i / 72 * 6.2832;
      proj(Math.cos(t), 0, Math.sin(t), tmp);
      ctx.fillStyle = 'hsl(' + (i * 5) + ',100%,50%)';
      ctx.beginPath(); ctx.arc(tmp[0], tmp[1], 2.4 * tmp[3], 0, 6.2832); ctx.fill();
    }

    // gray axis from black to white
    proj(0, -1, 0, tmp); p0 = [tmp[0], tmp[1], tmp[3]];
    proj(0, 1, 0, tmp); p1 = [tmp[0], tmp[1], tmp[3]];
    var gr = ctx.createLinearGradient(p0[0], p0[1], p1[0], p1[1]);
    gr.addColorStop(0, '#4a4d57'); gr.addColorStop(1, '#ffffff');
    ctx.strokeStyle = gr; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(p0[0], p0[1]); ctx.lineTo(p1[0], p1[1]); ctx.stroke();

    if (data) drawDots(data[mode], data[mode].px, data[mode].py, data[mode].pz);

    // poles and hue names
    ctx.lineWidth = 1; ctx.strokeStyle = theme.text;
    ctx.fillStyle = '#000000'; ctx.beginPath(); ctx.arc(p0[0], p0[1], 4 * p0[2], 0, 6.2832); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(p1[0], p1[1], 4 * p1[2], 0, 6.2832); ctx.fill(); ctx.stroke();
    ctx.font = '500 12px "JetBrains Mono", ui-monospace, Menlo, Consolas, monospace';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    label('white', 0, 1.2, 0, theme.text);
    label('black', 0, -1.2, 0, theme.text);
    [['red', 0], ['yellow', 60], ['green', 120], ['cyan', 180], ['blue', 240], ['magenta', 300]].forEach(function (h) {
      var rad = h[1] / 180 * Math.PI;
      label(h[0], 1.28 * Math.cos(rad), 0, 1.28 * Math.sin(rad), 'hsl(' + h[1] + ',100%,70%)');
    });
  }

  /* ---------- Interaction ---------- */
  var ptrs = new Map(), pinch0 = 0, zoom0 = 1;
  function stopAuto() { auto = false; $('auto').checked = false; }
  canvas.addEventListener('pointerdown', function (e) {
    try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    stopAuto();
    if (ptrs.size === 2) {
      var v = Array.from(ptrs.values());
      pinch0 = Math.hypot(v[0].x - v[1].x, v[0].y - v[1].y); zoom0 = view.zoom;
    }
    dragging = true;
  });
  canvas.addEventListener('pointermove', function (e) {
    var p = ptrs.get(e.pointerId);
    if (!p) return;
    var dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX; p.y = e.clientY;
    if (ptrs.size === 1) {
      view.yaw += dx * 0.008; view.pitch = clamp(view.pitch + dy * 0.008, -1.55, 1.55);
    } else if (ptrs.size === 2 && pinch0 > 0) {
      var v = Array.from(ptrs.values());
      view.zoom = clamp(zoom0 * Math.hypot(v[0].x - v[1].x, v[0].y - v[1].y) / pinch0, 0.5, 3);
    }
    dirty = true;
  });
  function release(e) { ptrs.delete(e.pointerId); dragging = ptrs.size > 0; }
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);
  canvas.addEventListener('wheel', function (e) {
    e.preventDefault();
    view.zoom = clamp(view.zoom * Math.exp(-e.deltaY * 0.0012), 0.5, 3); dirty = true;
  }, { passive: false });
  canvas.addEventListener('keydown', function (e) {
    var used = true;
    if (e.key === 'ArrowLeft') view.yaw -= 0.1;
    else if (e.key === 'ArrowRight') view.yaw += 0.1;
    else if (e.key === 'ArrowUp') view.pitch = clamp(view.pitch - 0.1, -1.55, 1.55);
    else if (e.key === 'ArrowDown') view.pitch = clamp(view.pitch + 0.1, -1.55, 1.55);
    else if (e.key === '+' || e.key === '=') view.zoom = clamp(view.zoom * 1.1, 0.5, 3);
    else if (e.key === '-') view.zoom = clamp(view.zoom / 1.1, 0.5, 3);
    else used = false;
    if (used) { e.preventDefault(); stopAuto(); dirty = true; }
  });

  function setMode(m) {
    mode = m;
    $('modeGrouped').setAttribute('aria-pressed', String(m === 'grouped'));
    $('modeAll').setAttribute('aria-pressed', String(m === 'individual'));
    dirty = true;
  }
  $('modeGrouped').addEventListener('click', function () { setMode('grouped'); });
  $('modeAll').addEventListener('click', function () { setMode('individual'); });
  $('size').addEventListener('input', function (e) { sizeMul = parseFloat(e.target.value); dirty = true; });
  $('auto').addEventListener('change', function (e) { auto = e.target.checked; dirty = true; });
  $('reset').addEventListener('click', function () {
    var d = DEFAULTS[layout];
    view.yaw = d.yaw; view.pitch = d.pitch; view.zoom = DEFAULT_VIEW.zoom; dirty = true;
  });

  function setLayout(l) {
    layout = l;
    ['Cube', 'Terrain', 'Chand', 'Sphere'].forEach(function (n) {
      $('lay' + n).setAttribute('aria-pressed', String(l === n.toLowerCase()));
    });
    $('cubeCtl').hidden = l !== 'cube' && l !== 'chand' && l !== 'sphere';
    $('lineCtl').hidden = l === 'cube' || l === 'sphere';
    $('chLbl').parentNode.hidden = l === 'chand';
    document.querySelector('label[for="height"]').textContent = l === 'chand' ? 'Line length' : 'Height';
    setHang(DEFHANG[l]);
    $('cap').textContent = CAPS[l];
    var d = DEFAULTS[l];
    view.yaw = d.yaw; view.pitch = d.pitch; view.zoom = 1;
    dirty = true;
  }
  $('layCube').addEventListener('click', function () { setLayout('cube'); });
  $('layTerrain').addEventListener('click', function () { setLayout('terrain'); });
  $('layChand').addEventListener('click', function () { setLayout('chand'); });
  $('laySphere').addEventListener('click', function () { setLayout('sphere'); });
  function setHang(h) {
    hang = h;
    $('dirRise').setAttribute('aria-pressed', String(!h));
    $('dirHang').setAttribute('aria-pressed', String(h));
    dirty = true;
  }
  $('dirRise').addEventListener('click', function () { setHang(false); });
  $('dirHang').addEventListener('click', function () { setHang(true); });
  ['R', 'G', 'B'].forEach(function (n, idx) {
    $('ch' + n).addEventListener('change', function (e) { showCh[idx] = e.target.checked; dirty = true; });
  });
  $('height').addEventListener('input', function (e) { hm = parseFloat(e.target.value); dirty = true; });

  /* ---------- Loading images ---------- */
  function loadFile(file) {
    if (!file || !/^image\//.test(file.type)) { setStatus('That file is not an image.'); return; }
    var url = URL.createObjectURL(file), img = new Image();
    img.onload = function () { analyze(img, file.name || 'Pasted image'); URL.revokeObjectURL(url); };
    img.onerror = function () { setStatus('This browser cannot open that image format.'); URL.revokeObjectURL(url); };
    img.src = url;
  }
  $('file').addEventListener('change', function (e) { loadFile(e.target.files[0]); e.target.value = ''; });
  var drop = $('drop');
  document.addEventListener('dragover', function (e) { e.preventDefault(); drop.classList.add('over'); });
  document.addEventListener('dragleave', function (e) { if (!e.relatedTarget) drop.classList.remove('over'); });
  document.addEventListener('drop', function (e) {
    e.preventDefault(); drop.classList.remove('over');
    if (e.dataTransfer && e.dataTransfer.files.length) loadFile(e.dataTransfer.files[0]);
  });
  document.addEventListener('paste', function (e) {
    var items = (e.clipboardData && e.clipboardData.items) || [];
    for (var i = 0; i < items.length; i++) {
      if (items[i].kind === 'file' && /^image\//.test(items[i].type)) { loadFile(items[i].getAsFile()); break; }
    }
  });

  resize();
  setLayout('chand');
  analyze(makeSample(), 'Example image (generated). Drop your own to replace it.');
  requestAnimationFrame(tick);
})();
