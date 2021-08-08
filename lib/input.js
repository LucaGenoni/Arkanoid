var input = {
    keyUp(e) {
        game.keyUp(e)
    },
    keyDown(e) {
        // arrows, Space and Esc drive the game; letters and numbers the camera, lights and tools
        game.keyDown(e);
        if (typeof controls !== "undefined") controls.handle(e);
    },
};

// touch gestures are in lib/touch.js
window.addEventListener("keydown", input.keyDown, false);
window.addEventListener("keyup", input.keyUp, false);
// a key released while the window had no focus never sends keyup
window.addEventListener("blur", function () { game.releaseKeys(); }, false);
