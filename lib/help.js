// Help overlay: how to play and how to reach camera, lights and lab.
// Opens by itself on the first visit, then from the "?" button or the ? key.

var help = {
	isTouch: window.matchMedia("(pointer: coarse)").matches || "ontouchstart" in window,
	el: null,

	build: function () {
		var el = document.createElement("div");
		el.id = "help";
		var hold = typeof touch !== "undefined" && touch.setting === "hold";
		var rows = help.isTouch ? [
			hold ? ["Hold left or right", "the bar moves that way; farther from the centre is faster"]
				: ["Drag", "the bar follows your finger"],
			["Swipe up", "launch the ball: the swipe direction is the angle (go back down to cancel)"],
			['<span class="material-icons">&#xe8b8;</span>', "menu: pause, themes, touch controls, restart"],
			['<span class="material-icons">&#xe429;</span>', "controls: camera, lights, lab mode, scene graph"],
			['<span class="help-q">?</span>', "this help"],
		] : [
			["&larr; &rarr;", "move the bar"],
			["&uarr; &darr;", "aim the ball, before the launch"],
			["Space", "launch the ball"],
			["Esc", "menu: pause, themes, restart"],
			["Letters, 1-5", "camera, lights, themes (H lists every key)"],
			["L", "lab mode: live matrices, axes, scene graph"],
			['<span class="material-icons">&#xe429;</span>', "the same controls as buttons"],
			["?", "this help"],
		];
		var html = '<div class="help-card"><div class="help-title">How to play</div>';
		rows.forEach(function (r) {
			html += '<div class="help-row"><span class="help-key">' + r[0] + '</span><span>' + r[1] + '</span></div>';
		});
		html += '<div class="help-goal">Break every block. Green capsules help, red ones get in the way: catch or dodge them.</div>';
		html += '<div class="help-close">' + (help.isTouch ? "Tap anywhere to play" : "Press any key or click to play") + '</div></div>';
		el.innerHTML = html;
		el.addEventListener("pointerdown", function (e) { e.preventDefault(); help.close(); });
		document.body.appendChild(el);
		help.el = el;
		if (help.isTouch) document.body.classList.add("touch");
	},
	isOpen: function () { return help.el !== null && help.el.classList.contains("open"); },
	open: function () { help.el.classList.add("open"); },
	close: function () {
		help.el.classList.remove("open");
		try { localStorage.setItem("arkanoid.helpSeen", "1"); } catch (err) { /* private mode */ }
	},
	toggle: function () { if (help.isOpen()) help.close(); else help.open(); },
};

help.build();
// while the overlay is open any key only closes it
window.addEventListener("keydown", function (e) {
	if (!help.isOpen()) return;
	e.preventDefault();
	e.stopImmediatePropagation();
	help.close();
}, true);
(function () {
	var seen = null;
	try { seen = localStorage.getItem("arkanoid.helpSeen"); } catch (err) { /* private mode */ }
	if (!seen) help.open();
})();
