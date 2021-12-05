// Run with: node --test test/
const test = require("node:test");
const assert = require("node:assert");
const B = require("../lib/balls.js");
const R = require("../lib/rules.js");
const Sim = require("../lib/sim.js");

const MAX = 12, ANGLE = 20, SECONDS = 3, DT = 1 / 120;
const make = (x, y, d) => ({ center: [x, y], direction: [d[0], d[1], 0], radius: Sim.FIELD.ballRadius, trail: [], stuck: null });
const bar = (x) => ({ center: [x, -0.9], dimensions: [0.2, 0.03, 0.04] });
const holder = (n) => {
	const balls = [];
	for (let i = 0; i < n; i++) balls.push(make(0, 0, [0, 1]));
	return { balls, ball: balls[0], powerup: [], catchTime: null, mods: { cleared: 0, clear() { this.cleared++; } } };
};
const run = (h, b, seconds) => { for (let t = 0; t < seconds; t += DT) B.stepCatch(h, b, DT); };

test("multiball splits every ball in three", () => {
	const h = holder(1);
	assert.strictEqual(B.multiball(h.balls, make, MAX, ANGLE, R.splitDirections), 2);
	assert.strictEqual(h.balls.length, 3);
	const h2 = holder(2);
	B.multiball(h2.balls, make, MAX, ANGLE, R.splitDirections);
	assert.strictEqual(h2.balls.length, 6);
});

test("multiball stops at MAX_BALLS, however often it is taken", () => {
	const h = holder(1);
	for (let i = 0; i < 8; i++) B.multiball(h.balls, make, MAX, ANGLE, R.splitDirections);
	assert.strictEqual(h.balls.length, MAX);
	// the cap also cuts a single split in the middle
	const h2 = holder(5);
	B.multiball(h2.balls, make, MAX, ANGLE, R.splitDirections);
	assert.strictEqual(h2.balls.length, MAX);
});

test("the clones are unit vectors turned by the split angle", () => {
	const h = holder(1);
	B.multiball(h.balls, make, MAX, ANGLE, R.splitDirections);
	h.balls.forEach((b) => assert.ok(Math.abs(Math.hypot(b.direction[0], b.direction[1]) - 1) < 1e-9));
	const angles = h.balls.slice(1).map((b) => Math.round(Math.atan2(b.direction[1], b.direction[0]) * 180 / Math.PI - 90)).sort((a, b) => a - b);
	assert.deepStrictEqual(angles, [-20, 20]);
});

test("a caught ball splits and stays caught; its clones go free", () => {
	const h = holder(1), b = bar(0.1);
	h.balls[0].center = [0.15, -0.87];
	h.balls[0].direction = [0.6, 0.8, 0];
	assert.ok(B.tryCatch(h, h.balls[0], b, true, SECONDS));
	B.multiball(h.balls, make, MAX, ANGLE, R.splitDirections);
	assert.strictEqual(h.balls.length, 3);
	assert.ok(h.balls[0].stuck);
	assert.ok(!h.balls[1].stuck && !h.balls[2].stuck);
	// the clones leave from the caught ball, going about where it would go
	assert.deepStrictEqual(h.balls[1].center, [0.15, -0.87]);
	assert.ok(h.balls[1].direction[1] > 0 && h.balls[2].direction[1] > 0);
});

test("a ball going down is not caught, nor when the effect is off", () => {
	const h = holder(1), b = bar(0);
	h.balls[0].direction = [0, -1, 0];
	assert.ok(!B.tryCatch(h, h.balls[0], b, true, SECONDS));
	h.balls[0].direction = [0, 1, 0];
	assert.ok(!B.tryCatch(h, h.balls[0], b, false, SECONDS));
	assert.strictEqual(h.catchTime, null);
});

