// Touch controls for the game, in two modes (menu: "Touch controls"):
// - follow: drag and the bar chases the finger (at most at the keyboard speed,
//   so touch is not faster than the arrows and the bar never jumps through the ball);
// - hold: keep the finger down, the bar moves towards that side of the screen,
//   faster the farther the finger is from the vertical centre line; a central
//   dead zone stops it.
// Before the launch, swipe up: the direction of the swipe is the launch angle.
// The aim follows the swipe while dragging; going back below the start cancels it.
// A tap does nothing.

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
	MOVE_DECIDE: 12,     // pixels: movement needed to tell a swipe from a bar gesture
	SWIPE_MIN: 40,       // pixels: shortest swipe that launches
	SWIPE_SPEED: 0.15,   // pixels per ms: the swipe must reach this upward speed at least once
	DEAD_ZONE: 0.08,     // hold mode: share of the screen width around the centre that stops the bar
	FULL_SPEED: 0.75,    // hold mode: distance from the centre (share of half width) for full speed
	STORAGE_KEY: "arkanoid.touchMode",

	setting: "follow",   // "follow" or "hold"
	id: null,
	x0: 0, y0: 0, t0: 0,
	gesture: null,       // null (undecided), "bar" or "swipe"
	cancelled: false,
	peak: 0,             // fastest upward speed seen in this gesture (pixels per ms)
	lastY: 0, lastT: 0,
	angle0: 90,          // aim before the swipe, restored when it is cancelled

	start: function (e) {
		e.preventDefault();
		if (touch.id !== null) return;
		var t = e.changedTouches[0];
		touch.id = t.identifier;
		touch.x0 = t.clientX; touch.y0 = t.clientY; touch.t0 = Date.now();
		touch.gesture = null;
		touch.cancelled = false;
		touch.peak = 0;
		touch.lastY = t.clientY; touch.lastT = touch.t0;
		touch.angle0 = game.ballAngle;
		// holding steers right away, before the gesture is known
		if (touch.setting === "hold") touch.steer(t.clientX);
	},
	move: function (e) {
		e.preventDefault();
		var t = touch.find(e.changedTouches);
		if (!t) return;
		var dx = t.clientX - touch.x0, up = touch.y0 - t.clientY;
		// peak upward speed: a pause to aim before lifting the finger still launches
		var now = Date.now();
		if (now > touch.lastT) touch.peak = Math.max(touch.peak, (touch.lastY - t.clientY) / (now - touch.lastT));
		touch.lastY = t.clientY; touch.lastT = now;
		if (touch.gesture === null && Math.hypot(dx, up) > touch.MOVE_DECIDE) {
			// a clear upward movement before the launch is a swipe, anything else moves the bar
			touch.gesture = (touch.canSwipe() && up > Math.abs(dx) * 0.8) ? "swipe" : "bar";
			if (touch.gesture === "swipe") touch.stopBar();
		}
		if (touch.gesture === "swipe") touch.swipe(dx, up);
		else if (touch.setting === "hold") touch.steer(t.clientX);
		else if (touch.gesture === "bar") game.touchBarX = Math.max(-1, Math.min(1, screenToField(t.clientX, t.clientY)[0]));
	},
	end: function (e) {
		e.preventDefault();
		var t = touch.find(e.changedTouches);
		if (!t) return;
		var dx = t.clientX - touch.x0, up = touch.y0 - t.clientY;
		var launch = e.type === "touchend" && touch.gesture === "swipe" && !touch.cancelled && up > 0 &&
			Math.hypot(dx, up) >= touch.SWIPE_MIN && touch.peak >= touch.SWIPE_SPEED && touch.canSwipe();
		if (touch.gesture === "swipe" && !launch) touch.setAim(touch.angle0);
		touch.id = null;
		touch.gesture = null;
		touch.stopBar();
		if (launch) game.keyDown({ code: Keys.current.launch });
	},
	find: function (list) {
		for (var i = 0; i < list.length; i++) if (list[i].identifier === touch.id) return list[i];
		return null;
	},
	stopBar: function () {
		game.touchBarX = null;
		game.touchSteer = null;
		game.updateMoves();
	},
	// hold mode: speed from the distance to the vertical centre line, eased
	steer: function (cx) {
		var rect = canvas.getBoundingClientRect();
		var d = (cx - (rect.left + rect.width / 2)) / (rect.width / 2);
		var a = Math.abs(d), dz = touch.DEAD_ZONE;
		if (a <= dz) { game.touchSteer = 0; return; }
		var k = Math.min(1, (a - dz) / (touch.FULL_SPEED - dz));
		game.touchSteer = Math.sign(d) * k * k * (3 - 2 * k);
	},
	// a swipe up launches the ball, or lets go of a ball the bar caught
	canSwipe: function () { return game.state === "Starting" || (game.state === "Playing" && game.hasCaught()); },
	// the swipe direction on screen is the launch angle; back below the start cancels
	swipe: function (dx, up) {
		touch.cancelled = up <= 0;
		if (touch.cancelled) { touch.setAim(touch.angle0); return; }
		touch.setAim(Math.atan2(up, dx) * 180 / Math.PI);
	},
	// same limits as the arrow keys
	setAim: function (deg) {
		// a caught ball leaves in the direction it was bouncing: no aiming; the autopilot aims by itself
		if (game.state !== "Starting" || game.autopilot) return;
		game.ballAngle = Math.max(21, Math.min(159, deg));
		game.ball.direction = normalizeVector([Math.cos(utils.degToRad(game.ballAngle)), Math.sin(utils.degToRad(game.ballAngle)), 0]);
		game.arrow.updateLocal();
	},
	setMode: function (mode) {
		touch.setting = mode === "hold" ? "hold" : "follow";
		try { localStorage.setItem(touch.STORAGE_KEY, touch.setting); } catch (err) { /* private mode */ }
		$(".touch-option").removeClass("active");
		$('.touch-option[data-mode="' + touch.setting + '"]').addClass("active");
		// the help text depends on the mode
		if (typeof help !== "undefined" && help.el) {
			help.el.remove();
			help.build();
		}
	},
};

(function () {
	var saved = null;
	try { saved = localStorage.getItem(touch.STORAGE_KEY); } catch (err) { /* private mode */ }
	if (saved === "hold") touch.setting = "hold";
	$('.touch-option[data-mode="' + touch.setting + '"]').addClass("active");
	$(".touch-option").click(function () { touch.setMode($(this).attr("data-mode")); });
})();

canvas.addEventListener("touchstart", touch.start, { passive: false });
canvas.addEventListener("touchmove", touch.move, { passive: false });
canvas.addEventListener("touchend", touch.end, { passive: false });
canvas.addEventListener("touchcancel", touch.end, { passive: false });
// no long-press menu on the field
canvas.addEventListener("contextmenu", function (e) { e.preventDefault(); });
