// Run with: node --test test/
// The autopilot clears every hand-made level without losing a life (test/autoplay.js: the game's steps,
// inputs checked against the limits of a human player at every step).
const test = require("node:test");
const assert = require("node:assert");
const L = require("../lib/levels.js");
const H = require("./autoplay.js");

test("the 8 hand-made levels are cleared without losing a life", () => {
	let total = 0;
	L.LEVELS.forEach((lv, i) => {
		// a different first aim per level: the autopilot turns the arrow to its own angle
		const r = H.play(lv, { angle: 60 + i * 9, limit: 600 });
		assert.ok(r.cleared, lv.name + ": " + r.time + " s");
		assert.strictEqual(r.livesLost, 0, lv.name);
		assert.strictEqual(r.launches, 1, lv.name);
		assert.ok(r.worstMove <= 1 && r.worstAim <= 1, lv.name);
		total += r.time;
	});
	// faster than the auto-player of the level filter (about 90 s a level on these)
	assert.ok(total / L.LEVELS.length < 120, "mean " + total / L.LEVELS.length + " s");
});
