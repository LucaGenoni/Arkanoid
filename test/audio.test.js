// Run with: node --test test/
// The engine is checked against a fake Web Audio context that only records what is asked of it:
// voice cap, rate limit, mute, the music scheduler (look-ahead, seamless loop, pause and resume).
const test = require("node:test");
const assert = require("node:assert");
const A = require("../lib/audio.js");
const M = require("../lib/music.js");
const S = require("../lib/sounds.js");
const T = require("../lib/themeaudio.js");

// the songs the default theme (oceano) plays as "main" and "calm"
const played = (name) => M.themed(name, T.palette("oceano").music, "oceano");

function param(v) {
	const p = { value: v };
	["setValueAtTime", "linearRampToValueAtTime", "exponentialRampToValueAtTime", "cancelScheduledValues"].forEach((m) => { p[m] = () => p; });
	return p;
}
function node(props) {
	return Object.assign({ connect() {}, disconnect() {}, start() {}, stop() {} }, props);
}
function fakeCtx() {
	const ctx = {
		currentTime: 0, state: "running", sampleRate: 8000, destination: node(),
		created: { osc: 0, gain: 0, noise: 0 },
		createGain() { ctx.created.gain++; return node({ gain: param(1) }); },
		createOscillator() { ctx.created.osc++; return node({ frequency: param(440), detune: param(0), type: "sine" }); },
		createBufferSource() { ctx.created.noise++; return node({ buffer: null, loop: false }); },
		createBiquadFilter() { return node({ frequency: param(350), Q: param(1), type: "lowpass" }); },
		createDynamicsCompressor() { return node({ threshold: param(0), knee: param(0), ratio: param(0), attack: param(0), release: param(0) }); },
		createWaveShaper() { return node({ curve: null }); },
		createStereoPanner() { return node({ pan: param(0) }); },
		createBuffer(ch, n) { return { getChannelData: () => new Float32Array(n) }; },
		resume() { ctx.state = "running"; return Promise.resolve(); },
	};
	return ctx;
}

// an engine on a fake context and fake timers; tick(dt) moves the clock and runs the timers due
function rig() {
	const ctx = fakeCtx(), timers = [];
	const engine = A.createEngine({
		ctx,
		setTimeout: (fn) => { timers.push(fn); return timers.length; },
		clearTimeout: (id) => { timers[id - 1] = null; },
	});
	engine.debug.log = [];
	function tick(dt) {
		ctx.currentTime += dt;
		const due = timers.splice(0).filter(Boolean);
		due.forEach((fn) => fn());
	}
	return { ctx, engine, tick };
}

test("without Web Audio the engine is silent and nothing throws", () => {
	const e = A.createEngine({ AudioContext: null });
	assert.strictEqual(e.unlock(), false);
	assert.strictEqual(e.play("barHit"), null);
	e.setLevels({ master: 1, effects: 1, music: 1 });
	e.setMusic("main", false);
	e.duck(1);
	assert.strictEqual(e.voiceCount(), 0);
	assert.strictEqual(e.isRunning(), false);
});

test("before unlock (a real constructor, no gesture yet) a sound is not played", () => {
	let made = 0;
	function FakeAC() { made++; Object.assign(this, fakeCtx()); }
	const e = A.createEngine({ AudioContext: FakeAC });
	assert.strictEqual(e.play("barHit"), null);
	assert.strictEqual(made, 0);
	assert.strictEqual(e.unlock(), true);
	assert.strictEqual(made, 1);
	assert.ok(e.play("barHit"));
	e.unlock();
	assert.strictEqual(made, 1);
});

test("the graph: buses into the master, a compressor and a soft clipper before the output", () => {
	const { engine } = rig();
	const g = engine.graph;
	assert.ok(g.master && g.sfxBus && g.musicBus && g.compressor && g.shaper);
	assert.strictEqual(g.shaper.curve.length, 2049);
	assert.ok(Math.max(...g.shaper.curve) <= 1 && Math.min(...g.shaper.curve) >= -1);
});

test("the soft clipper is the identity up to 0.8 and never reaches 1.0", () => {
	assert.strictEqual(A.softClip(0.5), 0.5);
	assert.strictEqual(A.softClip(-0.8), -0.8);
	assert.ok(A.softClip(1) > 0.8 && A.softClip(1) < 1);
	assert.ok(A.softClip(50) <= 1);
	assert.strictEqual(A.softClip(-50), -A.softClip(50));
	assert.ok(A.softClip(0.9) < A.softClip(1.2));
});

