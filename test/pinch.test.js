// Run with: node --test test/
// The ball between the bar and a wall (or a block): it never gets stuck, squeezed or through anything.
// Every scenario plays real game steps (test/pinchworld.js, the order of Arkanoid.stepPlaying) and checks
// after every step: no overlap with walls, bar or blocks, unit direction, no NaN, iteration cap never hit,
// caught balls on top of the bar and inside the field.
const test = require("node:test");
const assert = require("node:assert");
const P = require("../lib/physics.js");
const Balls = require("../lib/balls.js");
const H = require("./pinchworld.js");

const { F, W } = H;
const r = F.ballRadius, h = F.barHalfHeight;
const MAX_SPEED = F.velocityBall * 1.8 * 1.4;   // fastest ball: Fast power-ups at the cap, top speed progression
const SPEEDS = [F.velocityBall * 0.5, F.velocityBall, MAX_SPEED];
const dir = (deg) => [Math.cos(deg * Math.PI / 180), Math.sin(deg * Math.PI / 180)];
// a direction the game can give a ball: never flatter than the 15 degree minimum
const playable = (deg) => Math.abs(Math.sin(deg * Math.PI / 180)) >= Math.sin(P.MIN_ANGLE) - 1e-12;
const ball = (x, y, deg) => { const d = dir(deg); return { x, y, dx: d[0], dy: d[1] }; };

// true when the ball got clear: back up from near the bar (or never came down), or out through the bottom
function escaped(g, b) {
	return g.balls.indexOf(b) < 0 || b.rose || (!b.low && b.center[1] > F.barY + H.NEAR);
}

// plays until every ball escaped (or n steps), mirrored on both sides; returns how many escaped
function play(opts, n, control) {
	const g = H.makeWorld(opts);
	const balls = g.balls.slice();
	H.run(g, n, control);
	return { g, escaped: balls.filter((b) => escaped(g, b)).length, total: balls.length };
}

// the same scenario on the right and on the left wall
function bothSides(make) {
	[1, -1].forEach((side) => make(side));
}

test("a: ball coming down at a wall corner while the bar slides into the wall at top speed", () => {
	let cases = 0, up = 0;
	bothSides((side) => {
		SPEEDS.forEach((speed) => {
			[0.08, 0.2, 0.5].forEach((width) => {
				for (let off = 0; off <= 0.1; off += 0.01) {
					[-90, -80, -100, -60, -120].forEach((deg) => {
						const d = side > 0 ? deg : -180 - deg;
						for (let lead = 0; lead < 6; lead++) {
							const x = side * (W.right - r - off);
							const res = play({ barX: side * (1 - width - 0.03 * lead), barWidth: width, speed,
								balls: [ball(x, F.barY + h + r + 0.02 + 0.01 * lead, d)] }, 240, (g) => { g.bar.move = side; });
							cases++;
							up += res.escaped;
							assert.strictEqual(res.escaped, 1, "side " + side + " off " + off + " deg " + d + " lead " + lead + " speed " + speed + " width " + width);
						}
					});
				}
			});
		});
	});
	assert.strictEqual(up, cases);
});

test("b: ball moving almost vertically along a wall while the bar moves under it and into the wall", () => {
	bothSides((side) => {
		SPEEDS.forEach((speed) => {
			[89.9, 90, 90.1, 88, 92, -89.9, -90, -90.1, -88, -92].forEach((deg) => {
				[0, 0.002, 0.01, 0.03].forEach((off) => {
					const x = side * (W.right - r - off);
					const res = play({ barX: side * 0.5, barWidth: 0.2, speed, balls: [ball(x, F.barY + 0.3, deg)] }, 360,
						(g, i) => { g.bar.move = i % 50 < 40 ? side : -side; });
					assert.strictEqual(res.escaped, 1, "side " + side + " deg " + deg + " off " + off);
				});
			});
		});
	});
});

