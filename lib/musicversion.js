// One song per theme, one version of it per level. The theme picks the song (style, instruments, chords, main
// melody); the level picks which version of that song plays, from a seed, and only among safe options:
//   key     the written key, or the whole song a perfect fourth or a perfect fifth up (chords, bass, melody,
//           everything); a track that would leave the range of its voice (Music.RANGES) moves down an octave
//   order   one of the orders the song gives (`order B: ...` in lib/music.js)
//   hook    the written hook or one of its hand-written alternatives (`alt` in lib/music.js)
//   tempo   the written tempo or up to TEMPO_SPAN bpm away
//   swap    none, or one of the instrument alternatives of the theme palette (lib/themeaudio.js music.swaps)
//   salt    the level seed goes into the variation seed, so the repeats differ from level to level
// Every version passes the gates below (melody on the chords, no wide leaps, no long runs of one pitch, the hook
// in every chorus, every note in range). A version that fails one falls back, always in the same way, to a
// plainer one, and in the end to the song as written. The same theme and level give the same music to everyone.
// Pure, no Web Audio and no DOM: Node tests it.
(function (root) {
	"use strict";

	var Mus = typeof Music !== "undefined" ? Music : require("./music.js");
	var End = typeof Endless !== "undefined" ? Endless : (typeof require === "function" ? require("./endless.js") : null);

	var KEYS = [{ name: "written", shift: 0 }, { name: "fourth up", shift: 5 }, { name: "fifth up", shift: 7 }];
	var TEMPO_SPAN = 4;
	var TEMPOS = [0, -4, -2, 2, 4];
	var GATES = { chordTones: 0.75, leap: 12, repeats: 4, passes: 3 };
	var HAND_MADE = 8;               // the hand-made levels of lib/levels.js (the campaign generates the ones after)
	var NAMES = ["C", "Db", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];

	// ---------- the seed of a level ----------
	// info: { mode: "campaign" | "levels" | "endless", index (0-based level), seed (the endless seed) } -> a text.
	// The hand-made levels have a fixed key per level (Levels mode plays the same as the campaign); a generated
	// campaign level has the seed of its blocks (Endless.deriveSeed of the fixed campaign seed); an endless level
	// has the seed of the run and its depth.
	function levelKey(info) {
		var i = Math.max(0, Math.floor(Number(info && info.index) || 0)), mode = info && info.mode;
		if (mode === "endless") return "endless:" + String(info.seed || "") + ":" + (i + 1);
		if (i < HAND_MADE || !End) return "level:" + (i + 1);
		return "level:" + End.deriveSeed(End.CAMPAIGN_SEED, i + 1);
	}
	// the first level of the campaign (and of the Levels mode) plays the song as written
	function isCanonical(key) { return !key || key === "level:1"; }

	// ---------- what a song offers ----------
	// the keys a song can move to: those where every track stays in the range of its voice
	function keysOf(song) {
		if (!song.keysFit) song.keysFit = KEYS.filter(function (k) { return trackShifts(song, song.sections, k.shift) !== null; });
		return song.keysFit;
	}
	function options(song, pal) {
		var swaps = (pal && pal.swaps) || [];
		return {
			keys: keysOf(song), orders: song.orders.map(function (o) { return o.label; }),
			hooks: ["written"].concat(song.hook ? song.hook.alts.map(function (a) { return a.name; }) : []),
			tempos: TEMPOS.slice(), swaps: ["none"].concat(swaps.map(function (w) { return w.name; })),
		};
	}

	var CANON = { key: 0, order: 0, hook: 0, tempo: 0, swap: 0 };
	// the choice of a level: an index into each list of options
	function choose(song, pal, key) {
		if (isCanonical(key)) return copy(CANON);
		var o = options(song, pal), rnd = Mus.randomFrom(Mus.seedOf("version|" + song.name + "|" + key));
		rnd(); rnd();
		function pick(list) { return Math.floor(rnd() * list.length); }
		return { key: pick(o.keys), order: pick(o.orders), hook: pick(o.hooks), tempo: pick(o.tempos),
			swap: o.swaps.length > 1 && rnd() < 0.5 ? 1 + Math.floor(rnd() * (o.swaps.length - 1)) : 0 };
	}
	function copy(c) { return { key: c.key, order: c.order, hook: c.hook, tempo: c.tempo, swap: c.swap }; }

	// the choices tried in turn: the one of the level, then plainer ones, the written song last
	function fallbacks(c) {
		var out = [copy(c)], d = copy(c);
		d.hook = 0; out.push(copy(d));
		d.key = 0; out.push(copy(d));
		d.order = 0; out.push(copy(d));
		out.push(copy(CANON));
		var seen = {};
		return out.filter(function (x) { var k = JSON.stringify(x); if (seen[k]) return false; seen[k] = true; return true; });
	}

	// ---------- building a version ----------
	function transposeSymbol(sym, t) {
		var m = /^([A-G][#b]?)(.*?)(?:\/([A-G][#b]?))?$/.exec(sym);
		if (!m || !t) return sym;
		function name(n) { return NAMES[Mus.pc(Mus.noteMidi(n + "4") + t)]; }
		return name(m[1]) + m[2] + (m[3] ? "/" + name(m[3]) : "");
	}

	// the shift of every track in every section for a key shift t: { track: { section: semitones } }. A track
	// moves by t, or by t an octave lower or higher, the smallest move that keeps all its notes in the range of
	// its voice; when no move fits the whole track, each section of it folds on its own (a bass line keeps its
	// shape inside a section and changes octave between sections). null when a section fits no move at all.
	function trackShifts(song, sections, t) {
		var out = {}, names = Object.keys(sections);
		function span(list) {
			var lo = Infinity, hi = -Infinity;
			list.forEach(function (e) { if (e.midi !== null) { lo = Math.min(lo, e.midi); hi = Math.max(hi, e.midi); } });
			return [lo, hi];
		}
		function best(r, range) {
			if (r[0] === Infinity) return t;
			var ways = [t, t - 12, t + 12].filter(function (s) { return r[0] + s >= range[0] && r[1] + s <= range[1]; })
				.sort(function (a, b) { return Math.abs(a) - Math.abs(b); });
			return ways.length ? ways[0] : null;
		}
		for (var i = 0; i < song.tracks.length; i++) {
			var tr = song.tracks[i], range = Mus.RANGES[tr.voice], per = {};
			out[tr.name] = per;
			if (tr.voice === "drums" || !range) { names.forEach(function (n) { per[n] = tr.voice === "drums" ? 0 : t; }); continue; }
			var all = [];
			names.forEach(function (n) { all = all.concat(sections[n].tracks[tr.name] || []); });
			var whole = best(span(all), range);
			for (var k = 0; k < names.length; k++) {
				var sh = whole !== null ? whole : best(span(sections[names[k]].tracks[tr.name] || []), range);
				if (sh === null) return null;
				per[names[k]] = sh;
			}
		}
		return out;
	}

	function evCopy(e, shift) { return { start: e.start, len: e.len, midi: e.midi === null ? null : e.midi + shift, drum: e.drum, velocity: e.velocity }; }

	// the sections with the chosen hook in place (no transposition yet)
	function withHook(song, hookIndex) {
		var out = {};
		Object.keys(song.sections).forEach(function (n) { out[n] = song.sections[n]; });
		var h = song.hook;
		if (!h || !hookIndex) return out;
		var alt = h.alts[hookIndex - 1], sec = song.sections[h.section], tracks = {};
		Object.keys(sec.tracks).forEach(function (t) { tracks[t] = sec.tracks[t]; });
		var inPlace = function (s) { return h.places.some(function (at) { return s >= at && s < at + h.steps; }); };
		var evs = sec.tracks[h.track].filter(function (e) { return !inPlace(e.start); }).map(function (e) { return evCopy(e, 0); });
		h.places.forEach(function (at, i) { alt.places[i].forEach(function (e) { var c = evCopy(e, 0); c.start += at; evs.push(c); }); });
		tracks[h.track] = evs.sort(function (a, b) { return a.start - b.start; });
		out[h.section] = { name: sec.name, bars: sec.bars, tracks: tracks, chords: sec.chords };
		return out;
	}

	// a version of a themed song (Music.themed) for a choice; null when the key does not fit the ranges
	function build(song, pal, c, salt) {
		var o = options(song, pal), t = o.keys[c.key].shift;
		var hooked = withHook(song, c.hook), shifts = trackShifts(song, hooked, t);
		if (!shifts) return null;
		var sections = {};
		Object.keys(hooked).forEach(function (n) {
			var sec = hooked[n], tracks = {};
			Object.keys(sec.tracks).forEach(function (tn) { tracks[tn] = sec.tracks[tn].map(function (e) { return evCopy(e, shifts[tn] ? shifts[tn][n] : 0); }); });
			sections[n] = { name: sec.name, bars: sec.bars, tracks: tracks, chords: sec.chords ? sec.chords.map(function (ch) {
				return { start: ch.start, len: ch.len, symbol: transposeSymbol(ch.symbol, t), pcs: ch.pcs.map(function (p) { return (p + t) % 12; }) };
			}) : null };
		});
		var v = {};
		Object.keys(song).forEach(function (k) { v[k] = song[k]; });
		var order = song.orders[c.order];
		v.sections = sections;
		v.plan = Mus.makePlan(sections, order.names.map(function (n) { return { name: n }; }), song);
		v.bars = v.plan.reduce(function (n, p) { return n + p.bars; }, 0);
		v.tempo = song.tempo + o.tempos[c.tempo];
		v.stepDur = 60 / v.tempo / v.stepsPerBeat;
		v.barDur = v.stepDur * v.stepsPerBar;
		v.loopDuration = v.bars * v.barDur;
		var root = NAMES[Mus.pc(Mus.noteMidi(song.key.root + "4") + t)];
		v.key = { root: root, mode: song.key.mode, pcs: song.key.pcs.map(function (p) { return (p + t) % 12; }) };
		v.salt = salt || "";
		var hookNotes = song.hook ? (c.hook ? song.hook.alts[c.hook - 1].places : song.hook.written) : null;
		v.hookNotes = hookNotes ? hookNotes.map(function (list) { return list.map(function (e) { return evCopy(e, shifts[song.hook.track][song.hook.section]); }); }) : null;
		if (c.swap) {
			var w = pal.swaps[c.swap - 1], inst = {};
			Object.keys(song.instruments).forEach(function (k) { inst[k] = song.instruments[k]; });
			var merged = {};
			Object.keys(inst[w.voice]).forEach(function (k) { merged[k] = inst[w.voice][k]; });
			Object.keys(w.instrument).forEach(function (k) { merged[k] = w.instrument[k]; });
			inst[w.voice] = merged;
			v.instruments = inst;
		}
		v.version = { key: o.keys[c.key].name, root: root, shift: t, order: order.label, hook: o.hooks[c.hook],
			tempo: v.tempo, swap: o.swaps[c.swap], choice: copy(c) };
		v.events = Mus.passEvents(v, 0);
		return v;
	}

	// ---------- the gates ----------
	// the melody notes of a pass, one per onset, in time order
	function melodyOf(v, evs) {
		var name = v.hook ? v.hook.track : "melody";
		return evs.filter(function (e) { return e.track === name && e.midi !== null; });
	}

	// the checks of one pass: { chordTones (share of strong-beat melody notes on a chord tone), leap (widest),
	// repeats (longest run of one pitch), hookMissing (choruses without the hook), outOfRange (notes) }
	function measure(v, evs) {
		var mel = melodyOf(v, evs), strong = 0, onChord = 0, leap = 0, run = 1, longest = mel.length ? 1 : 0, beat2 = v.stepsPerBeat * 2;
		mel.forEach(function (e, i) {
			if (e.step % beat2 === 0 && e.chord) { strong++; if (e.chord.indexOf(Mus.pc(e.midi)) >= 0) onChord++; }
			if (i > 0) {
				var p = mel[i - 1];
				leap = Math.max(leap, Math.abs(e.midi - p.midi));
				run = e.midi === p.midi ? run + 1 : 1;
				longest = Math.max(longest, run);
			}
		});
		var out = 0;
		evs.forEach(function (e) {
			var r = Mus.RANGES[e.voice];
			if (r && e.midi !== null && (e.midi < r[0] || e.midi > r[1])) out++;
		});
		var missing = 0, h = v.hook;
		if (h && v.hookNotes) {
			v.plan.forEach(function (p, k) {
				if (p.section !== h.section) return;
				var base = p.startBar * v.stepsPerBar;
				h.places.forEach(function (at, i) {
					var got = mel.filter(function (e) { return e.entry === k && e.bar * v.stepsPerBar + e.step >= base + at && e.bar * v.stepsPerBar + e.step < base + at + h.steps; })
						.map(function (e) { return (e.bar * v.stepsPerBar + e.step - base - at) + ":" + e.midi; }).join(" ");
					var want = v.hookNotes[i].map(function (e) { return e.start + ":" + e.midi; }).join(" ");
					if (got !== want) missing++;
				});
			});
		}
		return { chordTones: strong ? onChord / strong : 1, leap: leap, repeats: longest, hookMissing: missing, outOfRange: out };
	}

	// the gates over the first passes of a version: { ok, failed: [names], worst: the measures at their worst }
	function check(v) {
		var worst = { chordTones: 1, leap: 0, repeats: 0, hookMissing: 0, outOfRange: 0 };
		for (var pass = 0; pass < GATES.passes; pass++) {
			var m = measure(v, Mus.passEvents(v, pass));
			worst.chordTones = Math.min(worst.chordTones, m.chordTones);
			worst.leap = Math.max(worst.leap, m.leap);
			worst.repeats = Math.max(worst.repeats, m.repeats);
			worst.hookMissing += m.hookMissing;
			worst.outOfRange += m.outOfRange;
		}
		var failed = [];
		if (worst.chordTones < GATES.chordTones) failed.push("chordTones");
		if (worst.leap > GATES.leap) failed.push("leap");
		if (worst.repeats > GATES.repeats) failed.push("repeats");
		if (worst.hookMissing) failed.push("hook");
		if (worst.outOfRange) failed.push("range");
		return { ok: !failed.length, failed: failed, worst: worst };
	}

	// ---------- the version of a level ----------
	var cache = [], CACHE = 24;
	// the version of a themed song (Music.themed "main") for a level key (levelKey); pal is the theme's music palette.
	// The result is a song for the engine, with `version`: { key, root, shift, order, hook, tempo, swap, choice,
	// level, fallback (how many choices were refused before it), refused: [gates that failed], id }
	function forLevel(song, pal, key) {
		if (!song) return null;
		key = key || "level:1";
		for (var i = 0; i < cache.length; i++) if (cache[i].song === song && cache[i].key === key) return cache[i].v;
		var salt = isCanonical(key) ? "" : key, tries = fallbacks(choose(song, pal, key)), v = null, refused = [], n = 0;
		for (; n < tries.length; n++) {
			var cand = build(song, pal, tries[n], salt);
			if (!cand) { refused.push("key range"); continue; }
			var g = check(cand);
			if (g.ok) { v = cand; break; }
			refused.push(g.failed.join("+"));
		}
		if (!v) { v = build(song, pal, CANON, ""); n = tries.length; }
		v.version.level = key;
		v.version.fallback = n;
		v.version.refused = refused;
		v.version.id = song.theme + "|" + song.name + "|" + key;
		cache.push({ song: song, key: key, v: v });
		if (cache.length > CACHE) cache.shift();
		return v;
	}

	var api = {
		KEYS: KEYS, TEMPOS: TEMPOS, TEMPO_SPAN: TEMPO_SPAN, GATES: GATES, HAND_MADE: HAND_MADE,
		levelKey: levelKey, isCanonical: isCanonical, options: options, choose: choose, fallbacks: fallbacks,
		build: build, measure: measure, check: check, forLevel: forLevel, transposeSymbol: transposeSymbol,
	};
	if (typeof module !== "undefined" && module.exports) module.exports = api;
	else root.MusicVersion = api;
})(typeof window !== "undefined" ? window : this);
