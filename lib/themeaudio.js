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
		// chiptune for the 2021 look: bright pulse lead and arpeggio, noise drums, fast (C major, 150 bpm)
		originale: {
			sfx: { wave: { sine: "square", triangle: "square", sawtooth: "square" }, pitch: 3, bright: 1.5, env: 0.8, noise: 1.2, gain: 0.6 },
			music: { song: "originale", calm: "originale-calm", instruments: {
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

	var DEFAULT = "oceano";

	// the palette of a theme; an unknown name gets the oceano one
	function palette(name) { return PALETTES.hasOwnProperty(name) ? PALETTES[name] : PALETTES[DEFAULT]; }
	function known(name) { return PALETTES.hasOwnProperty(name); }

	var api = { PALETTES: PALETTES, DEFAULT: DEFAULT, palette: palette, known: known };
	if (typeof module !== "undefined" && module.exports) module.exports = api;
	else root.ThemeAudio = api;
})(typeof window !== "undefined" ? window : this);