test("c: the bar widens (Wide power-up animation) while the ball sits between its end and the wall", () => {
	bothSides((side) => {
		SPEEDS.forEach((speed) => {
			[0.3, 0.5].forEach((target) => {
				for (let gap = 0; gap <= 0.06; gap += 0.005) {
					[-90, -60, -120, 90, 30, 150, -15, -165].forEach((deg) => {
						[F.barY, F.barY + h, F.barY + h + r, F.barY - h * 0.5].forEach((y) => {
							// bar end gap + a ball diameter away from the wall, ball in between
							const width = 0.2;
							const barX = side * (W.right - 2 * r - gap - width);
							const x = side * (W.right - r - gap * 0.5);
							const g = H.makeWorld({ barX, barWidth: width, speed, balls: [ball(x, y, deg)] });
							const sh = H.barShape(g);
							if (H.depth(x, y, sh.cx, sh.cy, sh.a, 0, sh.R + r) > 0) return;
							g.targetWidth = target;
							const b = g.balls[0];
							H.run(g, 240, (gg, i) => { gg.bar.move = i % 2 ? side : 0; });
							assert.ok(escaped(g, b), "gap " + gap + " deg " + deg + " y " + y + " target " + target);
						});
					});
				}
			});
		});
	});
});

test("c: a widening bar lifts a ball pinched against the wall over its rounded end", () => {
	// the ball rests just above the bar line, next to the wall; the bar end reaches it while widening
	const g = H.makeWorld({ barX: 0.55, barWidth: 0.2, balls: [ball(W.right - r, F.barY + 0.06, -90)], speed: F.velocityBall * 0.5 });
	g.targetWidth = 0.5;
	const b = g.balls[0];
	let lifted = false;
	H.run(g, 120, (gg) => { gg.bar.move = 1; if (b.center[1] > F.barY + h) lifted = true; });
	assert.ok(lifted, "rode over the end");
	assert.ok(escaped(g, b));
	assert.strictEqual(g.lost.length, 0);
});

test("d: a caught ball stays inside the field when the bar is pushed under the wall, and leaves cleanly", () => {
	bothSides((side) => {
		[0.08, 0.2, 0.5].forEach((width) => {
			[0, 0.5, 0.95, 1].forEach((share) => {
				[-1, 1].forEach((grow) => {
					const g = H.makeWorld({ barX: 0, barWidth: width, catchOn: true, balls: [] });
					// a ball caught at `share` of the half width towards the wall, the way tryCatch stores it
					const bb = { center: [side * width * share, F.barY + h + r + 0.004], direction: [side * 0.5, Math.sqrt(0.75), 0], radius: r, trail: [], stuck: null, guard: P.newGuard() };
					g.balls.push(bb); g.ball = bb;
					assert.ok(Balls.tryCatch(g, bb, g.bar, true, H.CATCH_SECONDS));
					g.targetWidth = grow > 0 ? Math.min(width * 2, 0.5) : Math.max(width * 0.75, 0.08);
					// pushed against the wall for 2 s: the stuck ball never leaves the field nor sinks into the bar
					H.run(g, 240, (gg) => { gg.bar.move = side; });
					assert.ok(bb.stuck, "still caught");
					assert.ok(Math.abs(bb.center[0]) <= W.right - r + 1e-12, "inside the field: " + bb.center[0]);
					Balls.releaseAll(g);
					H.run(g, 240, (gg) => { gg.bar.move = side; });
					assert.ok(escaped(g, bb), "left the bar: " + JSON.stringify(bb.center));
					assert.strictEqual(g.lost.length, 0);
				});
			});
		});
	});
});

test("d: the shared catch timer releases a ball held at the wall, with the bar still pushing", () => {
	const g = H.makeWorld({ barX: 0.7, barWidth: 0.25, catchOn: true, balls: [ball(0.93, F.barY + 0.2, -75)] });
	const b = g.balls[0];
	let caught = false;
	H.run(g, 120 * 5, (gg) => { gg.bar.move = 1; if (b.stuck) caught = true; if (gg.steps === 30) gg.catchOn = false; });
	assert.ok(caught, "the ball was caught");
	assert.ok(!b.stuck && escaped(g, b));
});

