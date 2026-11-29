/**
 * WebGL Renderer for ILLUDE
 * Supports single shader mode and layer mixing mode
 */

const VERTEX_SHADER = `
  attribute vec2 a_position;
  void main() {
    gl_Position = vec4(a_position, 0.0, 1.0);
  }
`;

// All possible uniforms across all shaders
const UNIFORM_NAMES = [
  // Standard
  'resolution', 'time', 'prevState',
  // Radial shader
  'k', 'phase', 'spiralTightness', 'contrast',
  // Moiré shader
  'theta1', 'theta2', 'phi1', 'phi2', 'sharpness',
  // Reaction-diffusion shader
  'feed', 'kill', 'diffuseA', 'diffuseB', 'dt',
  // Distortion shader
  'gridFreq', 'distortAmt', 'distortFreq', 'lineWidth',
  // Electric field shader
  'numCharges', 'chargeStrength', 'chargeSpread', 'fieldDecay', 'glowIntensity', 'motionSpeed',
  // World engine shader (raymarched fractal)
  'cameraPos', 'zoom', 'scale', 'foldLimit', 'minRadius', 'iterations', 'colorCycle', 'detail', 'speed', 'rotationSpeed',
  // Distort mode
  'displacement', 'distortStrength',
  // Audio features
  'rms', 'centroid', 'bass', 'mid', 'high', 'flux',
];

// Compositor uniforms
const COMPOSITOR_UNIFORMS = [
  'resolution',
  'layer0', 'layer1', 'layer2', 'layer3',
  'opacity0', 'opacity1', 'opacity2', 'opacity3',
  'activeCount', 'blendMode',
];

const MAX_LAYERS = 4;

// The longest step any animation takes in one frame, in seconds
export const MAX_FRAME_TIME = 0.1;

