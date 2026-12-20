// bumped when a texture file changes (the Python server does not disable caching)
var TEXTURE_VERSION = 1;
// balls that act as lights: the first four of the list (halos and trails are drawn for all)
var MAX_BALL_LIGHTS = 4;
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

// SHADOW MAP (setup.shadow): the sun renders the depth of the arena into a texture, and the lit shaders and the floor
// compare their own depth with it. Shared by fsLightTextureNormal and fsFloor.
glslShadow = `
uniform highp sampler2DShadow u_shadowMap;
// world -> sun clip space, strength (0 = off), size of a texel in uv and in world units
uniform mat4 s_matrix;
uniform float s_strength;
uniform float s_texel;
uniform float s_texelWorld;
// 1 = fully lit, 0 = fully in shadow: 3 x 3 taps, each one a hardware 2 x 2 comparison (so about 5 texels of soft edge)
float shadowVisibility(vec3 pos, vec3 n, vec3 toLight) {
  float cosT = clamp(dot(n, toLight), 0.0, 1.0);
  if (s_strength <= 0.0 || cosT <= 0.0) return 1.0;
  float sinT = sqrt(1.0 - cosT * cosT);
  // normal offset against acne: the lookup point moves out of the surface, more at grazing angles
  vec3 p = pos + n * s_texelWorld * (1.5 + 2.5 * sinT);
  vec3 q = (s_matrix * vec4(p, 1.0)).xyz * 0.5 + 0.5;
  if (q.x < 0.0 || q.x > 1.0 || q.y < 0.0 || q.y > 1.0 || q.z > 1.0) return 1.0;
  q.z -= 0.0007 + 0.0012 * min(sinT / max(cosT, 0.2), 4.0);
  float sum = 0.0;
  for (int i = -1; i <= 1; i++) {
    for (int j = -1; j <= 1; j++) {
      sum += texture(u_shadowMap, vec3(q.xy + vec2(float(i), float(j)) * s_texel * 1.5, q.z));
    }
  }
  return sum / 9.0;
}
`;
// depth-only pass from the sun
vsDepth = `#version 300 es
in vec4 a_position;
uniform mat4 u_lightVP;
uniform mat4 u_world;
void main() {
  // u_world arrives row-major, like in the lit shaders
  gl_Position = u_lightVP * vec4((a_position * u_world).xyz, 1.0);
}
`;
fsDepth = `#version 300 es
precision lowp float;
out vec4 out_color;
void main() {
  out_color = vec4(0.0);
}
`;
// lab inset: the depth texture as grey levels (white = nothing, dark = close to the sun)
fsDepthView = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform highp sampler2D u_depth;
out vec4 out_color;
void main() {
  float d = texture(u_depth, v_uv).r;
  float edge = step(0.0, max(abs(v_uv.x - 0.5), abs(v_uv.y - 0.5)) * 2.0 - 0.97);
  vec3 c = mix(vec3(0.05, 0.08, 0.14) + vec3(pow(d, 6.0)) * vec3(0.3, 0.4, 0.5), vec3(0.3, 0.9, 1.0), edge);
  out_color = vec4(c, 1.0);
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
// specular (Phong) highlight of this object: strength and shininess (defaults 0.5 and 32)
uniform float u_specStrength;
uniform float u_shine;
// arena lamp: a point light above the middle of the field, so the inner side
// walls and the tops of the blocks are lit whatever the sun does
uniform vec3 a_pos;
uniform vec4 a_color;
uniform sampler2D u_diffuseTexture;
uniform sampler2D u_normalTexture;
// opacity, used only while a block fades out (blending is off otherwise)
uniform float u_alpha;
${glslShadow}

// the balls as small point lights (up to MAX_BALL_LIGHTS): positions in world space, a colour with its
// strength, and the distance at which the light has died out
uniform vec3 b_pos[4];
uniform vec3 b_color;
uniform float b_count;
uniform float b_reach;
// cold fill light from above, so the top faces of the blocks never go black
uniform vec3 f_dir;
uniform vec3 f_color;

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
    float SpecShine = u_shine;
    float SpecStrength = u_specStrength;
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
	// the shadow dims only this direct sun term: ambient, lamp, fill, ball lights, emissive and glow stay as they are
	float sunShadow = 1.0 - s_strength * (1.0 - shadowVisibility(fs_pos, normalVec, normalize(-l_dir)));
	sunShadow = mix(1.0, sunShadow, l_type.x);
	out_color += sunShadow * albedo * compLightLambertPhong(l_type, l_pos, -l_dir, l_color, l_target, l_decay, l_coneOut, l_coneIn, normalVec, norm,c_dir,specular);
	out_color += sunShadow * specular;
	vec4 lampSpecular;
	// the direction is unused by a point light, but it must not be zero:
	// normalize(vec3(0.0)) is NaN and NaN * 0.0 wipes out the whole lamp
	out_color += albedo * compLightLambertPhong(vec3(0.0, 1.0, 0.0), a_pos, vec3(0.0, 0.0, -1.0), a_color * u_lampWeight, 1.0, 1.0, 0.0, 0.0, normalVec, norm, c_dir, lampSpecular);
	out_color += lampSpecular;
	// fill light: a plain diffuse term; f_dir is a constant non-zero vector
	vec3 fillDir = normalize(f_dir);
	out_color.rgb += albedo.rgb * f_color * max(dot(fillDir, norm), 0.0) * step(0.0, dot(fillDir, normalVec));
	// balls: smooth falloff to zero at b_reach, the distance is never divided by zero
	for (int i = 0; i < 4; i++) {
		if (float(i) >= b_count) break;
		vec3 toBall = b_pos[i] - fs_pos;
		float d = length(toBall);
		vec3 bl = toBall / max(d, 0.0001);
		float fall = clamp(1.0 - d * d / (b_reach * b_reach), 0.0, 1.0);
		fall *= fall;
		float diff = max(dot(bl, norm), 0.0) * step(0.0, dot(bl, normalVec));
		float spec = pow(clamp(dot(c_dir, -reflect(bl, norm)), 0.0, 1.0), 24.0) * step(0.0, dot(bl, normalVec));
		out_color.rgb += b_color * fall * (albedo.rgb * diff + 0.35 * spec);
	}
	out_color += albedo * u_emissive;
	out_color.rgb += texture(u_glowTexture, fs_uv).rgb * u_glowColor.rgb * u_glow;
	out_color.a = u_alpha;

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
// the sun on the floor of the field: colour, direction towards the sun and how much it lights the floor
uniform vec3 u_sunColor;
uniform vec3 u_toSun;
uniform float u_floorLift;
${glslShadow}
out vec4 out_color;
void main() {
  vec2 p = v_pos.xy / 0.25;
  vec2 g = abs(fract(p - 0.5) - 0.5) / fwidth(p);
  float line = 1.0 - min(min(g.x, g.y), 1.0);
  float dist = length(v_pos.xy);
  // the grid is quieter under the field, so it does not compete with the blocks
  float inField = step(abs(v_pos.x), 1.0) * step(abs(v_pos.y), 1.0);
  float strength = mix(0.6, 0.2, inField) * exp(-dist * 0.18);
  // inside the field the floor gets a little sun, and the shadows dim only that part: the floor colour
  // itself and the neon grid lines stay as they are (no sun and no shadow when the shadows are off)
  vec2 edgeDist = 1.0 - abs(v_pos.xy);
  float fieldMask = smoothstep(0.0, 0.02, edgeDist.x) * smoothstep(0.0, 0.02, edgeDist.y) * step(0.0001, s_strength);
  // a neutral slate tone, not the floor colour: tinting the lift with a purple floor turned the field lilac
  vec3 slate = vec3(0.55, 0.62, 0.72);
  vec3 sunLit = u_sunColor * slate * max(u_toSun.z, 0.0) * u_floorLift * fieldMask;
  float sunShadow = 1.0 - s_strength * (1.0 - shadowVisibility(v_pos, vec3(0.0, 0.0, 1.0), u_toSun));
  vec3 col = u_floorColor + sunLit * sunShadow + u_gridColor * line * strength;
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
// particles: one point per particle, additive, round and soft
vsParticle = `#version 300 es
in vec3 a_position;
in float a_size;
in vec4 a_tint;
uniform mat4 u_matrix;
uniform mat4 u_world;
uniform float u_pointScale;
out vec4 v_col;
void main() {
  gl_Position = u_matrix * (vec4(a_position, 1.0) * u_world);
  // size in field units to pixels: the projection scale over the depth
  gl_PointSize = max(a_size * u_pointScale / max(gl_Position.w, 0.05), 1.0);
  v_col = a_tint;
}
`;
fsParticle = `#version 300 es
precision highp float;
in vec4 v_col;
out vec4 out_color;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float a = 1.0 - smoothstep(0.0, 1.0, d);
  out_color = vec4(v_col.rgb * a * a * v_col.a * 2.2, 0.0);
}
`;

// BLOOM (setup.bloom): the scene is drawn into a texture, its brightest parts are kept, blurred and added on top
vsFull = `#version 300 es
in vec2 a_position;
out vec2 v_uv;
void main() {
  v_uv = a_position * 0.5 + 0.5;
  gl_Position = vec4(a_position, 0.0, 1.0);
}
`;
// only what is brighter than the threshold passes, with its colour (a soft edge, no hard cut)
fsBright = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_scene;
uniform float u_threshold;
out vec4 out_color;
void main() {
  vec3 c = texture(u_scene, v_uv).rgb;
  float br = max(max(c.r, c.g), c.b);
  float w = max(br - u_threshold, 0.0) / max(br, 0.0001);
  out_color = vec4(c * w, 1.0);
}
`;
// separable Gaussian, 9 taps through 5 linear samples; u_step is one texel of the source times the spread
fsBlur = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_tex;
uniform vec2 u_step;
out vec4 out_color;
void main() {
  vec3 c = texture(u_tex, v_uv).rgb * 0.2270270270;
  c += (texture(u_tex, v_uv + u_step * 1.3846153846).rgb + texture(u_tex, v_uv - u_step * 1.3846153846).rgb) * 0.3162162162;
  c += (texture(u_tex, v_uv + u_step * 3.2307692308).rgb + texture(u_tex, v_uv - u_step * 3.2307692308).rgb) * 0.0702702703;
  out_color = vec4(c, 1.0);
}
`;
fsComposite = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_scene;
uniform sampler2D u_bloom;
uniform float u_strength;
out vec4 out_color;
void main() {
  out_color = vec4(texture(u_scene, v_uv).rgb + texture(u_bloom, v_uv).rgb * u_strength, 1.0);
}
`;
setup = {
    init: function () {
        // index.html shows its own notice and never gets here without WebGL 2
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

            // cold light from above (colour from the theme, strength from lightCtl)
            f_dir: [0, -0.18, 1],
            f_color: [0, 0, 0],

            // the balls as lights (updateBallLights): up to MAX_BALL_LIGHTS, in world space
            b_pos: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
            b_color: [0, 0, 0],
            b_count: 0,
            b_reach: 0.55,

            // shadow map of the sun (setup.shadow.render): matrix, strength (0 = off), texel sizes
            s_matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
            s_strength: 0,
            s_texel: 1 / 2048,
            s_texelWorld: 0.0013,
        }
        // start in the morning: the sun height over the field is -sin(angle)
        this.angleLight = 330
        this.sunAuto = true;
        this.sky = {};
        // per-level backdrop (Fx.levelBackdrop): the values drawn now chase the target ones
        this.backdrop = { hue: 0, bright: 1, sunAz: 0 };
        this.backdropTarget = { hue: 0, bright: 1, sunAz: 0 };
        this._initParticles();
        // light controls (lib/controls.js) start from this direction
        if (typeof lightCtl !== "undefined") lightCtl.init();
        this.shadow.init();
        this.applyTheme();
    },

    // colours of the current theme (themes.js): lights, wall textures, sky
    applyTheme: function () {
        var t = currentTheme();
        var L = this.globalsLight;
        L.l_ambient = hexRgb(t.light.ambient, 1);
        L.l_color = hexRgb(t.light.key, 1);
        L.a_color = hexRgb(t.light.lamp, 1);
        L.f_color = hexRgb(t.light.fill);
        // the light controls scale the theme colours and set the direction
        if (typeof lightCtl !== "undefined") lightCtl.apply();
        // walls: the sci-fi picture of 2021 with no neon (Original theme), or the canvases in the theme colours
        var walls = makeWallCanvases(t.walls), wallNormal = this.flatNormalCanvas;
        if (t.look === "2021") {
            this.load2021();
            if (this.images2021.walls.complete) walls.wallDiffuse = this.images2021.walls;
            if (this.images2021.wallNormals.complete) wallNormal = this.images2021.wallNormals;
            walls.wallGlow = this.blackCanvas;
        }
        twgl.setTextureFromElement(gl, this.textures.wallDiffuse, walls.wallDiffuse);
        twgl.setTextureFromElement(gl, this.textures.wallGlow, walls.wallGlow);
        twgl.setTextureFromElement(gl, this.textures.wallNormal, wallNormal);
        this.updateDayNight();
    },

    // the textures of the 2021 look, loaded the first time the Original theme is used. Until they arrive the
    // blocks show a flat face; then they fill the same texture objects and the walls are drawn again
    images2021: null,
    load2021: function () {
        if (this.images2021) return;
        var self = this, images = {};
        [["blocks", "block2021Diffuse", "block_diffuse.jpg"], ["normals", "block2021Normal", "block_normal.png"], ["walls", null, "walls.jpg"], ["wallNormals", null, "walls_normal.jpg"]].forEach(function (m) {
            var img = new Image();
            img.crossOrigin = "anonymous";
            img.onload = function () {
                if (m[1]) twgl.setTextureFromElement(gl, self.textures[m[1]], img);
                else if (currentTheme().look === "2021") self.applyTheme();
            };
            img.src = ASSET_BASE + "textures/2021/" + m[2] + "?v=" + TEXTURE_VERSION;
            images[m[0]] = img;
        });
        this.images2021 = images;
    },

    // background of the day/night cycle (sky, stars, floor, grid); the key light follows the same
    // angle in lightCtl.followSun (lib/controls.js), so sun, shading and sky move together
    updateDayNight: function () {
        // midnight sun (lightCtl.followSun): the sun never sets, so the sky goes from a bright noon
        // to a warm twilight at "midnight", never to full night
        // same formula as lightCtl.dayLevel: 0 at "midnight", 1 at "noon" (this can run before controls.js loads)
        var d = (1 - Math.sin(utils.degToRad(this.angleLight))) / 2;
        var smooth = function (e0, e1, x) {
            var t = Math.min(Math.max((x - e0) / (e1 - e0), 0), 1);
            return t * t * (3 - 2 * t);
        };
        var mix = function (p, q, t) { return p.map(function (v, i) { return v + (q[i] - v) * t; }); };
        var day = 0.25 + 0.75 * smooth(0, 1, d);
        // warm haze near the horizon while the sun is low
        var dusk = 1 - smooth(0.1, 0.6, d);
        var sky = this.sky;
        var c = currentTheme().sky;
        sky.top = mix(hexRgb(c.topNight), hexRgb(c.topDay), day);
        sky.bottom = mix(mix(hexRgb(c.bottomNight), hexRgb(c.bottomDay), day), hexRgb(c.dusk), dusk * 0.6);
        sky.stars = 0.6 * (1 - day);
        sky.floor = mix(hexRgb(c.floorNight), hexRgb(c.floorDay), day);
        sky.grid = mix(hexRgb(c.gridNight), hexRgb(c.gridDay), day);
        sky.haze = mix(sky.bottom, sky.top, 0.15);
        // the level tint: a hue shift and a brightness change of the whole backdrop
        var bd = this.backdrop;
        if (bd.hue !== 0 || bd.bright !== 1) {
            ["top", "bottom", "floor", "grid", "haze"].forEach(function (k) { sky[k] = Fx.shiftColor(sky[k], bd.hue, bd.bright); });
        }
    },
    // a new level: the backdrop tint and the sun azimuth go to the values of that level
    setLevel: function (index) {
        this.backdropTarget = Fx.levelBackdrop(index);
    },
    // moves the drawn backdrop towards the target (about a second); true while it still changes
    stepBackdrop: function (dt) {
        var k = Math.min(1, dt * 2.5), b = this.backdrop, t = this.backdropTarget, moved = false;
        ["hue", "bright", "sunAz"].forEach(function (key) {
            var d = t[key] - b[key];
            if (Math.abs(d) > 0.001) { b[key] += d * k; moved = true; } else b[key] = t[key];
        });
        return moved;
    },
    // the balls (at most three) as the lights of the shaders; the colour is the halo of the theme
    updateBallLights: function (balls, on, strength) {
        var L = this.globalsLight, n = on ? Math.min(MAX_BALL_LIGHTS, balls.length) : 0;
        for (var i = 0; i < n; i++) {
            var p = balls[i].haloNode.positionIn();
            // a little above the field plane, so the tops of the blocks are lit too
            L.b_pos[3 * i] = p[0]; L.b_pos[3 * i + 1] = p[1]; L.b_pos[3 * i + 2] = p[2] + 0.06;
        }
        var c = hexRgb(currentTheme().ball.halo);
        var k = 1.5 * strength;
        L.b_color = [c[0] * k, c[1] * k, c[2] * k];
        L.b_count = n;
    },
    // particles: a pool (Fx) drawn in one call from a dynamic buffer
    _initParticles: function () {
        this.particles = Fx.createPool(Fx.MAX_PARTICLES);
        this._pdata = new Float32Array(Fx.MAX_PARTICLES * 8);
        this._pbuf = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, this._pbuf);
        gl.bufferData(gl.ARRAY_BUFFER, this._pdata.byteLength, gl.DYNAMIC_DRAW);
    },
    drawParticles: function (VP, fieldWorld) {
        var n = Fx.pack(this.particles, this._pdata);
        if (n === 0) return;
        var info = this.shaders.particle, prog = info.program;
        gl.useProgram(prog);
        gl.bindBuffer(gl.ARRAY_BUFFER, this._pbuf);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, this._pdata, 0, n * 8);
        [["a_position", 3, 0], ["a_size", 1, 12], ["a_tint", 4, 16]].forEach(function (a) {
            var loc = gl.getAttribLocation(prog, a[0]);
            if (loc < 0) return;
            gl.enableVertexAttribArray(loc);
            gl.vertexAttribPointer(loc, a[1], gl.FLOAT, false, 32, a[2]);
        });
        var P = space.getProjScale();
        twgl.setUniforms(info, {
            u_matrix: utils.transposeMatrix(VP), u_world: fieldWorld,
            // pixels per field unit at unit depth: half the viewport height times the vertical scale
            u_pointScale: P[1] * gl.canvas.height * 0.5,
        });
        gl.enable(gl.BLEND);
        gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE);
        gl.depthMask(false);
        gl.drawArrays(gl.POINTS, 0, n);
        ["a_position", "a_size", "a_tint"].forEach(function (name) {
            var loc = gl.getAttribLocation(prog, name);
            if (loc >= 0) gl.disableVertexAttribArray(loc);
        });
        gl.depthMask(true);
        gl.disable(gl.BLEND);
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
        var world = floorWorld || utils.multiplyMatrices(utils.MakeTranslateMatrix(0, 0, -0.105), utils.MakeScaleNuMatrix(30, 30, 1));
        gl.useProgram(this.shaders.floor.program);
        twgl.setBuffersAndAttributes(gl, this.shaders.floor, this.buffers.floor);
        twgl.setUniforms(this.shaders.floor, {
            u_matrix: utils.transposeMatrix(utils.multiplyMatrices(VP, world)),
            u_world: world,
            u_floorColor: sky.floor, u_gridColor: sky.grid, u_haze: sky.haze,
            u_sunColor: this._sunTint(),
            u_toSun: this._toSun(),
            // a theme with warm, pale blocks keeps its field darker, so the blocks stand out (also in grey)
            u_floorLift: currentTheme().sky.fieldLift === undefined ? 0.17 : currentTheme().sky.fieldLift,
            s_matrix: this.globalsLight.s_matrix, s_strength: this.globalsLight.s_strength,
            s_texel: this.globalsLight.s_texel, s_texelWorld: this.globalsLight.s_texelWorld,
        });
        twgl.drawBufferInfo(gl, this.buffers.floor);
    },
    // colour of the sun scaled to a maximum of 1: the light on the floor of the field has the same
    // strength by day and by night (only its tint changes), so the shadows read at every hour
    _sunTint: function () {
        var c = this.globalsLight.l_color, m = Math.max(c[0], c[1], c[2], 0.05);
        return [c[0] / m, c[1] / m, c[2] / m];
    },
    // unit vector from the floor towards the sun
    _toSun: function () {
        var d = this.globalsLight.l_dir, l = Math.hypot(d[0], d[1], d[2]) || 1;
        return [-d[0] / l, -d[1] / l, -d[2] / l];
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
            diffuseBar: { crossOrigin: 'anonymous', src: ASSET_BASE + "textures/bar/diffuse2.png" },
            normalBar: { crossOrigin: 'anonymous', src: ASSET_BASE + "textures/bar/normal2.png" },
        });

        // procedural textures of the neon look, drawn on canvases (lib/ourUtils.js makeNeonTextures)
        var made = makeNeonTextures();
        for (var k in made) this.textures[k] = twgl.createTexture(gl, { src: made[k] });
        // the 2021 block maps start flat and are filled by load2021; a black canvas replaces the wall neon in 2021
        this.textures.block2021Diffuse = twgl.createTexture(gl, { src: made.white });
        this.textures.block2021Normal = twgl.createTexture(gl, { src: made.flatNormal });
        this.blackCanvas = made.black;
        // the normal map of the walls: flat, or the one of 2021 with the Original theme (applyTheme)
        this.textures.wallNormal = twgl.createTexture(gl, { src: made.flatNormal });
        this.flatNormalCanvas = made.flatNormal;
        // high resolution maps of the blocks: they replace the small canvas versions above as soon
        // as they load, in the same texture objects (blocks already built keep working)
        var self = this;
        [["blockNormal", "block_normal.png"], ["blockDiffuse", "block_diffuse.png"], ["blockGlow", "block_glow.png"]].forEach(function (m) {
            var img = new Image();
            img.crossOrigin = "anonymous";
            img.onload = function () { twgl.setTextureFromElement(gl, self.textures[m[0]], img); };
            img.src = ASSET_BASE + "textures/" + m[1] + "?v=" + TEXTURE_VERSION;
        });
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
            particle: twgl.createProgramInfo(gl, [vsParticle, fsParticle]),
            lightTextureNormal: twgl.createProgramInfo(gl, [vsLightTextureNormal, fsLightTextureNormal]),
            depth: twgl.createProgramInfo(gl, [vsDepth, fsDepth]),
        }
        // the shadow map sits in its own texture unit in every program that reads it
        var unit = this.shadow.UNIT;
        [this.shaders.lightTextureNormal, this.shaders.floor].forEach(function (info) {
            gl.useProgram(info.program);
            gl.uniform1i(gl.getUniformLocation(info.program, "u_shadowMap"), unit);
        });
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
        if (uniforms.u_specStrength === undefined) uniforms.u_specStrength = 0.5;
        if (uniforms.u_shine === undefined) uniforms.u_shine = 32;
        if (uniforms.u_alpha === undefined) uniforms.u_alpha = 1;
        return {
            name : name,
            center : center,
            dimensions : dimensions,
            uniforms: uniforms,
            programInfo: program,
            bufferInfo: this.bufferFor(geometry),
            updateLocal() {},
        }
    },

    // GL buffers of a geometry, made once: every ball, block, capsule and wall that uses the same
    // geometry object shares them (a restart or a multiball creates no new buffer)
    bufferFor(geometry) {
        if (!this._bufferCache) this._bufferCache = new WeakMap();
        var info = this._bufferCache.get(geometry);
        if (!info) {
            info = twgl.createBufferInfoFromArrays(gl, geometry);
            this._bufferCache.set(geometry, info);
        }
        return info;
    },

    // icon texture of a power-up symbol, drawn once for the whole page (the icons do not depend on
    // the theme or the game): { texture, sampler } as a uniform
    iconTexture(symbol) {
        if (!this._icons) this._icons = {};
        if (!this._icons[symbol]) this._icons[symbol] = twgl.createTexture(gl, { src: makePowerUpIcon(symbol) });
        return { texture: this._icons[symbol], sampler: this.samplers.nearest };
    }

}


// Bloom, WebGL 2. Scene -> multisampled framebuffer -> resolved texture; the bright pass (half
// resolution) keeps what is above THRESHOLD, a horizontal and a vertical Gaussian blur (quarter
// resolution) spread it, and the composite adds it to the scene on the screen. The lab overlays are drawn
// after, straight on the screen, so they are never blurred. Brightness order (ball > bar > power-ups >
// blocks > walls > background) comes from the scene itself: the threshold is above the walls.
setup.bloom = {
    on: true,
    strength: 1,
    THRESHOLD: 0.88,
    SPREAD: 1.6,
    supported: true,
    w: 0, h: 0,
    res: null,
    active: false,

    _program: function (name, fs) {
        if (!setup.shaders[name]) setup.shaders[name] = twgl.createProgramInfo(gl, [vsFull, fs]);
        return setup.shaders[name];
    },
    _texture: function (w, h) {
        var t = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, t);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        return t;
    },
    _target: function (w, h) {
        var t = { tex: this._texture(w, h), fbo: gl.createFramebuffer(), w: w, h: h };
        gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t.tex, 0);
        return t;
    },
    // frees what was made for the old size
    _free: function () {
        var r = this.res;
        if (!r) return;
        [r.scene, r.half, r.quarterA, r.quarterB].forEach(function (t) { gl.deleteTexture(t.tex); gl.deleteFramebuffer(t.fbo); });
        gl.deleteFramebuffer(r.msaaFbo);
        gl.deleteRenderbuffer(r.msaaColor);
        gl.deleteRenderbuffer(r.msaaDepth);
        this.res = null;
    },
    // buffers for a canvas of w x h device pixels (a resize or another pixel ratio makes new ones)
    ensure: function (w, h) {
        if (this.res && this.w === w && this.h === h) return true;
        this._free();
        this.w = w; this.h = h;
        var hw = Math.max(1, w >> 1), hh = Math.max(1, h >> 1), qw = Math.max(1, w >> 2), qh = Math.max(1, h >> 2);
        var r = { scene: this._target(w, h), half: this._target(hw, hh), quarterA: this._target(qw, qh), quarterB: this._target(qw, qh) };
        var samples = Math.min(4, gl.getParameter(gl.MAX_SAMPLES));
        r.msaaColor = gl.createRenderbuffer();
        gl.bindRenderbuffer(gl.RENDERBUFFER, r.msaaColor);
        gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.RGBA8, w, h);
        r.msaaDepth = gl.createRenderbuffer();
        gl.bindRenderbuffer(gl.RENDERBUFFER, r.msaaDepth);
        gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.DEPTH_COMPONENT24, w, h);
        r.msaaFbo = gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, r.msaaFbo);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, r.msaaColor);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, r.msaaDepth);
        var ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        this.res = r;
        if (!ok) { this.supported = false; this._free(); return false; }
        return true;
    },
    // called before the scene is drawn: true when it goes into the bloom buffer
    begin: function () {
        this.active = false;
        if (!this.on || !this.supported || this.strength <= 0) return false;
        if (!this.ensure(gl.canvas.width, gl.canvas.height)) return false;
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.res.msaaFbo);
        gl.viewport(0, 0, this.w, this.h);
        this.active = true;
        return true;
    },
    _pass: function (info, target, uniforms) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
        gl.viewport(0, 0, target.w, target.h);
        gl.useProgram(info.program);
        twgl.setBuffersAndAttributes(gl, info, setup.buffers.quad);
        twgl.setUniforms(info, uniforms);
        twgl.drawBufferInfo(gl, setup.buffers.quad);
    },
    // after the scene: resolve, extract, blur, add to the screen
    end: function () {
        if (!this.active) return;
        this.active = false;
        var r = this.res;
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, r.msaaFbo);
        gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, r.scene.fbo);
        gl.blitFramebuffer(0, 0, this.w, this.h, 0, 0, this.w, this.h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
        gl.disable(gl.DEPTH_TEST);
        gl.disable(gl.CULL_FACE);
        gl.disable(gl.BLEND);
        var bright = this._program("bloomBright", fsBright), blur = this._program("bloomBlur", fsBlur), comp = this._program("bloomComposite", fsComposite);
        // bright pass: half resolution, every output texel averages 2 x 2 scene texels
        this._pass(bright, r.half, { u_scene: r.scene.tex, u_threshold: this.THRESHOLD });
        // horizontal blur down to quarter resolution, then vertical blur
        this._pass(blur, r.quarterA, { u_tex: r.half.tex, u_step: [this.SPREAD / r.half.w, 0] });
        this._pass(blur, r.quarterB, { u_tex: r.quarterA.tex, u_step: [0, this.SPREAD / r.quarterA.h] });
        // composite on the screen
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.viewport(0, 0, this.w, this.h);
        gl.useProgram(comp.program);
        twgl.setBuffersAndAttributes(gl, comp, setup.buffers.quad);
        twgl.setUniforms(comp, { u_scene: r.scene.tex, u_bloom: r.quarterB.tex, u_strength: this.strength });
        twgl.drawBufferInfo(gl, setup.buffers.quad);
        gl.enable(gl.DEPTH_TEST);
        gl.enable(gl.CULL_FACE);
    },
};

// Shadow map, WebGL 2. render() draws the depth of every caster from the sun into a depth texture with an
// orthographic projection fitted to the arena (lib/shadow.js), once per frame before the scene. The receivers
// (the lit shader and the floor) read it through a comparison sampler with linear filtering (hardware PCF).
// A slope-scaled polygon offset here plus a normal offset in the receivers keep the surfaces free of acne.
setup.shadow = {
    on: true,
    strength: typeof Shadow !== "undefined" ? Shadow.DEFAULT_STRENGTH : 0.4,
    supported: true,
    size: 0,
    UNIT: 7,
    VIEW_UNIT: 6,
    INSET_CSS: 150,
    tex: null, fbo: null, cmpSampler: null, viewSampler: null,
    // true when the map was drawn this frame
    ready: false,
    drawn: 0,

    init: function () {
        // smaller map on phones: judged by the shorter side of the screen in CSS pixels
        this.size = Shadow.mapSize(Math.min(screen.width, screen.height), gl.getParameter(gl.MAX_TEXTURE_SIZE));
        var size = this.size;
        this.tex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, this.tex);
        gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, size, size);
        // nearest and no comparison on the texture itself; the samplers below choose how it is read
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        this.fbo = gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.tex, 0);
        gl.drawBuffers([gl.NONE]);
        gl.readBuffer(gl.NONE);
        this.supported = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        // comparison sampler: the hardware compares the reference depth and filters the 2 x 2 results
        this.cmpSampler = gl.createSampler();
        gl.samplerParameteri(this.cmpSampler, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.samplerParameteri(this.cmpSampler, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.samplerParameteri(this.cmpSampler, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.samplerParameteri(this.cmpSampler, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.samplerParameteri(this.cmpSampler, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
        gl.samplerParameteri(this.cmpSampler, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
        // plain sampler for the lab inset
        this.viewSampler = gl.createSampler();
        gl.samplerParameteri(this.viewSampler, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
        gl.samplerParameteri(this.viewSampler, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        gl.samplerParameteri(this.viewSampler, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.samplerParameteri(this.viewSampler, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        // the unit always holds a valid depth texture, even with the shadows off
        this._bind();
    },
    _bind: function () {
        gl.activeTexture(gl.TEXTURE0 + this.UNIT);
        gl.bindTexture(gl.TEXTURE_2D, this.tex);
        gl.bindSampler(this.UNIT, this.cmpSampler);
        gl.activeTexture(gl.TEXTURE0);
    },
    active: function () { return this.on && this.supported && this.strength > 0; },

    // casters: list of { world (row-major, like u_world), bufferInfo }
    render: function (casters) {
        var L = setup.globalsLight;
        this.ready = false;
        if (!this.active()) { L.s_strength = 0; return; }
        var fit = Shadow.lightMatrix(L.l_dir);
        L.s_matrix = utils.transposeMatrix(fit.matrix);
        L.s_strength = this.strength;
        L.s_texel = 1 / this.size;
        L.s_texelWorld = Math.max(fit.width, fit.height) / this.size;
        var prog = setup.shaders.depth;
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
        gl.viewport(0, 0, this.size, this.size);
        // thin panels (the walls) have one side only: draw every face
        gl.disable(gl.CULL_FACE);
        gl.enable(gl.DEPTH_TEST);
        gl.depthMask(true);
        gl.disable(gl.BLEND);
        gl.clear(gl.DEPTH_BUFFER_BIT);
        gl.enable(gl.POLYGON_OFFSET_FILL);
        gl.polygonOffset(2.0, 4.0);
        gl.useProgram(prog.program);
        twgl.setUniforms(prog, { u_lightVP: L.s_matrix });
        for (var i = 0; i < casters.length; i++) {
            var c = casters[i];
            twgl.setBuffersAndAttributes(gl, prog, c.bufferInfo);
            twgl.setUniforms(prog, { u_world: c.world });
            twgl.drawBufferInfo(gl, c.bufferInfo);
        }
        gl.disable(gl.POLYGON_OFFSET_FILL);
        gl.enable(gl.CULL_FACE);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.viewport(0, 0, gl.canvas.width, gl.canvas.height);
        this._bind();
        this.ready = true;
        this.drawn = casters.length;
    },

    // lab mode: the depth texture in a small square in the bottom-left corner, drawn straight on the screen
    drawInset: function () {
        var label = document.getElementById("lab-shadow-label");
        var show = typeof lab !== "undefined" && lab.on && this.ready;
        if (!label && show) {
            label = document.createElement("div");
            label.id = "lab-shadow-label";
            label.textContent = "Shadow map (depth seen from the sun)";
            label.style.cssText = "position:fixed;left:8px;bottom:" + (this.INSET_CSS + 12) + "px;font:11px monospace;color:#9fe7ff;pointer-events:none;z-index:5";
            document.body.appendChild(label);
        }
        if (label) label.style.display = show ? "block" : "none";
        if (!show) return;
        var ratio = gl.canvas.width / Math.max(1, gl.canvas.clientWidth);
        var px = Math.round(this.INSET_CSS * ratio), m = Math.round(8 * ratio);
        var info = setup.bloom._program("shadowView", fsDepthView);
        gl.useProgram(info.program);
        twgl.setBuffersAndAttributes(gl, info, setup.buffers.quad);
        gl.activeTexture(gl.TEXTURE0 + this.VIEW_UNIT);
        gl.bindTexture(gl.TEXTURE_2D, this.tex);
        gl.bindSampler(this.VIEW_UNIT, this.viewSampler);
        gl.uniform1i(gl.getUniformLocation(info.program, "u_depth"), this.VIEW_UNIT);
        gl.activeTexture(gl.TEXTURE0);
        gl.disable(gl.DEPTH_TEST);
        gl.disable(gl.CULL_FACE);
        gl.viewport(m, m, px, px);
        twgl.drawBufferInfo(gl, setup.buffers.quad);
        gl.viewport(0, 0, gl.canvas.width, gl.canvas.height);
        gl.enable(gl.DEPTH_TEST);
        gl.enable(gl.CULL_FACE);
        gl.bindSampler(this.VIEW_UNIT, null);
    },
};
