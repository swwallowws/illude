// Geometric Distortion Field Shader
// Perceptual mechanism: Zöllner/Hering class — straight lines appear bent

precision highp float;

uniform vec2 u_resolution;
uniform float u_time;

uniform float u_gridFreq;      // Base grid frequency
uniform float u_distortAmt;    // Distortion amplitude
uniform float u_distortFreq;   // Distortion wave frequency
uniform float u_phase;         // Animation phase
uniform float u_lineWidth;     // Grid line thickness

uniform float u_rms;
uniform float u_flux;
uniform float u_bass;

#define PI 3.14159265359
#define TAU 6.28318530718

void main() {
    vec2 uv = (gl_FragCoord.xy - 0.5 * u_resolution) / min(u_resolution.x, u_resolution.y);

    // Distortion field - displaces UV before sampling grid
    float distortAmt = u_distortAmt + u_flux * 0.15;

    vec2 distortion = distortAmt * vec2(
        sin(u_distortFreq * uv.y * TAU + u_phase),
        sin(u_distortFreq * uv.x * TAU + u_phase * 0.7)
    );

    // Add radial ripple triggered by transients
    float r = length(uv);
    float ripple = sin(r * 20.0 - u_time * 5.0) * u_flux * 0.1 * exp(-r * 3.0);
    distortion += vec2(ripple);

    // Apply distortion
    vec2 distortedUV = uv + distortion;

    // Draw grid pattern on distorted coordinates
    float gridFreq = u_gridFreq + u_bass * 5.0;

    // Vertical and horizontal lines
    float lineV = abs(fract(distortedUV.x * gridFreq) - 0.5);
    float lineH = abs(fract(distortedUV.y * gridFreq) - 0.5);

    // Line thickness (thinner = sharper illusion)
    float thickness = u_lineWidth * (1.0 - u_rms * 0.3);

    float grid = min(lineV, lineH);
    float lines = 1.0 - smoothstep(0.0, thickness, grid);

    // Color: white lines on dark background
    vec3 bgColor = vec3(0.02);
    vec3 lineColor = vec3(0.9 + u_rms * 0.1);

    vec3 color = mix(bgColor, lineColor, lines);

    // Subtle vignette
    float vignette = 1.0 - smoothstep(0.5, 1.2, r);
    color *= vignette * 0.5 + 0.5;

    gl_FragColor = vec4(color, 1.0);
}
