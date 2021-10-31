// Run with: node --test test/
// The campaign: hand-made levels, then generated ones for ever from a master seed.
const test = require("node:test");
const assert = require("node:assert");
const E = require("../lib/endless.js");
const L = require("../lib/levels.js");
const Sim = require("../lib/sim.js");

const HAND = L.LEVELS.length;
const MASTERS = [];
for (let i = 0; i < 100; i++) MASTERS.push(E.randomSeed(E.mulberry32(1000 + i)));

// independent breadth-first search (not Endless.unreachable): X is a wall, empty and breakable cells
// are passable, 4-neighbourhood, the start is every open cell of the bottom row (the ball comes
// from the bar side). Returns the breakable cells it could not reach.
function bfsUnreachable(rows) {
	const h = rows.length, w = rows[0].length;
	const seen = rows.map(() => new Array(w).fill(false));
	const queue = [];
	for (let c = 0; c < w; c++) if (rows[h - 1][c] !== "X") { seen[h - 1][c] = true; queue.push([h - 1, c]); }
	while (queue.length) {
		const [r, c] = queue.shift();
		[[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([dr, dc]) => {
			const nr = r + dr, nc = c + dc;
			if (nr < 0 || nc < 0 || nr >= h || nc >= w || seen[nr][nc] || rows[nr][nc] === "X") return;
			seen[nr][nc] = true;
			queue.push([nr, nc]);
		});
	}
	const out = [];
	for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) {
		if (rows[r][c] !== "." && rows[r][c] !== "X" && !seen[r][c]) out.push([r, c]);
	}
	return out;
}

function campaignLevels(fn) {
	MASTERS.forEach((m) => { for (let n = HAND + 1; n <= 40; n++) fn(E.campaignLevel(m, n, HAND), m, n); });
}

test("the BFS check catches walled-off blocks", () => {
	assert.strictEqual(bfsUnreachable(["XXX", "X#X", "XXX"]).length, 1);
	assert.strictEqual(bfsUnreachable(["#.#", "X.X", "..."]).length, 0);
});

test("every breakable block is reachable: hand-made levels", () => {
	L.LEVELS.forEach((lv) => assert.deepStrictEqual(bfsUnreachable(lv.rows), [], lv.name));
});

test("every breakable block is reachable: levels 9 to 40 of 100 master seeds", () => {
	campaignLevels((lv, m, n) => assert.deepStrictEqual(bfsUnreachable(lv.rows), [], m + " level " + n + "\n" + lv.rows.join("\n")));
});

test("passages are wider than the ball: the real cell and ball sizes", () => {
	const r = Sim.FIELD.ballRadius;
	const check = (lv, label) => {
		const out = L.layout(lv);
		assert.strictEqual(out.scale, 1, label + ": cells are not scaled down");
		// the empty space between two blocks one cell apart is one cell plus the two gaps
		const gap = L.GRID.gap;
		assert.ok(out.cellW + 2 * gap > 2 * r, label + " width");
		assert.ok(out.cellH + 2 * gap > 2 * r, label + " height");
		assert.ok(out.cellW > 2 * r && out.cellH > 2 * r, label + ": a cell alone is wider than the ball");
	};
	L.LEVELS.forEach((lv) => check(lv, lv.name));
	campaignLevels((lv, m, n) => check(lv, m + " " + n));
});

test("campaign levels: deterministic, a master seed gives a run, other seeds differ, names are readable", () => {
	assert.deepStrictEqual(E.campaignLevel("abc123", 9, HAND).rows, E.campaignLevel("abc123", 9, HAND).rows);
	assert.deepStrictEqual(E.campaignLevel("ABC123", 12, HAND).rows, E.campaignLevel("abc123", 12, HAND).rows);
	const distinct = new Set(MASTERS.map((m) => E.campaignLevel(m, 9, HAND).rows.join("/")));
	assert.ok(distinct.size > 80, "distinct level 9 layouts: " + distinct.size);
	const seeds = new Set([9, 10, 11, 12, 13, 14].map((n) => E.deriveSeed("abc123", n)));
	assert.strictEqual(seeds.size, 6);
	campaignLevels((lv) => assert.ok(/^(Drift|Rings|Stripes|Clusters)$/.test(lv.name), lv.name));
});

test("the generated levels continue the hand-made curve and keep rising, then level off", () => {
	assert.strictEqual(E.campaignDepth(9, HAND), 6);
	assert.strictEqual(E.campaignDepth(10, HAND), 7);
	assert.strictEqual(E.campaignDepth(30, HAND), 27);
	const density = (rows) => rows.join("").replace(/\./g, "").length / (13 * rows.length);
	const mean = (n) => MASTERS.reduce((s, m) => s + density(E.campaignLevel(m, n, HAND).rows), 0) / MASTERS.length;
	assert.ok(mean(12) > mean(9));
	assert.ok(mean(16) > mean(12));
	// capped: the fill share stops at 85% from depth 15 (level 18 on)
	assert.strictEqual(E.fillShare(E.campaignDepth(30, HAND)), E.fillShare(E.campaignDepth(40, HAND)));
	assert.ok(E.steelCount(E.campaignDepth(40, HAND)) <= 10);
});

test("the master seed is read from the URL like the endless seed", () => {
	assert.strictEqual(E.seedFromSearch("?campaign=ABC123", "campaign"), "abc123");
	assert.strictEqual(E.seedFromSearch("?campaign=abc123"), null);
	assert.strictEqual(E.seedFromSearch("?seed=x1&campaign=y2", "campaign"), "y2");
});

test("the campaign seed is fixed: the generated levels are the same for everyone, and all reachable up to level 80", () => {
	assert.ok(/^[a-z0-9]{6}$/.test(E.CAMPAIGN_SEED));
	const a = E.campaignLevel(E.CAMPAIGN_SEED, 12, 8), b = E.campaignLevel(E.CAMPAIGN_SEED, 12, 8);
	assert.deepStrictEqual(a.rows, b.rows);
	for (let n = 9; n <= 80; n++) {
		const lv = E.campaignLevel(E.CAMPAIGN_SEED, n, 8);
		assert.strictEqual(E.unreachable(lv.rows).length, 0, "level " + n);
	}
});
