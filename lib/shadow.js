// Shadow mapping maths as pure functions (no WebGL, no DOM): the orthographic light matrix that fits the
// arena, so it runs in the browser and under Node for the tests. Matrices are row-major like lib/utils.js
// (a point is transformed as M * v; upload them with utils.transposeMatrix).
(function (root) {
	"use strict";

	// Region that can hold shadow casters, in world units: the field (-1..1) with the walls (z up to 0.4),
	// the floor under it (z = -0.105) and some room below the bar where power-ups and debris fall.
	var BOX = { min: [-1.06, -1.4, -0.12], max: [1.06, 1.08, 0.42] };
	// extra room in the light's view, in world units: the sides, and towards the sun so a caster that
	// rises a little over the box is not clipped by the near plane
	var SIDE_MARGIN = 0.03;
	var SUN_MARGIN = 0.4;

	function normalize(v) {
		var l = Math.hypot(v[0], v[1], v[2]) || 1;
		return [v[0] / l, v[1] / l, v[2] / l];
	}
	function cross(a, b) {
		return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
	}
	function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }

	function corners(box) {
		var out = [];
		for (var i = 0; i < 8; i++) {
			out.push([i & 1 ? box.max[0] : box.min[0], i & 2 ? box.max[1] : box.min[1], i & 4 ? box.max[2] : box.min[2]]);
		}
		return out;
	}

	// light view-projection fitted to the box. dir: direction the light travels (like l_dir).
	// Returns { matrix (row-major 4x4, world -> clip, z in -1..1), width, height } where width and
	// height are the world size of the fitted rectangle (to know how big a texel is in the world).
	function lightMatrix(dir, box, margin) {
		box = box || BOX;
		var m = margin === undefined ? SIDE_MARGIN : margin;
		var d = normalize(dir);
		// any "up" that is not parallel to the light
		var up = Math.abs(d[2]) > 0.99 ? [0, 1, 0] : [0, 0, 1];
		var right = normalize(cross(d, up));
		var upv = cross(right, d);
		var lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
		corners(box).forEach(function (p) {
			var q = [dot(right, p), dot(upv, p), dot(d, p)];
			for (var k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], q[k]); hi[k] = Math.max(hi[k], q[k]); }
		});
		lo[0] -= m; hi[0] += m; lo[1] -= m; hi[1] += m;
		lo[2] -= SUN_MARGIN; hi[2] += m;
		var wx = hi[0] - lo[0], wy = hi[1] - lo[1], wz = hi[2] - lo[2];
		var row = function (axis, k, lo_, w) {
			return [2 * axis[0] / w, 2 * axis[1] / w, 2 * axis[2] / w, -(2 * lo_ / w) - 1];
		};
		var matrix = [].concat(
			row(right, 0, lo[0], wx),
			row(upv, 1, lo[1], wy),
			row(d, 2, lo[2], wz),
			[0, 0, 0, 1]
		);
		return { matrix: matrix, width: wx, height: wy, depth: wz };
	}

	// applies a row-major 4x4 to a point
	function transform(m, p) {
		return [
			m[0] * p[0] + m[1] * p[1] + m[2] * p[2] + m[3],
			m[4] * p[0] + m[5] * p[1] + m[6] * p[2] + m[7],
			m[8] * p[0] + m[9] * p[1] + m[10] * p[2] + m[11],
		];
	}

	// strength limits: 0 is no shadow, MAX_STRENGTH leaves at least 20% of the sun in the dark parts
	var MAX_STRENGTH = 0.8;
	var DEFAULT_STRENGTH = 0.4;
	function clampStrength(v) { return Math.min(MAX_STRENGTH, Math.max(0, v)); }

	// shadow map size: smaller on phones and small screens (shortSide: the shorter side of the screen in CSS pixels,
	// screen.width and screen.height)
	function mapSize(shortSide, maxTexture) {
		var s = shortSide < 700 ? 1024 : 2048;
		return Math.min(s, maxTexture || s);
	}

	var api = {
		BOX: BOX, MAX_STRENGTH: MAX_STRENGTH, DEFAULT_STRENGTH: DEFAULT_STRENGTH,
		lightMatrix: lightMatrix, transform: transform, clampStrength: clampStrength, mapSize: mapSize,
	};
	if (typeof module !== "undefined" && module.exports) module.exports = api;
	else root.Shadow = api;
})(typeof window !== "undefined" ? window : this);
