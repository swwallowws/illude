/**
 * ILLUDE - Parametric Optical Illusion Visualizer
 * Main entry point
 */

import { Renderer } from './renderer.js';
import { AudioPipeline } from './audio.js';

// Radial shader source (embedded for simplicity)
const RADIAL_SHADER = `
precision highp float;

uniform vec2 u_resolution;
uniform float u_time;

// Shader parameters
uniform float u_k;              // Ring density (spatial frequency) [1-30]
uniform float u_phase;          // Drives perceived rotation [continuous]
uniform float u_spiralTightness; // Number of spiral arms (integer for seamless) [0-12]
uniform float u_contrast;       // Luminance amplitude [0-1]

// Audio-reactive uniforms
uniform float u_rms;            // RMS amplitude [0-1]
uniform float u_centroid;       // Spectral centroid [0-1]
uniform float u_bass;           // Bass band energy [0-1]

#define PI 3.14159265359
#define TAU 6.28318530718

vec3 hsv2rgb(vec3 c) {
    vec4 K = vec4(1.0, 2.0 / 3.0, 1.0 / 3.0, 3.0);
    vec3 p = abs(fract(c.xxx + K.xyz) * 6.0 - K.www);
    return c.z * mix(K.xxx, clamp(p - K.xxx, 0.0, 1.0), c.y);
}

// Attempt at Rotating Snakes asymmetric luminance profile for peripheral drift illusion
// Classic sequence: black -> dark blue -> white -> yellow -> black
// Creates asymmetric sawtooth-like profile that triggers illusory motion
float peripheralDriftProfile(float t) {
    // t is 0-1, we create 4 distinct bands with asymmetric transitions
    t = fract(t);

    // Asymmetric luminance: fast rise, slow fall (or vice versa)
    // This timing difference is what creates the illusion
    float saw = t;

    // Sharpen into distinct bands while keeping asymmetry
    // 4 bands: dark, medium-dark, light, medium-light
    float bands = floor(t * 4.0) / 4.0;
    float within = fract(t * 4.0);

    // Smooth but asymmetric transition within each band
    float asymmetric = pow(within, 0.7); // Faster rise than fall

    return bands + asymmetric * 0.25;
}

// Rotating snakes color palette
vec3 rotatingSnakesColor(float t) {
    t = fract(t);

    // 4-phase color cycle: black -> blue -> white -> yellow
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
    // Normalized coordinates centered at origin, aspect-corrected
    vec2 uv = (gl_FragCoord.xy - 0.5 * u_resolution) / min(u_resolution.x, u_resolution.y);

    // Polar coordinates
    float r = length(uv);
    float theta = atan(uv.y, uv.x);

    // Audio-reactive parameter modulation
    float k = u_k + u_centroid * 10.0;

    // Spiral arms - round to integer for seamless wrapping at theta discontinuity
    // (audio modulation happens in JS, not here)
    float spiralArms = floor(u_spiralTightness + 0.5);

    // Core pattern: radial rings + spiral arms
    // Using fract() for smooth 0-1 range, avoiding sin() discontinuities
    float radialComponent = k * r - u_phase / TAU;
    float spiralComponent = spiralArms * theta / TAU;

    // Combined pattern value (0-1 range, wrapping smoothly)
    float t = fract(radialComponent + spiralComponent);

    // Choose between pure sine (smooth) and peripheral drift (illusory)
    // Mix based on contrast - higher contrast = more illusory character
    float sinePattern = sin(t * TAU) * 0.5 + 0.5;
    float driftPattern = peripheralDriftProfile(t);

    float pattern = mix(sinePattern, driftPattern, u_contrast);

    // Color: grayscale for classic illusion, or rotating snakes palette
    vec3 gray = vec3(pattern);
    vec3 snakes = rotatingSnakesColor(t);

    // Use RMS to blend between grayscale and color
    // Silent = grayscale (stronger illusion), loud = colorful
    vec3 color = mix(gray, snakes, u_rms * 0.7);

    // Vignette
    float vignette = 1.0 - smoothstep(0.5, 1.2, r);
    color *= vignette;

    // Subtle brightness pulse with audio
    color *= 0.9 + u_rms * 0.2;

    gl_FragColor = vec4(color, 1.0);
}
`;

class Illude {
  constructor() {
    this.renderer = null;
    this.audio = null;

    // Parameter definitions (initial values at midpoint of range)
    this.paramDefs = [
      { name: 'k', label: 'Ring Density', min: 1, max: 30, value: 15, audioSource: 'centroid' },
      { name: 'spiralTightness', label: 'Spiral Arms', min: 2, max: 12, value: 6, audioSource: 'bass' },
      { name: 'contrast', label: 'Illusion Mix', min: 0, max: 1, value: 0.5, audioSource: 'rms' },
    ];

    // Parameter modes (manual or audio-driven) - start with audio for params that support it
    this.paramModes = {};
    this.paramDefs.forEach(p => {
      this.paramModes[p.name] = p.audioSource ? 'audio' : 'manual';
    });

    // Audio sensitivity (gain multiplier)
    this.sensitivity = 1.0;

    this.init();
  }

