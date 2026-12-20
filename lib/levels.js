// Levels as data, and the pure layout code that turns them into blocks of fixed size.
// No WebGL and no globals of the game: it runs in the browser and under Node for the tests.
//
// A level is a list of rows, from the top of the field down, one character per cell:
//   .        empty cell
//   #        normal block, coloured by its row (theme row colours)
//   a b c d e  normal block with theme row colour 0..4
//   s g m    normal block with the theme silver / gold / special colour
//   2 3      block that takes 2 or 3 hits; it darkens at every hit (colour of its row)
//   X        indestructible steel block: the ball bounces off it and it never breaks. It does not
//            count for clearing the level, and every breakable block must stay reachable
//            around the X blocks (test/levels.test.js checks it)
(function (root) {
	"use strict";

	// field area where blocks may go (inside the walls, above the bar)
	var GRID = {
		left: -0.95, right: 0.95,   // usable width 1.9
		top: 0.9,                   // top edge of the first row
		columns: 13,                // cells across at full size
		maxRows: 14,                // rows that fit before the pattern gets scaled down
		aspect: 2,                  // cell width / cell height
		gap: 0.008,                 // empty space on each side of a block
	};

	var COLOURS = { a: 0, b: 1, c: 2, d: 3, e: 4 };
	var SPECIAL = { s: 2, g: 3, m: 4 };   // typeBlock values the game colours as silver/gold/special

	// The levels teach one mechanic at a time: plain blocks, then 2-hit blocks, then
	// indestructible blocks, then 3-hit blocks, then everything together.
	var LEVELS = [
		{
			name: "Wall",
			rows: [
				".............",
				".............",
				".............",
				"...#######...",
				"...#######...",
				"...#######...",
			],
		},
		{
			name: "Diamond",
			rows: [
				"......a......",
				".....bbb.....",
				"....ccccc....",
				"...ddddddd...",
				"..eeeeeeeee..",
				"...ddddddd...",
				"....ccccc....",
				".....bbb.....",
				"......a......",
			],
		},
		{
			name: "Bridges",
			rows: [
				"#############",
				"#############",
				"22...###...22",
				"22...###...22",
				"22...###...22",
				".............",
				"aaa.aaaaa.aaa",
				"aaa.aaaaa.aaa",
			],
		},
		{
			name: "Gates",
			rows: [
				"ccccccccccccc",
				"bbbbbbbbbbbbb",
				"XX.2222222.XX",
				"XX.aaaaaaa.XX",
				"XX.aaaaaaa.XX",
			],
		},
		{
			name: "Towers",
			rows: [
				"3.3.3.3.3.3.3",
				"2.2.2.2.2.2.2",
				"d.d.d.d.d.d.d",
				"d.d.d.d.d.d.d",
			],
		},
		{
			name: "Waves",
			rows: [
				"22...bbb...22",
				"..ccc...ccc..",
				"dd...XXX...dd",
				"..222...222..",
				"ee...eee...ee",
				"..aaa...aaa..",
				"bb...bbb...bb",
				"..ccc...ccc..",
				"dd...ddd...dd",
				"..eee...eee..",
			],
		},
		{
			name: "Little monster",
			rows: [
				// an original one-eyed blob with an antenna and stubby steel feet
				"......g......",
				"......s......",
				"....sssss....",
				"...sssssss...",
				"..sssmmmsss..",
				"..ssmm.mmss..",
				"..sss333sss..",
				"..sssssssss..",
				"...s.sss.s...",
				"...sssssss...",
				"..XX.....XX..",
			],
		},
		{
			name: "Fortress",
			rows: [
				"g.g.g.g.g.g.g",
				"sssssssssssss",
				"X#####.#####X",
				"X#2#2#.#2#2#X",
				"X#222222222#X",
				"X#2##...##2#X",
				"X#3##...##3#X",
				"X#222222222#X",
				"XsssssssssssX",
				"mm.mm.m.mm.mm",
			],
		},
	];

	// The two levels of the game as it was at the 2021 exam, played with the Original theme (mode "original").
	// The first is the wall of 2021. The second, the surprise of 2021, is its map as it was: every cell of the
	// 2021 map became two blocks stacked, so each pixel of the drawing is two rows here.
	var ORIGINAL = [
		{
			name: "Wall",
			rows: LEVELS[0].rows.slice(),
		},
		{
			name: "Surprise",
			rows: [
				"...g.....g...",
				"...g.....g...",
				"....g...g....",
				"....g...g....",
				"...sssssss...",
				"...sssssss...",
				"..ssmsssmss..",
				"..ssmsssmss..",
				".sssssssssss.",
				".sssssssssss.",
				".s.sssssss.s.",
				".s.sssssss.s.",
				".s.s.....s.s.",
				".s.s.....s.s.",
				"....ss.ss....",
				"....ss.ss....",
			],
		},
	];

	// one cell character -> block description, or null for an empty cell
	function parseCell(c, row) {
		if (c === "." || c === " ") return null;
		if (c === "#") return { typeBlock: 1, colourRow: row, hits: 1 };
		if (c in COLOURS) return { typeBlock: 1, colourRow: COLOURS[c], hits: 1 };
		if (c in SPECIAL) return { typeBlock: SPECIAL[c], colourRow: row, hits: 1 };
		if (c === "2" || c === "3") return { typeBlock: 1, colourRow: row, hits: Number(c) };
		if (c === "X") return { typeBlock: 1, colourRow: row, hits: Infinity };
		throw new Error("unknown level character '" + c + "'");
	}

	// level -> blocks with centre and half extents in field space
	function layout(level, grid) {
		grid = grid || GRID;
		var rows = level.rows;
		if (!rows || rows.length === 0) throw new Error("level without rows");
		var cols = 0;
		rows.forEach(function (r) { cols = Math.max(cols, r.length); });
		var fullW = (grid.right - grid.left) / grid.columns;
		var fullH = fullW / grid.aspect;
		// too wide or too tall: shrink every cell by the same factor, never deform
		var scale = Math.min(1, grid.columns / cols, grid.maxRows / rows.length);
		var cellW = fullW * scale, cellH = fullH * scale;
		var blocks = [];
		rows.forEach(function (r, ri) {
			for (var ci = 0; ci < r.length; ci++) {
				var cell = parseCell(r[ci], ri);
				if (!cell) continue;
				cell.cx = (ci - (cols - 1) / 2) * cellW;
				cell.cy = grid.top - (ri + 0.5) * cellH;
				cell.hx = cellW / 2 - grid.gap;
				cell.hy = cellH / 2 - grid.gap;
				cell.column = ci;
				cell.row = ri;
				blocks.push(cell);
			}
		});
		return { blocks: blocks, scale: scale, cellW: cellW, cellH: cellH, columns: cols, rows: rows.length };
	}

	var api = { GRID: GRID, LEVELS: LEVELS, ORIGINAL: ORIGINAL, layout: layout, parseCell: parseCell };
	if (typeof module !== "undefined" && module.exports) module.exports = api;
	else root.Levels = api;
})(this);
