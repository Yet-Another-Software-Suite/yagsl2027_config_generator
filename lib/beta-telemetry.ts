// Reading a SwerveDrive's telemetry for Guided Setup's checks: the structs it publishes, and how far a reading has moved
// since a check started.

import { useEffect, useRef, useState } from "react"
import type { LiveNT } from "./live-nt"

/** A WPILib Rotation2d struct (`double value`, radians), as an angle in radians. */
export function decodeRotation2d(value: unknown): number | null {
  if (!(value instanceof Uint8Array) || value.length < 8) return null
  return new DataView(value.buffer, value.byteOffset, value.byteLength).getFloat64(0, true)
}

export interface ModuleState {
  /** Meters per second. */
  velocity: number
  /** Radians, counterclockwise positive, 0 pointing forward. */
  angle: number
}

/** A SwerveModuleVelocity[] struct array (`double velocity; Rotation2d angle`, 16 bytes each). */
export function decodeModuleStates(value: unknown): ModuleState[] | null {
  if (!(value instanceof Uint8Array) || value.length % 16 !== 0) return null
  const view = new DataView(value.buffer, value.byteOffset, value.byteLength)
  const states: ModuleState[] = []
  for (let offset = 0; offset < value.length; offset += 16) {
    states.push({ velocity: view.getFloat64(offset, true), angle: view.getFloat64(offset + 8, true) })
  }
  return states
}

/** An angle in degrees, between -180 and 180. */
export function wrapDegrees(degrees: number): number {
  return ((((degrees + 180) % 360) + 360) % 360) - 180
}

export interface TravelSpec {
  topic: string
  /** The reading as a number, or null when it isn't one. Numbers are used as they are by default. */
  read?: (value: unknown) => number | null
  /** The reading wraps around at this range, such as 360 for an angle in degrees from 0 to 360. */
  wrap?: number
  /** Multiplies the distance moved, to change its unit. */
  scale?: number
}

const asNumber = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : null)

/**
 * How far each topic has moved since the check started (or `resetKey` changed): the sum of every change, so a reading
 * that wraps around keeps counting. Undefined until the topic has sent two readings. The robot sends a value only
 * when it changes, so a topic that never moves stays undefined.
 */
export function useTravel(nt: LiveNT, specs: TravelSpec[], resetKey: string | number): (number | undefined)[] {
  const [, setFrame] = useState(0)
  const totals = useRef<(number | undefined)[]>([])
  const specsKey = specs.map((s) => s.topic).join("|")

  useEffect(() => {
    totals.current = specs.map(() => undefined)
    const last: (number | null)[] = specs.map((spec) => (spec.read ?? asNumber)(nt.get(spec.topic)))
    let scheduled = false
    const stop = nt.onSample((topic, _time, value) => {
      const index = specs.findIndex((spec) => spec.topic === topic)
      if (index < 0) return
      const spec = specs[index]
      const reading = (spec.read ?? asNumber)(value)
      if (reading === null) return
      const before = last[index]
      last[index] = reading
      if (before === null) return
      let change = reading - before
      if (spec.wrap) {
        if (change > spec.wrap / 2) change -= spec.wrap
        else if (change < -spec.wrap / 2) change += spec.wrap
      }
      totals.current[index] = (totals.current[index] ?? 0) + change * (spec.scale ?? 1)
      if (!scheduled) {
        scheduled = true
        requestAnimationFrame(() => {
          scheduled = false
          setFrame((f) => f + 1)
        })
      }
    })
    setFrame((f) => f + 1)
    return stop
    // specsKey stands for specs
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nt, specsKey, resetKey])

  return totals.current
}
