// Run with: node --test test/
// The baked quality filter of the campaign (lib/campaign-table.js, made by tools/analyse-campaign.js --bake). The game
// chooses live (lib/levelfilter.js in a worker); the table is the offline cross-check of that choice.
const test = require("node:test");
const assert = require("node:assert");
const E = require("../lib/endless.js");
const L = require("../lib/levels.js");
const T = require("../lib/campaign-table.js");
const F = require("../lib/levelfilter.js");

const HAND = L.LEVELS.length;

// independent breadth-first search from the bottom row; X is a wall (see campaign.test.js)
function bfsUnreachable(rows) {
	const h = rows.length, w = rows[0].length;
	const seen = rows.map(() => new Array(w).fill(false));
	const queue = [];
	for (let c = 0; c < w; c++) if (rows[h - 1][c] !== "X") { seen[h - 1][c] = true; queue.push([h - 1, c]); }
	for (let i = 0; i < queue.length; i++) {
		const [r, c] = queue[i];
		[[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([dr, dc]) => {
			const nr = r + dr, nc = c + dc;
			if (nr < 0 || nc < 0 || nr >= h || nc >= w || seen[nr][nc] || rows[nr][nc] === "X") return;
			seen[nr][nc] = true;
			queue.push([nr, nc]);
		});
	}
	let n = 0;
	for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) if (rows[r][c] !== "." && rows[r][c] !== "X" && !seen[r][c]) n++;
	return n;
}

test("the table covers levels 9..2000, one digit 0-7 per level, with the limits of the live filter", () => {
	assert.strictEqual(T.FIRST, HAND + 1);
	assert.strictEqual(T.LAST, 2000);
	assert.strictEqual(T.DIGITS.length, T.LAST - T.FIRST + 1);
	assert.ok(/^[0-7]+$/.test(T.DIGITS));
	assert.strictEqual(T.attempt(T.FIRST - 1), -1);
	assert.strictEqual(T.attempt(T.LAST + 1), -1);
	assert.strictEqual(T.attempt(T.FIRST), Number(T.DIGITS[0]));
	assert.ok(T.DIGITS.split("").filter((d) => d === "0").length > T.DIGITS.length * 0.3, "most levels are plain");
	assert.deepStrictEqual(T.ACCEPT, F.ACCEPT);
});

test("every baked level 9..2000 is reachable (BFS)", () => {
	for (let n = T.FIRST; n <= T.LAST; n++) {
		const lv = E.campaignLevel(E.CAMPAIGN_SEED, n, HAND, T.attempt(n));
		assert.strictEqual(lv.attempt, T.attempt(n), "level " + n);
		assert.strictEqual(bfsUnreachable(lv.rows), 0, "level " + n + "\n" + lv.rows.join("\n"));
	}
});

test("the game does not read the table: without an attempt the campaign falls back to the cheap check", () => {
	const lv = E.campaignLevel(E.CAMPAIGN_SEED, T.LAST + 1, HAND);
	assert.ok(E.cheapCheck(lv));
	assert.deepStrictEqual(E.campaignLevel("abc123", 9, HAND).rows, E.generateLevel(E.deriveSeed("abc123", 9), 6).rows);
});

test("cross-check: the live selection (LevelFilter.selectAttempt) gives the baked attempt on sampled levels", () => {
	const sample = [];
	for (let i = 0; i < 24; i++) sample.push(T.FIRST + Math.floor(i * (T.LAST - T.FIRST) / 23));
	let later = 0;
	sample.forEach((n) => {
		const t = F.campaignTarget(E.CAMPAIGN_SEED, n, HAND);
		const sel = F.selectAttempt(t.seed, t.depth);
		assert.strictEqual(sel.attempt, T.attempt(n), "level " + n + " (" + t.seed + ", depth " + t.depth + ")");
		assert.deepStrictEqual(sel.level.rows, E.campaignLevel(E.CAMPAIGN_SEED, n, HAND, T.attempt(n)).rows);
		// the attempts before the chosen one were measured and rejected
		sel.tried.slice(0, -1).forEach((m) => assert.ok(!m.ok));
		if (sel.attempt > 0) later++;
	});
	assert.ok(later > 0, "the sample includes levels that needed another attempt");
});
