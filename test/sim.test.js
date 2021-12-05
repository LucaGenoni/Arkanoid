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

test("the guard finds a loop after too long without progress, then steepens the ball at every bounce", () => {
	const run = () => {
		const g = P.newGuard(), ball = { dx: 0.96, dy: 0.28 }, out = [];
		let kicked = false;
		// one wall bounce every second, no progress
		for (let i = 0; i < 61 * 120; i++) {
			const bounce = i % 120 === 0 ? 1 : 0;
			if (P.stepGuard(g, ball, 1 / 120, bounce, false)) out.push([i, ball.dx, ball.dy]);
			if (g.kicks && !kicked) { kicked = true; out.push(["loop", i]); }
		}
		return out;
	};
	const a = run();
	// the loop is found after LOOP_SECONDS, the first turn comes LOOP_DELAY bounces later
	assert.strictEqual(a[0][0], "loop");
	assert.ok(Math.abs(a[0][1] - P.LOOP_SECONDS * 120) <= 1, "loop found at step " + a[0][1]);
	const bouncesAfter = [];
	for (let i = a[0][1] + 1; bouncesAfter.length < P.LOOP_DELAY; i++) if (i % 120 === 0) bouncesAfter.push(i);
	assert.strictEqual(a[1][0], bouncesAfter[P.LOOP_DELAY - 1]);
	// every turn is the same angle, towards the vertical, and they add up
	for (let k = 1; k < a.length; k++) {
		const prev = k === 1 ? Math.atan2(0.28, 0.96) : Math.atan2(a[k - 1][2], a[k - 1][1]);
		const now = Math.atan2(a[k][2], a[k][1]);
		if (now < Math.PI / 2 - P.MIN_BAR_TILT - 1e-9) assert.ok(Math.abs(now - prev - P.LOOP_TURN) < 1e-9, "turn " + k);
	}
	assert.ok(Math.atan2(a[a.length - 1][2], a[a.length - 1][1]) > Math.atan2(0.28, 0.96) + 30 * P.LOOP_TURN);
	assert.deepStrictEqual(run(), a);
	// many bounces count too
	const g = P.newGuard(), ball = { dx: 0.6, dy: 0.8 };
	for (let i = 0; i < P.LOOP_BOUNCES; i++) P.stepGuard(g, ball, 0.01, 1, false);
	assert.strictEqual(g.kicks, 1);
	// progress ends the loop: no more turns
	P.stepGuard(g, ball, 0.01, 0, true);
	assert.strictEqual(g.after, -1);
	assert.strictEqual(P.stepGuard(g, ball, 0.01, 1, false), false);
});

test("a guard turn never lowers |dy|, keeps the signs and never gives NaN", () => {
	let seed = 7;
	const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
	const dirs = [[0, 1], [0, -1], [1, 0], [-1, 0], [1e-12, 1], [-1, 1e-12]];
	for (let i = 0; i < 20000; i++) {
		const a = rnd() * 2 * Math.PI;
		dirs.push([Math.cos(a), Math.sin(a)]);
	}
	const tilt = Math.sin(P.MIN_BAR_TILT);
	dirs.forEach(([dx, dy]) => {
		const len = Math.hypot(dx, dy), ball = { dx: dx / len, dy: dy / len };
		const before = { dx: ball.dx, dy: ball.dy };
		const g = P.newGuard();
		g.after = P.LOOP_DELAY;
		P.stepGuard(g, ball, 1 / 120, 1, false);
		assert.ok(Number.isFinite(ball.dx) && Number.isFinite(ball.dy));
		assert.ok(Math.abs(Math.hypot(ball.dx, ball.dy) - 1) < 1e-12);
		// a ball already within MIN_BAR_TILT of the vertical is tilted to it (it would bounce in place for ever)
		if (Math.abs(before.dx) > tilt) assert.ok(Math.abs(ball.dy) >= Math.abs(before.dy), dx + "," + dy);
		assert.ok(Math.abs(ball.dx) >= tilt - 1e-15);
		if (before.dx !== 0) assert.strictEqual(Math.sign(ball.dx), Math.sign(before.dx));
		if (before.dy !== 0) assert.strictEqual(Math.sign(ball.dy), Math.sign(before.dy));
	});
});

test("a flat ball in a closed steel corridor ends near the vertical: the turns are not undone", () => {
	const row = (cy) => Array.from({ length: 13 }, (_, i) => ({ cx: Sim.FIELD.walls.left + (i + 0.5) * 1.98 / 13, cy, hx: 1.98 / 26, hy: 0.04, hits: Infinity }));
	const world = { walls: Sim.FIELD.walls, blocks: row(0.2).concat(row(-0.4)) };
	const a = 16 * Math.PI / 180;
	const body = { x: 0, y: -0.1, dx: Math.cos(a), dy: Math.sin(a), r: Sim.FIELD.ballRadius, speed: 1.5 };
	const guard = P.newGuard();
	let minDy = Infinity;
	for (let t = 0; t < 200 * 120; t++) {
		const dy0 = Math.abs(body.dy);
		Sim.stepBall(body, world, 0.0125, guard, 1 / 120);
		if (guard.after >= P.LOOP_DELAY) minDy = Math.min(minDy, Math.abs(body.dy) - dy0);
		assert.ok(body.y < 0.2 && body.y > -0.4);
	}
	assert.strictEqual(guard.kicks, 1, "one loop, never ended");
	assert.ok(Math.abs(body.dy) > Math.cos(P.MIN_BAR_TILT) - 1e-12, "dy " + body.dy);
	assert.ok(minDy > -1e-12, "|dy| never went down in the loop");
});

test("a ball bouncing straight between a steel block and the top wall gets out", () => {
	const world = () => ({
		walls: Sim.FIELD.walls,
		blocks: [{ cx: 0, cy: 0, hx: 0.1, hy: 0.04, hits: Infinity }],
	});
	const play = (guarded) => {
		const body = { x: 0, y: 0.5, dx: 0, dy: 1, r: Sim.FIELD.ballRadius, speed: 1.5 };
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
		// the filter measured these levels at its own three angles: at the others a quarter more is allowed
		assert.ok(r.time <= 1.25 * T.ACCEPT.maxTime, "campaign level " + n + ": " + r.time.toFixed(0) + " s");
	});
});
