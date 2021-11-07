// Run with: node --test test/
// One song per theme, one version per level: the options, the gates and the engine switching at a bar line.
const test = require("node:test");
const assert = require("node:assert");
const M = require("../lib/music.js");
const T = require("../lib/themeaudio.js");
const V = require("../lib/musicversion.js");
const E = require("../lib/endless.js");
const A = require("../lib/audio.js");

const THEMES = ["neon", "tramonto", "oceano", "fosforo", "arcade"];
const main = (t) => M.themed("main", T.palette(t).music, t);
const pal = (t) => T.palette(t).music;
const strip = (evs) => evs.map((e) => [e.track, +e.time.toFixed(9), e.midi, e.drum, e.velocity, +e.duration.toFixed(9)]);
const tuple = (v) => [v.version.key, v.version.order, v.version.hook, v.version.tempo, v.version.swap].join(" / ");
const campaign = (n) => V.levelKey({ mode: "campaign", index: n - 1 });
const endless = (d) => V.levelKey({ mode: "endless", index: d - 1, seed: "abc123" });

test("the key of a level: fixed for the hand-made ones, the level seed after them, the run seed and depth in endless", () => {
	assert.strictEqual(campaign(1), "level:1");
	assert.strictEqual(campaign(8), "level:8");
	assert.strictEqual(campaign(9), "level:" + E.deriveSeed(E.CAMPAIGN_SEED, 9));
	assert.notStrictEqual(campaign(9), campaign(10));
	// the Levels mode plays a level as the campaign does
	assert.strictEqual(V.levelKey({ mode: "levels", index: 4 }), campaign(5));
	assert.strictEqual(endless(3), "endless:abc123:3");
	assert.notStrictEqual(V.levelKey({ mode: "endless", index: 2, seed: "zz" }), endless(3));
	assert.ok(V.isCanonical(campaign(1)) && !V.isCanonical(campaign(2)) && !V.isCanonical(endless(1)));
});

test("every song offers related keys, two to four orders, a written hook and its alternatives, tempos within 4 bpm", () => {
	THEMES.forEach((t) => {
		const o = V.options(main(t), pal(t)), s = M.song(t);
		assert.ok(o.keys.length >= 2 && o.keys[0].shift === 0, t + " keys");
		o.keys.forEach((k) => assert.ok([0, 5, 7].includes(k.shift), t + " " + k.name));
		assert.ok(o.orders.length >= 2 && o.orders.length <= M.MAX_ORDERS, t + " orders");
		assert.ok(o.hooks.length >= 3 && o.hooks.length <= 4 && o.hooks[0] === "written", t + " hooks");
		o.tempos.forEach((d) => assert.ok(Math.abs(d) <= V.TEMPO_SPAN));
		assert.ok(o.swaps.length >= 2 && o.swaps[0] === "none");
		// every order plays the chorus that holds the hook, and only sections of the song
		s.orders.forEach((ord) => {
			assert.ok(ord.names.includes(s.hook.section), t + " order " + ord.label + " has the hook");
			ord.names.forEach((n) => assert.ok(s.sections[n]));
		});
		// the alternative hooks keep the length of the written one, place by place
		s.hook.alts.forEach((a) => a.places.forEach((p) => p.forEach((e) => assert.ok(e.start >= 0 && e.start + e.len <= s.hook.steps))));
	});
});

test("the first level plays the song as written", () => {
	THEMES.forEach((t) => {
		const v = V.forLevel(main(t), pal(t), campaign(1));
		assert.deepStrictEqual(v.version.choice, { key: 0, order: 0, hook: 0, tempo: 0, swap: 0 });
		assert.strictEqual(v.tempo, main(t).tempo);
		for (let pass = 0; pass < 3; pass++) assert.deepStrictEqual(strip(M.passEvents(v, pass)), strip(M.passEvents(main(t), pass)), t + " pass " + pass);
	});
});

test("the same theme and level give the same music; most levels get a version of their own", () => {
	THEMES.forEach((t) => {
		const versions = new Set();
		for (let n = 1; n <= 10; n++) {
			const k = campaign(n), v = V.forLevel(main(t), pal(t), k);
			// built again from nothing: the same choice and the same notes
			const again = V.build(main(t), pal(t), v.version.choice, V.isCanonical(k) ? "" : k);
			assert.deepStrictEqual(V.choose(main(t), pal(t), k), V.choose(main(t), pal(t), k));
			[0, 1, 2].forEach((pass) => assert.deepStrictEqual(strip(M.passEvents(again, pass)), strip(M.passEvents(v, pass)), t + " level " + n + " pass " + pass));
			versions.add(tuple(v));
		}
		assert.ok(versions.size >= 6, t + " has " + versions.size + " versions in 10 levels");
	});
});

