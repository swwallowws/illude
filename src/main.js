/**
 * ILLUDE - Parametric Optical Illusion Visualizer
 * Main entry point
 */

import { Renderer } from './renderer.js';
import { AudioPipeline } from './audio.js';
import { loadShaders, loadCompositor, getShaderOrder } from './shaders/loader.js';

// =============================================================================
// MAIN APPLICATION
// =============================================================================

class Illude {
  constructor(shaders, compositorSource) {
    this.shaders = shaders;
    this.compositorSource = compositorSource;
    this.renderer = null;
    this.audio = null;

    // Single shader mode
    this.currentShader = 'radial';

    // Mixing mode
    this.mixingEnabled = false;
    this.activeLayers = []; // Array of { shaderId, opacity, paramModes, paramSensitivity }
    this.blendMode = 0; // 0=add, 1=multiply, 2=screen, 3=overlay
    this.editingLayerIndex = 0; // Which layer's params are being edited

    // Parameter state
    this.paramModes = {};
    this.paramSensitivity = {};
    this.sensitivity = 1.0;

    this.init();
  }

  get shaderDef() {
    if (this.mixingEnabled && this.activeLayers.length > 0) {
      const layer = this.activeLayers[this.editingLayerIndex];
      return layer ? this.shaders[layer.shaderId] : null;
    }
    return this.shaders[this.currentShader];
  }

  get paramDefs() {
    return this.shaderDef?.params || [];
  }

  get editingShaderId() {
    if (this.mixingEnabled && this.activeLayers.length > 0) {
      return this.activeLayers[this.editingLayerIndex]?.shaderId;
    }
    return this.currentShader;
  }

  async init() {
    const canvas = document.getElementById('gl-canvas');
    this.renderer = new Renderer(canvas);
    this.audio = new AudioPipeline();

    // Initialize mixing infrastructure
    await this.renderer.initMixing(this.compositorSource);

    // Register all shaders for mixing
    for (const [id, shader] of Object.entries(this.shaders)) {
      this.renderer.registerShader(id, shader.source, shader.displaySource || null);
    }

    // Initialize with first shader (single mode)
    this.switchShader('radial');

    this.setupUI();
    this.renderer.start();
    this.loop();
  }

  // ===========================================================================
  // SINGLE SHADER MODE
  // ===========================================================================

  switchShader(shaderId) {
    if (!this.shaders[shaderId]) return;

    this.currentShader = shaderId;
    const shader = this.shaders[shaderId];

    // Disable mixing, use single shader
    this.mixingEnabled = false;
    this.renderer.mixingEnabled = false;
    this.renderer.setShaderSource(shader.source, shader.displaySource || null);

    // Reset parameter modes and sensitivity
    this.paramModes = {};
    this.paramSensitivity = {};
    shader.params.forEach(p => {
      this.paramModes[p.name] = p.audioSource ? 'audio' : 'manual';
      this.paramSensitivity[p.name] = 1.0;
    });

    // Sync initial values
    shader.params.forEach(p => {
      this.renderer.setParam(p.name, p.value);
    });

    this.buildParamUI();
    this.updateShaderButtons();
  }

  updateShaderButtons() {
    document.querySelectorAll('.shader-btn').forEach(btn => {
      const shaderId = btn.dataset.shader;
      if (this.mixingEnabled) {
        const isActive = this.activeLayers.some(l => l.shaderId === shaderId);
        btn.classList.toggle('active', isActive);
      } else {
        btn.classList.toggle('active', shaderId === this.currentShader);
      }
    });
  }

  // ===========================================================================
  // MIXING MODE
  // ===========================================================================

  toggleMixing() {
    this.mixingEnabled = !this.mixingEnabled;
    this.renderer.mixingEnabled = this.mixingEnabled;

    const mixToggle = document.getElementById('mix-toggle');
    const mixControls = document.getElementById('mix-controls');

    if (this.mixingEnabled) {
      mixToggle.textContent = 'MIX ON';
      mixToggle.classList.add('active');
      mixControls.style.display = 'block';

      // Start with current shader as first layer
      if (this.activeLayers.length === 0) {
        this.activeLayers = [{ shaderId: this.currentShader, opacity: 1.0 }];
        this.editingLayerIndex = 0;
      }

      // Initialize param modes for editing layer
      this.selectLayerForEditing(this.editingLayerIndex);
      this.updateMixingState();
    } else {
      mixToggle.textContent = 'MIX OFF';
      mixToggle.classList.remove('active');
      mixControls.style.display = 'none';

      // Return to single shader mode with the first layer's shader
      const shaderId = this.activeLayers[0]?.shaderId || this.currentShader;
      this.switchShader(shaderId);
    }

    this.updateShaderButtons();
    this.buildLayerUI();
  }

