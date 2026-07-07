/**
 * Behavior-map physics — the spring simulation behind concept 07, extracted as a
 * PURE step function so it can be tested deterministically (mirroring the
 * mockup's `__map7._tick` / `_isAsleep` hooks) and reused by the canvas chart.
 *
 * The model: each run is a body that springs toward its (real, projected) anchor
 * position; each model has a hub (a draggable handle) that the bodies are
 * coupled to. Hubs are STATIC handles (v7) — they never bounce on their own, only
 * move while dragged, then spring home. Separation between bodies is a velocity
 * force (not a position snap) so springs + repulsion reach a genuine damped
 * equilibrium, and the sim SLEEPS once settled and untouched.
 *
 * All constants are ported verbatim from the verified v7 mockup.
 */

// Canvas bounds used only to keep nudged hub homes on-screen; defaults match the
// mockup so the layout is identical.
const CW = 860
const CH = 540
const HUBGAP = 16
const HUB_R = 30

// Spring / damping constants (v7).
const HUB_SPRING = 0.035
const HUB_DAMP = 0.86
const BODY_SPRING = 0.045
const BODY_DAMP = 0.86
const COUPLING = 0.9
const SNAP = 0.01 // below this speed, freeze the axis to zero
const LOWSPEED = 0.6 // extra damping kicks in below this combined speed
const LOWSPEED_DAMP = 0.9
const POINTER_R = 70
const POINTER_F = 1.6
const HUB_SEP_GAP = 10
const BODY_SEP_D2 = 100 // (10px)^2 separation radius
const BODY_SEP_F = 0.08
const SLEEP_MAXV = 0.25
const SLEEP_CALM = 40

export interface Body {
  model: string
  /** Anchor (home) position — the run's true projected coordinates. */
  ax: number
  ay: number
  x: number
  y: number
  vx: number
  vy: number
}

export interface Hub {
  key: string
  /** Home position (nudged apart for legibility). */
  hx: number
  hy: number
  x: number
  y: number
  vx: number
  vy: number
  r: number
}

export interface MapState {
  bodies: Body[]
  hubs: Hub[]
  calm: number
  sleeping: boolean
}

export interface StepInput {
  pointer: { x: number; y: number; active: boolean }
  /** Key of the hub being dragged, or null. A dragged hub tracks the pointer. */
  dragHubKey: string | null
  panning: boolean
  viewScale: number
}

/**
 * Build the initial simulation state from anchored bodies and hub homes. Hub
 * homes are nudged apart (so the labels stay readable and grabbable) and clamped
 * on-screen; every body/hub starts at rest at its anchor/home.
 */
export function makeMapState(
  bodies: { model: string; ax: number; ay: number }[],
  hubSeeds: { key: string; hx: number; hy: number }[],
): MapState {
  const hubs: Hub[] = hubSeeds.map((h) => ({
    key: h.key,
    hx: h.hx,
    hy: h.hy,
    x: h.hx,
    y: h.hy,
    vx: 0,
    vy: 0,
    r: HUB_R,
  }))

  // Nudge hub HOMES apart — hubs are handles, not data marks. Deterministic
  // tie-break (cos/sin of the index pair) avoids divide-by-zero on coincidence.
  for (let it = 0; it < 80; it++) {
    for (let i = 0; i < hubs.length; i++) {
      for (let j = i + 1; j < hubs.length; j++) {
        const a = hubs[i]
        const b = hubs[j]
        const minD = a.r + b.r + HUBGAP
        let dx = b.hx - a.hx
        let dy = b.hy - a.hy
        let d = Math.hypot(dx, dy)
        if (d < 0.5) {
          dx = Math.cos(i + j)
          dy = Math.sin(i + j)
          d = 1
        }
        if (d < minD) {
          const push = (minD - d) / d / 2
          a.hx -= dx * push
          a.hy -= dy * push
          b.hx += dx * push
          b.hy += dy * push
        }
      }
    }
  }
  for (const h of hubs) {
    h.hx = Math.min(CW - h.r - 8, Math.max(h.r + 8, h.hx))
    h.hy = Math.min(CH - h.r - 26, Math.max(h.r + 8, h.hy))
    h.x = h.hx
    h.y = h.hy
  }

  return {
    bodies: bodies.map((b) => ({ model: b.model, ax: b.ax, ay: b.ay, x: b.ax, y: b.ay, vx: 0, vy: 0 })),
    hubs,
    calm: 0,
    sleeping: false,
  }
}

/** The largest single-axis velocity across all bodies and hubs. */
export function maxVelocity(state: MapState): number {
  let m = 0
  for (const b of state.bodies) m = Math.max(m, Math.abs(b.vx), Math.abs(b.vy))
  for (const h of state.hubs) m = Math.max(m, Math.abs(h.vx), Math.abs(h.vy))
  return m
}

