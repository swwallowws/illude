// Compositor Shader
// Blends multiple shader layers together

precision highp float;

uniform vec2 u_resolution;
uniform sampler2D u_layer0;
uniform sampler2D u_layer1;
uniform sampler2D u_layer2;
uniform sampler2D u_layer3;

uniform float u_opacity0;
uniform float u_opacity1;
uniform float u_opacity2;
uniform float u_opacity3;

uniform int u_activeCount;
uniform int u_blendMode; // 0=add, 1=multiply, 2=screen, 3=overlay

vec3 blendAdd(vec3 base, vec3 blend, float opacity) {
    return base + blend * opacity;
}

vec3 blendMultiply(vec3 base, vec3 blend, float opacity) {
    return mix(base, base * blend, opacity);
}

vec3 blendScreen(vec3 base, vec3 blend, float opacity) {
    vec3 result = 1.0 - (1.0 - base) * (1.0 - blend);
    return mix(base, result, opacity);
}

vec3 blendOverlay(vec3 base, vec3 blend, float opacity) {
    vec3 result;
    for (int i = 0; i < 3; i++) {
        if (base[i] < 0.5) {
            result[i] = 2.0 * base[i] * blend[i];
        } else {
            result[i] = 1.0 - 2.0 * (1.0 - base[i]) * (1.0 - blend[i]);
        }
    }
    return mix(base, result, opacity);
}

vec3 applyBlend(vec3 base, vec3 blend, float opacity, int mode) {
    if (mode == 0) return blendAdd(base, blend, opacity);
    if (mode == 1) return blendMultiply(base, blend, opacity);
    if (mode == 2) return blendScreen(base, blend, opacity);
    if (mode == 3) return blendOverlay(base, blend, opacity);
    return blendAdd(base, blend, opacity);
}

void main() {
    vec2 uv = gl_FragCoord.xy / u_resolution;

    // Start with first layer as base
    vec3 color = texture2D(u_layer0, uv).rgb * u_opacity0;

    // Blend additional layers
    if (u_activeCount > 1) {
        vec3 layer1 = texture2D(u_layer1, uv).rgb;
        color = applyBlend(color, layer1, u_opacity1, u_blendMode);
    }
    if (u_activeCount > 2) {
        vec3 layer2 = texture2D(u_layer2, uv).rgb;
        color = applyBlend(color, layer2, u_opacity2, u_blendMode);
    }
    if (u_activeCount > 3) {
        vec3 layer3 = texture2D(u_layer3, uv).rgb;
        color = applyBlend(color, layer3, u_opacity3, u_blendMode);
    }

    // Clamp output
    color = clamp(color, 0.0, 1.0);

    gl_FragColor = vec4(color, 1.0);
}