test("two levels with the same choices still vary their repeats differently (the level seed is in the variation seed)", () => {
	const s = main("neon"), c = { key: 0, order: 0, hook: 0, tempo: 0, swap: 0 };
	const a = V.build(s, pal("neon"), c, "level:3"), b = V.build(s, pal("neon"), c, "level:4");
	assert.deepStrictEqual(strip(M.passEvents(a, 0).filter((e) => e.entry < 3)), strip(M.passEvents(b, 0).filter((e) => e.entry < 3)));
	assert.notDeepStrictEqual(strip(M.passEvents(a, 1)), strip(M.passEvents(b, 1)));
});

// the gates of every version a player can meet: 60 campaign levels and 50 endless depths per theme
const stats = { versions: 0, fallbacks: 0 };
test("every version of levels 1-60 and endless depths 1-50 passes the gates, in a related key and within 4 bpm", () => {
	THEMES.forEach((t) => {
		const s = main(t), keys = [];
		for (let n = 1; n <= 60; n++) keys.push(campaign(n));
		for (let d = 1; d <= 50; d++) keys.push(endless(d));
		keys.forEach((k) => {
			const v = V.forLevel(s, pal(t), k), g = V.check(v);
			assert.ok(g.ok, t + " " + k + " fails " + g.failed.join(", "));
			assert.ok(g.worst.chordTones >= V.GATES.chordTones && g.worst.leap <= 12 && g.worst.repeats <= 4 && !g.worst.hookMissing && !g.worst.outOfRange);
			assert.ok([0, 5, 7].includes(((M.noteMidi(v.key.root + "4") - M.noteMidi(s.key.root + "4")) % 12 + 12) % 12), t + " " + k + " key " + v.key.root);
			assert.strictEqual(v.key.mode, s.key.mode);
			assert.ok(Math.abs(v.tempo - s.tempo) <= V.TEMPO_SPAN);
			assert.ok(v.loopDuration >= 90 && v.loopDuration <= 150, t + " " + k + " lasts " + v.loopDuration.toFixed(1));
			stats.versions++;
			if (v.version.fallback) stats.fallbacks++;
		});
	});
	assert.strictEqual(stats.versions, 550);
});

test("every combination of key, order and hook of every song passes the gates on its own", () => {
	THEMES.forEach((t) => {
		const o = V.options(main(t), pal(t));
		o.keys.forEach((k, ki) => o.orders.forEach((ord, oi) => o.hooks.forEach((h, hi) => {
			const v = V.build(main(t), pal(t), { key: ki, order: oi, hook: hi, tempo: 0, swap: 0 }, "");
			assert.ok(v, t + " " + k.name);
			const g = V.check(v);
			assert.ok(g.ok, [t, k.name, ord, h].join(" ") + " fails " + g.failed.join(", ") + " " + JSON.stringify(g.worst));
		})));
	});
});

test("a transposed version moves chords, bass and melody together and keeps every track in its range", () => {
	const s = main("neon"), v = V.build(s, pal("neon"), { key: 1, order: 0, hook: 0, tempo: 0, swap: 0 }, "x");
	assert.strictEqual(v.key.root, "G");
	assert.deepStrictEqual(v.sections.b.chords.map((c) => c.symbol), ["Eb", "F", "Gm", "Dm", "Eb", "F", "Cm", "D"]);
	assert.deepStrictEqual(v.sections.b.chords[0].pcs, M.chordPcs("Eb"));
	["melody", "bass", "pad", "arp"].forEach((tr) => {
		const a = s.sections.a.tracks[tr], b = v.sections.a.tracks[tr];
		a.forEach((e, i) => assert.ok([5, -7].includes(b[i].midi - e.midi), tr));
	});
	M.passEvents(v, 0).forEach((e) => { if (e.midi !== null) assert.ok(e.midi >= M.RANGES[e.voice][0] && e.midi <= M.RANGES[e.voice][1]); });
	assert.strictEqual(V.transposeSymbol("A/G", 5), "D/C");
	assert.strictEqual(V.transposeSymbol("Bbmaj7", 7), "Fmaj7");
});

test("the hook is the same in every chorus of every pass; the variation passes it over", () => {
	THEMES.forEach((t) => {
		const s = main(t), h = s.hook;
		for (let pass = 0; pass < 5; pass++) {
			const evs = M.passEvents(s, pass);
			s.plan.forEach((p, k) => {
				if (p.section !== h.section) return;
				h.places.forEach((at, i) => {
					const base = p.startBar * s.stepsPerBar + at;
					const got = evs.filter((e) => e.entry === k && e.track === h.track && e.bar * s.stepsPerBar + e.step >= base && e.bar * s.stepsPerBar + e.step < base + h.steps)
						.map((e) => (e.bar * s.stepsPerBar + e.step - base) + ":" + e.midi);
					assert.deepStrictEqual(got, h.written[i].map((e) => e.start + ":" + e.midi), t + " pass " + pass + " entry " + k);
				});
			});
		}
	});
});

