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

    // Parameters with defaults (midpoint of ranges)
    this.params = {
      k: 15,
      phase: 0,
      spiralTightness: 3.14,
      contrast: 0.5,
    };

    // Audio features (updated externally)
    this.audioFeatures = {
      rms: 0,
      centroid: 0,
      bass: 0,
    };

    // Phase velocity (controlled by RMS)
    this.phaseVelocity = 1.0;

    this.init();
  }

  /**
   * Initialize WebGL context
   */
  init() {
    // Get WebGL context
    this.gl = this.canvas.getContext('webgl', {
      alpha: false,
      antialias: false,
      preserveDrawingBuffer: false,
    });

    if (!this.gl) {
      throw new Error('WebGL not supported');
    }

    // Create fullscreen quad geometry
    this.createQuad();

    // Handle resize
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  /**
   * Create fullscreen quad vertex buffer
   */
  createQuad() {
    const gl = this.gl;

    // Two triangles forming a quad covering clip space
    const vertices = new Float32Array([
      -1, -1,
       1, -1,
      -1,  1,
      -1,  1,
       1, -1,
       1,  1,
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
   * Load and compile a fragment shader
   */
  async loadShader(shaderPath) {
    // Fetch shader source
    const response = await fetch(shaderPath);
    if (!response.ok) {
      throw new Error(`Failed to load shader: ${shaderPath}`);
    }
    this.shaderSource = await response.text();

    this.compileProgram();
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

    // Delete old program if exists
    if (this.program) {
      gl.deleteProgram(this.program);
    }

    // Compile shaders
    const vertexShader = this.compileShader(gl.VERTEX_SHADER, VERTEX_SHADER);
    const fragmentShader = this.compileShader(gl.FRAGMENT_SHADER, this.shaderSource);

    // Link program
    const program = gl.createProgram();
    gl.attachShader(program, vertexShader);
    gl.attachShader(program, fragmentShader);
    gl.linkProgram(program);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const error = gl.getProgramInfoLog(program);
      gl.deleteProgram(program);
      throw new Error(`Program linking failed: ${error}`);
    }

    // Clean up individual shaders
    gl.deleteShader(vertexShader);
    gl.deleteShader(fragmentShader);

    this.program = program;
    gl.useProgram(program);

    // Set up vertex attribute
    const positionLoc = gl.getAttribLocation(program, 'a_position');
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuffer);
    gl.enableVertexAttribArray(positionLoc);
    gl.vertexAttribPointer(positionLoc, 2, gl.FLOAT, false, 0, 0);

    // Cache uniform locations
    this.cacheUniforms();
  }

  /**
   * Cache uniform locations for performance
   */
  cacheUniforms() {
    const gl = this.gl;

    // Standard uniforms
    this.uniforms = {
      resolution: gl.getUniformLocation(this.program, 'u_resolution'),
      time: gl.getUniformLocation(this.program, 'u_time'),

      // Shader parameters
      k: gl.getUniformLocation(this.program, 'u_k'),
      phase: gl.getUniformLocation(this.program, 'u_phase'),
      spiralTightness: gl.getUniformLocation(this.program, 'u_spiralTightness'),
      contrast: gl.getUniformLocation(this.program, 'u_contrast'),

      // Audio features
      rms: gl.getUniformLocation(this.program, 'u_rms'),
      centroid: gl.getUniformLocation(this.program, 'u_centroid'),
      bass: gl.getUniformLocation(this.program, 'u_bass'),
    };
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
    if (name in this.params) {
      this.params[name] = value;
    }
  }

  /**
   * Update audio features from the audio pipeline
   */
  setAudioFeatures(features) {
    this.audioFeatures = { ...features };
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

    // Update phase based on RMS (louder = faster spin)
    const baseVelocity = 0.5;
    const rmsBoost = this.audioFeatures.rms * 3.0;
    this.params.phase += (baseVelocity + rmsBoost) * deltaTime;

    // Set uniforms
    gl.uniform2f(this.uniforms.resolution, this.canvas.width, this.canvas.height);
    gl.uniform1f(this.uniforms.time, (now - this.startTime) / 1000);

    // Shader parameters
    gl.uniform1f(this.uniforms.k, this.params.k);
    gl.uniform1f(this.uniforms.phase, this.params.phase);
    gl.uniform1f(this.uniforms.spiralTightness, this.params.spiralTightness);
    gl.uniform1f(this.uniforms.contrast, this.params.contrast);

    // Audio features
    gl.uniform1f(this.uniforms.rms, this.audioFeatures.rms);
    gl.uniform1f(this.uniforms.centroid, this.audioFeatures.centroid);
    gl.uniform1f(this.uniforms.bass, this.audioFeatures.bass);

    // Draw
    gl.drawArrays(gl.TRIANGLES, 0, 6);

    // Next frame
    this.animationId = requestAnimationFrame(this.render);
  };
}
