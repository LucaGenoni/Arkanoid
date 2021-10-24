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
		["song", "calm", "instruments", "kit"].forEach((f) => assert.ok(p.music[f] !== undefined, k + " music." + f));
		assert.strictEqual(p.music.song, k);
		assert.strictEqual(p.music.calm, k + "-calm");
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

test("every theme plays its own song and its own calm song, with its instruments", () => {
	THEME_KEYS.forEach((k) => {
		const pal = T.palette(k).music;
		[["main", pal.song], ["calm", pal.calm]].forEach(([role, name]) => {
			const base = M.song(name), s = M.themed(role, pal, k);
			assert.ok(base, k + " " + role);
			assert.strictEqual(s.name, name);
			assert.strictEqual(s.bars, base.bars);
			assert.strictEqual(s.events, base.events);
			assert.strictEqual(s.theme, k);
			assert.strictEqual(s.tempo, base.tempo);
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
	assert.strictEqual(M.themed("nope", {}, "x"), null);
	assert.strictEqual(M.themed("main", {}, "x"), null);
	// the neon instruments are the base ones
	assert.deepStrictEqual(M.themed("main", T.palette("neon").music, "neon").instruments.lead, M.INSTRUMENTS.lead);
});

test("a brighter level opens the filters of the melodic voices", () => {
	const s = M.themed("main", T.palette("tramonto").music, "tramonto");
	const dim = M.noteLayers("lead", 440, 0.5, 1, s.instruments, s.bright[0]);
	const lit = M.noteLayers("lead", 440, 0.5, 1, s.instruments, s.bright[3]);
	assert.ok(lit[0].filter.f0 > dim[0].filter.f0);
	assert.ok(M.noteLayers("arp", 440, 0.5, 1, null, 40)[0].filter.f0 <= 16000);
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

// a theme change at about `at` seconds: checks the crossover and returns what was found
function crossover(at, to) {
	const { ctx, engine, tick } = rig();
	engine.setTheme("neon");
	engine.setMusic("main", false);
	while (ctx.currentTime < at) tick(0.025);
	const neon = M.themed("main", T.palette("neon").music, "neon");
	const start = engine.musicState.loopStart;
	const bar = Math.floor((ctx.currentTime + 0.04 - start) / neon.barDur);
	const boundary = start + (bar + 1) * neon.barDur;
	const mark = engine.debug.log.length;
	engine.setTheme(to);
	assert.strictEqual(engine.musicState.theme, to);
	assert.strictEqual(engine.musicState.crossfading, true);
	for (let i = 0; i < 160; i++) tick(0.025);
	const after = engine.debug.log.slice(mark).filter((e) => e.kind === "music");
	const other = M.themed("main", T.palette(to).music, to);
	const target = M.matchBar(neon, (bar + 1) % neon.bars, other);
	// the old theme schedules only up to the bar line, the new one only from it
	after.filter((e) => e.at < boundary - 1e-9).forEach((e) => assert.strictEqual(e.song, "neon"));
	after.filter((e) => e.at >= boundary - 1e-9).forEach((e) => assert.strictEqual(e.song, to));
	// the first note of the new theme starts on the bar line, at the bar Music.matchBar chose
	const first = after.find((e) => e.song === to);
	assert.ok(first && Math.abs(first.at - boundary) < 1e-6, "new theme starts on the bar line");
	assert.strictEqual(first.bar, target);
	// every later note sits on the grid of the new song
	const otherStart = boundary - target * other.barDur;
	const late = after.filter((e) => e.at >= boundary + 1e-6);
	assert.ok(late.length > 10);
	late.forEach((e) => {
		const k = (e.at - otherStart) / other.stepDur;
		assert.ok(Math.abs(k - Math.round(k)) < 1e-6, "on the new grid");
	});
	assert.strictEqual(engine.musicState.crossfading, false);
	return { bar, target, other };
}

test("changing theme crosses over at the next bar line to the new theme's song, at the same entry of its order", () => {
	// inside the intro: the same bar of the arcade intro
	const a = crossover(2.5, "arcade");
	assert.strictEqual(a.target, a.bar + 1);
	// inside neon's first chorus (entry 2, bars 12-19): the same bar of the fosforo chorus (16 bars of 7/8)
	const f = crossover(12.5 * 60 / 112 * 4, "fosforo");
	assert.strictEqual(f.other.plan[M.entryAt(f.other, f.target)].section, "b");
	assert.strictEqual(M.entryAt(f.other, f.target), 2);
});

test("intensity: only the layers up to the level play, a change waits for the next bar line and fades there", () => {
	const { ctx, engine, tick } = rig();
	const song = M.themed("main", T.palette("neon").music, "neon");
	engine.setIntensity(0);
	engine.setMusic("main", false);
	for (let i = 0; i < 120; i++) tick(0.025);
	const low = new Set(M.tracksAt(song, 0));
	const first = engine.debug.log.filter((e) => e.kind === "music");
	assert.ok(first.length > 10);
	first.forEach((e) => assert.ok(low.has(e.track), e.track + " at intensity 0"));
	assert.strictEqual(engine.musicState.level, 0);
	const start = engine.musicState.loopStart;
	const onLine = (t) => { const k = (t - start) / song.barDur; return Math.abs(k - Math.round(k)) < 1e-9; };

	// up to 3: one layer change on the next bar line, then every track
	let mark = engine.debug.log.length, asked = ctx.currentTime;
	engine.setIntensity(3);
	assert.strictEqual(engine.musicState.level, 0, "nothing changes before the bar line");
	for (let i = 0; i < 300; i++) tick(0.025);
	let after = engine.debug.log.slice(mark);
	let change = after.filter((e) => e.kind === "layer");
	assert.strictEqual(change.length, 1);
	assert.ok(change[0].from === 0 && change[0].level === 3 && onLine(change[0].at) && change[0].at >= asked);
	after.filter((e) => e.kind === "music" && e.at < change[0].at - 1e-9).forEach((e) => assert.ok(low.has(e.track)));
	const up = new Set(after.filter((e) => e.kind === "music" && e.at >= change[0].at - 1e-9).map((e) => e.track));
	["pad", "bass", "hats", "arp", "drums", "melody"].forEach((t) => assert.ok(up.has(t), t + " plays at 3"));
	assert.ok(after.some((e) => e.kind === "music" && e.track === "arp" && Math.abs(e.at - change[0].at) < 1e-9), "the new layer starts on the line");

	// down to 1: drums and melody stop at the next line, nothing is cut before it
	mark = engine.debug.log.length; asked = ctx.currentTime;
	engine.setIntensity(1);
	for (let i = 0; i < 200; i++) tick(0.025);
	after = engine.debug.log.slice(mark);
	change = after.filter((e) => e.kind === "layer");
	assert.strictEqual(change.length, 1);
	assert.ok(change[0].level === 1 && onLine(change[0].at));
	after.filter((e) => e.kind === "music" && e.at >= change[0].at - 1e-9).forEach((e) => assert.ok(M.tracksAt(song, 1).includes(e.track), e.track + " after the line"));
	assert.ok(engine.LAYER_FADE > 0 && engine.LAYER_FADE <= 0.3);
});

test("the calm song has no layers: it plays every track whatever the intensity", () => {
	const { engine, tick } = rig();
	engine.setIntensity(0);
	engine.setMusic("calm", false);
	for (let i = 0; i < 400; i++) tick(0.025);
	const tracks = new Set(engine.debug.log.filter((e) => e.kind === "music").map((e) => e.track));
	["pad", "bass", "arp"].forEach((t) => assert.ok(tracks.has(t), t));
	assert.ok(!engine.debug.log.some((e) => e.kind === "layer"));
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
