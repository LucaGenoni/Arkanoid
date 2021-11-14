// Run with: node --test test/
// Cross-engine fingerprints (tools/golden.js): exact bits of trajectories, chosen attempts and level rows, stored in
// test/golden.json. Browsers are checked against the same file by tools/check-engines.py.
// After a legitimate change to the physics, the generator or the filter: node tools/golden.js --write
const test = require("node:test");
const assert = require("node:assert");
const G = require("../tools/golden.js");
const want = require("./golden.json");

test("the deterministic code reproduces the stored fingerprints bit for bit", () => {
	const got = G.compute();
	assert.deepStrictEqual(G.compare(got, want), []);
	assert.strictEqual(got.cases.length, 8);
	got.cases.forEach((c) => assert.ok(c.cleared, c.name));
});

test("the fingerprint tools are exact: bits and hash", () => {
	assert.strictEqual(G.bits(1), "3ff0000000000000");
	assert.strictEqual(G.bits(-0), "8000000000000000");
	assert.strictEqual(G.bits(0.1 + 0.2), "3fd3333333333334");
	assert.strictEqual(G.hash("abc"), G.hash("abc"));
	assert.notStrictEqual(G.hash("abc"), G.hash("abd"));
	assert.ok(/^[0-9a-f]{16}$/.test(G.hash("")));
});
