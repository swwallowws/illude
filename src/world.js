/**
 * World Engine - Camera drift and world state management
 * Handles smooth noise-driven camera path through the procedural world
 */

// The longest step the camera takes in one frame, in seconds
const MAX_STEP = 0.1;

export class WorldEngine {
  constructor() {
    // Camera state
    this.position = { x: 0, y: 0 };
    this.velocity = { x: 0, y: 0 };
    this.zoom = 1.0;

    // Drift parameters
    this.baseSpeed = 0.02;        // Base drift speed
    this.maxSpeed = 0.15;         // Maximum speed (with full audio)
    this.directionSmoothing = 0.98; // How smoothly direction changes
    this.zoomSmoothing = 0.95;    // How smoothly zoom changes

    // Target values (smoothly interpolated toward)
    this.targetZoom = 1.0;

    // Noise-based direction (changes slowly over time)
    this.directionAngle = 0;
    this.directionNoiseOffset = Math.random() * 1000;

    // Time tracking
    this.time = 0;

    // Audio-driven state
    this.audioSpeed = 0;
    this.audioZoom = 1.0;
  }

  /**
   * Simple 2D noise for direction variation
   * Using a basic hash-based approach for JS-side noise
   */
  noise2D(x, y) {
    const n = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
    return (n - Math.floor(n)) * 2 - 1;
  }

  /**
   * Smooth noise with interpolation
   */
  smoothNoise(x, y) {
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const fx = x - x0;
    const fy = y - y0;

    // Smoothstep interpolation
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);

    const n00 = this.noise2D(x0, y0);
    const n10 = this.noise2D(x0 + 1, y0);
    const n01 = this.noise2D(x0, y0 + 1);
    const n11 = this.noise2D(x0 + 1, y0 + 1);

    const nx0 = n00 * (1 - sx) + n10 * sx;
    const nx1 = n01 * (1 - sx) + n11 * sx;

    return nx0 * (1 - sy) + nx1 * sy;
  }

  /**
   * Get noise-based velocity direction
   * Creates smooth, flowing camera paths
   */
  getNoiseDirection(time) {
    const scale = 0.1;
    const noiseX = this.smoothNoise(
      this.position.x * scale + this.directionNoiseOffset,
      this.position.y * scale + time * 0.1
    );
    const noiseY = this.smoothNoise(
      this.position.x * scale + this.directionNoiseOffset + 100,
      this.position.y * scale + time * 0.1 + 100
    );

    return { x: noiseX, y: noiseY };
  }

  /**
   * Update world state based on audio features
   * Call this every frame
   *
   * @param {number} deltaTime - Time since last frame in seconds
   * @param {Object} audioFeatures - { rms, centroid, bass, mid, high, flux }
   * @param {number} speedMultiplier - Overall speed multiplier (0 = frozen)
   */
  update(deltaTime, audioFeatures = {}, speedMultiplier = 1.0) {
    // a hidden tab gets no frames: carry on from where the camera was instead of jumping
    deltaTime = Math.min(deltaTime, MAX_STEP);
    this.time += deltaTime;

    // If speed is 0, don't drift at all
    if (speedMultiplier <= 0) {
      this.audioSpeed = 0;
      return;
    }

    const rms = audioFeatures.rms || 0;
    const centroid = audioFeatures.centroid || 0;
    const flux = audioFeatures.flux || 0;

    // Speed based on RMS (loud = fast, silence = slow hover)
    const targetSpeed = (this.baseSpeed + rms * (this.maxSpeed - this.baseSpeed)) * speedMultiplier;
    this.audioSpeed = this.audioSpeed * 0.9 + targetSpeed * 0.1;

    // Zoom based on centroid (bright = zoom in, dark = zoom out)
    this.targetZoom = 0.5 + centroid * 1.5; // Range: 0.5 to 2.0
    this.zoom = this.zoom * this.zoomSmoothing + this.targetZoom * (1 - this.zoomSmoothing);

    // Get noise-based direction
    const noiseDir = this.getNoiseDirection(this.time);

    // Flux perturbs the direction (transients nudge the path)
    const fluxPerturbX = (Math.random() - 0.5) * flux * 2;
    const fluxPerturbY = (Math.random() - 0.5) * flux * 2;

    // Target velocity
    const targetVelX = (noiseDir.x + fluxPerturbX) * this.audioSpeed;
    const targetVelY = (noiseDir.y + fluxPerturbY) * this.audioSpeed;

    // Smooth velocity changes
    this.velocity.x = this.velocity.x * this.directionSmoothing + targetVelX * (1 - this.directionSmoothing);
    this.velocity.y = this.velocity.y * this.directionSmoothing + targetVelY * (1 - this.directionSmoothing);

    // Update position
    this.position.x += this.velocity.x * deltaTime * 60; // Normalize to ~60fps
    this.position.y += this.velocity.y * deltaTime * 60;
  }

  /**
   * Get current camera uniforms for the shader
   */
  getUniforms() {
    return {
      cameraPos: [this.position.x, this.position.y],
      zoom: this.zoom,
    };
  }

  /**
   * Reset camera to origin
   */
  reset() {
    this.position = { x: 0, y: 0 };
    this.velocity = { x: 0, y: 0 };
    this.zoom = 1.0;
    this.targetZoom = 1.0;
    this.time = 0;
  }

  /**
   * Jump to a specific position (for manual control)
   */
  setPosition(x, y) {
    this.position.x = x;
    this.position.y = y;
  }

  /**
   * Nudge position (for onset-triggered jumps)
   */
  nudge(amount = 0.5) {
    const angle = Math.random() * Math.PI * 2;
    this.velocity.x += Math.cos(angle) * amount;
    this.velocity.y += Math.sin(angle) * amount;
  }
}
