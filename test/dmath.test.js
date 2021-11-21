// Run with: node --test test/
// Deterministic math (lib/dmath.js) and the rule that keeps the decision code off the engine's own Math.sin & co.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const D = require("../lib/dmath.js");

const close = (a, b, tol) => Math.abs(a - b) <= tol;

test("sin, cos, atan and atan2 agree with Math.* to about 1e-15", () => {
	let worst = 0;
	for (let i = 0; i <= 20000; i++) {
		const x = -40 + i * 0.004, y = Math.tan(-1.55 + i * 0.000155);
		worst = Math.max(worst, Math.abs(D.sin(x) - Math.sin(x)), Math.abs(D.cos(x) - Math.cos(x)), Math.abs(D.atan(y) - Math.atan(y)));
		const u = -3 + (i % 200) * 0.03, v = -3 + Math.floor(i / 200) * 0.06;
		worst = Math.max(worst, Math.abs(D.atan2(u, v) - Math.atan2(u, v)));
	}
	assert.ok(worst < 2e-15, "worst " + worst);
	assert.ok(close(D.sin(12345.678), Math.sin(12345.678), 1e-12));
});

test("exact values and special cases", () => {
	assert.strictEqual(D.sin(0), 0);
	assert.strictEqual(D.cos(0), 1);
	assert.strictEqual(D.sin(Math.PI / 2), 1);
	assert.strictEqual(D.cos(Math.PI), -1);
	assert.ok(Number.isNaN(D.sin(Infinity)) && Number.isNaN(D.cos(NaN)) && Number.isNaN(D.atan2(NaN, 1)));
	assert.strictEqual(D.atan2(0, -1), Math.PI);
	assert.strictEqual(D.atan2(-0, -1), -Math.PI);
	assert.strictEqual(D.atan2(1, 0), Math.PI / 2);
	assert.strictEqual(D.atan2(-1, 0), -Math.PI / 2);
	assert.ok(Object.is(D.atan2(-0, 1), -0) && Object.is(D.atan2(0, 0), 0));
	assert.strictEqual(D.atan(Infinity), Math.PI / 2);
	assert.strictEqual(D.atan2(1, -Infinity), Math.PI);
	assert.strictEqual(D.hypot(3, 4), 5);
	assert.strictEqual(D.rad(180), Math.PI);
	// odd and even
	for (const x of [0.1, 1, 2.5, 7, 100]) {
		assert.strictEqual(D.sin(-x), -D.sin(x));
		assert.strictEqual(D.cos(-x), D.cos(x));
		assert.strictEqual(D.atan(-x), -D.atan(x));
	}
});

test("the physics constants the game uses are within one ulp of Math.*", () => {
	const ulp = (x) => Math.abs(x) * Number.EPSILON;
	for (const deg of [3, 15, 60, 65, 75, 90.5, 115, 2, -3, 4]) {
		const a = deg * Math.PI / 180;
		assert.ok(close(D.sin(a), Math.sin(a), ulp(1)) && close(D.cos(a), Math.cos(a), ulp(1)), "angle " + deg);
	}
});

// the decision code: physics, simulation, generator, rules, balls, filter, worker, the game's ball motion, predictor and autopilot.
// Rendering and audio files may use Math.*.
const DECISION = ["lib/physics.js", "lib/sim.js", "lib/endless.js", "lib/rules.js", "lib/balls.js", "lib/levels.js",
	"lib/levelfilter.js", "lib/levelworker.js", "lib/levelprep.js", "lib/dmath.js", "gameModel.js", "lib/predict.js", "lib/autopilot.js"];
const FORBIDDEN = /(^|[^\w$.])Math\.(sin|cos|tan|asin|acos|atan|atan2|sinh|cosh|tanh|asinh|acosh|atanh|hypot|pow|exp|expm1|log|log1p|log2|log10|cbrt|fround)\b/;

// the code without comments and strings, so a comment may still name Math.sin
function code(text) {
	return text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'/g, '""').replace(/\/\/.*$/gm, "");
}

test("no engine-dependent Math function (or **) in the decision code", () => {
	DECISION.forEach((f) => {
		const lines = code(fs.readFileSync(path.join(__dirname, "..", f), "utf8")).split("\n");
		lines.forEach((line, i) => {
			assert.ok(!FORBIDDEN.test(line), f + ":" + (i + 1) + " uses " + (FORBIDDEN.exec(line) || [""])[0].trim() + " (use lib/dmath.js)");
			assert.ok(!/\*\*/.test(line), f + ":" + (i + 1) + " uses ** (not correctly rounded everywhere)");
		});
	});
});

test("the check itself catches a forbidden call and ignores comments", () => {
	assert.ok(FORBIDDEN.test(code("var a = Math.sin(x);")));
	assert.ok(FORBIDDEN.test(code("y = Math.hypot(a, b)")));
	assert.ok(!FORBIDDEN.test(code("var a = DMath.sin(x); // not Math.sin(x)")));
	assert.ok(!FORBIDDEN.test(code("var a = M.cos(x); /* Math.cos */ Math.sqrt(2); Math.floor(3)")));
});
