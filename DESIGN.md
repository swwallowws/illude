# ILLUDE — Perceptual Synthesizer & Procedural World Engine
## Design Document

---

## Project Overview

Two interlocking ideas that share a codebase and a philosophy:

**1. Perceptual Synthesizer** — A browser-based WebGL tool generating parametric optical illusions as a visual instrument for live musical improv. Illusions are not decorations — they respond to sound the way a synthesizer responds to CV.

**2. Procedural World Engine** — A drifting, audio-reactive dream space. The POV moves continuously through a self-similar procedural world; places emerge and dissolve (endless flower cliffs, sheep fields, geometric vistas); the world has no discrete scenes, only a continuous parameter space experienced locally. Inspired by David OReilly's *Everything* and ayahuasca visuals — specifically recursive self-similarity and geometric patterning.

These are not separate modes. The illusion shaders and the world engine share the same WebGL pipeline, the same audio feature system, and the same parameter architecture. The illusion shaders are the *local texture* of the world; the world engine is the *space* those textures inhabit.

---

## Core Mental Model

Think of this as a **modular synthesizer for visual perception**:

- Illusions / world regions are **oscillators / voices**
- Audio features (RMS, FFT bands, onset, centroid) are **CV signals**
- Parameters are the **patch matrix**
- The visual output is the "sound"

This mental model should guide all design decisions — naming conventions, UI layout, parameter ranges, everything.

---

## Architecture

### Three Modes

**Standalone mode**
- All parameters controlled manually via sliders/knobs
- MIDI-mappable (each parameter addressable by CC)
- Intended for use without audio input — perform the visuals directly

**Audio-reactive mode**
- Web Audio API analyzes mic or line input
- Extracts features every frame: RMS, FFT band energies, spectral centroid, onset detection
- Audio features become parameter drivers
- Sliders become **range limiters** (set min/max, audio fills the value)

**Hybrid mode** (default performance mode)
- Some parameters audio-driven, others manual
- Per-parameter toggle: `manual | audio-driven`
- During a jam: rhythm locked to audio, but manual control over active shader / world region and color palette

### Tech Stack

- **WebGL fragment shaders** — per-pixel GPU computation at 60fps, audio data as uniforms
- **Web Audio API** — `AnalyserNode` for FFT + time domain, sampled every animation frame
- **Vanilla JS** — no framework overhead; the render loop is the heartbeat
- **Browser-first** — portable, no install, works with OBS for streaming to a second screen

If the project outgrows the browser, shader logic ports directly to **wgpu** (Rust). The GLSL → WGSL translation is mechanical.

### File Structure (current)

```
illude/
├── index.html
├── src/
│   ├── main.js              # entry point, UI, mode switching, param management
│   ├── renderer.js          # WebGL context, render loop, mixing modes
│   ├── audio.js             # Web Audio API pipeline, feature extraction
│   └── shaders/
│       ├── config.js        # shader metadata, params, audio mappings
│       ├── loader.js        # runtime GLSL loading, shader registration
│       ├── compositor.glsl  # layer blending (up to 4 layers)
│       ├── radial.glsl      # Shader 1: Radial Sine Grating
│       ├── radial-distortable.glsl
│       ├── moire.glsl       # Shader 2: Moiré Interference Field
│       ├── moire-distortable.glsl
│       ├── rxndiff.glsl     # Shader 3: Reaction-Diffusion (simulation)
│       ├── rxndiff-display.glsl
│       ├── distortion.glsl  # Shader 4: Geometric Distortion Field
│       ├── distortion-field.glsl
│       ├── electric.glsl    # Shader 5: Electric Field
│       └── electric-field.glsl
├── DESIGN.md                # this file
└── README.md
```

**Planned additions for world engine:**
```
src/
├── world.js                 # camera path, drift logic, biome/region system
└── shaders/
    ├── world.glsl           # domain-warped noise field, SDF world
    ├── fbm.glsl             # fractional Brownian motion utilities
    └── sdf.glsl             # signed distance field primitives + morphing
```

---

## Shader Library (Illusion Shaders)

### Shader 1 — Radial Sine Grating

**Perceptual mechanism**: motion from static luminance gradients (rotating snakes family)

**Core math**:
```glsl
float radial = sin(k * length(uv) - phase + spiralTightness * atan(uv.y, uv.x));
```

**Parameters**:
| Name | Range | Description |
|------|-------|-------------|
| `k` | 1–30 | Ring density (spatial frequency) |
| `phase` | continuous | Drives perceived rotation |
| `spiralTightness` | 0–2π | 0 = pure rings, 2π = tight spiral |
| `contrast` | 0–1 | Luminance amplitude |

