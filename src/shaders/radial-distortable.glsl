// Radial Sine Grating - Distortable Version
// Accepts a displacement texture to warp UVs before rendering

precision highp float;

uniform vec2 u_resolution;
uniform float u_time;

uniform float u_k;
uniform float u_phase;
uniform float u_spiralTightness;
uniform float u_contrast;

uniform float u_rms;
uniform float u_centroid;
uniform float u_bass;

// Displacement texture from distorter shader
uniform sampler2D u_displacement;
uniform float u_distortStrength;

#define PI 3.14159265359
#define TAU 6.28318530718

vec3 hsv2rgb(vec3 c) {
    vec4 K = vec4(1.0, 2.0 / 3.0, 1.0 / 3.0, 3.0);
    vec3 p = abs(fract(c.xxx + K.xyz) * 6.0 - K.www);
    return c.z * mix(K.xxx, clamp(p - K.xxx, 0.0, 1.0), c.y);
}

float peripheralDriftProfile(float t) {
    t = fract(t);
    float bands = floor(t * 4.0) / 4.0;
    float within = fract(t * 4.0);
    float asymmetric = pow(within, 0.7);
    return bands + asymmetric * 0.25;
}

vec3 rotatingSnakesColor(float t) {
    t = fract(t);
    vec3 black = vec3(0.0, 0.0, 0.0);
    vec3 blue = vec3(0.1, 0.2, 0.5);
    vec3 white = vec3(1.0, 1.0, 1.0);
    vec3 yellow = vec3(0.9, 0.85, 0.3);

    if (t < 0.25) {
        return mix(black, blue, t * 4.0);
    } else if (t < 0.5) {
        return mix(blue, white, (t - 0.25) * 4.0);
    } else if (t < 0.75) {
        return mix(white, yellow, (t - 0.5) * 4.0);
    } else {
        return mix(yellow, black, (t - 0.75) * 4.0);
    }
}

void main() {
    vec2 uv = (gl_FragCoord.xy - 0.5 * u_resolution) / min(u_resolution.x, u_resolution.y);

    // Sample displacement texture
    vec2 texCoord = gl_FragCoord.xy / u_resolution;
    vec4 dispSample = texture2D(u_displacement, texCoord);
    vec2 displacement = (dispSample.rg - 0.5) * 2.0 * u_distortStrength;

    // Apply displacement
    uv += displacement;

    float r = length(uv);
    float theta = atan(uv.y, uv.x);

    float k = u_k + u_centroid * 10.0;
    float spiralArms = floor(u_spiralTightness + 0.5);

    float radialComponent = k * r - u_phase / TAU;
    float spiralComponent = spiralArms * theta / TAU;
    float t = fract(radialComponent + spiralComponent);

    float sinePattern = sin(t * TAU) * 0.5 + 0.5;
    float driftPattern = peripheralDriftProfile(t);
    float pattern = mix(sinePattern, driftPattern, u_contrast);

    vec3 gray = vec3(pattern);
    vec3 snakes = rotatingSnakesColor(t);
    vec3 color = mix(gray, snakes, u_rms * 0.7);

    float vignette = 1.0 - smoothstep(0.5, 1.2, r);
    color *= vignette;
    color *= 0.9 + u_rms * 0.2;

    gl_FragColor = vec4(color, 1.0);
}
