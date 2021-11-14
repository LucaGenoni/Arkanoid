// A headless copy of one game step (Arkanoid.stepPlaying in gameModel.js) for the pinch tests: bar width
// animation, bar movement inside the walls, caught balls following the bar, every free ball moved by
// Sim.stepBall and caught on a bar hit. Plus the checks every step must pass (see check()).
// Not a test file of its own: test/pinch.test.js and test/pinch-fuzz.test.js use it.
"use strict";
const P = require("../lib/physics.js");
const Sim = require("../lib/sim.js");
const Balls = require("../lib/balls.js");
const R = require("../lib/rules.js");

const F = Sim.FIELD;
const SIM_STEP = F.simStep;
const STEP_SCALE = F.stepScale;
const BAR_RESIZE_SPEED = 1.2;   // gameModel.js
const CATCH_SECONDS = 3;        // gameModel.js
const W = F.walls;
// a free ball below barY + NEAR is "near the bar"; it must not stay there for more than LINGER steps (2 s)
const NEAR = 0.15;
const LINGER = 240;
const MIN_DY = Math.sin(P.MIN_ANGLE);

// opts: barX, barWidth (half width), balls: [{x, y, dx, dy}], blocks: [{cx, cy, hx, hy, hits}],
// catchOn, speed (per 60 Hz frame, default the base speed), velocityBar
function makeWorld(opts) {
	const width = opts.barWidth === undefined ? F.barHalfWidth : opts.barWidth;
	const g = {
		bar: { center: [opts.barX || 0, F.barY], dimensions: [width, F.barHalfHeight], move: 0, vx: 0 },
		targetWidth: width,
		balls: (opts.balls || []).map((b) => {
			const len = Math.sqrt(b.dx * b.dx + b.dy * b.dy);
			return { center: [b.x, b.y], direction: [b.dx / len, b.dy / len, 0], radius: F.ballRadius, trail: [], stuck: null, guard: P.newGuard() };
		}),
		blocks: (opts.blocks || []).map((b) => Object.assign({ hits: 1 }, b)),
		catchOn: !!opts.catchOn,
		catchTime: null,
		speed: opts.speed || F.velocityBall,
		velocityBar: opts.velocityBar || F.velocityBar,
		mods: { clear() {} }, powerup: [],
		events: [], steps: 0, lost: [],
	};
	g.ball = g.balls[0];
	g.bar.center[0] = R.clampBar(g.bar.center[0], width);
	return g;
}

// the capsule of the bar as lib/physics.js sees it
function barShape(g) {
	const bar = g.bar;
	return { cx: bar.center[0], cy: bar.center[1], a: Math.max(bar.dimensions[0] - bar.dimensions[1], 0.001), R: bar.dimensions[1], vx: bar.vx };
}

// one simulation step, in the order of Arkanoid.stepPlaying
function step(g) {
	const bar = g.bar, prev = bar.center[0];
	// stepBarWidth + applyBarWidth
	const w = R.nextBarWidth(bar.dimensions[0], g.targetWidth, BAR_RESIZE_SPEED * SIM_STEP);
	if (w !== bar.dimensions[0]) { bar.dimensions[0] = w; bar.center[0] = R.clampBar(bar.center[0], w); }
	if (bar.move !== 0) bar.center[0] = R.moveBar(bar.center[0], bar.move * g.velocityBar * STEP_SCALE, bar.dimensions[0]);
	bar.vx = (bar.center[0] - prev) / SIM_STEP;
	Balls.stepCatch(g, bar, SIM_STEP, W);
	const out = [];
	for (let k = g.balls.length - 1; k >= 0; k--) {
		const ball = g.balls[k];
		if (ball.stuck) continue;
		const dir = R.unitDirection(ball.direction);
		const body = { x: ball.center[0], y: ball.center[1], dx: dir[0], dy: dir[1], r: ball.radius, speed: g.speed * 60 };
		const world = { walls: W, blocks: g.blocks, bar: barShape(g) };
		const before = { x: body.x, y: body.y };
		const sh = barShape(g);
		const clear = depth(body.x, body.y, sh.cx, sh.cy, sh.a, 0, sh.R + body.r) === 0;
		const s = Sim.stepBall(body, world, g.speed * STEP_SCALE, ball.guard, SIM_STEP);
		ball.center[0] = body.x; ball.center[1] = body.y;
		ball.direction = [body.dx, body.dy, 0];
		if (s.events.length) ball.split = false;
		s.hits.forEach((h) => {
			const b = g.blocks[h.index];
			b.hits = h.result.hits;
			if (h.result.broken) g.blocks.splice(h.index, 1);
		});
		if (s.events.some((e) => e.type === "bar")) Balls.tryCatch(g, ball, bar, g.catchOn, CATCH_SECONDS);
		out.push({ ball, events: s.events, before, clear });
	}
	g.lost = g.lost.concat(Balls.removeLost(g.balls, (b) => b.center[1] < -1 - b.radius * 3));
	g.steps++;
	return out;
}

// overlap depth of the ball centre with a rounded rectangle (0 when apart)
function depth(x, y, cx, cy, hx, hy, R) {
	const p = P.penetration(x, y, cx, cy, hx, hy, R);
	return p ? p.depth : 0;
}

