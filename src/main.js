/**
 * ILLUDE - Parametric Optical Illusion Visualizer
 * Main entry point
 */

import { Renderer } from './renderer.js';
import { AudioPipeline } from './audio.js';
import { WorldEngine } from './world.js';
import { loadShaders, loadCompositor, getShaderOrder, getDistortSources } from './shaders/loader.js';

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

    // Mixing mode (Layer blend)
    this.mixingEnabled = false;
    this.activeLayers = []; // Array of { shaderId, opacity, paramModes, paramSensitivity }
    this.blendMode = 0; // 0=add, 1=multiply, 2=screen, 3=overlay
    this.editingLayerIndex = 0; // Which layer's params are being edited

    // Distort mode
    this.distortEnabled = false;
    this.distortSourceId = null;  // Shader providing displacement field
    this.distortTargetId = null;  // Shader being distorted
    this.distortStrength = 0.1;
    this.distortEditingSource = false; // false = editing target, true = editing source
    this.distortSourceModes = {};      // paramModes for source shader
    this.distortSourceSensitivity = {};
    this.distortTargetModes = {};      // paramModes for target shader
    this.distortTargetSensitivity = {};

    // World engine
    this.worldEngine = new WorldEngine();
    this.lastFrameTime = performance.now();

    // Parameter state
    this.paramModes = {};
    this.paramSensitivity = {};
    this.sensitivity = 1.0;
  }

  get shaderDef() {
    if (this.distortEnabled) {
      // In distort mode, show source or target shader params based on selection
      const id = this.distortEditingSource ? this.distortSourceId : this.distortTargetId;
      return this.shaders[id];
    }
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
    if (this.distortEnabled) {
      return this.distortEditingSource ? this.distortSourceId : this.distortTargetId;
    }
    if (this.mixingEnabled && this.activeLayers.length > 0) {
      return this.activeLayers[this.editingLayerIndex]?.shaderId;
    }
    return this.currentShader;
  }

  async init() {
    const canvas = document.getElementById('gl-canvas');
    this.canvas = canvas;
    this.renderer = new Renderer(canvas);
    this.audio = new AudioPipeline();

    // Setup canvas mouse drag for world navigation
    this.setupCanvasNavigation(canvas);

    // Initialize mixing infrastructure
    await this.renderer.initMixing(this.compositorSource);

    // Register all shaders for mixing and distort modes
    for (const [id, shader] of Object.entries(this.shaders)) {
      this.renderer.registerShader(
        id,
        shader.source,
        shader.displaySource || null,
        shader.fieldSource || null,
        shader.distortableSource || null
      );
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

    // Notify canvas navigation of shader change
    if (this.onShaderChange) {
      this.onShaderChange();
    }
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
      // Disable distort mode if active
      if (this.distortEnabled) {
        this.distortEnabled = false;
        this.renderer.disableDistort();
        const distortToggle = document.getElementById('distort-toggle');
        const distortControls = document.getElementById('distort-controls');
        if (distortToggle) {
          distortToggle.textContent = 'DISTORT OFF';
          distortToggle.classList.remove('active');
        }
        if (distortControls) distortControls.style.display = 'none';
      }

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
    if (this.distortEnabled) {
      this.saveDistortParamModes();
    } else if (this.mixingEnabled && this.activeLayers[this.editingLayerIndex]) {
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
  // DISTORT MODE
  // ===========================================================================

  toggleDistort() {
    this.distortEnabled = !this.distortEnabled;

    const distortToggle = document.getElementById('distort-toggle');
    const distortControls = document.getElementById('distort-controls');

    if (this.distortEnabled) {
      // Disable mixing mode if active
      if (this.mixingEnabled) {
        this.mixingEnabled = false;
        this.renderer.mixingEnabled = false;
        const mixToggle = document.getElementById('mix-toggle');
        const mixControls = document.getElementById('mix-controls');
        if (mixToggle) {
          mixToggle.textContent = 'MIX OFF';
          mixToggle.classList.remove('active');
        }
        if (mixControls) mixControls.style.display = 'none';
      }

      distortToggle.textContent = 'DISTORT ON';
      distortToggle.classList.add('active');
      distortControls.style.display = 'block';

      // Initialize with defaults if not set
      const sources = getDistortSources();
      const targets = Object.keys(this.shaders).filter(id => this.shaders[id].canBeDistorted);

      const sourceChanged = !this.distortSourceId;
      const targetChanged = !this.distortTargetId;

      if (sourceChanged && sources.length > 0) {
        this.distortSourceId = sources[0];
        this.distortSourceModes = {};
        this.distortSourceSensitivity = {};
      }
      if (targetChanged && targets.length > 0) {
        this.distortTargetId = targets[0];
        this.distortTargetModes = {};
        this.distortTargetSensitivity = {};
      }

      // Default to editing target (the distorted shader)
      this.distortEditingSource = false;

      this.enableDistortMode();
      this.buildDistortUI();
      this.buildParamUI();
    } else {
      distortToggle.textContent = 'DISTORT OFF';
      distortToggle.classList.remove('active');
      distortControls.style.display = 'none';

      this.renderer.disableDistort();

      // Return to single shader mode with target
      const shaderId = this.distortTargetId || this.currentShader;
      this.switchShader(shaderId);
    }

    this.updateShaderButtons();
  }

  enableDistortMode() {
    if (this.distortSourceId && this.distortTargetId) {
      const success = this.renderer.enableDistort(this.distortSourceId, this.distortTargetId);
      if (success) {
        this.renderer.setDistortStrength(this.distortStrength);

        // Initialize param modes for source shader (if not already set)
        const sourceShader = this.shaders[this.distortSourceId];
        if (Object.keys(this.distortSourceModes).length === 0) {
          sourceShader.params.forEach(p => {
            this.distortSourceModes[p.name] = p.audioSource ? 'audio' : 'manual';
            this.distortSourceSensitivity[p.name] = 1.0;
          });
        }

        // Initialize param modes for target shader (if not already set)
        const targetShader = this.shaders[this.distortTargetId];
        if (Object.keys(this.distortTargetModes).length === 0) {
          targetShader.params.forEach(p => {
            this.distortTargetModes[p.name] = p.audioSource ? 'audio' : 'manual';
            this.distortTargetSensitivity[p.name] = 1.0;
          });
        }

        // Load the appropriate param modes based on what we're editing
        this.loadDistortParamModes();

        // Set initial param values
        sourceShader.params.forEach(p => {
          this.renderer.distortSourceParams[p.name] = p.value;
        });
        targetShader.params.forEach(p => {
          this.renderer.distortTargetParams[p.name] = p.value;
        });
      }
    }
  }

  loadDistortParamModes() {
    if (this.distortEditingSource) {
      this.paramModes = { ...this.distortSourceModes };
      this.paramSensitivity = { ...this.distortSourceSensitivity };
    } else {
      this.paramModes = { ...this.distortTargetModes };
      this.paramSensitivity = { ...this.distortTargetSensitivity };
    }
  }

  saveDistortParamModes() {
    if (this.distortEditingSource) {
      this.distortSourceModes = { ...this.paramModes };
      this.distortSourceSensitivity = { ...this.paramSensitivity };
    } else {
      this.distortTargetModes = { ...this.paramModes };
      this.distortTargetSensitivity = { ...this.paramSensitivity };
    }
  }

  setDistortEditing(editSource) {
    // Save current param modes before switching
    this.saveDistortParamModes();

    this.distortEditingSource = editSource;

    // Load param modes for the newly selected shader
    this.loadDistortParamModes();

    this.buildDistortUI();
    this.buildParamUI();
  }

  setDistortSource(sourceId) {
    if (sourceId !== this.distortSourceId) {
      this.distortSourceId = sourceId;
      // Reset source param modes for new shader
      this.distortSourceModes = {};
      this.distortSourceSensitivity = {};
      this.enableDistortMode();
      if (this.distortEditingSource) {
        this.buildParamUI();
      }
    }
    this.buildDistortUI();
  }

  setDistortTarget(targetId) {
    if (targetId !== this.distortTargetId) {
      this.distortTargetId = targetId;
      // Reset target param modes for new shader
      this.distortTargetModes = {};
      this.distortTargetSensitivity = {};
      this.enableDistortMode();
      if (!this.distortEditingSource) {
        this.buildParamUI();
      }
    }
    this.buildDistortUI();
  }

  setDistortStrength(strength) {
    this.distortStrength = strength;
    this.renderer.setDistortStrength(strength);
  }

  buildDistortUI() {
    const container = document.getElementById('distort-options');
    if (!container) return;

    const sources = getDistortSources();
    const targets = Object.keys(this.shaders).filter(id => this.shaders[id].canBeDistorted);

    const sourceName = this.shaders[this.distortSourceId]?.name || 'Source';
    const targetName = this.shaders[this.distortTargetId]?.name || 'Target';

    container.innerHTML = `
      <div class="distort-row">
        <label>Source:</label>
        <select id="distort-source">
          ${sources.map(id => `
            <option value="${id}" ${id === this.distortSourceId ? 'selected' : ''}>
              ${this.shaders[id].name}
            </option>
          `).join('')}
        </select>
      </div>
      <div class="distort-row">
        <label>Target:</label>
        <select id="distort-target">
          ${targets.map(id => `
            <option value="${id}" ${id === this.distortTargetId ? 'selected' : ''}>
              ${this.shaders[id].name}
            </option>
          `).join('')}
        </select>
      </div>
      <div class="distort-row">
        <label>Strength:</label>
        <input type="range" id="distort-strength" min="0" max="0.5" step="0.01" value="${this.distortStrength}">
        <span id="distort-strength-value">${(this.distortStrength * 100).toFixed(0)}%</span>
      </div>
      <div class="distort-edit-tabs">
        <button class="distort-tab${this.distortEditingSource ? ' active' : ''}" data-edit="source">
          ${sourceName}
        </button>
        <button class="distort-tab${!this.distortEditingSource ? ' active' : ''}" data-edit="target">
          ${targetName}
        </button>
      </div>
    `;

    // Event handlers
    container.querySelector('#distort-source').addEventListener('change', (e) => {
      this.setDistortSource(e.target.value);
    });

    container.querySelector('#distort-target').addEventListener('change', (e) => {
      this.setDistortTarget(e.target.value);
    });

    const strengthSlider = container.querySelector('#distort-strength');
    const strengthValue = container.querySelector('#distort-strength-value');
    strengthSlider.addEventListener('input', (e) => {
      const strength = parseFloat(e.target.value);
      this.setDistortStrength(strength);
      strengthValue.textContent = `${(strength * 100).toFixed(0)}%`;
    });

    // Tab switching
    container.querySelectorAll('.distort-tab').forEach(tab => {
      tab.addEventListener('click', () => {
        const editSource = tab.dataset.edit === 'source';
        this.setDistortEditing(editSource);
      });
    });
  }

  // ===========================================================================
  // CANVAS NAVIGATION
  // ===========================================================================

  setupCanvasNavigation(canvas) {
    let isDragging = false;
    let lastX = 0;
    let lastY = 0;

    canvas.addEventListener('mousedown', (e) => {
      // Only enable drag navigation for world shader
      if (this.currentShader !== 'world' || this.mixingEnabled || this.distortEnabled) {
        return;
      }
      isDragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
      canvas.style.cursor = 'grabbing';
    });

    document.addEventListener('mousemove', (e) => {
      if (!isDragging) return;

      const deltaX = (e.clientX - lastX) / canvas.clientWidth;
      const deltaY = (e.clientY - lastY) / canvas.clientHeight;

      // Update world engine position directly
      this.worldEngine.position.x -= deltaX * 2;
      this.worldEngine.position.y += deltaY * 2; // Inverted for natural feel

      lastX = e.clientX;
      lastY = e.clientY;
    });

    document.addEventListener('mouseup', () => {
      if (isDragging) {
        isDragging = false;
        canvas.style.cursor = 'default';
      }
    });

    // Update cursor on shader change
    this.onShaderChange = () => {
      canvas.style.cursor = this.currentShader === 'world' ? 'grab' : 'default';
    };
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

    // Distort toggle button
    const distortToggle = document.getElementById('distort-toggle');
    if (distortToggle) {
      distortToggle.addEventListener('click', () => this.toggleDistort());
    }

    // Audio button
    const audioBtn = document.getElementById('start-audio');
    audioBtn.addEventListener('click', async () => {
      if (!this.audio.isRunning) {
        // no second request while the browser is still asking for the microphone
        audioBtn.disabled = true;
        const success = await this.audio.start();
        audioBtn.disabled = false;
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
        const meterFill = document.getElementById('audio-meter-fill');
        if (meterFill) meterFill.style.width = '0%';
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
    this.updateToggleAllLabel();
  }

  // The all-modes button shows whether any parameter listens to audio. It is redrawn with the
  // parameters, so it follows a shader or layer switch too.
  updateToggleAllLabel() {
    const toggleAllBtn = document.getElementById('toggle-all-modes');
    if (!toggleAllBtn) return;
    const anyAudio = this.paramDefs.some(p => p.audioSource && this.paramModes[p.name] === 'audio');
    toggleAllBtn.textContent = anyAudio ? 'ALL A' : 'ALL M';
    toggleAllBtn.classList.toggle('manual', !anyAudio);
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
          this.updateToggleAllLabel();
        }
      });

      const modeBtn = row.querySelector(`#mode-${param.name}`);
      const wrapper = row.querySelector(`#wrapper-${param.name}`);
      if (modeBtn && wrapper) {
        this.setupModeToggle(modeBtn, wrapper, slider, param);
      }
    }

    this.updateToggleAllLabel();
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
        this.updateToggleAllLabel();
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
    // Calculate deltaTime
    const now = performance.now();
    const deltaTime = (now - this.lastFrameTime) / 1000;
    this.lastFrameTime = now;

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

    // Update world engine if active (uses filtered features, respects param modes)
    if (this.currentShader === 'world' && !this.mixingEnabled && !this.distortEnabled) {
      // Get speed param value to control drift
      const speedParam = this.paramDefs.find((p) => p.name === 'speed');
      const speedValue = speedParam ? speedParam.value : 1.0;
      this.worldEngine.update(deltaTime, filteredFeatures, speedValue);
      const worldUniforms = this.worldEngine.getUniforms();
      this.renderer.setParam('cameraPos', worldUniforms.cameraPos);
      this.renderer.setParam('zoom', worldUniforms.zoom);
    }

    // Update audio-driven parameters (skip in distort mode - handled separately)
    if (this.audio.isRunning && !this.distortEnabled) {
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

    // Update distort mode params if active
    if (this.distortEnabled) {
      // Update both source and target shader params with audio reactivity
      const sourceShader = this.shaders[this.distortSourceId];
      const targetShader = this.shaders[this.distortTargetId];

      // Update source shader params
      if (sourceShader) {
        for (const param of sourceShader.params) {
          if (this.audio.isRunning && this.distortSourceModes[param.name] === 'audio' && param.audioSource) {
            const paramSens = this.distortSourceSensitivity[param.name] || 1.0;
            const audioValue = Math.min(1, (features[param.audioSource] || 0) * paramSens);
            param.value = param.min + audioValue * (param.max - param.min);
          }
          this.renderer.distortSourceParams[param.name] = param.value;
        }
      }

      // Update target shader params
      if (targetShader) {
        for (const param of targetShader.params) {
          if (this.audio.isRunning && this.distortTargetModes[param.name] === 'audio' && param.audioSource) {
            const paramSens = this.distortTargetSensitivity[param.name] || 1.0;
            const audioValue = Math.min(1, (features[param.audioSource] || 0) * paramSens);
            param.value = param.min + audioValue * (param.max - param.min);
          }
          this.renderer.distortTargetParams[param.name] = param.value;
        }
      }

      // Update UI for currently editing shader
      if (this.audio.isRunning) {
        for (const param of this.paramDefs) {
          const modes = this.distortEditingSource ? this.distortSourceModes : this.distortTargetModes;
          if (modes[param.name] === 'audio' && param.audioSource) {
            const slider = document.getElementById(`slider-${param.name}`);
            const valueDisplay = document.getElementById(`value-${param.name}`);
            if (slider) slider.value = param.value;
            if (valueDisplay) valueDisplay.textContent = param.value.toFixed(2);
          }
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
    const [shaders, compositorSource] = await Promise.all([
      loadShaders(),
      loadCompositor(),
    ]);
    window.illude = new Illude(shaders, compositorSource);
    // awaited here so a failure (no WebGL, a shader that won't compile) reaches the message
    // below instead of leaving a blank page
    await window.illude.init();
  } catch (error) {
    console.error('Failed to initialize ILLUDE:', error);
    document.body.innerHTML = `<div style="color: red; padding: 20px;">
      Failed to load: ${error.message}
    </div>`;
  }
});