  async init() {
    // Initialize renderer
    const canvas = document.getElementById('gl-canvas');
    this.renderer = new Renderer(canvas);
    this.renderer.setShaderSource(RADIAL_SHADER);

    // Initialize audio pipeline
    this.audio = new AudioPipeline();

    // Set up UI
    this.setupUI();

    // Start render loop
    this.renderer.start();

    // Start main loop
    this.loop();
  }

  setupUI() {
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

    // Sync initial parameter values to renderer
    for (const param of this.paramDefs) {
      this.renderer.setParam(param.name, param.value);
    }
  }

  toggleAllModes() {
    // Check if any param is in audio mode
    const anyAudio = this.paramDefs.some(p => p.audioSource && this.paramModes[p.name] === 'audio');
    const newMode = anyAudio ? 'manual' : 'audio';

    // Set all audio-capable params to the new mode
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

    // Update toggle button
    const toggleAllBtn = document.getElementById('toggle-all-modes');
    toggleAllBtn.textContent = newMode === 'audio' ? 'ALL A' : 'ALL M';
    toggleAllBtn.classList.toggle('manual', newMode === 'manual');
  }

  buildParamUI() {
    const container = document.getElementById('params-section');

    // Keep the section header (contains title + toggle button)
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
          ${hasAudio ? `<button class="mode-toggle" id="mode-${param.name}" data-param="${param.name}">
            ${this.paramModes[param.name] === 'audio' ? 'A' : 'M'}
          </button>` : ''}
        </div>
      `;
      container.appendChild(row);

      // Slider event
      const slider = row.querySelector(`#slider-${param.name}`);
      slider.addEventListener('input', (e) => {
        const value = parseFloat(e.target.value);
        param.value = value;
        this.renderer.setParam(param.name, value);
        document.getElementById(`value-${param.name}`).textContent = value.toFixed(2);
      });

      // Mode toggle event (only for params with audio source)
      const modeBtn = row.querySelector(`#mode-${param.name}`);
      if (modeBtn) {
        modeBtn.addEventListener('click', () => {
          const paramName = param.name;
          this.paramModes[paramName] = this.paramModes[paramName] === 'manual' ? 'audio' : 'manual';
          modeBtn.textContent = this.paramModes[paramName] === 'audio' ? 'A' : 'M';
          modeBtn.classList.toggle('audio', this.paramModes[paramName] === 'audio');
          slider.classList.toggle('audio-driven', this.paramModes[paramName] === 'audio');
        });

        // Set initial state
        if (this.paramModes[param.name] === 'audio') {
          modeBtn.classList.add('audio');
          slider.classList.add('audio-driven');
        }
      }
    }
  }

  loop = () => {
    // Analyze audio if running
    let features = { rms: 0, centroid: 0, bass: 0, mid: 0, high: 0, flux: 0 };

    if (this.audio.isRunning) {
      const raw = this.audio.analyze();

      // Apply sensitivity gain (clamped to 0-1)
      features = {
        rms: Math.min(1, raw.rms * this.sensitivity),
        bass: Math.min(1, raw.bass * this.sensitivity),
        mid: Math.min(1, raw.mid * this.sensitivity),
        high: Math.min(1, raw.high * this.sensitivity),
        centroid: Math.min(1, raw.centroid * this.sensitivity),
        flux: Math.min(1, raw.flux * this.sensitivity),
      };

      // Update audio meter (shows amplified signal)
      const meterFill = document.getElementById('audio-meter-fill');
      meterFill.style.width = `${features.rms * 100}%`;
    }

    // Build filtered features based on per-param toggles
    const filteredFeatures = { rms: 0, centroid: 0, bass: 0 };

    // Check which audio sources are enabled via M/A toggles
    const enabledSources = new Set();
    for (const param of this.paramDefs) {
      if (this.paramModes[param.name] === 'audio' && param.audioSource) {
        enabledSources.add(param.audioSource);
      }
    }

    // RMS passes through for phase velocity if any audio param is enabled
    if (enabledSources.size > 0) {
      filteredFeatures.rms = features.rms;
    }
    if (enabledSources.has('centroid')) {
      filteredFeatures.centroid = features.centroid;
    }
    if (enabledSources.has('bass')) {
      filteredFeatures.bass = features.bass;
    }

    this.renderer.setAudioFeatures(filteredFeatures);

    // Update audio-driven parameters (only when mic is active)
    if (this.audio.isRunning) {
      for (const param of this.paramDefs) {
        if (this.paramModes[param.name] === 'audio' && param.audioSource) {
          const audioValue = features[param.audioSource] || 0;
          const mappedValue = param.min + audioValue * (param.max - param.min);
          param.value = mappedValue;
          this.renderer.setParam(param.name, mappedValue);

          // Update UI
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

// Start the application
window.addEventListener('DOMContentLoaded', () => {
  window.illude = new Illude();
});
