// Help overlay: how to play and how to reach camera, lights and lab.
// Opened from the "?" button or the ? key.

var help = {
	isTouch: window.matchMedia("(pointer: coarse)").matches || "ontouchstart" in window,
	el: null,

	// the rows of "how to play" as HTML, with the keys as they are bound now
	rowsHtml: function () {
		var n = Keys.nameOf;
		var hold = typeof touch !== "undefined" && touch.setting === "hold";
		var rows = help.isTouch ? [
			hold ? ["Hold left or right", "the bar moves that way; farther from the centre is faster"]
				: ["Drag", "the bar follows your finger"],
			["Swipe up", "launch the ball, or let go of a caught one: the swipe direction is the launch angle (go back down to cancel)"],
			['<span class="material-icons">&#xe8b8;</span>', "menu: pause, themes, touch controls, restart"],
			['<span class="material-icons">&#xe429;</span>', "controls: camera, lights, lab mode, scene graph"],
			['<span class="material-icons">&#xe050;</span>', "sound on or off"],
			['<span class="help-q">?</span>', "this help"],
		] : [
			[n("left") + " " + n("right"), "move the bar"],
			[n("up") + " " + n("down"), "aim the ball, before the launch"],
			[n("launch"), "launch the ball, or let go of a ball the bar caught"],
			[n("menu"), "menu: pause, themes, keys, restart"],
			["Letters, 1-8", "camera, lights, themes, shadows, sound (H lists every key)"],
			["L", "lab mode: live matrices, axes, scene graph"],
			['<span class="material-icons">&#xe429;</span>', "the same controls as buttons"],
			['<span class="material-icons">&#xe050;</span>', "sound on or off (8)"],
			["?", "this help"],
		];
		var html = "";
		rows.forEach(function (r) {
			html += '<div class="help-row"><span class="help-key">' + r[0] + '</span><span>' + r[1] + '</span></div>';
		});
		return html;
	},
	render: function () {
		var html = '<div class="help-card"><div class="help-title">How to play</div>' + help.rowsHtml();
		html += '<div class="help-goal">Break every block. Catch the light green cubes, they help; dodge the dark striped ones, they get in the way.</div>';
		html += '<div class="help-close">' + (help.isTouch ? "Tap anywhere to play" : "Press any key or click to play") + '</div></div>';
		help.el.innerHTML = html;
	},
	build: function () {
		var el = document.createElement("div");
		el.id = "help";
		el.addEventListener("pointerdown", function (e) { e.preventDefault(); help.close(); });
		document.body.appendChild(el);
		help.el = el;
		help.render();
		if (help.isTouch) document.body.classList.add("touch");
	},
	isOpen: function () { return help.el !== null && help.el.classList.contains("open"); },
	open: function () { help.render(); help.el.classList.add("open"); },
	close: function () { help.el.classList.remove("open"); },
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
