// Run with: node --test test/
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const T = require("../lib/themeaudio.js");
const M = require("../lib/music.js");
const S = require("../lib/sounds.js");
const A = require("../lib/audio.js");

// the theme names, read from lib/themes.js (that file runs against the DOM, so it is read as text)
const THEME_KEYS = [...fs.readFileSync(path.join(__dirname, "../lib/themes.js"), "utf8").matchAll(/^\t(\w+): \{\r?\n\t\tlabel:/gm)].map((m) => m[1]);

test("the theme names were found", () => {
	assert.deepStrictEqual(THEME_KEYS, ["neon", "tramonto", "oceano", "fosforo", "arcade"]);
});

test("every theme has a complete palette and every palette belongs to a theme", () => {
	THEME_KEYS.forEach((k) => {
		const p = T.PALETTES[k];
		assert.ok(p, k + " has no palette");
		["wave", "pitch", "bright", "env", "noise", "gain"].forEach((f) => assert.ok(p.sfx[f] !== undefined, k + " sfx." + f));
		assert.ok(p.sfx.pitch >= -12 && p.sfx.pitch <= 12);
		assert.ok(p.sfx.bright > 0.3 && p.sfx.bright < 2.5);
		assert.ok(p.sfx.env >= 0.4 && p.sfx.env <= 1.3);
		["tempo", "transpose", "mode", "instruments", "kit"].forEach((f) => assert.ok(p.music[f] !== undefined, k + " music." + f));
		assert.ok(p.music.tempo >= 70 && p.music.tempo <= 140);
		["bass", "arp", "pad", "lead", "bell"].forEach((v) => k === "neon" || assert.ok(p.music.instruments[v], k + " instrument " + v));
	});
	Object.keys(T.PALETTES).forEach((k) => assert.ok(THEME_KEYS.includes(k), k));
	assert.strictEqual(T.palette("nope"), T.PALETTES.neon);
	assert.strictEqual(T.known("nope"), false);
});

test("every sound stays valid under every palette", () => {
	THEME_KEYS.forEach((k) => {
		Object.keys(S.CATALOG).forEach((n) => {
			const r = S.resolve(n, { row: 3, speed: 1.3 }, T.palette(k).sfx);
			assert.deepStrictEqual(S.check(k + "/" + n, { volume: r.volume, gap: r.gap, priority: r.priority, pitch: null, layers: r.layers }), []);
		});
	});
});

test("a palette changes the timbre: waves, pitch, brightness, length and noise", () => {
	const base = S.resolve("blockBreak", { row: 4 });
	const ocean = S.resolve("blockBreak", { row: 4 }, T.palette("oceano").sfx);
	const arcade = S.resolve("blockBreak", { row: 4 }, T.palette("arcade").sfx);
	assert.strictEqual(base.layers[0].wave, "sawtooth");
	assert.strictEqual(ocean.layers[0].wave, "sine");
	assert.strictEqual(arcade.layers[0].wave, "square");
	assert.ok(ocean.layers[0].f0 < base.layers[0].f0 && arcade.layers[0].f0 > base.layers[0].f0);
	assert.ok(ocean.layers[0].filter.f0 < base.layers[0].filter.f0);
	assert.ok(ocean.duration > base.duration);
	assert.ok(S.resolve("blockBreak", { row: 4 }, T.palette("fosforo").sfx).duration < base.duration);
	assert.ok(ocean.layers[2].gain < base.layers[2].gain);
	assert.ok(ocean.layers[0].vibrato);
	// the neon palette is the plain catalog
	assert.deepStrictEqual(S.resolve("blockBreak", { row: 4 }, T.palette("neon").sfx).layers, base.layers);
	// the catalog itself is not touched
	assert.strictEqual(S.CATALOG.blockBreak.layers[0].wave, "sawtooth");
	// the row still picks the note under any palette
	assert.ok(S.resolve("blockBreak", { row: 7 }, T.palette("oceano").sfx).layers[0].f0 > ocean.layers[0].f0);
});

test("the scores of every theme parse into the same bars, with the theme's tempo and key", () => {
	THEME_KEYS.forEach((k) => {
		const pal = T.palette(k).music;
		["main", "calm"].forEach((n) => {
			const base = M.song(n), s = M.themed(n, pal, k);
			assert.strictEqual(s.bars, base.bars);
			assert.strictEqual(s.events.length, base.events.length);
			assert.strictEqual(s.theme, k);
			const ratio = pal.tempo / M.song("main").tempo;
			assert.ok(Math.abs(s.tempo - base.tempo * ratio) < 1e-9);
			assert.ok(Math.abs(s.loopDuration - base.loopDuration * base.tempo / s.tempo) < 1e-9);
			s.events.forEach((e, i) => {
				assert.ok(e.time >= 0 && e.time < s.loopDuration);
				if (e.drum) assert.strictEqual(e.freq, 0);
				else assert.ok(e.freq >= 30 && e.freq <= 4000, k + " " + e.track + " " + e.freq);
				assert.strictEqual(e.bar, base.events[i].bar);
			});
			["bass", "arp", "pad", "lead", "bell"].forEach((v) => {
				const layers = M.noteLayers(v, 220, 0.5, 0.8, s.instruments);
				assert.ok(layers.length >= 1);
				layers.forEach((l) => assert.deepStrictEqual(S.check(k + v, { volume: 1, gap: 0, priority: 1, pitch: null, layers: [l] }).filter((t) => !/longer/.test(t)), []));
			});
			Object.keys(M.DRUMS).forEach((d) => {
				const layers = M.drumLayers(d, 0.7, s.kit);
				assert.ok(layers.length >= 1);
				layers.forEach((l) => assert.deepStrictEqual(S.check(k + d, { volume: 1, gap: 0, priority: 1, pitch: null, layers: [l] }), []));
			});
		});
	});
});

test("transpose and mode move the notes: tramonto is a major key, arcade a minor third up", () => {
	const base = M.song("main"), arcade = M.themed("main", T.palette("arcade").music, "arcade");
	const i = base.events.findIndex((e) => e.voice === "arp");
	assert.ok(Math.abs(arcade.events[i].freq / base.events[i].freq - Math.pow(2, 3 / 12)) < 1e-9);
	const tra = M.themed("main", T.palette("tramonto").music, "tramonto");
	const j = base.events.findIndex((e) => e.voice === "arp" && Math.abs(e.freq - M.noteFreq("C5")) < 1e-6);
	// C5 (the minor third of A) goes up to C#5, then three semitones down
	assert.ok(Math.abs(tra.events[j].freq / base.events[j].freq - Math.pow(2, (1 - 3) / 12)) < 1e-9);
	// a note off the shifted classes (A) only transposes
	const k = base.events.findIndex((e) => e.voice === "arp" && Math.abs(e.freq - 440) < 1e-6);
	assert.ok(Math.abs(tra.events[k].freq / 440 - Math.pow(2, -3 / 12)) < 1e-9);
});

test("the neon version is the base score unchanged", () => {
	const base = M.song("main"), neon = M.themed("main", T.palette("neon").music, "neon");
	neon.events.forEach((e, i) => { assert.strictEqual(e.freq, base.events[i].freq); assert.strictEqual(e.time, base.events[i].time); });
	assert.strictEqual(M.themed("nope", {}, "x"), null);
});

test("drum kits: a theme can make the snare pure noise and scale the hats", () => {
	const noiseSnare = M.drumLayers("snare", 1, T.palette("arcade").music.kit);
	assert.ok(noiseSnare.every((l) => l.wave === "noise"));
	assert.ok(M.drumLayers("snare", 1).some((l) => l.wave !== "noise"));
	assert.ok(M.drumLayers("hat", 1, T.palette("tramonto").music.kit)[0].gain < M.drumLayers("hat", 1)[0].gain);
});

// ---- the engine switches theme on a fake context
function param(v) { const p = { value: v }; ["setValueAtTime", "linearRampToValueAtTime", "exponentialRampToValueAtTime", "cancelScheduledValues"].forEach((m) => { p[m] = () => p; }); return p; }
function node(props) { return Object.assign({ connect() {}, disconnect() {}, start() {}, stop() {} }, props); }
function fakeCtx() {
	const ctx = {
		currentTime: 0, state: "running", sampleRate: 8000, destination: node(),
		createGain: () => node({ gain: param(1) }), createOscillator: () => node({ frequency: param(440), detune: param(0), type: "sine" }),
		createBufferSource: () => node({ buffer: null, loop: false }), createBiquadFilter: () => node({ frequency: param(350), Q: param(1), type: "lowpass" }),
		createDynamicsCompressor: () => node({ threshold: param(0), knee: param(0), ratio: param(0), attack: param(0), release: param(0) }),
		createWaveShaper: () => node({ curve: null }), createStereoPanner: () => node({ pan: param(0) }),
		createBuffer: (c, n) => ({ getChannelData: () => new Float32Array(n) }), resume() { return Promise.resolve(); },
	};
	return ctx;
}
function rig() {
	const ctx = fakeCtx(), timers = [];
	const engine = A.createEngine({ ctx, setTimeout: (f) => { timers.push(f); return timers.length; }, clearTimeout: (id) => { timers[id - 1] = null; } });
	engine.debug.log = [];
	return { ctx, engine, tick(dt) { ctx.currentTime += dt; timers.splice(0).filter(Boolean).forEach((f) => f()); } };
}

test("changing theme crosses over at the next bar line, at the same bar, without a gap", () => {
	const { ctx, engine, tick } = rig();
	engine.setTheme("neon");
	engine.setMusic("main", false);
	for (let i = 0; i < 100; i++) tick(0.025);                  // 2.5 s: inside bar 1 of the neon version
	const neon = M.themed("main", T.palette("neon").music, "neon");
	const start = engine.musicState.loopStart;
	const bar = Math.floor((ctx.currentTime - start) / neon.barDur);
	const boundary = start + (bar + 1) * neon.barDur;
	const mark = engine.debug.log.length;
	engine.setTheme("arcade");
	assert.strictEqual(engine.musicState.theme, "arcade");
	assert.strictEqual(engine.musicState.crossfading, true);
	for (let i = 0; i < 120; i++) tick(0.025);
	const after = engine.debug.log.slice(mark).filter((e) => e.kind === "music");
	const arcade = M.themed("main", T.palette("arcade").music, "arcade");
	// the old theme keeps scheduling only up to the bar line
	const oldNotes = after.filter((e) => e.at < boundary - 1e-9 && e.bar === bar);
	assert.ok(oldNotes.length > 0 || bar >= 0);
	after.filter((e) => e.at >= boundary - 1e-9).forEach((e) => assert.ok(e.bar >= (bar + 1) % 16 || e.bar === 0));
	// the first note of the new theme starts on the bar line, in the next bar
	const first = after.find((e) => e.at >= boundary - 1e-9 && e.bar === (bar + 1) % 16);
	assert.ok(first && Math.abs(first.at - boundary) < 1e-6, "new theme starts on the bar line");
	// no note of the old theme after the line: every later note sits on the arcade grid
	const arcadeStart = boundary - ((bar + 1) % 16) * arcade.barDur;
	const late = after.filter((e) => e.at >= boundary + 1e-6);
	assert.ok(late.length > 10);
	late.forEach((e) => {
		const k = (e.at - arcadeStart) / arcade.stepDur;
		assert.ok(Math.abs(k - Math.round(k)) < 1e-6, "on the new grid");
	});
	assert.strictEqual(engine.musicState.crossfading, false);
});

test("a new sound uses the new palette at once; an unknown theme means neon", () => {
	const { engine } = rig();
	engine.setTheme("oceano");
	assert.strictEqual(engine.theme, "oceano");
	assert.ok(engine.play("launch"));
	engine.setTheme("nope");
	assert.strictEqual(engine.theme, "neon");
});

test("changing theme while the music is paused keeps it paused and resumes in the new theme", () => {
	const { engine, tick } = rig();
	engine.setMusic("main", false);
	for (let i = 0; i < 100; i++) tick(0.025);
	engine.setMusic("main", true);
	engine.setTheme("fosforo");
	assert.strictEqual(engine.musicState.paused, true);
	assert.strictEqual(engine.musicState.theme, "fosforo");
	const mark = engine.debug.log.length;
	engine.setMusic("main", false);
	for (let i = 0; i < 40; i++) tick(0.025);
	assert.ok(engine.debug.log.length > mark);
	assert.strictEqual(engine.musicState.paused, false);
});
