// Music as text. A score is plain text that this file parses into timed events; the engine
// (lib/audio.js) plays the events with synthesised voices. No audio files, no libraries, and the
// parser is pure (no Web Audio, no DOM), so Node tests it.
//
// SCORE LANGUAGE (one song per `song` block; a # after a space, or at the start of a line, begins a comment; C#4 is a note)
//
//   song NAME            starts a song
//   from NAME            right after `song`: the song reuses the sections, key, grid, tempo, track voices and
//                        vary lines of NAME (a song above) and gives its own order; tempo, keep, voice, gain
//                        and order may follow. Layer lines are not inherited: such a song plays every track.
//   tempo BPM            beats per minute, 40..220
//   steps N              steps per beat (default 4: a step is a sixteenth note)
//   bar N                steps per bar (default 16: four beats; 14 is a bar of 7/8)
//   key ROOT MODE        the scale: ROOT is a note letter with an optional # or b, MODE one of
//                        major minor harmonic dorian phrygian lydian mixolydian
//   section NAME         starts a section: the chords and tracks below belong to it, until the next section
//   chords SYMBOLS       the harmony of the section, one chord a bar unless a :LENGTH in steps is given
//                        (Am, F, C7, Fmaj7, Dm7, Csus4, C7sus4, Aadd9, Em9, A/G: see CHORDS). Optional; the
//                        variation pass uses it. Symbols may go on over the next lines.
//   track NAME [VOICE]   starts a track of the section; the pattern follows on the next lines until the next
//                        directive. VOICE is an instrument of INSTRUMENTS (default: the voice the track had in
//                        an earlier section, else NAME); the voice "drums" reads drum letters instead of notes.
//                        A track a section does not mention is silent in that section.
//   order NAME...        the sections in playing order; a section may come back. Default: as declared.
//   order LABEL: NAME... another order of the same sections, up to four per song, each with its own LABEL (a
//                        capital letter; an order without a label is A). The first order line is the song as
//                        written; the others are versions a level may play instead (lib/musicversion.js).
//   hook SECTION TRACK BARS...   the main motif of the song: TRACK of SECTION states it at these bars (counted
//                        from 1: a bar, or a range such as 1-2; every place has the same length). The variation
//                        pass never touches the notes of the hook, so it is heard as written every time.
//   alt NAME             an alternative hook a level may play instead; its pattern follows on the next lines,
//                        either one place long (the same at every place) or as long as all the places in turn
//   layer TRACK LEVEL    the track plays when the game intensity (0..3) is at least LEVEL. A song without
//                        layer lines plays every track at any intensity.
//   bright F0 F1 F2 F3   filter brightness of the melodic voices at each intensity (default 1 1 1.1 1.5)
//   vary TRACK AMOUNT RULE...   how the track changes when its section comes back (see VARIATION)
//   keep TRACK...        only these tracks play
//   voice TRACK VOICE    the track plays with another instrument in this song
//   gain TRACK FACTOR    the velocities of the track are multiplied by FACTOR (0..1)
//
// PATTERN TOKENS, separated by spaces (all lengths are in steps)
//   C4  F#3  Bb2:4    a note: letter A-G, optional # or b, octave -1..9, optional :LENGTH (default 1)
//   A3+C4+E4:16       a chord: notes joined with +
//   .   .:4           a rest (default 1)
//   E4@0.6            velocity 0..1 after the length: E4:2@0.6 (default 1)
//   k s h o           drum letters (kick, snare, hat, open hat); k+h:2 plays two together
//   |                 a bar line: the steps since the last one must fill the bar exactly
//   [ ... ]x4         repeats what is inside four times (groups can nest)
//
// Every track (and the chords) of a section must have the same number of bars. The song plays its
// order and loops from the end back to the start.
//
// VARIATION. The first time a section plays it is exactly as written. Every later time (a section that comes
// back in the order, and every section on the next passes of the loop) each vary line rewrites its track
// from the written notes, with a generator seeded by (song, section, track, how many times the section has
// played): the same pass of the same song always sounds the same. AMOUNT (0..1) is the chance per note
// (per bar for rotate and fill) that a rule is tried:
//   passing     a note followed by a third (3 or 4 semitones away) gives its last part to the tone between
//   neighbour   a long note (4 steps or more) dips to the tone above or below and comes back
//   octave      the note moves an octave, inside the range of the track
//   anticipate  a note on a beat starts one step early, when that step is free
//   approach    the last note of a bar becomes a step next to the first note of the next bar
//   rotate      the notes of a bar keep their rhythm and pass their pitches round (arpeggios)
//   fill        drums: the last beat (or two) of the section's last bar, and less often of every fourth
//               bar, becomes one of the FILLS
//   ghost       drums: soft extra hits on empty off-beat sixteenths
// A new pitch must belong to the key's scale or to the chord at its step, and stay inside the RANGES of the voice,
// or the change is not made; an octave move never leaves a leap wider than an octave. The last note of a section
// (its cadence), the bass notes on the first step of a bar and the notes of the hook never change. A version of
// a song (lib/musicversion.js) adds its own salt to the seed, so its repeats differ from another version's.
//
// parse(text) -> { order: [name...], songs: { name: song } }; a song is
//   { name, tempo, stepsPerBeat, stepsPerBar, bars, stepDur, barDur, loopDuration, tracks: [{ name, voice }],
//     layers: { track: level }, layered, gains, vary: { track: { amount, rules } }, key: { root, mode, pcs },
//     bright: [4], sections: { name: { name, bars, tracks: { track: [step events] }, chords } },
//     plan: [{ section, startBar, bars, occurrence, count }], orders: [{ label, names }],
//     hook: null | { section, track, places: [start step], steps, written: [[step events]], alts: [{ name, places }] },
//     events }
// `events` is the first pass of the loop, as written; passEvents(song, n) is the pass n, varied. An event is
// { time, duration, freq, midi, track, voice, velocity, bar, step, drum, layer, section, entry, pass, chord }
// sorted by time (seconds from the start of the loop). `freq` is 0 for a drum, whose `drum` is
// "kick" | "snare" | "hat" | "open". A malformed score throws an Error whose message starts with the line number.
(function (root) {
	"use strict";

	var NOTE_INDEX = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
	var DRUM_LETTERS = { k: "kick", s: "snare", h: "hat", o: "open" };
	var MAX_STEPS = 4096;                        // longest section track, in steps
	var LEVELS = 4;                              // game intensities 0..3
	var BRIGHT = [1, 1, 1.1, 1.5];

	// the scales, as semitones above the root
	var MODES = {
		major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10], harmonic: [0, 2, 3, 5, 7, 8, 11],
		dorian: [0, 2, 3, 5, 7, 9, 10], phrygian: [0, 1, 3, 5, 7, 8, 10], lydian: [0, 2, 4, 6, 7, 9, 11],
		mixolydian: [0, 2, 4, 5, 7, 9, 10],
	};
	// chord qualities, as semitones above the root
	var CHORDS = {
		"": [0, 4, 7], m: [0, 3, 7], "5": [0, 7], "6": [0, 4, 7, 9], m6: [0, 3, 7, 9], "7": [0, 4, 7, 10],
		maj7: [0, 4, 7, 11], m7: [0, 3, 7, 10], sus2: [0, 2, 7], sus4: [0, 5, 7], "7sus4": [0, 5, 7, 10],
		dim: [0, 3, 6], add9: [0, 4, 7, 2], madd9: [0, 3, 7, 2], m9: [0, 3, 7, 10, 2], maj9: [0, 4, 7, 11, 2],
	};
	// the comfortable MIDI range of each melodic voice: the notes of every song and of every version stay inside
	var RANGES = { bass: [28, 60], arp: [48, 88], pad: [45, 79], lead: [55, 91], bell: [52, 96] };
	// the variation rules and the kind of track they work on
	var RULES = {
		passing: "notes", neighbour: "notes", octave: "notes", anticipate: "notes", approach: "notes", rotate: "notes",
		fill: "drums", ghost: "drums",
	};
	// drum fills, one beat (four steps) each, in the drum letters of the patterns; a fill of two beats joins two
	var FILLS = ["s s s s", "s . s s", "k s k s", "s s k s", "k . s k+s", ". s s s"];

	// MIDI number of a note name such as "A4", "C#3", "Bb2" (A4 = 69); null when it is not a note
	function noteMidi(name) {
		var m = /^([A-G])([#b]?)(-?\d)$/.exec(name);
		if (!m) return null;
		return 12 * (Number(m[3]) + 1) + NOTE_INDEX[m[1]] + (m[2] === "#" ? 1 : m[2] === "b" ? -1 : 0);
	}
	function midiFreq(midi) { return 440 * Math.pow(2, (midi - 69) / 12); }
	// frequency in Hz of a note name (A4 = 440); null when it is not a note
	function noteFreq(name) { var m = noteMidi(name); return m === null ? null : midiFreq(m); }
	function pc(midi) { return ((midi % 12) + 12) % 12; }
	function pcOf(letter, acc) { return pc(NOTE_INDEX[letter] + (acc === "#" ? 1 : acc === "b" ? -1 : 0)); }

	// pitch classes of a chord symbol ("Am", "Fmaj7", "A/G"); null when it is not a chord
	function chordPcs(sym) {
		var m = /^([A-G])([#b]?)([a-z0-9]*)(?:\/([A-G])([#b]?))?$/.exec(sym);
		if (!m || !CHORDS.hasOwnProperty(m[3])) return null;
		var r = pcOf(m[1], m[2]);
		var pcs = CHORDS[m[3]].map(function (i) { return (r + i) % 12; });
		if (m[4]) { var b = pcOf(m[4], m[5]); if (pcs.indexOf(b) < 0) pcs.push(b); }
		return pcs;
	}

	// ---------- instruments (data) ----------
	// A melodic voice is a stack of oscillators (wave, mult of the note frequency, detune in cents,
	// gain) behind one envelope and filter. Layers have the format of lib/sounds.js.
	var INSTRUMENTS = {
		bass: { gain: 0.34, env: { a: 0.004, d: 0.14, s: 0.5, r: 0.06 },
			filter: { type: "lowpass", f0: 1800, f1: 380, q: 3, sweep: 0.18 },
			osc: [{ wave: "sawtooth", mult: 1, detune: 0, gain: 0.6 }, { wave: "square", mult: 0.5, detune: 0, gain: 0.5 }] },
		arp: { gain: 0.2, env: { a: 0.003, d: 0.09, s: 0.22, r: 0.1 },
			filter: { type: "lowpass", f0: 4200, f1: 1200, q: 2, sweep: 0.16 },
			osc: [{ wave: "sawtooth", mult: 1, detune: -6, gain: 0.5 }, { wave: "sawtooth", mult: 1, detune: 6, gain: 0.5 }] },
		bell: { gain: 0.3, env: { a: 0.004, d: 0.5, s: 0, r: 0.5 },
			osc: [{ wave: "sine", mult: 1, detune: 0, gain: 0.7 }, { wave: "triangle", mult: 2, detune: 3, gain: 0.25 }] },
		pad: { gain: 0.075, env: { a: 0.5, d: 0.4, s: 0.75, r: 0.9 },
			filter: { type: "lowpass", f0: 1100, q: 0.8 },
			osc: [{ wave: "sawtooth", mult: 1, detune: -9, gain: 0.5 }, { wave: "sawtooth", mult: 1, detune: 9, gain: 0.5 }] },
		lead: { gain: 0.22, env: { a: 0.02, d: 0.1, s: 0.6, r: 0.25 },
			filter: { type: "lowpass", f0: 3500, q: 0.8 }, vibrato: { rate: 5.5, depth: 12 },
			osc: [{ wave: "triangle", mult: 1, detune: 0, gain: 0.7 }, { wave: "sine", mult: 2, detune: 0, gain: 0.2 }] },
	};

	// the drum kit: each drum is a list of layers (lib/sounds.js format)
	var DRUMS = {
		kick: [
			{ wave: "sine", f0: 150, f1: 46, sweep: 0.11, env: { a: 0.001, d: 0.26, s: 0, r: 0.06 }, gain: 0.95 },
			{ wave: "noise", env: { a: 0.001, d: 0.012, s: 0, r: 0.01 }, gain: 0.12, filter: { type: "lowpass", f0: 600, q: 0.8 } },
		],
		snare: [
			{ wave: "noise", env: { a: 0.001, d: 0.15, s: 0, r: 0.05 }, gain: 0.45, filter: { type: "bandpass", f0: 1900, q: 0.8 } },
			{ wave: "triangle", f0: 220, f1: 160, sweep: 0.06, env: { a: 0.001, d: 0.09, s: 0, r: 0.03 }, gain: 0.35 },
		],
		hat: [
			{ wave: "noise", env: { a: 0.0005, d: 0.035, s: 0, r: 0.02 }, gain: 0.2, filter: { type: "highpass", f0: 7500, q: 0.7 } },
		],
		open: [
			{ wave: "noise", env: { a: 0.0005, d: 0.22, s: 0, r: 0.08 }, gain: 0.15, filter: { type: "highpass", f0: 7000, q: 0.7 } },
		],
	};

	// the layers that play one note: freq Hz, dur seconds (the envelope holds the sustain until the note ends),
	// velocity 0..1; bright (default 1) multiplies the filter frequencies
	function noteLayers(voice, freq, dur, velocity, instruments, bright) {
		var inst = (instruments || INSTRUMENTS)[voice];
		if (!inst) return [];
		var env = inst.env, hold = Math.max(0, dur - env.a - env.d), b = bright > 0 ? bright : 1;
		return inst.osc.map(function (o) {
			var l = {
				wave: o.wave, f0: freq * o.mult, detune: o.detune, env: { a: env.a, d: env.d, s: env.s, r: env.r },
				hold: hold, gain: inst.gain * o.gain * velocity,
			};
			if (inst.filter) {
				l.filter = { type: inst.filter.type, f0: Math.min(16000, inst.filter.f0 * b), q: inst.filter.q };
				if (inst.filter.f1 !== undefined) { l.filter.f1 = Math.min(16000, inst.filter.f1 * b); l.filter.sweep = inst.filter.sweep; }
			}
			if (inst.vibrato) l.vibrato = { rate: inst.vibrato.rate, depth: inst.vibrato.depth };
			return l;
		});
	}

	// the layers of one drum hit
	// kit (optional): per drum { gain, len, cut, noiseOnly } from a theme: gain and length factors, a filter
	// cutoff factor, and noiseOnly drops the tonal layers (a snare of pure noise)
	function drumLayers(drum, velocity, kit) {
		var d = DRUMS[drum];
		if (!d) return [];
		var k = (kit && kit[drum]) || {};
		return d.filter(function (l) { return !(k.noiseOnly && l.wave !== "noise"); }).map(function (l) {
			var c = JSON.parse(JSON.stringify(l));
			c.gain = Math.max(0.001, Math.min(1, c.gain * velocity * (k.gain || 1)));
			if (k.len) { c.env.d *= k.len; c.env.r *= k.len; if (c.sweep) c.sweep *= k.len; }
			if (k.cut && c.filter) c.filter.f0 *= k.cut;
			return c;
		});
	}

	// ---------- parser ----------
	function fail(line, text) { throw new Error("line " + line + ": " + text); }
	var NAME = /^[a-z][a-z0-9-]*$/;

	// body tokens of a track -> a tree of notes, rests, bar lines and groups
	function buildTree(tokens) {
		var top0 = { items: [] }, stack = [top0];
		tokens.forEach(function (t) {
			var top = stack[stack.length - 1];
			if (t.text === "[") {
				var g = { kind: "group", items: [], line: t.line, times: 1 };
				top.items.push(g);
				stack.push(g);
				return;
			}
			var close = /^\](?:x(\d+))?$/.exec(t.text);
			if (close) {
				if (stack.length === 1) fail(t.line, "] without [");
				var times = close[1] === undefined ? 1 : Number(close[1]);
				if (!(times >= 1 && times <= 256)) fail(t.line, "repeat count must be 1..256");
				stack.pop().times = times;
				return;
			}
			if (t.text === "|") { top.items.push({ kind: "bar", line: t.line }); return; }
			top.items.push(parseNote(t));
		});
		if (stack.length > 1) fail(stack[stack.length - 1].line, "[ without ]");
		return top0.items;
	}

	// "C4:2@0.5", "A3+C4+E4:16", ".:4", "k+h:2" -> { kind: "note", pitches: [text...], steps, explicit, velocity, line }
	function parseNote(t) {
		var m = /^([^:@]+)(?::(\d+))?(?:@(\d*\.?\d+))?$/.exec(t.text);
		if (!m) fail(t.line, "cannot read " + JSON.stringify(t.text));
		var steps = m[2] === undefined ? 1 : Number(m[2]);
		if (!(steps >= 1 && steps <= 256)) fail(t.line, "length must be 1..256 in " + JSON.stringify(t.text));
		var vel = m[3] === undefined ? 1 : Number(m[3]);
		if (!(vel > 0 && vel <= 1)) fail(t.line, "velocity must be above 0 and at most 1 in " + JSON.stringify(t.text));
		if (m[1] === ".") return { kind: "rest", steps: steps, explicit: m[2] !== undefined, line: t.line };
		return { kind: "note", pitches: m[1].split("+"), steps: steps, explicit: m[2] !== undefined, velocity: vel, line: t.line };
	}

	// the tree, repeats unrolled, as a flat list of notes and rests and bar lines
	function unroll(items, out) {
		items.forEach(function (it) {
			if (it.kind !== "group") { out.push(it); return; }
			for (var i = 0; i < it.times; i++) unroll(it.items, out);
		});
		return out;
	}

	// a bar line in a flat list: the steps since the last one must fill a bar
	function barLine(it, cursor, last, spb) {
		if (cursor % spb !== 0) fail(it.line, "the bar has " + (cursor % spb) + " steps, expected " + spb);
		if (cursor === last) fail(it.line, "empty bar");
	}

	// a track of a section -> { events: [{ start, len, midi, drum, velocity }] in steps, bars }
	function parseTrack(track, spb) {
		var flat = unroll(buildTree(track.tokens), []);
		var cursor = 0, events = [], lastBarLine = 0, isDrums = track.voice === "drums";
		flat.forEach(function (it) {
			if (it.kind === "bar") { barLine(it, cursor, lastBarLine, spb); lastBarLine = cursor; return; }
			if (it.kind === "note") {
				it.pitches.forEach(function (p) {
					var ev = { start: cursor, len: it.steps, midi: null, drum: null, velocity: it.velocity };
					if (isDrums) {
						if (!DRUM_LETTERS[p]) fail(it.line, JSON.stringify(p) + " is not a drum letter (k s h o)");
						ev.drum = DRUM_LETTERS[p];
					} else {
						var m = noteMidi(p);
						if (m === null) fail(it.line, JSON.stringify(p) + " is not a note");
						ev.midi = m;
					}
					events.push(ev);
				});
			}
			cursor += it.steps;
			if (cursor > MAX_STEPS) fail(it.line, "the song is longer than " + MAX_STEPS + " steps");
		});
		if (cursor === 0) fail(track.line, "track " + track.name + " is empty");
		if (cursor % spb !== 0) fail(track.line, "track " + track.name + " ends in the middle of a bar (" + (cursor % spb) + " of " + spb + " steps)");
		return { events: events, bars: cursor / spb };
	}

	// the chords of a section -> { chords: [{ start, len, symbol, pcs }], bars }; a chord lasts a bar unless :LENGTH
	function parseChords(c, spb) {
		var flat = unroll(buildTree(c.tokens), []), cursor = 0, out = [], lastBarLine = 0;
		flat.forEach(function (it) {
			if (it.kind === "bar") { barLine(it, cursor, lastBarLine, spb); lastBarLine = cursor; return; }
			if (it.kind === "rest" || it.pitches.length !== 1) fail(it.line, "chords takes chord names only");
			var pcs = chordPcs(it.pitches[0]);
			if (!pcs) fail(it.line, JSON.stringify(it.pitches[0]) + " is not a chord");
			var len = it.explicit ? it.steps : spb;
			out.push({ start: cursor, len: len, symbol: it.pitches[0], pcs: pcs });
			cursor += len;
		});
		if (!out.length) fail(c.line, "chords needs at least one chord");
		if (cursor % spb !== 0) fail(c.line, "the chords end in the middle of a bar");
		return { chords: out, bars: cursor / spb };
	}

	function newSong(name, line) {
		return { name: name, tempo: 0, stepsPerBeat: 4, stepsPerBar: 16, line: line, from: null, key: null, bright: null,
			raw: [], order: null, orderLines: [], hookLine: null, alts: [], layerLines: [], varyLines: [], voiceLines: [], gainLines: [],
			keep: null, started: false };
	}

	// one directive line of a song (everything but tracks, chords and pattern lines)
	function songLine(s, word, rest, line, songs) {
		var parts = rest ? rest.split(/\s+/) : [];
		if (word === "from") {
			if (s.started) fail(line, "from must come right after song");
			if (!songs[rest] || rest === s.name) fail(line, "from needs a song defined above, not " + JSON.stringify(rest));
			s.from = rest;
		} else if (word === "key") {
			var m = /^([A-G])([#b]?)\s+([a-z]+)$/.exec(rest);
			if (!m || !MODES[m[3]]) fail(line, "key needs a root and a mode (" + Object.keys(MODES).join(" ") + ")");
			var r = pcOf(m[1], m[2]);
			s.key = { root: m[1] + m[2], mode: m[3], pcs: MODES[m[3]].map(function (i) { return (r + i) % 12; }) };
		} else if (word === "order") {
			var label = "A", lm = /^([A-Z]):$/.exec(parts[0] || "");
			if (lm) { label = lm[1]; parts = parts.slice(1); }
			else if (/:$/.test(parts[0] || "")) fail(line, "an order label is one capital letter and a colon (B:)");
			if (!parts.length) fail(line, "order needs section names");
			if (s.orderLines.some(function (o) { return o.label === label; })) fail(line, "order " + label + " is given twice");
			if (s.orderLines.length >= MAX_ORDERS) fail(line, "a song has at most " + MAX_ORDERS + " orders");
			var names = parts.map(function (n) { return { name: n, line: line }; });
			s.orderLines.push({ label: label, names: names, line: line });
			if (!s.order) s.order = names;
		} else if (word === "hook") {
			if (s.hookLine) fail(line, "the song already has a hook");
			if (parts.length < 3) fail(line, "hook needs a section, a track and the bars where it is stated");
			var places = parts.slice(2).map(function (b) {
				var r = /^(\d+)(?:-(\d+))?$/.exec(b);
				if (!r) fail(line, "hook bars are numbers from 1 or ranges such as 1-2, not " + JSON.stringify(b));
				var from = Number(r[1]), to = r[2] === undefined ? from : Number(r[2]);
				if (from < 1 || to < from) fail(line, "hook bars are numbers from 1 or ranges such as 1-2, not " + JSON.stringify(b));
				return { from: from - 1, bars: to - from + 1 };
			});
			if (!places.every(function (p) { return p.bars === places[0].bars; })) fail(line, "every place of the hook has the same length");
			s.hookLine = { section: parts[0], track: parts[1], places: places, line: line };
		} else if (word === "layer") {
			if (parts.length !== 2 || !/^[0-3]$/.test(parts[1])) fail(line, "layer needs a track and a level 0..3");
			s.layerLines.push({ track: parts[0], level: Number(parts[1]), line: line });
		} else if (word === "vary") {
			var amt = Number(parts[1]);
			if (parts.length < 3 || !(amt >= 0 && amt <= 1)) fail(line, "vary needs a track, an amount 0..1 and rules");
			parts.slice(2).forEach(function (r) { if (!RULES[r]) fail(line, "unknown rule " + r + " (" + Object.keys(RULES).join(" ") + ")"); });
			s.varyLines.push({ track: parts[0], amount: amt, rules: parts.slice(2), line: line });
		} else if (word === "voice") {
			if (parts.length !== 2) fail(line, "voice needs a track and a voice");
			s.voiceLines.push({ track: parts[0], voice: parts[1], line: line });
		} else if (word === "gain") {
			var g = Number(parts[1]);
			if (parts.length !== 2 || !(g > 0 && g <= 1)) fail(line, "gain needs a track and a factor above 0 and at most 1");
			s.gainLines.push({ track: parts[0], gain: g, line: line });
		} else if (word === "keep") {
			if (!parts.length) fail(line, "keep needs track names");
			s.keep = { tracks: parts, line: line };
		} else if (word === "bright") {
			var b = parts.map(Number);
			if (b.length !== LEVELS || !b.every(function (x) { return x > 0 && x <= 4; })) fail(line, "bright needs four factors above 0");
			s.bright = b;
		}
	}
	var SONG_WORDS = { from: 1, key: 1, order: 1, hook: 1, layer: 1, vary: 1, voice: 1, gain: 1, keep: 1, bright: 1 };
	var MAX_ORDERS = 4;

	function parse(text) {
		var songs = {}, order = [], song = null, section = null, body = null;
		String(text).split(/\r?\n/).forEach(function (raw, i) {
			var line = i + 1, text1 = raw.replace(/(^|\s)#.*$/, "").trim();
			if (!text1) return;
			var word = text1.split(/\s+/)[0], rest = text1.slice(word.length).trim();
			if (word === "song") {
				if (!NAME.test(rest)) fail(line, "song needs a name (lowercase letters, digits, hyphens)");
				if (songs[rest]) fail(line, "song " + rest + " is defined twice");
				song = newSong(rest, line);
				songs[rest] = song; order.push(rest); section = null; body = null;
			} else if (word === "tempo" || word === "steps" || word === "bar") {
				if (!song) fail(line, word + " before any song");
				if (song.raw.length) fail(line, word + " must come before the tracks");
				if (word !== "tempo" && song.from) fail(line, "a song made from another keeps its grid");
				if (!/^\d+(\.\d+)?$/.test(rest)) fail(line, word + " needs a number");
				var v = Number(rest);
				if (word === "tempo") { if (v < 40 || v > 220) fail(line, "tempo must be 40..220"); song.tempo = v; }
				else if (word === "steps") { if (v !== Math.floor(v) || v < 1 || v > 12) fail(line, "steps must be a whole number 1..12"); song.stepsPerBeat = v; }
				else { if (v !== Math.floor(v) || v < 1 || v > 64) fail(line, "bar must be a whole number 1..64"); song.stepsPerBar = v; }
				song.started = true; body = null;
			} else if (SONG_WORDS[word]) {
				if (!song) fail(line, word + " before any song");
				songLine(song, word, rest, line, songs);
				song.started = true; body = null;
			} else if (word === "alt") {
				if (!song) fail(line, "alt before any song");
				if (!NAME.test(rest)) fail(line, "alt needs a name");
				if (song.alts.some(function (a) { return a.name === rest; })) fail(line, "alt " + rest + " is defined twice");
				body = { name: rest, tokens: [], line: line };
				song.alts.push(body);
				song.started = true;
			} else if (word === "section") {
				if (!song) fail(line, "section before any song");
				if (!NAME.test(rest)) fail(line, "section needs a name");
				if (song.raw.some(function (s) { return s.name === rest; })) fail(line, "section " + rest + " is defined twice");
				section = { name: rest, tracks: [], chords: null, line: line };
				song.raw.push(section);
				song.started = true; body = null;
			} else if (word === "track" || word === "chords") {
				if (!song) fail(line, word + " before any song");
				if (!section) {
					// tracks before any section line form one section, "main"
					section = { name: "main", tracks: [], chords: null, line: line };
					song.raw.push(section);
				}
				song.started = true;
				if (word === "chords") {
					if (section.chords) fail(line, "the section already has chords");
					body = section.chords = { tokens: [], line: line };
					if (rest) pushTokens(body, rest, line);
					return;
				}
				var parts = rest.split(/\s+/);
				if (!NAME.test(parts[0] || "")) fail(line, "track needs a name");
				if (parts.length > 2) fail(line, "track takes a name and an optional voice");
				if (section.tracks.some(function (t) { return t.name === parts[0]; })) fail(line, "track " + parts[0] + " is defined twice");
				body = { name: parts[0], voice: parts[1] || null, tokens: [], line: line };
				section.tracks.push(body);
			} else {
				if (!body) fail(line, "unexpected text outside a track: " + JSON.stringify(text1));
				pushTokens(body, text1, line);
			}
		});
		if (!order.length) throw new Error("line 1: no song in the score");
		order.forEach(function (name) { finalize(songs[name], songs); });
		return { order: order, songs: songs };
	}

	// brackets can touch their neighbours: "[A4" and "A4]x2" are read as separate tokens
	function pushTokens(body, text, line) {
		text.replace(/\[/g, " [ ").replace(/\](x\d+)?/g, " ]$1 ").split(/\s+/).forEach(function (w) {
			if (w) body.tokens.push({ text: w, line: line });
		});
	}

	// a parsed song: sections, tracks, plan and the first pass of events
	function finalize(s, songs) {
		var src = s.from ? songs[s.from] : null;
		if (src) {
			if (!s.tempo) s.tempo = src.tempo;
			s.stepsPerBeat = src.stepsPerBeat; s.stepsPerBar = src.stepsPerBar;
			if (!s.key) s.key = src.key;
			if (!s.bright) s.bright = src.bright;
		}
		if (!s.tempo) fail(s.line, "song " + s.name + " has no tempo");
		var spb = s.stepsPerBar, sections = {}, declared = [], voices = {}, names = [];
		if (src) {
			src.sectionNames.forEach(function (n) { sections[n] = src.sections[n]; declared.push(n); });
			src.allTracks.forEach(function (t) { voices[t.name] = t.voice; names.push(t.name); });
		}
		if (!src && !s.raw.length) fail(s.line, "song " + s.name + " has no tracks");
		s.raw.forEach(function (sec) {
			if (sections[sec.name]) fail(sec.line, "section " + sec.name + " is defined twice");
			if (!sec.tracks.length) fail(sec.line, "section " + sec.name + " has no tracks");
			var out = { name: sec.name, bars: undefined, tracks: {}, chords: null };
			sec.tracks.forEach(function (t) {
				var v = t.voice || voices[t.name] || t.name;
				if (v !== "drums" && !INSTRUMENTS[v]) fail(t.line, "unknown voice " + v);
				if (voices[t.name] && voices[t.name] !== v) fail(t.line, "track " + t.name + " plays " + voices[t.name] + " in another section");
				if (!voices[t.name]) { voices[t.name] = v; names.push(t.name); }
				t.voice = v;
				var r = parseTrack(t, spb);
				if (out.bars === undefined) out.bars = r.bars;
				else if (r.bars !== out.bars) fail(t.line, "track " + t.name + " has " + r.bars + " bars, the others have " + out.bars);
				out.tracks[t.name] = r.events;
			});
			if (sec.chords) {
				var c = parseChords(sec.chords, spb);
				if (c.bars !== out.bars) fail(sec.chords.line, "the chords of " + sec.name + " have " + c.bars + " bars, the tracks have " + out.bars);
				out.chords = c.chords;
			}
			sections[sec.name] = out; declared.push(sec.name);
		});
		function known(t, line) { if (!voices[t]) fail(line, "no track " + t + " in song " + s.name); }

		// the tracks of this song: kept ones, with their voice
		var playing = names.slice();
		if (s.keep) { s.keep.tracks.forEach(function (t) { known(t, s.keep.line); }); playing = names.filter(function (t) { return s.keep.tracks.indexOf(t) >= 0; }); }
		var voiceOf = {};
		names.forEach(function (t) { voiceOf[t] = voices[t]; });
		s.voiceLines.forEach(function (l) {
			known(l.track, l.line);
			if ((l.voice === "drums") !== (voices[l.track] === "drums") || (l.voice !== "drums" && !INSTRUMENTS[l.voice])) fail(l.line, "track " + l.track + " cannot play " + l.voice);
			voiceOf[l.track] = l.voice;
		});
		var layers = {}, gains = {}, vary = {};
		s.layerLines.forEach(function (l) { known(l.track, l.line); layers[l.track] = l.level; });
		s.gainLines.forEach(function (l) { known(l.track, l.line); gains[l.track] = l.gain; });
		if (src) Object.keys(src.vary).forEach(function (t) { vary[t] = src.vary[t]; });
		s.varyLines.forEach(function (l) {
			known(l.track, l.line);
			var drums = voices[l.track] === "drums";
			l.rules.forEach(function (r) { if ((RULES[r] === "drums") !== drums) fail(l.line, "rule " + r + " does not apply to track " + l.track); });
			vary[l.track] = { amount: l.amount, rules: l.rules };
		});

		// the plan: every section of the order, where it starts and how many times it has come
		var orderNames = s.order ? s.order : (src && !s.raw.length ? src.plan.map(function (p) { return { name: p.section }; }) : declared.map(function (n) { return { name: n }; }));
		var plan = makePlan(sections, orderNames, s);
		s.orders = s.orderLines.length ? s.orderLines.map(function (o) {
			makePlan(sections, o.names, s);
			return { label: o.label, names: o.names.map(function (n) { return n.name; }) };
		}) : [{ label: "A", names: orderNames.map(function (n) { return n.name; }) }];
		s.hook = s.hookLine ? makeHook(s.hookLine, s.alts, sections, voices, spb) : null;
		if (!s.hookLine && s.alts.length) fail(s.alts[0].line, "alt needs a hook line in the song");

		s.stepDur = 60 / s.tempo / s.stepsPerBeat;
		s.barDur = s.stepDur * spb;
		s.bars = plan.reduce(function (n, p) { return n + p.bars; }, 0);
		s.loopDuration = s.bars * s.barDur;
		s.sections = sections;
		s.sectionNames = declared;
		s.allTracks = names.map(function (t) { return { name: t, voice: voices[t] }; });
		s.tracks = playing.map(function (t) { return { name: t, voice: voiceOf[t] }; });
		s.layers = {};
		playing.forEach(function (t) { s.layers[t] = layers[t] || 0; });
		s.layered = s.layerLines.length > 0;
		s.gains = gains;
		s.vary = vary;
		s.bright = s.bright || BRIGHT.slice();
		s.plan = plan;
		["raw", "line", "order", "orderLines", "hookLine", "alts", "layerLines", "varyLines", "voiceLines", "gainLines", "keep", "started"].forEach(function (k) { delete s[k]; });
		s.events = passEvents(s, 0);
	}

	// the plan of an order: every section, where it starts (in bars) and how many times it has come
	function makePlan(sections, orderNames, s) {
		var counts = {}, seen = {}, plan = [], bar = 0;
		orderNames.forEach(function (o) {
			if (!sections[o.name]) fail(o.line || s.line, "no section " + o.name + " in song " + s.name);
			counts[o.name] = (counts[o.name] || 0) + 1;
		});
		orderNames.forEach(function (o) {
			seen[o.name] = seen[o.name] === undefined ? 0 : seen[o.name] + 1;
			plan.push({ section: o.name, startBar: bar, bars: sections[o.name].bars, occurrence: seen[o.name], count: counts[o.name] });
			bar += sections[o.name].bars;
		});
		return plan;
	}

	// the hook line and its alternatives -> { section, track, places (start steps), steps (length of a place),
	// written: the notes at each place (steps from the place), alts: [{ name, places: the notes at each place }] }
	function makeHook(h, alts, sections, voices, spb) {
		var sec = sections[h.section];
		if (!sec) fail(h.line, "no section " + h.section + " for the hook");
		if (!sec.tracks[h.track]) fail(h.line, "no track " + h.track + " in section " + h.section);
		if (voices[h.track] === "drums") fail(h.line, "a hook is made of notes, not drums");
		var len = h.places[0].bars * spb;
		h.places.forEach(function (p) { if (p.from + p.bars > sec.bars) fail(h.line, "the hook goes past the end of section " + h.section); });
		var starts = h.places.map(function (p) { return p.from * spb; });
		function cut(evs, at) {
			return evs.filter(function (e) { return e.start >= at && e.start < at + len; }).map(function (e) {
				return { start: e.start - at, len: Math.min(e.len, at + len - e.start), midi: e.midi, drum: null, velocity: e.velocity };
			});
		}
		var out = { section: h.section, track: h.track, places: starts, steps: len, alts: [] };
		out.written = starts.map(function (at) { return cut(sec.tracks[h.track], at); });
		alts.forEach(function (a) {
			var r = parseTrack({ name: a.name, voice: voices[h.track], tokens: a.tokens, line: a.line }, spb);
			if (r.bars !== h.places[0].bars && r.bars !== h.places[0].bars * starts.length) {
				fail(a.line, "alt " + a.name + " has " + r.bars + " bars: the hook has " + h.places[0].bars + " a place, " + starts.length + " places");
			}
			var each = r.bars === h.places[0].bars && starts.length > 1;
			out.alts.push({ name: a.name, places: starts.map(function (at, i) { return cut(r.events, each ? 0 : i * len); }) });
		});
		return out;
	}

	// ---------- variation ----------
	// a seed from text (FNV-1a) and a xorshift generator of numbers in [0, 1)
	function seedOf(text) {
		var h = 2166136261;
		for (var i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
		return (h >>> 0) || 1;
	}
	function randomFrom(seed) {
		var x = seed >>> 0 || 1;
		return function () {
			x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0;
			return x / 4294967296;
		};
	}

	function chordAt(sec, step) {
		if (!sec.chords) return null;
		for (var i = 0; i < sec.chords.length; i++) { var c = sec.chords[i]; if (step >= c.start && step < c.start + c.len) return c.pcs; }
		return null;
	}
	function byStart(list) {
		return list.map(function (e, i) { return { e: e, i: i }; })
			.sort(function (a, b) { return a.e.start - b.e.start || a.i - b.i; })
			.map(function (x) { return x.e; });
	}

	// the drum rules: fills at the ends of bars and ghost notes
	function drumFills(out, o, rnd) {
		var bars = o.steps / o.spb;
		for (var b = 0; b < bars; b++) {
			var p = b === bars - 1 ? o.amount : (b % 4 === 3 ? o.amount / 2 : 0);
			if (!(p > 0) || rnd() >= p) continue;
			var w = o.spb >= 12 && rnd() < 0.35 ? 8 : 4, end = (b + 1) * o.spb, from = end - w;
			var tokens = (w === 8 ? FILLS[Math.floor(rnd() * FILLS.length)] + " " : "") + FILLS[Math.floor(rnd() * FILLS.length)];
			out = out.filter(function (e) { return e.start < from || e.start >= end; });
			tokens.split(" ").forEach(function (t, i) {
				if (t === ".") return;
				t.split("+").forEach(function (l) { out.push({ start: from + i, len: 1, midi: null, drum: DRUM_LETTERS[l], velocity: 0.5 + 0.5 * (i + 1) / w }); });
			});
		}
		return out;
	}
	function drumGhosts(out, o, rnd) {
		var onset = {}, drum = out.some(function (e) { return e.drum === "hat"; }) ? "hat" : "snare";
		out.forEach(function (e) { onset[e.start] = true; });
		for (var s = 1; s < o.steps; s += 2) {
			if (!onset[s] && rnd() < o.amount * 0.35) out.push({ start: s, len: 1, midi: null, drum: drum, velocity: 0.16 + 0.12 * rnd() });
		}
		return out;
	}

	// one track of one section, varied. o: { rules, amount, seed, voice, spb, spBeat, steps, scale (pcs),
	// harmony (chord pcs at a step, or null), range ([lo, hi] MIDI, optional), frozen (optional: true for a step
	// whose note must stay as written, the hook) }
	function varyTrack(evs, o) {
		var rnd = randomFrom(o.seed);
		var out = evs.map(function (e) { return { start: e.start, len: e.len, midi: e.midi, drum: e.drum, velocity: e.velocity }; });
		function has(r) { return o.rules.indexOf(r) >= 0; }
		if (o.voice === "drums") {
			if (has("fill")) out = drumFills(out, o, rnd);
			if (has("ghost")) out = drumGhosts(out, o, rnd);
			return byStart(out);
		}
		var scale = o.scale || [], free = !scale.length && !o.hasChords;
		function allowed(m, step) {
			if (o.range && (m < o.range[0] || m > o.range[1])) return false;
			var p = pc(m); return scale.indexOf(p) >= 0 || (o.harmony(step) || []).indexOf(p) >= 0;
		}
		// the nearest allowed pitch one or two semitones from m, going dir
		function stepFrom(m, dir, step) {
			for (var d = 1; d <= 2; d++) if (allowed(m + dir * d, step)) return m + dir * d;
			return null;
		}
		var count = {};
		out.forEach(function (e) { count[e.start] = (count[e.start] || 0) + 1; });
		var notes = byStart(out.filter(function (e) { return e.midi !== null && count[e.start] === 1; }));
		if (!notes.length) return byStart(out);
		var lo = Math.max(28, Math.min.apply(null, notes.map(function (n) { return n.midi; })) - 4);
		var hi = Math.min(96, Math.max.apply(null, notes.map(function (n) { return n.midi; })) + 4);
		if (o.range) { lo = Math.max(lo, o.range[0]); hi = Math.min(hi, o.range[1]); }
		var last = notes[notes.length - 1], touched = [], bass = o.voice === "bass";
		function frozen(n) { return !!o.frozen && (o.frozen(n.start) || o.frozen(n.start + n.len - 1)); }
		function locked(n) { return n === last || touched.indexOf(n) >= 0 || (bass && n.start % o.spb === 0) || frozen(n); }
		function add(e) { out.push(e); touched.push(e); }

		if (has("rotate")) {
			for (var b = 0; b * o.spb < o.steps; b++) {
				var inBar = notes.filter(function (n) { return Math.floor(n.start / o.spb) === b && !locked(n); });
				if (inBar.length < 3 || rnd() >= o.amount) continue;
				var r = 1 + Math.floor(rnd() * (inBar.length - 1));
				var moved = inBar.map(function (n, i) { return inBar[(i + r) % inBar.length].midi; });
				if (!free && !moved.every(function (m, i) { return allowed(m, inBar[i].start); })) continue;
				inBar.forEach(function (n, i) { n.midi = moved[i]; touched.push(n); });
			}
		}

		var tries = {
			passing: function (n, i) {
				var next = notes[i + 1];
				if (!next || next.start !== n.start + n.len || n.len < 2) return false;
				var d = next.midi - n.midi, dir = d > 0 ? 1 : -1;
				if (Math.abs(d) !== 3 && Math.abs(d) !== 4) return false;
				var h = n.len >= 4 ? 2 : 1, at = n.start + n.len - h, mid = stepFrom(n.midi, dir, at);
				if (mid === null || (mid - n.midi) * (next.midi - mid) <= 0) return false;
				n.len -= h;
				add({ start: at, len: h, midi: mid, drum: null, velocity: n.velocity * 0.8 });
				return true;
			},
			neighbour: function (n) {
				if (n.len < 4) return false;
				var a = Math.floor(n.len / 2), w = Math.max(1, Math.floor(n.len / 4)), rest = n.len - a - w;
				var nb = stepFrom(n.midi, rnd() < 0.5 ? 1 : -1, n.start + a);
				if (nb === null || !allowed(n.midi, n.start + a + w)) return false;
				var len = n.len;
				n.len = a;
				add({ start: n.start + a, len: w, midi: nb, drum: null, velocity: n.velocity * 0.75 });
				add({ start: n.start + a + w, len: len - a - w, midi: n.midi, drum: null, velocity: n.velocity * 0.85 });
				return rest > 0;
			},
			octave: function (n, i) {
				var ways = [], prev = notes[i - 1], next = notes[i + 1];
				// no leap wider than an octave to the notes on either side; the first note of a section stays where it is,
				// since the note before it belongs to another section
				if (i === 0) return false;
				function near(m) { return (!prev || Math.abs(m - prev.midi) <= 12) && (!next || Math.abs(next.midi - m) <= 12); }
				if (n.midi + 12 <= hi && near(n.midi + 12)) ways.push(12);
				if (n.midi - 12 >= lo && near(n.midi - 12)) ways.push(-12);
				if (!ways.length) return false;
				n.midi += ways[Math.floor(rnd() * ways.length)];
				return true;
			},
			anticipate: function (n) {
				var s = n.start;
				if (s === 0 || s % o.spBeat !== 0 || !allowed(n.midi, s - 1)) return false;
				var before = out.filter(function (e) { return e !== n && e.start <= s - 1 && e.start + e.len > s - 1; });
				if (before.length > 1) return false;
				if (before.length === 1) {
					var p = before[0];
					if (p.midi === null || count[p.start] > 1 || p.start + p.len !== s || p.len < 2 || (bass && p.start % o.spb === 0) || frozen(p)) return false;
					p.len -= 1;
				}
				n.start -= 1; n.len += 1;
				return true;
			},
			approach: function (n, i) {
				var next = notes[i + 1];
				if (!next || n.start % o.spb === 0 || next.start % o.spb !== 0 || n.start + n.len !== next.start || n.len > o.spBeat) return false;
				var nb = stepFrom(next.midi, rnd() < 0.5 ? -1 : 1, n.start);
				if (nb === null) return false;
				while (nb - n.midi > 6) nb -= 12;
				while (n.midi - nb > 6) nb += 12;
				if (nb === n.midi || nb < lo || nb > hi || !allowed(nb, n.start)) return false;
				n.midi = nb;
				return true;
			},
		};
		var noteRules = o.rules.filter(function (r) { return tries[r]; });
		if (noteRules.length) {
			notes.forEach(function (n, i) {
				if (locked(n) || rnd() >= o.amount) return;
				// the rules in a shuffled order: the first that fits is used
				var order = noteRules.slice();
				for (var k = order.length - 1; k > 0; k--) { var j = Math.floor(rnd() * (k + 1)), t = order[k]; order[k] = order[j]; order[j] = t; }
				for (var q = 0; q < order.length; q++) if (tries[order[q]](n, i)) { touched.push(n); break; }
			});
		}
		return byStart(out);
	}

	// the events of pass `pass` of the loop (0 is the first, as written), varied by the vary lines; cached
	var passCache = typeof WeakMap !== "undefined" ? new WeakMap() : null;
	function passEvents(s, pass) {
		pass = Math.max(0, Math.floor(pass || 0));
		var store = passCache ? passCache.get(s.sections) : null;
		if (!store && passCache) { store = { keys: [], map: {} }; passCache.set(s.sections, store); }
		if (store && store.map[pass]) return store.map[pass];
		var spb = s.stepsPerBar, list = [];
		s.plan.forEach(function (entry, k) {
			var sec = s.sections[entry.section], occ = pass * entry.count + entry.occurrence;
			s.tracks.forEach(function (t) {
				var evs = sec.tracks[t.name];
				if (!evs) return;
				var rule = s.vary[t.name];
				if (rule && occ > 0 && rule.amount > 0) {
					var hook = s.hook && s.hook.section === sec.name && s.hook.track === t.name ? s.hook : null;
					evs = varyTrack(evs, {
						rules: rule.rules, amount: rule.amount, seed: seedOf(s.name + (s.salt ? "|" + s.salt : "") + "|" + sec.name + "|" + t.name + "|" + occ),
						voice: t.voice, spb: spb, spBeat: s.stepsPerBeat, steps: sec.bars * spb, range: RANGES[t.voice] || null,
						scale: s.key ? s.key.pcs : null, hasChords: !!sec.chords, harmony: function (step) { return chordAt(sec, step); },
						frozen: hook ? function (step) { return hook.places.some(function (at) { return step >= at && step < at + hook.steps; }); } : null,
					});
				}
				var gain = s.gains[t.name] || 1, layer = s.layers[t.name] || 0;
				evs.forEach(function (e) {
					var abs = entry.startBar * spb + e.start;
					list.push({
						time: abs * s.stepDur, duration: e.len * s.stepDur * 0.98, freq: e.midi === null ? 0 : midiFreq(e.midi), midi: e.midi,
						track: t.name, voice: t.voice, velocity: Math.min(1, e.velocity * gain), bar: Math.floor(abs / spb), step: abs % spb,
						drum: e.drum, layer: layer, section: entry.section, entry: k, pass: pass, chord: chordAt(sec, e.start),
					});
				});
			});
		});
		// stable sort: by time, equal times keep the track order
		list = list.map(function (e, i) { return { e: e, i: i }; })
			.sort(function (a, b) { return a.e.time - b.e.time || a.i - b.i; })
			.map(function (x) { return x.e; });
		if (store) {
			store.map[pass] = list; store.keys.push(pass);
			if (store.keys.length > 6) delete store.map[store.keys.shift()];
		}
		return list;
	}

	// ---------- arrangement ----------
	// the names of the tracks that play at an intensity
	function tracksAt(s, level) {
		return s.tracks.filter(function (t) { return !s.layered || (s.layers[t.name] || 0) <= level; }).map(function (t) { return t.name; });
	}
	// index of the plan entry that holds a bar of the loop
	function entryAt(s, bar) {
		for (var i = s.plan.length - 1; i >= 0; i--) if (bar >= s.plan[i].startBar) return i;
		return 0;
	}
	// where another song goes on from a bar of this one: the same entry of the order and the same bar inside it
	// when it is long enough, else the start of that entry; the start of the song when it has fewer entries
	function matchBar(from, bar, to) {
		var k = entryAt(from, bar), off = bar - from.plan[k].startBar, e = to.plan[k];
		if (!e) return 0;
		return e.startBar + (off < e.bars ? off : 0);
	}

	// The game intensity 0..3 that picks the layers, from a plain description of the game:
	// { state, left (breakable blocks left), total (breakable blocks of the level), lives, balls }.
	// 0 while the ball waits on the bar or the next level comes in; then 1 with most of the level standing,
	// 2 past a third, 3 for the last few blocks; a multiball and the last life each add one.
	function intensity(g) {
		if (!g || g.state !== "Playing") return 0;
		var total = Math.max(1, g.total || 0), left = Math.max(0, g.left || 0), frac = left / total;
		var level = frac > 2 / 3 ? 1 : 2;
		if (left <= Math.max(3, Math.ceil(total * 0.1))) level = 3;
		if (g.balls > 1) level++;
		if (g.lives === 1) level++;
		return Math.min(LEVELS - 1, level);
	}

	// ---------- the scores of the game ----------
	// One song per colour theme for the game, each with a calm arrangement of its own material for the start and
	// end screens. Every game song has the same layers: pad, bass and hats always, the lead melody from intensity 1,
	// the arpeggio, kick and snare from 2, a brighter filter at 3 (the melody is heard for most of a level).
	var SCORE = `
# ---------------------------------------------------------------- neon: driving minor synthwave
song neon
tempo 112
key D minor
layer pad 0
layer bass 0
layer hats 0
layer arp 2
layer drums 2
layer melody 1
vary melody 0.3 passing neighbour octave anticipate
vary arp 0.4 rotate
vary bass 0.3 approach octave
vary drums 0.6 fill ghost
vary hats 0.25 ghost
order intro a b a b bridge b outro
order B: intro a a b bridge b b outro
order C: intro b a b bridge a b outro
# the hook is the climbing pair of bars that opens the chorus and comes back at its fifth bar
hook b melody 1-2 5-6
alt turn
  F5:2 Bb5:4 A5:2 F5:4 D5:2 F5:2 | G5:2 C6:4 Bb5:2 G5:4 E5:2 G5:2 |
  F5:2 Bb5:4 A5:2 F5:4 D5:2 F5:2 | G5:2 C6:4 D6:2 E6:4 D6:2 C6:2 |
alt low
  Bb4:2 D5:4 F5:2 D5:4 C5:2 D5:2 | C5:2 E5:4 G5:2 E5:4 D5:2 E5:2 |
  Bb4:2 D5:4 F5:2 D5:4 C5:2 D5:2 | C5:2 E5:4 G5:2 C6:4 Bb5:2 G5:2 |

section intro
chords Dm Bb Gm A
track pad
  D4+F4+A4:16 | D4+F4+Bb4:16 | D4+G4+Bb4:16 | C#4+E4+A4:16 |
track bass
  D2:8 D2:8 | Bb1:8 Bb1:8 | G1:8 G1:8 | A1:8 A1:4 A2:4 |
track hats drums
  [ [ h:4@.45 ]x4 | ]x3 [ h:2@.4 h:2@.6 ]x4 |
track arp
  [ D4@.9 A4@.5 F5@.7 A4@.5 ]x4 | [ Bb3@.9 F4@.5 D5@.7 F4@.5 ]x4 |
  [ G3@.9 D4@.5 Bb4@.7 D4@.5 ]x4 | [ A3@.9 E4@.5 C#5@.7 E4@.5 ]x4 |
track drums drums
  k:16 | k:16 | k:16 | k:4 k:4 k:2 s@.6 s@.7 s@.8 s@.9 k+s:2 |

# the verse: a falling motif, a rising answer, the motif again and a half cadence on A
section a
chords Dm Bb F C Dm Bb Gm A
track pad
  D4+F4+A4:16 | D4+F4+Bb4:16 | C4+F4+A4:16 | C4+E4+G4:16 |
  D4+F4+A4:16 | D4+F4+Bb4:16 | D4+G4+Bb4:16 | C#4+E4+A4:16 |
track bass
  [ D2:2 ]x6 D3:2 D2:2 | [ Bb1:2 ]x6 Bb2:2 Bb1:2 | [ F2:2 ]x6 F3:2 F2:2 | [ C2:2 ]x6 C3:2 C2:2 |
  [ D2:2 ]x6 D3:2 D2:2 | [ Bb1:2 ]x6 Bb2:2 Bb1:2 | [ G1:2 ]x6 G2:2 G1:2 | [ A1:2 ]x4 A2:2 G2:2 E2:2 C#2:2 |
track hats
  [ [ h:2@.35 h:2@.7 ]x4 | ]x8
track arp
  [ D4@.9 A4@.5 F5@.7 A4@.5 ]x4 | [ Bb3@.9 F4@.5 D5@.7 F4@.5 ]x4 |
  [ F3@.9 C4@.5 A4@.7 C4@.5 ]x4 | [ C4@.9 G4@.5 E5@.7 G4@.5 ]x4 |
  [ D4@.9 A4@.5 F5@.7 A4@.5 ]x4 | [ Bb3@.9 F4@.5 D5@.7 F4@.5 ]x4 |
  [ G3@.9 D4@.5 Bb4@.7 D4@.5 ]x4 | [ A3@.9 E4@.5 C#5@.7 E4@.5 ]x4 |
track drums
  [ k:4 s:4 k:2 k:2 s:4 | ]x7 k:4 s:4 k:2 s@.6 s@.7 s@.8 s@.9 k+s:2 |
track melody lead
  .:2 A4:2 D5:3 E5:1 F5:4 E5:2 D5:2 | D5:6 C5:2 Bb4:8 |
  .:2 A4:2 C5:3 D5:1 F5:4 G5:2 A5:2 | G5:6 E5:2 C5:8 |
  .:2 A4:2 D5:3 E5:1 F5:4 E5:2 D5:2 | F5:6 E5:2 D5:4 Bb4:4 |
  G5:4 F5:2 E5:2 D5:4 Bb4:4 | A4:8 C#5:4 E5:4 |

# the chorus: a hook that climbs by sequence (Bb, then C), peaks on D6 and lands on the dominant
section b
chords Bb C Dm Am Bb C Gm A
track pad
  D4+F4+Bb4:16 | C4+E4+G4:16 | D4+F4+A4:16 | C4+E4+A4:16 |
  D4+F4+Bb4:16 | C4+E4+G4:16 | D4+G4+Bb4:16 | C#4+E4+A4:16 |
track bass
  [ Bb1:3 Bb1:3 Bb2:2 ]x2 | [ C2:3 C2:3 C3:2 ]x2 | [ D2:3 D2:3 D3:2 ]x2 | [ A1:3 A1:3 A2:2 ]x2 |
  [ Bb1:3 Bb1:3 Bb2:2 ]x2 | [ C2:3 C2:3 C3:2 ]x2 | [ G1:3 G1:3 G2:2 ]x2 | A1:3 A1:3 A2:2 A1:2 C#2:2 E2:2 A2:2 |
track hats
  [ [ h@.3 h@.2 h@.65 h@.2 ]x3 h@.3 h@.2 o:2@.5 | ]x8
track arp
  [ Bb4@.9 F4@.5 Bb4@.6 D5@.8 ]x4 | [ C5@.9 G4@.5 C5@.6 E5@.8 ]x4 |
  [ D5@.9 A4@.5 D5@.6 F5@.8 ]x4 | [ A4@.9 E4@.5 A4@.6 C5@.8 ]x4 |
  [ Bb4@.9 F4@.5 Bb4@.6 D5@.8 ]x4 | [ C5@.9 G4@.5 C5@.6 E5@.8 ]x4 |
  [ G4@.9 D4@.5 G4@.6 Bb4@.8 ]x4 | [ A4@.9 E4@.5 A4@.6 C#5@.8 ]x4 |
track drums
  [ k:4 k+s:4 k:4 k+s:4 | ]x7 k:4 k+s:4 k:2 s@.6 s@.7 s@.8 s@.9 k+s:2 |
track melody
  D5:2 F5:4 F5:2 Bb5:4 A5:2 F5:2 | E5:2 G5:4 G5:2 C6:4 Bb5:2 G5:2 |
  A5:6 G5:2 F5:4 E5:2 D5:2 | E5:8 .:4 C5:2 E5:2 |
  D5:2 F5:4 F5:2 Bb5:4 A5:2 F5:2 | E5:2 G5:4 G5:2 C6:4 D6:2 C6:2 |
  Bb5:6 A5:2 G5:4 F5:2 E5:2 | A5:8 G5:2 E5:2 C#5:4 |

# the breakdown: half time, long notes, a snare build into the last chorus
section bridge
chords Gm Dm Gm Dm Bb F C A
track pad
  D4+G4+Bb4:16 | D4+F4+A4:16 | D4+G4+Bb4:16 | D4+F4+A4:16 |
  D4+F4+Bb4:16 | C4+F4+A4:16 | C4+E4+G4:16 | C#4+E4+A4:16 |
track bass
  G1:16 | D2:16 | G1:16 | D2:16 | Bb1:8 Bb1:8 | F2:8 F2:8 | [ C2:2 ]x8 | [ A1:2 ]x6 A2:2 A2:2 |
track hats
  [ h:8@.3 h:8@.3 | ]x4 [ [ h:2@.3 h:2@.55 ]x4 | ]x4
track arp
  [ G4:2@.7 D5:2@.4 Bb4:2@.5 D5:2@.4 ]x2 | [ F4:2@.7 D5:2@.4 A4:2@.5 D5:2@.4 ]x2 |
  [ G4:2@.7 D5:2@.4 Bb4:2@.5 D5:2@.4 ]x2 | [ F4:2@.7 D5:2@.4 A4:2@.5 D5:2@.4 ]x2 |
  [ Bb3@.9 F4@.5 D5@.7 F4@.5 ]x4 | [ F3@.9 C4@.5 A4@.7 C4@.5 ]x4 |
  [ C4@.9 G4@.5 E5@.7 G4@.5 ]x4 | [ A3@.9 E4@.5 C#5@.7 E4@.5 ]x4 |
track drums
  [ k:8 s:8 | ]x4 [ k:4 s:4 k:4 s:4 | ]x2 [ k:2 s:2@.6 ]x4 | [ s@.5 s@.6 s@.7 s@.8 ]x3 s@.85 s@.9 s@.95 s |
track melody
  .:8 D5:4 G5:4 | F5:12 .:4 | .:8 D5:4 Bb5:4 | A5:12 .:4 |
  .:4 F5:4 Bb5:4 D6:4 | C6:8 A5:8 | .:4 G5:4 E5:4 G5:4 | A5:16 |

section outro
chords Dm Bb Gm A
track pad
  D4+F4+A4:16 | D4+F4+Bb4:16 | D4+G4+Bb4:16 | C#4+E4+A4:16 |
track bass
  [ D2:2 ]x8 | [ Bb1:2 ]x8 | [ G1:2 ]x8 | A1:4 A1:4 A1:2 A1:2 A2:4 |
track hats
  [ [ h:2@.35 h:2@.7 ]x4 | ]x3 [ h:4@.45 ]x4 |
track arp
  [ D4@.9 A4@.5 F5@.7 A4@.5 ]x4 | [ Bb3@.9 F4@.5 D5@.7 F4@.5 ]x4 |
  [ G3@.9 D4@.5 Bb4@.7 D4@.5 ]x4 | [ A3@.9 E4@.5 C#5@.7 E4@.5 ]x4 |
track drums
  [ k:4 s:4 k:2 k:2 s:4 | ]x3 k:4 s:4 k:4 s:2 s:2 |
track melody
  .:2 A4:2 D5:3 E5:1 F5:4 E5:2 D5:2 | D5:6 C5:2 Bb4:8 | G4:4 Bb4:4 D5:8 | C#5:8 E5:4 A4:4 |

song neon-calm
from neon
tempo 80
keep pad bass arp melody
voice arp bell
gain bass 0.7
gain melody 0.7
order intro a b bridge outro

# ---------------------------------------------------------------- tramonto: warm, slow, major sevenths and suspensions
song tramonto
tempo 88
key F major
layer pad 0
layer bass 0
layer hats 0
layer arp 2
layer drums 2
layer melody 1
vary melody 0.3 passing neighbour anticipate
vary arp 0.35 rotate
vary bass 0.3 approach
vary drums 0.5 fill
vary hats 0.2 ghost
order intro a a b bridge b outro
order B: intro a b a bridge b outro
order C: intro a b bridge a b outro
# the hook opens the chorus on Bb and comes back a step lower, as a sequence, at its fifth bar
hook b melody 1-2 5-6
alt fall
  D6:6 C6:2 A5:4 F5:4 | G5:6 E5:2 C5:8 |
  D6:6 C6:2 Bb5:4 G5:4 | F5:6 G5:2 C6:8 |
alt rise
  F5:6 A5:2 Bb5:4 D6:4 | C6:6 Bb5:2 G5:8 |
  D5:6 F5:2 G5:4 Bb5:4 | Bb5:6 G5:2 F5:8 |

section intro
chords Fmaj7 Bbmaj7 Gm7 C7sus4
track pad
  F3+A3+C4+E4:16 | F3+A3+Bb3+D4:16 | F3+G3+Bb3+D4:16 | G3+Bb3+C4+F4:16 |
track bass
  F2:16 | Bb1:16 | G1:16 | C2:8 Bb1:4 C2:4 |
track hats drums
  [ [ h:8@.25 ]x2 | ]x3 [ h:3@.4 h:1@.2 ]x4 |
track arp
  F4:2@.7 A4:2@.45 C5:2@.6 E5:2@.45 G5:2@.6 E5:2@.45 C5:2@.6 A4:2@.45 |
  F4:2@.7 Bb4:2@.45 D5:2@.6 F5:2@.45 A5:2@.6 F5:2@.45 D5:2@.6 Bb4:2@.45 |
  F4:2@.7 G4:2@.45 Bb4:2@.6 D5:2@.45 F5:2@.6 D5:2@.45 Bb4:2@.6 G4:2@.45 |
  G4:2@.7 Bb4:2@.45 C5:2@.6 F5:2@.45 G5:2@.6 F5:2@.45 C5:2@.6 Bb4:2@.45 |
track drums drums
  k:16 | k:16 | k:16 | k:6 k:2 s:4 s:2@.6 s@.7 s@.8 |

# the verse: a phrase that rises to the major seventh, its sequence a third up, a half cadence on C
section a
chords Fmaj7 Am7 Bbmaj7 Csus4 Fmaj7 Dm7 Gm7 C
track pad
  F3+A3+C4+E4:16 | G3+A3+C4+E4:16 | F3+A3+Bb3+D4:16 | G3+C4+F4:16 |
  F3+A3+C4+E4:16 | F3+A3+C4+D4:16 | F3+G3+Bb3+D4:16 | G3+C4+E4:16 |
track bass
  F2:6 C3:2 F3:4 E3:4 | A1:6 E2:2 A2:4 G2:4 | Bb1:6 F2:2 Bb2:4 A2:4 | C2:6 G2:2 C3:4 F2:4 |
  F2:6 C3:2 F3:4 E3:4 | D2:6 A2:2 D3:4 C3:4 | G1:6 D2:2 G2:4 F2:4 | C2:6 G2:2 C3:4 E2:4 |
track hats
  [ [ h:3@.45 h:1@.2 ]x4 | ]x8
track arp
  F4:2@.7 A4:2@.45 C5:2@.6 E5:2@.45 G5:2@.6 E5:2@.45 C5:2@.6 A4:2@.45 |
  E4:2@.7 A4:2@.45 C5:2@.6 E5:2@.45 G5:2@.6 E5:2@.45 C5:2@.6 A4:2@.45 |
  F4:2@.7 Bb4:2@.45 D5:2@.6 F5:2@.45 A5:2@.6 F5:2@.45 D5:2@.6 Bb4:2@.45 |
  G4:2@.7 C5:2@.45 F5:2@.6 G5:2@.45 C6:2@.6 G5:2@.45 F5:2@.6 C5:2@.45 |
  F4:2@.7 A4:2@.45 C5:2@.6 E5:2@.45 G5:2@.6 E5:2@.45 C5:2@.6 A4:2@.45 |
  F4:2@.7 A4:2@.45 D5:2@.6 F5:2@.45 A5:2@.6 F5:2@.45 D5:2@.6 A4:2@.45 |
  F4:2@.7 G4:2@.45 Bb4:2@.6 D5:2@.45 F5:2@.6 D5:2@.45 Bb4:2@.6 G4:2@.45 |
  G4:2@.7 C5:2@.45 E5:2@.6 G5:2@.45 C6:2@.6 G5:2@.45 E5:2@.6 C5:2@.45 |
track drums
  [ k:6 k:2 s:6 k:2 | ]x7 k:6 k:2 s:4 s:2@.6 s@.7 s@.8 |
track melody lead
  C5:4 A4:2 C5:2 E5:6 D5:2 | C5:8 .:4 A4:2 C5:2 |
  D5:4 Bb4:2 D5:2 F5:6 E5:2 | F5:8 .:4 G5:2 F5:2 |
  E5:4 C5:2 E5:2 A5:6 G5:2 | F5:8 D5:4 C5:4 |
  D5:4 F5:4 Bb4:4 D5:4 | E5:6 F5:2 G5:8 |

# the chorus: opens on the major seventh of Bb, climbs by sequence and closes on F
section b
chords Bbmaj7 C Am7 Dm7 Gm7 C7sus4 Fmaj7 Fadd9
track pad
  F3+A3+Bb3+D4:16 | G3+C4+E4:16 | G3+A3+C4+E4:16 | F3+A3+C4+D4:16 |
  F3+G3+Bb3+D4:16 | G3+Bb3+C4+F4:16 | F3+A3+C4+E4:16 | F3+A3+C4+G4:16 |
track bass
  Bb1:3 Bb1:3 Bb2:2 F2:4 Bb1:4 | C2:3 C2:3 C3:2 G2:4 C2:4 | A1:3 A1:3 A2:2 E2:4 A1:4 | D2:3 D2:3 D3:2 A2:4 D2:4 |
  G1:3 G1:3 G2:2 D2:4 G1:4 | C2:3 C2:3 C3:2 G2:4 Bb1:4 | F2:3 F2:3 F3:2 C3:4 F2:4 | F2:3 F2:3 F3:2 C3:4 E2:4 |
track hats
  [ [ h:3@.5 h:1@.25 h:2@.6 h:2@.3 ]x2 | ]x8
track arp
  F4:2@.7 Bb4:2@.45 D5:2@.6 F5:2@.45 A5:2@.6 F5:2@.45 D5:2@.6 Bb4:2@.45 |
  G4:2@.7 C5:2@.45 E5:2@.6 G5:2@.45 C6:2@.6 G5:2@.45 E5:2@.6 C5:2@.45 |
  E4:2@.7 A4:2@.45 C5:2@.6 E5:2@.45 G5:2@.6 E5:2@.45 C5:2@.6 A4:2@.45 |
  F4:2@.7 A4:2@.45 D5:2@.6 F5:2@.45 A5:2@.6 F5:2@.45 D5:2@.6 A4:2@.45 |
  F4:2@.7 G4:2@.45 Bb4:2@.6 D5:2@.45 F5:2@.6 D5:2@.45 Bb4:2@.6 G4:2@.45 |
  G4:2@.7 Bb4:2@.45 C5:2@.6 F5:2@.45 G5:2@.6 F5:2@.45 C5:2@.6 Bb4:2@.45 |
  F4:2@.7 A4:2@.45 C5:2@.6 E5:2@.45 G5:2@.6 E5:2@.45 C5:2@.6 A4:2@.45 |
  F4:2@.7 A4:2@.45 C5:2@.6 G5:2@.45 A5:2@.6 G5:2@.45 C5:2@.6 A4:2@.45 |
track drums
  [ k:4 .:2 k:2 s:4 k:2 k:2 | ]x7 k:4 .:2 k:2 s:4 s@.6 s@.7 s@.8 s@.9 |
track melody
  A5:6 G5:2 F5:4 D5:4 | E5:6 F5:2 G5:8 |
  G5:6 E5:2 C5:4 E5:4 | D5:12 .:4 |
  Bb5:6 A5:2 G5:4 F5:4 | C6:6 Bb5:2 G5:8 |
  A5:8 G5:4 E5:4 | F5:12 .:4 |

# the bridge: short calls that wait for an answer, moving to the relative minor
section bridge
chords Dm7 Bbmaj7 Gm7 Csus4 Dm7 Bbmaj7 Gm7 C
track pad
  F3+A3+C4+D4:16 | F3+A3+Bb3+D4:16 | F3+G3+Bb3+D4:16 | G3+C4+F4:16 |
  F3+A3+C4+D4:16 | F3+A3+Bb3+D4:16 | F3+G3+Bb3+D4:16 | G3+C4+E4:16 |
track bass
  D2:8 A2:8 | Bb1:8 F2:8 | G1:8 D2:8 | C2:8 G2:8 |
  D2:8 A2:8 | Bb1:8 F2:8 | G1:8 D2:8 | C2:8 E2:4 G2:4 |
track hats
  [ [ h:3@.35 h:1@.15 ]x4 | ]x8
track arp
  F4:2@.7 A4:2@.45 D5:2@.6 F5:2@.45 A5:2@.6 F5:2@.45 D5:2@.6 A4:2@.45 |
  F4:2@.7 Bb4:2@.45 D5:2@.6 F5:2@.45 A5:2@.6 F5:2@.45 D5:2@.6 Bb4:2@.45 |
  F4:2@.7 G4:2@.45 Bb4:2@.6 D5:2@.45 F5:2@.6 D5:2@.45 Bb4:2@.6 G4:2@.45 |
  G4:2@.7 C5:2@.45 F5:2@.6 G5:2@.45 C6:2@.6 G5:2@.45 F5:2@.6 C5:2@.45 |
  F4:2@.7 A4:2@.45 D5:2@.6 F5:2@.45 A5:2@.6 F5:2@.45 D5:2@.6 A4:2@.45 |
  F4:2@.7 Bb4:2@.45 D5:2@.6 F5:2@.45 A5:2@.6 F5:2@.45 D5:2@.6 Bb4:2@.45 |
  F4:2@.7 G4:2@.45 Bb4:2@.6 D5:2@.45 F5:2@.6 D5:2@.45 Bb4:2@.6 G4:2@.45 |
  G4:2@.7 C5:2@.45 E5:2@.6 G5:2@.45 C6:2@.6 G5:2@.45 E5:2@.6 C5:2@.45 |
track drums
  [ k:8 s:8 | ]x6 k:6 k:2 s:6 k:2 | k:6 k:2 s:2 s:2@.6 s@.7 s@.8 s@.9 s |
track melody
  .:4 A4:2 C5:2 D5:4 F5:4 | F5:4 D5:8 .:4 |
  .:4 Bb4:2 D5:2 F5:4 A5:4 | G5:12 .:4 |
  .:4 A5:2 G5:2 F5:4 E5:4 | D5:8 F5:8 |
  G5:4 F5:4 D5:4 Bb4:4 | C5:8 E5:4 G5:4 |

section outro
chords Fmaj7 Bbmaj7 Gm7 C7sus4
track pad
  F3+A3+C4+E4:16 | F3+A3+Bb3+D4:16 | F3+G3+Bb3+D4:16 | G3+Bb3+C4+F4:16 |
track bass
  F2:6 C3:2 F3:4 E3:4 | Bb1:6 F2:2 Bb2:4 A2:4 | G1:6 D2:2 G2:4 F2:4 | C2:16 |
track hats
  [ [ h:3@.45 h:1@.2 ]x4 | ]x2 [ [ h:8@.25 ]x2 | ]x2
track arp
  F4:2@.7 A4:2@.45 C5:2@.6 E5:2@.45 G5:2@.6 E5:2@.45 C5:2@.6 A4:2@.45 |
  F4:2@.7 Bb4:2@.45 D5:2@.6 F5:2@.45 A5:2@.6 F5:2@.45 D5:2@.6 Bb4:2@.45 |
  F4:2@.7 G4:2@.45 Bb4:2@.6 D5:2@.45 F5:2@.6 D5:2@.45 Bb4:2@.6 G4:2@.45 |
  G4:2@.7 Bb4:2@.45 C5:2@.6 F5:2@.45 G5:2@.6 F5:2@.45 C5:2@.6 Bb4:2@.45 |
track drums
  [ k:6 k:2 s:6 k:2 | ]x3 k:16 |
track melody
  C5:4 A4:2 C5:2 E5:6 D5:2 | D5:8 .:8 | .:4 Bb4:2 D5:2 F5:8 | G5:12 .:4 |

song tramonto-calm
from tramonto
tempo 72
keep pad bass arp melody
voice arp bell
gain bass 0.8
gain melody 0.75
order intro a bridge b outro

# ---------------------------------------------------------------- oceano: airy, E dorian verses, a G lydian chorus on the same notes
song oceano
tempo 80
key E dorian
layer pad 0
layer bass 0
layer hats 0
layer arp 2
layer drums 2
layer melody 1
vary melody 0.25 neighbour octave anticipate
vary arp 0.5 rotate octave
vary bass 0.2 approach
vary drums 0.4 fill
order intro a b breakdown a outro
order B: intro a b breakdown b outro
order C: intro a b a breakdown b
# the hook is the first two bars of the chorus, the climb to C# over the G bass
hook b melody 1-2
alt wide
  B4:4 D5:4 F#5:4 A5:4 | C#6:8 E5:8 |
alt down
  G5:4 F#5:4 D5:4 B4:4 | A4:8 C#5:8 |

section intro
chords Em9 Aadd9 Em9 Aadd9
track pad
  E3+G3+B3+D4+F#4:16 | E3+A3+B3+C#4:16 | E3+G3+B3+D4+F#4:16 | E3+A3+B3+C#4:16 |
track bass
  E2:16 | A1:16 | E2:16 | A1:12 E2:4 |
track hats drums
  [ [ h:4@.3 ]x4 | ]x4
track arp
  E4:3@.7 B4:3@.45 F#5:3@.55 G5:3@.6 D5:2@.45 B4:2@.4 | A3:3@.7 E4:3@.45 B4:3@.55 C#5:3@.6 E5:2@.45 B4:2@.4 |
  E4:3@.7 B4:3@.45 F#5:3@.55 G5:3@.6 D5:2@.45 B4:2@.4 | A3:3@.7 E4:3@.45 B4:3@.55 C#5:3@.6 E5:2@.45 B4:2@.4 |
track drums drums
  k:16 | k:16 | k:16 | k:8 s:4@.6 s:4@.8 |

# the verse: the raised sixth (C#) is the dorian colour, the phrase answers itself and stops open on Bm
# (the chord names carry the ninths and sixths the melody leans on)
section a
chords Em9 A6 G6 D Em9 A6 Bm7 Bm9
track pad
  E3+G3+B3+D4:16 | E3+A3+C#4:16 | D3+G3+B3:16 | D3+F#3+A3:16 |
  E3+G3+B3+D4:16 | E3+A3+C#4:16 | D3+F#3+A3+B3:16 | D3+F#3+A3+B3:16 |
track bass
  E2:12 B2:4 | A1:12 E2:4 | G1:12 D2:4 | D2:12 A2:4 |
  E2:12 B2:4 | A1:12 E2:4 | B1:12 F#2:4 | B1:8 A1:4 F#1:4 |
track hats
  [ [ h:2@.2 h:2@.4 ]x4 | ]x8
track arp
  E4:3@.7 B4:3@.45 F#5:3@.55 G5:3@.6 D5:2@.45 B4:2@.4 | A3:3@.7 E4:3@.45 B4:3@.55 C#5:3@.6 E5:2@.45 B4:2@.4 |
  G3:3@.7 D4:3@.45 A4:3@.55 B4:3@.6 D5:2@.45 A4:2@.4 | D4:3@.7 A4:3@.45 E5:3@.55 F#5:3@.6 A5:2@.45 E5:2@.4 |
  E4:3@.7 B4:3@.45 F#5:3@.55 G5:3@.6 D5:2@.45 B4:2@.4 | A3:3@.7 E4:3@.45 B4:3@.55 C#5:3@.6 E5:2@.45 B4:2@.4 |
  B3:3@.7 F#4:3@.45 C#5:3@.55 D5:3@.6 F#5:2@.45 C#5:2@.4 | B3:3@.7 F#4:3@.45 C#5:3@.55 D5:3@.6 F#5:2@.45 C#5:2@.4 |
track drums
  [ k:4 .:4 s:4 .:2 k:2 | ]x7 k:4 .:4 s:4 s@.5 s@.6 s@.7 s@.8 |
track melody lead
  B4:4 E5:4 F#5:2 G5:6 | F#5:4 E5:4 C#5:8 |
  B4:4 D5:4 E5:2 G5:6 | F#5:4 E5:4 A4:8 |
  B4:4 E5:4 F#5:2 G5:6 | A5:6 G5:2 F#5:4 E5:4 |
  F#5:8 D5:4 B4:4 | C#5:12 .:4 |

# the chorus: the same notes centred on G, so the C# becomes a lydian sharp fourth over the G bass
section b
chords Gmaj9 A/G Gmaj7 A/G Em7 D A A
track pad
  D3+F#3+G3+B3:16 | G3+A3+C#4+E4:16 | D3+F#3+G3+B3:16 | G3+A3+C#4+E4:16 |
  E3+G3+B3+D4:16 | D3+F#3+A3:16 | E3+A3+C#4:16 | E3+A3+C#4:16 |
track bass
  G1:12 D2:4 | G1:12 G2:4 | G1:12 D2:4 | G1:12 G2:4 |
  E2:12 B2:4 | D2:12 A2:4 | A1:12 E2:4 | A1:8 B1:4 D2:4 |
track hats
  [ [ h:2@.25 h:1@.15 h:1@.3 h:2@.45 h:2@.2 ]x2 | ]x8
track arp
  G3:3@.7 D4:3@.45 F#4:3@.55 B4:3@.6 D5:2@.45 A4:2@.4 | G3:3@.7 E4:3@.45 A4:3@.55 C#5:3@.6 E5:2@.45 A4:2@.4 |
  G3:3@.7 D4:3@.45 F#4:3@.55 B4:3@.6 D5:2@.45 A4:2@.4 | G3:3@.7 E4:3@.45 A4:3@.55 C#5:3@.6 E5:2@.45 A4:2@.4 |
  E4:3@.7 B4:3@.45 F#5:3@.55 G5:3@.6 D5:2@.45 B4:2@.4 | D4:3@.7 A4:3@.45 E5:3@.55 F#5:3@.6 A5:2@.45 E5:2@.4 |
  A3:3@.7 E4:3@.45 B4:3@.55 C#5:3@.6 E5:2@.45 B4:2@.4 | A3:3@.7 E4:3@.45 B4:3@.55 C#5:3@.6 E5:2@.45 B4:2@.4 |
track drums
  [ k:4 .:2 k:2 s:4 .:2 k:2 | ]x7 k:4 .:2 k:2 s:2 s@.6 s@.7 s@.8 s@.9 s@.95 s |
track melody
  D5:4 G5:4 A5:4 B5:4 | C#6:8 A5:8 |
  B5:4 A5:4 F#5:4 D5:4 | E5:12 .:4 |
  G5:4 B5:4 D6:4 B5:4 | A5:6 F#5:2 D5:8 |
  C#6:4 B5:4 A5:4 E5:4 | E5:16 |

# the breakdown: long notes that fall back like waves, a drum build at the end
section breakdown
chords Em9 Em9 A A Bm7 Bm7 A Asus4
track pad
  E3+G3+B3+D4+F#4:16 | E3+G3+B3+D4+F#4:16 | E3+A3+C#4:16 | E3+A3+C#4:16 |
  D3+F#3+A3+B3:16 | D3+F#3+A3+B3:16 | E3+A3+C#4:16 | E3+A3+D4:16 |
track bass
  E2:16 | E2:16 | A1:16 | A1:16 | B1:16 | B1:16 | A1:16 | A1:12 D2:4 |
track hats
  [ [ h:4@.3 ]x4 | ]x6 [ [ h:2@.25 h:2@.45 ]x4 | ]x2
track arp
  E4:3@.7 B4:3@.45 F#5:3@.55 G5:3@.6 D5:2@.45 B4:2@.4 | E4:3@.7 B4:3@.45 F#5:3@.55 G5:3@.6 D5:2@.45 B4:2@.4 |
  A3:3@.7 E4:3@.45 B4:3@.55 C#5:3@.6 E5:2@.45 B4:2@.4 | A3:3@.7 E4:3@.45 B4:3@.55 C#5:3@.6 E5:2@.45 B4:2@.4 |
  B3:3@.7 F#4:3@.45 C#5:3@.55 D5:3@.6 F#5:2@.45 C#5:2@.4 | B3:3@.7 F#4:3@.45 C#5:3@.55 D5:3@.6 F#5:2@.45 C#5:2@.4 |
  A3:3@.7 E4:3@.45 B4:3@.55 C#5:3@.6 E5:2@.45 B4:2@.4 | A3:3@.7 E4:3@.45 B4:3@.55 D5:3@.6 E5:2@.45 B4:2@.4 |
track drums
  [ k:16 | ]x4 [ k:8 s:8 | ]x2 k:4 s:4 k:4 s:4 | k:4 s:4 s@.5 s@.6 s@.7 s@.8 s@.85 s@.9 s@.95 s |
track melody
  .:8 F#5:4 G5:4 | B5:16 | .:8 E5:4 F#5:4 | C#5:16 |
  .:8 D5:4 F#5:4 | B5:16 | .:8 C#6:4 B5:4 | A5:16 |

section outro
chords Em9 G A Asus4
track pad
  E3+G3+B3+D4+F#4:16 | D3+G3+B3:16 | E3+A3+C#4:16 | E3+A3+D4:16 |
track bass
  E2:16 | G1:16 | A1:16 | A1:12 D2:4 |
track hats
  [ [ h:4@.3 ]x4 | ]x4
track arp
  E4:3@.7 B4:3@.45 F#5:3@.55 G5:3@.6 D5:2@.45 B4:2@.4 | G3:3@.7 D4:3@.45 A4:3@.55 B4:3@.6 D5:2@.45 A4:2@.4 |
  A3:3@.7 E4:3@.45 B4:3@.55 C#5:3@.6 E5:2@.45 B4:2@.4 | A3:3@.7 E4:3@.45 B4:3@.55 D5:3@.6 E5:2@.45 B4:2@.4 |
track drums
  [ k:4 .:4 s:4 .:2 k:2 | ]x3 k:16 |
track melody
  B4:4 E5:4 F#5:2 G5:6 | B5:16 | A5:4 E5:4 C#5:8 | .:16 |

song oceano-calm
from oceano
tempo 66
keep pad bass arp melody
voice arp bell
gain melody 0.7
order intro a breakdown a outro

# ---------------------------------------------------------------- fosforo: a terminal in 7/8, square ostinato, phrygian G
song fosforo
tempo 138
bar 14
key G phrygian
layer pad 0
layer bass 0
layer hats 0
layer arp 2
layer drums 2
layer melody 1
vary melody 0.25 octave anticipate
vary arp 0.3 rotate
vary bass 0.15 octave
vary drums 0.6 fill ghost
order intro a b bridge a outro
order B: intro b a bridge b outro
order C: intro a b bridge b outro
# the hook is the call that opens the chorus on C minor; its echo comes back at bar 9
hook b melody 1-2 9-10
alt high
  Eb5:6 G5:4 C6:4 | D6:6 C6:4 G5:4 |
alt climb
  C5:6 Eb5:4 G5:4 | D5:6 G5:4 Bb5:4 |

# the bass ostinato accents 4 + 4 + 6 sixteenths; the arpeggio types in threes against it
section intro
chords Gm Gm Ab Gm Gm Gm Ab Gm
track pad
  G3+Bb3+D4:14 | G3+Bb3+D4:14 | Ab3+C4+Eb4:14 | G3+Bb3+D4:14 |
  G3+Bb3+D4:14 | G3+Bb3+D4:14 | Ab3+C4+Eb4:14 | G3+Bb3+D4:14 |
track bass
  [ G2:2 G2:2@.5 G3:2@.8 G2:2@.5 D3:2@.9 G2:2@.5 F2:2@.6 | ]x2
  Ab2:2 Ab2:2@.5 Ab3:2@.8 Ab2:2@.5 Eb3:2@.9 Ab2:2@.5 G2:2@.6 |
  G2:2 G2:2@.5 G3:2@.8 G2:2@.5 D3:2@.9 G2:2@.5 F2:2@.6 |
  [ G2:2 G2:2@.5 G3:2@.8 G2:2@.5 D3:2@.9 G2:2@.5 F2:2@.6 | ]x2
  Ab2:2 Ab2:2@.5 Ab3:2@.8 Ab2:2@.5 Eb3:2@.9 Ab2:2@.5 G2:2@.6 |
  G2:2 G2:2@.5 G3:2@.8 G2:2@.5 D3:2@.9 G2:2@.5 F2:2@.6 |
track hats drums
  [ h:2@.8 h:2@.3 h:2@.6 h:2@.3 h:2@.7 h:2@.3 h:2@.3 | ]x8
track arp
  [ [ G4@.9 D5@.4 Bb4@.5 ]x4 G5@.8 D5@.4 | ]x2 [ Ab4@.9 Eb5@.4 C5@.5 ]x4 Ab5@.8 Eb5@.4 | [ G4@.9 D5@.4 Bb4@.5 ]x4 G5@.8 D5@.4 |
  [ [ G4@.9 D5@.4 Bb4@.5 ]x4 G5@.8 D5@.4 | ]x2 [ Ab4@.9 Eb5@.4 C5@.5 ]x4 Ab5@.8 Eb5@.4 | [ G4@.9 D5@.4 Bb4@.5 ]x4 G5@.8 D5@.4 |
track drums drums
  [ k:4 .:4 k:6 | ]x7 k:4 s:4 s@.6 s@.7 s@.8 s@.9 k+s:2 |

# the verse: a two-bar figure that steps up by the phrygian second (D, Eb) and ends on Ab - G
section a
chords Gm Gm7 Ab Abmaj7 Fm Fm7 Gm Gm Gm Gm7 Ab Abmaj7 Eb Fm Gm Gm
track pad
  G3+Bb3+D4:14 | G3+Bb3+D4:14 | Ab3+C4+Eb4:14 | Ab3+C4+Eb4:14 | F3+Ab3+C4:14 | F3+Ab3+C4:14 | G3+Bb3+D4:14 | G3+Bb3+D4:14 |
  G3+Bb3+D4:14 | G3+Bb3+D4:14 | Ab3+C4+Eb4:14 | Ab3+C4+Eb4:14 | G3+Bb3+Eb4:14 | F3+Ab3+C4:14 | G3+Bb3+D4:14 | G3+Bb3+D4:14 |
track bass
  [ G2:2 G2:2@.5 G3:2@.8 G2:2@.5 D3:2@.9 G2:2@.5 F2:2@.6 | ]x2
  [ Ab2:2 Ab2:2@.5 Ab3:2@.8 Ab2:2@.5 Eb3:2@.9 Ab2:2@.5 G2:2@.6 | ]x2
  [ F2:2 F2:2@.5 F3:2@.8 F2:2@.5 C3:2@.9 F2:2@.5 Eb2:2@.6 | ]x2
  [ G2:2 G2:2@.5 G3:2@.8 G2:2@.5 D3:2@.9 G2:2@.5 F2:2@.6 | ]x4
  [ Ab2:2 Ab2:2@.5 Ab3:2@.8 Ab2:2@.5 Eb3:2@.9 Ab2:2@.5 G2:2@.6 | ]x2
  Eb2:2 Eb2:2@.5 Eb3:2@.8 Eb2:2@.5 Bb2:2@.9 Eb2:2@.5 D2:2@.6 |
  F2:2 F2:2@.5 F3:2@.8 F2:2@.5 C3:2@.9 F2:2@.5 Eb2:2@.6 |
  [ G2:2 G2:2@.5 G3:2@.8 G2:2@.5 D3:2@.9 G2:2@.5 F2:2@.6 | ]x2
track hats
  [ h:2@.8 h:2@.3 h:2@.6 h:2@.3 h:2@.7 h:2@.3 h:2@.3 | ]x16
track arp
  [ [ G4@.9 D5@.4 Bb4@.5 ]x4 G5@.8 D5@.4 | ]x2 [ [ Ab4@.9 Eb5@.4 C5@.5 ]x4 Ab5@.8 Eb5@.4 | ]x2
  [ [ F4@.9 C5@.4 Ab4@.5 ]x4 F5@.8 C5@.4 | ]x2 [ [ G4@.9 D5@.4 Bb4@.5 ]x4 G5@.8 D5@.4 | ]x4
  [ [ Ab4@.9 Eb5@.4 C5@.5 ]x4 Ab5@.8 Eb5@.4 | ]x2 [ Eb4@.9 Bb4@.4 G4@.5 ]x4 Eb5@.8 Bb4@.4 |
  [ F4@.9 C5@.4 Ab4@.5 ]x4 F5@.8 C5@.4 | [ [ G4@.9 D5@.4 Bb4@.5 ]x4 G5@.8 D5@.4 | ]x2
track drums
  [ k:4 s:4 k:2 k:2 s:2 | ]x15 k:4 s:4 s@.6 s@.7 s@.8 s@.9 k+s:2 |
track melody lead
  D5:2 G5:2 .:2 G5:2 Bb5:2 G5:4 | F5:4 D5:2 .:8 |
  Eb5:2 Ab5:2 .:2 Ab5:2 C6:2 Ab5:4 | G5:4 Eb5:2 .:8 |
  C5:2 F5:2 .:2 F5:2 Ab5:2 F5:4 | Eb5:4 C5:2 .:8 |
  D5:2 G5:2 .:2 G5:2 Bb5:2 D6:4 | C6:2 Bb5:2 Ab5:2 G5:8 |
  D5:2 G5:2 .:2 G5:2 Bb5:2 G5:4 | F5:4 D5:2 .:8 |
  Eb5:2 Ab5:2 .:2 Ab5:2 C6:2 Ab5:4 | G5:4 Eb5:2 .:8 |
  Bb4:2 Eb5:2 .:2 Eb5:2 G5:2 Bb5:4 | Ab5:4 F5:2 .:8 |
  D5:2 G5:2 .:2 G5:2 Bb5:2 G5:4 | Ab5:2 F5:2 Ab5:2 G5:8 |

# the chorus: longer notes on C minor, one bar of call and one of echo, back to G at the end
section b
chords Cm Cmadd9 Ab Ab Eb Ebadd9 Fm Fmadd9 Cm Cmadd9 Ab Ab Eb Fm Gm Gm
track pad
  G3+C4+Eb4:14 | G3+C4+Eb4:14 | Ab3+C4+Eb4:14 | Ab3+C4+Eb4:14 | G3+Bb3+Eb4:14 | G3+Bb3+Eb4:14 | F3+Ab3+C4:14 | F3+Ab3+C4:14 |
  G3+C4+Eb4:14 | G3+C4+Eb4:14 | Ab3+C4+Eb4:14 | Ab3+C4+Eb4:14 | G3+Bb3+Eb4:14 | F3+Ab3+C4:14 | G3+Bb3+D4:14 | G3+Bb3+D4:14 |
track bass
  [ C2:2 C2:2@.5 C3:2@.8 C2:2@.5 G2:2@.9 C2:2@.5 Bb1:2@.6 | ]x2
  [ Ab2:2 Ab2:2@.5 Ab3:2@.8 Ab2:2@.5 Eb3:2@.9 Ab2:2@.5 G2:2@.6 | ]x2
  [ Eb2:2 Eb2:2@.5 Eb3:2@.8 Eb2:2@.5 Bb2:2@.9 Eb2:2@.5 D2:2@.6 | ]x2
  [ F2:2 F2:2@.5 F3:2@.8 F2:2@.5 C3:2@.9 F2:2@.5 Eb2:2@.6 | ]x2
  [ C2:2 C2:2@.5 C3:2@.8 C2:2@.5 G2:2@.9 C2:2@.5 Bb1:2@.6 | ]x2
  [ Ab2:2 Ab2:2@.5 Ab3:2@.8 Ab2:2@.5 Eb3:2@.9 Ab2:2@.5 G2:2@.6 | ]x2
  Eb2:2 Eb2:2@.5 Eb3:2@.8 Eb2:2@.5 Bb2:2@.9 Eb2:2@.5 D2:2@.6 |
  F2:2 F2:2@.5 F3:2@.8 F2:2@.5 C3:2@.9 F2:2@.5 Eb2:2@.6 |
  [ G2:2 G2:2@.5 G3:2@.8 G2:2@.5 D3:2@.9 G2:2@.5 F2:2@.6 | ]x2
track hats
  [ h:2@.8 h:1@.3 h:1@.4 h:2@.6 h:2@.3 h:2@.7 h:2@.3 h:1@.4 h:1@.3 | ]x16
track arp
  [ [ C4@.9 G4@.4 Eb4@.5 ]x4 C5@.8 G4@.4 | ]x2 [ [ Ab4@.9 Eb5@.4 C5@.5 ]x4 Ab5@.8 Eb5@.4 | ]x2
  [ [ Eb4@.9 Bb4@.4 G4@.5 ]x4 Eb5@.8 Bb4@.4 | ]x2 [ [ F4@.9 C5@.4 Ab4@.5 ]x4 F5@.8 C5@.4 | ]x2
  [ [ C4@.9 G4@.4 Eb4@.5 ]x4 C5@.8 G4@.4 | ]x2 [ [ Ab4@.9 Eb5@.4 C5@.5 ]x4 Ab5@.8 Eb5@.4 | ]x2
  [ Eb4@.9 Bb4@.4 G4@.5 ]x4 Eb5@.8 Bb4@.4 | [ F4@.9 C5@.4 Ab4@.5 ]x4 F5@.8 C5@.4 |
  [ [ G4@.9 D5@.4 Bb4@.5 ]x4 G5@.8 D5@.4 | ]x2
track drums
  [ k:2 k:2 s:4 k:2 k:2 s:2 | ]x15 k:4 s:4 s@.6 s@.7 s@.8 s@.9 k+s:2 |
track melody
  G5:6 Eb5:4 C5:4 | D5:6 Eb5:4 G5:4 | Ab5:6 G5:4 Eb5:4 | C5:6 .:8 |
  Bb5:6 G5:4 Eb5:4 | F5:6 G5:4 Bb5:4 | C6:6 Ab5:4 F5:4 | G5:6 .:8 |
  G5:6 Eb5:4 C5:4 | D5:6 Eb5:4 G5:4 | Ab5:6 G5:4 Eb5:4 | C6:6 .:8 |
  Bb5:6 G5:4 Eb5:4 | F5:6 Ab5:4 C6:4 | Bb5:6 Ab5:4 F5:4 | G5:6 .:8 |

# the bridge: the ostinato thins to pulses, the lead blinks three-note signals high up
section bridge
chords Ab Ab Gm Gm Ab Ab Fm Gm
track pad
  Ab3+C4+Eb4:14 | Ab3+C4+Eb4:14 | G3+Bb3+D4:14 | G3+Bb3+D4:14 | Ab3+C4+Eb4:14 | Ab3+C4+Eb4:14 | F3+Ab3+C4:14 | G3+Bb3+D4:14 |
track bass
  Ab2:8 Ab2:6@.6 | Ab2:8 Ab2:6@.6 | G2:8 G2:6@.6 | G2:8 G2:6@.6 | Ab2:8 Ab2:6@.6 | Ab2:8 Ab2:6@.6 | F2:8 F2:6@.6 | G2:8 D3:6@.7 |
track hats
  [ h:4@.5 h:4@.3 h:6@.4 | ]x8
track arp
  [ [ Ab4@.9 Eb5@.4 C5@.5 ]x4 Ab5@.8 Eb5@.4 | ]x2 [ [ G4@.9 D5@.4 Bb4@.5 ]x4 G5@.8 D5@.4 | ]x2
  [ [ Ab4@.9 Eb5@.4 C5@.5 ]x4 Ab5@.8 Eb5@.4 | ]x2 [ F4@.9 C5@.4 Ab4@.5 ]x4 F5@.8 C5@.4 | [ G4@.9 D5@.4 Bb4@.5 ]x4 G5@.8 D5@.4 |
track drums
  [ k:8 s:6 | ]x7 k:4 s:4 s@.6 s@.7 s@.8 s@.9 k+s:2 |
track melody
  .:8 Eb6:2 C6:2 Ab5:2 | .:14 | .:8 D6:2 Bb5:2 G5:2 | .:14 |
  .:8 Eb6:2 C6:2 Ab5:2 | .:8 C6:2 Ab5:2 Eb5:2 | .:8 C6:2 Ab5:2 F5:2 | G5:14 |

section outro
chords Gm Gm7 Ab Gm Gm Gm Ab Gm
track pad
  G3+Bb3+D4:14 | G3+Bb3+D4:14 | Ab3+C4+Eb4:14 | G3+Bb3+D4:14 |
  G3+Bb3+D4:14 | G3+Bb3+D4:14 | Ab3+C4+Eb4:14 | G3+Bb3+D4:14 |
track bass
  [ G2:2 G2:2@.5 G3:2@.8 G2:2@.5 D3:2@.9 G2:2@.5 F2:2@.6 | ]x2
  Ab2:2 Ab2:2@.5 Ab3:2@.8 Ab2:2@.5 Eb3:2@.9 Ab2:2@.5 G2:2@.6 |
  [ G2:2 G2:2@.5 G3:2@.8 G2:2@.5 D3:2@.9 G2:2@.5 F2:2@.6 | ]x3
  Ab2:2 Ab2:2@.5 Ab3:2@.8 Ab2:2@.5 Eb3:2@.9 Ab2:2@.5 G2:2@.6 |
  G2:14 |
track hats
  [ h:2@.8 h:2@.3 h:2@.6 h:2@.3 h:2@.7 h:2@.3 h:2@.3 | ]x6 [ h:4@.5 h:4@.3 h:6@.4 | ]x2
track arp
  [ [ G4@.9 D5@.4 Bb4@.5 ]x4 G5@.8 D5@.4 | ]x2 [ Ab4@.9 Eb5@.4 C5@.5 ]x4 Ab5@.8 Eb5@.4 | [ G4@.9 D5@.4 Bb4@.5 ]x4 G5@.8 D5@.4 |
  [ [ G4@.9 D5@.4 Bb4@.5 ]x4 G5@.8 D5@.4 | ]x2 [ Ab4@.9 Eb5@.4 C5@.5 ]x4 Ab5@.8 Eb5@.4 | [ G4@.9 D5@.4 Bb4@.5 ]x4 G5@.8 D5@.4 |
track drums
  [ k:4 s:4 k:2 k:2 s:2 | ]x6 k:4 .:4 k:6 | k:4 .:10 |
track melody
  D5:2 G5:2 .:2 G5:2 Bb5:2 G5:4 | F5:4 D5:2 .:8 |
  Eb5:2 Ab5:2 .:2 Ab5:2 C6:2 Ab5:4 | G5:4 Eb5:2 .:8 |
  [ .:14 | ]x4

song fosforo-calm
from fosforo
tempo 100
keep pad bass arp melody
voice arp bell
gain bass 0.7
gain melody 0.6
order intro a bridge a outro

# ---------------------------------------------------------------- arcade: bright chiptune in C major, fast and bouncy
song arcade
tempo 150
key C major
layer pad 0
layer bass 0
layer hats 0
layer arp 2
layer drums 2
layer melody 1
vary melody 0.35 passing neighbour octave anticipate
vary arp 0.5 rotate octave
vary bass 0.3 approach
vary drums 0.6 fill ghost
vary hats 0.2 ghost
order intro a b a b bridge a b outro
order B: intro b a b a bridge a b outro
order C: intro a b a bridge a b b outro
# the hook is the long-short fall that opens the chorus
hook b melody 1-2
alt bounce
  A5:6 C6:2 A5:4 F5:4 | G5:6 B5:2 G5:4 D5:4 |
alt leap
  F5:6 A5:2 C6:4 A5:4 | D6:6 B5:2 G5:4 B5:4 |

section intro
chords C F G G
track pad
  [ .:2 E4+G4+C5:2 ]x4 | [ .:2 F4+A4+C5:2 ]x4 | [ .:2 D4+G4+B4:2 ]x4 | [ .:2 D4+G4+B4:2 ]x4 |
track bass
  [ C2:2 C3:2 ]x4 | [ F1:2 F2:2 ]x4 | [ G1:2 G2:2 ]x4 | [ G1:2 G2:2 ]x3 A1:2 B1:2 |
track hats drums
  [ [ h@.5 h@.25 ]x8 | ]x4
track arp
  [ C5@.9 G4@.5 E5@.7 G4@.5 ]x4 | [ A4@.9 F4@.5 C5@.7 F4@.5 ]x4 |
  [ B4@.9 G4@.5 D5@.7 G4@.5 ]x4 | [ B4@.9 G4@.5 D5@.7 G4@.5 ]x4 |
track drums drums
  k:4 .:4 k:4 .:4 | k:4 .:4 k:4 .:4 | k:4 s:4 k:4 s:4 | s@.6 s@.7 s@.8 s@.9 [ s@.6 s@.7 s@.8 s@.9 ]x2 k+s:4 |

# the verse: a bouncing figure on the chord tones, the same figure on G, a turn on F and a lift on G
section a
chords C G Am F C G F G
track pad
  [ .:2 E4+G4+C5:2 ]x4 | [ .:2 D4+G4+B4:2 ]x4 | [ .:2 E4+A4+C5:2 ]x4 | [ .:2 F4+A4+C5:2 ]x4 |
  [ .:2 E4+G4+C5:2 ]x4 | [ .:2 D4+G4+B4:2 ]x4 | [ .:2 F4+A4+C5:2 ]x4 | [ .:2 D4+G4+B4:2 ]x4 |
track bass
  [ C2:2 C3:2 ]x4 | [ G1:2 G2:2 ]x4 | [ A1:2 A2:2 ]x4 | [ F1:2 F2:2 ]x4 |
  [ C2:2 C3:2 ]x4 | [ G1:2 G2:2 ]x4 | [ F1:2 F2:2 ]x4 | [ G1:2 G2:2 ]x3 A1:2 B1:2 |
track hats
  [ [ h@.5 h@.25 ]x8 | ]x8
track arp
  [ C5@.9 G4@.5 E5@.7 G4@.5 ]x4 | [ B4@.9 G4@.5 D5@.7 G4@.5 ]x4 |
  [ A4@.9 E4@.5 C5@.7 E4@.5 ]x4 | [ A4@.9 F4@.5 C5@.7 F4@.5 ]x4 |
  [ C5@.9 G4@.5 E5@.7 G4@.5 ]x4 | [ B4@.9 G4@.5 D5@.7 G4@.5 ]x4 |
  [ A4@.9 F4@.5 C5@.7 F4@.5 ]x4 | [ B4@.9 G4@.5 D5@.7 G4@.5 ]x4 |
track drums
  [ k:4 s:4 k:2 k:2 s:4 | ]x7 k:4 s:4 k:2 s@.7 s@.8 s@.9 s k+s:2 |
track melody lead
  E5:2 G5:2 C6:2 G5:2 E5:4 G5:4 | D5:2 G5:2 B5:2 G5:2 D5:4 .:4 |
  C5:2 E5:2 A5:2 E5:2 C5:4 E5:4 | F5:4 E5:2 D5:2 C5:4 .:4 |
  E5:2 G5:2 C6:2 G5:2 E5:4 G5:4 | B5:2 D6:2 B5:2 G5:2 D5:4 B4:4 |
  A5:2 C6:2 A5:2 F5:2 E5:2 F5:2 A5:4 | G5:8 .:4 A5:2 B5:2 |

# the chorus: a long-short hook falling through F, G and Em, then up to C6 and a full close on C
section b
chords F G Em Am Dm G C C
track pad
  [ .:2 F4+A4+C5:2 ]x4 | [ .:2 D4+G4+B4:2 ]x4 | [ .:2 E4+G4+B4:2 ]x4 | [ .:2 E4+A4+C5:2 ]x4 |
  [ .:2 D4+F4+A4:2 ]x4 | [ .:2 D4+G4+B4:2 ]x4 | [ .:2 E4+G4+C5:2 ]x4 | [ .:2 E4+G4+C5:2 ]x4 |
track bass
  [ F1:2 F2:2 ]x4 | [ G1:2 G2:2 ]x4 | [ E2:2 E3:2 ]x4 | [ A1:2 A2:2 ]x4 |
  [ D2:2 D3:2 ]x4 | [ G1:2 G2:2 ]x4 | [ C2:2 C3:2 ]x4 | C2:2 C3:2 C2:2 C3:2 C2:2 E2:2 F2:2 G2:2 |
track hats
  [ [ h@.5 h@.25 h@.6 h@.25 ]x3 h@.5 h@.25 o:2@.5 | ]x8
track arp
  [ F4@.9 A4@.5 C5@.7 F5@.5 ]x4 | [ G4@.9 B4@.5 D5@.7 G5@.5 ]x4 |
  [ E4@.9 G4@.5 B4@.7 E5@.5 ]x4 | [ A4@.9 C5@.5 E5@.7 A5@.5 ]x4 |
  [ D4@.9 F4@.5 A4@.7 D5@.5 ]x4 | [ G4@.9 B4@.5 D5@.7 G5@.5 ]x4 |
  [ C5@.9 E5@.5 G5@.7 C6@.5 ]x4 | [ C5@.9 E5@.5 G5@.7 C6@.5 ]x4 |
track drums
  [ k:2 k:2 s:4 k:2 k:2 s:4 | ]x7 k:2 k:2 s:4 s@.6 s@.7 s@.8 s@.9 k+s:4 |
track melody
  C6:6 A5:2 F5:4 A5:4 | B5:6 G5:2 D5:4 G5:4 |
  B5:6 G5:2 E5:4 G5:4 | C6:4 B5:2 A5:2 E5:8 |
  A5:6 F5:2 D5:4 F5:4 | G5:4 A5:2 B5:2 D6:4 B5:4 |
  C6:4 G5:2 E5:2 C5:4 E5:2 G5:2 | C6:8 .:8 |

# the bridge: a question with a gap in it, asked three times lower, then a run up through D7 to G7
section bridge
chords Am Em F C Dm D7 G G7
track pad
  [ .:2 E4+A4+C5:2 ]x4 | [ .:2 E4+G4+B4:2 ]x4 | [ .:2 F4+A4+C5:2 ]x4 | [ .:2 E4+G4+C5:2 ]x4 |
  [ .:2 D4+F4+A4:2 ]x4 | [ .:2 D4+F#4+C5:2 ]x4 | [ .:2 D4+G4+B4:2 ]x4 | [ .:2 D4+F4+B4:2 ]x4 |
track bass
  A1:4 A2:4 A1:4 A2:4 | E2:4 E3:4 E2:4 E3:4 | F1:4 F2:4 F1:4 F2:4 | C2:4 C3:4 C2:4 C3:4 |
  [ D2:2 D3:2 ]x4 | [ D2:2 D3:2 ]x2 F#2:2 A2:2 C3:2 A2:2 | [ G1:2 G2:2 ]x4 | G1:2 G2:2 B1:2 D2:2 F2:2 D2:2 B1:2 G1:2 |
track hats
  [ [ h:2@.5 h:2@.3 ]x4 | ]x4 [ [ h@.5 h@.25 ]x8 | ]x4
track arp
  [ A4@.9 E4@.5 C5@.7 E4@.5 ]x4 | [ G4@.9 E4@.5 B4@.7 E4@.5 ]x4 |
  [ A4@.9 F4@.5 C5@.7 F4@.5 ]x4 | [ C5@.9 G4@.5 E5@.7 G4@.5 ]x4 |
  [ A4@.9 D4@.5 F4@.7 D4@.5 ]x4 | [ A4@.9 D4@.5 F#4@.7 C5@.5 ]x4 |
  [ B4@.9 G4@.5 D5@.7 G4@.5 ]x4 | [ B4@.9 G4@.5 D5@.7 F5@.5 ]x4 |
track drums
  [ k:8 s:8 | ]x4 [ k:4 s:4 k:2 k:2 s:4 | ]x2 [ k:2 s:2 ]x4 | [ s@.5 s@.6 s@.7 s@.8 ]x3 s@.85 s@.9 s@.95 s |
track melody
  A5:2 .:2 A5:2 .:2 C6:2 B5:2 A5:4 | G5:2 .:2 G5:2 .:2 B5:2 A5:2 G5:4 |
  F5:2 .:2 F5:2 .:2 A5:2 G5:2 F5:4 | E5:12 .:4 |
  D5:2 F5:2 A5:2 D6:2 C6:4 A5:4 | F#5:2 A5:2 C6:2 D6:2 C6:4 A5:4 |
  B5:2 G5:2 D5:2 G5:2 B5:4 D6:4 | F5:4 D5:4 B4:4 G4:4 |

section outro
chords C F G C
track pad
  [ .:2 E4+G4+C5:2 ]x4 | [ .:2 F4+A4+C5:2 ]x4 | [ .:2 D4+G4+B4:2 ]x4 | E4+G4+C5:16 |
track bass
  [ C2:2 C3:2 ]x4 | [ F1:2 F2:2 ]x4 | [ G1:2 G2:2 ]x4 | C2:8 G1:4 C2:4 |
track hats
  [ [ h@.5 h@.25 ]x8 | ]x3 [ h:4@.4 ]x4 |
track arp
  [ C5@.9 G4@.5 E5@.7 G4@.5 ]x4 | [ A4@.9 F4@.5 C5@.7 F4@.5 ]x4 |
  [ B4@.9 G4@.5 D5@.7 G4@.5 ]x4 | C5:4@.8 E5:4@.6 G5:4@.6 C6:4@.7 |
track drums
  [ k:4 s:4 k:2 k:2 s:4 | ]x3 k+s:4 .:12 |
track melody
  E5:2 G5:2 C6:2 G5:2 E5:4 G5:4 | F5:4 A5:4 C6:8 | B5:2 A5:2 G5:2 F5:2 D5:4 B4:4 | C5:8 .:8 |

song arcade-calm
from arcade
tempo 112
keep pad bass arp melody
voice arp bell
gain bass 0.6
gain melody 0.7
order intro a b bridge a b outro
`;

	// A theme palette (lib/themeaudio.js) music part: { song, calm, instruments, kit }.
	// themed(name, pal, key) returns the song the theme plays as `name` ("main" is pal.song, "calm" is pal.calm,
	// any other name is a song of the score), carrying the instrument and drum overrides for the engine.
	var themedCache = {};
	function themed(name, pal, key) {
		var m = pal || {}, real = name === "main" ? m.song : name === "calm" ? m.calm : name;
		var id = name + "/" + real + "/" + key;
		if (themedCache[id]) return themedCache[id];
		var base = typeof real === "string" ? song(real) : null;
		if (!base) return null;
		var out = {};
		Object.keys(base).forEach(function (k) { out[k] = base[k]; });
		out.instruments = {};
		Object.keys(INSTRUMENTS).forEach(function (v) {
			var o = {}, ov = (m.instruments && m.instruments[v]) || {};
			Object.keys(INSTRUMENTS[v]).forEach(function (k) { o[k] = INSTRUMENTS[v][k]; });
			Object.keys(ov).forEach(function (k) { o[k] = ov[k]; });
			out.instruments[v] = o;
		});
		out.kit = m.kit || {};
		out.theme = key;
		out.role = name;
		themedCache[id] = out;
		return out;
	}

	var parsed = null;
	// the parsed scores of the game, cached: { order, songs }
	function scores() { if (!parsed) parsed = parse(SCORE); return parsed; }
	// one song of the game by name ("neon", "neon-calm", ...), or null
	function song(name) { var s = scores().songs; return s.hasOwnProperty(name) ? s[name] : null; }

	var api = {
		SCORE: SCORE, INSTRUMENTS: INSTRUMENTS, DRUMS: DRUMS, DRUM_LETTERS: DRUM_LETTERS, MODES: MODES, CHORDS: CHORDS,
		RULES: RULES, FILLS: FILLS, LEVELS: LEVELS, RANGES: RANGES, MAX_ORDERS: MAX_ORDERS,
		noteFreq: noteFreq, noteMidi: noteMidi, chordPcs: chordPcs, parse: parse, scores: scores, song: song,
		noteLayers: noteLayers, drumLayers: drumLayers, themed: themed, passEvents: passEvents, varyTrack: varyTrack,
		tracksAt: tracksAt, entryAt: entryAt, matchBar: matchBar, intensity: intensity,
		seedOf: seedOf, randomFrom: randomFrom, chordAt: chordAt, makePlan: makePlan, pc: pc,
	};
	if (typeof module !== "undefined" && module.exports) module.exports = api;
	else root.Music = api;
})(typeof window !== "undefined" ? window : this);
