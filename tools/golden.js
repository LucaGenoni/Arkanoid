// Cross-engine fingerprints of the deterministic code (dev tool and test helper, no dependencies).
//
// compute() plays a few levels with the auto-player of lib/sim.js and hashes the exact bits of the trajectory
// (position and direction every TRACE_EVERY steps, and at the end), the attempt chosen by the quality filter and
// the level rows; it also hashes DMath over fixed inputs. The same file runs in Node (test/golden.test.js,
// and `node tools/golden.js --write` to store test/golden.json) and in browsers (tools/check-engines.py loads it
// after the pure modules), so every engine has to reproduce the stored hashes bit for bit.
(function (root) {
	"use strict";

	var node = typeof module !== "undefined" && module.exports;
	var M = node ? require("../lib/dmath.js") : root.DMath;
	var L = node ? require("../lib/levels.js") : root.Levels;
	var E = node ? require("../lib/endless.js") : root.Endless;
	var Sim = node ? require("../lib/sim.js") : root.Sim;
	var F = node ? require("../lib/levelfilter.js") : root.LevelFilter;

	var TRACE_EVERY = 25;
	var ANGLE = 75;

	// the exact bits of a double, as 16 hex digits
	var view = new DataView(new ArrayBuffer(8));
	function bits(x) {
		view.setFloat64(0, x);
		var hi = view.getUint32(0), lo = view.getUint32(4);
		return ("00000000" + hi.toString(16)).slice(-8) + ("00000000" + lo.toString(16)).slice(-8);
	}

	// 64-bit FNV-1a over a string, as two 32-bit halves (exact integer arithmetic only)
	function hash(text) {
		var h1 = 0x811C9DC5, h2 = 0x050C5D1F;
		for (var i = 0; i < text.length; i++) {
			var c = text.charCodeAt(i);
			h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
			h2 = Math.imul(h2 ^ c ^ (h1 >>> 24), 0x01000193) >>> 0;
		}
		return ("00000000" + h1.toString(16)).slice(-8) + ("00000000" + h2.toString(16)).slice(-8);
	}

	function trajectory(level, angle) {
		var parts = [];
		var r = Sim.playLevel(level, { angle: angle, limit: F.ACCEPT.limit, onStep: function (steps, b) {
			if (steps % TRACE_EVERY === 0) parts.push(bits(b.x) + bits(b.y) + bits(b.dx) + bits(b.dy));
		} });
		return { hash: hash(parts.join("")), samples: parts.length, steps: r.steps, cleared: r.cleared, kicks: r.kicks, serves: r.serves, last: parts[parts.length - 1] || "" };
	}

	// the levels of the fingerprint: hand-made 1, 4, 8; campaign 9, 50, 500, 1999; Endless "abc123" depth 20
	function cases() {
		var out = [1, 4, 8].map(function (n) { return { name: "hand-made " + n, level: function () { return { attempt: null, level: L.LEVELS[n - 1] }; } }; });
		[9, 50, 500, 1999].forEach(function (n) {
			out.push({ name: "campaign " + n, level: function () { var t = F.campaignTarget(E.CAMPAIGN_SEED, n, L.LEVELS.length); return F.selectAttempt(t.seed, t.depth); } });
		});
		out.push({ name: "endless abc123 depth 20", level: function () { return F.selectAttempt("abc123", 20); } });
		return out;
	}

	// DMath over fixed inputs; native: the same with Math.* (only reported: it is expected to differ between engines)
	function mathHash(lib) {
		var parts = [];
		for (var i = 0; i < 2000; i++) {
			var x = (i - 1000) * 0.0123456789;
			parts.push(bits(lib.sin(x)) + bits(lib.cos(x)) + bits(lib.atan2(x, 1.5 - i * 0.003)) + bits(lib.atan(x * 3)));
		}
		return hash(parts.join(""));
	}

	// fingerprints: { math, cases: [{ name, attempt, rows, trace, samples, steps, cleared }] } plus native and ms
	function compute() {
		var t0 = Date.now();
		var res = { math: mathHash(M), cases: [] };
		cases().forEach(function (c) {
			var sel = c.level();
			var tr = trajectory(sel.level, ANGLE);
			res.cases.push({ name: c.name, attempt: sel.attempt, rows: hash(sel.level.rows.join("/")), trace: tr.hash, samples: tr.samples, steps: tr.steps, cleared: tr.cleared });
		});
		res.native = mathHash(Math);
		res.ms = Date.now() - t0;
		return res;
	}

	// differences between a computed and a stored fingerprint (native and ms are not compared)
	function compare(got, want) {
		var diffs = [];
		if (got.math !== want.math) diffs.push("math: " + got.math + " != " + want.math);
		want.cases.forEach(function (w, i) {
			var g = got.cases[i] || {};
			["name", "attempt", "rows", "trace", "samples", "steps", "cleared"].forEach(function (k) {
				if (g[k] !== w[k]) diffs.push(w.name + " " + k + ": " + g[k] + " != " + w[k]);
			});
		});
		return diffs;
	}

	var api = { compute: compute, compare: compare, bits: bits, hash: hash, TRACE_EVERY: TRACE_EVERY };
	if (node) {
		module.exports = api;
		if (require.main === module && process.argv.includes("--write")) {
			var fs = require("node:fs"), path = require("node:path");
			var res = compute();
			delete res.ms;
			fs.writeFileSync(path.join(__dirname, "..", "test", "golden.json"), JSON.stringify(res, null, "\t") + "\n");
			console.log(JSON.stringify(res, null, 2));
		}
	} else root.Golden = api;
})(typeof window !== "undefined" ? window : this);
