// Run with: node --test test/
const test = require("node:test");
const assert = require("node:assert");
const P = require("../lib/audioprefs.js");

function store(text, throws) {
	return {
		getItem() { if (throws) throw new Error("denied"); return text; },
		setItem(k, v) { if (throws) throw new Error("denied"); this.last = [k, v]; },
	};
}

test("defaults: master 80, effects 80, music 60, not muted", () => {
	assert.deepStrictEqual(P.parse(null), { master: 80, effects: 80, music: 60, muted: false });
});

test("a saved value is read back", () => {
	assert.deepStrictEqual(P.parse('{"master":50,"effects":10,"music":0,"muted":true}'), { master: 50, effects: 10, music: 0, muted: true });
});

test("damaged text falls back to the defaults, a bad field only loses itself", () => {
	assert.deepStrictEqual(P.parse("{not json"), P.parse(null));
	assert.deepStrictEqual(P.parse("[1,2]"), P.parse(null));
	assert.deepStrictEqual(P.parse('"x"'), P.parse(null));
	const p = P.parse('{"master":"abc","effects":150,"music":-4,"muted":"yes"}');
	assert.deepStrictEqual(p, { master: 80, effects: 100, music: 0, muted: false });
	assert.strictEqual(P.parse('{"master":"35"}').master, 35);
	assert.strictEqual(P.parse('{"master":42.6}').master, 43);
	assert.strictEqual(P.parse('{"master":null}').master, 80);
	assert.strictEqual(P.parse('{"master":""}').master, 80);
});

test("serialize round-trips and cleans", () => {
	const p = { master: 12, effects: 99, music: 3, muted: true };
	assert.deepStrictEqual(P.parse(P.serialize(p)), p);
	assert.deepStrictEqual(JSON.parse(P.serialize({ master: 500, extra: 1 })), { master: 100, effects: 80, music: 60, muted: false });
});

test("the gain curve is squared and the mute keeps the volumes", () => {
	assert.strictEqual(P.gainOf(0), 0);
	assert.strictEqual(P.gainOf(100), 1);
	assert.strictEqual(P.gainOf(50), 0.25);
	assert.strictEqual(P.gainOf(-9), 0);
	assert.strictEqual(P.gainOf("x"), 0);
	const p = { master: 80, effects: 50, music: 100, muted: false };
	const l = P.levels(p);
	assert.ok(Math.abs(l.master - 0.64) < 1e-12 && l.effects === 0.25 && l.music === 1);
	assert.deepStrictEqual(P.levels({ ...p, muted: true }), { master: 0, effects: 0.25, music: 1 });
});

test("load and save go through the storage, and survive a storage that throws", () => {
	assert.strictEqual(P.load(store('{"music":5}')).music, 5);
	assert.deepStrictEqual(P.load(store(null, true)), P.parse(null));
	assert.deepStrictEqual(P.load(null), P.parse(null));
	const s = store(null);
	assert.strictEqual(P.save(s, { master: 1, effects: 2, music: 3, muted: false }), true);
	assert.strictEqual(s.last[0], "arkanoid.audio");
	assert.strictEqual(P.save(store(null, true), P.parse(null)), false);
});
