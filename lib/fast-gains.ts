// Auto's feedback gains, chosen for the modules to settle within a target time.
//
// The fitted motor, V = kS·sgn(v) + kV·v + kA·a, is simulated as the robot runs it: the closed loop's output holds for
// the measurement delay, as a simulation stepped that often or a sensor updated that often holds it, the setpoint takes
// effect a robot loop after it is sent, and the battery limits the voltage. Gains are searched for the gentlest ones
// that settle within the target, judged as the live graph judges settling, that still settle if the motor is slower to
// accelerate and the measurement arrives a whole delay later too, as a velocity filter's would.
//
// In a simulation stepped every robot loop, a motor that reaches its speed within a step looks the same whatever its
// kA, so the fitted kA can come out far too large, and gains chosen for it put D on a velocity a whole step old: the
// output then flips each step and the module oscillates. In simulation the gains must also settle a motor that reaches
// its speed within FAST_MOTOR_SECONDS.

import type { Feedforward } from "@/lib/sysid"

/** The settling time Auto aims for, in seconds. */
export const TARGET_SETTLE_SECONDS = 0.2

/** How far past the setpoint the response may go, as a share of the step. */
const MAX_OVERSHOOT = 0.05

/** As the live graph judges settling: within 2% of the step, and never a band tighter than the sensors' noise. */
const SETTLED_FRACTION = 0.02

/** The battery's voltage, which limits what the closed loop can apply. */
const MAX_VOLTS = 12

/** How long each response is simulated, in seconds: long enough to see it settle or not. */
const HORIZON = 1

/** A setpoint sent from the page takes effect on the robot's next loop. */
const ROBOT_LOOP = 0.02

/** In simulation, the gains must also settle a motor this quick to reach its speed: kA / kV, in seconds. */
const FAST_MOTOR_SECONDS = 0.002

export type FastGainsMode = "azimuth" | "drive"

export interface FastGains {
  p: number
  d: number
  /** The settling time the simulation predicts for the test step, in seconds. */
  settle: number
  /** Whether that is within the target. */
  meetsTarget: boolean
  /** The step the settling time is for, in rotations or rotations per second. */
  step: number
}

interface Plant {
  ks: number
  kv: number
  ka: number
  /** How long the closed loop's output holds, in seconds. */
  hold: number
  /** How late each measurement arrives on top of that, in seconds. */
  delay: number
}

/**
 * Simulate a step from rest and return how long it took to settle, or Infinity if it didn't within the horizon or went
 * too far past the setpoint.
 */
function settleTime(mode: FastGainsMode, plant: Plant, p: number, d: number, step: number, minimumBand: number): number {
  const { ks, kv, ka, hold, delay } = plant
  const dt = Math.min(hold / 4, 0.00025)
  const steps = Math.ceil(HORIZON / dt)
  const delaySteps = Math.max(0, Math.round(delay / dt))
  const controlEvery = Math.max(1, Math.round(hold / dt))
  const band = Math.max(SETTLED_FRACTION * Math.abs(step), minimumBand)
  // Position, in rotations, and velocity, in rotations per second.
  let x = 0
  let v = 0
  const history: { x: number; v: number }[] = []
  let u = 0
  let lastOutside = 0
  let peak = 0
  for (let i = 0; i < steps; i++) {
    history.push({ x, v })
    if (i % controlEvery === 0) {
      const seen = history[Math.max(0, history.length - 1 - delaySteps)]
      if (mode === "azimuth") {
        // A position step: no velocity setpoint, so no feedforward beyond static friction's direction.
        const error = step - seen.x
        u = p * error - d * seen.v + (Math.abs(error) > band ? ks * Math.sign(error) : 0)
      } else {
        // A velocity step: the feedforward sends what the setpoint needs, the feedback corrects the rest.
        u = ks * Math.sign(step) + kv * step + p * (step - seen.v)
      }
      u = Math.max(-MAX_VOLTS, Math.min(MAX_VOLTS, u))
    }
    // kA·a = V − kS·sgn(v) − kV·v, with static friction holding the motor still until the voltage overcomes it.
    let a: number
    if (Math.abs(v) < 1e-9 && Math.abs(u) <= ks) a = 0
    else a = (u - ks * Math.sign(v === 0 ? u : v) - kv * v) / ka
    v += a * dt
    x += v * dt
    const measured = mode === "azimuth" ? x : v
    // Timed from when the setpoint was sent, a robot loop before it takes effect.
    const t = (i + 1) * dt + ROBOT_LOOP
    if (Math.abs(measured - step) > band) lastOutside = t
    peak = Math.max(peak, Math.sign(step) * measured)
    if (!Number.isFinite(measured) || Math.abs(measured) > 100 * Math.abs(step)) return Infinity
  }
  if (peak - Math.abs(step) > MAX_OVERSHOOT * Math.abs(step) + band) return Infinity
  // Still outside the band near the end: it didn't settle.
  return lastOutside > HORIZON - 0.1 ? Infinity : lastOutside
}

