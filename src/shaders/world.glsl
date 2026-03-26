// World Engine - Raymarched Fractal Dreamscape
// Drift through infinite self-similar geometry

precision highp float;

uniform vec2 u_resolution;
uniform float u_time;

// Camera uniforms
uniform vec2 u_cameraPos;
uniform float u_zoom;

// Fractal parameters
uniform float u_scale;         // Mandelbox scale factor
uniform float u_foldLimit;     // Box fold limit
uniform float u_minRadius;     // Minimum radius for sphere fold
uniform float u_iterations;    // Fractal iterations
uniform float u_colorCycle;    // Color cycling speed
uniform float u_detail;        // Detail level (affects ray precision)
uniform float u_speed;         // Camera drift speed (0 = frozen)
uniform float u_rotationSpeed; // Fractal rotation speed (0 = frozen)

// Audio features
uniform float u_rms;
uniform float u_centroid;
uniform float u_bass;
uniform float u_flux;

#define PI 3.14159265359
#define TAU 6.28318530718
#define MAX_STEPS 100
#define MAX_DIST 50.0
#define EPSILON 0.001

// ============================================================================
// UTILITIES
// ============================================================================

mat2 rot2D(float a) {
    float c = cos(a), s = sin(a);
    return mat2(c, -s, s, c);
}

vec3 hsv2rgb(vec3 c) {
    vec4 K = vec4(1.0, 2.0 / 3.0, 1.0 / 3.0, 3.0);
    vec3 p = abs(fract(c.xxx + K.xyz) * 6.0 - K.www);
    return c.z * mix(K.xxx, clamp(p - K.xxx, 0.0, 1.0), c.y);
}

// ============================================================================
// MANDELBOX FRACTAL SDF
// ============================================================================

// Box fold: if component > limit, reflect it
void boxFold(inout vec3 z, float limit) {
    z = clamp(z, -limit, limit) * 2.0 - z;
}

// Sphere fold: if inside inner sphere, invert; if inside outer, scale
void sphereFold(inout vec3 z, inout float dz, float minR, float maxR) {
    float r2 = dot(z, z);
    if (r2 < minR) {
        float temp = maxR / minR;
        z *= temp;
        dz *= temp;
    } else if (r2 < maxR) {
        float temp = maxR / r2;
        z *= temp;
        dz *= temp;
    }
}

// Mandelbox distance estimator
// Returns: x = distance, y = orbit trap (for coloring)
vec2 mandelbox(vec3 pos, float scale, float foldLimit, float minRadius, int iters) {
    vec3 z = pos;
    float dr = 1.0;
    float minDist = 1000.0;  // Orbit trap

    float fixedRadius = 1.0;
    float minRadius2 = minRadius * minRadius;
    float fixedRadius2 = fixedRadius * fixedRadius;

    for (int i = 0; i < 20; i++) {
        if (i >= iters) break;

        // Box fold
        boxFold(z, foldLimit);

        // Sphere fold
        sphereFold(z, dr, minRadius2, fixedRadius2);

        // Scale and translate
        z = scale * z + pos;
        dr = dr * abs(scale) + 1.0;

        // Orbit trap for coloring
        minDist = min(minDist, length(z));
    }

    float dist = length(z) / abs(dr);
    return vec2(dist, minDist);
}

// ============================================================================
// SCENE
// ============================================================================

vec2 sceneSDF(vec3 p) {
    // Fractal parameters (pure param values, no direct audio)
    float scale = u_scale;
    float foldLimit = u_foldLimit;
    float minRadius = u_minRadius;
    int iters = int(u_iterations);

    // Rotation controlled by parameter (0 = frozen)
    float t = u_time * u_rotationSpeed * 0.1;
    p.xz *= rot2D(t * 0.3);
    p.xy *= rot2D(t * 0.2);

    return mandelbox(p, scale, foldLimit, minRadius, iters);
}

// ============================================================================
// RAYMARCHING
// ============================================================================

vec3 calcNormal(vec3 p) {
    vec2 e = vec2(EPSILON, 0.0);
    return normalize(vec3(
        sceneSDF(p + e.xyy).x - sceneSDF(p - e.xyy).x,
        sceneSDF(p + e.yxy).x - sceneSDF(p - e.yxy).x,
        sceneSDF(p + e.yyx).x - sceneSDF(p - e.yyx).x
    ));
}