**Audio mappings**:
| Audio feature | Parameter | Character |
|---------------|-----------|-----------|
| RMS amplitude | `phase` velocity | Louder = faster spin |
| Spectral centroid | `k` | Brighter sound = denser rings |
| Bass band energy | `spiralTightness` | Bass opens the spiral |

**Musical feel**: leads, melody lines, sustained notes

---

### Shader 2 — Moiré Interference Field

**Perceptual mechanism**: beating between overlapping gratings; figure/ground from interference; depth from beating frequency

**Core math**:
```glsl
float g1 = sin(k * (uv.x * cos(theta1) + uv.y * sin(theta1)) + phi1);
float g2 = sin(k * (uv.x * cos(theta2) + uv.y * sin(theta2)) + phi2);
float field = g1 * g2;
```

**Parameters**:
| Name | Range | Description |
|------|-------|-------------|
| `k` | 5–50 | Grating frequency |
| `theta1` | 0–π | Angle of first grating |
| `theta2` | 0–π | Angle of second grating |
| `phi1` | continuous | Phase of first grating |
| `phi2` | continuous | Phase of second grating |

**Audio mappings**:
| Audio feature | Parameter | Character |
|---------------|-----------|-----------|
| Frequency ratio of two dominant pitches | `theta` difference | Interval → moiré angle |
| Left channel energy | `phi1` | Stereo field → visual beating |
| Right channel energy | `phi2` | Stereo field → visual beating |
| Mid/high band energy | `k` | Texture density from brightness |

**Note**: the beating/interference metaphor is *the same mathematics* as acoustic beating between two close frequencies. The visual and sonic phenomena are isomorphic.

**Musical feel**: harmony, chords, intervals, two-voice counterpoint

---

### Shader 3 — Reaction-Diffusion (Gray-Scott)

**Perceptual mechanism**: figure/ground ambiguity, depth from texture gradients, motion perception from static organic patterns

**Core math** (ping-pong framebuffer simulation):
```glsl
float laplacianA = weighted_neighbors(A) - A;
float laplacianB = weighted_neighbors(B) - B;
float reaction = A * B * B;
nextA = A + (Da * laplacianA - reaction + f * (1.0 - A)) * dt;
nextB = B + (Db * laplacianB + reaction - (f + k) * B) * dt;
```

**Parameters**:
| Name | Range | Description |
|------|-------|-------------|
| `f` | 0.01–0.1 | Feed rate — how fast A is replenished |
| `k` | 0.04–0.07 | Kill rate — how fast B dies |
| `Da` | 0.8–1.0 | Diffusion rate of chemical A |
| `Db` | 0.2–0.6 | Diffusion rate of chemical B |
| `dt` | 0.5–1.5 | Simulation timestep |

**Pattern atlas** (classic f/k parameter regions):
- `f=0.037, k=0.060` → coral / mitosis
- `f=0.055, k=0.062` → labyrinth / fingerprint
- `f=0.025, k=0.060` → spots / cells
- `f=0.014, k=0.054` → worms

**Audio mappings**:
| Audio feature | Parameter | Character |
|---------------|-----------|-----------|
| RMS amplitude | `f` | Energy feeds the reaction |
| Spectral flatness | `k` | Noisy audio = sparse patterns; tonal = dense |
| Tempo/BPM (if detected) | `dt` | Simulation speed locks to groove |

**Key temporal character**: the pattern has *memory* — a musical phrase leaves a visual trace that slowly dissolves. A sustained chord builds a structure; silence lets it decay.

**Musical feel**: texture, ambience, long-form evolution, drone

---

### Shader 4 — Geometric Distortion Field

**Perceptual mechanism**: Zöllner/Hering class — straight lines appear bent due to surrounding angular context

**Core math**:
```glsl
vec2 distorted_uv = uv + amplitude * vec2(
  sin(freq * uv.y + phase),
  sin(freq * uv.x + phase * 0.7)
);
```

**Audio mappings**: transient onsets send ripples through the distortion field, decaying back to rest. Each note attack = one perturbation.

**Musical feel**: rhythm, percussion, staccato passages

---

### Shader 5 — Electric Field

**Perceptual mechanism**: energy visualization, field intensity as luminance creates sense of invisible forces and potential energy

**Core math**:
```glsl
vec2 E = vec2(0.0);
float potential = 0.0;
for (int i = 0; i < numCharges; i++) {
    vec2 r = uv - chargePos[i];
    float dist = length(r);
    float strength = chargeStrength[i] / (dist * dist + epsilon);
    E += chargeSign[i] * normalize(r) * strength;
    potential += chargeSign[i] * strength;
}
float intensity = length(E);
```

