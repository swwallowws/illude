# ILLUDE — Parametric Optical Illusion Visualizer
## Design Document

---

## Project Overview

A **perceptual synthesizer** — a browser-based WebGL tool that generates parametric optical illusions, designed primarily as a visual instrument for live musical improv, but fully usable standalone.

Illusions are not decorations. They respond to sound the way a synthesizer responds to CV. The goal is to create a direct, felt relationship between sonic and visual perception.

---

## Core Mental Model

Think of this as a **modular synthesizer for visual perception**:

- Illusions are **oscillators / voices**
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
- During a jam: rhythm locked to audio, but manual control over active illusion and color palette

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
│       ├── radial-distortable.glsl  # distortable variant
│       ├── moire.glsl       # Shader 2: Moiré Interference Field
│       ├── moire-distortable.glsl   # distortable variant
│       ├── rxndiff.glsl     # Shader 3: Reaction-Diffusion (simulation)
│       ├── rxndiff-display.glsl     # display shader for rxndiff
│       ├── distortion.glsl  # Shader 4: Geometric Distortion Field
│       ├── distortion-field.glsl    # displacement output variant
│       ├── electric.glsl    # Shader 5: Electric Field
│       └── electric-field.glsl      # displacement output variant
├── DESIGN.md                # this file
└── README.md
```

---

## Shader Library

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
// per frame, for each pixel:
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

**Key temporal character**: the pattern has *memory* — a musical phrase leaves a visual trace that slowly dissolves. A sustained chord builds a structure; silence lets it decay. Very different from the other two shaders.

**Musical feel**: texture, ambience, long-form evolution, drone

---

### Shader 4 — Geometric Distortion Field

**Perceptual mechanism**: Zöllner/Hering class — straight lines appear bent due to surrounding angular context

**Core math**:
```glsl
// displace UV by a vector field before sampling the base grid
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
// Sum field contributions from all charges (inverse-square law)
vec2 E = vec2(0.0);
float potential = 0.0;
for (int i = 0; i < numCharges; i++) {
    vec2 r = uv - chargePos[i];
    float dist = length(r);
    float strength = chargeStrength[i] / (dist * dist + epsilon);
    E += chargeSign[i] * normalize(r) * strength;
    potential += chargeSign[i] * strength;
}
// Visualize as intensity/glow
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

**Visualization style**: Intensity/glow — field magnitude rendered as luminance with color gradient. No explicit field lines, just the energy density.

**Dual output for mixing**:
- RG channels: field vector (normalized direction)
- B channel: field magnitude (for modulation)
- A channel: 1.0

**Musical feel**: energy, tension, build-ups, bass drops

---

## Shader Mixing Architecture

The mixing system enables combining multiple shaders for richer, more unpredictable visuals. Designed as a modular system with three mixing modes.

### Mixing Modes

**1. Layer Mode** (blend)
- Each active shader renders to its own framebuffer
- Compositor blends them with standard blend modes
- Predictable, clean results

```
Shader A → Texture A ─┐
                      ├→ Compositor → Screen
Shader B → Texture B ─┘
```

Blend modes: `add`, `multiply`, `screen`, `overlay`, `alpha`

**2. Distort Mode** (chain)
- One shader's output warps another shader's UV coordinates
- Creates unpredictable, unique interactions
- Order matters: distorter runs first

```
Field Shader → Displacement Map ─┐
                                 ├→ Pattern Shader (distorted UV) → Screen
Base UV ─────────────────────────┘
```

Example: Electric field bends the moiré pattern's interference lines

**3. Modulate Mode** (parameter injection)
- One shader's scalar output modulates another's parameters
- Subtle, organic interactions
- The modulator's B channel becomes a parameter multiplier

```
Modulator Shader → Scalar Field ─┐
                                 ├→ Target Shader (modulated params) → Screen
Base Parameters ─────────────────┘
```

Example: Reaction-diffusion concentration affects distortion amount

### Shader Output Convention

All shaders output to RGBA with standardized channel meanings:

| Channel | Content | Used By |
|---------|---------|---------|
| R | Displacement X / Color R | Distort mode |
| G | Displacement Y / Color G | Distort mode |
| B | Scalar field value | Modulate mode |
| A | Final luminance / alpha | Layer mode |

Shaders that don't produce displacement output their color in RGB and 1.0 in A.

### Implementation Phases

**Phase 1** ✅ COMPLETE: Layer mode
- Render active shaders to framebuffer textures
- Compositor blends up to 4 layers with blend modes (add, multiply, screen, overlay)
- Per-layer opacity control
- Click layer row to edit its parameters
- Parameter modes (audio/manual) and sensitivity preserved per layer

