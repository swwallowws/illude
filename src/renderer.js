/**
 * WebGL Renderer for ILLUDE
 * Manages WebGL context, shader compilation, render loop, and uniform management
 */

// Vertex shader - simple fullscreen quad
const VERTEX_SHADER = `
  attribute vec2 a_position;
  void main() {
    gl_Position = vec4(a_position, 0.0, 1.0);
  }
`;

// All possible uniforms across all shaders
const UNIFORM_NAMES = [
  // Standard
  'resolution', 'time',
  // Radial shader
  'k', 'phase', 'spiralTightness', 'contrast',
  // Moiré shader
  'theta1', 'theta2', 'phi1', 'phi2', 'sharpness',
  // Audio features
  'rms', 'centroid', 'bass', 'mid', 'high',
];

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.gl = null;
    this.program = null;
    this.uniforms = {};
    this.shaderSource = null;

    // Render state
    this.startTime = performance.now();
    this.lastFrame = this.startTime;
    this.isRunning = false;
    this.animationId = null;

    // Dynamic parameters (set by main.js)
    this.params = {};

    // Audio features (updated externally)
    this.audioFeatures = {
      rms: 0,
      centroid: 0,
      bass: 0,
      mid: 0,
      high: 0,
    };

    this.init();
  }

  /**
   * Initialize WebGL context
   */
  init() {
    this.gl = this.canvas.getContext('webgl', {
      alpha: false,
      antialias: false,
      preserveDrawingBuffer: false,
    });

    if (!this.gl) {
      throw new Error('WebGL not supported');
    }

    this.createQuad();
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  /**
   * Create fullscreen quad vertex buffer
   */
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

  /**
   * Compile a shader from source
   */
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

  /**
   * Set fragment shader from string source
   */
  setShaderSource(source) {
    this.shaderSource = source;
    this.compileProgram();
  }

  /**
   * Compile shader program
   */
  compileProgram() {
    const gl = this.gl;

    if (this.program) {
      gl.deleteProgram(this.program);
    }

    const vertexShader = this.compileShader(gl.VERTEX_SHADER, VERTEX_SHADER);
    const fragmentShader = this.compileShader(gl.FRAGMENT_SHADER, this.shaderSource);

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

    this.program = program;
    gl.useProgram(program);

    const positionLoc = gl.getAttribLocation(program, 'a_position');
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuffer);
    gl.enableVertexAttribArray(positionLoc);
    gl.vertexAttribPointer(positionLoc, 2, gl.FLOAT, false, 0, 0);

    this.cacheUniforms();
  }

  /**
   * Cache uniform locations for all possible uniforms
   */
  cacheUniforms() {
    const gl = this.gl;
    this.uniforms = {};

    for (const name of UNIFORM_NAMES) {
      const loc = gl.getUniformLocation(this.program, `u_${name}`);
      if (loc !== null) {
        this.uniforms[name] = loc;
      }
    }
  }

  /**
   * Handle canvas resize
   */
  resize() {
    const dpr = window.devicePixelRatio || 1;
    const rect = this.canvas.getBoundingClientRect();

    this.canvas.width = rect.width * dpr;
    this.canvas.height = rect.height * dpr;

    this.gl.viewport(0, 0, this.canvas.width, this.canvas.height);
  }

  /**
   * Update a parameter value
   */
  setParam(name, value) {
    this.params[name] = value;
  }

  /**
   * Update audio features from the audio pipeline
   */
  setAudioFeatures(features) {
    this.audioFeatures = { ...this.audioFeatures, ...features };
  }

  /**
   * Start the render loop
   */
  start() {
    if (this.isRunning) return;
    this.isRunning = true;
    this.startTime = performance.now();
    this.render();
  }

  /**
   * Stop the render loop
   */
  stop() {
    this.isRunning = false;
    if (this.animationId) {
      cancelAnimationFrame(this.animationId);
      this.animationId = null;
    }
  }

  /**
   * Main render loop
   */
  render = () => {
    if (!this.isRunning) return;

    const gl = this.gl;
    const now = performance.now();
    const deltaTime = (now - this.lastFrame) / 1000;
    this.lastFrame = now;

    // Animate phases based on audio
    // Radial shader: single phase
    if ('phase' in this.params) {
      const baseVelocity = 0.5;
      const rmsBoost = this.audioFeatures.rms * 3.0;
      this.params.phase += (baseVelocity + rmsBoost) * deltaTime;
    }

    // Moiré shader: two phases moving at different speeds
    if ('phi1' in this.params) {
      const baseVelocity = 0.3;
      const rmsBoost = this.audioFeatures.rms * 2.0;
      this.params.phi1 += (baseVelocity + rmsBoost) * deltaTime;
    }
    if ('phi2' in this.params) {
      const baseVelocity = -0.2; // Opposite direction for interference
      const midBoost = (this.audioFeatures.mid || 0) * 2.5;
      this.params.phi2 += (baseVelocity - midBoost) * deltaTime;
    }

    // Set standard uniforms
    if (this.uniforms.resolution) {
      gl.uniform2f(this.uniforms.resolution, this.canvas.width, this.canvas.height);
    }
    if (this.uniforms.time) {
      gl.uniform1f(this.uniforms.time, (now - this.startTime) / 1000);
    }

    // Set all parameter uniforms
    for (const [name, value] of Object.entries(this.params)) {
      if (this.uniforms[name] !== undefined) {
        gl.uniform1f(this.uniforms[name], value);
      }
    }

    // Set audio feature uniforms
    for (const [name, value] of Object.entries(this.audioFeatures)) {
      if (this.uniforms[name] !== undefined) {
        gl.uniform1f(this.uniforms[name], value);
      }
    }

    // Draw
    gl.drawArrays(gl.TRIANGLES, 0, 6);

    this.animationId = requestAnimationFrame(this.render);
  };
}
