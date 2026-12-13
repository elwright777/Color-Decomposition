(function () {
	'use strict'; // turn on stricter rules

	var $ = function (id) { return document.getElementById(id); }; // $ is a short name for document.getElementById. Calling $('stage') find the html element that has id="stage" 

	var canvas = $('stage'), ctx = canvas.getContext('2d'); // drawing area is a canvas element. getContext('2d') gives "ctx", the pen used to draw on it (ctx.fillRect, ctx.arc, ctx.stroke...). One "var" can declare several variables, separated by commas

	var thumb = $('thumb'), tctx = thumb.getContext('2d'); // small preview picture in the side panel is a canvas with its own pen

	var off = document.createElement('canvas'); // "off" is a hidden canvas that is never put on the page. Draw the uploaded image onto it so we can read the pixels. "willReadFrequently" tells browser that we'll be reading pixel data back
	var octx = off.getContext('2d', { willReadFrequently: true});

	var reduceMotion = window.matchMedia('(preefers-reduced-motion: reduce)').matches; // can turn on "reduce motion" in operating system. Asks browser whether they did (t or f) so we can skip auto-rotation

	var DEFAULT_VIEW = { yaw: -0.62, pitch: 0.38, zoom: 1};
	var view = { yaw: DEFAULT_VIEW.yaw, pitch: DEFAULT_VIEW.pitch, zoom:DEFAULT_VIEW.zoom };
	var auto = !reduceMotion, mode = 'grouped', sizeMul = 1, dirty = true, dragging = false;
	var W = 300, H = 300, dpr = 1;
	var CAM = 4.6; 
	var data = null;
	var layout = 'cube', hang = false, hm = 0.9, showCh = [true, true, true]
	var DEFAULTS = { cube: { yaw: -0.62, pitch: 0.38 }, terrain: { yaw: -0.4, pitch: 0.8 }, chand: { yaw: -0.6, pitch: 0.2 }, sphere: { yaw: -0.5, pitch: 0.3 } };
	var DEFHANG = { cube: false, terrain: false, chand: true, sphere: false};
	var CAPS = {
	cube: 'Each dot is a color found in the image. Its position is how much red, green, and blue it contains, from 0 to 255 along each axis. In grouped view, a bigger dot means more pixels share that color.',
	terrain: 'The floor is your image, seen from above. Every pixel raises one line per channel, as tall as its red, green, or blue value (0 to 255). The three surfaces overlap and cross, and where they overlap the light adds up, so red with green glows yellow.',
	chand: 'Every color in the image hangs at its own red and green position. Red runs left to right and green runs front to back. The line is as long as that color\'s blue value, and the blub at the end is the color itself. In grouped view a bigger bulb means more pixels share that color.', 
	sphere: 'Hue goes around the equator, lightness runs from black at the bottom pole to white at the top pole, and saturation is the distance from the gray axis through the middle. Fully saturated colors sit on the surface and grays sit on the axis. In grouped view a bigger dot means more pixels share that color.'
	};
	var theme = { bg: '#14161b', line: 'rgba(255,255,255,0.2)', text: '#c9cdd8' };
	var AXIS = { r: '#ff6b6b', g: '#5be08a', b: '#6ea0ff' };

	$('auto').checked = auto;

	function clamp(v,a,b) { return Math.max(a, Math.min(b,v)); }
	function hex2(n) { return (n < 16 ? '0' : '') + n.toString(16); }
	function toHex(r,g,b) { return '#' + hex2(r) + hex2(g) + hex2(b); }

	function readTheme() {
		var s = getComputedStyle(document.documentElement);
		function g(n, f) { return s.getPropertyvalue(n).trim() || f; }
		theme = { bg: g('--stage-bg', theme.bg), line: g('--stage-line', theme.line), text: g('--stage-text', theme.text) }; dirty = true; 
}

	readTheme();
	if (window.matchMedia) {
		var mq = window.matchMedia('(prefers-color-scheme: dark)');
		if (mq.addEventListener) mq.addEventListener('change', readTheme);
	}
	new MutationObserver(readTheme).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

	function resize() {
		var r = canvas.getBoundingClientRect();
		dpr = Math.min(window.devicePixelRatio || 1, 2);
		W = Math.max(100, r.width);
		H = Math.max(100, r.height);
		canvas.width = Math.round(W * dpr);
		canvas.height = Math.round(H * dpr); 
		dirty = true;
	}
	new ResizeObserver(resize).observe(canvas);