test("e: ball touching the rounded bar end and the wall in the same step leaves the wedge", () => {
	bothSides((side) => {
		[0.08, 0.2, 0.5].forEach((width) => {
			const barX = side * (1 - width);
			const capX = barX + side * (width - h);
			const Rb = h + r;
			// on the wall, on the cap surface: the contact point of the wedge
			const x = side * (W.right - r);
			const ex = Math.abs(x - capX);
			const y = F.barY + Math.sqrt(Rb * Rb - ex * ex) + 1e-9;
			// every direction the game can give a ball (never flatter than the 15 degree minimum)
			for (let deg = -165; deg <= 165; deg += 5) {
				if (Math.abs(deg) < 15) continue;
				SPEEDS.forEach((speed) => {
					const res = play({ barX, barWidth: width, speed, balls: [ball(x, y, deg)] }, 240, (g) => { g.bar.move = side; });
					assert.strictEqual(res.escaped, 1, "width " + width + " deg " + deg);
				});
			}
		});
	});
});

test("e: the old wedge loop (bar bounce into the wall, wall back into the bar) ends in one step", () => {
	// regression: the fuzz found this one; the step spent its 8 sweeps bouncing in place
	const b = { x: 0.961752326338826, y: -0.9326782687995885, dx: -0.9659258262890683, dy: -0.25881904510252074, r, speed: 1.93 };
	const bar = { cx: 0.7603069543838503, cy: F.barY, a: 0.17, R: 0.03, vx: 3 };
	const ev = P.moveBall(b, 0.01611848473548889, { walls: W, blocks: [], bar });
	assert.strictEqual(ev.leftover, 0, "travelled the whole step");
	assert.ok(ev.iterations < P.MAX_ITERATIONS);
	assert.ok(b.dy > 0 && b.dx <= 0, "up and away from the wall: " + [b.dx, b.dy]);
	assert.ok(b.x <= W.right - r);
});

test("e: a ball coming down exactly on the cap/top boundary bounces up like on the bar top", () => {
	[-1, 1].forEach((end) => {
		[0, 1e-12, -1e-12, 1e-6, -1e-6].forEach((eps) => {
			SPEEDS.forEach((speed) => {
				const bar = { cx: 0, cy: F.barY, a: 0.17, R: h, vx: 0 };
				const b = { x: end * (0.17 + eps), y: F.barY + h + r + speed * 0.3, dx: 0, dy: -1, r, speed: speed * 60 };
				const ev = P.moveBall(b, speed * H.STEP_SCALE, { walls: W, blocks: [], bar });
				assert.deepStrictEqual(ev.map((e) => e.type), ["bar"]);
				assert.ok(b.dy > 0 && Math.sign(b.dx) === end, "leaves upwards, out towards its end");
				assert.ok(P.penetration(b.x, b.y, 0, F.barY, 0.17, 0, h + r) === null);
			});
		});
	});
});

test("f: shallow angles near the 15 degree minimum, along the bar and along a wall", () => {
	const m = P.MIN_ANGLE * 180 / Math.PI;
	bothSides((side) => {
		SPEEDS.forEach((speed) => {
			// grazing the bar top, going towards the wall while the bar chases it
			[-m, -m - 0.01, -m - 0.5, m, m + 0.01, m + 0.5].forEach((deg) => {
				const d = side > 0 ? deg : 180 - deg;
				[0.002, 0.01, 0.03].forEach((above) => {
					const res = play({ barX: 0, barWidth: 0.3, speed, balls: [ball(side * 0.1, F.barY + h + r + above, d)] }, 360,
						(g) => { g.bar.move = side; });
					assert.strictEqual(res.escaped, 1, "grazing bar, deg " + d + " above " + above);
				});
			});
			// almost parallel to a wall (15 degrees from it), bar pushing into that wall
			[90 - m, 90 + m, -90 + m, -90 - m].forEach((deg) => {
				const res = play({ barX: side * 0.6, barWidth: 0.2, speed, balls: [ball(side * (W.right - r - 0.001), F.barY + 0.2, deg)] }, 360,
					(g) => { g.bar.move = side; });
				assert.strictEqual(res.escaped, 1, "along wall, deg " + deg);
			});
		});
	});
});

