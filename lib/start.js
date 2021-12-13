// Start of the game, run once every script above it has loaded (all scripts are deferred, in document order).
// Without WebGL 2 nothing can run: the notice explains it and the page stops loading.
var canvas = document.getElementById("arkanoid-canvas");
const gl = canvas.getContext("webgl2");
if (!gl) {
    // nothing below can run without WebGL 2: show the notice and stop loading the page
    document.getElementById("no-webgl").hidden = false;
    canvas.style.display = "none";
    window.stop();
} else {
    setup.init();
    // levels are in lib/levels.js
    // ?seed=abc123 opens the endless mode with that seed (lib/endless.js)
    var urlSeed = Endless.seedFromSearch(location.search);
    var game = new Arkanoid(0, Sim.FIELD.velocityBall, Sim.FIELD.velocityBar, urlSeed ? { mode: "endless", seed: urlSeed } : undefined);
    game.play();
    // a lost context (GPU reset, a phone short of memory) draws nothing: pause, say so, reload when it
    // comes back, since every buffer, texture and program would have to be made again
    canvas.addEventListener("webglcontextlost", function (e) {
        e.preventDefault();
        if (!game.isOver()) game.pause();
        document.getElementById("gl-lost").hidden = false;
    });
    canvas.addEventListener("webglcontextrestored", function () { location.reload(); });
}
