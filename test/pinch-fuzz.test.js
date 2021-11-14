// Run with: node --test test/
// Adversarial fuzz of the ball against the bar, the walls and steel blocks: thousands of short runs from
// random starts near the walls and corners, with a bar that keeps trying to run into the balls and into
// the walls, random width changes, catch switched on and off, releases and multiball. test/pinchworld.js
// checks every step (overlaps, unit direction, NaN, iteration cap, caught balls, no lingering at the bar).
const test = require("node:test");
const assert = require("node:assert");
const P = require("../lib/physics.js");
const Balls = require("../lib/balls.js");
const R = require("../lib/rules.js");
const H = require("./pinchworld.js");

const { F, W } = H;
const r = F.ballRadius;
const RUNS = +(process.env.FUZZ_RUNS || 12000);
const WIDTHS = [0.08, 0.15, 0.2, 0.3, 0.4, 0.5];   // half widths: Short (0.4x) to Wide at the cap (2.5x)

// small deterministic generator (the same runs every time)
function rng(seed) {
	let s = seed >>> 0;
	return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}

function newBall(x, y, d) {
	return { center: [x, y], direction: [d[0], d[1], 0], radius: r, trail: [], stuck: null, guard: P.newGuard() };
}

// a direction the game can give: unit, never flatter than the 15 degree minimum
function direction(rnd) {
	const m = P.MIN_ANGLE + 1e-9;
	const a = m + rnd() * (Math.PI - 2 * m);
	return [Math.cos(a), (rnd() < 0.5 ? -1 : 1) * Math.sin(a)];
}

// a start near a wall or a corner (bottom corners most of the time, where the bar is)
function start(rnd, side) {
	const where = rnd();
	const x = side * (W.right - r - rnd() * (where < 0.85 ? 0.12 : 0.6));
	const y = where < 0.7 ? F.barY + rnd() * 0.25 : where < 0.85 ? F.barY + 0.25 + rnd() * 0.5 : W.top - r - rnd() * 0.2;
	return [x, y];
}

function clearOf(g, x, y) {
	const sh = H.barShape(g);
	if (H.depth(x, y, sh.cx, sh.cy, sh.a, 0, sh.R + r) > 0) return false;
	return g.blocks.every((b) => H.depth(x, y, b.cx, b.cy, b.hx, b.hy, r) === 0);
}

function fuzzRun(seed, stats) {
	const rnd = rng(seed);
	const side = rnd() < 0.5 ? -1 : 1;
	const width = WIDTHS[Math.floor(rnd() * WIDTHS.length)];
	// ball speeds from Slow at the floor to Fast at the cap with the top progression
	const speed = F.velocityBall * (0.5 + rnd() * 2.02);
	const blocks = [];
	if (rnd() < 0.35) {
		// a steel block near the wall: one cell from it, at least two ball diameters above the bar top
		const cellW = 2 / 13 * 0.95, cellH = cellW / 2;
		const bottom = F.barY + F.barHalfHeight + (2.2 + rnd() * 6) * 2 * r;
		blocks.push({ cx: side * (W.right - cellW * (1 + rnd())), cy: bottom + cellH / 2, hx: cellW / 2 - 0.008, hy: cellH / 2 - 0.008, hits: Infinity });
	}
	const g = H.makeWorld({ barX: side * rnd(), barWidth: width, speed, blocks, catchOn: rnd() < 0.4 });
	const n = rnd() < 0.25 ? 2 + Math.floor(rnd() * 5) : 1;
	for (let i = 0; i < n; i++) {
		const [x, y] = start(rnd, rnd() < 0.85 ? side : -side);
		if (clearOf(g, x, y)) g.balls.push(newBall(x, y, direction(rnd)));
	}
	if (g.balls.length === 0) return 0;
	g.ball = g.balls[0];
	const steps = 150 + Math.floor(rnd() * 150);
	H.run(g, steps, (gg) => {
		const target = gg.balls[Math.floor(rnd() * gg.balls.length)];
		const mode = rnd();
		// mostly: run into a ball (aiming the bar end at it) or into the wall; sometimes random or still
		if (target && mode < 0.55) {
			const end = target.center[0] > gg.bar.center[0] ? 1 : -1;
			gg.bar.move = Math.sign(target.center[0] - (gg.bar.center[0] + end * gg.bar.dimensions[0] * 0.9)) || end;
		} else if (mode < 0.85) gg.bar.move = side;
		else gg.bar.move = Math.floor(rnd() * 3) - 1;
		if (rnd() < 0.3) gg.bar.move *= rnd();   // touch control: any speed up to the top one
		if (rnd() < 0.03) gg.targetWidth = WIDTHS[Math.floor(rnd() * WIDTHS.length)];
		if (rnd() < 0.02) gg.catchOn = !gg.catchOn;
		if (rnd() < 0.008 && Balls.releaseAll(gg)) stats.releases++;
		if (rnd() < 0.003) {
			const before = gg.balls.length;
			Balls.multiball(gg.balls, newBall, 12, 20, R.splitDirections);
			gg.balls.slice(before).forEach((b) => { b.split = true; });
		}
		stats.ballSteps += gg.balls.length;
		stats.caughtSteps += gg.balls.filter((b) => b.stuck).length;
	}, stats);
	return steps;
}

test("fuzz: thousands of adversarial runs at the walls never squeeze, stick or tunnel a ball", (t) => {
	const stats = Object.assign(H.newStats(), { runs: 0, steps: 0, ballSteps: 0, caughtSteps: 0, releases: 0 });
	const t0 = Date.now();
	for (let seed = 1; seed <= RUNS; seed++) {
		try {
			const n = fuzzRun(seed, stats);
			if (n) { stats.runs++; stats.steps += n; }
		} catch (e) {
			assert.fail("seed " + seed + ": " + e.message);
		}
	}
	const ms = Date.now() - t0;
	t.diagnostic("runs " + stats.runs + ", steps " + stats.steps + ", ball steps " + stats.ballSteps + " (caught " + stats.caughtSteps + "), releases " + stats.releases + ", " + ms + " ms");
	t.diagnostic("steps where the bar ran into a ball: " + stats.pushes + ", of them at a wall: " + stats.wallPushes);
	t.diagnostic("max overlap: wall " + stats.maxWall.toExponential(2) + ", bar " + stats.maxBar.toExponential(2) + ", block " + stats.maxBlock.toExponential(2) + ", caught ball in bar " + stats.maxStuckDepth.toExponential(2));
	t.diagnostic("direction length " + stats.minSpeed + " .. " + stats.maxSpeed + ", max sweeps per step " + stats.maxIterations + " of " + P.MAX_ITERATIONS + ", longest stay near the bar " + stats.maxLow + " steps");
	assert.ok(stats.runs > RUNS * 0.9);
	assert.ok(stats.caughtSteps > 0 && stats.releases > 0, "catch was exercised");
	assert.ok(stats.maxIterations < P.MAX_ITERATIONS);
});
