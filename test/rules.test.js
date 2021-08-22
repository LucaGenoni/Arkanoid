// Run with: node --test test/
const test = require("node:test");
const assert = require("node:assert");
const R = require("../lib/rules.js");

test("a plain block breaks on the first hit and is worth the break points", () => {
	assert.deepStrictEqual(R.hitBlock(1), { hits: 0, broken: true, points: R.BREAK_POINTS });
});

test("a 3-hit block loses one hit at a time and breaks on the third", () => {
	let r = R.hitBlock(3);
	assert.deepStrictEqual(r, { hits: 2, broken: false, points: R.HIT_POINTS });
	r = R.hitBlock(r.hits);
	assert.deepStrictEqual(r, { hits: 1, broken: false, points: R.HIT_POINTS });
	r = R.hitBlock(r.hits);
	assert.deepStrictEqual(r, { hits: 0, broken: true, points: R.BREAK_POINTS });
});

test("an indestructible block never breaks and gives no points", () => {
	for (let i = 0; i < 5; i++) assert.deepStrictEqual(R.hitBlock(Infinity), { hits: Infinity, broken: false, points: 0 });
});

test("only breakable blocks count for clearing a level", () => {
	assert.strictEqual(R.breakableCount([{ hits: 1 }, { hits: Infinity }, { hits: 3 }]), 2);
	assert.strictEqual(R.breakableCount([{ hits: Infinity }]), 0);
	assert.strictEqual(R.breakableCount([]), 0);
});

test("speed factor grows every few breaks and stops at the cap", () => {
	assert.strictEqual(R.speedFactor(0), 1);
	assert.strictEqual(R.speedFactor(R.SPEED_EVERY - 1), 1);
	assert.ok(Math.abs(R.speedFactor(R.SPEED_EVERY) - (1 + R.SPEED_STEP)) < 1e-12);
	let last = 1;
	for (let n = 0; n < 500; n++) {
		const f = R.speedFactor(n);
		assert.ok(f >= last && f <= R.SPEED_CAP + 1e-12);
		last = f;
	}
	assert.strictEqual(R.speedFactor(10000), R.SPEED_CAP);
});

test("launch angle stays in range and never near the vertical", () => {
	for (let i = 0; i <= 2000; i++) {
		const a = R.launchAngle(() => Math.min(i / 2000, 0.999999));
		assert.ok(a >= R.LAUNCH_MIN - 1e-9 && a <= R.LAUNCH_MAX + 1e-9, "range " + a);
		assert.ok(Math.abs(a - 90) >= R.LAUNCH_DEAD - 1e-9, "not vertical " + a);
	}
	// both sides of the vertical are used
	assert.ok(R.launchAngle(() => 0.1) < 90);
	assert.ok(R.launchAngle(() => 0.9) > 90);
});

test("block look darkens with every hit and metal is only for indestructible blocks", () => {
	const full = R.blockLook(3, 3), mid = R.blockLook(2, 3), last = R.blockLook(1, 3);
	assert.ok(full.tint > mid.tint && mid.tint > last.tint);
	assert.ok(full.glow > mid.glow && mid.glow > last.glow);
	assert.ok(last.tint >= 0.5, "stays readable");
	assert.deepStrictEqual(R.blockLook(1, 1), { tint: 1, glow: 0.6, rim: 0, metal: false });
	assert.strictEqual(R.blockLook(Infinity, Infinity).metal, true);
	assert.strictEqual(full.metal, false);
});

test("record text from storage", () => {
	assert.strictEqual(R.parseRecord("1234"), 1234);
	assert.strictEqual(R.parseRecord(null), 0);
	assert.strictEqual(R.parseRecord(""), 0);
	assert.strictEqual(R.parseRecord("abc"), 0);
	assert.strictEqual(R.parseRecord("-5"), 0);
});

test("a life is lost only when no ball is left", () => {
	assert.strictEqual(R.livesAfterBallLost(2, 3), 3);
	assert.strictEqual(R.livesAfterBallLost(1, 3), 3);
	assert.strictEqual(R.livesAfterBallLost(0, 3), 2);
	assert.strictEqual(R.livesAfterBallLost(0, 1), 0);
});

test("a split gives two unit directions at the same angle on both sides, whatever the input length", () => {
	const [l, r] = R.splitDirections([0, 2], 20);
	assert.ok(Math.abs(Math.hypot(...l) - 1) < 1e-9 && Math.abs(Math.hypot(...r) - 1) < 1e-9);
	assert.ok(Math.abs(l[0] + r[0]) < 1e-9 && Math.abs(l[1] - r[1]) < 1e-9);
	assert.ok(Math.abs(Math.atan2(r[1], r[0]) - (Math.PI / 2 + 20 * Math.PI / 180)) < 1e-9 || Math.abs(Math.atan2(l[1], l[0]) - (Math.PI / 2 + 20 * Math.PI / 180)) < 1e-9);
});

test("a zero direction never gives NaN", () => {
	assert.deepStrictEqual(R.unitDirection([0, 0]), [0, 1]);
	R.splitDirections([0, 0], 20).forEach(d => d.forEach(v => assert.ok(Number.isFinite(v))));
});
