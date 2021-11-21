// Run with: node --test test/
// The autopilot (lib/autopilot.js): honest inputs, no life lost in hard settings (fast ball and short bar,
// several balls, simultaneous arrivals, the ball near a wall), the same decisions for the same game.
// Whole levels: test/autopilot-levels.test.js and test/autopilot-campaign*.test.js.
const test = require("node:test");
const assert = require("node:assert");
const A = require("../lib/autopilot.js");
const Balls = require("../lib/balls.js");
const L = require("../lib/levels.js");
const H = require("./autoplay.js");
const W = require("./pinchworld.js");

const F = H.F;
const BAR_STEP = F.velocityBar * F.stepScale;

test("the switch exists only with ?autopilot in the address", () => {
	assert.ok(A.enabledFromSearch("?autopilot"));
	assert.ok(A.enabledFromSearch("?seed=abc&autopilot"));
	assert.ok(A.enabledFromSearch("?autopilot=1&seed=abc"));
	assert.ok(!A.enabledFromSearch(""));
	assert.ok(!A.enabledFromSearch("?seed=autopilot"));
	assert.ok(!A.enabledFromSearch("?autopilots"));
	assert.ok(!A.enabledFromSearch(undefined));
});

test("the bar law is the touch follow law: at most one full step, exact on the last one", () => {
	assert.strictEqual(A.control(0.5, 0, BAR_STEP), 1);
	assert.strictEqual(A.control(-0.5, 0, BAR_STEP), -1);
	assert.strictEqual(A.control(0.0001, 0, BAR_STEP), 0);
	const m = A.control(0.01, 0, BAR_STEP);
	assert.ok(Math.abs(m * BAR_STEP - 0.01) < 1e-15);
});

test("fast ball and short bar together: no life lost, never faster than a human", () => {
	[0, 3].forEach((i) => {
		const r = H.play(L.LEVELS[i], { speedMul: 1.44, barWidth: 0.15, limit: 600 });
		assert.ok(r.cleared, L.LEVELS[i].name);
		assert.strictEqual(r.livesLost, 0, L.LEVELS[i].name);
		assert.ok(r.worstMove <= 1 && r.worstAim <= 1);
		assert.ok(r.worstDelta <= BAR_STEP + 1e-12);
		assert.ok(r.worstDelta > BAR_STEP * 0.99, "the bar does use its top speed");
	});
});

test("multiball 3 and 5: balls may be lost, a life never", () => {
	[3, 5].forEach((n) => {
		[1, 6].forEach((i) => {
			const r = H.play(L.LEVELS[i], { balls: n, limit: 600 });
			assert.ok(r.cleared, L.LEVELS[i].name + " with " + n);
			assert.strictEqual(r.livesLost, 0, L.LEVELS[i].name + " with " + n);
		});
	});
});

// two balls coming down at the same time; bar at barX. Returns the game after `steps` steps.
function twoBalls(a, b, barX, steps) {
	const g = H.makeGame(L.LEVELS[0], {});
	g.state = "Playing";
	g.bar.center[0] = barX;
	g.balls = [a, b].map((p) => { const len = Math.hypot(p.dx, p.dy); return H.makeBall(p.x, p.y, [p.dx / len, p.dy / len]); });
	g.ball = g.balls[0];
	const pilot = A.create();
	for (let i = 0; i < steps; i++) H.step(g, pilot);
	return g;
}

