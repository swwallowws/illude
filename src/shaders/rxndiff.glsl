// Reaction-Diffusion (Gray-Scott) Shader
// Perceptual mechanism: figure/ground ambiguity, organic pattern evolution

// This shader has two passes:
// 1. Simulation pass: updates chemical concentrations A and B
// 2. Display pass: renders the result to screen

// === SIMULATION PASS ===
// Reads previous state from texture, computes Gray-Scott update

precision highp float;

uniform vec2 u_resolution;
uniform sampler2D u_prevState;  // Previous frame's state (R=A, G=B)

uniform float u_feed;      // Feed rate (f): how fast A is replenished [0.01-0.1]
uniform float u_kill;      // Kill rate (k): how fast B dies [0.04-0.07]
uniform float u_diffuseA;  // Diffusion rate of A [0.8-1.0]
uniform float u_diffuseB;  // Diffusion rate of B [0.2-0.6]
uniform float u_dt;        // Timestep [0.5-1.5]

uniform float u_rms;
uniform float u_bass;

void main() {
    vec2 texel = 1.0 / u_resolution;
    vec2 uv = gl_FragCoord.xy / u_resolution;

    // Sample current state
    vec4 state = texture2D(u_prevState, uv);
    float A = state.r;
    float B = state.g;

    // Compute Laplacian using 3x3 kernel
    // Weights: center = -1, adjacent = 0.2, diagonal = 0.05
    float laplacianA = 0.0;
    float laplacianB = 0.0;

    // Adjacent neighbors (weight: 0.2)
    laplacianA += texture2D(u_prevState, uv + vec2(-texel.x, 0.0)).r * 0.2;
    laplacianA += texture2D(u_prevState, uv + vec2(texel.x, 0.0)).r * 0.2;
    laplacianA += texture2D(u_prevState, uv + vec2(0.0, -texel.y)).r * 0.2;
    laplacianA += texture2D(u_prevState, uv + vec2(0.0, texel.y)).r * 0.2;

    laplacianB += texture2D(u_prevState, uv + vec2(-texel.x, 0.0)).g * 0.2;
    laplacianB += texture2D(u_prevState, uv + vec2(texel.x, 0.0)).g * 0.2;
    laplacianB += texture2D(u_prevState, uv + vec2(0.0, -texel.y)).g * 0.2;
    laplacianB += texture2D(u_prevState, uv + vec2(0.0, texel.y)).g * 0.2;

    // Diagonal neighbors (weight: 0.05)
    laplacianA += texture2D(u_prevState, uv + vec2(-texel.x, -texel.y)).r * 0.05;
    laplacianA += texture2D(u_prevState, uv + vec2(texel.x, -texel.y)).r * 0.05;
    laplacianA += texture2D(u_prevState, uv + vec2(-texel.x, texel.y)).r * 0.05;
    laplacianA += texture2D(u_prevState, uv + vec2(texel.x, texel.y)).r * 0.05;

    laplacianB += texture2D(u_prevState, uv + vec2(-texel.x, -texel.y)).g * 0.05;
    laplacianB += texture2D(u_prevState, uv + vec2(texel.x, -texel.y)).g * 0.05;
    laplacianB += texture2D(u_prevState, uv + vec2(-texel.x, texel.y)).g * 0.05;
    laplacianB += texture2D(u_prevState, uv + vec2(texel.x, texel.y)).g * 0.05;

    // Subtract center (total weight = 0.8 + 0.2 = 1.0, so center = -1.0)
    laplacianA -= A;
    laplacianB -= B;

    // Gray-Scott reaction
    float reaction = A * B * B;

    // Update equations
    float feed = u_feed + u_rms * 0.02;  // Audio boosts feed rate
    float kill = u_kill;

    float nextA = A + (u_diffuseA * laplacianA - reaction + feed * (1.0 - A)) * u_dt;
    float nextB = B + (u_diffuseB * laplacianB + reaction - (feed + kill) * B) * u_dt;

    // Clamp to valid range
    nextA = clamp(nextA, 0.0, 1.0);
    nextB = clamp(nextB, 0.0, 1.0);

    gl_FragColor = vec4(nextA, nextB, 0.0, 1.0);
}
