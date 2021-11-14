// Deterministic math: sin, cos, atan, atan2 and hypot built only from + - * / and Math.sqrt, Math.floor,
// Math.abs. Those operations are correctly rounded IEEE-754 doubles in every JavaScript engine, so these
// functions give the same bits on every browser and device, while Math.sin, Math.hypot and friends are
// only approximations whose last bits change between engines. The physics, the auto-player and the level
// generator use this module; drawing and audio can keep Math.*.
// Accuracy: a few units in the last place for |x| up to about 1e5 (the game uses angles below 2 pi).
(function (root) {
	"use strict";

	var PI = Math.PI;
	var HALF_PI = PI / 2;
	var QUARTER_PI = PI / 4;
	var EIGHTH_PI = PI / 8;
	var TWO_OVER_PI = 2 / PI;
	// pi / 2 split in three parts (Cody-Waite): P1 has 33 significant bits, so k * P1 is exact for |k| < 2^20
	var P1 = 1.5707963267341256;
	var P2 = 6.077100506303966e-11;
	var P3 = 2.0222662487959506e-21;
	// tan(pi / 8)
	var TAN_EIGHTH = Math.sqrt(2) - 1;
	// tan(pi / 16), where the atan series takes over
	var TAN_SIXTEENTH = 0.198912367379658;

	// Taylor coefficients, built by divisions so they are the same everywhere:
	// SIN[i] = (-1)^(i+1) / (2i+3)!, COS[i] = (-1)^(i+1) / (2i+2)!, ATAN[i] = (-1)^(i+1) / (2i+3)
	var SIN = [], COS = [], ATAN = [];
	(function () {
		var f = 1;
		for (var n = 2; n <= 19; n++) {
			f = f / n;
			if (n % 2 === 1) SIN.push((((n - 1) / 2) % 2 === 1 ? -1 : 1) * f);
			else COS.push(((n / 2) % 2 === 1 ? -1 : 1) * f);
		}
		for (var k = 0; k < 13; k++) ATAN.push((k % 2 === 0 ? -1 : 1) / (2 * k + 3));
	})();

	// sin(r) and cos(r) for |r| <= pi / 4
	function kernelSin(r) {
		var z = r * r, p = 0;
		for (var i = SIN.length - 1; i >= 0; i--) p = SIN[i] + z * p;
		return r + r * z * p;
	}
	function kernelCos(r) {
		var z = r * r, p = 0;
		for (var i = COS.length - 1; i >= 0; i--) p = COS[i] + z * p;
		return 1 + z * p;
	}

	// x = k * pi / 2 + r with |r| <= pi / 4 (about): returns the quadrant k mod 4 and r
	function reduce(x) {
		var k = Math.floor(x * TWO_OVER_PI + 0.5);
		var r = ((x - k * P1) - k * P2) - k * P3;
		var q = k % 4;
		if (q < 0) q += 4;
		return { q: q, r: r };
	}

	function sin(x) {
		if (x !== x || x === Infinity || x === -Infinity) return NaN;
		if (Math.abs(x) <= QUARTER_PI) return kernelSin(x);
		var a = reduce(x);
		switch (a.q) {
			case 0: return kernelSin(a.r);
			case 1: return kernelCos(a.r);
			case 2: return -kernelSin(a.r);
			default: return -kernelCos(a.r);
		}
	}

	function cos(x) {
		if (x !== x || x === Infinity || x === -Infinity) return NaN;
		if (Math.abs(x) <= QUARTER_PI) return kernelCos(x);
		var a = reduce(x);
		switch (a.q) {
			case 0: return kernelCos(a.r);
			case 1: return -kernelSin(a.r);
			case 2: return -kernelCos(a.r);
			default: return kernelSin(a.r);
		}
	}

	// atan(u) for |u| <= tan(pi / 16), by its series
	function kernelAtan(u) {
		var z = u * u, p = 0;
		for (var i = ATAN.length - 1; i >= 0; i--) p = ATAN[i] + z * p;
		return u + u * z * p;
	}

	function atan(x) {
		if (x !== x || x === 0) return x;   // NaN, and zeros keep their sign
		var sign = x < 0 ? -1 : 1, t = Math.abs(x), base = 0, flip = false;
		if (t > 1) { t = 1 / t; flip = true; }
		// t in [0, 1]: move it next to 0 with atan(t) = pi/4 + atan((t - 1) / (t + 1)) and the same around pi/8
		if (t > TAN_EIGHTH) { base = QUARTER_PI; t = (t - 1) / (t + 1); }
		if (t > TAN_SIXTEENTH) { base += EIGHTH_PI; t = (t - TAN_EIGHTH) / (1 + t * TAN_EIGHTH); }
		else if (t < -TAN_SIXTEENTH) { base -= EIGHTH_PI; t = (t + TAN_EIGHTH) / (1 - t * TAN_EIGHTH); }
		var a = base + kernelAtan(t);
		if (flip) a = HALF_PI - a;
		return sign * a;
	}

	// angle of the point (x, y) in (-pi, pi], like Math.atan2
	function atan2(y, x) {
		if (x !== x || y !== y) return NaN;
		var infX = x === Infinity || x === -Infinity, infY = y === Infinity || y === -Infinity;
		if (infX && infY) return (y < 0 ? -1 : 1) * (x > 0 ? QUARTER_PI : 3 * QUARTER_PI);
		if (x === 0) {
			if (y === 0) return (1 / x < 0) ? (1 / y < 0 ? -PI : PI) : y;   // keeps the signs of the zeros
			return y < 0 ? -HALF_PI : HALF_PI;
		}
		if (infY) return y < 0 ? -HALF_PI : HALF_PI;
		var a = atan(y / x);
		if (x > 0) return a;
		return (y < 0 || (y === 0 && 1 / y < 0)) ? a - PI : a + PI;
	}

	// length of (x, y); no overflow guard, the game works with small numbers
	function hypot(x, y) { return Math.sqrt(x * x + y * y); }

	// degrees -> radians
	function rad(deg) { return deg * PI / 180; }

	var api = { PI: PI, sin: sin, cos: cos, atan: atan, atan2: atan2, hypot: hypot, rad: rad };
	if (typeof module !== "undefined" && module.exports) module.exports = api;
	else root.DMath = api;
})(typeof window !== "undefined" ? window : this);
