// A headless game for the autopilot tests: the steps of Arkanoid.stepStarting and Arkanoid.stepPlaying
// (gameModel.js) on a holder shaped like the game, so Autopilot.snapshotOf reads it as it reads the game.
// The autopilot drives it only through bar.move, arrow.move, the launch and the release, and every step
// is checked against the limits of a human player.
// Not a test file of its own: test/autopilot*.test.js use it.
"use strict";
const P = require("../lib/physics.js");
const Sim = require("../lib/sim.js");
const Balls = require("../lib/balls.js");
const R = require("../lib/rules.js");
const A = require("../lib/autopilot.js");

const F = Sim.FIELD;
const SIM_STEP = F.simStep, STEP_SCALE = F.stepScale;
const CATCH_SECONDS = 3;        // gameModel.js
const BAR_RESIZE_SPEED = 1.2;   // gameModel.js

function makeBall(x, y, dir) {
	return { center: [x, y], direction: [dir[0], dir[1], 0], radius: F.ballRadius, trail: [], stuck: null };
}

// opts: angle (first aim, degrees), barWidth (half width), speedMul (ball speed, like Fast/Slow),
// balls (3 or 5: every launch sends that many balls, the others at +-20 and +-40 degrees), catchOn, blocks (instead of
// the level's), limit (simulated seconds)
function makeGame(level, opts) {
	opts = opts || {};
	const width = opts.barWidth || F.barHalfWidth;
	const g = {
		state: "Starting",
		bar: { center: [0, F.barY], dimensions: [width, F.barHalfHeight], move: 0, vx: 0 },
		arrow: { move: 0 },
		barTargetWidth: width,
		block: (opts.blocks || Sim.worldBlocks(level)).map((b) => ({ center: [b.cx, b.cy], dimensions: [b.hx, b.hy], hits: b.hits })),
		velocityBar: F.velocityBar, velocityBall: F.velocityBall * (opts.speedMul || 1),
		breaks: 0, ballAngle: opts.angle === undefined ? 75 : opts.angle,
		catchTime: null, powerup: [], powerUpVelocity: 0.005,
		mods: { clear() {} },
		catchOn: !!opts.catchOn, extra: opts.balls === 5 ? [-40, -20, 20, 40] : opts.balls === 3 ? [-20, 20] : [],
		steps: 0, livesLost: 0, ballsLost: 0, launches: 0, releases: 0, catches: 0, worstMove: 0, worstDelta: 0, worstAim: 0,
	};
	g.ball = makeBall(0, F.barY + F.barHalfHeight + F.ballRadius, R.launchDirection(g.ballAngle));
	g.balls = [g.ball];
	return g;
}

function snapshot(g) {
	return A.snapshotOf(g, { walls: F.walls, simStep: SIM_STEP, stepScale: STEP_SCALE });
}

function breakable(g) { return R.breakableCount(g.block); }

function honest(g, d) {
	if (!(Math.abs(d.move) <= 1) || !(Math.abs(d.aim) <= 1)) throw new Error("input out of range at step " + g.steps + ": " + JSON.stringify(d));
	g.worstMove = Math.max(g.worstMove, Math.abs(d.move));
	g.worstAim = Math.max(g.worstAim, Math.abs(d.aim));
}

function moveBar(g) {
	const bar = g.bar, before = bar.center[0];
	if (bar.move !== 0) bar.center[0] = R.moveBar(bar.center[0], bar.move * g.velocityBar * STEP_SCALE, bar.dimensions[0]);
	const delta = Math.abs(bar.center[0] - before);
	g.worstDelta = Math.max(g.worstDelta, delta);
	if (delta > g.velocityBar * STEP_SCALE + 1e-12) throw new Error("bar faster than a human at step " + g.steps + ": " + delta);
}

function stepBarWidth(g) {
	const bar = g.bar, w = bar.dimensions[0];
	if (g.barTargetWidth === w) return;
	bar.dimensions[0] = R.nextBarWidth(w, g.barTargetWidth, BAR_RESIZE_SPEED * SIM_STEP);
	bar.center[0] = R.clampBar(bar.center[0], bar.dimensions[0]);
}

function serve(g) {
	g.state = "Starting";
	g.breaks = 0;
	g.catchTime = null;
	g.bar.center = [0, F.barY];
	g.ball = makeBall(0, F.barY + F.barHalfHeight + F.ballRadius, R.launchDirection(g.ballAngle));
	g.balls = [g.ball];
}

