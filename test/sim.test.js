// Run with: node --test test/
// Whole levels played headless with the real physics and block rules (lib/sim.js), and the anti-loop guard.
const test = require("node:test");
const assert = require("node:assert");
const P = require("../lib/physics.js");
const E = require("../lib/endless.js");
const L = require("../lib/levels.js");
const Sim = require("../lib/sim.js");
const T = require("../lib/campaign-table.js");

const HAND = L.LEVELS.length;
const LIMIT = 1200;   // simulated seconds
const ANGLES = [60, 75, 90.5, 105, 120];

// ---------- anti-loop guard ----------

test("the guard does nothing while the ball makes progress", () => {
	const g = P.newGuard(), ball = { dx: 0.6, dy: 0.8 };
	// a wall bounce every second and a bar hit every 5 s, for an hour of play
	for (let i = 0; i < 3600 * 120; i++) {
		assert.strictEqual(P.stepGuard(g, ball, 1 / 120, i % 120 === 0 ? 1 : 0, i % 600 === 0), false);
	}
	assert.deepStrictEqual([ball.dx, ball.dy], [0.6, 0.8]);
});

test("the guard turns the ball by a few degrees after too long without progress, deterministically", () => {
	const run = () => {
		const g = P.newGuard(), ball = { dx: 0.6, dy: 0.8 }, angles = [];
		for (let i = 0; i < 61 * 120; i++) {
			const before = Math.atan2(ball.dy, ball.dx);
			if (P.stepGuard(g, ball, 1 / 120, 0, false)) angles.push((Math.atan2(ball.dy, ball.dx) - before) * 180 / Math.PI);
		}
		return angles;
	};
	const a = run();
	assert.strictEqual(a.length, 4, "one kick every " + P.LOOP_SECONDS + " s");
	assert.deepStrictEqual(a.map((d) => Math.round(d)), [2, -3, 4, -2]);
	assert.deepStrictEqual(run(), a);
	// many bounces count too
	const g = P.newGuard(), ball = { dx: 0.6, dy: 0.8 };
	let kicked = false;
	for (let i = 0; i < P.LOOP_BOUNCES; i++) kicked = P.stepGuard(g, ball, 0.01, 1, false);
	assert.ok(kicked);
});

test("a ball bouncing straight between a steel block and the top wall gets out", () => {
	const world = () => ({
		walls: Sim.FIELD.walls,
		blocks: [{ cx: 0, cy: 0, hx: 0.1, hy: 0.04, hits: Infinity }],
	});
	const play = (guarded) => {
		const body = { x: 0, y: 0.5, dx: 0, dy: 1, r: 0.025, speed: 1.5 };
		const guard = guarded ? P.newGuard() : null;
		let t = 0;
		for (; t < 400 && body.y > -1; t += 1 / 120) Sim.stepBall(body, world(), 0.0125, guard, 1 / 120);
		return { t, y: body.y };
	};
	assert.ok(play(false).y > -1, "without the guard the ball bounces for ever");
	const out = play(true);
	assert.ok(out.y <= -1, "with the guard it leaves after " + out.t.toFixed(0) + " s");
});

// ---------- the same steps as the game, whole levels ----------

const results = [];
function run(label, level, angle) {
	const t = process.hrtime.bigint();
	const r = Sim.playLevel(level, { angle, limit: LIMIT });
	r.label = label; r.ms = Number(process.hrtime.bigint() - t) / 1e6;
	results.push(r);
	assert.ok(r.cleared, label + " angle " + angle + ": " + r.left + " breakable blocks left after " + LIMIT + " s");
	assert.strictEqual(r.serves, 1, label + ": the bar never misses");
	return r;
}

test("an auto-player clears the 8 hand-made levels at five launch angles", () => {
	L.LEVELS.forEach((lv, i) => ANGLES.forEach((a) => run("level " + (i + 1) + " " + lv.name, lv, a)));
});

test("an auto-player clears generated campaign levels 9, 15 and 25 (10 master seeds)", () => {
	for (let s = 0; s < 10; s++) {
		const master = E.randomSeed(E.mulberry32(77 + s));
		[9, 15, 25].forEach((n, k) => run(master + " level " + n, E.campaignLevel(master, n, HAND), ANGLES[(s + k) % ANGLES.length]));
	}
});

test("report: slowest level and longest simulated time", () => {
	const slow = results.reduce((a, b) => (b.ms > a.ms ? b : a));
	const long = results.reduce((a, b) => (b.time > a.time ? b : a));
	console.log("# runs " + results.length + ", slowest " + slow.label + " " + slow.ms.toFixed(0) + " ms, longest simulated " + long.label + " " + long.time.toFixed(0) + " s, total " + results.reduce((s, r) => s + r.ms, 0).toFixed(0) + " ms");
	assert.ok(results.length > 0);
});

test("the official campaign (fixed seed, baked attempts): sampled generated levels 9..2000 are beaten by the auto-player", () => {
	[9, 12, 16, 20, 25, 30, 64, 150, 400, 777, 1234, 2000].forEach((n, k) => {
		const level = E.campaignLevel(E.CAMPAIGN_SEED, n, HAND, T.attempt(n));
		const r = Sim.playLevel(level, { angle: ANGLES[k % ANGLES.length], limit: LIMIT });
		assert.ok(r.cleared, "campaign level " + n + ": " + r.left + " blocks left");
		assert.strictEqual(r.serves, 1, "campaign level " + n + ": the bar never misses");
		assert.ok(r.time <= 700 + 1, "campaign level " + n + ": " + r.time.toFixed(0) + " s");
	});
});
