/**
 * UI Module for ILLUDE
 * Parameter panel, knobs, and range limiters
 */

export class ParameterUI {
  constructor(container, params, onChange) {
    this.container = container;
    this.params = params;
    this.onChange = onChange;
    this.elements = {};
  }

  /**
   * Build the parameter UI
   */
  build() {
    this.container.innerHTML = '<div class="section-title">Parameters</div>';

    for (const param of this.params) {
      const row = this.createParamRow(param);
      this.container.appendChild(row);
      this.elements[param.name] = {
        slider: row.querySelector('.param-slider'),
        value: row.querySelector('.param-value'),
        modeBtn: row.querySelector('.mode-toggle'),
      };
    }
  }

  /**
   * Create a parameter row element
   */
  createParamRow(param) {
    const row = document.createElement('div');
    row.className = 'param-row';
    row.dataset.param = param.name;

    row.innerHTML = `
      <div class="param-header">
        <span class="param-name">${param.label}</span>
        <span class="param-value">${this.formatValue(param.value)}</span>
      </div>
      <div class="param-controls">
        <input
          type="range"
          class="param-slider"
          min="${param.min}"
          max="${param.max}"
          step="${param.step || 0.01}"
          value="${param.value}"
        >
        ${param.audioSource ? `
          <button class="mode-toggle ${param.mode === 'audio' ? 'audio' : ''}" title="Toggle manual/audio">
            ${param.mode === 'audio' ? 'A' : 'M'}
          </button>
        ` : ''}
      </div>
    `;

    // Slider input handler
    const slider = row.querySelector('.param-slider');
    slider.addEventListener('input', (e) => {
      const value = parseFloat(e.target.value);
      this.updateValue(param.name, value);
      this.onChange(param.name, value);
    });

    // Mode toggle handler
    const modeBtn = row.querySelector('.mode-toggle');
    if (modeBtn) {
      modeBtn.addEventListener('click', () => {
        param.mode = param.mode === 'manual' ? 'audio' : 'manual';
        modeBtn.textContent = param.mode === 'audio' ? 'A' : 'M';
        modeBtn.classList.toggle('audio', param.mode === 'audio');
        slider.classList.toggle('audio-driven', param.mode === 'audio');
      });

      if (param.mode === 'audio') {
        slider.classList.add('audio-driven');
      }
    }

    return row;
  }

  /**
   * Update a parameter value in the UI
   */
  updateValue(name, value) {
    const el = this.elements[name];
    if (el) {
      el.slider.value = value;
      el.value.textContent = this.formatValue(value);
    }
  }

  /**
   * Set parameter mode (manual/audio)
   */
  setMode(name, mode) {
    const el = this.elements[name];
    const param = this.params.find(p => p.name === name);
    if (el && param) {
      param.mode = mode;
      if (el.modeBtn) {
        el.modeBtn.textContent = mode === 'audio' ? 'A' : 'M';
        el.modeBtn.classList.toggle('audio', mode === 'audio');
      }
      el.slider.classList.toggle('audio-driven', mode === 'audio');
    }
  }

  /**
   * Format a value for display
   */
  formatValue(value) {
    if (Math.abs(value) < 0.01) return '0.00';
    if (Math.abs(value) >= 100) return value.toFixed(0);
    if (Math.abs(value) >= 10) return value.toFixed(1);
    return value.toFixed(2);
  }
}

/**
 * Audio meter visualization
 */
export class AudioMeter {
  constructor(container) {
    this.container = container;
    this.fill = container.querySelector('#audio-meter-fill');
    this.canvas = null;
    this.ctx = null;
    this.history = new Float32Array(64);
    this.historyIndex = 0;
  }

  /**
   * Update meter with current RMS value
   */
  update(rms) {
    // Update simple bar
    if (this.fill) {
      this.fill.style.width = `${Math.min(100, rms * 100)}%`;
    }

    // Store in history for waveform display
    this.history[this.historyIndex] = rms;
    this.historyIndex = (this.historyIndex + 1) % this.history.length;
  }

  /**
   * Get smoothed RMS value
   */
  getSmoothedRMS() {
    let sum = 0;
    for (let i = 0; i < this.history.length; i++) {
      sum += this.history[i];
    }
    return sum / this.history.length;
  }
}
