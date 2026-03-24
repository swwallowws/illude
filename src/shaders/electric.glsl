// Electric Field Shader
// Perceptual mechanism: energy visualization via field intensity

precision highp float;

uniform vec2 u_resolution;
uniform float u_time;

uniform float u_numCharges;
uniform float u_chargeStrength;
uniform float u_chargeSpread;
uniform float u_fieldDecay;
uniform float u_glowIntensity;
uniform float u_motionSpeed;

uniform float u_rms;
uniform float u_bass;
uniform float u_centroid;
uniform float u_flux;

#define PI 3.14159265359
#define TAU 6.28318530718
#define MAX_CHARGES 8
#define EPSILON 0.001

vec3 hsv2rgb(vec3 c) {
    vec4 K = vec4(1.0, 2.0 / 3.0, 1.0 / 3.0, 3.0);
    vec3 p = abs(fract(c.xxx + K.xyz) * 6.0 - K.www);
    return c.z * mix(K.xxx, clamp(p - K.xxx, 0.0, 1.0), c.y);
}

// Compute charge position based on index and time
vec2 getChargePos(int i, float t, float spread) {
    float fi = float(i);
    float angle = fi * TAU / 8.0 + t * (0.5 + fi * 0.1);
    float radius = spread * (0.3 + 0.2 * sin(t * 0.7 + fi * 1.5));
    return vec2(cos(angle), sin(angle)) * radius;
}

// Charge sign alternates
float getChargeSign(int i) {
    return mod(float(i), 2.0) < 0.5 ? 1.0 : -1.0;
}

void main() {
    vec2 uv = (gl_FragCoord.xy - 0.5 * u_resolution) / min(u_resolution.x, u_resolution.y);

    int numCharges = int(u_numCharges);
    float t = u_time * u_motionSpeed;
    float spread = u_chargeSpread + u_centroid * 0.3;
    float strength = u_chargeStrength + u_bass * 0.5;

    // Accumulate field from all charges
    vec2 E = vec2(0.0);
    float potential = 0.0;

    for (int i = 0; i < MAX_CHARGES; i++) {
        if (i >= numCharges) break;

        vec2 chargePos = getChargePos(i, t, spread);
        float chargeSign = getChargeSign(i);

        vec2 r = uv - chargePos;
        float dist = length(r);

        // Inverse power law with configurable decay
        float falloff = pow(dist + EPSILON, u_fieldDecay);
        float fieldMag = strength * chargeSign / falloff;

        E += normalize(r + vec2(EPSILON)) * fieldMag;
        potential += fieldMag;
    }

    // Field magnitude
    float fieldIntensity = length(E);

    // Normalize and apply glow
    float glow = fieldIntensity * u_glowIntensity * (0.8 + u_rms * 0.4);
    glow = 1.0 - exp(-glow * 0.5);

    // Color based on potential
    float hue = 0.6 + potential * 0.1;
    hue = fract(hue);
    float sat = 0.7 - glow * 0.2;
    float val = glow;

    vec3 color = hsv2rgb(vec3(hue, sat, val));

    // Highlight at charge positions
    for (int i = 0; i < MAX_CHARGES; i++) {
        if (i >= numCharges) break;
        vec2 chargePos = getChargePos(i, t, spread);
        float dist = length(uv - chargePos);
        float chargeGlow = exp(-dist * 20.0) * (0.5 + u_rms * 0.5);
        float chargeSign = getChargeSign(i);
        vec3 chargeColor = chargeSign > 0.0 ? vec3(1.0, 0.3, 0.2) : vec3(0.2, 0.5, 1.0);
        color += chargeColor * chargeGlow;
    }

    // Vignette
    float r_dist = length(uv);
    float vignette = 1.0 - smoothstep(0.6, 1.3, r_dist);
    color *= vignette * 0.7 + 0.3;

    gl_FragColor = vec4(color, 1.0);
}
