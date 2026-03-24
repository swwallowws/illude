/**
 * ILLUDE - Parametric Optical Illusion Visualizer
 * Main entry point
 */

import { Renderer } from './renderer.js';
import { AudioPipeline } from './audio.js';

// =============================================================================
// SHADER DEFINITIONS
// =============================================================================

const SHADERS = {
  radial: {
    name: 'Radial Sine Grating',
    source: `
precision highp float;

uniform vec2 u_resolution;
uniform float u_time;

uniform float u_k;
uniform float u_phase;
uniform float u_spiralTightness;
uniform float u_contrast;

uniform float u_rms;
uniform float u_centroid;
uniform float u_bass;

#define PI 3.14159265359
#define TAU 6.28318530718

vec3 hsv2rgb(vec3 c) {
    vec4 K = vec4(1.0, 2.0 / 3.0, 1.0 / 3.0, 3.0);
    vec3 p = abs(fract(c.xxx + K.xyz) * 6.0 - K.www);
    return c.z * mix(K.xxx, clamp(p - K.xxx, 0.0, 1.0), c.y);
}

float peripheralDriftProfile(float t) {
    t = fract(t);
    float bands = floor(t * 4.0) / 4.0;
    float within = fract(t * 4.0);
    float asymmetric = pow(within, 0.7);
    return bands + asymmetric * 0.25;
}

vec3 rotatingSnakesColor(float t) {
    t = fract(t);
    vec3 black = vec3(0.0, 0.0, 0.0);
    vec3 blue = vec3(0.1, 0.2, 0.5);
    vec3 white = vec3(1.0, 1.0, 1.0);
    vec3 yellow = vec3(0.9, 0.85, 0.3);

    if (t < 0.25) {
        return mix(black, blue, t * 4.0);
    } else if (t < 0.5) {
        return mix(blue, white, (t - 0.25) * 4.0);
    } else if (t < 0.75) {
        return mix(white, yellow, (t - 0.5) * 4.0);
    } else {
        return mix(yellow, black, (t - 0.75) * 4.0);
    }
}

void main() {
    vec2 uv = (gl_FragCoord.xy - 0.5 * u_resolution) / min(u_resolution.x, u_resolution.y);
    float r = length(uv);
    float theta = atan(uv.y, uv.x);

    float k = u_k + u_centroid * 10.0;
    float spiralArms = floor(u_spiralTightness + 0.5);

    float radialComponent = k * r - u_phase / TAU;
    float spiralComponent = spiralArms * theta / TAU;
    float t = fract(radialComponent + spiralComponent);

    float sinePattern = sin(t * TAU) * 0.5 + 0.5;
    float driftPattern = peripheralDriftProfile(t);
    float pattern = mix(sinePattern, driftPattern, u_contrast);

    vec3 gray = vec3(pattern);
    vec3 snakes = rotatingSnakesColor(t);
    vec3 color = mix(gray, snakes, u_rms * 0.7);

    float vignette = 1.0 - smoothstep(0.5, 1.2, r);
    color *= vignette;
    color *= 0.9 + u_rms * 0.2;

    gl_FragColor = vec4(color, 1.0);
}
`,
    params: [
      { name: 'k', label: 'Ring Density', min: 1, max: 30, value: 15, audioSource: 'centroid' },
      { name: 'spiralTightness', label: 'Spiral Arms', min: 2, max: 12, value: 6, audioSource: 'bass' },
      { name: 'contrast', label: 'Illusion Mix', min: 0, max: 1, value: 0.5, audioSource: 'rms' },
    ],
    // Phase is handled specially in the renderer
    hasPhase: true,
  },

  moire: {
    name: 'Moiré Interference',
    source: `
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

#define PI 3.14159265359
#define TAU 6.28318530718

vec3 hsv2rgb(vec3 c) {
    vec4 K = vec4(1.0, 2.0 / 3.0, 1.0 / 3.0, 3.0);
    vec3 p = abs(fract(c.xxx + K.xyz) * 6.0 - K.www);
    return c.z * mix(K.xxx, clamp(p - K.xxx, 0.0, 1.0), c.y);
}

void main() {
    vec2 uv = (gl_FragCoord.xy - 0.5 * u_resolution) / min(u_resolution.x, u_resolution.y);
    uv *= 2.0;

    // Two linear gratings at different angles
    float wave1 = sin(u_k * (uv.x * cos(u_theta1) + uv.y * sin(u_theta1)) + u_phi1);
    float wave2 = sin(u_k * (uv.x * cos(u_theta2) + uv.y * sin(u_theta2)) + u_phi2);

    // Blend between sine (0) and square (1) based on sharpness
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

    // Brightness pulse with audio
    color *= 0.85 + u_rms * 0.3;

    gl_FragColor = vec4(color, 1.0);
}
`,
    params: [
      { name: 'k', label: 'Grating Frequency', min: 5, max: 50, value: 25, audioSource: 'high' },
      { name: 'theta1', label: 'Angle 1', min: 0, max: 3.14159, value: 0.5, audioSource: 'bass' },
      { name: 'theta2', label: 'Angle 2', min: 0, max: 3.14159, value: 1.2, audioSource: 'mid' },
      { name: 'phi1', label: 'Phase 1', min: -3, max: 3, value: 0, audioSource: null },
      { name: 'phi2', label: 'Phase 2', min: -3, max: 3, value: 0, audioSource: null },
      { name: 'sharpness', label: 'Sharpness', min: 0, max: 1, value: 0.5, audioSource: 'flux' },
    ],
    hasPhase: false,
  },

  rxndiff: {
    name: 'Reaction-Diffusion',
    // Simulation shader - updates chemical concentrations
    source: `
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
`,
    // Display shader - visualizes the state
    displaySource: `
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
    float hue = 0.12 + B * 0.05;  // Yellow-gold range
    float sat = 0.8;
    float val = 0.05 + B * 0.5;  // Dark

    vec3 color = hsv2rgb(vec3(hue, sat, val));
    color *= 0.9 + u_rms * 0.2;

    gl_FragColor = vec4(color, 1.0);
}
`,
    params: [
      { name: 'feed', label: 'Feed Rate', min: 0.01, max: 0.08, value: 0.037, audioSource: 'rms' },
      { name: 'kill', label: 'Kill Rate', min: 0.04, max: 0.07, value: 0.06, audioSource: 'centroid' },
      { name: 'diffuseA', label: 'Diffuse A', min: 0.5, max: 1.0, value: 0.9, audioSource: null },
      { name: 'diffuseB', label: 'Diffuse B', min: 0.1, max: 0.6, value: 0.4, audioSource: 'bass' },
      { name: 'dt', label: 'Speed', min: 0.5, max: 1.5, value: 1.0, audioSource: null },
    ],
    hasPhase: false,
    needsFramebuffer: true,
  },

  distortion: {
    name: 'Geometric Distortion',
    source: `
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

    // Distortion field - displaces UV before sampling grid
    float distortAmt = u_distortAmt + u_flux * 0.15;

    vec2 distortion = distortAmt * vec2(
        sin(u_distortFreq * uv.y * TAU + u_phase),
        sin(u_distortFreq * uv.x * TAU + u_phase * 0.7)
    );

    // Radial ripple triggered by transients
    float r = length(uv);
    float ripple = sin(r * 20.0 - u_time * 5.0) * u_flux * 0.1 * exp(-r * 3.0);
    distortion += vec2(ripple);

    // Apply distortion
    vec2 distortedUV = uv + distortion;

    // Grid pattern on distorted coordinates
    float gridFreq = u_gridFreq + u_bass * 5.0;

    float lineV = abs(fract(distortedUV.x * gridFreq) - 0.5);
    float lineH = abs(fract(distortedUV.y * gridFreq) - 0.5);

    float thickness = u_lineWidth * (1.0 - u_rms * 0.3);
    float grid = min(lineV, lineH);
    float lines = 1.0 - smoothstep(0.0, thickness, grid);

    // White lines on dark background
    vec3 bgColor = vec3(0.02);
    vec3 lineColor = vec3(0.9 + u_rms * 0.1);
    vec3 color = mix(bgColor, lineColor, lines);

    // Vignette
    float vignette = 1.0 - smoothstep(0.5, 1.2, r);
    color *= vignette * 0.5 + 0.5;

    gl_FragColor = vec4(color, 1.0);
}
`,
    params: [
      { name: 'gridFreq', label: 'Grid Density', min: 2, max: 20, value: 8, audioSource: 'bass' },
      { name: 'distortAmt', label: 'Distortion', min: 0, max: 0.2, value: 0.05, audioSource: 'rms' },
      { name: 'distortFreq', label: 'Wave Freq', min: 1, max: 10, value: 3, audioSource: 'mid' },
      { name: 'lineWidth', label: 'Line Width', min: 0.01, max: 0.15, value: 0.05, audioSource: null },
    ],
    hasPhase: true,
  },
};

