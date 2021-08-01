//when the page is loaded and everything is ready:
$(document).ready(function(){
    
    $(document).on('keydown', function(evt){
        //Esc pressed during the gameplay: the "Menu" screen is opened
        if (evt.key === "Escape" || evt.key === "Esc"){
            if ($("#menu").css("display") === "none" && !game.isOver()){
                document.getElementById('menu').style.display = "block";
            }
        }
    });

    //"Advanced options" in the menu shows or hides the camera and lights panels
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

    $("#advanced-menu").click(function(){
        $("body").toggleClass("advanced");
        $(this).text($("body").hasClass("advanced") ? "Hide advanced options" : "Advanced options");
    });

    //clicking the camera / lights icon opens the matching panel
    $("#camera").click(function(){
        $("body").addClass("advanced");
        document.getElementById('camera-toolbox').style.display = "flex";
    });
    $("#lights").click(function(){
        $("body").addClass("advanced");
        document.getElementById('lights-toolbox').style.display = "flex";
    });

    //handling the Camera Toolbox appearance / disappearance
    $("#camera-button").click(function(){
        if ($("#camera-toolbox").css("display") === "none"){
            document.getElementById('camera-toolbox').style.display = "flex";
        }
        else {
            document.getElementById('camera-toolbox').style.display = "none";
        }
    });

    //handling the Lights Toolbox appearance / disappearance
    $("#lights-button").click(function(){
        if ($("#lights-toolbox").css("display") === "none"){
            document.getElementById('lights-toolbox').style.display = "flex";
        }
        else {
            document.getElementById('lights-toolbox').style.display = "none";
        }
    });
    
    //The "gear" icon has been pressed during the gameplay: the "Menu" screen is opened
    $("#menu-gear").click(function(){
        if (game.isOver()) return;
        document.getElementById('menu').style.display = "block";
        game.pause();
    });
    
    //Click on "Resume": close the "Menu" screen
    $("#resume").click(function(){
        document.getElementById('menu').style.display = "none";
        game.resume();
    });

    //Click on Quit while in "Menu" screen: leave this game and start a new one
    $("#quit-menu").click(function(){
        restartGame();
    });

    $(".restart-game").click(function(){
        restartGame();
    });

    function restartGame(){
        console.log("Restarting the game...");
        //close every end screen and the menu, whatever is open
        ['victory-screen', 'lost-screen', 'lost-screen-schifo', 'menu'].forEach(function(id){
            document.getElementById(id).style.display = "none";
        });
        
        //in any case, restart the game creating a new one:
        
        //first, reset the UI
        $(".ui-score").text("Score: " + 0);
        document.getElementById('life-1').style.display = "inline-block";
        document.getElementById('life-2').style.display = "inline-block";
        document.getElementById('life-3').style.display = "inline-block";
        
        map2 = [
            [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,],
            [0,0,0,0,0,0,0,0,0,2,2,2,0,0,0,0,0,],
            [0,0,0,0,0,0,0,0,0,0,0,2,2,0,0,0,0,],
            [0,0,0,0,0,0,0,0,0,2,2,2,2,2,0,3,0,],
            [0,0,0,0,0,0,0,0,2,0,2,2,4,2,3,0,0,],
            [0,0,0,0,0,0,0,0,2,0,2,2,2,2,0,0,0,],
            [0,0,0,0,0,0,0,0,0,0,2,2,2,2,0,0,0,],
            [0,0,0,0,0,0,0,0,2,0,2,2,2,2,0,0,0,],
            [0,0,0,0,0,0,0,0,2,0,2,2,4,2,3,0,0,],
            [0,0,0,0,0,0,0,0,0,2,2,2,2,2,0,3,0,],
            [0,0,0,0,0,0,0,0,0,0,0,2,2,0,0,0,0,],
            [0,0,0,0,0,0,0,0,0,2,2,2,0,0,0,0,0,],
            [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,],
        ];
        map3 = [];
        map2.forEach(e => {
            var column = [];
            for (let i = 0; i < e.length; i++) {
                const num = e[i];
                column.push(num,num);
            }
            map3.push(column)
        });
        //then, the game
        game = new Arkanoid(map3);
        game.play();
    }

    //show in the camera/lights menus the values actually in use
    refreshPanel();
    //keys legend, built from the controls map
    buildLegend();

    //handling the pressure of each button in the camera/lights menus (when the pressure of one < or > button happens,
    //we check which parameter the button influences, and then depending from whether the button was < or > we change
    //the value accordingly both in the js file and in the camera/lights menu.
    $(".dropdown-item").click(function(){
        space._type = $(this).text();
        space._init = true;
        refreshPanel();
    });
    $(".btn-sm").click(function(){

        /*<-------- Camera -------->*/
        if ($(this).siblings("p").text() === "Camera X :"){
            if ($(this).text() === " < "){
                space._pos_cam[0] = space._pos_cam[0] - .1;
                $("#camera-x-value").html(Math.floor(10*space._pos_cam[0])/10);
            }
            else if ($(this).text() === " > "){
                space._pos_cam[0] = space._pos_cam[0] + .1;
                $("#camera-x-value").html(Math.floor(10*space._pos_cam[0])/10);
            }
        }
        
        if ($(this).siblings("p").text() === "Camera Y :"){
            if ($(this).text() === " < "){
                space._pos_cam[1] = space._pos_cam[1] - .1;
                $("#camera-y-value").html(Math.floor(10*space._pos_cam[1])/10);
            }
            else if ($(this).text() === " > "){
                space._pos_cam[1] = space._pos_cam[1] + .1;
                $("#camera-y-value").html(Math.floor(10*space._pos_cam[1])/10);
            }
        }

        if ($(this).siblings("p").text() === "Camera Z :"){
            if ($(this).text() === " < "){
                space._pos_cam[2] = space._pos_cam[2] - .1;
                $("#camera-z-value").html(Math.floor(10*space._pos_cam[2])/10);
            }
            else if ($(this).text() === " > "){
                space._pos_cam[2] = space._pos_cam[2] + .1;
                $("#camera-z-value").html(Math.floor(10*space._pos_cam[2])/10);
            }
        }

        if ($(this).siblings("p").text() === "Fov-Y :"){
            if ($(this).text() === " < "){
                space._fovy = space._fovy - .1;
                $("#fovy-value").html(Math.floor(10*space._fovy)/10);
            }
            else if ($(this).text() === " > "){
                space._fovy = space._fovy + .1;
                $("#fovy-value").html(Math.floor(10*space._fovy)/10);
            }
        }

        if ($(this).siblings("p").text() === "Elevation :"){
            if ($(this).text() === " < "){
                space._elev = space._elev - .1;
                $("#elev-value").html(Math.floor(10*space._elev)/10);
            }
            else if ($(this).text() === " > "){
                space._elev = space._elev + .1;
                $("#elev-value").html(Math.floor(10*space._elev)/10);
            }
        }

        if ($(this).siblings("p").text() === "Angle :"){
            if ($(this).text() === " < "){
                space._ang = space._ang - .1;
                $("#angle-value").html(Math.floor(10*space._ang)/10);
            }
            else if ($(this).text() === " > "){
                space._ang = space._ang + .1;
                $("#angle-value").html(Math.floor(10*space._ang)/10);
            }
        }

if ($(this).siblings("p").text() === "n :"){
            if ($(this).text() === " < "){
                space._n = space._n - .1;
                $("#n-value").html(Math.floor(10*space._n)/10);
            }
            else if ($(this).text() === " > "){
                space._n = space._n + .1;
                $("#n-value").html(Math.floor(10*space._n)/10);
            }
        }

        if ($(this).siblings("p").text() === "f :"){
            if ($(this).text() === " < "){
                space._f = space._f - .1;
                $("#f-value").html(Math.floor(10*space._f)/10);
            }
            else if ($(this).text() === " > "){
                space._f = space._f + .1;
                $("#f-value").html(Math.floor(10*space._f)/10);
            }
        }

        /*<-------- Lights -------->*/

        if ($(this).siblings("p").text() === "Light Dir Y :"){
            if ($(this).text() === " < "){
                setup.globalsLight.l_dir[1] = setup.globalsLight.l_dir[1] - 0.1;
                $("#l_dir-y-value").html(Math.floor(10*setup.globalsLight.l_dir[1])/10);
            }
            else if ($(this).text() === " > "){
                setup.globalsLight.l_dir[1] = setup.globalsLight.l_dir[1] + 0.1;
                $("#l_dir-y-value").html(Math.floor(10*setup.globalsLight.l_dir[1])/10);
            }
        }


    });
});

//writes in the camera/lights menus the values in use (called after every change)
function refreshPanel(){
    if (typeof $ === "undefined") return;
    var show = function(id, value){ $(id).html(Math.round(10*value)/10); };
    show("#camera-x-value", space._pos_cam[0]);
    show("#camera-y-value", space._pos_cam[1]);
    show("#camera-z-value", space._pos_cam[2]);
    show("#fovy-value", space._fovy);
    show("#elev-value", space._elev);
    show("#angle-value", space._ang);
    show("#n-value", space._n);
    show("#f-value", space._f);
    show("#l_dir-y-value", setup.globalsLight.l_dir[1]);
}