test("the same sound is not started twice inside its gap", () => {
	const { ctx, engine, tick } = rig();
	assert.ok(engine.play("barHit"));
	assert.strictEqual(engine.play("barHit"), null);
	assert.strictEqual(engine.stats.limited, 1);
	tick(0.01);
	assert.strictEqual(engine.play("barHit"), null);
	tick(0.05);
	assert.ok(engine.play("barHit"));
	assert.strictEqual(engine.stats.played, 2);
	assert.ok(ctx.created.osc > 0);
});

test("blocks of different rows are different sounds, the same row is limited", () => {
	const { engine } = rig();
	assert.ok(engine.play("blockBreak", { row: 0 }));
	assert.ok(engine.play("blockBreak", { row: 1 }));
	assert.strictEqual(engine.play("blockBreak", { row: 1 }), null);
	assert.strictEqual(engine.play("blockBreak", { row: 11 }), null);
});

test("never more than MAX_VOICES at once: the rest is cut or dropped", () => {
	const { engine } = rig();
	const names = Object.keys(S.CATALOG);
	let tried = 0;
	for (let row = 0; row < 10; row++) { engine.play("blockBreak", { row: row }); tried++; }
	names.forEach((n) => { if (n !== "blockBreak") { engine.play(n); tried++; } });
	engine.play("uiClick", { when: 0 });
	assert.ok(tried > A.MAX_VOICES);
	assert.ok(engine.voiceCount() <= A.MAX_VOICES, "voices " + engine.voiceCount());
	assert.ok(engine.stats.stolen + engine.stats.dropped >= tried - A.MAX_VOICES - 1);
});

test("when the voices are full a weak new sound is dropped and a strong one cuts an old weak one", () => {
	const { engine } = rig();
	for (let row = 0; row < 10; row++) engine.play("blockBreak", { row: row });   // priority 1
	["blockHit", "wallBounce", "uiClick"].forEach((n) => engine.play(n));              // priority 1
	["barHit", "steelClang", "launch", "catch", "release"].forEach((n) => engine.play(n));  // priority 2
	["powerGood", "powerBad", "multiball", "extraLife", "lifeLost", "levelClear"].forEach((n) => engine.play(n));  // priority 3
	assert.strictEqual(engine.voiceCount(), 24);
	const stolen = engine.stats.stolen;
	assert.ok(engine.play("gameOver"));
	assert.strictEqual(engine.stats.stolen, stolen + 1);
	assert.ok(engine.voiceCount() <= 24);
});

test("sound effects are not built while muted or with the effects at zero", () => {
	const { engine } = rig();
	engine.setLevels({ master: 0 });
	assert.strictEqual(engine.play("launch"), null);
	engine.setLevels({ master: 1, effects: 0 });
	assert.strictEqual(engine.play("launch"), null);
	engine.setLevels({ effects: 0.5 });
	assert.ok(engine.play("launch"));
	assert.strictEqual(engine.levels.master, 1);
});

test("unknown sound names are ignored", () => {
	const { engine } = rig();
	assert.strictEqual(engine.play("nope"), null);
	assert.strictEqual(engine.play(undefined), null);
});

test("music scheduling: notes are scheduled ahead of the clock, only a look-ahead at a time", () => {
	const { engine, tick } = rig();
	engine.setMusic("main", false);
	for (let i = 0; i < 160; i++) tick(0.025);   // four seconds
	const log = engine.debug.log.filter((e) => e.kind === "music");
	assert.ok(log.length > 20, "scheduled " + log.length);
	log.forEach((e) => {
		assert.ok(e.at >= e.now - 0.06, "a note was scheduled late: " + (e.at - e.now));
		assert.ok(e.at - e.now <= A.LOOKAHEAD + 0.03, "scheduled too far ahead: " + (e.at - e.now));
	});
	assert.ok(engine.musicState.timerActive);
});

test("the loop is seamless: the next pass is scheduled before the current one ends, and nothing is lost or doubled", () => {
	const { engine, tick } = rig();
	const song = played("main");
	engine.setMusic("main", false);
	const start = engine.musicState.loopStart;
	for (let i = 0; i < Math.ceil((song.loopDuration * 2 + 1) / 0.025); i++) tick(0.025);
	const log = engine.debug.log.filter((e) => e.kind === "music");
	// every track plays at the default intensity; the second pass is the varied one
	const want = M.passEvents(song, 0).map((e) => start + e.time).concat(M.passEvents(song, 1).map((e) => start + song.loopDuration + e.time));
	assert.ok(log.length >= want.length);
	want.forEach((at, i) => assert.ok(Math.abs(log[i].at - at) < 1e-9, "event " + i + " is on the grid"));
	assert.strictEqual(log[want.length - 1].pass, 1);
	// the first note of the second pass was handed over before the first pass was over
	const firstOfSecond = log[M.passEvents(song, 0).length];
	assert.ok(firstOfSecond.now < start + song.loopDuration, "scheduled in the first pass");
	assert.ok(firstOfSecond.at - firstOfSecond.now > 0);
	assert.ok(firstOfSecond.at - (start + song.loopDuration) < 1e-9);
});

