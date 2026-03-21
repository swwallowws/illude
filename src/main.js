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
uniform float u_spiralTightness; // 0 = pure rings, TAU = tight spiral [0-TAU]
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

void main() {
    // Normalized coordinates centered at origin, aspect-corrected
    vec2 uv = (gl_FragCoord.xy - 0.5 * u_resolution) / min(u_resolution.x, u_resolution.y);

    // Polar coordinates
    float r = length(uv);
    float theta = atan(uv.y, uv.x);

    // Audio-reactive parameter modulation
    // Spectral centroid affects ring density (brighter sound = denser rings)
    float k = u_k + u_centroid * 10.0;

    // Bass opens the spiral
    float spiral = u_spiralTightness + u_bass * 1.5;

    // Core radial sine grating formula
    float pattern = sin(k * r * TAU - u_phase + spiral * theta);

    // Apply contrast
    pattern = pattern * u_contrast;

    // Map to grayscale
    float luminance = 0.5 + 0.5 * pattern;

    // Subtle hue variation based on angle
    float hue = theta / TAU + 0.5 + u_time * 0.02;
    float saturation = 0.08 + u_rms * 0.1;

    vec3 color = hsv2rgb(vec3(hue, saturation, luminance));

    // Vignette effect
    float vignette = 1.0 - smoothstep(0.4, 1.1, r);
    color *= vignette;

    // Boost brightness slightly with RMS
    color *= 1.0 + u_rms * 0.3;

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
      { name: 'spiralTightness', label: 'Spiral', min: 0, max: 6.28, value: 3.14, audioSource: 'bass' },
      { name: 'contrast', label: 'Contrast', min: 0, max: 1, value: 0.5, audioSource: 'rms' },
    ];

    // Parameter modes (manual or audio-driven) - start with audio for params that support it
    this.paramModes = {};
    this.paramDefs.forEach(p => {
      this.paramModes[p.name] = p.audioSource ? 'audio' : 'manual';
    });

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
      features = this.audio.analyze();

      // Update audio meter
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
