/**
 * The samples Auto's SysId fit records, shared with the live graph so it plots exactly what the fit uses while Auto
 * runs: each wheel's speed in rotations per second, and the voltage Auto had sent when it was measured.
 */

export type TraceMode = "azimuth" | "drive"

export interface SysIdTraceSample {
  /** Browser time, in seconds, from performance.now(). */
  t: number
  module: string
  /** Rotations per second, as the fit uses it. */
  velocity: number
  /** Volts Auto had applied when the speed was measured. */
  voltage: number
}

/** Long enough to fill the graph's window. */
const KEEP_SECONDS = 12

const traces: Record<TraceMode, { running: boolean; samples: SysIdTraceSample[] }> = {
  azimuth: { running: false, samples: [] },
  drive: { running: false, samples: [] },
}
const listeners = new Set<() => void>()
let version = 0

const changed = () => {
  version++
  for (const listener of listeners) listener()
}

export const sysIdTrace = {
  subscribe(listener: () => void) {
    listeners.add(listener)
    return () => void listeners.delete(listener)
  },
  getVersion: () => version,
  isRunning: (mode: TraceMode) => traces[mode].running,
  samples: (mode: TraceMode) => traces[mode].samples,
  start(mode: TraceMode) {
    traces[mode] = { running: true, samples: [] }
    changed()
  },
  push(mode: TraceMode, sample: SysIdTraceSample) {
    const samples = traces[mode].samples
    samples.push(sample)
    while (samples.length && samples[0].t < sample.t - KEEP_SECONDS) samples.shift()
  },
  stop(mode: TraceMode) {
    traces[mode].running = false
    changed()
  },
}
