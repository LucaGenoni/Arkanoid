// Gameplay rules as pure functions: block hits, scoring, ball speed progression, launch angle,
// block look and the saved record. No WebGL, no DOM and no globals of the game, so it runs in the
// browser and under Node for the tests.
(function (root) {
	"use strict";

	var M = typeof module !== "undefined" && module.exports ? require("./dmath.js") : root.DMath;

	// Score: every hit that does not break a block is worth HIT_POINTS, the hit that breaks it
	// BREAK_POINTS (a plain block, one hit, therefore gives BREAK_POINTS). An indestructible block
	// gives nothing. A 3-hit block gives HIT_POINTS + HIT_POINTS + BREAK_POINTS = 14.
	var HIT_POINTS = 2;
	var BREAK_POINTS = 10;

	// Ball speed progression: every SPEED_EVERY broken blocks the ball gets SPEED_STEP faster
	// (a share of its base speed), up to SPEED_CAP times the base speed. It is a factor of its own,
	// separate from the speed power-ups, which change the base speed.
	var SPEED_EVERY = 3;
	var SPEED_STEP = 0.03;
	var SPEED_CAP = 1.4;

	// Launch angle in degrees: random between LAUNCH_MIN and LAUNCH_MAX, never within LAUNCH_DEAD
	// degrees of the vertical (90).
	var LAUNCH_MIN = 60;
	var LAUNCH_MAX = 120;
	var LAUNCH_DEAD = 4;

	// one hit on a block that has `hits` hits left (Infinity: indestructible)
	// -> the hits left, whether it broke, and the points this hit is worth
	function hitBlock(hits) {
		if (hits === Infinity) return { hits: Infinity, broken: false, points: 0 };
		var left = hits - 1;
		if (left <= 0) return { hits: 0, broken: true, points: BREAK_POINTS };
		return { hits: left, broken: false, points: HIT_POINTS };
	}

	// blocks that can be broken: the level is cleared when none is left
	function breakableCount(blocks) {
		var n = 0;
		for (var i = 0; i < blocks.length; i++) if (blocks[i].hits !== Infinity) n++;
		return n;
	}

	// ball speed factor after `breaks` broken blocks in this life and level
	function speedFactor(breaks) {
		return Math.min(1 + SPEED_STEP * Math.floor(breaks / SPEED_EVERY), SPEED_CAP);
	}

	// random aim in [LAUNCH_MIN, LAUNCH_MAX] without the strip around 90; rand returns [0, 1)
	function launchAngle(rand) {
		rand = rand || Math.random;
		var side = 90 - LAUNCH_DEAD - LAUNCH_MIN;
		var u = rand() * 2 * side;
		return u < side ? LAUNCH_MIN + u : 90 + LAUNCH_DEAD + (u - side);
	}

	// How a block looks, from the hits it has left. tint multiplies its colour, glow is the strength
	// of the neon lines, rim (0..1) mixes the line colour towards white.
	// A block of several hits starts bright with a pale rim and darkens at every hit, down to a dull
	// colour on the last one. A block of one hit looks as before. An indestructible block is metal.
	function blockLook(hits, maxHits) {
		if (hits === Infinity) return { tint: 1, glow: 0.3, rim: 0.5, metal: true };
		if (maxHits <= 1) return { tint: 1, glow: 0.6, rim: 0, metal: false };
		var f = Math.max(0, Math.min(1, (hits - 1) / (maxHits - 1)));   // 1: untouched, 0: last hit
		return { tint: 0.55 + 0.45 * f, glow: 0.6 + 0.4 * f, rim: 0.6 * f, metal: false };
	}

	// text saved in storage -> record (0 when missing or damaged)
	function parseRecord(text) {
		var n = Number(text);
		return text !== null && text !== undefined && text !== "" && isFinite(n) && n > 0 ? Math.floor(n) : 0;
	}

	// BALLS. All balls are equal: none is the "main" one. The rules that involve several balls:
	//  - a life is lost only when no ball is left in the field;
	//  - one global speed (velocity times the speed progression) moves every ball, so every
	//    direction is a unit vector and a clone has the same speed as the original;
	//  - multiball splits every ball in two more, at +-angle degrees from its direction.
	function livesAfterBallLost(ballsLeft, lives) {
		return ballsLeft <= 0 ? lives - 1 : lives;
	}

	// unit vector of a direction (a zero vector falls back to straight up, never NaN)
	function unitDirection(d) {
		var len = M.hypot(d[0], d[1]);
		return len > 1e-9 ? [d[0] / len, d[1] / len] : [0, 1];
	}

	// the two directions of a split: dir turned by -angle and +angle degrees, both unit vectors
	function splitDirections(dir, angle) {
		var u = unitDirection(dir), a = angle * Math.PI / 180, c = M.cos(a), s = M.sin(a);
		return [-1, 1].map(function (side) {
			return unitDirection([u[0] * c - side * u[1] * s, side * u[0] * s + u[1] * c]);
		});
	}

	// unit direction of a launch at `deg` degrees from the +x axis (deterministic trigonometry)
	function launchDirection(deg) {
		var a = M.rad(deg);
		return [M.cos(a), M.sin(a)];
	}

	// BAR. The field the bar moves in goes from -1 to 1 (the bar may slide under the side walls).
	// centre of a bar of half width `width` kept inside the field
	function clampBar(cx, width) {
		return Math.min(Math.max(cx, -1 + width), 1 - width);
	}

	// centre of the bar after moving by `delta`, stopped at the field edges
	function moveBar(cx, delta, width) {
		var next = cx + delta;
		if (next <= -1 + width) next = -1 + width;
		if (next >= 1 - width) next = 1 - width;
		return next;
	}

	// half width of the bar one step later, moving towards `target` by at most `step`
	function nextBarWidth(width, target, step) {
		if (target === width) return width;
		return Math.abs(target - width) <= step ? target : width + Math.sign(target - width) * step;
	}

	var api = {
		clampBar: clampBar, moveBar: moveBar, nextBarWidth: nextBarWidth,
		launchDirection: launchDirection,
		livesAfterBallLost: livesAfterBallLost, unitDirection: unitDirection, splitDirections: splitDirections,
		HIT_POINTS: HIT_POINTS, BREAK_POINTS: BREAK_POINTS,
		SPEED_EVERY: SPEED_EVERY, SPEED_STEP: SPEED_STEP, SPEED_CAP: SPEED_CAP,
		LAUNCH_MIN: LAUNCH_MIN, LAUNCH_MAX: LAUNCH_MAX, LAUNCH_DEAD: LAUNCH_DEAD,
		hitBlock: hitBlock, breakableCount: breakableCount, speedFactor: speedFactor,
		launchAngle: launchAngle, blockLook: blockLook, parseRecord: parseRecord,
	};
	if (typeof module !== "undefined" && module.exports) module.exports = api;
	else root.Rules = api;
})(typeof window !== "undefined" ? window : this);