test("a version that fails a gate falls back to a plainer one, in the same way every time", () => {
	const score = [
		"song t", "tempo 120", "key C major",
		"section a", "chords C G", "track melody lead", " E5:8 G5:8 | D5:8 B4:8 |",
		"section b", "chords F G", "track melody", " A5:8 F5:8 | G5:8 D5:8 |",
		"order a b", "order B: b a",
		"hook b melody 1",
		"alt jump", " A4:8 C6:8 |",          // a leap of a tenth and more: no
		"alt step", " C6:8 A5:8 |",
	].join("\n");
	const s = M.parse(score).songs.t;
	const bad = V.build(s, {}, { key: 0, order: 0, hook: 1, tempo: 0, swap: 0 }, "");
	assert.deepStrictEqual(V.check(bad).failed, ["leap"]);
	assert.ok(V.check(V.build(s, {}, { key: 0, order: 1, hook: 2, tempo: 0, swap: 0 }, "")).ok);
	assert.deepStrictEqual(V.fallbacks({ key: 2, order: 1, hook: 1, tempo: 3, swap: 0 }).map((c) => [c.key, c.order, c.hook, c.tempo]), [[2, 1, 1, 3], [2, 1, 0, 3], [0, 1, 0, 3], [0, 0, 0, 3], [0, 0, 0, 0]]);
	// a level whose choice is the bad hook keeps everything else and plays the written hook
	let found = 0;
	for (let n = 2; n < 60 && !found; n++) {
		const k = "level:" + n, c = V.choose(s, {}, k);
		if (c.hook !== 1) continue;
		const v = V.forLevel(s, {}, k);
		assert.ok(v.version.fallback >= 1 && v.version.hook === "written" && v.version.refused[0] === "leap");
		assert.strictEqual(V.forLevel(s, {}, k).version.id, v.version.id);
		assert.ok(V.check(v).ok);
		found++;
	}
	assert.ok(found);
});

test("errors of the order, hook and alt lines carry the line number", () => {
	const head = "song t\ntempo 120\nsection a\ntrack bass\n C2:16 |\nsection b\ntrack bass\n D2:16 | D2:16 |\n";
	const fails = (text, re) => assert.throws(() => M.parse(text), re);
	fails(head + "order a b\norder a b\n", /line 10: order A is given twice/);
	fails(head + "order a b\norder bb: a\n", /line 10: an order label is one capital letter/);
	fails(head + "order A: a\norder B: b\norder C: a\norder D: b\norder E: a\n", /line 13: a song has at most 4 orders/);
	fails(head + "order a\norder B: a c\n", /line 10: no section c/);
	fails(head + "hook c bass 1\n", /line 9: no section c for the hook/);
	fails(head + "hook b lead 1\n", /line 9: no track lead/);
	fails(head + "hook b bass 2-3\n", /line 9: the hook goes past the end/);
	fails(head + "hook b bass 1 2-3\n", /line 9: every place of the hook has the same length/);
	fails(head + "hook b bass x\n", /line 9: hook bars are numbers/);
	fails(head + "hook b bass 1\nalt up\n E2:8 E2:8 | E2:16 | E2:16 |\n", /line 10: alt up has 3 bars/);
	fails(head + "alt up\n E2:16 |\n", /line 9: alt needs a hook line/);
	const s = M.parse(head + "order b a\norder B: a b\nhook b bass 1 2\nalt up\n E2:16 |\nalt two\n F2:16 | G2:16 |\n").songs.t;
	assert.deepStrictEqual(s.orders, [{ label: "A", names: ["b", "a"] }, { label: "B", names: ["a", "b"] }]);
	assert.deepStrictEqual(s.plan.map((p) => p.section), ["b", "a"]);
	assert.deepStrictEqual(s.hook.places, [0, 16]);
	assert.deepStrictEqual(s.hook.alts.map((a) => a.places.map((p) => p.map((e) => e.midi))), [[[40], [40]], [[41], [43]]]);
});

test("the instrument swaps of the palettes are valid voices in the sounds format", () => {
	const S = require("../lib/sounds.js");
	THEMES.forEach((t) => {
		const p = pal(t);
		assert.ok(p.swaps.length >= 1);
		p.swaps.forEach((w) => {
			assert.ok(M.INSTRUMENTS[w.voice], t + " " + w.name);
			const v = V.build(main(t), p, { key: 0, order: 0, hook: 0, tempo: 0, swap: 1 }, "x");
			assert.notStrictEqual(v.instruments[w.voice], main(t).instruments[w.voice]);
			assert.strictEqual(main(t).instruments[w.voice].osc, M.themed("main", p, t).instruments[w.voice].osc, "the theme itself is not touched");
			M.noteLayers(w.voice, 330, 0.4, 0.8, v.instruments).forEach((l) => assert.deepStrictEqual(S.check(t + w.name, { volume: 1, gap: 0, priority: 1, pitch: null, layers: [l] }).filter((x) => !/longer/.test(x)), []));
		});
	});
	// fosforo stays square only
	pal("fosforo").swaps.forEach((w) => w.instrument.osc.forEach((o) => assert.strictEqual(o.wave, "square")));
});

