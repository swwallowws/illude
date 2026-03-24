// Electric Field - Displacement Output Mode
// Outputs field vectors as UV displacement (RG = direction, B = magnitude)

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

vec2 getChargePos(int i, float t, float spread) {
    float fi = float(i);
    float angle = fi * TAU / 8.0 + t * (0.5 + fi * 0.1);
    float radius = spread * (0.3 + 0.2 * sin(t * 0.7 + fi * 1.5));
    return vec2(cos(angle), sin(angle)) * radius;
}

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

    for (int i = 0; i < MAX_CHARGES; i++) {
        if (i >= numCharges) break;

        vec2 chargePos = getChargePos(i, t, spread);
        float chargeSign = getChargeSign(i);

        vec2 r = uv - chargePos;
        float dist = length(r);

        float falloff = pow(dist + EPSILON, u_fieldDecay);
        float fieldMag = strength * chargeSign / falloff;

        E += normalize(r + vec2(EPSILON)) * fieldMag;
    }

    // Field magnitude for intensity
    float magnitude = length(E);

    // Normalize field direction and scale for displacement
    // Scale factor controls how much distortion is applied
    float scaleFactor = u_glowIntensity * 0.1 * (0.8 + u_rms * 0.4);
    vec2 displacement = E * scaleFactor;

    // Clamp displacement to reasonable range and encode to 0-1
    // We use 0.5 as center (no displacement), so range is -0.5 to +0.5
    displacement = clamp(displacement, -0.5, 0.5);
    vec2 encoded = displacement + 0.5;

    // Output: RG = displacement (encoded), B = magnitude (for visualization)
    float encodedMag = 1.0 - exp(-magnitude * 0.5);

    gl_FragColor = vec4(encoded, encodedMag, 1.0);
}
