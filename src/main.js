/**
 * ILLUDE - Parametric Optical Illusion Visualizer
 * Main entry point
 */

import { Renderer } from './renderer.js';
import { AudioPipeline } from './audio.js';
import { loadShaders, getShaderOrder } from './shaders/loader.js';

// =============================================================================
// MAIN APPLICATION
// =============================================================================

class Illude {
  constructor(shaders) {
    this.shaders = shaders;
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
    return this.shaders[this.currentShader];
  }

  get paramDefs() {
    return this.shaderDef.params;
  }

  init() {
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
    if (!this.shaders[shaderId]) return;

    this.currentShader = shaderId;
    const shader = this.shaders[shaderId];

    // Compile shader(s) - pass display shader if it exists (for framebuffer mode)
    this.renderer.setShaderSource(shader.source, shader.displaySource || null);

    // Reset parameter modes and sensitivity for new shader
    this.paramModes = {};
    this.paramSensitivity = {};
    shader.params.forEach(p => {
      this.paramModes[p.name] = p.audioSource ? 'audio' : 'manual';
      this.paramSensitivity[p.name] = 1.0;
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
      if (this.shaders[shaderId]) {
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
        let didDrag = false;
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
            const deltaY = startY - e.clientY;
            if (Math.abs(deltaY) > 3) didDrag = true;
            const deltaSens = deltaY * 0.02;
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
          if (!didDrag) {
            const paramName = param.name;
            this.paramModes[paramName] = this.paramModes[paramName] === 'manual' ? 'audio' : 'manual';
            modeBtn.textContent = this.paramModes[paramName] === 'audio' ? 'A' : 'M';
            modeBtn.classList.toggle('audio', this.paramModes[paramName] === 'audio');
            slider.classList.toggle('audio-driven', this.paramModes[paramName] === 'audio');
          }
          didDrag = false;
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

// =============================================================================
// INITIALIZATION
// =============================================================================

window.addEventListener('DOMContentLoaded', async () => {
  try {
    const shaders = await loadShaders();
    window.illude = new Illude(shaders);
  } catch (error) {
    console.error('Failed to initialize ILLUDE:', error);
    document.body.innerHTML = `<div style="color: red; padding: 20px;">
      Failed to load shaders: ${error.message}
    </div>`;
  }
});