// =============================================================================
// MAIN APPLICATION
// =============================================================================

class Illude {
  constructor() {
    this.renderer = null;
    this.audio = null;
    this.currentShader = 'radial';

    // Parameter modes (manual or audio-driven)
    this.paramModes = {};

    // Per-parameter sensitivity (gain multiplier)
    this.paramSensitivity = {};

    // Global audio sensitivity (gain multiplier)
    this.sensitivity = 1.0;

    this.init();
  }

  get shaderDef() {
    return SHADERS[this.currentShader];
  }

  get paramDefs() {
    return this.shaderDef.params;
  }

  async init() {
    const canvas = document.getElementById('gl-canvas');
    this.renderer = new Renderer(canvas);
    this.audio = new AudioPipeline();

    // Initialize with first shader
    this.switchShader('radial');

    this.setupUI();
    this.renderer.start();
    this.loop();
  }

  switchShader(shaderId) {
    if (!SHADERS[shaderId]) return;

    this.currentShader = shaderId;
    const shader = SHADERS[shaderId];

    // Compile shader(s) - pass display shader if it exists (for framebuffer mode)
    this.renderer.setShaderSource(shader.source, shader.displaySource || null);

    // Reset parameter modes and sensitivity for new shader
    this.paramModes = {};
    this.paramSensitivity = {};
    shader.params.forEach(p => {
      this.paramModes[p.name] = p.audioSource ? 'audio' : 'manual';
      this.paramSensitivity[p.name] = 1.0; // Default sensitivity
    });

    // Sync initial values to renderer
    shader.params.forEach(p => {
      this.renderer.setParam(p.name, p.value);
    });

    // Rebuild parameter UI
    this.buildParamUI();

    // Update shader buttons
    document.querySelectorAll('.shader-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.shader === shaderId);
    });
  }

  setupUI() {
    // Shader selection buttons
    document.querySelectorAll('.shader-btn').forEach(btn => {
      const shaderId = btn.dataset.shader;
      if (SHADERS[shaderId]) {
        btn.disabled = false;
        btn.addEventListener('click', () => this.switchShader(shaderId));
      }
    });

    // Audio button
    const audioBtn = document.getElementById('start-audio');
    audioBtn.addEventListener('click', async () => {
      if (!this.audio.isRunning) {
        const success = await this.audio.start();
        if (success) {
          audioBtn.textContent = 'Microphone Active';
          audioBtn.classList.add('active');
          document.getElementById('audio-status').textContent = 'Listening...';
        } else {
          document.getElementById('audio-status').textContent = 'Failed to access microphone';
        }
      } else {
        this.audio.stop();
        audioBtn.textContent = 'Enable Microphone';
        audioBtn.classList.remove('active');
        document.getElementById('audio-status').textContent = 'Not connected';
      }
    });

    // Sensitivity slider
    const sensitivitySlider = document.getElementById('sensitivity-slider');
    const sensitivityValue = document.getElementById('sensitivity-value');
    sensitivitySlider.addEventListener('input', (e) => {
      this.sensitivity = parseFloat(e.target.value);
      sensitivityValue.textContent = this.sensitivity.toFixed(1) + 'x';
    });

    // Build parameter UI
    this.buildParamUI();

    // Toggle all modes button
    const toggleAllBtn = document.getElementById('toggle-all-modes');
    toggleAllBtn.addEventListener('click', () => {
      this.toggleAllModes();
    });
  }

  toggleAllModes() {
    const anyAudio = this.paramDefs.some(p => p.audioSource && this.paramModes[p.name] === 'audio');
    const newMode = anyAudio ? 'manual' : 'audio';

    for (const param of this.paramDefs) {
      if (param.audioSource) {
        this.paramModes[param.name] = newMode;

        const modeBtn = document.getElementById(`mode-${param.name}`);
        const slider = document.getElementById(`slider-${param.name}`);
        if (modeBtn) {
          modeBtn.textContent = newMode === 'audio' ? 'A' : 'M';
          modeBtn.classList.toggle('audio', newMode === 'audio');
        }
        if (slider) {
          slider.classList.toggle('audio-driven', newMode === 'audio');
        }
      }
    }

    const toggleAllBtn = document.getElementById('toggle-all-modes');
    toggleAllBtn.textContent = newMode === 'audio' ? 'ALL A' : 'ALL M';
    toggleAllBtn.classList.toggle('manual', newMode === 'manual');
  }

  buildParamUI() {
    const container = document.getElementById('params-section');
    const header = container.querySelector('.section-header');
    container.innerHTML = '';
    if (header) container.appendChild(header);

    for (const param of this.paramDefs) {
      const row = document.createElement('div');
      row.className = 'param-row';
      const hasAudio = param.audioSource !== null;
      row.innerHTML = `
        <div class="param-header">
          <span class="param-name">${param.label}</span>
          <span class="param-value" id="value-${param.name}">${param.value.toFixed(2)}</span>
        </div>
        <div class="param-controls">
          <input
            type="range"
            class="param-slider"
            id="slider-${param.name}"
            min="${param.min}"
            max="${param.max}"
            step="0.01"
            value="${param.value}"
          >
          ${hasAudio ? `
          <div class="mode-toggle-wrapper" id="wrapper-${param.name}">
            <button class="mode-toggle" id="mode-${param.name}" data-param="${param.name}">
              ${this.paramModes[param.name] === 'audio' ? 'A' : 'M'}
            </button>
          </div>
          ` : ''}
        </div>
      `;
      container.appendChild(row);

      const slider = row.querySelector(`#slider-${param.name}`);
      slider.addEventListener('input', (e) => {
        const value = parseFloat(e.target.value);
        param.value = value;
        this.renderer.setParam(param.name, value);
        document.getElementById(`value-${param.name}`).textContent = value.toFixed(2);

        // Auto-switch to manual mode when slider is adjusted
        if (this.paramModes[param.name] === 'audio') {
          this.paramModes[param.name] = 'manual';
          const modeBtn = document.getElementById(`mode-${param.name}`);
          if (modeBtn) {
            modeBtn.textContent = 'M';
            modeBtn.classList.remove('audio');
          }
          slider.classList.remove('audio-driven');
        }
      });

      const modeBtn = row.querySelector(`#mode-${param.name}`);
      const wrapper = row.querySelector(`#wrapper-${param.name}`);
      if (modeBtn && wrapper) {
        let isDragging = false;
        let didDrag = false; // Track if mouse actually moved during drag
        let startY = 0;
        let startSensitivity = 1.0;
        let tooltip = null;

        const showTooltip = (sens) => {
          if (!tooltip) {
            tooltip = document.createElement('div');
            tooltip.className = 'sensitivity-tooltip';
            wrapper.appendChild(tooltip);
          }
          tooltip.textContent = `${sens.toFixed(1)}x`;
        };

        const hideTooltip = () => {
          if (tooltip) {
            tooltip.remove();
            tooltip = null;
          }
        };

        const onMouseMove = (e) => {
          if (isDragging) {
            const deltaY = startY - e.clientY; // Inverted: up = increase
            if (Math.abs(deltaY) > 3) didDrag = true; // Threshold to count as drag
            const deltaSens = deltaY * 0.02; // Sensitivity per pixel
            const newSens = Math.max(0.1, Math.min(3.0, startSensitivity + deltaSens));
            this.paramSensitivity[param.name] = newSens;
            showTooltip(newSens);
          }
        };

        const onMouseUp = () => {
          if (isDragging) {
            isDragging = false;
            modeBtn.classList.remove('dragging');
            hideTooltip();
            document.removeEventListener('mousemove', onMouseMove);
            document.removeEventListener('mouseup', onMouseUp);
          }
        };

        modeBtn.addEventListener('mousedown', (e) => {
          // Only allow drag when in audio mode
          if (this.paramModes[param.name] === 'audio') {
            isDragging = true;
            didDrag = false;
            startY = e.clientY;
            startSensitivity = this.paramSensitivity[param.name] || 1.0;
            modeBtn.classList.add('dragging');
            showTooltip(startSensitivity);
            document.addEventListener('mousemove', onMouseMove);
            document.addEventListener('mouseup', onMouseUp);
            e.preventDefault();
          }
        });

        modeBtn.addEventListener('click', (e) => {
          // Only toggle mode if we weren't dragging (or didn't move enough to count)
          if (!didDrag) {
            const paramName = param.name;
            this.paramModes[paramName] = this.paramModes[paramName] === 'manual' ? 'audio' : 'manual';
            modeBtn.textContent = this.paramModes[paramName] === 'audio' ? 'A' : 'M';
            modeBtn.classList.toggle('audio', this.paramModes[paramName] === 'audio');
            slider.classList.toggle('audio-driven', this.paramModes[paramName] === 'audio');
          }
          didDrag = false; // Reset for next interaction
        });

        if (this.paramModes[param.name] === 'audio') {
          modeBtn.classList.add('audio');
          slider.classList.add('audio-driven');
        }
      }
    }
  }

  loop = () => {
    let features = { rms: 0, centroid: 0, bass: 0, mid: 0, high: 0, flux: 0 };

    if (this.audio.isRunning) {
      const raw = this.audio.analyze();
      features = {
        rms: Math.min(1, raw.rms * this.sensitivity),
        bass: Math.min(1, raw.bass * this.sensitivity),
        mid: Math.min(1, raw.mid * this.sensitivity),
        high: Math.min(1, raw.high * this.sensitivity),
        centroid: Math.min(1, raw.centroid * this.sensitivity),
        flux: Math.min(1, raw.flux * this.sensitivity),
      };

      const meterFill = document.getElementById('audio-meter-fill');
      meterFill.style.width = `${features.rms * 100}%`;
    }

    // Build filtered features for shader
    const filteredFeatures = { rms: 0, centroid: 0, bass: 0, mid: 0, high: 0, flux: 0 };
    const enabledSources = new Set();

    for (const param of this.paramDefs) {
      if (this.paramModes[param.name] === 'audio' && param.audioSource) {
        enabledSources.add(param.audioSource);
      }
    }

    if (enabledSources.size > 0) {
      filteredFeatures.rms = features.rms;
    }
    for (const source of ['centroid', 'bass', 'mid', 'high', 'flux']) {
      if (enabledSources.has(source)) {
        filteredFeatures[source] = features[source];
      }
    }

    this.renderer.setAudioFeatures(filteredFeatures);

    // Update audio-driven parameters
    if (this.audio.isRunning) {
      for (const param of this.paramDefs) {
        if (this.paramModes[param.name] === 'audio' && param.audioSource) {
          // Apply per-parameter sensitivity
          const paramSens = this.paramSensitivity[param.name] || 1.0;
          const audioValue = Math.min(1, (features[param.audioSource] || 0) * paramSens);
          const mappedValue = param.min + audioValue * (param.max - param.min);
          param.value = mappedValue;
          this.renderer.setParam(param.name, mappedValue);

          const slider = document.getElementById(`slider-${param.name}`);
          const valueDisplay = document.getElementById(`value-${param.name}`);
          if (slider) slider.value = mappedValue;
          if (valueDisplay) valueDisplay.textContent = mappedValue.toFixed(2);
        }
      }
    }

    requestAnimationFrame(this.loop);
  };
}

window.addEventListener('DOMContentLoaded', () => {
  window.illude = new Illude();
});
