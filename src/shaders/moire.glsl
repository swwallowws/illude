// Moiré Interference Field Shader
// Perceptual mechanism: beating between overlapping gratings; depth from interference

precision highp float;

uniform vec2 u_resolution;
uniform float u_time;

// Shader parameters
uniform float u_k;          // Grating frequency [5-50]
uniform float u_theta1;     // Angle of first grating [0-π]
uniform float u_theta2;     // Angle of second grating [0-π]
uniform float u_phi1;       // Phase of first grating [continuous]
uniform float u_phi2;       // Phase of second grating [continuous]

// Audio-reactive uniforms
uniform float u_rms;
uniform float u_centroid;
uniform float u_bass;
uniform float u_mid;
uniform float u_high;

#define PI 3.14159265359
#define TAU 6.28318530718

vec3 hsv2rgb(vec3 c) {
    vec4 K = vec4(1.0, 2.0 / 3.0, 1.0 / 3.0, 3.0);
    vec3 p = abs(fract(c.xxx + K.xyz) * 6.0 - K.www);
    return c.z * mix(K.xxx, clamp(p - K.xxx, 0.0, 1.0), c.y);
}

void main() {
    // Normalized coordinates centered at origin, aspect-corrected
    vec2 uv = (gl_FragCoord.xy - 0.5 * u_resolution) / min(u_resolution.x, u_resolution.y);

    // Scale up for visible grating lines
    uv *= 2.0;

    // Two linear gratings at different angles
    // Each grating is a sine wave along its perpendicular direction
    float g1 = sin(u_k * (uv.x * cos(u_theta1) + uv.y * sin(u_theta1)) + u_phi1);
    float g2 = sin(u_k * (uv.x * cos(u_theta2) + uv.y * sin(u_theta2)) + u_phi2);

    // Moiré interference: multiply the two gratings
    // This creates beating patterns where the gratings align/misalign
    float field = g1 * g2;

    // Alternative: additive interference (different character)
    // float field = (g1 + g2) * 0.5;

    // Map to 0-1 range
    float luminance = field * 0.5 + 0.5;

    // Color based on interference pattern
    // The angle difference creates the moiré pattern wavelength
    float angleDiff = abs(u_theta1 - u_theta2);
    float hue = angleDiff / PI + u_time * 0.02;

    // Saturation increases with audio mid/high energy
    float saturation = 0.1 + (u_mid + u_high) * 0.3;

    vec3 color = hsv2rgb(vec3(hue, saturation, luminance));

    // Subtle vignette
    float r = length(uv) / 2.0;
    float vignette = 1.0 - smoothstep(0.6, 1.4, r);
    color *= vignette;

    // Brightness pulse with RMS
    color *= 0.85 + u_rms * 0.3;

    gl_FragColor = vec4(color, 1.0);
}
