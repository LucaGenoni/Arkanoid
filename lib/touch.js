// Touch controls for the game.
// Drag in the lower half: the bar chases the finger (at most at the keyboard speed,
// so touch is not faster than the arrows and the bar never jumps through the ball).
// Before the launch, drag in the upper half: the ball aims at the finger.
// A short tap without dragging launches the ball.

// point of the field plane (z = 0) under a screen position
function screenToField(cx, cy) {
	var rect = canvas.getBoundingClientRect();
	var nx = (cx - rect.left) / rect.width * 2 - 1;
	var ny = 1 - (cy - rect.top) / rect.height * 2;
	var inv = utils.invertMatrix(space.getVP());
	var unproject = function (z) {
		var p = [nx, ny, z, 1], o = [0, 0, 0, 0];
		for (var r = 0; r < 4; r++) o[r] = inv[r * 4] * p[0] + inv[r * 4 + 1] * p[1] + inv[r * 4 + 2] * p[2] + inv[r * 4 + 3] * p[3];
		return [o[0] / o[3], o[1] / o[3], o[2] / o[3]];
	};
	var a = unproject(-1), b = unproject(1);
	var t = a[2] / (a[2] - b[2]);
	return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

var touch = {
	TAP_MOVE: 10,     // pixels: more than this is a drag
	TAP_TIME: 350,    // ms: longer than this is not a tap
	id: null,
	x0: 0, y0: 0, t0: 0,
	moved: false,
	mode: null,       // "bar" or "aim"

	start: function (e) {
		e.preventDefault();
		if (touch.id !== null) return;
		var t = e.changedTouches[0];
		touch.id = t.identifier;
		touch.x0 = t.clientX; touch.y0 = t.clientY; touch.t0 = Date.now();
		touch.moved = false;
		touch.mode = (game.state === "Starting" && t.clientY < window.innerHeight * 0.5) ? "aim" : "bar";
	},
	move: function (e) {
		e.preventDefault();
		var t = touch.find(e.changedTouches);
		if (!t) return;
		if (!touch.moved && Math.hypot(t.clientX - touch.x0, t.clientY - touch.y0) > touch.TAP_MOVE) touch.moved = true;
		if (!touch.moved) return;
		var p = screenToField(t.clientX, t.clientY);
		if (touch.mode === "aim") touch.aim(p);
		else game.touchBarX = Math.max(-1, Math.min(1, p[0]));
	},
	end: function (e) {
		e.preventDefault();
		var t = touch.find(e.changedTouches);
		if (!t) return;
		var tap = !touch.moved && Date.now() - touch.t0 < touch.TAP_TIME;
		touch.id = null;
		game.touchBarX = null;
		game.updateMoves();
		if (tap && game.state === "Starting") game.keyDown({ code: "Space" });
	},
	find: function (list) {
		for (var i = 0; i < list.length; i++) if (list[i].identifier === touch.id) return list[i];
		return null;
	},
	// the ball aims at the finger, inside the same limits as the arrow keys
	aim: function (p) {
		var b = game.ball.center;
		var deg = Math.atan2(p[1] - b[1], p[0] - b[0]) * 180 / Math.PI;
		if (deg < 0) deg = deg < -90 ? 180 : 0;
		game.ballAngle = Math.max(21, Math.min(159, deg));
		game.ball.direction = normalizeVector([Math.cos(utils.degToRad(game.ballAngle)), Math.sin(utils.degToRad(game.ballAngle)), 0]);
		game.arrow.updateLocal();
	},
};

canvas.addEventListener("touchstart", touch.start, { passive: false });
canvas.addEventListener("touchmove", touch.move, { passive: false });
canvas.addEventListener("touchend", touch.end, { passive: false });
canvas.addEventListener("touchcancel", touch.end, { passive: false });
// no long-press menu on the field
canvas.addEventListener("contextmenu", function (e) { e.preventDefault(); });
