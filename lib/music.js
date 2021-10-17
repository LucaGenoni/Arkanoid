// Music as text. A score is plain text that this file parses into timed events; the engine
// (lib/audio.js) plays the events with synthesised voices. No audio files, no libraries, and the
// parser is pure (no Web Audio, no DOM), so Node tests it.
//
// SCORE LANGUAGE (one song per `song` block)
//
//   song NAME          starts a song (a # after a space, or at the start of a line, begins a comment; C#4 is a note)
//   tempo BPM          beats per minute, 40..220
//   steps N            steps per beat (default 4: a step is a sixteenth note)
//   bar N              steps per bar (default 16: four beats)
//   track NAME [VOICE] starts a track; the pattern follows on the next lines until the next
//                      directive. VOICE is an instrument of INSTRUMENTS (default: NAME);
//                      the voice "drums" reads drum letters instead of notes.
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
// Every track of a song must have the same number of bars. The song loops from its end back to its start.
//
// parse(text) -> { order: [name...], songs: { name: song } }; a song is
//   { name, tempo, stepsPerBeat, stepsPerBar, bars, stepDur, barDur, loopDuration, tracks: [{ name, voice }],
//     events: [{ time, duration, freq, track, voice, velocity, bar, step, drum }] }
// sorted by time (seconds from the start of the loop). `freq` is 0 for a drum, whose `drum` is
// "kick" | "snare" | "hat" | "open". A malformed score throws an Error whose message starts with the line number.
(function (root) {
	"use strict";

	var NOTE_INDEX = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
	var DRUM_LETTERS = { k: "kick", s: "snare", h: "hat", o: "open" };
	var MAX_STEPS = 4096;                        // longest song, in steps

	// frequency in Hz of a note name such as "A4", "C#3", "Bb2" (A4 = 440); null when it is not a note
	function noteFreq(name) {
		var m = /^([A-G])([#b]?)(-?\d)$/.exec(name);
		if (!m) return null;
		var semi = NOTE_INDEX[m[1]] + (m[2] === "#" ? 1 : m[2] === "b" ? -1 : 0);
		var midi = 12 * (Number(m[3]) + 1) + semi;
		return 440 * Math.pow(2, (midi - 69) / 12);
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

	// the layers that play one note: freq Hz, dur seconds (the envelope holds the sustain until the note ends), velocity 0..1
	function noteLayers(voice, freq, dur, velocity, instruments) {
		var inst = (instruments || INSTRUMENTS)[voice];
		if (!inst) return [];
		var env = inst.env, hold = Math.max(0, dur - env.a - env.d);
		return inst.osc.map(function (o) {
			var l = {
				wave: o.wave, f0: freq * o.mult, detune: o.detune, env: { a: env.a, d: env.d, s: env.s, r: env.r },
				hold: hold, gain: inst.gain * o.gain * velocity,
			};
			if (inst.filter) {
				l.filter = { type: inst.filter.type, f0: inst.filter.f0, q: inst.filter.q };
				if (inst.filter.f1 !== undefined) { l.filter.f1 = inst.filter.f1; l.filter.sweep = inst.filter.sweep; }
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

	// body tokens of a track -> a tree of notes, rests, bar lines and groups
	function buildTree(tokens) {
		var root = { items: [] }, stack = [root];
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
		return root.items;
	}

	// "C4:2@0.5", "A3+C4+E4:16", ".:4", "k+h:2" -> { kind: "note", pitches: [text...], steps, velocity, line }
	function parseNote(t) {
		var m = /^([^:@]+)(?::(\d+))?(?:@(\d*\.?\d+))?$/.exec(t.text);
		if (!m) fail(t.line, "cannot read " + JSON.stringify(t.text));
		var steps = m[2] === undefined ? 1 : Number(m[2]);
		if (!(steps >= 1 && steps <= 256)) fail(t.line, "length must be 1..256 in " + JSON.stringify(t.text));
		var vel = m[3] === undefined ? 1 : Number(m[3]);
		if (!(vel > 0 && vel <= 1)) fail(t.line, "velocity must be above 0 and at most 1 in " + JSON.stringify(t.text));
		if (m[1] === ".") return { kind: "rest", steps: steps, line: t.line };
		return { kind: "note", pitches: m[1].split("+"), steps: steps, velocity: vel, line: t.line };
	}

	// the tree, repeats unrolled, as a flat list of notes and rests and bar lines
	function unroll(items, out) {
		items.forEach(function (it) {
			if (it.kind !== "group") { out.push(it); return; }
			for (var i = 0; i < it.times; i++) unroll(it.items, out);
		});
		return out;
	}

	function parseTrack(track, song) {
		var flat = unroll(buildTree(track.tokens), []);
		var spb = song.stepsPerBar, cursor = 0, events = [], lastBarLine = 0;
		var isDrums = track.voice === "drums";
		flat.forEach(function (it) {
			if (it.kind === "bar") {
				if (cursor % spb !== 0) fail(it.line, "the bar has " + (cursor % spb) + " steps, expected " + spb);
				if (cursor === lastBarLine) fail(it.line, "empty bar");
				lastBarLine = cursor;
				return;
			}
			if (it.kind === "note") {
				it.pitches.forEach(function (p) {
					var ev = { time: cursor * song.stepDur, duration: it.steps * song.stepDur * 0.98, freq: 0, track: track.name, voice: track.voice,
						velocity: it.velocity, bar: Math.floor(cursor / spb), step: cursor % spb, drum: null };
					if (isDrums) {
						if (!DRUM_LETTERS[p]) fail(it.line, JSON.stringify(p) + " is not a drum letter (k s h o)");
						ev.drum = DRUM_LETTERS[p];
					} else {
						var f = noteFreq(p);
						if (f === null) fail(it.line, JSON.stringify(p) + " is not a note");
						ev.freq = f;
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

	function parse(text) {
		var songs = {}, order = [], song = null, track = null;
		String(text).split(/\r?\n/).forEach(function (raw, i) {
			var line = i + 1, body = raw.replace(/(^|\s)#.*$/, "").trim();
			if (!body) return;
			var word = body.split(/\s+/)[0], rest = body.slice(word.length).trim();
			if (word === "song") {
				if (!/^[a-z][a-z0-9-]*$/.test(rest)) fail(line, "song needs a name (lowercase letters, digits, hyphens)");
				if (songs[rest]) fail(line, "song " + rest + " is defined twice");
				song = { name: rest, tempo: 0, stepsPerBeat: 4, stepsPerBar: 16, tracks: [], line: line };
				songs[rest] = song; order.push(rest); track = null;
			} else if (word === "tempo" || word === "steps" || word === "bar") {
				if (!song) fail(line, word + " before any song");
				if (track) fail(line, word + " must come before the tracks");
				if (!/^\d+(\.\d+)?$/.test(rest)) fail(line, word + " needs a number");
				var v = Number(rest);
				if (word === "tempo") { if (v < 40 || v > 220) fail(line, "tempo must be 40..220"); song.tempo = v; }
				else if (word === "steps") { if (v !== Math.floor(v) || v < 1 || v > 12) fail(line, "steps must be a whole number 1..12"); song.stepsPerBeat = v; }
				else { if (v !== Math.floor(v) || v < 1 || v > 64) fail(line, "bar must be a whole number 1..64"); song.stepsPerBar = v; }
			} else if (word === "track") {
				if (!song) fail(line, "track before any song");
				var parts = rest.split(/\s+/);
				if (!/^[a-z][a-z0-9-]*$/.test(parts[0] || "")) fail(line, "track needs a name");
				if (parts.length > 2) fail(line, "track takes a name and an optional voice");
				var voice = parts[1] || parts[0];
				if (voice !== "drums" && !INSTRUMENTS[voice]) fail(line, "unknown voice " + voice);
				if (song.tracks.some(function (t) { return t.name === parts[0]; })) fail(line, "track " + parts[0] + " is defined twice");
				track = { name: parts[0], voice: voice, tokens: [], line: line };
				song.tracks.push(track);
			} else {
				if (!track) fail(line, "unexpected text outside a track: " + JSON.stringify(body));
				// brackets can touch their neighbours: "[A4" and "A4]x2" are read as separate tokens
				body.replace(/\[/g, " [ ").replace(/\](x\d+)?/g, " ]$1 ").split(/\s+/).forEach(function (w) {
					if (w) track.tokens.push({ text: w, line: line });
				});
			}
		});
		if (!order.length) throw new Error("line 1: no song in the score");
		order.forEach(function (name) {
			var s = songs[name];
			if (!s.tempo) fail(s.line, "song " + name + " has no tempo");
			if (!s.tracks.length) fail(s.line, "song " + name + " has no tracks");
			s.stepDur = 60 / s.tempo / s.stepsPerBeat;
			s.barDur = s.stepDur * s.stepsPerBar;
			var events = [];
			s.tracks.forEach(function (t) {
				var r = parseTrack(t, s);
				if (s.bars === undefined) s.bars = r.bars;
				else if (r.bars !== s.bars) fail(t.line, "track " + t.name + " has " + r.bars + " bars, the others have " + s.bars);
				t.bars = r.bars;
				events = events.concat(r.events);
			});
			// stable sort: by time, equal times keep the track order
			events = events.map(function (e, i) { return { e: e, i: i }; })
				.sort(function (a, b) { return a.e.time - b.e.time || a.i - b.i; })
				.map(function (x) { return x.e; });
			s.events = events;
			s.loopDuration = s.bars * s.barDur;
			s.tracks = s.tracks.map(function (t) { return { name: t.name, voice: t.voice }; });
			delete s.line;
		});
		return { order: order, songs: songs };
	}

	// ---------- the scores of the game ----------
	// "main": the game, a synthwave loop of 16 bars at 106 bpm in A minor (about 36 seconds).
	// "calm": the start screen and the end screens, 8 slow bars at 84 bpm (about 23 seconds).
	var SCORE = [
		"song main",
		"tempo 106",
		"",
		"# bass: root and octave, a syncopated eighth feel; the second round pushes more",
		"track bass",
		"  A1:3 A1:3 A2:2 A1:2 A1:2 A2:2 A1:2 |   F1:3 F1:3 F2:2 F1:2 F1:2 F2:2 F1:2 |",
		"  C2:3 C2:3 C3:2 C2:2 C2:2 C3:2 C2:2 |   G1:3 G1:3 G2:2 G1:2 G1:2 G2:2 G1:2 |",
		"  A1:3 A1:3 A2:2 A1:2 A1:2 A2:2 A1:2 |   F1:3 F1:3 F2:2 F1:2 F1:2 F2:2 F1:2 |",
		"  D2:3 D2:3 D3:2 D2:2 D2:2 D3:2 D2:2 |   E2:3 E2:3 E3:2 E2:2 E2:2 E3:2 E2:2 |",
		"  A1:2 A1:2 A2:2 A1:2 A1:2 A1:2 A2:2 A1:2 |   F1:2 F1:2 F2:2 F1:2 F1:2 F1:2 F2:2 F1:2 |",
		"  C2:2 C2:2 C3:2 C2:2 C2:2 C2:2 C3:2 C2:2 |   G1:2 G1:2 G2:2 G1:2 G1:2 G1:2 G2:2 G1:2 |",
		"  A1:2 A1:2 A2:2 A1:2 A1:2 A1:2 A2:2 A1:2 |   F1:2 F1:2 F2:2 F1:2 F1:2 F1:2 F2:2 F1:2 |",
		"  D2:2 D2:2 D3:2 D2:2 D2:2 D2:2 D3:2 D2:2 |   E2:2 E2:2 E3:2 E2:2 E2:2 E2:2 E3:2 E2:2 |",
		"",
		"# arpeggio lead: sixteenths on the chord, accented on the beat; the second round leaves gaps",
		"track arp",
		"  [ A4@1 E5@.55 C5@.8 E5@.55 ]x3 A4@1 E5@.55 C5@.8 G5@.7 |",
		"  [ F4@1 C5@.55 A4@.8 C5@.55 ]x3 F4@1 C5@.55 A4@.8 E5@.7 |",
		"  [ E4@1 C5@.55 G4@.8 C5@.55 ]x3 E4@1 C5@.55 G4@.8 B4@.7 |",
		"  [ G4@1 D5@.55 B4@.8 D5@.55 ]x3 G4@1 D5@.55 B4@.8 F#5@.7 |",
		"  [ A4@1 E5@.55 C5@.8 E5@.55 ]x3 A4@1 E5@.55 C5@.8 G5@.7 |",
		"  [ F4@1 C5@.55 A4@.8 C5@.55 ]x3 F4@1 C5@.55 A4@.8 E5@.7 |",
		"  [ D4@1 A4@.55 F4@.8 A4@.55 ]x3 D4@1 A4@.55 F4@.8 C5@.7 |",
		"  [ E4@1 B4@.55 G#4@.8 B4@.55 ]x3 E4@1 B4@.55 G#4@.8 D5@.7 |",
		"  [ A4@1 . E5@.6 C5@.8 . E5@.6 A5@.9 . ]x2 |",
		"  [ F4@1 . C5@.6 A4@.8 . C5@.6 F5@.9 . ]x2 |",
		"  [ E4@1 . G4@.6 C5@.8 . G4@.6 E5@.9 . ]x2 |",
		"  [ G4@1 . D5@.6 B4@.8 . D5@.6 G5@.9 . ]x2 |",
		"  [ A4@1 . E5@.6 C5@.8 . E5@.6 A5@.9 . ]x2 |",
		"  [ F4@1 . C5@.6 A4@.8 . C5@.6 F5@.9 . ]x2 |",
		"  [ D4@1 . A4@.6 F4@.8 . A4@.6 D5@.9 . ]x2 |",
		"  [ E4@1 . B4@.6 G#4@.8 . B4@.6 E5@.9 . ]x2 |",
		"",
		"# soft chords, one a bar, the same eight bars twice",
		"track pad",
		"  [ A3+C4+E4:16 | A3+C4+F4:16 | G3+C4+E4:16 | G3+B3+D4:16 |",
		"    A3+C4+E4:16 | A3+C4+F4:16 | A3+D4+F4:16 | G#3+B3+E4:16 | ]x2",
		"",
		"# the melody enters in the fifth bar and answers itself in the second round",
		"track melody lead",
		"  [ .:16 | ]x4",
		"  .:2 E5:4 D5:2 C5:4 .:2 A4:2 |   C5:4 .:2 A4:2 C5:4 D5:4 |   D5:3 F5:3 E5:2 D5:4 .:4 |   E5:6 G#5:2 B5:4 .:4 |",
		"  A5:4 .:2 E5:2 C5:4 E5:4 |   F5:4 .:2 C5:2 A4:4 C5:4 |   E5:3 G5:3 E5:2 C5:4 .:4 |   D5:4 B4:4 D5:2 G5:6 |",
		"  A5:2 G5:2 E5:4 C5:4 D5:2 E5:2 |   F5:6 E5:2 C5:4 A4:4 |   D5:4 F5:4 A5:4 G5:2 F5:2 |   E5:8 .:4 B4:2 G#4:2 |",
		"",
		"# drums: a four-on-the-floor feel with the snare on two and four; a fill closes each round",
		"track drums",
		"  [ [ k+h:2 h:2@.5 s+h:2 h:2@.5 k+h:2 k:1@.7 h:1@.5 s+h:2 o:2@.6 | ]x7",
		"    k+h:2 h:2@.5 s+h:2 h:2@.5 s:1@.5 s:1@.6 s:1@.7 s:1@.8 s:1@.9 s:1 k+s:2 | ]x2",
		"",
		"song calm",
		"tempo 84",
		"",
		"track bass",
		"  A1:16 | F1:16 | C2:16 | G1:16 | A1:16 | F1:16 | C2:16 | G1:16 |",
		"",
		"track pad",
		"  A3+C4+E4:16 | A3+C4+F4:16 | G3+C4+E4:16 | G3+B3+D4:16 |",
		"  A3+C4+E4:16 | A3+C4+F4:16 | G3+C4+E4:16 | G3+B3+D4:16 |",
		"",
		"# a slow bell arpeggio, eighth notes",
		"track arp bell",
		"  [ A4:2@.5 E5:2@.4 C5:2@.45 E5:2@.4 ]x2 | [ F4:2@.5 C5:2@.4 A4:2@.45 C5:2@.4 ]x2 |",
		"  [ E4:2@.5 C5:2@.4 G4:2@.45 C5:2@.4 ]x2 | [ G4:2@.5 D5:2@.4 B4:2@.45 D5:2@.4 ]x2 |",
		"  [ A4:2@.5 E5:2@.4 C5:2@.45 E5:2@.4 ]x2 | [ F4:2@.5 C5:2@.4 A4:2@.45 C5:2@.4 ]x2 |",
		"  [ E4:2@.5 C5:2@.4 G4:2@.45 C5:2@.4 ]x2 | [ G4:2@.5 D5:2@.4 B4:2@.45 D5:2@.4 ]x2 |",
		"",
		"track melody lead",
		"  [ .:16 | ]x4",
		"  E5:6@.6 D5:2@.5 C5:8@.6 |   A4:8@.6 C5:8@.6 |   E5:6@.6 D5:2@.5 C5:8@.6 |   B4:12@.6 .:4 |",
		"",
	].join("\n");

	// A theme palette (lib/themeaudio.js) music part: { tempo, transpose, mode, instruments, kit }.
	// themed() returns a copy of a game song for it: the tempo of the main song becomes pal.tempo (the other
	// songs keep their tempo ratio), every note moves by `transpose` semitones after the pitch classes of `mode`
	// (a { pitchClass: semitones } map, e.g. minor to major) are shifted, and the song carries the instrument
	// and drum overrides for the engine. Bars, steps and rhythm stay: only the sound and the key change.
	var themedCache = {};
	function themed(name, pal, key) {
		var id = name + "/" + key;
		if (themedCache[id]) return themedCache[id];
		var base = song(name), main = song("main");
		if (!base) return null;
		var m = pal || {}, ratio = (m.tempo || main.tempo) / main.tempo, tempo = base.tempo * ratio;
		var scale = base.tempo / tempo, shift = m.mode || {}, trans = m.transpose || 0;
		var out = {};
		Object.keys(base).forEach(function (k) { out[k] = base[k]; });
		out.tempo = tempo;
		out.stepDur = base.stepDur * scale; out.barDur = base.barDur * scale; out.loopDuration = base.loopDuration * scale;
		out.events = base.events.map(function (e) {
			var c = {};
			Object.keys(e).forEach(function (k) { c[k] = e[k]; });
			c.time = e.time * scale; c.duration = e.duration * scale;
			if (e.freq > 0) {
				var midi = Math.round(69 + 12 * Math.log2(e.freq / 440));
				c.freq = e.freq * Math.pow(2, ((shift[((midi % 12) + 12) % 12] || 0) + trans) / 12);
			}
			return c;
		});
		out.instruments = {};
		Object.keys(INSTRUMENTS).forEach(function (v) {
			var o = {}, ov = (m.instruments && m.instruments[v]) || {};
			Object.keys(INSTRUMENTS[v]).forEach(function (k) { o[k] = INSTRUMENTS[v][k]; });
			Object.keys(ov).forEach(function (k) { o[k] = ov[k]; });
			out.instruments[v] = o;
		});
		out.kit = m.kit || {};
		out.theme = key;
		themedCache[id] = out;
		return out;
	}

	var parsed = null;
	// the parsed scores of the game, cached: { order, songs }
	function scores() { if (!parsed) parsed = parse(SCORE); return parsed; }
	// one song of the game by name ("main", "calm"), or null
	function song(name) { var s = scores().songs; return s.hasOwnProperty(name) ? s[name] : null; }

	var api = {
		SCORE: SCORE, INSTRUMENTS: INSTRUMENTS, DRUMS: DRUMS, DRUM_LETTERS: DRUM_LETTERS,
		noteFreq: noteFreq, parse: parse, scores: scores, song: song, noteLayers: noteLayers, drumLayers: drumLayers, themed: themed,
	};
	if (typeof module !== "undefined" && module.exports) module.exports = api;
	else root.Music = api;
})(typeof window !== "undefined" ? window : this);