// Checks one step; stats collects the worst values. Throws with a description on a violation.
// tol: how deep a ball may overlap anything (field units)
function check(g, out, stats, tol) {
	tol = tol === undefined ? 1e-6 : tol;
	const sh = barShape(g);
	const fail = (what, ball) => {
		throw new Error(what + " at step " + g.steps + ": ball " + JSON.stringify(ball.center) + " dir " + JSON.stringify(ball.direction.slice(0, 2)) +
			" bar " + JSON.stringify([sh.cx, sh.cy, g.bar.dimensions[0]]) + " stuck " + !!ball.stuck);
	};
	g.balls.forEach((ball) => {
		const x = ball.center[0], y = ball.center[1], r = ball.radius;
		const [dx, dy] = ball.direction;
		if (![x, y, dx, dy].every(Number.isFinite)) fail("not finite", ball);
		const len = Math.sqrt(dx * dx + dy * dy);
		stats.minSpeed = Math.min(stats.minSpeed, len);
		stats.maxSpeed = Math.max(stats.maxSpeed, len);
		if (Math.abs(len - 1) > 1e-9) fail("speed " + len, ball);
		if (ball.stuck) {
			ball.low = 0;
			// on top of the bar, inside the field
			if (y < sh.cy) fail("caught below the bar centre", ball);
			if (x < W.left + r - tol || x > W.right - r + tol) fail("caught outside the field", ball);
			const d = depth(x, y, sh.cx, sh.cy, sh.a, 0, sh.R + r);
			stats.maxStuckDepth = Math.max(stats.maxStuckDepth, d);
			if (d > tol) fail("caught inside the bar by " + d, ball);
			return;
		}
		// a free ball does not linger near the bar: it rises again (or falls out) within LINGER steps.
		// Below the bar line it can only fall out, however flat it goes
		if (y < F.barY + NEAR && y >= F.barY) {
			ball.low = (ball.low || 0) + 1;
			stats.maxLow = Math.max(stats.maxLow, ball.low);
			if (ball.low > LINGER && !ball.split) fail("lingered " + ball.low + " steps near the bar", ball);
		} else {
			if (ball.low && dy > 0) ball.rose = true;
			ball.low = 0;
		}
		// never flatter than the 15 degree minimum (a multiball clone, split at +-20 degrees, until its first hit)
		if (Math.abs(dy) < MIN_DY - 1e-12 && !ball.split) fail("flat direction", ball);
		const pen = Math.max(W.left + r - x, x - (W.right - r), y - (W.top - r), 0);
		const pb = depth(x, y, sh.cx, sh.cy, sh.a, 0, sh.R + r);
		let pk = 0;
		g.blocks.forEach((b) => { pk = Math.max(pk, depth(x, y, b.cx, b.cy, b.hx, b.hy, r)); });
		stats.maxWall = Math.max(stats.maxWall, pen);
		stats.maxBar = Math.max(stats.maxBar, pb);
		stats.maxBlock = Math.max(stats.maxBlock, pk);
		if (pen > tol) fail("inside a wall by " + pen, ball);
		if (pb > tol) fail("inside the bar by " + pb, ball);
		if (pk > tol) fail("inside a block by " + pk, ball);
	});
	out.forEach((o) => {
		if (!o.clear) stats.pushes = (stats.pushes || 0) + 1;
		if (o.ball.center[0] - o.ball.radius < W.left + 0.01 || o.ball.center[0] + o.ball.radius > W.right - 0.01) {
			if (!o.clear) stats.wallPushes = (stats.wallPushes || 0) + 1;
		}
		const n = o.events.iterations;
		stats.maxIterations = Math.max(stats.maxIterations, n);
		if (o.events.leftover > 1e-9) throw new Error("iteration cap hit at step " + g.steps + " (" + n + " iterations)");
		// a step without any contact is a straight segment: no point of it may be inside anything (tunnelling)
		const ball = o.ball;
		if (o.events.length === 0 && !ball.stuck && o.clear) {
			for (let k = 1; k < 8; k++) {
				const x = o.before.x + (ball.center[0] - o.before.x) * k / 8, y = o.before.y + (ball.center[1] - o.before.y) * k / 8;
				let d = depth(x, y, sh.cx, sh.cy, sh.a, 0, sh.R + ball.radius);
				g.blocks.forEach((b) => { d = Math.max(d, depth(x, y, b.cx, b.cy, b.hx, b.hy, ball.radius)); });
				if (d > tol) throw new Error("tunnelled by " + d + " at step " + g.steps);
			}
		}
	});
}

function newStats() {
	return { minSpeed: Infinity, maxSpeed: 0, maxWall: 0, maxBar: 0, maxBlock: 0, maxStuckDepth: 0, maxIterations: 0, maxLow: 0 };
}

// runs n steps, calling control(g, i) before each one and checking after it; returns the stats
function run(g, n, control, stats, tol) {
	stats = stats || newStats();
	for (let i = 0; i < n; i++) {
		if (control) control(g, i);
		const out = step(g);
		check(g, out, stats, tol);
	}
	return stats;
}

module.exports = { NEAR, LINGER, F, W, SIM_STEP, STEP_SCALE, CATCH_SECONDS, makeWorld, step, check, run, newStats, barShape, depth };
