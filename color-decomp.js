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
		function g(n, f) { return s.getPropertyvalue(n).trim() || f; }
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