// Arkanoid.stepStarting
function stepStarting(g, d) {
	stepBarWidth(g);
	g.bar.move = d.move; g.arrow.move = d.aim;
	moveBar(g);
	g.ball.center[0] = g.bar.center[0];
	if (g.arrow.move !== 0) {
		const t = g.ballAngle + g.arrow.move * STEP_SCALE;
		if (20 < t && t < 160) g.ballAngle = t;
		g.ball.direction = R.launchDirection(g.ballAngle).concat(0);
	}
	if (d.launch) {
		g.state = "Playing";
		g.launches++;
		g.extra.forEach((deg) => g.balls.push(makeBall(g.ball.center[0], g.ball.center[1], R.launchDirection(g.ballAngle + deg))));
	}
}

// Arkanoid.stepBall
function stepBall(g, ball) {
	const bar = g.bar, speed = g.velocityBall * R.speedFactor(g.breaks);
	const dir = R.unitDirection(ball.direction);
	const body = { x: ball.center[0], y: ball.center[1], dx: dir[0], dy: dir[1], r: ball.radius, speed: speed * 60 };
	const world = {
		walls: F.walls,
		blocks: g.block.map((b) => ({ cx: b.center[0], cy: b.center[1], hx: b.dimensions[0], hy: b.dimensions[1], hits: b.hits })),
		bar: { cx: bar.center[0], cy: bar.center[1], a: Math.max(bar.dimensions[0] - bar.dimensions[1], 0.001), R: bar.dimensions[1], vx: bar.vx },
	};
	if (!ball.guard) ball.guard = P.newGuard();
	const step = Sim.stepBall(body, world, speed * STEP_SCALE, ball.guard, SIM_STEP);
	ball.center[0] = body.x; ball.center[1] = body.y;
	ball.direction = [body.dx, body.dy, 0];
	if (step.events.some((e) => e.type === "bar")) {
		if (Balls.tryCatch(g, ball, g.bar, g.catchOn, CATCH_SECONDS)) g.catches++;
	}
	step.hits.forEach((h) => {
		const b = g.block[h.index];
		b.hits = h.result.hits;
		if (h.result.broken) { g.block.splice(h.index, 1); g.breaks++; }
	});
}

// Arkanoid.stepPlaying
function stepPlaying(g, d) {
	const prev = g.bar.center[0];
	stepBarWidth(g);
	g.bar.move = d.move;
	if (d.release && Balls.releaseAll(g)) g.releases++;
	moveBar(g);
	g.bar.vx = (g.bar.center[0] - prev) / SIM_STEP;
	Balls.stepCatch(g, g.bar, SIM_STEP, F.walls);
	for (let k = g.balls.length - 1; k >= 0; k--) {
		if (g.balls[k].stuck) continue;
		stepBall(g, g.balls[k]);
		if (breakable(g) === 0) return;
	}
	const lost = Balls.removeLost(g.balls, (b) => b.center[1] < -1 - b.radius * 3);
	g.ballsLost += lost.length;
	if (Balls.lifeLost(g.balls)) { g.livesLost++; serve(g); return; }
	if (g.balls.indexOf(g.ball) < 0) g.ball = g.balls[0];
}

// one step with the autopilot (or control(g) when given) choosing the inputs
function step(g, pilot, control) {
	g.steps++;
	const d = control ? control(g) : pilot.drive(snapshot(g));
	honest(g, d);
	if (g.state === "Starting") stepStarting(g, d);
	else stepPlaying(g, d);
	return d;
}

// plays a level with the autopilot; returns { cleared, time, livesLost, ballsLost, ... }
function play(level, opts) {
	opts = opts || {};
	const g = makeGame(level, opts);
	const pilot = A.create();
	const maxSteps = Math.round((opts.limit || 1200) / SIM_STEP);
	while (breakable(g) > 0 && g.steps < maxSteps) {
		step(g, pilot);
		if (opts.onStep) opts.onStep(g);
	}
	return { cleared: breakable(g) === 0, time: g.steps * SIM_STEP, steps: g.steps, livesLost: g.livesLost, ballsLost: g.ballsLost,
		launches: g.launches, catches: g.catches, releases: g.releases, worstMove: g.worstMove, worstDelta: g.worstDelta, worstAim: g.worstAim, game: g };
}

// plays generated campaign levels (the attempts the live filter chooses, as baked in lib/campaign-table.js)
function clears(levels) {
	const E = require("../lib/endless.js"), L = require("../lib/levels.js"), T = require("../lib/campaign-table.js");
	return levels.map((n) => {
		const r = play(E.campaignLevel(E.CAMPAIGN_SEED, n, L.LEVELS.length, T.attempt(n)), { limit: 900 });
		return { n, cleared: r.cleared, livesLost: r.livesLost, time: r.time, left: breakable(r.game) };
	});
}

module.exports = { F, SIM_STEP, STEP_SCALE, makeGame, makeBall, snapshot, step, play, breakable, clears };
