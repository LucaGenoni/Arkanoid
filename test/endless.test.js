// Run with: node --test test/
const test = require("node:test");
const assert = require("node:assert");
const E = require("../lib/endless.js");
const L = require("../lib/levels.js");

const SEEDS = [];
for (let i = 0; i < 200; i++) SEEDS.push(E.randomSeed(E.mulberry32(i + 1)));

function each(fn) {
	SEEDS.forEach((s) => { for (let d = 1; d <= 15; d++) fn(E.generateLevel(s, d), s, d); });
}

test("same seed and depth give identical rows; other seeds or depths differ", () => {
	assert.deepStrictEqual(E.generateLevel("abc123", 5).rows, E.generateLevel("abc123", 5).rows);
	assert.deepStrictEqual(E.generateLevel("ABC123", 5).rows, E.generateLevel("abc123", 5).rows, "case does not matter");
	const distinct = new Set(SEEDS.map((s) => E.generateLevel(s, 4).rows.join("/")));
	assert.ok(distinct.size > 150);
	const depths = new Set([1, 2, 3, 4, 5, 6].map((d) => E.generateLevel("abc123", d).rows.join("/")));
	assert.ok(depths.size >= 5);
});

test("levels are left-right symmetric and 13 columns wide", () => {
	each((lv, s, d) => {
		lv.rows.forEach((r) => {
			assert.strictEqual(r.length, 13, s + " " + d);
			assert.strictEqual(r, r.split("").reverse().join(""), s + " " + d + ": " + r);
			assert.ok(/^[.#a-e23X]+$/.test(r), r);
		});
		assert.ok(lv.rows.length >= 1 && lv.rows.length <= 11);
	});
});

test("every level parses with the layout code and has a breakable block", () => {
	each((lv) => {
		const out = L.layout(lv);
		assert.ok(out.blocks.some((b) => b.hits !== Infinity));
		assert.strictEqual(out.scale, 1);
	});
});

test("every breakable block is reachable: 200 seeds, depths 1 to 15", () => {
	each((lv, s, d) => assert.deepStrictEqual(E.unreachable(lv.rows), [], s + " " + d + "\n" + lv.rows.join("\n")));
});

test("the reachability check does catch a walled-off block", () => {
	assert.strictEqual(E.unreachable(["XXX", "X#X", "XXX"]).length, 1);
	assert.strictEqual(E.unreachable(["#.#", "XXX", "..."]).length, 2);
	assert.strictEqual(E.unreachable(["#.#", "X.X", "..."]).length, 0);
});

test("indestructible blocks only from depth 3, and they do show up", () => {
	let withSteel = 0, total = 0;
	each((lv, s, d) => {
		const steel = lv.rows.join("").includes("X");
		if (d < 3) assert.ok(!steel, "no X before depth 3");
		if (d >= 8) { total++; if (steel) withSteel++; }
	});
	assert.ok(withSteel / total > 0.7, "X blocks at depth 8+: " + withSteel / total);
});

function mean(depth, f) {
	let sum = 0;
	SEEDS.forEach((s) => { sum += f(E.generateLevel(s, depth).rows); });
	return sum / SEEDS.length;
}
const density = (rows) => rows.join("").replace(/\./g, "").length / (13 * rows.length);
const resistant = (rows) => { const s = rows.join(""); return (s.match(/[23]/g) || []).length / Math.max(1, s.replace(/[.X]/g, "").length); };

test("density and the share of resistant blocks grow with the depth, on average", () => {
	let prevD = 0, prevR = -1;
	[1, 4, 7, 10, 13].forEach((d) => {
		const dm = mean(d, density), rm = mean(d, resistant);
		assert.ok(dm > prevD, "density at depth " + d + ": " + dm + " after " + prevD);
		assert.ok(rm > prevR, "resistant share at depth " + d + ": " + rm + " after " + prevR);
		prevD = dm; prevR = rm;
	});
	assert.strictEqual(mean(1, resistant), 0, "only plain blocks at depth 1");
});

test("seeds are normalized, random seeds have six characters, the URL parameter is read", () => {
	assert.strictEqual(E.normalizeSeed("  AbC-12345678 "), "abc123");
	assert.strictEqual(E.normalizeSeed(null), "");
	assert.ok(/^[a-z0-9]{6}$/.test(E.randomSeed()));
	assert.strictEqual(E.seedFromSearch("?seed=ABC123"), "abc123");
	assert.strictEqual(E.seedFromSearch("?a=1&seed=x9y"), "x9y");
	assert.strictEqual(E.seedFromSearch("?seed="), null);
	assert.strictEqual(E.seedFromSearch(""), null);
});

test("hand-made levels pass the same reachability check", () => {
	L.LEVELS.forEach((lv) => assert.deepStrictEqual(E.unreachable(lv.rows), [], lv.name));
});

test("the endless record is kept apart and survives damaged data", () => {
	assert.deepStrictEqual(E.parseRecord(null), { score: 0, depth: 0 });
	assert.deepStrictEqual(E.parseRecord("nonsense"), { score: 0, depth: 0 });
	assert.deepStrictEqual(E.parseRecord('{"score":120,"depth":4}'), { score: 120, depth: 4 });
	const r = E.updateRecord({ score: 100, depth: 6 }, 150, 4);
	assert.deepStrictEqual(r, { score: 150, depth: 6, beaten: true });
	assert.strictEqual(E.updateRecord({ score: 100, depth: 6 }, 90, 9).beaten, false);
});
