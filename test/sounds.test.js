// Run with: node --test test/
const test = require("node:test");
const assert = require("node:assert");
const S = require("../lib/sounds.js");

const REQUIRED = ["barHit", "blockHit", "blockBreak", "steelClang", "wallBounce", "launch", "powerGood", "powerBad",
	"multiball", "catch", "release", "extraLife", "lifeLost", "levelClear", "gameOver", "newRecord", "uiClick"];

test("the catalog has every sound the game needs", () => {
	REQUIRED.forEach((n) => assert.ok(S.CATALOG[n], n + " is missing"));
});

test("every entry is valid: waves, frequencies, envelopes, filters and gains in range", () => {
	Object.keys(S.CATALOG).forEach((n) => assert.deepStrictEqual(S.check(n, S.CATALOG[n]), []));
});

test("check reports a bad entry", () => {
	const bad = { volume: 2, gap: 10, priority: 1, pitch: "colour", layers: [{ wave: "saw", f0: 5, env: { a: 0, d: 0, s: 2, r: 0 }, gain: 0 }] };
	const problems = S.check("bad", bad).join("\n");
	assert.match(problems, /volume/);
	assert.match(problems, /unknown pitch rule/);
	assert.match(problems, /unknown wave/);
	assert.match(problems, /sustain/);
});

test("no sound is longer than the limit and none is silent", () => {
	Object.keys(S.CATALOG).forEach((n) => {
		const d = S.duration(S.CATALOG[n].layers);
		assert.ok(d > 0.02 && d <= S.MAX_DURATION, n + " lasts " + d);
	});
});

test("every game event is played by a sound of the catalog, and every sound has an event", () => {
	Object.keys(S.EVENT_SOUNDS).forEach((e) => assert.ok(S.CATALOG[S.EVENT_SOUNDS[e]], e));
	REQUIRED.forEach((n) => assert.ok(Object.values(S.EVENT_SOUNDS).includes(n), n + " is not used by any event"));
});

test("each block row has its own note, all on the pentatonic scale, and the scale starts again after ten rows", () => {
	const freqs = [];
	for (let r = 0; r < 10; r++) freqs.push(S.rowFreq(r));
	assert.strictEqual(new Set(freqs.map((f) => f.toFixed(2))).size, 10);
	for (let r = 1; r < 10; r++) assert.ok(freqs[r] > freqs[r - 1]);
	freqs.forEach((f) => {
		const semis = Math.round(12 * Math.log2(f / 261.63)) % 12;
		assert.ok([0, 3, 5, 7, 10].includes(semis), "semitone " + semis);
	});
	assert.strictEqual(S.rowFreq(10), S.rowFreq(0));
	assert.strictEqual(S.rowFreq(-3), S.rowFreq(0));
	assert.strictEqual(S.rowFreq("x"), S.rowFreq(0));
});

test("blockBreak: the pitch follows the row, the noise layer does not move", () => {
	const lo = S.resolve("blockBreak", { row: 0 }), hi = S.resolve("blockBreak", { row: 7 });
	assert.ok(hi.layers[0].f0 > lo.layers[0].f0);
	assert.ok(Math.abs(lo.layers[0].f0 - S.rowFreq(0)) < 1e-9);
	assert.ok(Math.abs(hi.layers[0].f0 - S.rowFreq(7)) < 1e-9);
	assert.deepStrictEqual(lo.layers[2].filter, hi.layers[2].filter);
	assert.notStrictEqual(lo.key, hi.key);
});

test("barHit rises a little with the ball speed and never falls", () => {
	const base = S.resolve("barHit", { speed: 1 }).layers[0].f0;
	const fast = S.resolve("barHit", { speed: 1.4 }).layers[0].f0;
	assert.ok(fast > base && fast < base * 1.3);
	assert.strictEqual(S.resolve("barHit", { speed: 0.2 }).layers[0].f0, base);
	assert.strictEqual(S.resolve("barHit", { speed: NaN }).layers[0].f0, base);
});

test("pan comes from the field x, softened and clamped", () => {
	assert.strictEqual(S.panFromX(0), 0);
	assert.ok(S.panFromX(-1) < 0 && S.panFromX(1) > 0);
	assert.ok(Math.abs(S.panFromX(1)) <= 0.7 + 1e-9);
	assert.strictEqual(S.panFromX(5), S.panFromX(1));
	assert.strictEqual(S.panFromX(undefined), 0);
	assert.strictEqual(S.resolve("wallBounce", { x: -0.5 }).pan, S.panFromX(-0.5));
});

test("resolve gives copies and null for an unknown name", () => {
	const a = S.resolve("uiClick"), b = S.resolve("uiClick");
	a.layers[0].f0 = 1;
	assert.notStrictEqual(b.layers[0].f0, 1);
	assert.strictEqual(S.CATALOG.uiClick.layers[0].f0, 1300);
	assert.strictEqual(S.resolve("nope"), null);
	assert.strictEqual(S.resolve("constructor"), null);
});

test("midiFreq: A4 is 440 and an octave doubles", () => {
	assert.strictEqual(S.midiFreq(69), 440);
	assert.ok(Math.abs(S.midiFreq(81) - 880) < 1e-9);
});
