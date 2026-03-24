// Distortion Field - Displacement Output Mode
// Outputs wave-based displacement vectors

precision highp float;

uniform vec2 u_resolution;
uniform float u_time;

uniform float u_gridFreq;
uniform float u_distortAmt;
uniform float u_distortFreq;
uniform float u_phase;
uniform float u_lineWidth;

uniform float u_rms;
uniform float u_flux;
uniform float u_bass;

#define PI 3.14159265359
#define TAU 6.28318530718

void main() {
    vec2 uv = (gl_FragCoord.xy - 0.5 * u_resolution) / min(u_resolution.x, u_resolution.y);

    float distortAmt = u_distortAmt + u_flux * 0.15;

    // Wave-based displacement
    vec2 displacement = distortAmt * vec2(
        sin(u_distortFreq * uv.y * TAU + u_phase),
        sin(u_distortFreq * uv.x * TAU + u_phase * 0.7)
    );

    // Radial ripple
    float r = length(uv);
    float ripple = sin(r * 20.0 - u_time * 5.0) * u_flux * 0.1 * exp(-r * 3.0);
    displacement += vec2(ripple);

    // Scale by audio
    displacement *= (1.0 + u_rms * 0.5);

    // Encode displacement to 0-1 range (0.5 = no displacement)
    displacement = clamp(displacement, -0.5, 0.5);
    vec2 encoded = displacement + 0.5;

    // Magnitude for visualization
    float magnitude = length(displacement) * 2.0;

    gl_FragColor = vec4(encoded, magnitude, 1.0);
}
