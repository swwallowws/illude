// Reaction-Diffusion Display Shader
// Visualizes the simulation state as color

precision highp float;

uniform vec2 u_resolution;
uniform sampler2D u_prevState;
uniform float u_time;
uniform float u_rms;

vec3 hsv2rgb(vec3 c) {
    vec4 K = vec4(1.0, 2.0 / 3.0, 1.0 / 3.0, 3.0);
    vec3 p = abs(fract(c.xxx + K.xyz) * 6.0 - K.www);
    return c.z * mix(K.xxx, clamp(p - K.xxx, 0.0, 1.0), c.y);
}

void main() {
    vec2 uv = gl_FragCoord.xy / u_resolution;
    vec4 state = texture2D(u_prevState, uv);

    float B = state.g;

    // Visualize B concentration in dark yellow/gold
    float hue = 0.12 + B * 0.05;
    float sat = 0.8;
    float val = 0.05 + B * 0.5;

    vec3 color = hsv2rgb(vec3(hue, sat, val));
    color *= 0.9 + u_rms * 0.2;

    gl_FragColor = vec4(color, 1.0);
}