**Phase 2** ✅ COMPLETE: Distort mode
- Field shaders output displacement vectors (RG = direction, B = magnitude)
- Distortable shaders sample displacement texture to warp UVs
- Source shaders: Electric Field, Geometric Distortion
- Target shaders: Radial, Moiré
- UI: source/target dropdowns, strength slider, tabs to edit source or target params
- Parameter modes preserved independently for source and target

**Phase 3** (not started): Modulate mode
- Scalar field sampling in parameter update loop
- Per-parameter modulation source selection
- UI: parameter → modulator mapping

### Known Limitations

- **Reaction-Diffusion in mixing modes**: Currently only works in single shader mode due to its ping-pong framebuffer simulation approach. Layer and Distort modes use simple single-pass rendering.
- **Mode exclusivity**: Layer mode and Distort mode are mutually exclusive — enabling one disables the other.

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
            - Onset detection (flux between frames)
            - (optional) BPM tracking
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

- **Shader mixing** — ✅ Phases 1 & 2 implemented (see Shader Mixing Architecture section)
  - ✅ Phase 1: Layer mode (blend active shaders with compositor)
  - ✅ Phase 2: Distort mode (one shader warps another's UVs)
  - Phase 3: Modulate mode (shader output → parameter)
- **Preset save/load** — snapshot full parameter state as JSON
- **MIDI learn** — click any parameter, move a CC, it maps
- **OSC input** — receive from Ableton via a bridge (Max4Live or TouchOSC)
- **Recording** — capture canvas frames to WebM for later use
- **Visual node graph** — future UI for wiring shaders together (builds on mixing architecture)

---

## Performance Mapping Guide

### Standalone Mode

When performing without audio input, all parameters are controlled manually via:
- **Sliders** in the browser UI
- **MIDI CC** (once MIDI mapping is implemented)
- **OSC** from external controllers

Toggle individual parameters between Manual (M) and Audio (A) mode using the buttons next to each slider. Use "ALL M" / "ALL A" to batch toggle.

### Audio-Reactive Mode

Parameters are driven by extracted audio features:

| Audio Feature | Character | Good For |
|---------------|-----------|----------|
| **RMS** | Overall loudness envelope | Phase velocity, contrast, intensity |
| **Bass** (20-250 Hz) | Low-end energy | Spiral tightness, slow movements |
| **Centroid** | Spectral brightness | Ring density, texture complexity |
| **Flux** | Transient detection | Triggers, distortion pulses |

### Ableton Live / Push 3 Integration

**Current approach**: Route audio from Ableton to ILLUDE via system audio (Loopback, BlackHole, or similar virtual audio cable). ILLUDE listens on mic/line input.

**Planned integrations**:

1. **MIDI from Push 3** — Map Push encoders/pads to ILLUDE parameters via Web MIDI API
   - Encoders → continuous parameters (k, spiralTightness, contrast)
   - Pads → shader selection, preset triggers
   - Velocity → transient intensity

2. **OSC from Max for Live** — Direct parameter control with sub-frame precision
   - M4L device extracts audio features in Ableton
   - Sends OSC to ILLUDE (via WebSocket bridge)
   - Advantage: synced to Ableton's timeline, not mic latency

3. **Link protocol** — Sync phase/tempo to Ableton Link for rhythmic lock

### Recommended Mappings for Live Performance

| Musical Context | Shader | Key Mappings |
|-----------------|--------|--------------|
| **Lead melody** | Radial | centroid → ring density, RMS → phase speed |
| **Bassline** | Radial | bass → spiral, RMS → contrast |
| **Chords/pads** | Moiré | intervals → theta diff, stereo → phi phases |
| **Textures** | Reaction-Diffusion | RMS → feed rate, centroid → kill rate |
| **Drums/perc** | Distortion | flux → amplitude, onset → trigger |

### Tips

- Start with "ALL A" for pure audio-reactive, then switch specific params to M for direct control
- Keep one hand on Push for shader switching, let audio drive the rest
- For recording/streaming: capture browser window via OBS, output to second screen

---

## References & Prior Art

- Eagleman, D. — *Incognito* (perceptual inference)
- Westheimer, G. — spatial frequency and the visual cortex
- Gray-Scott model — Pearson (1993), parameter atlas by Robert Munafo
- Shadertoy community — fragment shader techniques
- Lumen (app) — closest existing tool in spirit
- Casey Reas — Processing, generative visual systems

---

*Last updated: March 2026*
*Context: conversation with Claude (claude.ai) — session exported to this document*
