"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { CircleAlert, RotateCcw } from "lucide-react"
import { Button } from "@/components/ui/button"
import { MODULE_KEYS, MODULE_NAMES } from "@/lib/config-state"
import { GAIN_KEYS, swerveTopics, useLive, useRobotState } from "@/components/live/live-context"

const CHECK_MS = 250
/** A connection gone this long is the robot code restarting, rather than a dropped packet. */
const RESTART_AFTER_MS = 1000
/** How long the robot's values get to all arrive after connecting. */
const ARRIVE_MS = 1500

interface Difference {
  topic: string
  label: string
  tuned: number
  robot: number
}

/** Everything tuned live that a restart puts back to what was deployed. Setpoints and modes are left out: nothing moves. */
function tunedTopics(driveName: string): { topic: string; label: string }[] {
  const t = swerveTopics(driveName)
  return [
    ...MODULE_KEYS.map((m) => ({ topic: `/Tuning/${driveName}/modules/${m}/absoluteEncoderOffset`, label: `${MODULE_NAMES[m]} offset` })),
    ...(["azimuth", "drive"] as const).flatMap((mode) => GAIN_KEYS.map((key) => ({ topic: t[mode].gain(key), label: `${mode} ${key}` }))),
  ]
}

const same = (a: number, b: number) => Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(a), Math.abs(b))

/**
 * Remembers the offsets and gains the robot is using, and after its code restarts, finds the ones that aren't what they
 * were. What's remembered stays put until it's reapplied or let go. It isn't kept through a refresh of the page, which
 * starts from what the robot has.
 */
function useTunedValues() {
  const live = useLive()
  const { nt, driveName } = live
  const [differences, setDifferences] = useState<Difference[]>([])
  const tuned = useRef<Record<string, number>>({})
  const letGo = useRef(false)

  useEffect(() => {
    const topics = tunedTopics(driveName)
    const read = () => {
      const values: Record<string, number> = {}
      for (const { topic } of topics) {
        const v = nt.get<number>(topic)
        if (typeof v === "number") values[topic] = v
      }
      return values
    }
    let phase: "checking" | "watching" | "different" = "watching"
    let goneSince: number | null = null
    let arrivingSince: number | null = null
    let robot = nt.getHost()
    tuned.current = {}
    /** What the robot had when the difference was found, to tell a value changed since. */
    let found: Record<string, number> = {}
    let shown = ""
    const show = (list: Difference[]) => {
      const key = JSON.stringify(list)
      if (key !== shown) setDifferences(list)
      shown = key
    }
    const check = () => {
      const now = performance.now()
      if (nt.getStatus() !== "connected") {
        goneSince ??= now
        show([])
        return
      }
      if (goneSince !== null) {
        if (now - goneSince >= RESTART_AFTER_MS) {
          phase = "checking"
          arrivingSince = null
        }
        goneSince = null
      }
      // Another robot's values are never offered.
      if (nt.getHost() !== robot) {
        tuned.current = {}
        robot = nt.getHost()
      }
      const values = read()
      if (phase === "checking") {
        // The robot program connects before it has made the swerve drive.
        if (Object.keys(values).length === 0) return
        arrivingSince ??= now
        if (now - arrivingSince < ARRIVE_MS) return
        found = values
        phase = "different"
      }
      if (phase === "different") {
        for (const [topic, v] of Object.entries(values)) {
          if (letGo.current || (found[topic] !== undefined && v !== found[topic])) tuned.current = { ...tuned.current, [topic]: v }
        }
        letGo.current = false
        const list = topics.flatMap(({ topic, label }) => {
          const before = tuned.current[topic]
          const v = values[topic]
          return before !== undefined && v !== undefined && !same(before, v) ? [{ topic, label, tuned: before, robot: v }] : []
        })
        show(list)
        if (list.length) return
        phase = "watching"
      }
      tuned.current = { ...tuned.current, ...values }
    }
    const id = setInterval(check, CHECK_MS)
    return () => {
      clearInterval(id)
      setDifferences([])
    }
  }, [nt, driveName])

  const reapply = useCallback(() => {
    for (const d of differences) nt.set(d.topic, d.tuned)
  }, [differences, nt])
  const keepRobots = useCallback(() => {
    letGo.current = true
  }, [])
  return { differences, reapply, keepRobots }
}

const shorten = (n: number) => String(Number(n.toPrecision(6)))

/** After the robot code restarts, offers to put back the offsets and gains tuned from this page. */
export function ReapplyTuned() {
  const { differences, reapply, keepRobots } = useTunedValues()
  const enabled = useRobotState()?.enabled === true
  if (differences.length === 0) return null
  return (
    <div role="alert" className="no-print space-y-3 rounded-md border border-amber-600/40 bg-amber-500/10 p-3">
      <div className="space-y-1">
        <p className="flex items-center gap-2 text-sm font-medium text-amber-700 dark:text-amber-400">
          <CircleAlert className="h-4 w-4 shrink-0" /> The robot isn&apos;t using the values you tuned
        </p>
        <p className="text-sm text-muted-foreground">Its code restarted or was deployed again, which puts back what was deployed.</p>
      </div>
      <ul className="grid gap-x-6 gap-y-1 text-xs sm:grid-cols-2">
        {differences.map((d) => (
          <li key={d.topic} className="flex justify-between gap-3">
            <span className="text-muted-foreground">{d.label}</span>
            <span className="font-mono tabular-nums">
              <span className="text-muted-foreground">{shorten(d.robot)} to </span>
              {shorten(d.tuned)}
            </span>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" disabled={enabled} onClick={reapply}>
          <RotateCcw className="h-4 w-4" />
          Reapply my values
        </Button>
        <Button size="sm" variant="ghost" onClick={keepRobots}>
          Keep the robot&apos;s
        </Button>
        {enabled && <span className="text-xs text-amber-700 dark:text-amber-400">Disable the robot first.</span>}
      </div>
      <p className="text-xs text-muted-foreground">To keep them through a restart, save them to the config and deploy it.</p>
    </div>
  )
}
