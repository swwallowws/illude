// World Engine - Domain-Warped Noise Field
// A drifting, self-similar procedural dreamscape

precision highp float;

uniform vec2 u_resolution;
uniform float u_time;

// Camera uniforms (set by world.js)
uniform vec2 u_cameraPos;     // Current position in the noise field
uniform float u_zoom;          // Zoom level (affects scale)

// World parameters
uniform float u_warpIntensity; // How much domain warping (0-1)
uniform float u_colorShift;    // Hue rotation
uniform float u_contrast;      // Output contrast
uniform float u_speed;         // Time evolution speed

// Audio features
uniform float u_rms;
uniform float u_centroid;
uniform float u_bass;
uniform float u_flux;

#define PI 3.14159265359
#define TAU 6.28318530718

// ============================================================================
// NOISE FUNCTIONS (inlined from fbm.glsl for single-file compilation)
// ============================================================================

vec3 mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 mod289(vec4 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 permute(vec4 x) { return mod289(((x * 34.0) + 1.0) * x); }
vec4 taylorInvSqrt(vec4 r) { return 1.79284291400159 - 0.85373472095314 * r; }

float snoise(vec2 v) {
    const vec4 C = vec4(0.211324865405187, 0.366025403784439, -0.577350269189626, 0.024390243902439);
    vec2 i = floor(v + dot(v, C.yy));
    vec2 x0 = v - i + dot(i, C.xx);
    vec2 i1 = (x0.x > x0.y) ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
    vec4 x12 = x0.xyxy + C.xxzz;
    x12.xy -= i1;
    i = mod289(vec2(i));
    vec3 p = permute(permute(i.y + vec3(0.0, i1.y, 1.0)) + i.x + vec3(0.0, i1.x, 1.0));
    vec3 m = max(0.5 - vec3(dot(x0, x0), dot(x12.xy, x12.xy), dot(x12.zw, x12.zw)), 0.0);
    m = m * m * m * m;
    vec3 x = 2.0 * fract(p * C.www) - 1.0;
    vec3 h = abs(x) - 0.5;
    vec3 ox = floor(x + 0.5);
    vec3 a0 = x - ox;
    m *= 1.79284291400159 - 0.85373472095314 * (a0 * a0 + h * h);
    vec3 g;
    g.x = a0.x * x0.x + h.x * x0.y;
    g.yz = a0.yz * x12.xz + h.yz * x12.yw;
    return 130.0 * dot(m, g);
}

float fbm(vec2 p, int octaves, float lacunarity, float gain) {
    float value = 0.0;
    float amplitude = 0.5;
    float frequency = 1.0;
    for (int i = 0; i < 8; i++) {
        if (i >= octaves) break;
        value += amplitude * snoise(p * frequency);
        frequency *= lacunarity;
        amplitude *= gain;
    }
    return value;
}

float fbm(vec2 p) {
    return fbm(p, 6, 2.0, 0.5);
}

// ============================================================================
// DOMAIN WARPING (Inigo Quilez technique)
// ============================================================================

// Single iteration of domain warping
vec2 warpOnce(vec2 p, float t) {
    return vec2(
        fbm(p + vec2(0.0, 0.0) + t * 0.1),
        fbm(p + vec2(5.2, 1.3) + t * 0.13)
    );
}

// Iterated domain warping - the heart of the world
float domainWarp(vec2 p, float t, float intensity) {
    // First warp
    vec2 q = warpOnce(p, t);

    // Second warp (feeds back on first)
    vec2 r = vec2(
        fbm(p + 4.0 * q * intensity + vec2(1.7, 9.2) + t * 0.07),
        fbm(p + 4.0 * q * intensity + vec2(8.3, 2.8) + t * 0.09)
    );

    // Final evaluation
    return fbm(p + 4.0 * r * intensity);
}

// Get gradient of the warp field (for shading)
vec2 warpGradient(vec2 p, float t, float intensity) {
    float eps = 0.01;
    float cx = domainWarp(p + vec2(eps, 0.0), t, intensity);
    float cy = domainWarp(p + vec2(0.0, eps), t, intensity);
    float c = domainWarp(p, t, intensity);
    return vec2(cx - c, cy - c) / eps;
}

// ============================================================================
// COLOR
// ============================================================================

vec3 hsv2rgb(vec3 c) {
    vec4 K = vec4(1.0, 2.0 / 3.0, 1.0 / 3.0, 3.0);
    vec3 p = abs(fract(c.xxx + K.xyz) * 6.0 - K.www);
    return c.z * mix(K.xxx, clamp(p - K.xxx, 0.0, 1.0), c.y);
}

vec3 palette(float t, float shift) {
    // Dreamy color palette based on warp value
    float hue = fract(t * 0.3 + shift);
    float sat = 0.4 + 0.3 * sin(t * PI);
    float val = 0.5 + 0.4 * t;
    return hsv2rgb(vec3(hue, sat, val));
}

// ============================================================================
// MAIN
// ============================================================================

void main() {
    // Normalized coordinates centered at origin
    vec2 uv = (gl_FragCoord.xy - 0.5 * u_resolution) / min(u_resolution.x, u_resolution.y);

    // Apply camera transform
    float zoom = u_zoom * (0.8 + u_centroid * 0.4); // Centroid affects zoom
    vec2 worldPos = uv / zoom + u_cameraPos;

    // Time with speed modulation
    float t = u_time * u_speed * (0.5 + u_rms * 1.0);

    // Warp intensity affected by audio (flatness would go here, using bass for now)
    float warpAmount = u_warpIntensity * (0.7 + u_bass * 0.6);

    // Domain-warped noise field
    float field = domainWarp(worldPos, t, warpAmount);

    // Get gradient for pseudo-3D shading
    vec2 grad = warpGradient(worldPos, t, warpAmount);
    float lighting = 0.5 + 0.5 * dot(normalize(grad + vec2(0.001)), vec2(0.7, 0.7));

    // Color based on field value
    vec3 color = palette(field, u_colorShift + t * 0.05);

    // Apply lighting/shading
    color *= 0.6 + 0.4 * lighting;

    // Apply contrast
    float contrast = u_contrast * (0.8 + u_rms * 0.4);
    color = mix(vec3(0.5), color, contrast);

    // Subtle vignette
    float vignette = 1.0 - 0.3 * length(uv);
    color *= vignette;

    // Audio-reactive brightness boost
    color *= 0.85 + u_rms * 0.3;

    // Flux adds subtle flicker/pulse
    color += vec3(u_flux * 0.1);

    gl_FragColor = vec4(color, 1.0);
}