// ---- the engine: a new level brings its version at the next bar line
function param(v) { const p = { value: v }; ["setValueAtTime", "linearRampToValueAtTime", "exponentialRampToValueAtTime", "cancelScheduledValues"].forEach((m) => { p[m] = () => p; }); return p; }
function node(props) { return Object.assign({ connect() {}, disconnect() {}, start() {}, stop() {} }, props); }
function rig() {
	const ctx = {
		currentTime: 0, state: "running", sampleRate: 8000, destination: node(),
		createGain: () => node({ gain: param(1) }), createOscillator: () => node({ frequency: param(440), detune: param(0), type: "sine" }),
		createBufferSource: () => node({ buffer: null, loop: false }), createBiquadFilter: () => node({ frequency: param(350), Q: param(1), type: "lowpass" }),
		createDynamicsCompressor: () => node({ threshold: param(0), knee: param(0), ratio: param(0), attack: param(0), release: param(0) }),
		createWaveShaper: () => node({ curve: null }), createStereoPanner: () => node({ pan: param(0) }),
		createBuffer: (c, n) => ({ getChannelData: () => new Float32Array(n) }), resume() { return Promise.resolve(); },
	};
	const timers = [];
	const engine = A.createEngine({ ctx, setTimeout: (f) => { timers.push(f); return timers.length; }, clearTimeout: (id) => { timers[id - 1] = null; } });
	engine.debug.log = [];
	return { ctx, engine, tick(dt) { ctx.currentTime += dt; timers.splice(0).filter(Boolean).forEach((f) => f()); } };
}

test("the engine: a new level crosses over at the next bar line to the start of its version", () => {
	const { ctx, engine, tick } = rig();
	engine.setTheme("neon");
	engine.setMusic("main", false);
	while (ctx.currentTime < 5) tick(0.025);
	assert.strictEqual(engine.musicState.version.level, "level:1");
	const old = engine.musicState, mark = engine.debug.log.length;
	engine.setLevel(campaign(2));
	assert.strictEqual(engine.level, campaign(2));
	assert.strictEqual(engine.musicState.crossfading, true);
	const sw = engine.debug.log.slice(mark).find((e) => e.kind === "switch");
	assert.ok(sw && sw.fromStart && sw.bar === 0);
	// the switch is on a bar line of the old version, after the request
	const k = (sw.at - old.loopStart) / old.barDur;
	assert.ok(Math.abs(k - Math.round(k)) < 1e-9 && sw.at >= ctx.currentTime);
	for (let i = 0; i < 200; i++) tick(0.025);
	const v = V.forLevel(main("neon"), pal("neon"), campaign(2));
	const after = engine.debug.log.slice(mark).filter((e) => e.kind === "music");
	after.filter((e) => e.at < sw.at - 1e-9).forEach((e) => assert.strictEqual(e.version, sw.from));
	after.filter((e) => e.at >= sw.at - 1e-9).forEach((e) => assert.strictEqual(e.version, sw.to));
	const first = after.find((e) => e.version === sw.to);
	assert.ok(Math.abs(first.at - sw.at) < 1e-6 && first.bar === 0);
	assert.strictEqual(engine.musicState.version.id, v.version.id);
	assert.strictEqual(engine.musicState.tempo, v.tempo);
	// the same level again changes nothing; a theme change keeps the level
	const n = engine.debug.log.length;
	engine.setLevel(campaign(2));
	assert.ok(!engine.debug.log.slice(n).some((e) => e.kind === "switch"));
	engine.setTheme("oceano");
	assert.strictEqual(engine.musicState.version.id, V.forLevel(main("oceano"), pal("oceano"), campaign(2)).version.id);
	// the calm song has a single version whatever the level
	engine.setMusic("calm", false);
	assert.strictEqual(engine.musicState.version, null);
});

test("renderMusic plays the version of the level asked for", () => {
	const { engine } = rig();
	const v = V.forLevel(main("neon"), pal("neon"), campaign(5));
	const n = engine.renderMusic("main", v.loopDuration, { level: campaign(5), intensity: 3 });
	assert.strictEqual(n, M.passEvents(v, 0).length);
});

test("report: fallback count", () => {
	// the gates are there for safety: with the written options no level needs to fall back today
	assert.ok(stats.fallbacks <= stats.versions);
	console.log("versions checked " + stats.versions + ", fallbacks " + stats.fallbacks);
});
