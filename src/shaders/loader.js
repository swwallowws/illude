/**
 * Shader Loader
 * Fetches GLSL files and combines them with config metadata
 */

import { SHADER_CONFIG, SHADER_ORDER } from './config.js';

const SHADER_BASE_PATH = 'src/shaders/';

/**
 * Load a single GLSL file
 */
async function loadGLSL(filename) {
  const response = await fetch(SHADER_BASE_PATH + filename);
  if (!response.ok) {
    throw new Error(`Failed to load shader: ${filename}`);
  }
  return response.text();
}

/**
 * Load all shaders and return combined config with source code
 */
export async function loadShaders() {
  const shaders = {};

  for (const id of SHADER_ORDER) {
    const config = SHADER_CONFIG[id];
    if (!config) continue;

    try {
      // Load main shader source
      const source = await loadGLSL(config.file);

      // Load display shader if needed (for framebuffer-based shaders)
      let displaySource = null;
      if (config.displayFile) {
        displaySource = await loadGLSL(config.displayFile);
      }

      shaders[id] = {
        ...config,
        source,
        displaySource,
      };
    } catch (error) {
      console.error(`Failed to load shader "${id}":`, error);
    }
  }

  return shaders;
}

/**
 * Load the compositor shader for layer mixing
 */
export async function loadCompositor() {
  return loadGLSL('compositor.glsl');
}

/**
 * Get shader order for UI
 */
export function getShaderOrder() {
  return SHADER_ORDER;
}