test("pause stops scheduling; resume starts again at the beginning of the bar it was in", () => {
	const { engine, tick } = rig();
	const song = played("main");
	engine.setMusic("main", false);
	for (let i = 0; i < Math.ceil(6 / 0.025); i++) tick(0.025);    // about 6 s: bar 2 (a bar is 2.14 s)
	const start = engine.musicState.loopStart;
	const pos = (engine.ctx.currentTime - start) % song.loopDuration;
	const bar = Math.floor(pos / song.barDur);
	engine.setMusic("main", true);
	assert.strictEqual(engine.musicState.paused, true);
	assert.strictEqual(engine.musicState.timerActive, false);
	const count = engine.debug.log.length;
	for (let i = 0; i < 40; i++) tick(0.025);
	assert.strictEqual(engine.debug.log.length, count, "nothing is scheduled while paused");
	engine.setMusic("main", false);
	assert.strictEqual(engine.musicState.paused, false);
	assert.ok(engine.musicState.timerActive);
	const resumedAt = engine.ctx.currentTime;
	for (let i = 0; i < 40; i++) tick(0.025);
	const after = engine.debug.log.slice(count).filter((e) => e.kind === "music");
	assert.ok(after.length > 5);
	assert.ok(after.every((e) => e.at >= resumedAt - 1e-9), "no note in the past");
	assert.strictEqual(after[0].bar, bar, "the same bar starts again");
	assert.strictEqual(after[0].step, 0);
});

test("changing the song switches to the new one from its start; none stops it", () => {
	const { engine, tick } = rig();
	engine.setMusic("main", false);
	for (let i = 0; i < 20; i++) tick(0.025);
	engine.setMusic("calm", false);
	assert.strictEqual(engine.musicState.name, "calm");
	const n = engine.debug.log.length;
	for (let i = 0; i < 40; i++) tick(0.025);
	const calmNotes = engine.debug.log.slice(n).filter((e) => e.kind === "music");
	assert.ok(calmNotes.length > 0);
	engine.setMusic(null, false);
	assert.strictEqual(engine.musicState, null);
	engine.setMusic("nope", false);
	assert.strictEqual(engine.musicState, null);
});

test("music is wanted before the unlock and starts when the context exists", () => {
	let ctx;
	function FakeAC() { ctx = fakeCtx(); return ctx; }
	const timers = [];
	const e = A.createEngine({ AudioContext: FakeAC, setTimeout: (f) => { timers.push(f); return timers.length; }, clearTimeout() {} });
	e.setMusic("calm", false);
	assert.strictEqual(e.musicState, null);
	e.unlock();
	assert.strictEqual(e.musicState.name, "calm");
});

test("renderMusic schedules a stretch of the song at once, looping", () => {
	const { engine } = rig();
	const song = played("calm");
	const n = engine.renderMusic("calm", song.loopDuration * 2);
	assert.strictEqual(n, M.passEvents(song, 0).length + M.passEvents(song, 1).length);
	assert.strictEqual(engine.renderMusic("nope", 5), 0);
});

test("muted or hidden, the context sleeps: suspended, no effect queued, resumed on waking", () => {
	const { ctx, engine } = rig();
	ctx.suspend = () => { ctx.state = "suspended"; return Promise.resolve(); };
	assert.ok(engine.play("barHit"), "awake: the effect plays");
	engine.sleep(true);
	assert.strictEqual(ctx.state, "suspended");
	assert.strictEqual(engine.play("barHit"), null, "asleep: nothing is queued");
	engine.unlock();
	assert.strictEqual(ctx.state, "suspended", "a gesture does not wake a sleeping context");
	engine.sleep(false);
	assert.strictEqual(ctx.state, "running");
	ctx.currentTime += 1;   // past the rate limit of the first one
	assert.ok(engine.play("barHit"));
	assert.strictEqual(A.LOOKAHEAD, 0.2, "music scheduled 0.2 s ahead");
});
