// Radial Sine Grating Shader
// Perceptual mechanism: motion from static luminance gradients (rotating snakes family)

precision highp float;

uniform vec2 u_resolution;
uniform float u_time;

// Shader parameters
uniform float u_k;              // Ring density (spatial frequency) [1-30]
uniform float u_phase;          // Drives perceived rotation [continuous]
uniform float u_spiralTightness; // 0 = pure rings, TAU = tight spiral [0-TAU]
uniform float u_contrast;       // Luminance amplitude [0-1]

// Audio-reactive uniforms
uniform float u_rms;            // RMS amplitude [0-1]
uniform float u_centroid;       // Spectral centroid [0-1]
uniform float u_bass;           // Bass band energy [0-1]

#define PI 3.14159265359
#define TAU 6.28318530718

// HSV to RGB conversion
vec3 hsv2rgb(vec3 c) {
    vec4 K = vec4(1.0, 2.0 / 3.0, 1.0 / 3.0, 3.0);
    vec3 p = abs(fract(c.xxx + K.xyz) * 6.0 - K.www);
    return c.z * mix(K.xxx, clamp(p - K.xxx, 0.0, 1.0), c.y);
}

void main() {
    // Normalized coordinates centered at origin, aspect-corrected
    vec2 uv = (gl_FragCoord.xy - 0.5 * u_resolution) / min(u_resolution.x, u_resolution.y);

    // Polar coordinates
    float r = length(uv);
    float theta = atan(uv.y, uv.x);

    // Core radial sine grating formula
    // sin(k * r - phase + spiralTightness * theta)
    float pattern = sin(u_k * r * TAU - u_phase + u_spiralTightness * theta);

    // Apply contrast
    pattern = pattern * u_contrast;

    // Map to grayscale with slight offset for visibility
    float luminance = 0.5 + 0.5 * pattern;

    // Optional: Add subtle color based on angle for visual interest
    // The base illusion works best in grayscale, but we can add
    // very subtle hue variation
    float hue = theta / TAU + 0.5; // Map angle to [0, 1]
    float saturation = 0.05; // Very subtle

    vec3 color = hsv2rgb(vec3(hue, saturation, luminance));

    // Vignette effect - darken edges
    float vignette = 1.0 - smoothstep(0.5, 1.2, r);
    color *= vignette;

    gl_FragColor = vec4(color, 1.0);
}