test("simultaneous arrivals: both saved when one bar position holds them, otherwise one and no life lost", () => {
	// side by side, same time: one bar position touches both
	let g = twoBalls({ x: -0.25, y: -0.2, dx: -0.15, dy: -1 }, { x: 0.05, y: -0.2, dx: -0.15, dy: -1 }, 0.4, 160);
	assert.strictEqual(g.livesLost, 0);
	assert.strictEqual(g.ballsLost, 0, "both saved");
	// one after the other, at the two ends of the field: there is time for both
	g = twoBalls({ x: -0.7, y: -0.55, dx: -0.1, dy: -1 }, { x: 0.7, y: 0.4, dx: 0.1, dy: -1 }, 0, 260);
	assert.strictEqual(g.livesLost, 0);
	assert.strictEqual(g.ballsLost, 0, "both saved");
	// at the two ends at the same time: only one can be saved, and it is
	g = twoBalls({ x: -0.75, y: -0.3, dx: -0.1, dy: -1 }, { x: 0.75, y: -0.3, dx: 0.1, dy: -1 }, 0, 200);
	assert.strictEqual(g.livesLost, 0);
	assert.strictEqual(g.balls.length, 1);
});

// a pinch world (test/pinchworld.js) seen as the game: what Autopilot.snapshotOf reads
function pinchHolder(g) {
	return {
		state: "Playing",
		block: g.blocks.map((b) => ({ center: [b.cx, b.cy], dimensions: [b.hx, b.hy], hits: b.hits })),
		balls: g.balls, bar: g.bar, barTargetWidth: g.targetWidth,
		velocityBar: g.velocityBar, velocityBall: g.speed, breaks: 0,
		ballAngle: 90, catchTime: g.catchTime, powerup: [], powerUpVelocity: 0,
	};
}

test("near the walls: the autopilot drives the bar of the pinch world, saves the ball and nothing overlaps", () => {
	let cases = 0, saved = 0;
	[1, -1].forEach((side) => {
		[F.velocityBall, F.velocityBall * 1.8].forEach((speed) => {
			[0.08, 0.2, 0.5].forEach((width) => {
				[-90, -75, -105, -60].forEach((deg) => {
					[false, true].forEach((catchOn) => {
						const d = side > 0 ? deg : -180 - deg;
						const a = d * Math.PI / 180;
						const g = W.makeWorld({ barX: -side * 0.3, barWidth: width, speed, catchOn,
							balls: [{ x: side * (W.W.right - F.ballRadius - 0.01), y: 0.4, dx: Math.cos(a), dy: Math.sin(a) }] });
						const pilot = A.create();
						const ball = g.balls[0];
						let rose = false, low = false;
						W.run(g, 420, (gg) => {
							const out = pilot.drive(A.snapshotOf(pinchHolder(gg), { walls: W.W, simStep: W.SIM_STEP, stepScale: W.STEP_SCALE }));
							assert.ok(Math.abs(out.move) <= 1);
							gg.bar.move = out.move;
							if (out.release) Balls.releaseAll(gg);
							if (ball.center[1] < F.barY + 0.1) low = true;
							if (low && (ball.stuck || ball.direction[1] > 0)) rose = true;
						});
						cases++;
						if (rose && g.lost.length === 0) saved++;
					});
				});
			});
		});
	});
	assert.strictEqual(saved, cases, saved + " of " + cases + " saved");
});

test("determinism: the same game gives the same inputs, step by step", () => {
	const run = () => {
		const inputs = [];
		const g = H.makeGame(L.LEVELS[2], { balls: 3 });
		const pilot = A.create();
		for (let i = 0; i < 6000 && H.breakable(g) > 0; i++) {
			const d = H.step(g, pilot);
			inputs.push(d.move, d.aim, d.launch ? 1 : 0, d.release ? 1 : 0, g.bar.center[0]);
		}
		return inputs;
	};
	const a = run(), b = run();
	assert.strictEqual(a.length, b.length);
	assert.deepStrictEqual(a, b);
	// a plan depends only on the snapshot (and the memory of the previous plan)
	const g = H.makeGame(L.LEVELS[4], {});
	const pilot = A.create();
	for (let i = 0; i < 400; i++) H.step(g, pilot);
	const snap = H.snapshot(g);
	assert.deepStrictEqual(A.create().plan(snap), A.create().plan(snap));
});
