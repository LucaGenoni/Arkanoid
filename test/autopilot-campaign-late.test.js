// Run with: node --test test/
// The autopilot on deep campaign levels (more resistant and steel blocks): see autopilot-campaign.test.js.
const test = require("node:test");
const assert = require("node:assert");
const { clears } = require("./autoplay.js");

test("generated campaign levels 100-1999 are cleared without losing a life", () => {
	clears([100, 266, 707, 1153, 1999]).forEach((r) => {
		assert.ok(r.cleared, "level " + r.n + ": " + r.left + " blocks left after " + r.time + " s");
		assert.strictEqual(r.livesLost, 0, "level " + r.n);
	});
});
