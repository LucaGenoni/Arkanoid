// Run with: node --test test/
const test = require("node:test");
const assert = require("node:assert");
const M = require("../lib/music.js");
const S = require("../lib/sounds.js");

function one(body, head) {
	return M.parse((head || "song t\ntempo 120\n") + body).songs.t;
}
function fails(text, re) {
	assert.throws(() => M.parse(text), re);
}

test("note to frequency: A4 440, middle C, sharps and flats, octaves", () => {
	assert.strictEqual(M.noteFreq("A4"), 440);
	assert.ok(Math.abs(M.noteFreq("C4") - 261.6256) < 1e-3);
	assert.ok(Math.abs(M.noteFreq("A5") - 880) < 1e-9);
	assert.ok(Math.abs(M.noteFreq("A3") - 220) < 1e-9);
	assert.ok(Math.abs(M.noteFreq("C#4") - M.noteFreq("Db4")) < 1e-9);
	assert.ok(M.noteFreq("Bb2") < M.noteFreq("B2"));
	assert.strictEqual(M.noteFreq("H4"), null);
	assert.strictEqual(M.noteFreq("A"), null);
	assert.strictEqual(M.noteFreq("a4"), null);
});

test("durations and times follow the tempo: 120 bpm, 4 steps a beat -> a step is 0.125 s", () => {
	const s = one("track bass\n C2:4 E2:4 G2:8 |\n");
	assert.strictEqual(s.stepDur, 0.125);
	assert.strictEqual(s.barDur, 2);
	assert.strictEqual(s.bars, 1);
	assert.strictEqual(s.loopDuration, 2);
	assert.deepStrictEqual(s.events.map((e) => e.time), [0, 0.5, 1]);
	assert.ok(Math.abs(s.events[0].duration - 0.5 * 0.98) < 1e-9);
	assert.ok(Math.abs(s.events[2].duration - 1 * 0.98) < 1e-9);
	assert.strictEqual(s.events[1].freq, M.noteFreq("E2"));
	assert.strictEqual(s.events[0].track, "bass");
});

test("rests take time but make no event; default length is one step; velocity after the length", () => {
	const s = one("track arp\n C4 . E4:2@0.5 .:4 G4:8@.25 |\n");
	assert.deepStrictEqual(s.events.map((e) => e.step), [0, 2, 8]);
	assert.deepStrictEqual(s.events.map((e) => e.velocity), [1, 0.5, 0.25]);
	assert.ok(Math.abs(s.events[0].duration - 0.125 * 0.98) < 1e-9);
});

test("a chord makes one event per note at the same time", () => {
	const s = one("track pad\n A3+C4+E4:16 |\n");
	assert.strictEqual(s.events.length, 3);
	assert.ok(s.events.every((e) => e.time === 0));
	assert.deepStrictEqual(s.events.map((e) => e.freq), ["A3", "C4", "E4"].map(M.noteFreq));
});

test("repeats unroll, nest, and the bars keep counting", () => {
	const s = one("track bass\n [ C2:8 [ D2:4 ]x2 | ]x3\n");
	assert.strictEqual(s.bars, 3);
	assert.strictEqual(s.events.length, 9);
	assert.deepStrictEqual(s.events.filter((e) => e.bar === 2).map((e) => e.step), [0, 8, 12]);
	assert.strictEqual(s.events[8].time, 2 * 2 + 12 * 0.125);
});

test("drums read letters, together with +; the voice is the kit", () => {
	const s = one("track beat drums\n k+h:2 s:2 h:4 o:8 |\n");
	assert.deepStrictEqual(s.events.map((e) => e.drum), ["kick", "hat", "snare", "hat", "open"]);
	assert.ok(s.events.every((e) => e.freq === 0 && e.voice === "drums" && e.track === "beat"));
});

test("a track may name its voice; events are sorted by time", () => {
	const s = one("track low bass\n C2:16 |\ntrack hi arp\n .:4 G4:4 E4:8 |\n");
	assert.deepStrictEqual(s.tracks, [{ name: "low", voice: "bass" }, { name: "hi", voice: "arp" }]);
	assert.deepStrictEqual(s.events.map((e) => e.time), [0, 0.5, 1]);
	assert.strictEqual(s.events[0].voice, "bass");
});

test("tempo, steps and bar change the grid", () => {
	const s = M.parse("song t\ntempo 90\nsteps 2\nbar 8\ntrack bass\n C2:8 | C2:4 D2:4 |\n").songs.t;
	assert.ok(Math.abs(s.stepDur - 60 / 90 / 2) < 1e-12);
	assert.strictEqual(s.bars, 2);
	assert.ok(Math.abs(s.loopDuration - 2 * 8 * 60 / 90 / 2) < 1e-9);
});

test("comments and blank lines are ignored, and C#4 is not a comment", () => {
	const s = one("# nothing\ntrack bass   # the low one\n\n C#4:4 # note\n E4:12 |\n");
	assert.strictEqual(s.events.length, 2);
	assert.strictEqual(s.events[0].freq, M.noteFreq("C#4"));
});

test("several songs in one text", () => {
	const r = M.parse("song a\ntempo 100\ntrack bass\n C2:16 |\nsong b\ntempo 80\ntrack bass\n D2:16 | D2:16 |\n");
	assert.deepStrictEqual(r.order, ["a", "b"]);
	assert.strictEqual(r.songs.a.bars, 1);
	assert.strictEqual(r.songs.b.bars, 2);
});

