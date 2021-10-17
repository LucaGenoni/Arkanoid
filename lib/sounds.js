// Sound effects as data. Every sound is a list of layers; the engine (lib/audio.js) turns a layer into a
// few Web Audio nodes: an oscillator or a noise source, an optional filter, a gain envelope and
// optional vibrato / tremolo. This file is pure (no Web Audio, no DOM) so Node can test the catalog.
//
// A layer is:
//   wave    "sine" | "square" | "sawtooth" | "triangle" | "noise"
//   f0, f1  start and end frequency in Hz (f1 optional: an exponential sweep over `sweep` seconds,
//           by default the whole layer); noise has no pitch
//   arp     { steps: [semitones...], rate }  the pitch jumps through the steps, `rate` steps per
//           second, relative to f0; the last step is held (a sweep is ignored)
//   env     { a, d, s, r }  attack and decay seconds, sustain level 0..1 of the peak, release seconds
//   hold    seconds the sustain level lasts between the decay and the release (default 0)
//   gain    peak level of this layer, 0..1
//   at      seconds before the layer starts (default 0)
//   detune  cents (default 0)
//   filter  { type, f0, f1?, q?, sweep? }  a biquad filter whose cutoff goes from f0 to f1
//   vibrato { rate, depth }  pitch wobble, depth in cents
//   tremolo { rate, depth }  loudness wobble, depth 0..1
//
// A catalog entry adds: volume (0..1), gap (milliseconds: the same sound is not started twice
// within it), priority (1..3: when too many voices play, the lowest and oldest is cut first) and
// pitch: null, "row" (the pitch follows the block row) or "speed" (it follows the ball speed).
// Pitched entries are written at REF_FREQ (C5) and the engine scales every tonal layer by a ratio.
(function (root) {
	"use strict";

	var REF_FREQ = 523.25;                       // C5: the pitch the "row" and "speed" entries are written at
	var WAVES = ["sine", "square", "sawtooth", "triangle", "noise"];
	var FILTERS = ["lowpass", "highpass", "bandpass"];
	var MAX_DURATION = 2.6;                      // seconds: no catalog sound is longer

	// the pentatonic scale of the blocks: C minor pentatonic over two octaves, from C4
	var SCALE = [0, 3, 5, 7, 10];
	var SCALE_BASE = 261.63;                     // C4

	// frequency of a MIDI note number
	function midiFreq(m) { return 440 * Math.pow(2, (m - 69) / 12); }

	// the note of a block row: every row its own note, climbing the scale and starting again after ten rows
	function rowFreq(row) {
		var r = Math.max(0, Math.floor(Number(row)) || 0) % (SCALE.length * 2);
		var oct = Math.floor(r / SCALE.length), deg = SCALE[r % SCALE.length];
		return SCALE_BASE * Math.pow(2, (deg + 12 * oct) / 12);
	}

	// the ball gets faster (factor 1 .. 1.4): the bar sound rises a little, half the speed gain in pitch
	function speedRatio(factor) {
		var f = Number(factor);
		if (!isFinite(f)) f = 1;
		f = Math.max(1, Math.min(1.6, f));
		return 1 + (f - 1) * 0.5;
	}

	// field x (-1 .. 1) -> stereo pan (-1 .. 1); the sides are softened so a sound is never in one ear only
	function panFromX(x) {
		var v = Number(x);
		if (!isFinite(v)) return 0;
		return Math.max(-1, Math.min(1, v)) * 0.7;
	}

	function L(wave, f0, f1, env, gain, extra) {
		var l = { wave: wave, f0: f0, env: env, gain: gain };
		if (f1 !== null && f1 !== undefined) l.f1 = f1;
		if (extra) for (var k in extra) l[k] = extra[k];
		return l;
	}
	function E(a, d, r, s) { return { a: a, d: d, s: s || 0, r: r }; }
	function noise(filterType, cutoff, env, gain, q, extra) {
		var l = { wave: "noise", env: env, gain: gain, filter: { type: filterType, f0: cutoff, q: q || 0.8 } };
		if (extra) for (var k in extra) l[k] = extra[k];
		return l;
	}

	var CATALOG = {
		// the ball on the bar: a short bright knock, higher when the ball is faster
		barHit: { volume: 0.9, gap: 25, priority: 2, pitch: "speed", layers: [
			L("triangle", 392, 262, E(0.002, 0.08, 0.04), 0.5, { sweep: 0.09 }),
			L("sine", 130, 90, E(0.001, 0.07, 0.03), 0.45, { sweep: 0.08 }),
			noise("bandpass", 3000, E(0.001, 0.015, 0.01), 0.12, 1),
		] },
		// a resistant block that took a hit and stays: a soft ping
		blockHit: { volume: 0.8, gap: 30, priority: 1, pitch: null, layers: [
			L("triangle", 740, 520, E(0.002, 0.09, 0.05), 0.4, { sweep: 0.07, filter: { type: "lowpass", f0: 3200, q: 0.7 } }),
			L("sine", 1480, 1040, E(0.001, 0.06, 0.03), 0.12, { sweep: 0.05 }),
		] },
		// a block breaking: a bright pluck that sweeps up a fifth, one note of the scale per row
		blockBreak: { volume: 0.85, gap: 12, priority: 1, pitch: "row", layers: [
			L("sawtooth", 523.25, 784, E(0.002, 0.16, 0.08), 0.32, { sweep: 0.1, filter: { type: "lowpass", f0: 7000, f1: 900, q: 1.5 } }),
			L("sine", 1046.5, null, E(0.001, 0.1, 0.1), 0.22),
			noise("highpass", 5000, E(0.001, 0.05, 0.02), 0.14),
		] },
		// an indestructible block: a muted metallic clang, deliberately gentle
		steelClang: { volume: 0.75, gap: 40, priority: 2, pitch: null, layers: [
			L("sine", 1180, null, E(0.001, 0.3, 0.2), 0.22),
			L("sine", 1850, null, E(0.001, 0.22, 0.1), 0.14),
			L("sine", 2960, null, E(0.001, 0.12, 0.05), 0.08),
			L("square", 310, 290, E(0.001, 0.12, 0.05), 0.16, { filter: { type: "lowpass", f0: 900, q: 0.7 } }),
			noise("bandpass", 4000, E(0.001, 0.02, 0.01), 0.1, 1),
		] },
		// the side and top walls: a low soft thump
		wallBounce: { volume: 0.55, gap: 30, priority: 1, pitch: null, layers: [
			L("sine", 220, 150, E(0.001, 0.06, 0.03), 0.4, { sweep: 0.06 }),
			noise("lowpass", 1200, E(0.001, 0.02, 0.01), 0.1),
		] },
		// the ball leaves the bar: a rising swoosh
		launch: { volume: 0.8, gap: 100, priority: 2, pitch: null, layers: [
			L("sawtooth", 160, 960, E(0.01, 0.2, 0.12), 0.26, { sweep: 0.28, filter: { type: "lowpass", f0: 300, f1: 5000, q: 3, sweep: 0.28 } }),
			L("sine", 320, 1920, E(0.01, 0.22, 0.1), 0.15, { sweep: 0.28 }),
		] },
		// a green power-up: a bright rising arpeggio
		powerGood: { volume: 0.85, gap: 80, priority: 3, pitch: null, layers: [
			L("triangle", 659.25, null, E(0.003, 0.12, 0.12), 0.34, { hold: 0.1, arp: { steps: [0, 4, 7, 12], rate: 20 } }),
			L("sine", 1318.5, null, E(0.003, 0.1, 0.1), 0.12, { at: 0.02, hold: 0.08, arp: { steps: [0, 4, 7, 12], rate: 20 } }),
		] },
		// a red power-up: a dull falling arpeggio, rounded by a low-pass filter
		powerBad: { volume: 0.8, gap: 80, priority: 3, pitch: null, layers: [
			L("sawtooth", 392, null, E(0.004, 0.15, 0.14), 0.28, { hold: 0.12, arp: { steps: [0, -3, -7, -12], rate: 14 }, filter: { type: "lowpass", f0: 1400, f1: 500, q: 1 } }),
			L("square", 196, null, E(0.004, 0.2, 0.1), 0.12, { vibrato: { rate: 6, depth: 30 }, filter: { type: "lowpass", f0: 600, q: 0.7 } }),
		] },
		// the ball splits: a quick sparkling run
		multiball: { volume: 0.85, gap: 80, priority: 3, pitch: null, layers: [
			L("square", 440, null, E(0.003, 0.12, 0.1), 0.22, { hold: 0.08, arp: { steps: [0, 7, 12, 19, 12, 19], rate: 24 }, filter: { type: "lowpass", f0: 4000, q: 0.7 } }),
			L("triangle", 880, null, E(0.003, 0.1, 0.1), 0.18, { at: 0.015, hold: 0.08, arp: { steps: [0, 7, 12, 19, 12, 19], rate: 24 }, tremolo: { rate: 18, depth: 0.4 } }),
		] },
		// a ball sticks to the bar: a short wobbling blip that goes down
		catch: { volume: 0.7, gap: 40, priority: 2, pitch: null, layers: [
			L("sine", 500, 330, E(0.004, 0.12, 0.08), 0.4, { sweep: 0.12, vibrato: { rate: 14, depth: 40 }, filter: { type: "lowpass", f0: 2500, q: 0.7 } }),
		] },
		// the caught ball leaves: the opposite blip, going up
		release: { volume: 0.7, gap: 40, priority: 2, pitch: null, layers: [
			L("sine", 330, 760, E(0.003, 0.1, 0.06), 0.4, { sweep: 0.1 }),
			L("triangle", 660, 1520, E(0.003, 0.08, 0.05), 0.12, { sweep: 0.1 }),
		] },
		// an extra life: a long bright arpeggio over a soft pad
		extraLife: { volume: 0.9, gap: 200, priority: 3, pitch: null, layers: [
			L("triangle", 523.25, null, E(0.003, 0.15, 0.25), 0.32, { hold: 0.22, arp: { steps: [0, 4, 7, 12, 16, 19, 24], rate: 16 } }),
			L("sine", 1046.5, null, E(0.003, 0.12, 0.2), 0.1, { at: 0.01, hold: 0.2, arp: { steps: [0, 4, 7, 12, 16, 19, 24], rate: 16 } }),
			L("sine", 261.63, null, E(0.02, 0.4, 0.3), 0.14),
		] },
		// the last ball fell, a life is gone: a heavy downward slide
		lifeLost: { volume: 0.95, gap: 300, priority: 3, pitch: null, layers: [
			L("sawtooth", 440, 70, E(0.005, 0.45, 0.15), 0.34, { sweep: 0.55, filter: { type: "lowpass", f0: 2200, f1: 150, q: 2, sweep: 0.55 } }),
			L("square", 220, 55, E(0.005, 0.4, 0.1), 0.16, { sweep: 0.5, filter: { type: "lowpass", f0: 800, q: 0.7 } }),
			noise("lowpass", 600, E(0.005, 0.3, 0.1), 0.18),
		] },
		// the level is clear: a rising run into a chord (a stinger: the music ducks under it)
		levelClear: { volume: 0.9, gap: 400, priority: 3, pitch: null, layers: [
			L("triangle", 392, null, E(0.005, 0.2, 0.5), 0.3, { hold: 0.4, arp: { steps: [0, 4, 7, 12, 7, 12, 16, 19], rate: 11 } }),
			L("square", 784, null, E(0.005, 0.15, 0.3), 0.1, { hold: 0.3, arp: { steps: [0, 4, 7, 12, 7, 12, 16, 19], rate: 11 }, filter: { type: "lowpass", f0: 3000, q: 0.7 } }),
			L("sine", 392, null, E(0.05, 0.3, 0.6), 0.14, { at: 0.5, hold: 0.4 }),
			L("sine", 523.25, null, E(0.05, 0.3, 0.6), 0.12, { at: 0.5, hold: 0.4 }),
		] },
		// no lives left: a slow falling line over a low drone
		gameOver: { volume: 0.95, gap: 800, priority: 3, pitch: null, layers: [
			L("sawtooth", 330, null, E(0.01, 0.4, 0.5), 0.28, { hold: 1.0, arp: { steps: [0, -2, -5, -9, -12, -17], rate: 4.5 }, filter: { type: "lowpass", f0: 1500, f1: 250, q: 1, sweep: 1.8 } }),
			L("sine", 82, 55, E(0.02, 1.2, 0.4), 0.3, { sweep: 1.5 }),
		] },
		// a new record: a high, long, sparkling arpeggio
		newRecord: { volume: 0.9, gap: 800, priority: 3, pitch: null, layers: [
			L("triangle", 523.25, null, E(0.004, 0.2, 0.4), 0.28, { hold: 0.35, arp: { steps: [0, 7, 12, 16, 19, 24, 28, 31], rate: 14 } }),
			L("sine", 1046.5, null, E(0.004, 0.15, 0.4), 0.14, { at: 0.02, hold: 0.3, arp: { steps: [0, 7, 12, 16, 19, 24, 28, 31], rate: 14 }, tremolo: { rate: 9, depth: 0.5 } }),
			noise("highpass", 7000, E(0.05, 0.5, 0.3), 0.05, 0.7, { at: 0.3 }),
		] },
		// a menu button: a tiny tick
		uiClick: { volume: 0.5, gap: 40, priority: 1, pitch: null, layers: [
			L("sine", 1300, 900, E(0.001, 0.03, 0.02), 0.35, { sweep: 0.03 }),
			noise("highpass", 6000, E(0.0005, 0.008, 0.005), 0.06),
		] },
	};

	// what the game events are played as (lib/audioui.js reads this; the tests check that every sound exists)
	var EVENT_SOUNDS = {
		barHit: "barHit", blockHit: "blockHit", blockBroken: "blockBreak", steelHit: "steelClang",
		wallBounce: "wallBounce", launch: "launch", release: "release", catch: "catch",
		powerGood: "powerGood", powerBad: "powerBad", multiball: "multiball", extraLife: "extraLife",
		lifeLost: "lifeLost", levelClear: "levelClear", gameOver: "gameOver", newRecord: "newRecord",
		uiClick: "uiClick",
	};

	// seconds a layer lasts, from its start to the end of its release
	function layerDuration(l) {
		return (l.at || 0) + l.env.a + l.env.d + (l.hold || 0) + l.env.r;
	}
	function duration(layers) {
		var d = 0;
		layers.forEach(function (l) { d = Math.max(d, layerDuration(l)); });
		return d;
	}

	// the problems of a layer, as text (an empty list: valid)
	function checkLayer(l) {
		var p = [];
		function num(v, lo, hi, what) { if (typeof v !== "number" || !isFinite(v) || v < lo || v > hi) p.push(what + " out of range"); }
		if (WAVES.indexOf(l.wave) < 0) p.push("unknown wave " + l.wave);
		if (l.wave !== "noise") {
			num(l.f0, 20, 12000, "f0");
			if (l.f1 !== undefined) num(l.f1, 20, 12000, "f1");
		}
		if (!l.env) p.push("no envelope");
		else {
			num(l.env.a, 0, 2, "attack"); num(l.env.d, 0, 2, "decay"); num(l.env.s, 0, 1, "sustain"); num(l.env.r, 0, 2.5, "release");
		}
		num(l.gain, 0.001, 1, "gain");
		if (l.hold !== undefined) num(l.hold, 0, 2, "hold");
		if (l.at !== undefined) num(l.at, 0, 1, "at");
		if (l.sweep !== undefined) num(l.sweep, 0.005, 2.5, "sweep");
		if (l.detune !== undefined) num(l.detune, -1200, 1200, "detune");
		if (l.filter) {
			if (FILTERS.indexOf(l.filter.type) < 0) p.push("unknown filter " + l.filter.type);
			num(l.filter.f0, 20, 18000, "filter f0");
			if (l.filter.f1 !== undefined) num(l.filter.f1, 20, 18000, "filter f1");
			if (l.filter.q !== undefined) num(l.filter.q, 0.1, 20, "filter q");
		}
		if (l.vibrato) { num(l.vibrato.rate, 0.1, 40, "vibrato rate"); num(l.vibrato.depth, 0, 400, "vibrato depth"); }
		if (l.tremolo) { num(l.tremolo.rate, 0.1, 40, "tremolo rate"); num(l.tremolo.depth, 0, 1, "tremolo depth"); }
		if (l.arp) {
			if (!Array.isArray(l.arp.steps) || !l.arp.steps.length) p.push("arp without steps");
			else l.arp.steps.forEach(function (s) { num(s, -48, 48, "arp step"); });
			num(l.arp.rate, 1, 60, "arp rate");
		}
		return p;
	}

	// the problems of a whole entry
	function check(name, entry) {
		var p = [];
		function num(v, lo, hi, what) { if (typeof v !== "number" || !isFinite(v) || v < lo || v > hi) p.push(what + " out of range"); }
		num(entry.volume, 0.05, 1, "volume");
		num(entry.gap, 0, 2000, "gap");
		num(entry.priority, 1, 3, "priority");
		if ([null, "row", "speed"].indexOf(entry.pitch) < 0) p.push("unknown pitch rule " + entry.pitch);
		if (!Array.isArray(entry.layers) || !entry.layers.length) p.push("no layers");
		else {
			entry.layers.forEach(function (l, i) { checkLayer(l).forEach(function (t) { p.push("layer " + i + ": " + t); }); });
			if (duration(entry.layers) > MAX_DURATION) p.push("longer than " + MAX_DURATION + " s");
		}
		return p.map(function (t) { return name + ": " + t; });
	}

	// the theme palette of the effects (lib/themeaudio.js), applied on top of a catalog entry:
	//   wave   { from: to }   waveform per role, e.g. { sawtooth: "square" }
	//   pitch  semitones      every tonal layer moves by this much
	//   bright factor         every filter cutoff is multiplied by it
	//   env    factor         decay, release, hold, sweeps and arpeggio steps get this much longer (shorter below 1)
	//   noise  factor         gain of the noise layers
	//   gain   factor         gain of the tonal layers
	//   vibrato { rate, depth }  added to the tonal layers that have none (optional)
	var NEUTRAL = { wave: {}, pitch: 0, bright: 1, env: 1, noise: 1, gain: 1 };
	function clampHz(f, lo, hi) { return Math.max(lo, Math.min(hi, f)); }
	function applyPalette(layers, pal) {
		var p = pal || NEUTRAL, k = Math.pow(2, (p.pitch || 0) / 12), env = p.env || 1, bright = p.bright || 1;
		layers.forEach(function (c) {
			var tonal = c.wave !== "noise";
			if (tonal) {
				if (p.wave && p.wave[c.wave]) c.wave = p.wave[c.wave];
				c.f0 = clampHz(c.f0 * k, 20, 12000);
				if (c.f1 !== undefined) c.f1 = clampHz(c.f1 * k, 20, 12000);
				c.gain = Math.max(0.001, Math.min(1, c.gain * (p.gain || 1)));
				if (p.vibrato && !c.vibrato) c.vibrato = { rate: p.vibrato.rate, depth: p.vibrato.depth };
			} else c.gain = Math.max(0.001, Math.min(1, c.gain * (p.noise || 1)));
			if (c.filter) {
				c.filter.f0 = clampHz(c.filter.f0 * (tonal ? k : 1) * bright, 20, 18000);
				if (c.filter.f1 !== undefined) c.filter.f1 = clampHz(c.filter.f1 * (tonal ? k : 1) * bright, 20, 18000);
				if (c.filter.sweep !== undefined) c.filter.sweep *= env;
			}
			if (env !== 1) {
				c.env.d *= env; c.env.r *= env;
				if (c.hold) c.hold *= env;
				if (c.sweep !== undefined) c.sweep *= env;
				if (c.at) c.at *= env;
				if (c.arp) c.arp.rate = clampHz(c.arp.rate / env, 1, 60);
			}
		});
		return layers;
	}

	// a catalog sound, ready for the engine. opts: row (block row), speed (ball speed factor), x (field x, -1..1);
	// palette: the theme palette above (optional).
	// Returns { name, key, volume, gap, priority, pan, duration, layers } (layers are copies, the tonal ones
	// scaled in pitch), or null for a name that is not in the catalog.
	function resolve(name, opts, palette) {
		var e = CATALOG.hasOwnProperty(name) ? CATALOG[name] : null;
		if (!e) return null;
		opts = opts || {};
		var ratio = 1, key = name;
		if (e.pitch === "row") { ratio = rowFreq(opts.row) / REF_FREQ; key = name + ":" + (Math.max(0, Math.floor(Number(opts.row)) || 0) % (SCALE.length * 2)); }
		else if (e.pitch === "speed") ratio = speedRatio(opts.speed);
		var layers = e.layers.map(function (l) {
			var c = JSON.parse(JSON.stringify(l));
			if (c.wave !== "noise" && ratio !== 1) {
				c.f0 *= ratio;
				if (c.f1 !== undefined) c.f1 *= ratio;
				if (c.filter) { c.filter.f0 *= ratio; if (c.filter.f1 !== undefined) c.filter.f1 *= ratio; }
			}
			return c;
		});
		if (palette) applyPalette(layers, palette);
		return { name: name, key: key, volume: e.volume, gap: e.gap, priority: e.priority, pan: panFromX(opts.x), duration: duration(layers), layers: layers };
	}

	var api = {
		CATALOG: CATALOG, EVENT_SOUNDS: EVENT_SOUNDS, REF_FREQ: REF_FREQ, SCALE: SCALE, WAVES: WAVES, FILTERS: FILTERS, MAX_DURATION: MAX_DURATION,
		NEUTRAL: NEUTRAL, applyPalette: applyPalette, midiFreq: midiFreq, rowFreq: rowFreq, speedRatio: speedRatio, panFromX: panFromX,
		layerDuration: layerDuration, duration: duration, check: check, resolve: resolve,
	};
	if (typeof module !== "undefined" && module.exports) module.exports = api;
	else root.Sounds = api;
})(typeof window !== "undefined" ? window : this);