test("g: ball in a one-cell pocket between a steel block, the wall and the bar", () => {
	const cellW = 2 / 13 * 0.95, cellH = cellW / 2;
	bothSides((side) => {
		SPEEDS.forEach((speed) => {
			[2.2, 3, 4].forEach((diameters) => {
				// a steel block one cell away from the wall, its bottom `diameters` ball diameters above the bar top
				const bottom = F.barY + h + diameters * 2 * r;
				const block = { cx: side * (W.right - cellW * 1.5), cy: bottom + cellH / 2, hx: cellW / 2 - 0.008, hy: cellH / 2 - 0.008, hits: Infinity };
				// and a steel block above the pocket, closing it at the top: the ball gets out only past the bar
				const lid = { cx: side * (W.right - cellW * 0.5), cy: bottom + cellH * 2.5, hx: cellW / 2 - 0.008, hy: cellH / 2 - 0.008, hits: Infinity };
				for (let deg = -170; deg <= 170; deg += 20) {
					if (!playable(deg)) continue;
					const g = H.makeWorld({ barX: side * 0.6, barWidth: 0.2, speed, blocks: [block, lid],
						balls: [ball(side * (W.right - r - 0.03), bottom + cellH * 0.5, deg)] });
					H.run(g, 600, (gg, i) => {
						// the bar dances under the pocket, into the wall and back
						gg.bar.move = (i % 70) < 45 ? side : -side;
						if (i % 90 === 0) gg.targetWidth = gg.targetWidth === 0.2 ? 0.5 : 0.2;
					});
					assert.strictEqual(g.blocks.length, 2, "steel never breaks");
				}
			});
		});
	});
});

test("g: ball in a one-cell vertical channel between two steel blocks, the bar below", () => {
	const cellW = 2 / 13 * 0.95, cellH = cellW / 2, gap = 0.008;
	SPEEDS.forEach((speed) => {
		[-0.5, 0, 0.5].forEach((cx) => {
			const y0 = F.barY + 0.35;
			const blocks = [
				{ cx: cx - cellW, cy: y0, hx: cellW / 2 - gap, hy: cellH / 2 - gap, hits: Infinity },
				{ cx: cx + cellW, cy: y0, hx: cellW / 2 - gap, hy: cellH / 2 - gap, hits: Infinity },
				{ cx, cy: y0 + cellH, hx: cellW / 2 - gap, hy: cellH / 2 - gap, hits: Infinity },
			];
			for (let deg = -170; deg <= 170; deg += 10) {
				if (!playable(deg)) continue;
				const g = H.makeWorld({ barX: cx, barWidth: 0.2, speed, blocks, balls: [ball(cx, y0 - 0.01, deg)] });
				H.run(g, 600, (gg) => { const b = gg.balls[0]; gg.bar.move = b ? Math.sign(b.center[0] - gg.bar.center[0]) : 0; });
			}
		});
	});
});

test("h: multiball, several balls in the same pinch", () => {
	bothSides((side) => {
		SPEEDS.forEach((speed) => {
			[false, true].forEach((catchOn) => {
				const balls = [];
				for (let i = 0; i < 12; i++) {
					balls.push(ball(side * (W.right - r - 0.004 * i), F.barY + h + r + 0.005 * (i % 4), -30 - 10 * i));
				}
				const res = play({ barX: side * 0.5, barWidth: 0.2, speed, catchOn, balls }, 120 * 6, (g, i) => {
					g.bar.move = side;
					if (i === 30) g.targetWidth = 0.5;
					if (i === 200) Balls.releaseAll(g);
					if (i === 220) g.catchOn = false;
				});
				assert.strictEqual(res.escaped, res.total, "catch " + catchOn);
			});
		});
	});
});

// ---------- regressions: the cases the fuzz and the scenarios found, on the pure functions ----------

const world = (bar, blocks) => ({ walls: W, blocks: blocks || [], bar });
const inBar = (b, bar) => P.penetration(b.x, b.y, bar.cx, bar.cy, bar.a, 0, bar.R + b.r);