  toggleLayer(shaderId) {
    if (!this.mixingEnabled) {
      this.switchShader(shaderId);
      return;
    }

    const existingIndex = this.activeLayers.findIndex(l => l.shaderId === shaderId);
    if (existingIndex >= 0) {
      // Remove layer
      this.activeLayers.splice(existingIndex, 1);

      // Adjust editing index if needed
      if (this.editingLayerIndex >= this.activeLayers.length) {
        this.editingLayerIndex = Math.max(0, this.activeLayers.length - 1);
      }

      // Update param modes for new editing layer
      if (this.activeLayers.length > 0) {
        this.selectLayerForEditing(this.editingLayerIndex);
      }
    } else if (this.activeLayers.length < 4) {
      // Add layer and select it for editing
      this.activeLayers.push({ shaderId, opacity: 1.0 });
      this.selectLayerForEditing(this.activeLayers.length - 1);
    }

    this.updateMixingState();
    this.updateShaderButtons();
    this.buildLayerUI();
  }

  setLayerOpacity(shaderId, opacity) {
    const layer = this.activeLayers.find(l => l.shaderId === shaderId);
    if (layer) {
      layer.opacity = opacity;
      this.updateMixingState();
    }
  }

  setBlendMode(mode) {
    this.blendMode = mode;
    this.renderer.setBlendMode(mode);
  }

  updateMixingState() {
    // Build layer data with params
    const layersWithParams = this.activeLayers.map(layer => {
      const shader = this.shaders[layer.shaderId];
      const params = {};
      shader.params.forEach(p => {
        params[p.name] = p.value;
      });
      return { ...layer, params };
    });

    this.renderer.setActiveLayers(layersWithParams);
  }

  buildLayerUI() {
    const container = document.getElementById('layer-list');
    if (!container) return;

    container.innerHTML = '';

    for (let i = 0; i < this.activeLayers.length; i++) {
      const layer = this.activeLayers[i];
      const shader = this.shaders[layer.shaderId];
      const isEditing = i === this.editingLayerIndex;

      const row = document.createElement('div');
      row.className = 'layer-row' + (isEditing ? ' editing' : '');
      row.innerHTML = `
        <span class="layer-name">${shader.name}</span>
        <input type="range" class="layer-opacity" min="0" max="1" step="0.05" value="${layer.opacity}">
        <span class="layer-opacity-value">${(layer.opacity * 100).toFixed(0)}%</span>
      `;

      // Click anywhere on row (except slider) to edit its params
      const layerIndex = i;
      row.addEventListener('click', (e) => {
        // Don't trigger if clicking the slider
        if (e.target.classList.contains('layer-opacity')) return;
        this.selectLayerForEditing(layerIndex);
      });

      const slider = row.querySelector('.layer-opacity');
      const valueDisplay = row.querySelector('.layer-opacity-value');
      slider.addEventListener('input', (e) => {
        const opacity = parseFloat(e.target.value);
        this.setLayerOpacity(layer.shaderId, opacity);
        valueDisplay.textContent = `${(opacity * 100).toFixed(0)}%`;
      });

      container.appendChild(row);
    }

    if (this.activeLayers.length === 0) {
      container.innerHTML = '<div class="layer-empty">Click shaders to add layers</div>';
    }
  }

  saveCurrentLayerModes() {
    if (this.mixingEnabled && this.activeLayers[this.editingLayerIndex]) {
      this.activeLayers[this.editingLayerIndex].paramModes = { ...this.paramModes };
      this.activeLayers[this.editingLayerIndex].paramSensitivity = { ...this.paramSensitivity };
    }
  }

  selectLayerForEditing(index) {
    if (index >= 0 && index < this.activeLayers.length) {
      // Save current layer's param modes before switching
      if (this.mixingEnabled && this.activeLayers[this.editingLayerIndex]) {
        this.activeLayers[this.editingLayerIndex].paramModes = { ...this.paramModes };
        this.activeLayers[this.editingLayerIndex].paramSensitivity = { ...this.paramSensitivity };
      }

      this.editingLayerIndex = index;
      const layer = this.activeLayers[index];

      // Load param modes for the selected layer (or initialize if new)
      if (layer.paramModes) {
        this.paramModes = { ...layer.paramModes };
        this.paramSensitivity = { ...layer.paramSensitivity };
      } else {
        // Initialize for new layer
        this.paramModes = {};
        this.paramSensitivity = {};
        const shader = this.shaders[layer.shaderId];
        shader.params.forEach(p => {
          this.paramModes[p.name] = p.audioSource ? 'audio' : 'manual';
          this.paramSensitivity[p.name] = 1.0;
        });
        layer.paramModes = { ...this.paramModes };
        layer.paramSensitivity = { ...this.paramSensitivity };
      }

      this.buildLayerUI();
      this.buildParamUI();
    }
  }

