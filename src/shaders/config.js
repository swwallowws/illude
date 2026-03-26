/**
 * Shader Configuration
 * Metadata for all shaders: parameters, audio mappings, special flags
 */

export const SHADER_CONFIG = {
  radial: {
    name: 'Radial Sine Grating',
    file: 'radial.glsl',
    distortableFile: 'radial-distortable.glsl', // Version that accepts displacement
    params: [
      { name: 'k', label: 'Ring Density', min: 1, max: 30, value: 15, audioSource: 'centroid' },
      { name: 'spiralTightness', label: 'Spiral Arms', min: 2, max: 12, value: 6, audioSource: 'bass' },
      { name: 'contrast', label: 'Illusion Mix', min: 0, max: 1, value: 0.5, audioSource: 'rms' },
    ],
    hasPhase: true,
    canBeDistorted: true,
  },

  moire: {
    name: 'Moiré Interference',
    file: 'moire.glsl',
    distortableFile: 'moire-distortable.glsl', // Version that accepts displacement
    params: [
      { name: 'k', label: 'Grating Frequency', min: 5, max: 50, value: 25, audioSource: 'high' },
      { name: 'theta1', label: 'Angle 1', min: 0, max: 3.14159, value: 0.5, audioSource: 'bass' },
      { name: 'theta2', label: 'Angle 2', min: 0, max: 3.14159, value: 1.2, audioSource: 'mid' },
      { name: 'phi1', label: 'Phase 1', min: -3, max: 3, value: 0, audioSource: null },
      { name: 'phi2', label: 'Phase 2', min: -3, max: 3, value: 0, audioSource: null },
      { name: 'sharpness', label: 'Sharpness', min: 0, max: 1, value: 0.5, audioSource: 'flux' },
    ],
    hasPhase: false,
    canBeDistorted: true,
  },

  rxndiff: {
    name: 'Reaction-Diffusion',
    file: 'rxndiff.glsl',
    displayFile: 'rxndiff-display.glsl',
    params: [
      { name: 'feed', label: 'Feed Rate', min: 0.01, max: 0.08, value: 0.037, audioSource: 'rms' },
      { name: 'kill', label: 'Kill Rate', min: 0.04, max: 0.07, value: 0.06, audioSource: 'centroid' },
      { name: 'diffuseA', label: 'Diffuse A', min: 0.5, max: 1.0, value: 0.9, audioSource: null },
      { name: 'diffuseB', label: 'Diffuse B', min: 0.1, max: 0.6, value: 0.4, audioSource: 'bass' },
      { name: 'dt', label: 'Speed', min: 0.5, max: 1.5, value: 1.0, audioSource: null },
    ],
    hasPhase: false,
    needsFramebuffer: true,
  },

  distortion: {
    name: 'Geometric Distortion',
    file: 'distortion.glsl',
    fieldFile: 'distortion-field.glsl', // Field output version for distort mode
    params: [
      { name: 'gridFreq', label: 'Grid Density', min: 2, max: 20, value: 8, audioSource: 'bass' },
      { name: 'distortAmt', label: 'Distortion', min: 0, max: 0.2, value: 0.05, audioSource: 'rms' },
      { name: 'distortFreq', label: 'Wave Freq', min: 1, max: 10, value: 3, audioSource: 'mid' },
      { name: 'lineWidth', label: 'Line Width', min: 0.01, max: 0.15, value: 0.05, audioSource: null },
    ],
    hasPhase: true,
    canDistort: true, // Can be used as a distortion source
  },

  electric: {
    name: 'Electric Field',
    file: 'electric.glsl',
    fieldFile: 'electric-field.glsl', // Field output version for distort mode
    params: [
      { name: 'numCharges', label: 'Charges', min: 1, max: 8, value: 4, audioSource: null },
      { name: 'chargeStrength', label: 'Strength', min: 0.1, max: 2.0, value: 0.8, audioSource: 'bass' },
      { name: 'chargeSpread', label: 'Spread', min: 0.1, max: 1.0, value: 0.5, audioSource: 'centroid' },
      { name: 'fieldDecay', label: 'Decay', min: 0.5, max: 3.0, value: 1.5, audioSource: null },
      { name: 'glowIntensity', label: 'Glow', min: 0.5, max: 3.0, value: 1.5, audioSource: 'rms' },
      { name: 'motionSpeed', label: 'Motion', min: 0, max: 2.0, value: 0.5, audioSource: 'mid' },
    ],
    hasPhase: false,
    canDistort: true, // Can be used as a distortion source
  },

  world: {
    name: 'World Engine',
    file: 'world.glsl',
    params: [
      { name: 'scale', label: 'Scale', min: -3.0, max: -1.0, value: -2.0, audioSource: 'bass' },
      { name: 'foldLimit', label: 'Fold', min: 0.5, max: 2.0, value: 1.0, audioSource: null },
      { name: 'minRadius', label: 'Radius', min: 0.1, max: 1.0, value: 0.5, audioSource: 'centroid' },
      { name: 'iterations', label: 'Iterations', min: 4, max: 15, value: 10, audioSource: null },
      { name: 'colorCycle', label: 'Color Cycle', min: 0, max: 2, value: 0.5, audioSource: 'flux' },
      { name: 'detail', label: 'Detail', min: 0.5, max: 2.0, value: 1.0, audioSource: null },
      { name: 'speed', label: 'Speed', min: 0, max: 2.0, value: 0.0, audioSource: 'rms' },
      { name: 'rotationSpeed', label: 'Rotation', min: 0, max: 1.0, value: 0.2, audioSource: null },
    ],
    hasPhase: false,
    isWorld: true,
  },
};

// Order for UI display
export const SHADER_ORDER = ['radial', 'moire', 'rxndiff', 'distortion', 'electric', 'world'];

// Shaders that can act as distortion sources
export const DISTORT_SOURCES = ['electric', 'distortion'];
