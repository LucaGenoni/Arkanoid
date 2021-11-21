// Run with: node --test test/
// The autopilot on a sample of the generated campaign levels (the attempts the live filter chooses, as baked
// in lib/campaign-table.js): cleared without losing a life. The other half is in autopilot-campaign-late.test.js,
// so the two run side by side.
const test = require("node:test");
const assert = require("node:assert");
const { clears } = require("./autoplay.js");

test("generated campaign levels 9-61 are cleared without losing a life", () => {
	clears([9, 14, 23, 37, 61]).forEach((r) => {
		assert.ok(r.cleared, "level " + r.n + ": " + r.left + " blocks left after " + r.time + " s");
		assert.strictEqual(r.livesLost, 0, "level " + r.n);
	});
});
