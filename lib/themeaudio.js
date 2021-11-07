// The sound of each colour theme, as data (the keys are those of THEMES in lib/themes.js).
// A palette has two parts, both applied on top of the shared catalog and score, never as code branches:
//   sfx    timbre of the effects: wave map, pitch in semitones, filter brightness, envelope length,
//          noise and tone gain, optional vibrato (see Sounds.applyPalette in lib/sounds.js)
//   music  the songs of the theme in lib/music.js (song: the game, with its own key, tempo, sections and
//          layers; calm: the start and end screens), instrument overrides per voice (lib/music.js
//          INSTRUMENTS fields), drum kit overrides (gain, len, cut, noiseOnly) and swaps: the instrument
//          alternatives a level may use instead, at most one at a time ({ name, voice, instrument: fields
//          over the theme's own instrument }, see lib/musicversion.js)
// Pure, no Web Audio and no DOM: Node tests that every theme has a complete palette.
(function (root) {
	"use strict";

	function osc(wave, mult, detune, gain) { return { wave: wave, mult: mult, detune: detune, gain: gain }; }

	var PALETTES = {
		// classic synthwave: saw lead and arpeggio, punchy drums (D minor, 112 bpm)
		neon: {
			sfx: { wave: {}, pitch: 0, bright: 1, env: 1, noise: 1, gain: 1 },
			music: { song: "neon", calm: "neon-calm", instruments: {}, kit: {},
				swaps: [{ name: "square arp", voice: "arp", instrument: { osc: [osc("square", 1, -6, 0.38), osc("square", 1, 6, 0.38)] } }] },
		},
		// warm and slow: soft triangle and sine, major sevenths and suspensions (F major, 88 bpm), brushed drums
		tramonto: {
			sfx: { wave: { sawtooth: "triangle", square: "triangle" }, pitch: -2, bright: 0.7, env: 1.25, noise: 0.7, gain: 1.1 },
			music: { song: "tramonto", calm: "tramonto-calm",
				instruments: {
					bass: { gain: 0.36, env: { a: 0.01, d: 0.2, s: 0.6, r: 0.12 }, filter: { type: "lowpass", f0: 900, f1: 300, q: 1, sweep: 0.2 }, osc: [osc("triangle", 1, 0, 0.7), osc("sine", 0.5, 0, 0.6)] },
					arp: { gain: 0.2, env: { a: 0.006, d: 0.14, s: 0.3, r: 0.25 }, filter: { type: "lowpass", f0: 2600, f1: 1000, q: 1, sweep: 0.2 }, osc: [osc("triangle", 1, -4, 0.55), osc("sine", 2, 4, 0.3)] },
					pad: { gain: 0.1, env: { a: 0.8, d: 0.5, s: 0.8, r: 1.2 }, filter: { type: "lowpass", f0: 800, q: 0.7 }, osc: [osc("triangle", 1, -7, 0.5), osc("sine", 1, 7, 0.5)] },
					lead: { gain: 0.22, env: { a: 0.04, d: 0.15, s: 0.65, r: 0.4 }, filter: { type: "lowpass", f0: 2500, q: 0.7 }, vibrato: { rate: 4.5, depth: 14 }, osc: [osc("sine", 1, 0, 0.7), osc("triangle", 2, 0, 0.18)] },
					bell: { gain: 0.3, env: { a: 0.006, d: 0.8, s: 0, r: 0.8 }, osc: [osc("sine", 1, 0, 0.7), osc("sine", 3, 0, 0.12)] },
				},
				kit: { kick: { gain: 0.8, len: 1.2 }, snare: { gain: 0.55, len: 1.3, cut: 0.7 }, hat: { gain: 0.5, cut: 0.8 }, open: { gain: 0.5, cut: 0.8 } },
				swaps: [{ name: "triangle lead", voice: "lead", instrument: { osc: [osc("triangle", 1, 0, 0.65), osc("sine", 2, 0, 0.15)] } }] },
		},
		// airy and deep: chorus-like wide pads, a deep sine bass, a slow arpeggio, soft drums (E dorian, 80 bpm)
		oceano: {
			sfx: { wave: { sawtooth: "sine", square: "triangle" }, pitch: -5, bright: 0.6, env: 1.2, noise: 0.8, gain: 1.1, vibrato: { rate: 4, depth: 10 } },
			music: { song: "oceano", calm: "oceano-calm", instruments: {
					bass: { gain: 0.4, env: { a: 0.02, d: 0.3, s: 0.7, r: 0.2 }, filter: { type: "lowpass", f0: 500, q: 0.7 }, osc: [osc("sine", 1, 0, 0.9), osc("sine", 0.5, 0, 0.5)] },
					arp: { gain: 0.2, env: { a: 0.01, d: 0.3, s: 0.2, r: 0.6 }, filter: { type: "lowpass", f0: 3000, f1: 800, q: 1, sweep: 0.4 }, osc: [osc("sine", 1, -5, 0.5), osc("triangle", 1, 5, 0.4)] },
					pad: { gain: 0.085, env: { a: 1.1, d: 0.6, s: 0.8, r: 1.8 }, filter: { type: "lowpass", f0: 750, q: 0.7 }, osc: [osc("sawtooth", 1, -18, 0.4), osc("sawtooth", 1, 18, 0.4), osc("sine", 0.5, 0, 0.5)] },
					lead: { gain: 0.2, env: { a: 0.05, d: 0.2, s: 0.7, r: 0.5 }, filter: { type: "lowpass", f0: 2200, q: 0.7 }, vibrato: { rate: 3.5, depth: 16 }, osc: [osc("sine", 1, 0, 0.8), osc("triangle", 1, 7, 0.2)] },
					bell: { gain: 0.28, env: { a: 0.01, d: 0.9, s: 0, r: 1 }, osc: [osc("sine", 1, 0, 0.7), osc("sine", 2, 6, 0.2)] },
				},
				kit: { kick: { gain: 0.75, len: 1.4 }, snare: { gain: 0.5, len: 1.6, cut: 0.6 }, hat: { gain: 0.45, len: 1.5, cut: 0.7 }, open: { gain: 0.5, len: 1.4, cut: 0.7 } },
				swaps: [{ name: "glass arp", voice: "arp", instrument: { osc: [osc("sine", 1, 0, 0.6), osc("sine", 3, 4, 0.12)] } }] },
		},
		// old terminal: square waves only, very short envelopes, an ostinato in 7/8 (G phrygian, 138 bpm)
		fosforo: {
			sfx: { wave: { sine: "square", triangle: "square", sawtooth: "square" }, pitch: -7, bright: 1.2, env: 0.55, noise: 0.5, gain: 0.55 },
			music: { song: "fosforo", calm: "fosforo-calm", instruments: {
					bass: { gain: 0.26, env: { a: 0.002, d: 0.06, s: 0.5, r: 0.03 }, filter: { type: "lowpass", f0: 1200, q: 0.7 }, osc: [osc("square", 1, 0, 0.7)] },
					arp: { gain: 0.15, env: { a: 0.001, d: 0.04, s: 0.1, r: 0.02 }, filter: { type: "lowpass", f0: 5000, q: 0.7 }, osc: [osc("square", 1, 0, 0.8)] },
					pad: { gain: 0.045, env: { a: 0.05, d: 0.2, s: 0.7, r: 0.2 }, filter: { type: "lowpass", f0: 1800, q: 0.7 }, osc: [osc("square", 1, 0, 0.8)] },
					lead: { gain: 0.14, env: { a: 0.002, d: 0.05, s: 0.6, r: 0.04 }, filter: { type: "lowpass", f0: 4500, q: 0.7 }, osc: [osc("square", 1, 0, 0.8)] },
					bell: { gain: 0.18, env: { a: 0.001, d: 0.08, s: 0, r: 0.04 }, osc: [osc("square", 1, 0, 0.8)] },
				},
				kit: { kick: { gain: 0.85, len: 0.6 }, snare: { gain: 0.7, len: 0.6, noiseOnly: true }, hat: { gain: 0.7, len: 0.7, cut: 1.1 }, open: { gain: 0.6, len: 0.5 } },
				swaps: [{ name: "octave arp", voice: "arp", instrument: { osc: [osc("square", 1, 0, 0.6), osc("square", 2, 0, 0.2)] } }] },
		},
		// chiptune: bright pulse lead and arpeggio, noise drums, fast (C major, 150 bpm)
		arcade: {
			sfx: { wave: { sine: "square", triangle: "square", sawtooth: "square" }, pitch: 3, bright: 1.5, env: 0.8, noise: 1.2, gain: 0.6 },
			music: { song: "arcade", calm: "arcade-calm", instruments: {
					bass: { gain: 0.28, env: { a: 0.002, d: 0.08, s: 0.5, r: 0.04 }, filter: { type: "lowpass", f0: 1600, q: 0.7 }, osc: [osc("square", 1, 0, 0.6), osc("square", 0.5, 0, 0.4)] },
					arp: { gain: 0.16, env: { a: 0.001, d: 0.06, s: 0.2, r: 0.04 }, filter: { type: "lowpass", f0: 7000, q: 0.7 }, osc: [osc("square", 1, 0, 0.6), osc("square", 2, 8, 0.25)] },
					pad: { gain: 0.05, env: { a: 0.08, d: 0.2, s: 0.7, r: 0.25 }, filter: { type: "lowpass", f0: 2200, q: 0.7 }, osc: [osc("square", 1, -5, 0.5), osc("square", 1, 5, 0.5)] },
					lead: { gain: 0.16, env: { a: 0.002, d: 0.08, s: 0.65, r: 0.08 }, filter: { type: "lowpass", f0: 6000, q: 0.7 }, vibrato: { rate: 6, depth: 10 }, osc: [osc("square", 1, 0, 0.8)] },
					bell: { gain: 0.2, env: { a: 0.001, d: 0.15, s: 0, r: 0.1 }, osc: [osc("square", 1, 0, 0.6), osc("square", 2, 0, 0.2)] },
				},
				kit: { kick: { gain: 0.9, len: 0.7 }, snare: { gain: 0.8, len: 0.8, cut: 1.4, noiseOnly: true }, hat: { gain: 1.2, len: 0.8, cut: 1.2 }, open: { gain: 1.1, len: 0.7, cut: 1.2 } },
				swaps: [{ name: "triangle lead", voice: "lead", instrument: { gain: 0.2, osc: [osc("triangle", 1, 0, 0.9)] } }] },
		},
	};

	var DEFAULT = "neon";

	// the palette of a theme; an unknown name gets the neon one
	function palette(name) { return PALETTES.hasOwnProperty(name) ? PALETTES[name] : PALETTES[DEFAULT]; }
	function known(name) { return PALETTES.hasOwnProperty(name); }

	var api = { PALETTES: PALETTES, DEFAULT: DEFAULT, palette: palette, known: known };
	if (typeof module !== "undefined" && module.exports) module.exports = api;
	else root.ThemeAudio = api;
})(typeof window !== "undefined" ? window : this);