test("parse errors carry the line number", () => {
	fails("song t\ntempo 120\ntrack bass\n C2:16 |\n X9:1 |\n", /line 5: .*not a note/);
	fails("song t\ntempo 120\ntrack bass\n C2:15 |\n", /line 4: the bar has 15 steps, expected 16/);
	fails("song t\ntempo 120\ntrack bass\n C2:8 |\n", /line 4: the bar has 8 steps/);
	fails("song t\ntempo 120\ntrack bass\n C2:16\n C2:4\n", /ends in the middle of a bar/);
	fails("song t\ntempo 120\ntrack bass\n [ C2:16 |\n", /line 4: \[ without \]/);
	fails("song t\ntempo 120\ntrack bass\n C2:16 | ]x2\n", /\] without \[/);
	fails("song t\ntempo 120\ntrack bass\n [ C2:16 | ]x0\n", /repeat count/);
	fails("song t\ntempo 120\ntrack bass\n C2:0 |\n", /length/);
	fails("song t\ntempo 120\ntrack bass\n C2:16@1.5 |\n", /velocity/);
	fails("song t\ntempo 120\ntrack drums\n z:16 |\n", /not a drum letter/);
	fails("song t\ntempo 120\ntrack bass\n k:16 |\n", /not a note/);
	fails("song t\ntempo 120\ntrack bass guitar\n C2:16 |\n", /unknown voice guitar/);
	fails("song t\ntempo 20\ntrack bass\n C2:16 |\n", /tempo must be/);
	fails("song t\ntrack bass\n C2:16 |\n", /no tempo/);
	fails("song t\ntempo 120\n", /no tracks/);
	fails("tempo 120\n", /before any song/);
	fails("", /no song/);
	fails("song t\ntempo 120\ntrack bass\n C2:16 |\ntrack bass\n C2:16 |\n", /defined twice/);
	fails("song t\ntempo 120\ntrack bass\n C2:16 |\ntrack arp\n C4:16 | C4:16 |\n", /line 5: track arp has 2 bars, the others have 1/);
	fails("song t\ntempo 120\ntrack bass\n |\n", /empty bar/);
	fails("song t\ntempo 120\ntrack bass\n", /empty/);
	fails("song t\ntempo 120\nnotes here\n", /outside a track/);
	fails("song t\ntempo 120\ntrack bass\n [ C2:16 | ]x256\n [ C2:16 | ]x256\n", /longer than/);
});

test("the game scores parse: main is 16 bars near 106 bpm, calm has 8, every track fills the same bars", () => {
	const r = M.scores();
	assert.deepStrictEqual(r.order, ["main", "calm"]);
	const main = M.song("main"), calm = M.song("calm");
	assert.strictEqual(main.bars, 16);
	assert.strictEqual(main.tempo, 106);
	assert.strictEqual(calm.bars, 8);
	assert.ok(calm.tempo < main.tempo);
	assert.deepStrictEqual(main.tracks.map((t) => t.name).sort(), ["arp", "bass", "drums", "melody", "pad"]);
	assert.strictEqual(M.song("nope"), null);
	[main, calm].forEach((s) => {
		assert.ok(s.events.length > 50);
		for (let i = 1; i < s.events.length; i++) assert.ok(s.events[i].time >= s.events[i - 1].time);
		s.events.forEach((e) => {
			assert.ok(e.time >= 0 && e.time < s.loopDuration, "event inside the loop");
			assert.ok(e.velocity > 0 && e.velocity <= 1);
			assert.ok(e.duration > 0);
			if (e.drum) assert.strictEqual(e.freq, 0); else assert.ok(e.freq >= 30 && e.freq <= 4000, e.track + " " + e.freq);
		});
	});
});

test("main uses bass, arpeggio, pad and drums with kick, snare and hat", () => {
	const kinds = new Set(M.song("main").events.map((e) => e.drum || e.voice));
	["bass", "arp", "pad", "lead", "kick", "snare", "hat", "open"].forEach((k) => assert.ok(kinds.has(k), k));
});

test("voices turn notes and drum hits into layers in the sounds format", () => {
	const wrap = (l) => ({ volume: 1, gap: 0, priority: 1, pitch: null, layers: [l] });
	["bass", "arp", "bell", "pad", "lead"].forEach((v) => {
		const layers = M.noteLayers(v, 220, 0.5, 0.8);
		assert.ok(layers.length >= 2);
		layers.forEach((l) => assert.deepStrictEqual(S.check(v, wrap(l)), []));
	});
	Object.keys(M.DRUMS).forEach((d) => {
		const layers = M.drumLayers(d, 0.6);
		assert.ok(layers.length >= 1);
		layers.forEach((l) => assert.deepStrictEqual(S.check(d, wrap(l)), []));
	});
	assert.deepStrictEqual(M.noteLayers("nope", 220, 1, 1), []);
	assert.ok(M.noteLayers("bass", 100, 1, 1.0)[0].hold > 0.8);
	assert.ok(M.drumLayers("kick", 0.5)[0].gain < M.drumLayers("kick", 1)[0].gain);
});