/**
 * Advance the simulation one frame. Mutates and returns `state` (the sim is a
 * value that evolves; callers loop it). A dragged hub tracks the pointer; other
 * hubs spring home. Bodies spring to their anchor plus the hub's offset (scaled
 * by the coupling), get pushed away from the pointer, and separate from each
 * other as a velocity force. When nothing is moving and nothing is being touched
 * for {@link SLEEP_CALM} frames, `sleeping` flips true.
 */
export function stepMap(state: MapState, input: StepInput): MapState {
  const { pointer, dragHubKey, panning, viewScale } = input
  const hubByKey = new Map(state.hubs.map((h) => [h.key, h]))

  // Hubs: dragged one tracks the pointer; the rest spring home (and freeze).
  for (const h of state.hubs) {
    if (h.key === dragHubKey) {
      h.x = pointer.x
      h.y = pointer.y
      h.vx = 0
      h.vy = 0
    } else {
      h.vx = (h.vx + (h.hx - h.x) * HUB_SPRING) * HUB_DAMP
      h.vy = (h.vy + (h.hy - h.y) * HUB_SPRING) * HUB_DAMP
      if (Math.abs(h.vx) < SNAP) h.vx = 0
      if (Math.abs(h.vy) < SNAP) h.vy = 0
      h.x += h.vx
      h.y += h.vy
    }
  }

  // Bodies: spring to anchor + coupled hub offset; pointer repulsion.
  for (const b of state.bodies) {
    const h = hubByKey.get(b.model)!
    const tx = b.ax + (h.x - h.hx) * COUPLING
    const ty = b.ay + (h.y - h.hy) * COUPLING
    b.vx = (b.vx + (tx - b.x) * BODY_SPRING) * BODY_DAMP
    b.vy = (b.vy + (ty - b.y) * BODY_SPRING) * BODY_DAMP
    if (Math.abs(b.vx) + Math.abs(b.vy) < LOWSPEED) {
      b.vx *= LOWSPEED_DAMP
      b.vy *= LOWSPEED_DAMP
    }
    if (Math.abs(b.vx) < SNAP) b.vx = 0
    if (Math.abs(b.vy) < SNAP) b.vy = 0
    if (pointer.active && dragHubKey === null && !panning) {
      const rr = POINTER_R / viewScale
      const dx = b.x - pointer.x
      const dy = b.y - pointer.y
      const d2 = dx * dx + dy * dy
      if (d2 < rr * rr && d2 > 0.01) {
        const d = Math.sqrt(d2)
        const f = ((rr - d) / rr) * POINTER_F
        b.vx += (dx / d) * f
        b.vy += (dy / d) * f
      }
    }
    b.x += b.vx
    b.y += b.vy
  }

  // Hubs shoulder each other aside (a dragged hub shoves the others). Position
  // snap here is fine: hubs are handles, not settling data.
  for (let i = 0; i < state.hubs.length; i++) {
    for (let j = i + 1; j < state.hubs.length; j++) {
      const a = state.hubs[i]
      const b = state.hubs[j]
      const minD = a.r + b.r + HUB_SEP_GAP
      let dx = b.x - a.x
      let dy = b.y - a.y
      let d = Math.hypot(dx, dy)
      if (d < 0.5) {
        dx = 1
        dy = 0.3
        d = 1
      }
      if (d < minD) {
        const push = (minD - d) / d
        if (a.key !== dragHubKey) {
          a.x -= dx * push * (b.key === dragHubKey ? 1 : 0.5)
          a.y -= dy * push * (b.key === dragHubKey ? 1 : 0.5)
        }
        if (b.key !== dragHubKey) {
          b.x += dx * push * (a.key === dragHubKey ? 1 : 0.5)
          b.y += dy * push * (a.key === dragHubKey ? 1 : 0.5)
        }
      }
    }
  }

  // Body separation as a FORCE (v7) — lets the field reach a damped equilibrium.
  for (let i = 0; i < state.bodies.length; i++) {
    for (let k = i + 1; k < state.bodies.length; k++) {
      const a = state.bodies[i]
      const c = state.bodies[k]
      const dx = c.x - a.x
      const dy = c.y - a.y
      const d2 = dx * dx + dy * dy
      if (d2 < BODY_SEP_D2 && d2 > 0.01) {
        const d = Math.sqrt(d2)
        const f = ((10 - d) / d) * BODY_SEP_F
        a.vx -= dx * f
        a.vy -= dy * f
        c.vx += dx * f
        c.vy += dy * f
      }
    }
  }

  // Sleep bookkeeping: freeze once imperceptibly slow and untouched.
  const busy = pointer.active || dragHubKey !== null || panning || maxVelocity(state) > SLEEP_MAXV
  state.calm = busy ? 0 : state.calm + 1
  state.sleeping = state.calm > SLEEP_CALM
  return state
}