**Parameters**:
| Name | Range | Description |
|------|-------|-------------|
| `numCharges` | 1–8 | Number of active charges (manual only) |
| `chargeStrength` | 0.1–2.0 | Base strength of charges |
| `chargeSpread` | 0.1–1.0 | How far charges spread from center |
| `fieldDecay` | 0.5–3.0 | How quickly field falls off with distance |
| `glowIntensity` | 0.5–2.0 | Brightness multiplier |
| `motionSpeed` | 0–2.0 | How fast charges orbit/move |

**Audio mappings**:
| Audio feature | Parameter | Character |
|---------------|-----------|-----------|
| Bass | `chargeStrength` | Low frequencies = stronger field |
| RMS | `glowIntensity` | Loudness = brighter glow |
| Flux/transients | charge spawn/flip | Hits create new charges or flip polarity |
| Centroid | `chargeSpread` | Brighter sound = charges spread apart |

**Dual output for mixing**:
- RG channels: field vector (normalized direction)
- B channel: field magnitude (for modulation)
- A channel: 1.0

**Musical feel**: energy, tension, build-ups, bass drops

---

## Shader Mixing Architecture

### Mixing Modes

**1. Layer Mode** ✅ COMPLETE
- Each active shader renders to its own framebuffer
- Compositor blends with standard blend modes: `add`, `multiply`, `screen`, `overlay`, `alpha`
- Per-layer opacity control; click layer row to edit its parameters
- Parameter modes (audio/manual) and sensitivity preserved per layer

**2. Distort Mode** ✅ COMPLETE
- One shader's output warps another shader's UV coordinates
- Source shaders: Electric Field, Geometric Distortion
- Target shaders: Radial, Moiré
- UI: source/target dropdowns, strength slider, tabs to edit source or target params
- Parameter modes preserved independently for source and target

**3. Modulate Mode** (not started)
- One shader's scalar output modulates another's parameters
- The modulator's B channel becomes a parameter multiplier
- Example: Reaction-diffusion concentration affects distortion amount

### Shader Output Convention

| Channel | Content | Used By |
|---------|---------|---------|
| R | Displacement X / Color R | Distort mode |
| G | Displacement Y / Color G | Distort mode |
| B | Scalar field value | Modulate mode |
| A | Final luminance / alpha | Layer mode |

### Known Limitations

- **Reaction-Diffusion in mixing modes**: Currently only works in single shader mode due to ping-pong framebuffer simulation. Layer and Distort modes use simple single-pass rendering.
- **Mode exclusivity**: Layer mode and Distort mode are mutually exclusive.

---

## Procedural World Engine (planned)

### Vision

A drifting, continuous dream space. The POV moves slowly through a self-similar procedural world — no discrete scenes, only a continuous parameter space experienced locally. Different coordinates produce different "places": a cliff covered in endless identical flowers, a field of sheep, a geometric canyon. The world is one mathematical object; you are always somewhere inside it.

Inspired by:
- **David OReilly's *Everything*** — every object is a world at its own scale; scale is arbitrary; you can become anything
- **Ayahuasca visuals** — recursive self-similarity and geometric patterning specifically
- **Alan Watts** (narrates *Everything*) — dissolution of the boundary between observer and observed
- **Fractanaut** (prior project by the same author) — audio-reactive Mandelbrot visualizer in Rust/WebAssembly; this is its spatial, inhabitable successor

The optical illusion quality emerges naturally from self-similarity: zooming into a flower that becomes a forest of flowers exploits the same scale-invariance mechanisms that make fractal coastlines feel infinite. The perceptual disorientation is the point, not a side effect.

### Core Technique: Domain Warping

**Iterated domain warping** (Inigo Quilez) is the mathematical heart of the world:

```glsl
// fbm = fractional Brownian motion (layered noise at multiple octaves)
vec2 warp(vec2 p) {
    vec2 q = vec2(fbm(p + vec2(0.0, 0.0)),
                  fbm(p + vec2(5.2, 1.3)));
    vec2 r = vec2(fbm(p + 4.0*q + vec2(1.7, 9.2)),
                  fbm(p + 4.0*q + vec2(8.3, 2.8)));
    return fbm(p + 4.0*r);
}
```

Warping input coordinates with noise before sampling noise again produces organic, flowing, self-similar-at-multiple-scales output. The world is one `warp()` call evaluated at different positions.

### Places as Parameter Regions

"Places" are not discrete scenes — they are regions of the continuous noise field that produce recognizable dominant motifs. Moving between places = moving through parameter space. Three approaches:

**Voronoi + instancing**: Space divided into cells; each cell gets a procedural species (flower, rock, creature silhouette). Species generated from the same noise, so a flower and a sheep are mathematically cousins. Moving between cells = biome transition.

**L-systems / branching**: Recursive branching rules generate genuinely botanical flora. Audio-driveable by perturbing branching angle or iteration depth.

**SDF morphing**: Everything is a signed distance field. A cliff is an SDF. A flower is an SDF. Lerping between them:
```glsl
float morphed = mix(sdf_flower(uv), sdf_sheep(uv), t);
```
This is the natural transition mechanism — one form dissolving into another, holdable at any midpoint.

### The Drift

The camera moves through the world on a smooth noise-driven path — not a random walk, but continuous curves through parameter space. It never returns to exactly the same place.

```js
// world.js, each frame:
cameraPos += noiseVelocity(cameraPos, time) * speed;
```

**Audio → world parameter mappings**:
| Audio feature | World parameter | Character |
|---------------|-----------------|-----------|
| RMS amplitude | drift velocity | Loud = rush forward, silence = hover |
| Spectral centroid | zoom level | Bright sound zooms in, dark pulls back |
| Onset detection | direction perturbation | Each transient nudges the path |
| Spectral flatness | domain warp intensity | Noisy audio = more chaotic warping |
| Harmonic tension (future) | SDF morph progress | Dissonance holds transition open |

### Transitions Between Places

SDF morphing transitions are interesting because they're continuous — you can dwell at the halfway point where flowers are becoming sheep. Proposed musical mapping: **harmonic tension → morph progress**. The more harmonically tense the music, the further the transition has progressed. Resolution completes the morph.

If SDF morphing proves too complex to implement early, smooth domain-warp drift (just moving through the noise field) is already visually rich and requires no SDF infrastructure. Start simple.

### Relationship to Illusion Shaders

The two systems are **complementary layers**:

- **World engine** = the space, the drift, the topology of places
- **Illusion shaders** = the local texture/material of surfaces within the world

In practice: the world engine renders a base field (domain-warped noise defining geography), and illusion shaders are applied as surface materials to regions of that field. The moiré shader is the texture of a flower petal. Reaction-diffusion is a field of grass. Electric field shader is the sky. The existing mixing architecture (layer + distort modes) is the compositional foundation for this.

### Implementation Phases

**Phase W1** — Basic domain-warped noise with drifting camera
- `fbm.glsl`: fractional Brownian motion utilities
- `world.glsl`: domain warp, camera uniforms
- `world.js`: smooth noise-driven camera path, audio → velocity

**Phase W2** — Voronoi biome system
- Each cell gets a biome ID seeded from cell position
- Biome ID selects which illusion shader textures the surface
- Soft SDF-based cell boundaries for smooth transitions

**Phase W3** — SDF species library
- Flower, tree, cliff-face, creature silhouette as SDFs
- Instancing within cells (the "endless flowers" effect)
- SDF morphing between species on transition

**Phase W4** — Audio-driven morphing
- Harmonic tension estimator from FFT data
- Tension → morph parameter
- Dissonance holds world in transition; resolution completes it

---

## Audio Feature Extraction

```
Web Audio Pipeline:
  MediaStream (mic/line)
    → AudioContext
      → AnalyserNode (fftSize: 2048)
        → per-frame extraction:
            - RMS from time domain data
            - FFT band energies: sub-bass, bass, mid, high-mid, high
            - Spectral centroid
            - Spectral flatness (noisiness vs. tonality)
            - Onset detection (flux between frames)
            - (optional) BPM tracking
            - (future) harmonic tension estimator
```

All features normalized to `[0, 1]` before reaching the parameter system. Smoothing applied per-feature (fast attack, slow release — like an envelope follower).

---

## Parameter System

Every parameter object:
```js
{
  name: 'k',
  value: 10,          // current value
  min: 1,
  max: 30,
  mode: 'manual',     // 'manual' | 'audio'
  audioSource: null,  // which audio feature drives it
  rangeMin: 1,        // audio range floor (set by slider in audio mode)
  rangeMax: 30,       // audio range ceiling
  smoothing: 0.15,    // lerp factor per frame
}
```

In audio mode: `value = lerp(value, rangeMin + audioFeature * (rangeMax - rangeMin), smoothing)`

---

## UI Layout (sketch)