test("every caught ball keeps its own contact point and follows the bar", () => {
	const h = holder(2), b = bar(0);
	h.balls[0].center = [-0.1, -0.84]; h.balls[1].center = [0.12, -0.83];
	B.tryCatch(h, h.balls[0], b, true, SECONDS);
	B.tryCatch(h, h.balls[1], b, true, SECONDS);
	b.center[0] = 0.5;
	B.stepCatch(h, b, DT);
	assert.ok(Math.abs(h.balls[0].center[0] - 0.4) < 1e-9);
	assert.ok(Math.abs(h.balls[1].center[0] - 0.62) < 1e-9);
	assert.ok(Math.abs(h.balls[1].center[1] - -0.83) < 1e-9);
});

test("one timer releases all the caught balls together", () => {
	const h = holder(2), b = bar(0);
	B.tryCatch(h, h.balls[0], b, true, SECONDS);
	run(h, b, 2);
	// the second ball is caught 2 s later: it does not get a timer of its own
	B.tryCatch(h, h.balls[1], b, true, SECONDS);
	assert.ok(h.balls[0].stuck && h.balls[1].stuck);
	run(h, b, 0.9);
	assert.ok(h.balls[0].stuck && h.balls[1].stuck, "still held before the timer ends");
	run(h, b, 0.2);
	assert.ok(!h.balls[0].stuck && !h.balls[1].stuck, "both left at the shared timer");
	assert.strictEqual(h.catchTime, null);
});

test("a new catch after the release starts the timer again", () => {
	const h = holder(1), b = bar(0);
	B.tryCatch(h, h.balls[0], b, true, SECONDS);
	run(h, b, 3.1);
	assert.ok(!h.balls[0].stuck);
	B.tryCatch(h, h.balls[0], b, true, SECONDS);
	assert.ok(Math.abs(h.catchTime - SECONDS) < 1e-9);
});

test("Space releases all the caught balls, each in its own direction", () => {
	const h = holder(3), b = bar(0);
	h.balls[0].direction = [0.3, 0.9, 0]; h.balls[1].direction = [-0.4, 0.8, 0];
	B.tryCatch(h, h.balls[0], b, true, SECONDS);
	B.tryCatch(h, h.balls[1], b, true, SECONDS);
	h.balls[0].direction = [0, 0, 0]; h.balls[1].direction = [0, 0, 0];
	assert.ok(B.hasCaught(h.balls));
	assert.ok(B.releaseAll(h));
	assert.ok(!B.hasCaught(h.balls));
	assert.deepStrictEqual(h.balls[0].direction, [0.3, 0.9, 0]);
	assert.deepStrictEqual(h.balls[1].direction, [-0.4, 0.8, 0]);
	assert.ok(!B.releaseAll(h));
});

test("a life is lost only when no ball is left", () => {
	const h = holder(3);
	h.balls[1].center = [0, -2]; h.balls[2].center = [0, -2];
	const isLost = (b) => b.center[1] < -1.1;
	assert.strictEqual(B.removeLost(h.balls, isLost).length, 2);
	assert.ok(!B.lifeLost(h.balls));
	assert.strictEqual(R.livesAfterBallLost(h.balls.length, 3), 3);
	h.balls[0].center = [0, -2];
	assert.strictEqual(B.removeLost(h.balls, isLost).length, 1);
	assert.ok(B.lifeLost(h.balls));
	assert.strictEqual(R.livesAfterBallLost(h.balls.length, 3), 2);
});

test("resetField leaves one ball, no effect, no capsule, no trail, nothing held", () => {
	const h = holder(4), b = bar(0);
	h.balls.forEach((x) => x.trail.push([0, 0], [0, 0]));
	B.tryCatch(h, h.balls[0], b, true, SECONDS);
	h.powerup = [{}, {}];
	B.resetField(h);
	assert.deepStrictEqual(h.balls, [h.ball]);
	assert.strictEqual(h.ball.stuck, null);
	assert.strictEqual(h.ball.trail.length, 0);
	assert.deepStrictEqual(h.powerup, []);
	assert.strictEqual(h.catchTime, null);
	assert.strictEqual(h.mods.cleared, 1);
});