  // ===========================================================================
  // UI SETUP
  // ===========================================================================

  setupUI() {
    // Shader selection buttons
    document.querySelectorAll('.shader-btn').forEach(btn => {
      const shaderId = btn.dataset.shader;
      if (this.shaders[shaderId]) {
        btn.disabled = false;
        btn.addEventListener('click', () => {
          if (this.mixingEnabled) {
            this.toggleLayer(shaderId);
          } else {
            this.switchShader(shaderId);
          }
        });
      }
    });

    // Mix toggle button
    const mixToggle = document.getElementById('mix-toggle');
    if (mixToggle) {
      mixToggle.addEventListener('click', () => this.toggleMixing());
    }

    // Blend mode selector
    const blendSelect = document.getElementById('blend-mode');
    if (blendSelect) {
      blendSelect.addEventListener('change', (e) => {
        this.setBlendMode(parseInt(e.target.value));
      });
    }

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

    // Toggle all modes button
    const toggleAllBtn = document.getElementById('toggle-all-modes');
    if (toggleAllBtn) {
      toggleAllBtn.addEventListener('click', () => this.toggleAllModes());
    }

    this.buildParamUI();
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

    this.saveCurrentLayerModes();

    const toggleAllBtn = document.getElementById('toggle-all-modes');
    if (toggleAllBtn) {
      toggleAllBtn.textContent = newMode === 'audio' ? 'ALL A' : 'ALL M';
      toggleAllBtn.classList.toggle('manual', newMode === 'manual');
    }
  }

  buildParamUI() {
    const container = document.getElementById('params-section');
    if (!container) return;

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
          <input type="range" class="param-slider" id="slider-${param.name}"
            min="${param.min}" max="${param.max}" step="0.01" value="${param.value}">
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

        if (this.paramModes[param.name] === 'audio') {
          this.paramModes[param.name] = 'manual';
          this.saveCurrentLayerModes();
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
        this.setupModeToggle(modeBtn, wrapper, slider, param);
      }
    }
  }

  setupModeToggle(modeBtn, wrapper, slider, param) {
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
        const newSens = Math.max(0.1, Math.min(3.0, startSensitivity + deltaY * 0.02));
        this.paramSensitivity[param.name] = newSens;
        this.saveCurrentLayerModes();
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

    modeBtn.addEventListener('click', () => {
      if (!didDrag) {
        this.paramModes[param.name] = this.paramModes[param.name] === 'manual' ? 'audio' : 'manual';
        this.saveCurrentLayerModes();
        modeBtn.textContent = this.paramModes[param.name] === 'audio' ? 'A' : 'M';
        modeBtn.classList.toggle('audio', this.paramModes[param.name] === 'audio');
        slider.classList.toggle('audio-driven', this.paramModes[param.name] === 'audio');
      }
      didDrag = false;
    });

    if (this.paramModes[param.name] === 'audio') {
      modeBtn.classList.add('audio');
      slider.classList.add('audio-driven');
    }
  }

  // ===========================================================================
  // MAIN LOOP
  // ===========================================================================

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
      if (meterFill) meterFill.style.width = `${features.rms * 100}%`;
    }

    // Build filtered features
    const filteredFeatures = { rms: 0, centroid: 0, bass: 0, mid: 0, high: 0, flux: 0 };
    const enabledSources = new Set();

    for (const param of this.paramDefs) {
      if (this.paramModes[param.name] === 'audio' && param.audioSource) {
        enabledSources.add(param.audioSource);
      }
    }

    if (enabledSources.size > 0) filteredFeatures.rms = features.rms;
    for (const source of ['centroid', 'bass', 'mid', 'high', 'flux']) {
      if (enabledSources.has(source)) filteredFeatures[source] = features[source];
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

    // Update mixing state if active
    if (this.mixingEnabled) {
      this.updateMixingState();
    }

    requestAnimationFrame(this.loop);
  };
}

// =============================================================================
// INITIALIZATION
// =============================================================================

window.addEventListener('DOMContentLoaded', async () => {
  try {
    const [shaders, compositorSource] = await Promise.all([
      loadShaders(),
      loadCompositor(),
    ]);
    window.illude = new Illude(shaders, compositorSource);
  } catch (error) {
    console.error('Failed to initialize ILLUDE:', error);
    document.body.innerHTML = `<div style="color: red; padding: 20px;">
      Failed to load: ${error.message}
    </div>`;
  }
});
