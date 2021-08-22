// Run with: node --test test/
const test = require("node:test");
const assert = require("node:assert");
const P = require("../lib/powerups.js");

test("catalog rows are valid and ids are unique", () => {
	const ids = new Set();
	for (const e of P.CATALOG) {
		assert.ok(!ids.has(e.id), "duplicate id " + e.id);
		ids.add(e.id);
		assert.ok(e.name && typeof e.good === "boolean" && e.weight > 0 && e.duration >= 0);
		assert.ok(P.SYMBOLS.includes(e.symbol), "symbol " + e.symbol);
		assert.ok(e.effects.length > 0);
		for (const f of e.effects) {
			if (f.action) assert.ok(P.ACTIONS.includes(f.action));
			else {
				assert.ok(f.param in P.PARAMS && (f.op === "mul" || f.op === "add") && typeof f.value === "number");
				assert.ok(e.duration > 0, "a parameter modifier needs a duration");
			}
		}
		assert.ok(!("color" in e), "the colour comes only from good");
	}
});

test("colour comes only from good", () => {
	for (const e of P.CATALOG) {
		assert.strictEqual(P.colorOf(e), e.good ? P.COLORS.good : P.COLORS.bad);
		assert.strictEqual(P.cssColorOf(e), e.good ? P.COLORS_CSS.good : P.COLORS_CSS.bad);
	}
	const [r, g] = P.COLORS.good, [r2, g2] = P.COLORS.bad;
	assert.ok(g > r && r2 > g2);
});

test("a downgrade uses the opposite symbol of its upgrade", () => {
	let pairs = 0;
	for (const e of P.CATALOG) {
		if (!e.opposite) continue;
		const o = P.byId(e.opposite);
		assert.ok(o && o.opposite === e.id);
		assert.notStrictEqual(o.good, e.good);
		assert.strictEqual(P.OPPOSITE[e.symbol], o.symbol);
		pairs++;
	}
	assert.strictEqual(pairs, 4);
});

test("modifiers stack and expire on their own", () => {
	const m = P.createModifiers();
	assert.strictEqual(m.value("ballSpeed", 10), 10);
	m.add("fast");
	assert.ok(Math.abs(m.value("ballSpeed", 10) - 12) < 1e-9);
	m.tick(5);
	m.add("fast");
	assert.ok(Math.abs(m.value("ballSpeed", 10) - 14.4) < 1e-9);
	m.add("slow");
	assert.ok(Math.abs(m.value("ballSpeed", 10) - 11.52) < 1e-9);
	assert.strictEqual(m.active().length, 3);
	assert.strictEqual(m.tick(7.5), true);          // the first fast ran out (12 s)
	assert.ok(Math.abs(m.value("ballSpeed", 10) - 9.6) < 1e-9);
	assert.strictEqual(m.tick(100), true);
	assert.strictEqual(m.value("ballSpeed", 10), 10);
	assert.strictEqual(m.active().length, 0);
});

test("values stay inside the limits of the parameter", () => {
	const m = P.createModifiers();
	for (let i = 0; i < 5; i++) m.add("wide");
	assert.ok(Math.abs(m.value("barWidth", 0.2) - 0.5) < 1e-9);
	m.clear();
	for (let i = 0; i < 9; i++) m.add("short");
	assert.ok(Math.abs(m.value("barWidth", 0.2) - 0.08) < 1e-9);
});

test("instant power-ups keep no modifier; catch is a timed flag", () => {
	const m = P.createModifiers();
	assert.strictEqual(m.add("multiball"), 0);
	assert.strictEqual(m.add("life"), 0);
	assert.strictEqual(m.list.length, 0);
	assert.strictEqual(m.value("catch", 0), 0);
	m.add("catch");
	assert.ok(m.value("catch", 0) > 0);
	assert.deepStrictEqual(m.active().map(a => a.id), ["catch"]);
	assert.throws(() => m.add("nope"));
});

test("active() reports remaining time and the data the interface needs", () => {
	const m = P.createModifiers();
	m.add("wide");
	m.tick(2);
	assert.deepStrictEqual(m.active(), [{ id: "wide", name: "Wide bar", good: true, symbol: "out", remaining: 10, duration: 12 }]);
});

test("weighted pick follows the weights with a seeded generator", () => {
	let s = 12345;
	const rand = () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; };
	const n = 20000, count = {};
	for (let i = 0; i < n; i++) { const id = P.pick(rand); count[id] = (count[id] || 0) + 1; }
	const total = P.CATALOG.reduce((a, e) => a + e.weight, 0);
	for (const e of P.CATALOG) {
		const expected = n * e.weight / total;
		assert.ok(Math.abs(count[e.id] - expected) < 4 * Math.sqrt(expected), e.id + " " + count[e.id] + " vs " + expected);
	}
	assert.strictEqual(P.pick(() => 0), P.CATALOG[0].id);
	assert.strictEqual(P.pick(() => 0.999999999), P.CATALOG[P.CATALOG.length - 1].id);
	const life = P.byId("life"), maxW = Math.max(...P.CATALOG.map(e => e.weight));
	assert.ok(life.weight < maxW / 3, "the extra life is rare");
});
