// Reaction-Diffusion (Gray-Scott) Simulation Shader
// Updates chemical concentrations A and B each frame

precision highp float;

uniform vec2 u_resolution;
uniform sampler2D u_prevState;

uniform float u_feed;
uniform float u_kill;
uniform float u_diffuseA;
uniform float u_diffuseB;
uniform float u_dt;

uniform float u_rms;

void main() {
    vec2 texel = 1.0 / u_resolution;
    vec2 uv = gl_FragCoord.xy / u_resolution;

    vec4 state = texture2D(u_prevState, uv);
    float A = state.r;
    float B = state.g;

    // Laplacian with 3x3 convolution kernel
    vec4 n = texture2D(u_prevState, uv + vec2(0.0, texel.y));
    vec4 s = texture2D(u_prevState, uv + vec2(0.0, -texel.y));
    vec4 e = texture2D(u_prevState, uv + vec2(texel.x, 0.0));
    vec4 w = texture2D(u_prevState, uv + vec2(-texel.x, 0.0));

    float lapA = (n.r + s.r + e.r + w.r) - 4.0 * A;
    float lapB = (n.g + s.g + e.g + w.g) - 4.0 * B;

    // Gray-Scott equations
    float reaction = A * B * B;
    float feed = u_feed + u_rms * 0.01;
    float kill = u_kill;

    float dA = u_diffuseA * lapA - reaction + feed * (1.0 - A);
    float dB = u_diffuseB * lapB + reaction - (feed + kill) * B;

    float nextA = clamp(A + dA * u_dt, 0.0, 1.0);
    float nextB = clamp(B + dB * u_dt, 0.0, 1.0);

    gl_FragColor = vec4(nextA, nextB, 0.0, 1.0);
}
