// The audio engine: everything is synthesised at run time with the Web Audio API from the data in
// lib/sounds.js (effects) and lib/music.js (a text score). No audio files, no libraries.
//
// Graph:  sound voices -> sfx bus ----\
//         music notes -> gate -> duck -> music bus --> master -> compressor -> soft clipper -> destination
// The compressor keeps stacked sounds from piling up; the clipper (a waveshaper that is the identity
// up to 0.8 and rounds off beyond it) guarantees the output never goes past 1.0.
//
// createEngine() makes one engine. The AudioContext is created by unlock(), which must be called from a
// user gesture (browsers refuse to start audio before one); until then every call is a silent no-op. Without
// Web Audio at all the engine stays silent and nothing throws. Pass { ctx } to run on a context you made
// (an OfflineAudioContext, in the checks).
//
// Voices: a sound being played is one voice, however many layers it has. At most MAX_VOICES play at once:
// beyond that the lowest-priority, oldest voice is cut (or the new sound is dropped if it is the weakest).
// The same sound is not started twice within its `gap` (lib/sounds.js), so a multiball hitting many
// blocks in one step stays clean.
//
// Music: a look-ahead scheduler wakes every TICK ms and schedules the notes that start in the next
// LOOKAHEAD seconds on the AudioContext clock (never on the timer clock), so the loop has no gaps and
// no drift. Every pass of the loop takes its events from Music.passEvents, so the sections that come back
// are varied. A paused song fades out and stops the notes already scheduled; resumed, it restarts at the
// beginning of the bar it was in.
//
// Layers: the notes of a song go through one gain per intensity layer (0..3). setIntensity(n) takes effect
// at the next bar line the scheduler reaches: from that bar the tracks above n are not scheduled any more
// and their layer fades out in LAYER_FADE (only the tails of notes that already ended at the line), the
// tracks that come in start on the line with a fade-in of the same length. A note is never cut halfway.
//
// Levels: the game song plays the version of the current level (lib/musicversion.js: key, order, hook, tempo,
// instrument). setLevel(key) with a new level brings the new version in at the next bar line, from its start,
// with the same crossfade as a theme change. The calm song has one version only.
(function (root) {
	"use strict";

	var LOOKAHEAD = 0.2;        // seconds of music scheduled ahead of the clock (a busy page thread up to this long leaves no gap)
	var TICK = 25;              // milliseconds between two runs of the scheduler
	var MAX_VOICES = 24;
	var SFX_LEVEL = 0.9;        // fixed trims of the two buses, under the user's sliders
	var MUSIC_LEVEL = 0.5;
	var CROSSFADE = 0.25;       // seconds: the old and new theme overlap at a bar line
	var FADE = 0.3;             // seconds: music fades when it changes or stops
	var FLOOR = 0.0001;         // exponential ramps cannot reach 0
	var LAYER_FADE = 0.15;      // seconds: a layer fades in or out at a bar line
	var LEVELS = 4;             // intensity layers 0..3

	// identity up to 0.8, then a smooth knee that stays below 1.0 whatever the input: |y| < 1
	function softClip(x) {
		var a = Math.abs(x);
		if (a <= 0.8) return x;
		var y = 0.8 + 0.2 * Math.tanh((a - 0.8) / 0.2);
		return x < 0 ? -y : y;
	}
	function clipCurve(n) {
		var c = new Float32Array(n);
		for (var i = 0; i < n; i++) c[i] = softClip(i / (n - 1) * 2 - 1);
		return c;
	}

	function createEngine(opts) {
		opts = opts || {};
		var Snd = opts.sounds || (typeof Sounds !== "undefined" ? Sounds : require("./sounds.js"));
		var Mus = opts.music || (typeof Music !== "undefined" ? Music : require("./music.js"));
		var Th = opts.themeAudio || (typeof ThemeAudio !== "undefined" ? ThemeAudio : require("./themeaudio.js"));
		var Ver = opts.versions || (typeof MusicVersion !== "undefined" ? MusicVersion : (typeof require === "function" ? require("./musicversion.js") : null));
		var later = opts.setTimeout || setTimeout, cancel = opts.clearTimeout || clearTimeout;

		var ctx = null, master, comp, shaper, sfxBus, musicBus, duckNode, noiseBuf;
		var levels = { master: 0.64, effects: 0.64, music: 0.36 };
		var voices = [], lastPlay = {}, noiseCursor = 0;
		var music = null, timer = null;
		var want = { song: null, paused: false };
		var intensity = LEVELS - 1;  // the game intensity the layered songs follow (everything until told otherwise)
		var theme = Th.DEFAULT;      // the colour theme whose palette the new sounds and the music use
		var level = "level:1";       // the level whose version of the game song plays (MusicVersion.levelKey)
		var stats = { played: 0, limited: 0, dropped: 0, stolen: 0, musicNotes: 0, lateSkipped: 0 };
		var debug = { log: null };

		// ---------- the context and the graph ----------
		function makeContext() {
			if (opts.ctx) return opts.ctx;
			var AC = opts.AudioContext || (typeof window !== "undefined" ? (window.AudioContext || window.webkitAudioContext) : null);
			if (!AC) return null;
			try { return new AC({ latencyHint: "interactive" }); } catch (e) { try { return new AC(); } catch (e2) { return null; } }
		}

		function buildGraph() {
			master = ctx.createGain();
			comp = ctx.createDynamicsCompressor();
			comp.threshold.value = -12; comp.knee.value = 8; comp.ratio.value = 10;
			comp.attack.value = 0.003; comp.release.value = 0.15;
			shaper = ctx.createWaveShaper();
			shaper.curve = clipCurve(2049);
			sfxBus = ctx.createGain();
			musicBus = ctx.createGain();
			duckNode = ctx.createGain();
			duckNode.connect(musicBus);
			sfxBus.connect(master);
			musicBus.connect(master);
			master.connect(comp);
			comp.connect(shaper);
			shaper.connect(ctx.destination);
			noiseBuf = makeNoise(ctx.sampleRate || 44100);
			applyLevels(true);
		}

		// two seconds of white noise from a small deterministic generator (the same on every run)
		function makeNoise(rate) {
			var n = Math.floor(rate * 2), buf = ctx.createBuffer(1, n, rate), d = buf.getChannelData(0), s = 22695477;
			for (var i = 0; i < n; i++) {
				s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
				d[i] = s / 2147483648 - 1;
			}
			return buf;
		}

		function ramp(param, v, secs) {
			var t = ctx.currentTime;
			param.cancelScheduledValues(t);
			if (secs > 0) { param.setValueAtTime(param.value, t); param.linearRampToValueAtTime(v, t + secs); }
			else param.setValueAtTime(v, t);
		}

		function applyLevels(instant) {
			if (!ctx) return;
			var s = instant ? 0 : 0.03;
			ramp(master.gain, levels.master, s);
			ramp(sfxBus.gain, levels.effects * SFX_LEVEL, s);
			ramp(musicBus.gain, levels.music * MUSIC_LEVEL, s);
		}

		// the three amplitudes (0..1) of the master, effects and music buses
		function setLevels(l) {
			["master", "effects", "music"].forEach(function (k) {
				var v = Number(l && l[k]);
				if (isFinite(v)) levels[k] = Math.max(0, Math.min(1, v));
			});
			applyLevels(false);
		}

		// create or resume the context; call it from a user gesture. Returns false when there is no Web Audio.
		function unlock() {
			if (!ctx) {
				ctx = makeContext();
				if (!ctx) return false;
				buildGraph();
			}
			if (ctx.state === "suspended" && ctx.resume && !asleep) { try { var p = ctx.resume(); if (p && p.catch) p.catch(function () {}); } catch (e) { /* refused: the next gesture tries again */ } }
			syncMusic();
			return true;
		}
		function isRunning() { return !!ctx && ctx.state === "running"; }

		// Muted or hidden: the context is suspended, so the audio thread does no work at all; awake again, it
		// resumes where it was. While asleep no effect is queued (they would all sound at once on waking).
		var asleep = false;
		function sleep(on) {
			asleep = !!on;
			if (!ctx) return;
			try {
				var p = null;
				if (asleep && ctx.state === "running" && ctx.suspend) p = ctx.suspend();
				else if (!asleep && ctx.state === "suspended" && ctx.resume) p = ctx.resume();
				if (p && p.catch) p.catch(function () {});
			} catch (e) { /* refused: the next call tries again */ }
		}

		// ---------- one layer -> a few nodes ----------
		function validFreq(f) { return typeof f === "number" && isFinite(f) && f >= 10 && f <= 22000; }

		// builds one layer from time t into dest; returns its sources (everything that must be stopped)
		function buildLayer(l, t, dest) {
			var env = l.env, hold = l.hold || 0, a = Math.max(env.a, 0.0005), d = Math.max(env.d, 0.001);
			var start = t + (l.at || 0), total = a + d + hold + env.r, end = start + total;
			var peak = Math.max(l.gain, FLOOR), sus = Math.max(env.s * peak, FLOOR);
			var sources = [], src, tail;

			if (l.wave === "noise") {
				src = ctx.createBufferSource();
				src.buffer = noiseBuf;
				src.loop = true;
				noiseCursor = (noiseCursor + 0.377) % 1.4;
			} else {
				if (!validFreq(l.f0)) return sources;
				src = ctx.createOscillator();
				src.type = l.wave;
				if (l.detune) src.detune.value = l.detune;
				if (l.arp) {
					var rate = l.arp.rate;
					l.arp.steps.forEach(function (st, i) { src.frequency.setValueAtTime(l.f0 * Math.pow(2, st / 12), start + i / rate); });
				} else {
					src.frequency.setValueAtTime(l.f0, start);
					if (validFreq(l.f1) && l.f1 !== l.f0) src.frequency.exponentialRampToValueAtTime(l.f1, start + Math.min(l.sweep || total, total));
				}
				if (l.vibrato) sources.push(modulator(l.vibrato.rate, l.vibrato.depth, src.detune, start, end));
			}
			tail = src;
			if (l.filter) {
				var f = ctx.createBiquadFilter();
				f.type = l.filter.type;
				f.Q.value = l.filter.q || 0.8;
				f.frequency.setValueAtTime(l.filter.f0, start);
				if (l.filter.f1 && l.filter.f1 !== l.filter.f0) f.frequency.exponentialRampToValueAtTime(l.filter.f1, start + Math.min(l.filter.sweep || total, total));
				tail.connect(f);
				tail = f;
			}
			var g = ctx.createGain();
			g.gain.setValueAtTime(FLOOR, start);
			g.gain.linearRampToValueAtTime(peak, start + a);
			g.gain.exponentialRampToValueAtTime(sus, start + a + d);
			g.gain.setValueAtTime(sus, start + a + d + hold);
			g.gain.exponentialRampToValueAtTime(FLOOR, end);
			g.gain.setValueAtTime(0, end);
			tail.connect(g);
			tail = g;
			if (l.tremolo) {
				var tg = ctx.createGain();
				tg.gain.value = 1 - l.tremolo.depth / 2;
				sources.push(modulator(l.tremolo.rate, l.tremolo.depth / 2, tg.gain, start, end));
				tail.connect(tg);
				tail = tg;
			}
			tail.connect(dest);

			if (l.wave === "noise") src.start(start, noiseCursor); else src.start(start);
			src.stop(end + 0.02);
			// when the source is done, take every node of the layer out of the graph
			src.onended = function () {
				try { src.disconnect(); if (tail !== src) tail.disconnect(); if (g !== tail) g.disconnect(); } catch (e) { /* already gone */ }
			};
			sources.push(src);
			return sources;
		}

		// a low-frequency oscillator adding `depth` times its sine to `param`
		function modulator(rate, depth, param, start, end) {
			var lfo = ctx.createOscillator(), amt = ctx.createGain();
			lfo.frequency.value = rate;
			amt.gain.value = depth;
			lfo.connect(amt);
			amt.connect(param);
			lfo.start(start);
			lfo.stop(end + 0.02);
			lfo.onended = function () { try { lfo.disconnect(); amt.disconnect(); } catch (e) { /* already gone */ } };
			return lfo;
		}

		// ---------- sound effects ----------
		function stopVoice(v, at) {
			try {
				v.out.gain.cancelScheduledValues(at);
				v.out.gain.setValueAtTime(v.out.gain.value, at);
				v.out.gain.linearRampToValueAtTime(0, at + 0.015);
			} catch (e) { /* the node is gone */ }
			v.sources.forEach(function (s) { try { s.stop(at + 0.02); } catch (e) { /* already stopped */ } });
			v.end = at + 0.02;
		}

		// plays a catalog sound; opts: row, speed, x (see Sounds.resolve) and when (a context time, default now).
		// Returns the voice, or null when nothing was played (locked, muted, rate-limited, dropped).
		function play(name, popts) {
			if (!ctx || ctx.state === "closed" || asleep) return null;
			var r = Snd.resolve(name, popts, Th.palette(theme).sfx);
			if (!r) return null;
			// no sound at all: do not build nodes nobody hears
			if (levels.master <= 0 || levels.effects <= 0) return null;
			var now = ctx.currentTime, when = popts && typeof popts.when === "number" ? popts.when : now;
			var last = lastPlay[r.key];
			if (last !== undefined && when >= last && when - last < r.gap / 1000) { stats.limited++; return null; }

			voices = voices.filter(function (v) { return v.end > now; });
			var active = voices.filter(function (v) { return v.start <= when && v.end > when; });
			if (active.length >= MAX_VOICES) {
				var victim = active.reduce(function (a, b) { return b.priority < a.priority || (b.priority === a.priority && b.start < a.start) ? b : a; });
				if (victim.priority > r.priority) { stats.dropped++; return null; }
				stopVoice(victim, Math.max(when, now));
				voices.splice(voices.indexOf(victim), 1);
				stats.stolen++;
			}
			lastPlay[r.key] = when;

			var out = ctx.createGain();
			out.gain.value = r.volume;
			var tail = out;
			if (ctx.createStereoPanner) {
				var pan = ctx.createStereoPanner();
				pan.pan.value = r.pan;
				out.connect(pan);
				tail = pan;
			}
			tail.connect(sfxBus);
			var sources = [];
			r.layers.forEach(function (l) { sources = sources.concat(buildLayer(l, when, out)); });
			var v = { name: name, start: when, end: when + r.duration + 0.03, priority: r.priority, out: out, sources: sources };
			voices.push(v);
			stats.played++;
			if (debug.log) debug.log.push({ kind: "sfx", name: name, at: when, now: now, opts: popts || null });
			return v;
		}

		function voiceCount() {
			if (!ctx) return 0;
			var now = ctx.currentTime;
			return voices.filter(function (v) { return v.start <= now && v.end > now; }).length;
		}

		// ---------- music ----------
		// a gate for the notes of one song; it fades in over fadeIn seconds starting at startAt (default now)
		function newGate(fadeIn, startAt) {
			var gate = ctx.createGain(), t = ctx.currentTime, s0 = Math.max(startAt || t, t);
			gate.gain.setValueAtTime(fadeIn > 0 ? 0 : 1, t);
			if (fadeIn > 0) {
				gate.gain.setValueAtTime(0, s0);
				gate.gain.linearRampToValueAtTime(1, s0 + fadeIn);
			}
			gate.connect(duckNode);
			return gate;
		}

		// the level a song plays at: a song without layers plays every track
		function levelFor(song) { return song.layered ? intensity : LEVELS - 1; }

		// one gain per layer behind the gate, open up to `level`
		function newLayers(gate, level) {
			var out = [];
			for (var l = 0; l < LEVELS; l++) {
				var g = ctx.createGain();
				g.gain.setValueAtTime(l <= level ? 1 : 0, ctx.currentTime);
				g.connect(gate);
				out.push(g);
			}
			return out;
		}

		// a playing song: `bar` (of the loop) starts at the context time `at`, with a gate fading in from there
		function newMusic(name, song, bar, at, fadeIn, level) {
			var events = Mus.passEvents(song, 0), i = 0, from = bar * song.barDur;
			while (i < events.length && events[i].time < from - 1e-6) i++;
			if (i >= events.length) { i = 0; from = 0; }
			var gate = newGate(fadeIn, at), lv = level === undefined ? levelFor(song) : level;
			return { name: name, theme: theme, vid: versionId(song), song: song, pass: 0, events: events, index: i, loopStart: at - from,
				gate: gate, layers: newLayers(gate, lv), level: lv, curBar: -1, sources: [], paused: false, pos: 0 };
		}

		// a new bar of m begins at time t: the layers follow the intensity asked for
		function enterBar(m, t) {
			var level = levelFor(m.song);
			if (level === m.level) return;
			for (var l = 0; l < LEVELS; l++) {
				var on = l <= level, was = l <= m.level;
				if (on === was) continue;
				var p = m.layers[l].gain;
				p.cancelScheduledValues(t);
				p.setValueAtTime(was ? 1 : 0, t);
				p.linearRampToValueAtTime(on ? 1 : 0, t + LAYER_FADE);
			}
			if (debug.log) debug.log.push({ kind: "layer", at: t, now: ctx.currentTime, from: m.level, level: level, bar: m.curBar % m.song.bars });
			m.level = level;
		}

		function scheduleNote(m, e, t) {
			var bright = e.drum ? 1 : (m.song.bright ? m.song.bright[m.level] : 1);
			var layers = e.drum ? Mus.drumLayers(e.drum, e.velocity, m.song.kit) : Mus.noteLayers(e.voice, e.freq, e.duration, e.velocity, m.song.instruments, bright);
			var dest = m.layers[e.layer] || m.layers[0];
			layers.forEach(function (l) { m.sources = m.sources.concat(buildLayer(l, t, dest)); });
			stats.musicNotes++;
			if (debug.log) debug.log.push({ kind: "music", song: m.song.name, version: m.vid, track: e.track, voice: e.voice, drum: e.drum, midi: e.midi, at: t, now: ctx.currentTime,
				bar: e.bar, step: e.step, section: e.section, entry: e.entry, pass: m.pass, layer: e.layer, level: m.level });
		}

		// schedules the notes of m that start before `horizon` (a context time); `now` is null when
		// rendering ahead of time, otherwise notes already past are skipped. The notes of the layers above the
		// current level are passed over; at the end of the loop the next pass (varied) comes in.
		function scheduleUntil(m, horizon, now, limit) {
			var guard = 0, most = limit || 8192;
			while (guard++ < most) {
				var ev = m.events;
				if (!ev.length) return;
				var e = ev[m.index], t = m.loopStart + e.time;
				if (t >= horizon) break;
				var abs = m.pass * m.song.bars + e.bar;
				if (abs !== m.curBar) { m.curBar = abs; enterBar(m, m.loopStart + e.bar * m.song.barDur); }
				if (e.layer <= m.level) {
					if (now !== null && t < now - 0.05) stats.lateSkipped++;
					else scheduleNote(m, e, t);
				}
				m.index++;
				if (m.index >= ev.length) {
					m.index = 0; m.pass++;
					m.loopStart += m.song.loopDuration;
					m.events = Mus.passEvents(m.song, m.pass);
				}
			}
		}

		function pump() {
			timer = null;
			var m = music;
			if (!m || m.paused || !ctx) return;
			var now = ctx.currentTime;
			scheduleUntil(m, now + LOOKAHEAD, now);
			var o = m.outgoing;
			if (o) {
				// the old theme plays on until the bar line, then fades under the new one
				scheduleUntil(o, Math.min(now + LOOKAHEAD, o.endAt), now);
				if (now >= o.endAt - 0.03) { silence(o, CROSSFADE); m.outgoing = null; }
			}
			// only the recent sources can still be sounding: keep the list short
			if (m.sources.length > 256) m.sources = m.sources.slice(-256);
			timer = later(pump, TICK);
		}
		function startTimer() { if (timer === null) timer = later(pump, TICK); }
		function stopTimer() { if (timer !== null) { cancel(timer); timer = null; } }

		function silence(m, fade) {
			var t = ctx.currentTime;
			try {
				m.gate.gain.cancelScheduledValues(t);
				m.gate.gain.setValueAtTime(m.gate.gain.value, t);
				m.gate.gain.linearRampToValueAtTime(0, t + fade);
			} catch (e) { /* gone */ }
			m.sources.forEach(function (s) { try { s.stop(t + fade + 0.02); } catch (e) { /* already stopped */ } });
			var gate = m.gate, layers = m.layers || [];
			later(function () { try { layers.forEach(function (g) { g.disconnect(); }); gate.disconnect(); } catch (e) { /* already gone */ } }, (fade + 0.1) * 1000);
			m.sources = [];
		}

		function switchTo(song, name) {
			if (music) { if (music.outgoing) silence(music.outgoing, FADE); silence(music, FADE); music = null; }
			music = newMusic(name, song, 0, ctx.currentTime + 0.06, FADE * 0.8);
			startTimer();
		}

		// the theme changed under a playing song: the new theme's song comes in at the next bar line, at the same
		// entry of its order (and the same bar inside it when it fits, see Music.matchBar), while the old one fades out.
		// fromStart (a new level): the new version comes in at the next bar line from its own start.
		function changeTheme(song, fromStart) {
			var m = music, t = ctx.currentTime, old = m.song;
			if (m.paused) {
				var b = fromStart ? 0 : Mus.matchBar(old, Math.floor(m.pos / old.barDur + 1e-9) % old.bars, song);
				m.song = song; m.theme = theme; m.vid = versionId(song); m.pass = 0; m.events = Mus.passEvents(song, 0);
				m.pos = b * song.barDur;
				return;
			}
			if (m.outgoing) { silence(m.outgoing, 0.05); m.outgoing = null; }
			var pos = Math.max(0, t + 0.04 - m.loopStart);
			var nextBar = Math.floor(pos / old.barDur + 1e-9) + 1;
			var boundary = m.loopStart + nextBar * old.barDur;
			var target = fromStart ? 0 : Mus.matchBar(old, nextBar % old.bars, song);
			var n = newMusic(m.name, song, target, boundary, CROSSFADE, song.layered ? m.level : undefined);
			if (debug.log) debug.log.push({ kind: "switch", at: boundary, now: t, from: m.vid, to: n.vid, bar: target, fromStart: !!fromStart, oldBarDur: old.barDur, oldLoopStart: m.loopStart });
			m.endAt = boundary;
			n.outgoing = m;
			music = n;
		}

		function pauseCurrent() {
			var m = music, t = ctx.currentTime;
			if (m.outgoing) { silence(m.outgoing, 0.05); m.outgoing = null; }
			var pos = Math.max(0, t - m.loopStart);
			m.pos = pos % m.song.loopDuration;
			m.paused = true;
			stopTimer();
			silence(m, 0.06);
		}

		function resumeCurrent() {
			var m = music, t = ctx.currentTime;
			var barStart = Math.floor(m.pos / m.song.barDur + 1e-9) * m.song.barDur;
			var ev = m.events, i = 0;
			while (i < ev.length && ev[i].time < barStart - 1e-6) i++;
			if (i >= ev.length) { i = 0; barStart = 0; }
			m.index = i;
			m.loopStart = t + 0.08 - barStart;
			m.gate = newGate(0.08);
			m.layers = newLayers(m.gate, m.level);
			m.curBar = -1;
			m.sources = [];
			m.paused = false;
			startTimer();
		}

		function stopCurrent(fade) {
			stopTimer();
			if (music) { if (music.outgoing) silence(music.outgoing, fade); silence(music, fade); music = null; }
		}

		// the song a role plays in the current theme; the game song ("main") in the version of the current level
		function songFor(name, lv) {
			var pal = Th.palette(theme).music, song = Mus.themed(name, pal, theme);
			if (song && name === "main" && Ver) song = Ver.forLevel(song, pal, lv === undefined ? level : lv);
			return song;
		}
		function versionId(song) { return song.version ? song.version.id : song.theme + "|" + song.name; }

		// brings the playing music in line with what the game wants (want.song, want.paused)
		function syncMusic() {
			if (!ctx) return;
			var song = want.song ? songFor(want.song) : null;
			if (!song) { stopCurrent(FADE); return; }
			if (music && music.name === want.song) {
				if (music.theme !== theme) changeTheme(song);
				else if (music.vid !== versionId(song)) changeTheme(song, true);
				if (want.paused && !music.paused) pauseCurrent();
				else if (!want.paused && music.paused) resumeCurrent();
				return;
			}
			if (want.paused) {
				// the song to come starts paused: nothing to play yet, but the old one must go quiet
				if (music && !music.paused) pauseCurrent();
				return;
			}
			switchTo(song, want.song);
		}

		// the colour theme (a key of THEMES): new sounds use its palette at once, the playing music crosses over at the next bar line
		function setTheme(name) {
			var n = Th.known(name) ? name : Th.DEFAULT;
			if (n === theme) return;
			theme = n;
			syncMusic();
		}

		// the song to play ("main" for the game, "calm" for the screens, or null for none) and whether it is
		// paused (a tab hidden, a menu open); the theme picks which song that is
		function setMusic(name, paused) {
			want.song = name || null;
			want.paused = !!paused;
			syncMusic();
		}

		// the level being played (MusicVersion.levelKey): a new one brings its version of the game song at the next bar line
		function setLevel(key) {
			var k = typeof key === "string" && key ? key : "level:1";
			if (k === level) return;
			level = k;
			syncMusic();
		}

		// the game intensity 0..3 (Music.intensity): the layered song follows it from the next bar line
		function setIntensity(n) {
			var v = Math.round(Number(n));
			if (isFinite(v)) intensity = Math.max(0, Math.min(LEVELS - 1, v));
		}

		// the music goes down for `secs` seconds (a stinger plays) and comes back
		function duck(secs, amount) {
			if (!ctx) return;
			var t = ctx.currentTime, p = duckNode.gain, a = amount === undefined ? 0.3 : amount;
			p.cancelScheduledValues(t);
			p.setValueAtTime(p.value, t);
			p.linearRampToValueAtTime(a, t + 0.05);
			p.setValueAtTime(a, t + secs);
			p.linearRampToValueAtTime(1, t + secs + 0.5);
		}

		// schedules `seconds` of a song at once, from time 0 of the context (for an offline render);
		// ropts: { bar (of the loop to start from, default 0), intensity (default the current one), level (a level key,
		// default the current level) }
		function renderMusic(name, seconds, ropts) {
			if (!ctx) return 0;
			var o = ropts || {}, song = songFor(name, o.level);
			if (!song) return 0;
			var before = stats.musicNotes, keep = intensity;
			if (o.intensity !== undefined) setIntensity(o.intensity);
			var m = newMusic(name, song, o.bar || 0, 0, 0);
			scheduleUntil(m, seconds, null, Infinity);
			intensity = keep;
			return stats.musicNotes - before;
		}

		// where the music is now: the song, the entry of its order and the section, the bar, the pass, the level
		function musicState() {
			if (!music) return null;
			var m = music, s = m.song, t = ctx.currentTime;
			var bar = ((Math.floor((m.paused ? m.pos : t - m.loopStart) / s.barDur + 1e-9) % s.bars) + s.bars) % s.bars;
			var k = Mus.entryAt(s, bar);
			return { name: m.name, song: s.name, theme: m.theme, crossfading: !!m.outgoing, paused: m.paused, loopStart: m.loopStart,
				index: m.index, timerActive: timer !== null, pass: m.pass, level: m.level, intensity: intensity, bar: bar, entry: k, section: s.plan[k].section,
				version: s.version || null, vid: m.vid, barDur: s.barDur, tempo: s.tempo, key: s.key ? s.key.root + " " + s.key.mode : null };
		}

		// a context given by the caller (an offline render) is ready at once: it needs no gesture
		if (opts.ctx) { ctx = opts.ctx; buildGraph(); }

		return {
			unlock: unlock, isRunning: isRunning, sleep: sleep, get asleep() { return asleep; }, setLevels: setLevels, setTheme: setTheme, setLevel: setLevel,
			get theme() { return theme; }, get level() { return level; }, play: play, setMusic: setMusic, setIntensity: setIntensity, duck: duck,
			get intensity() { return intensity; },
			renderMusic: renderMusic, voiceCount: voiceCount,
			get ctx() { return ctx; },
			get graph() { return ctx ? { master: master, sfxBus: sfxBus, musicBus: musicBus, duck: duckNode, compressor: comp, shaper: shaper } : null; },
			get musicState() { return musicState(); },
			get stats() { return stats; },
			get levels() { return levels; },
			debug: debug,
			MAX_VOICES: MAX_VOICES, LOOKAHEAD: LOOKAHEAD, TICK: TICK, LAYER_FADE: LAYER_FADE,
		};
	}

	var api = { createEngine: createEngine, softClip: softClip, clipCurve: clipCurve, MAX_VOICES: MAX_VOICES, LOOKAHEAD: LOOKAHEAD, TICK: TICK, LAYER_FADE: LAYER_FADE };
	if (typeof module !== "undefined" && module.exports) module.exports = api;
	else root.AudioEngine = api;
})(typeof window !== "undefined" ? window : this);