/**
 * The gentlest gains that settle the test step within the target, timed from when the setpoint is sent, holding up if
 * the motor is 50% slower to accelerate and each measurement arrives a whole delay later. When none do, the fastest
 * that hold up.
 *
 * @param step The test step: 15 degrees of azimuth, in rotations, or a drive speed, in rotations per second.
 * @param minimumBand The smallest settling band, in the same units as the step.
 * @param simulation Whether the robot is a simulation, whose kA the fit can't be sure of: the gains must also settle a
 * motor that reaches its speed within FAST_MOTOR_SECONDS.
 */
export function fastGains(
  mode: FastGainsMode,
  ff: Feedforward,
  period: number,
  delay: number,
  step: number,
  minimumBand: number,
  simulation = false,
): FastGains | null {
  const ks = Math.max(0, ff.ks)
  const kv = ff.kv
  // A motor with no measurable kA is modeled as one that reaches its speed within a robot loop.
  const ka = Math.max(ff.ka, kv * 0.002)
  if (!(kv > 0) || !(period > 0)) return null
  const nominal: Plant = { ks, kv, ka, hold: Math.max(period, delay), delay: 0 }
  const harder: Plant = { ...nominal, ka: ka * 1.5, delay: Math.max(delay, period) }
  const faster: Plant = { ...nominal, ka: kv * FAST_MOTOR_SECONDS }

  const candidates: { p: number; d: number }[] = []
  if (mode === "azimuth") {
    // The closed loop kA·x'' + (kV + kD)·x' + kP·x = kP·target: pick its natural frequency and damping.
    for (let wn = 3; wn <= 400; wn *= 1.08) {
      for (const zeta of [0.7, 0.8, 0.9, 1, 1.1, 1.25]) {
        const p = wn * wn * ka
        const d = Math.max(0, 2 * zeta * wn * ka - kv)
        candidates.push({ p, d })
      }
    }
  } else {
    // The velocity loop's time constant is kA / (kV + kP).
    for (let p = kv * 0.01; p <= kv * 400; p *= 1.08) candidates.push({ p, d: 0 })
  }

  let gentlest: FastGains | null = null
  let fastest: FastGains | null = null
  for (const { p, d } of candidates) {
    const settle = settleTime(mode, nominal, p, d, step, minimumBand)
    if (!Number.isFinite(settle)) continue
    const harderSettle = settleTime(mode, harder, p, d, step, minimumBand)
    if (!Number.isFinite(harderSettle)) continue
    if (simulation && !Number.isFinite(settleTime(mode, faster, p, d, step, minimumBand))) continue
    const result = { p, d, settle, step, meetsTarget: false }
    if (settle <= TARGET_SETTLE_SECONDS && harderSettle <= TARGET_SETTLE_SECONDS * 1.25) {
      // Candidates rise in aggressiveness, so the first that meets the target is the gentlest.
      if (!gentlest) gentlest = { ...result, meetsTarget: true }
    }
    if (!fastest || settle < fastest.settle) fastest = result
  }
  return gentlest ?? fastest
}