test("regression: a bar end pushing the ball into the wall lifts it over the end instead of leaving it inside", () => {
	// was: pushed out of the bar into the wall, put back by the wall, then swept from inside the bar
	const b = { x: 0.9510409827485549, y: -0.9198790657534506, dx: -0.8660254037844386, dy: 0.5, r, speed: 1.5 };
	const bar = { cx: 0.7603069543838503, cy: F.barY, a: 0.17, R: h, vx: 3 };
	P.moveBall(b, 0.0125, world(bar));
	assert.strictEqual(inBar(b, bar), null);
	assert.ok(b.x <= W.right - r + 1e-12 && b.dy > 0);
});

test("regression: the bar widening onto a ball that exactly fills the gap to the wall", () => {
	// was: pushed to the exact contact distance, turned back into the bar by the wall, then through it
	const b = { x: 0.96, y: F.barY, dx: 0.5, dy: -0.8660254037844386, r, speed: 0.75 };
	const bar = { cx: 0.73, cy: F.barY, a: 0.18, R: h, vx: 0 };
	P.moveBall(b, 0.00625, world(bar));
	assert.strictEqual(inBar(b, bar), null);
	assert.ok(b.x <= W.right - r + 1e-12);
});

test("regression: the narrow V under the rounded end and the wall does not eat the iteration cap", () => {
	// was: mirror bounces between the end (normal almost horizontal) and the wall, 8 sweeps, distance left over
	const b = { x: 0.96, y: -0.985, dx: 0.8660254037844387, dy: 0.5, r, speed: 3.78 };
	const bar = { cx: 0.73, cy: F.barY, a: 0.18, R: h, vx: 0 };
	const ev = P.moveBall(b, 0.0315, world(bar));
	assert.strictEqual(ev.leftover, 0);
	assert.strictEqual(inBar(b, bar), null);
});

test("regression: a ball coming straight down the wall onto the bar end does not go through the wall", () => {
	// was: the nudge off the end put it a hair past the wall, where the wall sweep did not see it
	const b = { x: -0.965, y: -0.9064999999999999, dx: 0, dy: -1, r, speed: 3.78 };
	const bar = { cx: -0.91, cy: F.barY, a: 0.05, R: h, vx: -3 };
	P.moveBall(b, 0.0315, world(bar));
	assert.ok(b.x >= W.left + r - 1e-9, "inside the field: " + b.x);
	assert.ok(b.dy > 0 && b.dx >= 0);
});

test("regression: a ball starting a hair inside a block or the bar, going in, bounces instead of passing through", () => {
	const block = { cx: 0, cy: 0.5, hx: 0.07, hy: 0.03 };
	// a hair inside the bottom face, going up
	let b = { x: 0, y: 0.5 - 0.03 - r + 5e-7, dx: 0, dy: 1, r, speed: 1 };
	P.moveBall(b, 0.02, world(null, [block]));
	assert.ok(b.dy < 0 && b.y < 0.5 - 0.03 - r + 1e-6);
	// a hair inside a corner, going in
	const c = [0.07, 0.5 - 0.03], n = [Math.SQRT1_2, -Math.SQRT1_2];
	b = { x: c[0] + n[0] * (r - 5e-7), y: c[1] + n[1] * (r - 5e-7), dx: -n[0], dy: -n[1], r, speed: 1 };
	P.moveBall(b, 0.02, world(null, [block]));
	assert.ok(b.dx > 0 && b.dy < 0, "bounced back off the corner");
});

test("regression: a caught ball never sits past the side wall or inside the bar", () => {
	// was: the offset was kept within the bar half width only, so a bar under the wall carried the ball out
	const g = { balls: [{ center: [0.99, -0.95], direction: [0.5, Math.sqrt(0.75), 0], radius: r, trail: [], stuck: null }], catchTime: null };
	const bar = { center: [0.8, F.barY], dimensions: [0.2, h] };
	assert.ok(Balls.tryCatch(g, g.balls[0], bar, true, 3));
	Balls.stepCatch(g, bar, 1 / 120, W);
	const b = g.balls[0];
	assert.ok(b.center[0] <= W.right - r + 1e-12);
	assert.strictEqual(P.penetration(b.center[0], b.center[1], 0.8, F.barY, 0.2 - h, 0, h + r), null);
	assert.ok(b.center[1] > F.barY);
});
