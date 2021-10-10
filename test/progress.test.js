// Run with: node --test test/
const test = require("node:test");
const assert = require("node:assert");
const P = require("../lib/progress.js");

function fakeStorage(text, throws) {
	return {
		getItem() { if (throws) throw new Error("denied"); return text; },
		setItem(k, v) { if (throws) throw new Error("denied"); text = v; this.last = [k, v]; },
	};
}

test("defaults: only the first level is open and there are no records", () => {
	const p = P.parse(null, 8);
	assert.deepStrictEqual(p, { unlocked: 1, best: {} });
	assert.ok(P.isUnlocked(p, 0));
	assert.ok(!P.isUnlocked(p, 1));
	assert.strictEqual(P.bestOf(p, 0), 0);
});

test("damaged storage falls back to the defaults", () => {
	["", "abc", "{", "null", "[]", "42", '"x"', '{"unlocked":"3"}', '{"unlocked":-2,"best":5}', '{"unlocked":NaN}'].forEach(t => {
		assert.deepStrictEqual(P.parse(t, 8), { unlocked: 1, best: {} }, t);
	});
});

test("a good value is kept, nonsense inside it is dropped", () => {
	const p = P.parse('{"unlocked":3,"best":{"0":120,"2":340.9,"x":5,"1":-4,"9":50,"3":"7"}}', 8);
	assert.strictEqual(p.unlocked, 3);
	assert.deepStrictEqual(p.best, { "0": 120, "2": 340 });
	assert.strictEqual(P.parse('{"unlocked":99}', 8).unlocked, 8);
});

test("serialize and parse round-trip", () => {
	const p = { unlocked: 4, best: { "1": 200, "3": 90 } };
	assert.deepStrictEqual(P.parse(P.serialize(p), 8), p);
});

test("reaching a level unlocks it and only ever grows", () => {
	let p = P.fresh();
	p = P.reach(p, 1);
	assert.strictEqual(p.unlocked, 2);
	p = P.reach(p, 2);
	assert.strictEqual(p.unlocked, 3);
	p = P.reach(p, 0);
	p = P.reach(p, 1);
	assert.strictEqual(p.unlocked, 3);
	assert.ok(P.isUnlocked(p, 2) && !P.isUnlocked(p, 3));
	assert.ok(!P.isUnlocked(p, -1));
});

test("reach does not change the object it was given", () => {
	const p = P.fresh();
	P.reach(p, 5);
	assert.strictEqual(p.unlocked, 1);
});

test("a level record only grows", () => {
	let r = P.recordBest(P.fresh(), 2, 300);
	assert.ok(r.beaten);
	assert.strictEqual(P.bestOf(r.progress, 2), 300);
	r = P.recordBest(r.progress, 2, 100);
	assert.ok(!r.beaten);
	assert.strictEqual(P.bestOf(r.progress, 2), 300);
	r = P.recordBest(r.progress, 2, 300);
	assert.ok(!r.beaten);
	r = P.recordBest(r.progress, 2, 301);
	assert.ok(r.beaten);
	assert.strictEqual(P.bestOf(r.progress, 2), 301);
	assert.strictEqual(P.bestOf(r.progress, 3), 0);
});

test("playing a single level never unlocks anything", () => {
	const start = { unlocked: 3, best: {} };
	const r = P.recordBest(start, 2, 9999);
	assert.strictEqual(r.progress.unlocked, 3);
	assert.ok(!P.isUnlocked(r.progress, 3));
	const zero = P.recordBest(P.fresh(), 0, 50);
	assert.strictEqual(zero.progress.unlocked, 1);
});

test("load and save go through the storage and survive a broken one", () => {
	const s = fakeStorage(null);
	P.save(s, { unlocked: 2, best: { "0": 10 } });
	assert.strictEqual(s.last[0], "arkanoid.progress");
	assert.deepStrictEqual(P.load(fakeStorage(s.last[1]), 8), { unlocked: 2, best: { "0": 10 } });
	assert.deepStrictEqual(P.load(fakeStorage(null, true), 8), P.fresh());
	P.save(fakeStorage(null, true), P.fresh());
});
