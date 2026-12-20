// Run with: node --test test/
const test = require("node:test");
const assert = require("node:assert");
const L = require("../lib/levels.js");

const G = L.GRID;
const FULL_W = (G.right - G.left) / G.columns;
const FULL_H = FULL_W / G.aspect;

test("every level parses and has blocks", () => {
	assert.ok(L.LEVELS.length >= 7);
	L.LEVELS.forEach((lv) => {
		const out = L.layout(lv);
		assert.ok(out.blocks.length > 0, lv.name);
	});
});

test("cell characters map to the right block types", () => {
	assert.strictEqual(L.parseCell(".", 0), null);
	assert.deepStrictEqual(L.parseCell("#", 3), { typeBlock: 1, colourRow: 3, hits: 1 });
	assert.strictEqual(L.parseCell("c", 7).colourRow, 2);
	assert.strictEqual(L.parseCell("g", 0).typeBlock, 3);
	assert.strictEqual(L.parseCell("3", 0).hits, 3);
	assert.strictEqual(L.parseCell("X", 0).hits, Infinity);
	assert.throws(() => L.parseCell("?", 0));
});

test("blocks have a fixed size and a 2:1 cell, whatever the number of columns", () => {
	const narrow = L.layout({ rows: ["###"] });
	const wide = L.layout({ rows: ["#############"] });
	assert.strictEqual(narrow.scale, 1);
	assert.strictEqual(wide.scale, 1);
	assert.ok(Math.abs(narrow.cellW - FULL_W) < 1e-12);
	assert.ok(Math.abs(wide.cellW - FULL_W) < 1e-12);
	assert.ok(Math.abs(narrow.cellW / narrow.cellH - G.aspect) < 1e-12);
	assert.ok(Math.abs(narrow.blocks[0].hx - (FULL_W / 2 - G.gap)) < 1e-12);
});

test("a pattern that does not fit is scaled uniformly", () => {
	const tooWide = L.layout({ rows: ["#".repeat(26)] });
	assert.ok(Math.abs(tooWide.scale - 0.5) < 1e-12);
	assert.ok(Math.abs(tooWide.cellW / tooWide.cellH - G.aspect) < 1e-12, "not deformed");
	const tooTall = L.layout({ rows: Array(28).fill("#") });
	assert.ok(Math.abs(tooTall.scale - 0.5) < 1e-12);
	assert.ok(Math.abs(tooTall.cellW / tooTall.cellH - G.aspect) < 1e-12, "not deformed");
});

test("no block lies outside the field or overlaps another", () => {
	const cases = L.LEVELS.concat(L.ORIGINAL, [{ rows: ["#".repeat(30)] }, { rows: Array(30).fill("#".repeat(20)) }]);
	cases.forEach((lv) => {
		const bs = L.layout(lv).blocks;
		bs.forEach((b) => {
			assert.ok(b.cx - b.hx >= G.left - 1e-9 && b.cx + b.hx <= G.right + 1e-9, "inside left/right");
			assert.ok(b.cy + b.hy <= G.top + 1e-9, "below the top");
			assert.ok(b.cy - b.hy > -0.6, "well above the bar");
		});
		for (let i = 0; i < bs.length; i++) {
			for (let j = i + 1; j < bs.length; j++) {
				const a = bs[i], b = bs[j];
				const apart = Math.abs(a.cx - b.cx) >= a.hx + b.hx - 1e-9 || Math.abs(a.cy - b.cy) >= a.hy + b.hy - 1e-9;
				assert.ok(apart, "blocks " + i + " and " + j + " overlap");
			}
		}
	});
});

test("levels are symmetric left to right (they look designed)", () => {
	L.LEVELS.forEach((lv) => {
		lv.rows.forEach((r) => {
			const mirrored = r.split("").reverse().join("");
			const shape = (s) => s.replace(/[^.]/g, "#");
			assert.strictEqual(shape(r), shape(mirrored), lv.name + ": " + r);
		});
	});
});

test("every level has at least one breakable block", () => {
	L.LEVELS.forEach((lv) => {
		const breakable = L.layout(lv).blocks.filter((b) => b.hits !== Infinity);
		assert.ok(breakable.length > 0, lv.name);
	});
});

// the flood fill lives in lib/endless.js, shared with the endless generator
const unreachable = (lv) => require("../lib/endless.js").unreachable(lv.rows);

test("every breakable block can be reached around the indestructible ones", () => {
	L.LEVELS.forEach((lv) => {
		assert.deepStrictEqual(unreachable(lv).map((b) => b.row + "," + b.column), [], lv.name);
	});
});

test("the Original theme plays the two levels of 2021: the wall, then the surprise", () => {
	assert.deepStrictEqual(L.ORIGINAL.map((lv) => lv.name), ["Wall", "Surprise"]);
	assert.deepStrictEqual(L.ORIGINAL[0].rows, L.LEVELS[0].rows);
	const surprise = L.ORIGINAL[1].rows;
	// every cell of the 2021 map is two blocks stacked, and every block breaks with one hit
	for (let i = 0; i < surprise.length; i += 2) assert.strictEqual(surprise[i], surprise[i + 1]);
	L.ORIGINAL.forEach((lv) => {
		assert.ok(L.layout(lv).blocks.every((b) => b.hits === 1), lv.name);
		assert.deepStrictEqual(unreachable(lv), [], lv.name);
	});
});

test("the reachability check does catch a walled-off block", () => {
	assert.strictEqual(unreachable({ rows: ["XXX", "X#X", "XXX"] }).length, 1);
	assert.strictEqual(unreachable({ rows: ["#.#", "XXX", "..."] }).length, 2);
	assert.strictEqual(unreachable({ rows: ["#.#", "X.X", "..."] }).length, 0);
});

test("the levels introduce the mechanics in order", () => {
	const kinds = (lv) => {
		const s = lv.rows.join("");
		return { two: /2/.test(s), three: /3/.test(s), steel: /X/.test(s) };
	};
	const firstWith = (k) => L.LEVELS.findIndex((lv) => kinds(lv)[k]);
	assert.ok(firstWith("two") > 0, "plain blocks come first");
	assert.ok(firstWith("steel") > firstWith("two"), "indestructible after resistant");
	assert.ok(firstWith("three") > firstWith("steel"), "3-hit after indestructible");
});
