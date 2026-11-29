/**
 * Audio Pipeline for ILLUDE
 * Web Audio API-based feature extraction for audio-reactive visuals
 */

export class AudioPipeline {
  constructor() {
    this.context = null;
    this.analyser = null;
    this.source = null;
    this.stream = null;

    // Analysis buffers
    this.fftSize = 2048;
    this.frequencyData = null;
    this.timeData = null;

    // Extracted features (normalized 0-1)
    this.features = {
      rms: 0,           // Root mean square amplitude
      bass: 0,          // Sub-bass + bass energy (20-250 Hz)
      mid: 0,           // Mid frequencies (250-2000 Hz)
      high: 0,          // High frequencies (2000-20000 Hz)
      centroid: 0,      // Spectral centroid (brightness)
      flux: 0,          // Spectral flux (onset detection)
    };

    // Previous frame data for flux calculation
    this.prevFrequencyData = null;

    // Smoothing parameters (envelope follower)
    this.smoothing = {
      attack: 0.8,   // Fast attack
      release: 0.95, // Slow release
    };

    // Feature targets (before smoothing)
    this.targets = { ...this.features };

    this.isRunning = false;
    this.starting = false;
  }

  /**
   * Initialize audio context and request microphone access
   */
  async start() {
    if (this.isRunning) return true;
    // a second click while the browser is still asking for the microphone
    if (this.starting) return false;
    this.starting = true;

    try {
      // Create audio context
      this.context = new (window.AudioContext || window.webkitAudioContext)();

      // Request microphone access
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        }
      });

      // Create source from microphone
      this.source = this.context.createMediaStreamSource(this.stream);

      // Create analyser node
      this.analyser = this.context.createAnalyser();
      this.analyser.fftSize = this.fftSize;
      this.analyser.smoothingTimeConstant = 0.3;

      // Connect source -> analyser (no output to speakers)
      this.source.connect(this.analyser);

      // Initialize buffers
      this.frequencyData = new Float32Array(this.analyser.frequencyBinCount);
      this.timeData = new Float32Array(this.analyser.fftSize);
      this.prevFrequencyData = new Float32Array(this.analyser.frequencyBinCount);

      this.isRunning = true;
      return true;
    } catch (err) {
      console.error('Audio initialization failed:', err);
      // the microphone was refused: close the context opened for it instead of leaking one
      // per attempt
      this.stop();
      return false;
    } finally {
      this.starting = false;
    }
  }

  /**
   * Stop audio pipeline and release resources
   */
  stop() {
    if (this.stream) {
      this.stream.getTracks().forEach(track => track.stop());
      this.stream = null;
    }
    if (this.context) {
      this.context.close();
      this.context = null;
    }
    this.source = null;
    this.analyser = null;
    this.isRunning = false;

    // nothing is listening any more, so nothing should look like it is
    for (const key of Object.keys(this.features)) {
      this.features[key] = 0;
      this.targets[key] = 0;
    }
  }

  /**
   * Extract features from current audio frame
   * Call this once per animation frame
   */
  analyze() {
    if (!this.isRunning || !this.analyser) return this.features;

    // Get frequency and time domain data
    this.analyser.getFloatFrequencyData(this.frequencyData);
    this.analyser.getFloatTimeDomainData(this.timeData);

    // Calculate RMS from time domain
    this.targets.rms = this.calculateRMS();

    // Calculate band energies from frequency domain
    const bands = this.calculateBandEnergies();
    this.targets.bass = bands.bass;
    this.targets.mid = bands.mid;
    this.targets.high = bands.high;

    // Calculate spectral centroid
    this.targets.centroid = this.calculateCentroid();

    // Calculate spectral flux (onset detection)
    this.targets.flux = this.calculateFlux();

    // Store current frequency data for next frame's flux calculation
    this.prevFrequencyData.set(this.frequencyData);

    // Apply envelope follower smoothing
    this.applySmoothing();

    return this.features;
  }

  /**
   * Calculate RMS (root mean square) amplitude
   */
  calculateRMS() {
    let sum = 0;
    for (let i = 0; i < this.timeData.length; i++) {
      sum += this.timeData[i] * this.timeData[i];
    }
    const rms = Math.sqrt(sum / this.timeData.length);
    // Normalize (typical speech/music RMS is 0.1-0.3)
    return Math.min(1, rms * 3);
  }

  /**
   * Calculate energy in frequency bands
   */
  calculateBandEnergies() {
    const nyquist = this.context.sampleRate / 2;
    const binWidth = nyquist / this.frequencyData.length;

    // Define band boundaries in Hz
    const bands = {
      bass: { min: 20, max: 250, sum: 0, count: 0 },
      mid: { min: 250, max: 2000, sum: 0, count: 0 },
      high: { min: 2000, max: 20000, sum: 0, count: 0 },
    };

    // Sum energy in each band
    for (let i = 0; i < this.frequencyData.length; i++) {
      const freq = i * binWidth;
      // Convert from dB to linear amplitude
      const amplitude = Math.pow(10, this.frequencyData[i] / 20);

      for (const band of Object.values(bands)) {
        if (freq >= band.min && freq < band.max) {
          band.sum += amplitude;
          band.count++;
        }
      }
    }

    // Normalize each band (with sqrt curve for better low-end response)
    const rawBass = Math.min(1, (bands.bass.sum / bands.bass.count) * 10);
    const rawMid = Math.min(1, (bands.mid.sum / bands.mid.count) * 15);
    const rawHigh = Math.min(1, (bands.high.sum / bands.high.count) * 20);

    return {
      bass: Math.sqrt(rawBass),   // sqrt curve: boosts low values
      mid: Math.sqrt(rawMid),
      high: rawHigh,
    };
  }

  /**
   * Calculate spectral centroid (center of mass of spectrum)
   * Higher values = brighter sound
   */
  calculateCentroid() {
    const nyquist = this.context.sampleRate / 2;
    let weightedSum = 0;
    let totalWeight = 0;

    for (let i = 0; i < this.frequencyData.length; i++) {
      const amplitude = Math.pow(10, this.frequencyData[i] / 20);
      const freq = (i / this.frequencyData.length) * nyquist;
      weightedSum += freq * amplitude;
      totalWeight += amplitude;
    }

    if (totalWeight === 0) return 0;

    const centroid = weightedSum / totalWeight;
    // Normalize to 0-1 (assuming centroid typically falls in 100-5000 Hz range)
    return Math.min(1, Math.max(0, (centroid - 100) / 4900));
  }

  /**
   * Calculate spectral flux (rate of change in spectrum)
   * Useful for onset/transient detection
   */
  calculateFlux() {
    if (!this.prevFrequencyData) return 0;

    let flux = 0;
    for (let i = 0; i < this.frequencyData.length; i++) {
      const diff = this.frequencyData[i] - this.prevFrequencyData[i];
      // Only count increases (onsets)
      if (diff > 0) {
        flux += diff;
      }
    }

    // Normalize
    return Math.min(1, flux / 500);
  }

  /**
   * Apply envelope follower smoothing to features
   */
  applySmoothing() {
    for (const key of Object.keys(this.features)) {
      const target = this.targets[key];
      const current = this.features[key];

      // Use fast attack when rising, slow release when falling
      const smoothing = target > current ? this.smoothing.attack : this.smoothing.release;
      this.features[key] = current + (1 - smoothing) * (target - current);
    }
  }
}
