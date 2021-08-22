var input = {
    // keys typed in a text field (the seed) belong to the field: they never reach the game, the menu or the controls
    typing(e) {
        var t = e.target;
        return !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable);
    },
    keyUp(e) {
        // releasing is always safe, and ends a movement that started outside a field
        game.keyUp(e)
    },
    keyDown(e) {
        if (input.typing(e)) return;
        // the keys bound in lib/keys.js drive the game; letters and numbers the camera, lights and tools
        // (a game key is never one of those: the key rebinding refuses them)
        if (Keys.actionNow(e.code)) e.preventDefault();
        game.keyDown(e);
        if (typeof controls !== "undefined") controls.handle(e);
    },
};

// touch gestures are in lib/touch.js
window.addEventListener("keydown", input.keyDown, false);
window.addEventListener("keyup", input.keyUp, false);
// a key released while the window had no focus never sends keyup
window.addEventListener("blur", function () { game.releaseKeys(); game.autoPause(); }, false);
// a hidden tab pauses too (only while playing)
document.addEventListener("visibilitychange", function () { if (document.hidden) game.autoPause(); }, false);
