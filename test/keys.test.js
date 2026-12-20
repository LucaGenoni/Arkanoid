// Run with: node --test test/
const test = require("node:test");
const assert = require("node:assert");
const K = require("../lib/keys.js");

test("every action has its own key", () => {
	const d = K.defaults();
	assert.strictEqual(Object.keys(d).length, K.ACTIONS.length);
	assert.strictEqual(new Set(Object.values(d)).size, K.ACTIONS.length);
	assert.strictEqual(K.actionOf(d, "Space"), "launch");
	assert.strictEqual(K.actionOf(d, "KeyA"), null);
	assert.strictEqual(K.actionNow("Escape"), "menu");
});

test("names are readable", () => {
	assert.strictEqual(K.name("ArrowLeft"), "←");
	assert.strictEqual(K.name("KeyA"), "A");
	assert.strictEqual(K.name("Digit3"), "3");
	assert.strictEqual(K.nameOf("menu"), "Esc");
});
