// folder of the textures, relative to the page (index.html sets it)
var ASSET_BASE = (typeof ASSET_BASE === 'string') ? ASSET_BASE : "";
vs = `#version 300 es

in vec4 a_position;

uniform mat4 u_matrix;

void main() {
  // Multiply the position by the matrix M_{WVP}.
  gl_Position = u_matrix * a_position;
}
`
fs = `#version 300 es
precision highp float;

uniform vec4 u_color;

out vec4 outColor;

void main() {
   outColor = u_color;
}
`;

vsLightTextureNormal = `#version 300 es

in vec4 a_position;
in vec4 a_normal;
in vec2 a_texcoord;

uniform mat4 u_matrix;
uniform mat4 n_matrix;
uniform mat4 u_world;

out vec3 fs_pos;
out vec3 fs_norm;
out vec2 fs_uv;

void main() {
  // Multiply the position by the matrix M_{WVP}.
  // u_world and n_matrix arrive row-major (not transposed like u_matrix),
  // so they multiply from the left: v * M == transpose(M) * v.
  // The normal gets w = 0, otherwise the translation leaks into it.
  fs_pos = (a_position * u_world).xyz;
  fs_norm = (vec4(a_normal.xyz, 0.0) * n_matrix).xyz;
  fs_uv = a_texcoord;
  gl_Position = u_matrix * a_position;
}
`;
fsLightTextureNormal = `#version 300 es
precision highp float;

in vec3 fs_pos;
in vec3 fs_norm;
in vec2 fs_uv;

uniform vec4 u_color;
uniform vec3 u_effect;
// light emitted by the object itself, independent of the scene lights
uniform float u_emissive;
// glow texture: light emitted where the texture is bright, tinted by u_glowColor
uniform sampler2D u_glowTexture;
uniform vec4 u_glowColor;
uniform float u_glow;
// how much the arena lamp reaches this object (0 for the bar)
uniform float u_lampWeight;
// arena lamp: a point light above the middle of the field, so the inner side
// walls and the tops of the blocks are lit whatever the sun does
uniform vec3 a_pos;
uniform vec4 a_color;
uniform sampler2D u_diffuseTexture;
uniform sampler2D u_normalTexture;

// camera
uniform vec3 c_eyePos;

uniform vec3 l_type;
uniform vec4 l_ambient;

// essentials for directional lights
uniform vec4 l_color;
uniform vec3 l_dir;

// essentials for point lights
uniform vec3 l_pos;
uniform float l_target;
uniform float l_decay;

// essentials for spot lights
uniform float l_coneOut;
uniform float l_coneIn;

out vec4 out_color;

vec3 compLightDir(vec3 l_type, vec3 l_pos, vec3 l_dir) {
    // -> Direct
	vec3 directLightDir = normalize(l_dir);
    // -> Point,Spot
	vec3 pointLightDir = normalize(l_pos - fs_pos);
    
    // ----> Select final component
	return directLightDir * l_type.x + pointLightDir * l_type.y + pointLightDir * l_type.z ;
}

float spotIntensity(vec3 l_dir, vec3 spotLightDir, float l_coneOut,float l_coneIn ){
    float LCosOut = cos(radians(l_coneOut / 2.0));
    float LCosIn = cos(radians(l_coneOut * l_coneIn / 2.0));
    float CosAngle = dot(normalize(spotLightDir), l_dir);
    return clamp((CosAngle - LCosOut) / (LCosIn - LCosOut), 0.0, 1.0);
}

vec4 compLightColor(vec3 l_type, vec3 l_pos, vec4 l_color, float l_target, float l_decay) {
    // -> Direct
    vec4 directLightCol = l_color;
    // -> Point
    vec4 pointLightCol = l_color * pow(l_target / length(l_pos - fs_pos), l_decay);
    
    // ----> Select final component
    return  directLightCol * l_type.x + pointLightCol * l_type.y + pointLightCol * l_type.z;
}

// returns the diffuse (Lambert) light; the specular (Phong) highlight goes to the out parameter specular
vec4 compLightLambertPhong(vec3 l_type, vec3 l_pos, vec3 l_dir, vec4 l_color, float l_target, float l_decay,float l_coneOut, float l_coneIn, vec3 fs_norm, vec3 norm,vec3 c_dir, out vec4 specular){
    float SpecShine = 32.0;
    float SpecStrength = 0.5;
    vec3 dir_pos_l_fs = compLightDir(l_type, l_pos, l_dir);
    vec4 ol_color = compLightColor(l_type, l_pos, l_color, l_target, l_decay);

    // if light can reach ol_color will not be black
    ol_color *= max(dot(dir_pos_l_fs, fs_norm),0.0)==0.0 ? 0.0:1.0;
    if(l_type.z == 1.0) ol_color *= spotIntensity(dir_pos_l_fs,l_dir, l_coneOut,l_coneIn);

    float Reflection_l1 = clamp(dot(dir_pos_l_fs, norm),0.0,1.0);
    vec4 Lambert_l1 = ol_color * Reflection_l1;
	specular = SpecStrength * pow(clamp(dot(c_dir, -reflect(dir_pos_l_fs,norm)),0.0,1.0), SpecShine) * ol_color * (Reflection_l1==0.0 ? 0.0:1.0);
    return Lambert_l1;
}

mat3 compTBN(vec3 fs_pos, vec3 n_norm, vec2 fs_uv, out bool valid){
	//// online computation of tangent and bitangent

	// compute derivations of the world position
	vec3 p_dx = dFdx(fs_pos);
	vec3 p_dy = dFdy(fs_pos);
	// compute derivations of the texture coordinate
	vec2 tc_dx = dFdx(fs_uv);
	vec2 tc_dy = dFdy(fs_uv);
	// compute initial tangent and bi-tangent
	float det = tc_dx.x*tc_dy.y - tc_dy.x*tc_dx.y;
	valid = abs(det) > 1e-12;
	if (!valid) return mat3(1.0);
	vec3 t = (tc_dy.y * p_dx - tc_dx.y * p_dy) / det;
	t = normalize(t - n_norm * dot(n_norm, t));
	vec3 b = normalize(cross(n_norm,t));
	
	return mat3(t, b, n_norm);
}

void main() {
    vec3 normalVec = normalize(fs_norm);
    bool tbnValid;
    mat3 tbn = compTBN(fs_pos,normalVec,fs_uv,tbnValid);
	vec4 nMap = texture(u_normalTexture, fs_uv);
	vec3 c_dir = normalize(c_eyePos - fs_pos);
	// u_effect: x = diffuse texture, y = normal map, z = decal mode (power-ups):
	// in decal mode the texture keeps its own colours over u_color and its
	// transparent parts fall back to u_color and to the plain normal
	float normalWeight = tbnValid ? u_effect.y * mix(1.0, nMap.a, u_effect.z) : 0.0;
	vec3 norm = mix(normalVec, normalize(tbn * (nMap.xyz * 2.0 - 1.0)), normalWeight);

    vec4 tex = texture(u_diffuseTexture, fs_uv);
    vec4 tinted = mix(u_color, tex * u_color, u_effect.x);
    vec4 decal = vec4(mix(u_color.rgb, tex.rgb, tex.a), 1.0);
    vec4 albedo = mix(tinted, decal, u_effect.z);
    // vec4 albedo = u_color ;


    // ambient light
    out_color = albedo * l_ambient;

    // compute lights with lambert phong
	vec4 specular;
	out_color += albedo * compLightLambertPhong(l_type, l_pos, -l_dir, l_color, l_target, l_decay, l_coneOut, l_coneIn, normalVec, norm,c_dir,specular);
	out_color += specular;
	vec4 lampSpecular;
	out_color += albedo * compLightLambertPhong(vec3(0.0, 1.0, 0.0), a_pos, vec3(0.0), a_color * u_lampWeight, 1.0, 1.0, 0.0, 0.0, normalVec, norm, c_dir, lampSpecular);
	out_color += lampSpecular;
	out_color += albedo * u_emissive;
	out_color.rgb += texture(u_glowTexture, fs_uv).rgb * u_glowColor.rgb * u_glow;
	out_color.a = 1.0;

}
`;
// full-screen sky gradient with stars, drawn first
vsSky = `#version 300 es
in vec2 a_position;
out vec2 v_uv;
void main() {
  v_uv = a_position * 0.5 + 0.5;
  gl_Position = vec4(a_position, 0.999, 1.0);
}
`;
fsSky = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform vec3 u_skyTop;
uniform vec3 u_skyBottom;
uniform float u_stars;
uniform float u_time;
out vec4 out_color;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
void main() {
  vec3 col = mix(u_skyBottom, u_skyTop, pow(v_uv.y, 0.7));
  vec2 cell = floor(v_uv * vec2(180.0, 110.0));
  float h = hash(cell);
  float star = step(0.993, h) * (0.6 + 0.4 * sin(u_time * 2.0 + h * 50.0));
  col += vec3(star) * u_stars * v_uv.y;
  out_color = vec4(col, 1.0);
}
`;
// dark floor with a neon grid in perspective, under and around the field
vsFloor = `#version 300 es
in vec4 a_position;
uniform mat4 u_matrix;
uniform mat4 u_world;
out vec3 v_pos;
void main() {
  v_pos = (a_position * u_world).xyz;
  gl_Position = u_matrix * a_position;
}
`;
fsFloor = `#version 300 es
precision highp float;
in vec3 v_pos;
uniform vec3 u_floorColor;
uniform vec3 u_gridColor;
uniform vec3 u_haze;
out vec4 out_color;
void main() {
  vec2 p = v_pos.xy / 0.25;
  vec2 g = abs(fract(p - 0.5) - 0.5) / fwidth(p);
  float line = 1.0 - min(min(g.x, g.y), 1.0);
  float dist = length(v_pos.xy);
  // the grid is quieter under the field, so it does not compete with the blocks
  float inField = step(abs(v_pos.x), 1.0) * step(abs(v_pos.y), 1.0);
  float strength = mix(0.6, 0.2, inField) * exp(-dist * 0.18);
  vec3 col = u_floorColor + u_gridColor * line * strength;
  col = mix(col, u_haze, smoothstep(2.5, 9.0, dist));
  out_color = vec4(col, 1.0);
}
`;
// camera-facing quad with a radial falloff, drawn with additive blending
vsGlow = `#version 300 es
in vec2 a_position;
uniform mat4 u_matrix;
uniform vec3 u_center;
uniform float u_size;
uniform vec2 u_proj;
out vec2 v_c;
void main() {
  v_c = a_position;
  gl_Position = u_matrix * vec4(u_center, 1.0) + vec4(a_position * u_size * u_proj, 0.0, 0.0);
}
`;
fsGlow = `#version 300 es
precision highp float;
in vec2 v_c;
uniform vec3 u_color;
uniform float u_intensity;
out vec4 out_color;
void main() {
  float d = length(v_c);
  float a = 1.0 - smoothstep(0.0, 1.0, d);
  a = a * a;
  out_color = vec4(u_color * a * u_intensity, 0.0);
}
`;
setup = {
    init: function () {
        if (!gl) {
            console.log("webGL not supported");
            alert("webGL not supported")
        }
        //set some state of gl
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        //remove faces that can't be seen
        gl.enable(gl.DEPTH_TEST);
        gl.enable(gl.CULL_FACE);
        gl.cullFace(gl.BACK);
        
        this._loadGeometries();
        this._loadTextures();
        this._setshaders();
        this.globalsLight = {
            // fixed key light from above, slightly from the player's side and the left:
            // the game objects keep the same contrast all the time
            l_ambient: [0, 0, 0, 1], // colours come from the theme (applyTheme)

            l_type:[1,0,0],
            l_color: [1, 1, 1, 1],
            l_dir: [.3,.45,-.84],

            l_pos: [0,5,5],
            l_target:1,
            l_decay:1,

            l_coneOut:70,
            l_coneIn:0.1,


            // low over the field: it hits the walls head-on and the block tops only at a grazing angle
            a_pos: [0, -0.2, 0.4],
            a_color: [1, 1, 1, 1],
        }
        // start in the morning: the sun height over the field is -sin(angle)
        this.angleLight = 330
        this.sunAuto = true;
        this.sky = {};
        // light controls (lib/controls.js) start from this direction
        if (typeof lightCtl !== "undefined") lightCtl.init();
        this.applyTheme();
    },

    // colours of the current theme (themes.js): lights, wall textures, sky
    applyTheme: function () {
        var t = currentTheme();
        var L = this.globalsLight;
        L.l_ambient = hexRgb(t.light.ambient, 1);
        L.l_color = hexRgb(t.light.key, 1);
        L.a_color = hexRgb(t.light.lamp, 1);
        // the light controls scale the theme colours and set the direction
        if (typeof lightCtl !== "undefined") lightCtl.apply();
        var walls = makeWallCanvases(t.walls);
        twgl.setTextureFromElement(gl, this.textures.wallDiffuse, walls.wallDiffuse);
        twgl.setTextureFromElement(gl, this.textures.wallGlow, walls.wallGlow);
        this.updateDayNight();
    },

    // the day/night cycle only changes the background (sky, floor, grid):
    // the game objects keep fixed lights so they always read the same
    updateDayNight: function () {
        var a = utils.degToRad(this.angleLight);
        var height = -Math.sin(a);          // > 0 day, < 0 night
        var smooth = function (e0, e1, x) {
            var t = Math.min(Math.max((x - e0) / (e1 - e0), 0), 1);
            return t * t * (3 - 2 * t);
        };
        var mix = function (p, q, t) { return p.map(function (v, i) { return v + (q[i] - v) * t; }); };
        var day = smooth(-0.15, 0.3, height);
        // warm haze near the horizon at dawn and dusk
        var dusk = 1 - smooth(0, 0.35, Math.abs(height));
        var sky = this.sky;
        var c = currentTheme().sky;
        sky.top = mix(hexRgb(c.topNight), hexRgb(c.topDay), day);
        sky.bottom = mix(mix(hexRgb(c.bottomNight), hexRgb(c.bottomDay), day), hexRgb(c.dusk), dusk * 0.6);
        sky.stars = 1 - day;
        sky.floor = mix(hexRgb(c.floorNight), hexRgb(c.floorDay), day);
        sky.grid = mix(hexRgb(c.gridNight), hexRgb(c.gridDay), day);
        sky.haze = mix(sky.bottom, sky.top, 0.15);
    },
    // sky and floor, before everything else
    drawBackground: function (VP, floorWorld) {
        var sky = this.sky;
        gl.disable(gl.DEPTH_TEST);
        gl.depthMask(false);
        gl.useProgram(this.shaders.sky.program);
        twgl.setBuffersAndAttributes(gl, this.shaders.sky, this.buffers.quad);
        twgl.setUniforms(this.shaders.sky, {
            u_skyTop: sky.top, u_skyBottom: sky.bottom, u_stars: sky.stars, u_time: performance.now() / 1000,
        });
        twgl.drawBufferInfo(gl, this.buffers.quad);
        gl.enable(gl.DEPTH_TEST);
        gl.depthMask(true);
        // the floor sits just under the blocks and the walls
        var world = floorWorld || utils.multiplyMatrices(utils.MakeTranslateMatrix(0, 0, -0.105), utils.MakeScaleNuMatrix(12, 12, 1));
        gl.useProgram(this.shaders.floor.program);
        twgl.setBuffersAndAttributes(gl, this.shaders.floor, this.buffers.floor);
        twgl.setUniforms(this.shaders.floor, {
            u_matrix: utils.transposeMatrix(utils.multiplyMatrices(VP, world)),
            u_world: world,
            u_floorColor: sky.floor, u_gridColor: sky.grid, u_haze: sky.haze,
        });
        twgl.drawBufferInfo(gl, this.buffers.floor);
    },
    // additive glows (ball halo, trail, aim dots): list of {center, size, color, intensity}
    drawGlows: function (VP, glows) {
        if (glows.length === 0) return;
        var proj = space.getProjScale();
        gl.enable(gl.BLEND);
        gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE);
        gl.depthMask(false);
        gl.useProgram(this.shaders.glow.program);
        twgl.setBuffersAndAttributes(gl, this.shaders.glow, this.buffers.quad);
        var m = utils.transposeMatrix(VP);
        for (var i = 0; i < glows.length; i++) {
            var g = glows[i];
            twgl.setUniforms(this.shaders.glow, {
                u_matrix: m, u_center: g.center, u_size: g.size, u_proj: proj,
                u_color: g.color, u_intensity: g.intensity,
            });
            twgl.drawBufferInfo(gl, this.buffers.quad);
        }
        gl.depthMask(true);
        gl.disable(gl.BLEND);
    },

    _loadGeometries: function () {
        this.geometries = {
            cube: cube(),
            sphere: buildGeometry(20, 20),
            barrier: barrier(),
            bar: bar(),
            panel: panel(),
            halfCylinder: halfCylinder(16),
        }

    },

    _loadTextures: function () {
        // textures live in "HTML Canvas/textures"; the page sets ASSET_BASE to reach them

        this.textures = twgl.createTextures(gl, {
            // a non-power of 2 image
            bar_and_blocks: { crossOrigin: 'anonymous', src: ASSET_BASE + "textures/breakout_pieces.png" },
            blocks: { crossOrigin: 'anonymous', src: ASSET_BASE + "textures/prova2.png" },
            diffuseBlocks: { crossOrigin: 'anonymous', src: ASSET_BASE + "textures/border.png" },
            normalBlocks: { crossOrigin: 'anonymous', src: ASSET_BASE + "textures/border_normal.png" },
            block_neon_norm: { crossOrigin: 'anonymous', src: ASSET_BASE + "textures/neon_norm.png" },
            
            diffuseBar: { crossOrigin: 'anonymous', src: ASSET_BASE + "textures/bar/diffuse2.png" },
            normalBar: { crossOrigin: 'anonymous', src: ASSET_BASE + "textures/bar/normal2.png" },
            sponde: { crossOrigin: 'anonymous', src: ASSET_BASE + "textures/scifi.jpg" },
            sponde_norm : { crossOrigin: 'anonymous', src: ASSET_BASE + "textures/sponde_norm.png" },
            enlarge: { crossOrigin: 'anonymous', src: ASSET_BASE + "textures/power_up/enlarge.png" },
            restrict: { crossOrigin: 'anonymous', src: ASSET_BASE + "textures/power_up/restrict.png" },
            slow: { crossOrigin: 'anonymous', src: ASSET_BASE + "textures/power_up/slow.png" },
            fast: { crossOrigin: 'anonymous', src: ASSET_BASE + "textures/power_up/fast.png" },
            normalenlarge: { crossOrigin: 'anonymous', src: ASSET_BASE + "textures/power_up/normals/enlarge.png" },
            normalrestrict: { crossOrigin: 'anonymous', src: ASSET_BASE + "textures/power_up/normals/restrict.png" },
            normalslow: { crossOrigin: 'anonymous', src: ASSET_BASE + "textures/power_up/normals/slow.png" },
            normalfast: { crossOrigin: 'anonymous', src: ASSET_BASE + "textures/power_up/normals/fast.png" },
        });
        

        // procedural textures of the neon look (the old image files are no longer used)
        var made = makeNeonTextures();
        for (var k in made) this.textures[k] = twgl.createTexture(gl, { src: made[k] });
        this.samplers = twgl.createSamplers(gl, {
            // name kept for the existing references: filtering is now linear with mipmaps
            nearest: {
                minFilter: gl.LINEAR_MIPMAP_LINEAR,
                magFilter: gl.LINEAR,
            },
        });
    },

    _setshaders: function () {
        this.shaders = {
            justColor: twgl.createProgramInfo(gl, [vs, fs]),
            sky: twgl.createProgramInfo(gl, [vsSky, fsSky]),
            floor: twgl.createProgramInfo(gl, [vsFloor, fsFloor]),
            glow: twgl.createProgramInfo(gl, [vsGlow, fsGlow]),
            lightTextureNormal: twgl.createProgramInfo(gl, [vsLightTextureNormal, fsLightTextureNormal]),
        }
        twgl.setAttributePrefix("a_");
        // created after the prefix, so "position" becomes the a_position attribute
        this.buffers = {
            quad: twgl.createBufferInfoFromArrays(gl, { position: { numComponents: 2, data: [-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1] } }),
            floor: twgl.createBufferInfoFromArrays(gl, { position: [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, -1, 0, 1, 1, 0, -1, 1, 0] }),
        }
    },

    /**
     * 
     * @param {*} uniforms compatible with the program (shaders)
     * @param {*} program or the shaders to draw this object
     * @param {*} geometry the object containing position, normal, indeces, uv coordinate
     * @returns JSON object to draw as TWGL require
     */
    newObject(name,center,dimensions,uniforms, program, geometry) {
        uniforms.u_effect = uniforms.u_effect || [1,1,0];
        // always set: twgl keeps the last value of a uniform the object does not set
        if (uniforms.u_emissive === undefined) uniforms.u_emissive = 0;
        if (!uniforms.u_glowTexture) uniforms.u_glowTexture = { texture: setup.textures.black, sampler: setup.samplers.nearest };
        if (!uniforms.u_glowColor) uniforms.u_glowColor = [1, 1, 1, 1];
        if (uniforms.u_glow === undefined) uniforms.u_glow = 0;
        if (uniforms.u_lampWeight === undefined) uniforms.u_lampWeight = 1;
        return {
            name : name,
            center : center,
            dimensions : dimensions,
            uniforms: uniforms,
            programInfo: program,
            bufferInfo: twgl.createBufferInfoFromArrays(gl, geometry),
            updateLocal() {},
        }
    }

}