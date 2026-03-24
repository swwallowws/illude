// Moiré Interference - Distortable Version
// Accepts a displacement texture to warp UVs before rendering

precision highp float;

uniform vec2 u_resolution;
uniform float u_time;

uniform float u_k;
uniform float u_theta1;
uniform float u_theta2;
uniform float u_phi1;
uniform float u_phi2;
uniform float u_sharpness;

uniform float u_rms;
uniform float u_centroid;
uniform float u_bass;
uniform float u_mid;
uniform float u_high;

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

void main() {
    vec2 uv = (gl_FragCoord.xy - 0.5 * u_resolution) / min(u_resolution.x, u_resolution.y);

    // Sample displacement texture (encoded as 0.5 = no displacement)
    vec2 texCoord = gl_FragCoord.xy / u_resolution;
    vec4 dispSample = texture2D(u_displacement, texCoord);
    vec2 displacement = (dispSample.rg - 0.5) * 2.0 * u_distortStrength;

    // Apply displacement
    uv += displacement;

    uv *= 2.0;

    // Two linear gratings at different angles
    float wave1 = sin(u_k * (uv.x * cos(u_theta1) + uv.y * sin(u_theta1)) + u_phi1);
    float wave2 = sin(u_k * (uv.x * cos(u_theta2) + uv.y * sin(u_theta2)) + u_phi2);

    // Blend between sine and square based on sharpness
    float g1 = mix(wave1, sign(wave1), u_sharpness);
    float g2 = mix(wave2, sign(wave2), u_sharpness);

    // Moiré interference pattern
    float field = g1 * g2;
    float luminance = field * 0.5 + 0.5;

    // Color based on angle difference
    float angleDiff = abs(u_theta1 - u_theta2);
    float hue = angleDiff / PI + u_time * 0.02;
    float saturation = 0.1 + (u_mid + u_high) * 0.3;

    vec3 color = hsv2rgb(vec3(hue, saturation, luminance));

    // Vignette
    float r = length(uv) / 2.0;
    float vignette = 1.0 - smoothstep(0.6, 1.4, r);
    color *= vignette;

    color *= 0.85 + u_rms * 0.3;

    gl_FragColor = vec4(color, 1.0);
}