// Params animatePhases moves every frame
const ANIMATED_PARAMS = ['phase', 'phi1', 'phi2'];

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.gl = null;

    // Single shader mode (legacy)
    this.program = null;
    this.displayProgram = null;
    this.uniforms = {};
    this.displayUniforms = {};

    // Layer mixing mode
    this.mixingEnabled = false;
    this.shaderPrograms = {};      // Compiled programs by shader ID
    this.shaderUniforms = {};      // Uniforms by shader ID
    this.layerFramebuffers = [];   // Framebuffers for each layer
    this.layerTextures = [];       // Textures for each layer
    this.layerSize = null;         // [width, height] the layer textures were made at
    this.activeLayers = [];        // Array of { shaderId, opacity, params }
    this.compositorProgram = null;
    this.compositorUniforms = {};
    this.blendMode = 0;            // 0=add, 1=multiply, 2=screen, 3=overlay

    // Distort mode
    this.distortEnabled = false;
    this.distortSourceId = null;   // Shader providing displacement field
    this.distortTargetId = null;   // Shader being distorted
    this.distortStrength = 0.1;    // How much to apply displacement
    this.distortFramebuffer = null;
    this.distortTexture = null;    // Displacement field texture
    this.distortSourceParams = {}; // Params for the distort source shader
    this.distortTargetParams = {}; // Params for the distort target shader

    // Render state
    this.startTime = performance.now();
    this.lastFrame = this.startTime;
    this.isRunning = false;
    this.animationId = null;

    // Framebuffer mode (for reaction-diffusion)
    this.useFramebuffer = false;
    this.framebuffers = [null, null];
    this.textures = [null, null];
    this.currentBuffer = 0;
    this.simStepsPerFrame = 8;
    this.simWidth = 0;
    this.simHeight = 0;

    // Dynamic parameters. The animated ones (phase turns the radial grating and the distortion
    // grid, phi1 and phi2 slide the moiré gratings) move every frame, so they exist from the
    // start in every mode.
    this.params = { phase: 0, phi1: 0, phi2: 0 };

    // Audio features
    this.audioFeatures = {
      rms: 0, centroid: 0, bass: 0, mid: 0, high: 0, flux: 0,
    };

    this.init();
  }

  init() {
    this.gl = this.canvas.getContext('webgl', {
      alpha: false,
      antialias: false,
      preserveDrawingBuffer: false,
    });

    if (!this.gl) {
      throw new Error('WebGL not supported');
    }

    this.floatTexExt = this.gl.getExtension('OES_texture_float');
    this.createQuad();
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  createQuad() {
    const gl = this.gl;
    const vertices = new Float32Array([
      -1, -1,  1, -1,  -1, 1,
      -1,  1,  1, -1,   1, 1,
    ]);

    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
    this.quadBuffer = buffer;
  }

  compileShader(type, source) {
    const gl = this.gl;
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);

    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const error = gl.getShaderInfoLog(shader);
      gl.deleteShader(shader);
      throw new Error(`Shader compilation failed: ${error}`);
    }

    return shader;
  }

  createProgram(fragmentSource) {
    const gl = this.gl;
    const vertexShader = this.compileShader(gl.VERTEX_SHADER, VERTEX_SHADER);
    const fragmentShader = this.compileShader(gl.FRAGMENT_SHADER, fragmentSource);

    const program = gl.createProgram();
    gl.attachShader(program, vertexShader);
    gl.attachShader(program, fragmentShader);
    gl.linkProgram(program);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const error = gl.getProgramInfoLog(program);
      gl.deleteProgram(program);
      throw new Error(`Program linking failed: ${error}`);
    }

    gl.deleteShader(vertexShader);
    gl.deleteShader(fragmentShader);

    return program;
  }

  // Single shader mode (legacy) - used when mixing is disabled
  setShaderSource(source, displaySource = null) {
    const gl = this.gl;

    if (this.program) gl.deleteProgram(this.program);
    if (this.displayProgram) gl.deleteProgram(this.displayProgram);

    this.useFramebuffer = displaySource !== null;
    this.mixingEnabled = false;

    this.program = this.createProgram(source);
    gl.useProgram(this.program);

    const positionLoc = gl.getAttribLocation(this.program, 'a_position');
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuffer);
    gl.enableVertexAttribArray(positionLoc);
    gl.vertexAttribPointer(positionLoc, 2, gl.FLOAT, false, 0, 0);

    this.cacheUniforms(this.program, this.uniforms);

    if (displaySource) {
      this.displayProgram = this.createProgram(displaySource);
      this.cacheUniforms(this.displayProgram, this.displayUniforms);
      this.initSimulationFramebuffers();
    } else {
      this.displayProgram = null;
      this.cleanupSimulationFramebuffers();
    }
  }

  // =========================================================================
  // LAYER MIXING MODE
  // =========================================================================

  /**
   * Initialize layer mixing with compositor shader
   */
  async initMixing(compositorSource) {
    const gl = this.gl;

    // Compile compositor
    this.compositorProgram = this.createProgram(compositorSource);
    this.cacheCompositorUniforms();

    // Create layer framebuffers/textures
    this.initLayerFramebuffers();

    this.mixingEnabled = true;
  }

  /**
   * Register a shader for use in mixing
   * @param {string} shaderId - Unique shader identifier
   * @param {string} source - Main fragment shader source
   * @param {string} displaySource - Display shader for framebuffer-based shaders (optional)
   * @param {string} fieldSource - Field output shader for distort mode source (optional)
   * @param {string} distortableSource - Distortable shader for distort mode target (optional)
   */
  registerShader(shaderId, source, displaySource = null, fieldSource = null, distortableSource = null) {
    const gl = this.gl;

    // Clean up existing if any
    if (this.shaderPrograms[shaderId]) {
      gl.deleteProgram(this.shaderPrograms[shaderId].main);
      if (this.shaderPrograms[shaderId].display) {
        gl.deleteProgram(this.shaderPrograms[shaderId].display);
      }
      if (this.shaderPrograms[shaderId].field) {
        gl.deleteProgram(this.shaderPrograms[shaderId].field);
      }
      if (this.shaderPrograms[shaderId].distortable) {
        gl.deleteProgram(this.shaderPrograms[shaderId].distortable);
      }
    }

    const mainProgram = this.createProgram(source);
    const uniforms = {};
    this.cacheUniforms(mainProgram, uniforms);

    let displayProgram = null;
    let displayUniforms = {};
    if (displaySource) {
      displayProgram = this.createProgram(displaySource);
      this.cacheUniforms(displayProgram, displayUniforms);
    }

    // Field output shader (for shaders that can be distortion sources)
    let fieldProgram = null;
    let fieldUniforms = {};
    if (fieldSource) {
      fieldProgram = this.createProgram(fieldSource);
      this.cacheUniforms(fieldProgram, fieldUniforms);
    }

    // Distortable shader (for shaders that can be distorted)
    let distortableProgram = null;
    let distortableUniforms = {};
    if (distortableSource) {
      distortableProgram = this.createProgram(distortableSource);
      this.cacheUniforms(distortableProgram, distortableUniforms);
    }

    this.shaderPrograms[shaderId] = {
      main: mainProgram,
      display: displayProgram,
      field: fieldProgram,
      distortable: distortableProgram,
      needsFramebuffer: displaySource !== null,
      canDistort: fieldSource !== null,
      canBeDistorted: distortableSource !== null,
    };
    this.shaderUniforms[shaderId] = {
      main: uniforms,
      display: displayUniforms,
      field: fieldUniforms,
      distortable: distortableUniforms,
    };
  }

  /**
   * Set active layers for mixing
   * @param {Array} layers - Array of { shaderId, opacity, params }
   */
  setActiveLayers(layers) {
    this.activeLayers = layers.slice(0, MAX_LAYERS);
  }

  setBlendMode(mode) {
    this.blendMode = mode;
  }

  // =========================================================================
  // DISTORT MODE
  // =========================================================================

  /**
   * Enable distort mode with source and target shaders
   * @param {string} sourceId - Shader ID providing the displacement field
   * @param {string} targetId - Shader ID being distorted
   */
  enableDistort(sourceId, targetId) {
    const sourceData = this.shaderPrograms[sourceId];
    const targetData = this.shaderPrograms[targetId];

    if (!sourceData?.canDistort) {
      console.warn(`Shader "${sourceId}" cannot be a distortion source`);
      return false;
    }
    if (!targetData?.canBeDistorted) {
      console.warn(`Shader "${targetId}" cannot be distorted`);
      return false;
    }

    this.distortEnabled = true;
    this.distortSourceId = sourceId;
    this.distortTargetId = targetId;
    this.mixingEnabled = false; // Distort mode is separate from layer mixing

    this.initDistortFramebuffer();
    return true;
  }

  disableDistort() {
    this.distortEnabled = false;
    this.distortSourceId = null;
    this.distortTargetId = null;
    this.cleanupDistortFramebuffer();
  }

  setDistortStrength(strength) {
    this.distortStrength = strength;
  }

  setDistortSourceParams(params) {
    this.distortSourceParams = { ...params };
  }

  setDistortTargetParams(params) {
    this.distortTargetParams = { ...params };
  }

  initDistortFramebuffer() {
    const gl = this.gl;

    this.cleanupDistortFramebuffer();

    // Create texture for displacement field
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, this.canvas.width, this.canvas.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.distortTexture = texture;

    // Create framebuffer
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    this.distortFramebuffer = fb;

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  cleanupDistortFramebuffer() {
    const gl = this.gl;
    if (this.distortFramebuffer) {
      gl.deleteFramebuffer(this.distortFramebuffer);
      this.distortFramebuffer = null;
    }
    if (this.distortTexture) {
      gl.deleteTexture(this.distortTexture);
      this.distortTexture = null;
    }
  }

  /**
   * Render in distort mode: source shader outputs displacement field,
   * target shader samples it to warp its UVs
   */
  renderDistorted() {
    const gl = this.gl;
    const now = performance.now();

    const sourceData = this.shaderPrograms[this.distortSourceId];
    const targetData = this.shaderPrograms[this.distortTargetId];
    const sourceUniforms = this.shaderUniforms[this.distortSourceId];
    const targetUniforms = this.shaderUniforms[this.distortTargetId];

    if (!sourceData?.field || !targetData?.distortable) {
      console.error('Distort mode: missing field or distortable shader');
      return;
    }

    // Pass 1: Render displacement field from source shader
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.distortFramebuffer);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0.5, 0.5, 0.0, 1.0); // 0.5 = no displacement
    gl.clear(gl.COLOR_BUFFER_BIT);

    this.useProgram(sourceData.field);
    this.setUniformsForLayer(sourceUniforms.field, now, this.distortSourceParams);
    gl.drawArrays(gl.TRIANGLES, 0, 6);

    // Pass 2: Render target shader with displacement
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);

    this.useProgram(targetData.distortable);

    // Bind displacement texture
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.distortTexture);

    // Set displacement uniforms
    const du = targetUniforms.distortable;
    if (du.displacement !== undefined) {
      gl.uniform1i(du.displacement, 0);
    }
    if (du.distortStrength !== undefined) {
      gl.uniform1f(du.distortStrength, this.distortStrength);
    }

    // Set other uniforms
    this.setUniformsForLayer(du, now, this.distortTargetParams);

    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  initLayerFramebuffers() {
    const gl = this.gl;

    // Cleanup existing
    this.cleanupLayerFramebuffers();

    for (let i = 0; i < MAX_LAYERS; i++) {
      const texture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, this.canvas.width, this.canvas.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      this.layerTextures[i] = texture;

      const fb = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
      this.layerFramebuffers[i] = fb;
    }

    this.layerSize = [this.canvas.width, this.canvas.height];
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  cleanupLayerFramebuffers() {
    const gl = this.gl;
    for (let i = 0; i < this.layerFramebuffers.length; i++) {
      if (this.layerFramebuffers[i]) gl.deleteFramebuffer(this.layerFramebuffers[i]);
      if (this.layerTextures[i]) gl.deleteTexture(this.layerTextures[i]);
    }
    this.layerFramebuffers = [];
    this.layerTextures = [];
  }

  cacheCompositorUniforms() {
    const gl = this.gl;
    this.compositorUniforms = {};
    for (const name of COMPOSITOR_UNIFORMS) {
      const loc = gl.getUniformLocation(this.compositorProgram, `u_${name}`);
      if (loc !== null) {
        this.compositorUniforms[name] = loc;
      }
    }
  }

  // =========================================================================
  // UNIFORM HELPERS
  // =========================================================================

  cacheUniforms(program, uniformsObj) {
    const gl = this.gl;
    for (const key of Object.keys(uniformsObj)) {
      delete uniformsObj[key];
    }

    for (const name of UNIFORM_NAMES) {
      const loc = gl.getUniformLocation(program, `u_${name}`);
      if (loc !== null) {
        uniformsObj[name] = loc;
      }
    }
  }

  // =========================================================================
  // SIMULATION FRAMEBUFFERS (for reaction-diffusion)
  // =========================================================================

  initSimulationFramebuffers() {
    const gl = this.gl;

    this.simWidth = Math.floor(this.canvas.width / 2);
    this.simHeight = Math.floor(this.canvas.height / 2);

    this.cleanupSimulationFramebuffers();

    for (let i = 0; i < 2; i++) {
      const texture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, this.simWidth, this.simHeight, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      this.textures[i] = texture;

      const fb = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
      this.framebuffers[i] = fb;
    }

    this.seedReactionDiffusion();
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  seedReactionDiffusion() {
    const gl = this.gl;
    const width = this.simWidth;
    const height = this.simHeight;

    const data = new Uint8Array(width * height * 4);

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4;
        data[i] = 255;
        data[i + 1] = 0;
        data[i + 2] = 0;
        data[i + 3] = 255;

        const cx = width / 2;
        const cy = height / 2;
        const dx = x - cx;
        const dy = y - cy;
        const dist = Math.sqrt(dx * dx + dy * dy);

        const spotSize = Math.min(width, height) * 0.08;
        if (dist < spotSize) {
          data[i + 1] = 255;
        }

        if (Math.random() < 0.002 && dist < Math.min(width, height) * 0.4) {
          data[i + 1] = 255;
        }
      }
    }

    for (let i = 0; i < 2; i++) {
      gl.bindTexture(gl.TEXTURE_2D, this.textures[i]);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    }
  }

  cleanupSimulationFramebuffers() {
    const gl = this.gl;
    for (let i = 0; i < 2; i++) {
      if (this.framebuffers[i]) {
        gl.deleteFramebuffer(this.framebuffers[i]);
        this.framebuffers[i] = null;
      }
      if (this.textures[i]) {
        gl.deleteTexture(this.textures[i]);
        this.textures[i] = null;
      }
    }
  }

  // =========================================================================
  // RESIZE
  // =========================================================================

  resize() {
    const dpr = window.devicePixelRatio || 1;
    const rect = this.canvas.getBoundingClientRect();

    const newWidth = Math.floor(rect.width * dpr);
    const newHeight = Math.floor(rect.height * dpr);

    if (this.canvas.width !== newWidth || this.canvas.height !== newHeight) {
      this.canvas.width = newWidth;
      this.canvas.height = newHeight;
      this.gl.viewport(0, 0, this.canvas.width, this.canvas.height);

      if (this.useFramebuffer) {
        this.initSimulationFramebuffers();
      }

      // layer textures exist from startup, mixing on or not: they must follow every resize
      // or turning mixing on later renders the layers at the old size
      if (this.layerFramebuffers.length > 0) {
        this.initLayerFramebuffers();
      }

      if (this.distortEnabled && this.distortFramebuffer) {
        this.initDistortFramebuffer();
      }
    }
  }

  // =========================================================================
  // PARAMETERS
  // =========================================================================

  setParam(name, value) {
    this.params[name] = value;
  }

  setAudioFeatures(features) {
    this.audioFeatures = { ...this.audioFeatures, ...features };
  }

  // =========================================================================
  // RENDER LOOP
  // =========================================================================

  start() {
    if (this.isRunning) return;
    this.isRunning = true;
    this.startTime = performance.now();
    this.lastFrame = this.startTime;
    this.render();
  }

  stop() {
    this.isRunning = false;
    if (this.animationId) {
      cancelAnimationFrame(this.animationId);
      this.animationId = null;
    }
  }

  render = () => {
    if (!this.isRunning) return;

    const now = performance.now();
    // a hidden tab gets no frames: carry on from where it was instead of jumping ahead
    const deltaTime = Math.min((now - this.lastFrame) / 1000, MAX_FRAME_TIME);
    this.lastFrame = now;

    // Animate phases
    this.animatePhases(deltaTime);

    if (this.distortEnabled) {
      this.renderDistorted();
    } else if (this.mixingEnabled && this.activeLayers.length > 0) {
      this.renderMixed();
    } else if (this.useFramebuffer) {
      this.renderWithFramebuffer();
    } else {
      this.renderSimple();
    }

    this.animationId = requestAnimationFrame(this.render);
  };

  animatePhases(deltaTime) {
    if ('phase' in this.params) {
      const baseVelocity = 0.5;
      const rmsBoost = this.audioFeatures.rms * 3.0;
      this.params.phase += (baseVelocity + rmsBoost) * deltaTime;
    }
    if ('phi1' in this.params) {
      const baseVelocity = 0.3;
      const rmsBoost = this.audioFeatures.rms * 2.0;
      this.params.phi1 += (baseVelocity + rmsBoost) * deltaTime;
    }
    if ('phi2' in this.params) {
      const baseVelocity = -0.2;
      const midBoost = (this.audioFeatures.mid || 0) * 2.5;
      this.params.phi2 += (baseVelocity - midBoost) * deltaTime;
    }
  }

  useProgram(program) {
    const gl = this.gl;
    gl.useProgram(program);

    const positionLoc = gl.getAttribLocation(program, 'a_position');
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuffer);
    gl.enableVertexAttribArray(positionLoc);
    gl.vertexAttribPointer(positionLoc, 2, gl.FLOAT, false, 0, 0);
  }

  renderSimple() {
    const gl = this.gl;
    const now = performance.now();

    this.useProgram(this.program);
    this.setUniforms(this.uniforms, now);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  renderWithFramebuffer() {
    const gl = this.gl;
    const now = performance.now();

    this.useProgram(this.program);

    for (let i = 0; i < this.simStepsPerFrame; i++) {
      const readBuffer = this.currentBuffer;
      const writeBuffer = 1 - this.currentBuffer;

      gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffers[writeBuffer]);
      gl.viewport(0, 0, this.simWidth, this.simHeight);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.textures[readBuffer]);

      if (this.uniforms.resolution) {
        gl.uniform2f(this.uniforms.resolution, this.simWidth, this.simHeight);
      }
      if (this.uniforms.time) {
        gl.uniform1f(this.uniforms.time, (now - this.startTime) / 1000);
      }
      for (const [name, value] of Object.entries(this.params)) {
        if (this.uniforms[name] !== undefined) {
          gl.uniform1f(this.uniforms[name], value);
        }
      }
      for (const [name, value] of Object.entries(this.audioFeatures)) {
        if (this.uniforms[name] !== undefined) {
          gl.uniform1f(this.uniforms[name], value);
        }
      }
      if (this.uniforms.prevState !== undefined) {
        gl.uniform1i(this.uniforms.prevState, 0);
      }

      gl.drawArrays(gl.TRIANGLES, 0, 6);
      this.currentBuffer = writeBuffer;
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);

    this.useProgram(this.displayProgram);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.textures[this.currentBuffer]);

    this.setUniforms(this.displayUniforms, now);
    if (this.displayUniforms.prevState !== undefined) {
      gl.uniform1i(this.displayUniforms.prevState, 0);
    }

    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  /**
   * Render with layer mixing
   */
  renderMixed() {
    const gl = this.gl;
    const now = performance.now();

    // Render each active layer to its framebuffer
    for (let i = 0; i < this.activeLayers.length; i++) {
      const layer = this.activeLayers[i];
      const shaderData = this.shaderPrograms[layer.shaderId];
      const uniforms = this.shaderUniforms[layer.shaderId];

      if (!shaderData) continue;

      gl.bindFramebuffer(gl.FRAMEBUFFER, this.layerFramebuffers[i]);
      gl.viewport(0, 0, this.canvas.width, this.canvas.height);
      gl.clearColor(0, 0, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);

      this.useProgram(shaderData.main);
      this.setUniformsForLayer(uniforms.main, now, layer.params);

      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }

    // Composite layers to screen
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);

    this.useProgram(this.compositorProgram);

    // Bind layer textures
    for (let i = 0; i < MAX_LAYERS; i++) {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, this.layerTextures[i] || null);
    }

    // Set compositor uniforms
    const cu = this.compositorUniforms;
    if (cu.resolution) gl.uniform2f(cu.resolution, this.canvas.width, this.canvas.height);
    if (cu.layer0 !== undefined) gl.uniform1i(cu.layer0, 0);
    if (cu.layer1 !== undefined) gl.uniform1i(cu.layer1, 1);
    if (cu.layer2 !== undefined) gl.uniform1i(cu.layer2, 2);
    if (cu.layer3 !== undefined) gl.uniform1i(cu.layer3, 3);

    // Set opacities
    for (let i = 0; i < MAX_LAYERS; i++) {
      const opacityUniform = cu[`opacity${i}`];
      if (opacityUniform !== undefined) {
        const opacity = this.activeLayers[i]?.opacity ?? 0;
        gl.uniform1f(opacityUniform, opacity);
      }
    }

    if (cu.activeCount !== undefined) gl.uniform1i(cu.activeCount, this.activeLayers.length);
    if (cu.blendMode !== undefined) gl.uniform1i(cu.blendMode, this.blendMode);

    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  setUniforms(uniformsObj, now) {
    const gl = this.gl;

    if (uniformsObj.resolution) {
      gl.uniform2f(uniformsObj.resolution, this.canvas.width, this.canvas.height);
    }
    if (uniformsObj.time) {
      gl.uniform1f(uniformsObj.time, (now - this.startTime) / 1000);
    }

    for (const [name, value] of Object.entries(this.params)) {
      if (uniformsObj[name] !== undefined) {
        // Handle vec2 uniforms (arrays)
        if (Array.isArray(value)) {
          gl.uniform2f(uniformsObj[name], value[0], value[1]);
        } else {
          gl.uniform1f(uniformsObj[name], value);
        }
      }
    }

    for (const [name, value] of Object.entries(this.audioFeatures)) {
      if (uniformsObj[name] !== undefined) {
        gl.uniform1f(uniformsObj[name], value);
      }
    }
  }

  /**
   * A layer's own params over the global ones, except the params animated here every frame:
   * the layer only holds their slider value, which would hold them still in mix and distort.
   */
  paramsForLayer(layerParams) {
    const merged = { ...this.params, ...layerParams };
    for (const name of ANIMATED_PARAMS) {
      if (name in this.params) merged[name] = this.params[name];
    }
    return merged;
  }

  setUniformsForLayer(uniformsObj, now, layerParams) {
    const gl = this.gl;

    if (uniformsObj.resolution) {
      gl.uniform2f(uniformsObj.resolution, this.canvas.width, this.canvas.height);
    }
    if (uniformsObj.time) {
      gl.uniform1f(uniformsObj.time, (now - this.startTime) / 1000);
    }

    const mergedParams = this.paramsForLayer(layerParams);
    for (const [name, value] of Object.entries(mergedParams)) {
      if (uniformsObj[name] !== undefined) {
        // Handle vec2 uniforms (arrays)
        if (Array.isArray(value)) {
          gl.uniform2f(uniformsObj[name], value[0], value[1]);
        } else {
          gl.uniform1f(uniformsObj[name], value);
        }
      }
    }

    for (const [name, value] of Object.entries(this.audioFeatures)) {
      if (uniformsObj[name] !== undefined) {
        gl.uniform1f(uniformsObj[name], value);
      }
    }
  }

  resetSimulation() {
    if (this.useFramebuffer) {
      this.seedReactionDiffusion();
    }
  }
}
