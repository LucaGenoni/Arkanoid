//The menu has one way in and one way out, whatever asks for it (Esc or the key bound to the menu, the gear,
//the end screen, the window losing focus): opening it pauses the game, closing it forgets a pending key capture.
function openMenu(){
    var menu = document.getElementById('menu');
    menu.style.display = "block";
    if (!game.isOver()) game.pause();
}

function closeMenu(){
    document.getElementById('menu').style.display = "none";
    if (typeof screens !== "undefined") screens.cancelCapture();
}

//when the page is loaded and everything is ready:
// DOMContentLoaded and not $(document).ready: the scripts are deferred, and jQuery, finding the page already parsed,
// would run this before lib/start.js has created the game. DOMContentLoaded waits for every deferred script.
document.addEventListener("DOMContentLoaded", function(){
    // without WebGL 2 lib/start.js has shown the notice and the game never started: no menus to wire up
    if (!gl) return;

    // theme picker: one button per theme, with a swatch of its colours
    Object.keys(THEMES).forEach(function (key) {
        var t = THEMES[key];
        var stops = [t.ui.accent, t.blocks.rows[0], t.blocks.rows[2], t.ui.accent2].join(", ");
        var btn = $('<button type="button" class="theme-option"></button>')
            .attr("data-theme", key)
            .append($('<span class="theme-swatch"></span>').css("background", "linear-gradient(90deg, " + stops + ")"))
            .append($('<span class="theme-name"></span>').text(t.label));
        btn.click(function () { setTheme(key); });
        if (key === themeName) btn.addClass("active");
        $("#theme-list").append(btn);
    });

    //the icons are buttons for the keyboard; a mouse or touch click gives the focus back to the page, so that
    //Space (the launch key) does not press the icon again
    $("#toolbox .icon-btn").on("click", function(e){ if (e.detail > 0) this.blur(); });

    //on-screen controls (lib/ctlpanel.js) and help overlay (lib/help.js)
    $("#ctl-button").on("click", function(){ ctlPanel.toggle(); });
    $("#help-button").on("click", function(){ help.open(); });

    //The "gear" icon has been pressed during the gameplay: the "Menu" screen is opened
    $("#menu-gear").click(function(){
        openMenu();
    });
    
    //Click on "Resume": close the "Menu" screen
    $("#resume").click(function(){
        closeMenu();
        game.resume();
        return false;
    });

    //Click on Quit while in "Menu" screen: leave this game and start a new one
    $("#quit-menu").click(function(){
        restartGame();
        return false;
    });

    function restartGame(){
        //close every end screen and the menu, whatever is open
        document.getElementById('end-screen').style.display = "none";
        closeMenu();

        //in any case, restart the game creating a new one, from the first level, in the mode chosen in screens.config (lib/screens.js);
        //the HUD (lib/hud.js) notices the new game by itself
        game = new Arkanoid(0, undefined, undefined, screens.gameOptions());
        //the autopilot switch of the menu (lib/screens.js, only with ?autopilot) holds for the new game too
        if (screens.autopilotOn) game.setAutopilot(true);
        game.play();
    }
    //the end screen and the menu button of the end screen restart through this
    window.restartGame = restartGame;

    //keys legend, built from the controls map
    buildLegend();
});
