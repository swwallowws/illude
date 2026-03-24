/**
 * WebGL Renderer for ILLUDE
 * Manages WebGL context, shader compilation, render loop, and uniform management
 * Supports both simple shaders and framebuffer-based simulations (reaction-diffusion)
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
  // Audio features
  'rms', 'centroid', 'bass', 'mid', 'high', 'flux',
];

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.gl = null;
    this.program = null;
    this.displayProgram = null;
    this.uniforms = {};
    this.displayUniforms = {};
    this.shaderSource = null;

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

    // Dynamic parameters
    this.params = {};

    // Audio features
    this.audioFeatures = {
      rms: 0,
      centroid: 0,
      bass: 0,
      mid: 0,
      high: 0,
      flux: 0,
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

    // Check for float texture support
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

  setShaderSource(source, displaySource = null) {
    const gl = this.gl;

    // Clean up old programs
    if (this.program) gl.deleteProgram(this.program);
    if (this.displayProgram) gl.deleteProgram(this.displayProgram);

    this.shaderSource = source;
    this.useFramebuffer = displaySource !== null;

    // Compile main program
    this.program = this.createProgram(source);
    gl.useProgram(this.program);

    const positionLoc = gl.getAttribLocation(this.program, 'a_position');
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuffer);
    gl.enableVertexAttribArray(positionLoc);
    gl.vertexAttribPointer(positionLoc, 2, gl.FLOAT, false, 0, 0);

    this.cacheUniforms(this.program, this.uniforms);

    // Compile display program if provided
    if (displaySource) {
      this.displayProgram = this.createProgram(displaySource);
      this.cacheUniforms(this.displayProgram, this.displayUniforms);
      this.initFramebuffers();
    } else {
      this.displayProgram = null;
      this.cleanupFramebuffers();
    }
  }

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

  initFramebuffers() {
    const gl = this.gl;

    // Use lower resolution for simulation (faster, less memory)
    this.simWidth = Math.floor(this.canvas.width / 2);
    this.simHeight = Math.floor(this.canvas.height / 2);

    // Clean up existing
    this.cleanupFramebuffers();

    for (let i = 0; i < 2; i++) {
      // Create texture
      const texture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, this.simWidth, this.simHeight, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      this.textures[i] = texture;

      // Create framebuffer
      const fb = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);

      // Check framebuffer status
      const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
      if (status !== gl.FRAMEBUFFER_COMPLETE) {
        console.error('Framebuffer not complete:', status);
      }

      this.framebuffers[i] = fb;
    }

    // Initialize with seed pattern
    this.seedReactionDiffusion();

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  seedReactionDiffusion() {
    const gl = this.gl;
    const width = this.simWidth;
    const height = this.simHeight;

    // Create initial state: A=1 everywhere, B=0 with some seed spots
    const data = new Uint8Array(width * height * 4);

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4;

        // A = 1.0 (255), B = 0
        data[i] = 255;     // R = A
        data[i + 1] = 0;   // G = B
        data[i + 2] = 0;
        data[i + 3] = 255;

        // Add seed spots of B in center
        const cx = width / 2;
        const cy = height / 2;
        const dx = x - cx;
        const dy = y - cy;
        const dist = Math.sqrt(dx * dx + dy * dy);

        const spotSize = Math.min(width, height) * 0.08;
        if (dist < spotSize) {
          data[i + 1] = 255; // B = 1
        }

        // Random small seeds
        if (Math.random() < 0.002 && dist < Math.min(width, height) * 0.4) {
          data[i + 1] = 255;
        }
      }
    }

    // Upload to both textures
    for (let i = 0; i < 2; i++) {
      gl.bindTexture(gl.TEXTURE_2D, this.textures[i]);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    }
  }

  cleanupFramebuffers() {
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

  resize() {
    const dpr = window.devicePixelRatio || 1;
    const rect = this.canvas.getBoundingClientRect();

    const newWidth = Math.floor(rect.width * dpr);
    const newHeight = Math.floor(rect.height * dpr);

    if (this.canvas.width !== newWidth || this.canvas.height !== newHeight) {
      this.canvas.width = newWidth;
      this.canvas.height = newHeight;
      this.gl.viewport(0, 0, this.canvas.width, this.canvas.height);

      // Recreate framebuffers if using them
      if (this.useFramebuffer) {
        this.initFramebuffers();
      }
    }
  }

  setParam(name, value) {
    this.params[name] = value;
  }

  setAudioFeatures(features) {
    this.audioFeatures = { ...this.audioFeatures, ...features };
  }

  start() {
    if (this.isRunning) return;
    this.isRunning = true;
    this.startTime = performance.now();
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

    const gl = this.gl;
    const now = performance.now();
    const deltaTime = (now - this.lastFrame) / 1000;
    this.lastFrame = now;

    // Animate phases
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

    if (this.useFramebuffer) {
      this.renderWithFramebuffer();
    } else {
      this.renderSimple();
    }

    this.animationId = requestAnimationFrame(this.render);
  };

  useProgram(program) {
    const gl = this.gl;
    gl.useProgram(program);

    // Set up vertex attribute for this program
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

    // Run multiple simulation steps at lower resolution
    this.useProgram(this.program);

    for (let i = 0; i < this.simStepsPerFrame; i++) {
      const readBuffer = this.currentBuffer;
      const writeBuffer = 1 - this.currentBuffer;

      // Bind write framebuffer
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffers[writeBuffer]);
      gl.viewport(0, 0, this.simWidth, this.simHeight);

      // Bind read texture
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.textures[readBuffer]);

      // Set uniforms (use sim resolution for shader)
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

      // Draw
      gl.drawArrays(gl.TRIANGLES, 0, 6);

      // Swap buffers
      this.currentBuffer = writeBuffer;
    }

    // Render to screen at full resolution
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
        gl.uniform1f(uniformsObj[name], value);
      }
    }

    for (const [name, value] of Object.entries(this.audioFeatures)) {
      if (uniformsObj[name] !== undefined) {
        gl.uniform1f(uniformsObj[name], value);
      }
    }
  }

  // Reset reaction-diffusion simulation
  resetSimulation() {
    if (this.useFramebuffer) {
      this.seedReactionDiffusion();
    }
  }
}
