// Run with: node --test test/
const test = require("node:test");
const assert = require("node:assert");
const S = require("../lib/shadow.js");

const corners = function (b) {
	const out = [];
	for (let i = 0; i < 8; i++) out.push([i & 1 ? b.max[0] : b.min[0], i & 2 ? b.max[1] : b.min[1], i & 4 ? b.max[2] : b.min[2]]);
	return out;
};

test("every corner of the arena box lands inside the clip volume, whatever the sun azimuth", () => {
	for (let az = 0; az < 360; az += 15) {
		for (const el of [45, 60, 75, 89]) {
			const a = az * Math.PI / 180, e = el * Math.PI / 180;
			const dir = [-Math.cos(e) * Math.cos(a), -Math.cos(e) * Math.sin(a), -Math.sin(e)];
			const L = S.lightMatrix(dir);
			for (const p of corners(S.BOX)) {
				const q = S.transform(L.matrix, p);
				for (const v of q) assert.ok(v >= -1 - 1e-9 && v <= 1 + 1e-9, "az " + az + " el " + el + ": " + q);
			}
		}
	}
});

test("the fit is tight: some corner touches each side of the rectangle (minus the margin)", () => {
	const L = S.lightMatrix([-0.3, -0.45, -0.84], S.BOX, 0);
	const xs = corners(S.BOX).map(p => S.transform(L.matrix, p)[0]);
	assert.ok(Math.abs(Math.min(...xs) + 1) < 1e-9 && Math.abs(Math.max(...xs) - 1) < 1e-9);
});

test("a point further along the light direction has a larger depth", () => {
	const dir = [0.3, -0.5, -0.8];
	const L = S.lightMatrix(dir);
	const p = [0, 0, 0], q = [dir[0] * 0.1, dir[1] * 0.1, dir[2] * 0.1];
	assert.ok(S.transform(L.matrix, q)[2] > S.transform(L.matrix, p)[2]);
});

test("a ball above the floor casts its shadow on the floor, away from the sun", () => {
	// sun at azimuth 0 (towards +x), 45 degrees up: light travels towards -x and down
	const dir = [-Math.SQRT1_2, 0, -Math.SQRT1_2];
	const ball = [0, 0, 0], floorZ = -0.105;
	const t = (floorZ - ball[2]) / dir[2];
	const hit = [ball[0] + dir[0] * t, ball[1] + dir[1] * t, floorZ];
	assert.ok(hit[0] < 0);
	const L = S.lightMatrix(dir);
	// the ball and its shadow point on the floor line up on the same light ray: same x and y in the light view
	const a = S.transform(L.matrix, ball), b = S.transform(L.matrix, hit);
	assert.ok(Math.abs(a[0] - b[0]) < 1e-9 && Math.abs(a[1] - b[1]) < 1e-9);
	assert.ok(a[2] < b[2]);
});

test("a vertical light still gives a valid basis", () => {
	const L = S.lightMatrix([0, 0, -1]);
	assert.ok(L.matrix.every(Number.isFinite));
});

test("strength is limited and the map is smaller on small screens", () => {
	assert.strictEqual(S.clampStrength(2), S.MAX_STRENGTH);
	assert.strictEqual(S.clampStrength(-1), 0);
	assert.strictEqual(S.mapSize(390), 1024);
	assert.strictEqual(S.mapSize(1080), 2048);
	assert.strictEqual(S.mapSize(1080, 1024), 1024);
});