```
┌─────────────────────────────────────────────────────┐
│  ILLUDE                           [MODE: HYBRID ▾]  │
├──────────────┬──────────────────────────────────────┤
│              │                                      │
│  SHADERS     │                                      │
│  ○ radial    │                                      │
│  ● moire     │         CANVAS (WebGL)               │
│  ○ rxndiff   │                                      │
│  ○ world     │                                      │
│              │                                      │
│  BLEND       │                                      │
│  [knob]      │                                      │
│              │                                      │
├──────────────┤                                      │
│  PARAMETERS  │                                      │
│              │                                      │
│  k      ──●─ │                                      │
│         [A]  │                                      │
│  theta1 ●─── │                                      │
│         [M]  │                                      │
│  phi1   ──●─ │                                      │
│         [A]  │                                      │
│              │                                      │
│  AUDIO IN    │                                      │
│  [▓▓▓░░░░░]  │                                      │
└──────────────┴──────────────────────────────────────┘
  [M] = manual   [A] = audio-driven
```

---

## Stretch Goals

- **Shader mixing**
  - ✅ Phase 1: Layer mode
  - ✅ Phase 2: Distort mode
  - Phase 3: Modulate mode (shader output → parameter)
- **World engine** — see Procedural World Engine section above (Phases W1–W4)
- **Preset save/load** — snapshot full parameter state as JSON
- **MIDI learn** — click any parameter, move a CC, it maps
- **OSC input** — receive from Ableton via a bridge (Max4Live or TouchOSC)
- **Recording** — capture canvas frames to WebM for later use
- **Visual node graph** — future UI for wiring shaders + world layers together

---

## Performance Mapping Guide

### Standalone Mode

All parameters controlled manually via sliders in the browser UI, or MIDI CC / OSC once those are implemented. Toggle individual parameters between Manual (M) and Audio (A) mode. Use "ALL M" / "ALL A" to batch toggle.

### Audio-Reactive Mode

| Audio Feature | Character | Good For |
|---------------|-----------|----------|
| **RMS** | Overall loudness envelope | Phase velocity, contrast, drift speed |
| **Bass** (20–250 Hz) | Low-end energy | Spiral tightness, slow movements |
| **Centroid** | Spectral brightness | Ring density, texture complexity, zoom level |
| **Flux** | Transient detection | Triggers, distortion pulses, direction changes |
| **Flatness** | Noise vs. tonality | Domain warp intensity, pattern sparsity |

### Ableton Live / Push 3 Integration

**Current approach**: Route audio from Ableton to ILLUDE via system audio (Loopback, BlackHole, or similar virtual audio cable).

**Planned**:
1. **MIDI from Push 3** — encoders → continuous params; pads → shader/biome selection
2. **OSC from Max for Live** — M4L extracts audio features, sends OSC via WebSocket bridge; advantage: synced to Ableton timeline, not mic latency
3. **Link protocol** — sync phase/tempo to Ableton Link

### Recommended Mappings for Live Performance

| Musical Context | Shader / Mode | Key Mappings |
|-----------------|---------------|--------------|
| **Lead melody** | Radial | centroid → ring density, RMS → phase speed |
| **Bassline** | Radial | bass → spiral, RMS → contrast |
| **Chords/pads** | Moiré | intervals → theta diff, stereo → phi phases |
| **Textures** | Reaction-Diffusion | RMS → feed rate, flatness → kill rate |
| **Drums/perc** | Distortion | flux → amplitude, onset → trigger |
| **Ambient drift** | World Engine | RMS → velocity, centroid → zoom, flatness → warp |
| **Transitions** | World + SDF morph | harmonic tension → morph progress |

### Tips

- Start with "ALL A" for pure audio-reactive, then switch specific params to M for direct control
- Keep one hand on Push for shader/world switching, let audio drive the rest
- For recording/streaming: capture browser window via OBS, output to second screen
- World engine works best as a background layer under illusion shaders (Layer mode)

---

## References & Prior Art

- Eagleman, D. — *Incognito* (perceptual inference)
- Westheimer, G. — spatial frequency and the visual cortex
- Gray-Scott model — Pearson (1993), parameter atlas by Robert Munafo
- Quilez, I. — domain warping, SDF techniques (shadertoy.com/user/iq)
- OReilly, D. — *Everything* (2017); scale-invariant world traversal
- Watts, A. — narration in *Everything*; dissolution of observer/observed boundary
- Shadertoy community — fragment shader techniques
- Lumen (app) — closest existing tool in spirit for audio-reactive visuals
- Casey Reas — Processing, generative visual systems
- Fractanaut — prior audio-reactive Mandelbrot visualizer (Rust/WebAssembly) by the same author

---

*Last updated: March 2026*
*Context: conversation with Claude (claude.ai) — illusion visualizer + procedural world engine design session*