// Returns: x = distance traveled, y = orbit trap value, z = step count
vec3 raymarch(vec3 ro, vec3 rd) {
    float t = 0.0;
    float orbit = 0.0;

    for (int i = 0; i < MAX_STEPS; i++) {
        vec3 p = ro + rd * t;
        vec2 res = sceneSDF(p);
        float d = res.x;
        orbit = res.y;

        if (d < EPSILON * t * u_detail) {
            return vec3(t, orbit, float(i));
        }

        if (t > MAX_DIST) break;

        t += d * 0.7; // Slightly conservative step
    }

    return vec3(-1.0, orbit, float(MAX_STEPS));
}

// ============================================================================
// COLORING
// ============================================================================

vec3 fractalColor(float orbit, float steps, vec3 normal, float t) {
    // Base hue from orbit trap
    float hue = fract(orbit * 0.15 + u_time * u_colorCycle * 0.1);

    // Saturation from depth/steps
    float sat = 0.5 + 0.3 * (1.0 - steps / float(MAX_STEPS));

    // Value from lighting
    vec3 lightDir = normalize(vec3(1.0, 1.0, -0.5));
    float diffuse = max(dot(normal, lightDir), 0.0);
    float ambient = 0.2;
    float val = ambient + diffuse * 0.8;

    // Add rim lighting
    float rim = pow(1.0 - max(dot(normal, -vec3(0.0, 0.0, 1.0)), 0.0), 3.0);
    val += rim * 0.3;

    vec3 color = hsv2rgb(vec3(hue, sat, val));

    return color;
}

vec3 backgroundColor(vec3 rd) {
    // Gradient background based on ray direction
    float t = rd.y * 0.5 + 0.5;
    vec3 top = hsv2rgb(vec3(0.6, 0.3, 0.1));
    vec3 bottom = hsv2rgb(vec3(0.8, 0.4, 0.05));
    return mix(bottom, top, t);
}

// ============================================================================
// MAIN
// ============================================================================

void main() {
    vec2 uv = (gl_FragCoord.xy - 0.5 * u_resolution) / min(u_resolution.x, u_resolution.y);

    // Camera setup
    float camDist = 3.0 / u_zoom;

    // Camera position - controlled by cameraPos (from world.js or mouse)
    // Speed parameter controls automatic drift overlay
    float driftSpeed = u_speed * 0.1;
    vec3 ro = vec3(
        u_cameraPos.x + sin(u_time * driftSpeed * 0.7) * 0.3 * u_speed,
        u_cameraPos.y + sin(u_time * driftSpeed * 0.5) * 0.3 * u_speed,
        u_cameraPos.x * 0.3 + sin(u_time * driftSpeed) * 0.5 * u_speed  // Z from X + drift
    );

    // Look direction (looking forward with slight offset from camera pos)
    vec3 lookAt = ro + vec3(0.0, 0.0, 1.0);

    // Camera matrix
    vec3 forward = normalize(lookAt - ro);
    vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), forward));
    vec3 up = cross(forward, right);

    // Ray direction - fixed FOV
    float fov = 1.5;
    vec3 rd = normalize(uv.x * right + uv.y * up + fov * forward);

    // Raymarch
    vec3 res = raymarch(ro, rd);
    float t = res.x;
    float orbit = res.y;
    float steps = res.z;

    vec3 color;

    if (t > 0.0) {
        // Hit the fractal
        vec3 p = ro + rd * t;
        vec3 normal = calcNormal(p);
        color = fractalColor(orbit, steps, normal, u_time);

        // Fog based on distance
        float fog = 1.0 - exp(-t * 0.1);
        color = mix(color, backgroundColor(rd), fog);
    } else {
        // Background
        color = backgroundColor(rd);

        // Add subtle glow based on how close rays got
        float glow = steps / float(MAX_STEPS);
        color += vec3(0.1, 0.05, 0.15) * glow;
    }

    // Contrast
    color = mix(vec3(0.5), color, 1.2);

    // Vignette
    float vignette = 1.0 - 0.4 * length(uv);
    color *= vignette;

    // Gamma correction
    color = pow(color, vec3(0.9));

    gl_FragColor = vec4(color, 1.0);
}
