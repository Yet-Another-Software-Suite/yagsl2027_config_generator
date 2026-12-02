/**
 * How long each module takes to settle after the setpoint changes: from the change until the module comes within
 * the band around the new setpoint and stays there.
 */

/** The share of the step a module must come within, as settling time is usually measured. */
export const SETTLED_FRACTION = 0.02

/** How long a module must stay within the band to count as settled, in seconds. */
export const SETTLED_HOLD_SECONDS = 0.2

export interface SettlingResult {
  /** The setpoint before and after the change. */
  from: number
  to: number
  /** How close to the setpoint counts as settled. */
  band: number
  /** Seconds each module took to settle, or null if it hasn't yet. */
  modules: Record<string, number | null>
  /** How far each module was from the setpoint when last measured. */
  errors: Record<string, number | null>
  /** Every module settled. */
  done: boolean
  /** The setpoint changed again before every module settled, this many seconds after the step. */
  interruptedAfter: number | null
}

interface Step {
  from: number
  to: number
  at: number
  band: number
  /** When each module last came within the band, or null while outside it. */
  enteredAt: Map<string, number | null>
  settled: Map<string, number>
  errors: Map<string, number>
}

/**
 * Tracks the settling of every module, fed the setpoint and each module's measurement with the time it arrived.
 *
 * @param error How far a measurement is from the setpoint, in the setpoint's units.
 * @param minimumBand The smallest band, so a small step isn't held to a band tighter than the sensor's noise.
 */
export class SettlingTracker {
  private setpoint: number | null = null
  private step: Step | null = null
  private last: SettlingResult | null = null

  constructor(
    private readonly modules: string[],
    private readonly error: (measured: number, setpoint: number) => number,
    private readonly minimumBand: number,
  ) {}

  /** A setpoint reading at time t, in seconds. A change starts timing a new step. */
  setpointAt(value: number, t: number) {
    const previous = this.setpoint
    this.setpoint = value
    if (previous === null || Math.abs(value - previous) < 1e-9) return
    if (this.step) this.last = this.result(this.step, t)
    const band = Math.max(SETTLED_FRACTION * Math.abs(value - previous), this.minimumBand)
    this.step = {
      from: previous,
      to: value,
      at: t,
      band,
      enteredAt: new Map(this.modules.map((m) => [m, null])),
      settled: new Map(),
      errors: new Map(),
    }
  }

  /** A module's measurement at time t, in seconds. */
  measurementAt(module: string, value: number, t: number) {
    const step = this.step
    // A measurement taken before the step, arriving after it, says nothing about the step.
    if (!step || !step.enteredAt.has(module) || t < step.at) return
    const error = this.error(value, step.to)
    step.errors.set(module, error)
    if (step.settled.has(module)) return
    if (Math.abs(error) > step.band) {
      step.enteredAt.set(module, null)
      return
    }
    const entered = step.enteredAt.get(module) ?? t
    step.enteredAt.set(module, entered)
    if (t - entered >= SETTLED_HOLD_SECONDS) step.settled.set(module, Math.max(0, entered - step.at))
  }

  /** The step being timed, or the last one when nothing is being timed. */
  current(): SettlingResult | null {
    return this.step ? this.result(this.step, null) : this.last
  }

  /** The step before the one being timed. */
  previous(): SettlingResult | null {
    return this.last
  }

  private result(step: Step, interruptedAt: number | null): SettlingResult {
    const modules: Record<string, number | null> = {}
    const errors: Record<string, number | null> = {}
    for (const m of this.modules) {
      modules[m] = step.settled.get(m) ?? null
      errors[m] = step.errors.get(m) ?? null
    }
    const done = this.modules.every((m) => step.settled.has(m))
    return {
      from: step.from,
      to: step.to,
      band: step.band,
      modules,
      errors,
      done,
      interruptedAfter: !done && interruptedAt !== null ? interruptedAt - step.at : null,
    }
  }
}
