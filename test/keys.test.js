// Run with: node --test test/
const test = require("node:test");
const assert = require("node:assert");
const K = require("../lib/keys.js");

test("defaults give every action its own key", () => {
	const d = K.defaults();
	assert.strictEqual(Object.keys(d).length, K.ACTIONS.length);
	assert.strictEqual(new Set(Object.values(d)).size, K.ACTIONS.length);
	assert.strictEqual(K.actionOf(d, "Space"), "launch");
	assert.strictEqual(K.actionOf(d, "KeyA"), null);
});

test("rebinding to a free key changes only that action", () => {
	const r = K.rebind(K.defaults(), "left", "Comma", []);
	assert.ok(r.ok);
	assert.strictEqual(r.map.left, "Comma");
	assert.strictEqual(r.map.right, "ArrowRight");
	assert.strictEqual(r.swapped, null);
});

test("a key used by another action is swapped", () => {
	const r = K.rebind(K.defaults(), "left", "ArrowRight", []);
	assert.ok(r.ok);
	assert.strictEqual(r.map.left, "ArrowRight");
	assert.strictEqual(r.map.right, "ArrowLeft");
	assert.strictEqual(r.swapped, "right");
});

test("reserved and forbidden keys are refused and the mapping is left alone", () => {
	const d = K.defaults();
	const a = K.rebind(d, "left", "KeyA", ["KeyA"]);
	assert.ok(!a.ok);
	assert.match(a.reason, /camera/);
	assert.strictEqual(a.map.left, "ArrowLeft");
	assert.ok(!K.rebind(d, "left", "ShiftLeft", []).ok);
	assert.ok(!K.rebind(d, "left", "F5", []).ok);
	assert.ok(!K.rebind(d, "nothing", "Comma", []).ok);
});

test("rebinding does not change the mapping it was given", () => {
	const d = K.defaults();
	K.rebind(d, "left", "Comma", []);
	assert.deepStrictEqual(d, K.defaults());
});

test("parse falls back to the defaults on bad data", () => {
	assert.deepStrictEqual(K.parse(null), K.defaults());
	assert.deepStrictEqual(K.parse("{oops"), K.defaults());
	assert.deepStrictEqual(K.parse('{"left":5}'), K.defaults());
	// two actions on the same key: the second one is not trusted
	const m = K.parse('{"left":"Comma","right":"Comma"}');
	assert.strictEqual(m.left, "Comma");
	assert.strictEqual(m.right, "ArrowRight");
	assert.strictEqual(new Set(Object.values(m)).size, K.ACTIONS.length);
});

test("parse keeps a valid saved mapping", () => {
	const saved = K.rebind(K.defaults(), "launch", "KeyZ", []).map;
	assert.deepStrictEqual(K.parse(JSON.stringify(saved)), saved);
});

test("names are readable", () => {
	assert.strictEqual(K.name("ArrowLeft"), "←");
	assert.strictEqual(K.name("KeyA"), "A");
	assert.strictEqual(K.name("Digit3"), "3");
	assert.strictEqual(K.name("Comma"), ",");
});

test("a saved key that is reserved falls back to the default of that action", () => {
	const m = K.parse('{"left":"KeyX","right":"Comma"}', ["KeyX", "KeyP"]);
	assert.strictEqual(m.left, "ArrowLeft");
	assert.strictEqual(m.right, "Comma");
	assert.deepStrictEqual(K.parse('{"left":"KeyX"}'), Object.assign(K.defaults(), { left: "KeyX" }));
});
