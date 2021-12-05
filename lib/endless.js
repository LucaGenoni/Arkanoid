// Endless mode: levels generated from a seed. Pure and DOM-free: it runs in the browser and under Node.
//
// generateLevel(seed, depth) returns { name, shape, depth, seed, rows } with the rows in the text format
// of lib/levels.js (13 columns). The same seed and depth always give the same rows.
//   - left-right symmetric, built from the left half and its mirror;
//   - the share of filled cells and of resistant blocks (2 and 3 hits) grows with the depth;
//   - indestructible X blocks appear from depth 3, never walling off a breakable block (unreachable());
//   - a few shapes (noise, rings, stripes, clusters) pick which cells are filled.
(function (root) {
	"use strict";

	// deterministic math (lib/dmath.js): the layouts are the same on every engine
	var M = typeof module !== "undefined" && module.exports ? require("./dmath.js") : root.DMath;

	var COLUMNS = 13;
	var CENTRE = 6;            // index of the middle column
	var SEED_LENGTH = 6;
	var MIN_ROWS = 5, MAX_ROWS = 11;
	var STEEL_FROM = 3;        // first depth with indestructible blocks
	var FILL_PEAK = 0.6, FILL_PEAK_DEPTH = 9, FILL_EASE = 0.003, FILL_FLOOR = 0.46;

	// ---------- seeds and random numbers ----------

	// 32-bit mixer by Tommy Ettinger: small, fast, good enough for layouts
	function mulberry32(a) {
		return function () {
			a = (a + 0x6D2B79F5) >>> 0;
			var t = a;
			t = Math.imul(t ^ (t >>> 15), t | 1);
			t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
			return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
		};
	}

	// text -> 32-bit number (FNV-1a)
	function hashSeed(text) {
		var h = 0x811C9DC5;
		for (var i = 0; i < text.length; i++) {
			h ^= text.charCodeAt(i);
			h = Math.imul(h, 0x01000193) >>> 0;
		}
		return h >>> 0;
	}

	// what a person typed -> a seed: lowercase letters and digits only, at most SEED_LENGTH of them ("" if none)
	function normalizeSeed(text) {
		return String(text === null || text === undefined ? "" : text).toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, SEED_LENGTH);
	}

	// a new random seed; `random` replaces Math.random in tests
	function randomSeed(random) {
		random = random || Math.random;
		var s = "";
		while (s.length < SEED_LENGTH) s += Math.floor(random() * 36).toString(36);
		return s;
	}

	// "?seed=abc123&x=1" -> "abc123", or null when there is no usable seed; `name` picks another
	// parameter ("campaign" for the master seed of a campaign run)
	function seedFromSearch(search, name) {
		var m = new RegExp("[?&]" + (name || "seed") + "=([^&#]*)").exec(search || "");
		if (!m) return null;
		var raw = m[1];
		try { raw = decodeURIComponent(raw); } catch (e) { /* keep it raw */ }
		return normalizeSeed(raw) || null;
	}

	function levelRandom(seed, depth, attempt) {
		var rng = mulberry32((hashSeed(normalizeSeed(seed)) + Math.imul(depth, 0x9E3779B1) + Math.imul(attempt || 0, 0x85EBCA6B)) >>> 0);
		rng(); rng();
		return rng;
	}

	// ---------- difficulty by depth ----------

	// The clear time of a level grows with its total hits, so the curve raises the hits up to about depth 12
	// and then keeps the load level: the fill share eases off while the 3-hit share and the steel count keep
	// rising (tougher blocks and more walls, not more blocks).
	function fillShare(depth) { return Math.max(FILL_FLOOR, Math.min(FILL_PEAK, 0.36 + 0.03 * (depth - 1)) - FILL_EASE * Math.max(0, depth - FILL_PEAK_DEPTH)); }
	function twoHitShare(depth) { return depth < 2 ? 0 : Math.min(0.36, 0.06 * (depth - 1)); }
	function threeHitShare(depth) { return depth < 4 ? 0 : Math.min(0.26, 0.02 * (depth - 3)); }
	function steelCount(depth) { return depth < STEEL_FROM ? 0 : Math.min(12, 1 + Math.floor((depth - STEEL_FROM) / 2)); }

	// ---------- shapes ----------
	// A shape gives every cell of the left half a value in [0, 1); the cell is filled when the value is
	// below the fill share. A higher depth only raises the share, so the same layout just grows denser.
	// x is the distance from the middle column (0..6), r the row.

	function randInt(rng, lo, hi) { return lo + Math.floor(rng() * (hi - lo + 1)); }

	var SHAPES = {
		// random cells, smoothed with their neighbours so they clump
		noise: function (rng, rows) {
			var g = [];
			for (var r = 0; r < rows; r++) { g.push([]); for (var x = 0; x <= CENTRE; x++) g[r].push(rng()); }
			var at = function (r, x) { return g[Math.max(0, Math.min(rows - 1, r))][Math.max(0, Math.min(CENTRE, x))]; };
			return function (x, r) {
				return 0.55 * at(r, x) + 0.45 * (at(r - 1, x) + at(r + 1, x) + at(r, x - 1) + at(r, x + 1)) / 4;
			};
		},
		// nested diamonds or rectangles around the middle
		rings: function (rng, rows) {
			var period = randInt(rng, 2, 3), diamond = rng() < 0.5, mid = (rows - 1) / 2, phase = rng() * period;
			return function (x, r) {
				var dy = Math.abs(r - mid) * 1.4;
				var d = diamond ? x * 0.7 + dy : Math.max(x * 0.7, dy);
				return (((d + phase) % period) / period) * 0.8 + rng() * 0.2;
			};
		},
		// horizontal or diagonal bands
		stripes: function (rng) {
			var k = randInt(rng, 2, 4), diagonal = rng() < 0.5, off = randInt(rng, 0, 3);
			return function (x, r) {
				var u = diagonal ? x + r + off : r + off;
				return ((u % k) / k) * 0.85 + rng() * 0.15;
			};
		},
		// a few blobs, dense at their centres
		clusters: function (rng, rows) {
			var n = randInt(rng, 2, 4), cs = [];
			for (var i = 0; i < n; i++) cs.push({ x: randInt(rng, 0, CENTRE), r: randInt(rng, 0, rows - 1) });
			return function (x, r) {
				var best = 99;
				cs.forEach(function (c) { best = Math.min(best, M.hypot((x - c.x) * 0.8, (r - c.r) * 1.2)); });
				return Math.min(0.99, best / 5) * 0.8 + rng() * 0.2;
			};
		},
	};
	var SHAPE_NAMES = ["noise", "rings", "stripes", "clusters"];

	// ---------- reachability ----------

	// The cells of breakable blocks that cannot be reached. A flood fill from the open bottom lets empty
	// cells and breakable blocks through (a breakable block can be removed) and stops at X blocks.
	// `rows` are strings; works for any width.
	function unreachable(rows) {
		var h = rows.length, w = 0;
		rows.forEach(function (r) { w = Math.max(w, r.length); });
		var cell = function (r, c) { return c < rows[r].length ? rows[r][c] : "."; };
		var seen = rows.map(function () { return new Array(w).fill(false); });
		var stack = [];
		var push = function (r, c) {
			if (r < 0 || c < 0 || r >= h || c >= w || seen[r][c] || cell(r, c) === "X") return;
			seen[r][c] = true;
			stack.push([r, c]);
		};
		for (var c = 0; c < w; c++) push(h - 1, c);
		while (stack.length) {
			var p = stack.pop();
			push(p[0] + 1, p[1]); push(p[0] - 1, p[1]); push(p[0], p[1] + 1); push(p[0], p[1] - 1);
		}
		var out = [];
		for (var r = 0; r < h; r++) {
			for (var cc = 0; cc < w; cc++) {
				var ch = cell(r, cc);
				if (ch !== "." && ch !== " " && ch !== "X" && !seen[r][cc]) out.push({ row: r, column: cc });
			}
		}
		return out;
	}

	// removes X blocks (in mirrored pairs) until every breakable block is reachable
	function openPaths(grid) {
		var rows = grid.map(function (r) { return r.join(""); });
		var bad = unreachable(rows);
		while (bad.length) {
			var hit = null;
			for (var i = 0; i < bad.length && !hit; i++) {
				var b = bad[i];
				[[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (d) {
					var r = b.row + d[0], c = b.column + d[1];
					if (!hit && r >= 0 && c >= 0 && r < grid.length && c < COLUMNS && grid[r][c] === "X") hit = { r: r, c: c };
				});
			}
			if (!hit) {   // cannot happen (an unreachable cell has an X around it), but never loop forever
				grid.forEach(function (row) { row.forEach(function (ch, c) { if (ch === "X") row[c] = "."; }); });
				return;
			}
			grid[hit.r][hit.c] = ".";
			grid[hit.r][COLUMNS - 1 - hit.c] = ".";
			rows = grid.map(function (r) { return r.join(""); });
			bad = unreachable(rows);
		}
	}

	// ---------- the generator ----------

	// `attempt` (0, 1, 2, ...) picks another layout for the same seed and depth: attempt 0 is the plain one
	function buildLevel(seed, depth, attempt) {
		seed = normalizeSeed(seed);
		depth = Math.max(1, Math.floor(depth) || 1);
		var rng = levelRandom(seed, depth, attempt);
		var rows = Math.max(MIN_ROWS, Math.min(MAX_ROWS, 4 + Math.floor(depth * 0.7) + randInt(rng, 0, 2)));
		var shape = SHAPE_NAMES[Math.floor(rng() * SHAPE_NAMES.length)];
		var field = SHAPES[shape](rng, rows);
		var share = fillShare(depth), p2 = twoHitShare(depth), p3 = threeHitShare(depth);
		var banded = rng() < 0.3;   // colour by distance from the middle instead of by row
		var grid = [];
		for (var r = 0; r < rows; r++) {
			var row = new Array(COLUMNS).fill(".");
			for (var x = 0; x <= CENTRE; x++) {
				var value = field(x, r), roll = rng();   // always drawn: the stream does not depend on the fill
				if (value >= share) continue;
				var ch = banded ? "abcde"[Math.min(4, Math.floor(x * 5 / (CENTRE + 1)))] : "#";
				if (roll < p3) ch = "3";
				else if (roll < p3 + p2) ch = "2";
				row[CENTRE - x] = ch;
				row[CENTRE + x] = ch;
			}
			grid.push(row);
		}
		// indestructible blocks, anywhere in the field, in mirrored pairs
		for (var i = 0; i < steelCount(depth); i++) {
			var sr = randInt(rng, 0, rows - 1), sx = randInt(rng, 0, CENTRE);
			grid[sr][CENTRE - sx] = "X";
			grid[sr][CENTRE + sx] = "X";
		}
		openPaths(grid);
		var out = grid.map(function (r) { return r.join(""); });
		// no empty rows at the top or the bottom
		while (out.length > 1 && /^\.+$/.test(out[out.length - 1])) out.pop();
		while (out.length > 1 && /^\.+$/.test(out[0])) out.shift();
		// at least one breakable block, in the middle of the first row
		if (!out.some(function (r) { return /[^.X]/.test(r); })) {
			var first = out[0].split("");
			first[CENTRE] = "#";
			out[0] = first.join("");
			// a lone centre block under or among X blocks stays reachable only if the paths are open
			var g2 = out.map(function (r) { return r.split(""); });
			openPaths(g2);
			out = g2.map(function (r) { return r.join(""); });
		}
		return { name: "Depth " + depth, shape: shape, depth: depth, seed: seed, rows: out, attempt: attempt || 0 };
	}

	// ---------- cheap quality check ----------
	// The game picks the attempt of a generated level with the full filter of lib/levelfilter.js (an auto-player,
	// run in a worker while the level before is played). This structural check is the cheap fallback of
	// generateLevel without an attempt: every breakable block reachable, and not so much steel that the ball
	// is likely to bounce between walls for ever.
	var MAX_STEEL_SHARE = 0.3;
	var MAX_ATTEMPTS = 8;

	function cheapCheck(level) {
		var cells = 0, steel = 0, breakable = 0;
		level.rows.forEach(function (r) {
			for (var i = 0; i < r.length; i++) {
				if (r[i] === "." || r[i] === " ") continue;
				cells++;
				if (r[i] === "X") steel++; else breakable++;
			}
		});
		return breakable > 0 && unreachable(level.rows).length === 0 && steel <= MAX_STEEL_SHARE * cells;
	}

	// With an `attempt` the exact layout of that attempt; without one the first attempt that passes
	// cheapCheck (attempt 0 when it does, which is nearly always)
	function generateLevel(seed, depth, attempt) {
		if (attempt !== undefined && attempt !== null) return buildLevel(seed, depth, attempt);
		for (var k = 0; k < MAX_ATTEMPTS; k++) {
			var lv = buildLevel(seed, depth, k);
			if (cheapCheck(lv)) return lv;
		}
		return buildLevel(seed, depth, 0);
	}

	// ---------- the campaign after the hand-made levels ----------
	// The campaign plays the hand-made levels and then generated ones for ever. A run has a master seed
	// (random, six characters); the seed of level N is derived from it, so the master seed alone
	// replays the whole run. The first generated level has the depth CAMPAIGN_FIRST_DEPTH (level 9 ->
	// depth 6 after 8 hand-made levels: the last hand-made levels sit around depth 4 to 7 in density and
	// resistance), and every next level is one deeper. The generator caps the difficulty itself
	// (fill at most 60% at depth 9, easing to 46%; 12 steel pairs; 11 rows), so the climb levels off around level 18.
	var CAMPAIGN_FIRST_DEPTH = 6;
	var TITLES = { noise: "Drift", rings: "Rings", stripes: "Stripes", clusters: "Clusters" };

	// the campaign is the same for everyone: one fixed master seed, so level 9, 10, ... are identical for every
	// player and their records can be compared (Endless is the place for other seeds)
	var CAMPAIGN_SEED = "neon21";

	// the seed of level `number` (1-based) of the run with this master seed
	function deriveSeed(master, number) {
		var rng = mulberry32((hashSeed(normalizeSeed(master) + ":" + Math.floor(number))) >>> 0);
		rng(); rng();
		return randomSeed(rng);
	}

	// depth of the generated level `number` (1-based) when `handMade` levels come first
	function campaignDepth(number, handMade) {
		return CAMPAIGN_FIRST_DEPTH + Math.max(0, Math.floor(number) - handMade - 1);
	}

	// the generated level `number` (1-based, after the `handMade` ones) of the run: the generator's
	// level with a readable name taken from its shape. `attempt` as in generateLevel: the game passes the one
	// chosen by LevelFilter.selectAttempt(campaignSeed(master, number), campaignDepth(number, handMade))
	function campaignLevel(master, number, handMade, attempt) {
		return nameCampaignLevel(generateLevel(deriveSeed(master, number), campaignDepth(number, handMade), attempt), master, number);
	}

	// the readable name and the run of a generated campaign level
	function nameCampaignLevel(lv, master, number) {
		lv.name = TITLES[lv.shape] || lv.shape;
		lv.number = Math.floor(number);
		lv.master = normalizeSeed(master);
		return lv;
	}

	// ---------- the endless record ----------
	// kept apart from the campaign record: { score, depth } as JSON

	function parseRecord(text) {
		var out = { score: 0, depth: 0 };
		if (!text) return out;
		try {
			var o = JSON.parse(text);
			if (o && isFinite(o.score) && o.score > 0) out.score = Math.floor(o.score);
			if (o && isFinite(o.depth) && o.depth > 0) out.depth = Math.floor(o.depth);
		} catch (e) { /* damaged value: start again */ }
		return out;
	}

	// the record after a game that ended with this score and depth; `beaten` says if the score is a new best
	function updateRecord(record, score, depth) {
		return {
			score: Math.max(record.score, score),
			depth: Math.max(record.depth, depth),
			beaten: score > record.score,
		};
	}

	var api = {
		COLUMNS: COLUMNS, SEED_LENGTH: SEED_LENGTH, SHAPE_NAMES: SHAPE_NAMES,
		mulberry32: mulberry32, hashSeed: hashSeed, normalizeSeed: normalizeSeed, randomSeed: randomSeed,
		seedFromSearch: seedFromSearch, generateLevel: generateLevel, unreachable: unreachable, cheapCheck: cheapCheck, MAX_ATTEMPTS: MAX_ATTEMPTS,
		CAMPAIGN_FIRST_DEPTH: CAMPAIGN_FIRST_DEPTH, CAMPAIGN_SEED: CAMPAIGN_SEED, deriveSeed: deriveSeed, campaignDepth: campaignDepth, campaignLevel: campaignLevel, nameCampaignLevel: nameCampaignLevel,
		fillShare: fillShare, twoHitShare: twoHitShare, threeHitShare: threeHitShare, steelCount: steelCount,
		parseRecord: parseRecord, updateRecord: updateRecord,
	};
	if (typeof module !== "undefined" && module.exports) module.exports = api;
	else root.Endless = api;
})(typeof window !== "undefined" ? window : this);
