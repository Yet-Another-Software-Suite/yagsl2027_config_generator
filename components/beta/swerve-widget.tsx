"use client"

// A top-down view of the swerve drive for Guided Setup: each module at its location, its wheel turned to the angle the
// robot reports, an arrow for the wheel's speed, and a color for how its check is going.

import { createContext, useContext, useEffect, useMemo, useState } from "react"
import { cn } from "@/lib/utils"
import type { ConfigData } from "@/lib/types"
import { MODULE_KEYS, type ModuleName } from "@/lib/config-state"
import { decodeModuleStates, decodeRotation2d, type ModuleState } from "@/lib/beta-telemetry"
import { swerveTopics, useLive, useNtValue } from "@/components/live/live-context"

export type ModuleStatus = "idle" | "active" | "pass" | "skip" | "fail"

const STATUS_CLASS: Record<ModuleStatus, string> = {
  idle: "text-muted-foreground",
  active: "text-primary",
  pass: "text-green-600 dark:text-green-400",
  skip: "text-amber-600 dark:text-amber-400",
  fail: "text-destructive",
}

const SHORT_NAMES: Record<ModuleName, string> = { frontleft: "FL", frontright: "FR", backleft: "BL", backright: "BR" }

/** Each module's stator currents, in amps. */
export type ModuleCurrents = Partial<Record<ModuleName, { drive: number; azimuth: number }>>

const CURRENT_KINDS = [
  { kind: "drive", label: "D" },
  { kind: "azimuth", label: "A" },
] as const

/** Whether a module's current stands out from the others': well away from the middle of them, in amps and in proportion. */
function standsOut(amps: number, all: number[]): boolean {
  if (all.length < 3) return false
  const sorted = [...all].sort((a, b) => a - b)
  const middle = (sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.ceil((sorted.length - 1) / 2)]) / 2
  return Math.abs(amps - middle) > Math.max(4, middle * 0.6)
}

/** A module's drive and azimuth stator currents as two small bars, each on the same scale as the other modules'. */
function CurrentBars({ name, currents, x, y }: { name: ModuleName; currents: ModuleCurrents; x: number; y: number }) {
  const own = currents[name]
  if (!own) return null
  const height = 26
  return (
    <g transform={`translate(${x} ${y})`} role="img" aria-label={`${SHORT_NAMES[name]} stator current: drive ${own.drive.toFixed(0)} A, azimuth ${own.azimuth.toFixed(0)} A`}>
      {CURRENT_KINDS.map(({ kind, label }, i) => {
        const all = Object.values(currents).map((c) => c[kind])
        const top = Math.max(10, ...all)
        const amps = own[kind]
        const odd = standsOut(amps, all)
        const filled = (amps / top) * height
        const at = i === 0 ? -7 : 7
        return (
          <g key={kind} transform={`translate(${at} 0)`} data-current={`${name}-${kind}`} data-odd={odd || undefined}>
            <rect x={-4} y={-height / 2} width={8} height={height} rx={1} className="fill-muted-foreground/15" />
            <rect x={-4} y={height / 2 - filled} width={8} height={filled} rx={1} className={odd ? "fill-amber-500" : "fill-muted-foreground"} />
            <text y={-height / 2 - 3} textAnchor="middle" fontSize={6} className={cn("font-mono", odd ? "fill-amber-600 font-bold dark:fill-amber-400" : "fill-foreground")}>
              {amps.toFixed(0)}
            </text>
            <text y={height / 2 + 8} textAnchor="middle" fontSize={6} className="fill-muted-foreground font-mono">
              {label}
            </text>
          </g>
        )
      })}
    </g>
  )
}

/** The modules in the order the robot publishes their states: the order swervedrive.json lists them. */
export function moduleOrder(config: ConfigData): ModuleName[] {
  const listed = config.swervedrive.modules.map((file) => file.replace(/\.json$/, "")) as ModuleName[]
  return listed.filter((name) => MODULE_KEYS.includes(name))
}

/** What can be picked in the widget: a module, the frame (physical properties) or the center (the swerve drive). */
export type WidgetSelection = ModuleName | "physical" | "swerve"

export function SwerveWidget({
  config,
  current,
  desired,
  status = {},
  currents,
  robotAngle = 0,
  className,
  onSelect,
  selected,
}: {
  config: ConfigData
  /** Draws each module's stator currents beside it. */
  currents?: ModuleCurrents
  current?: ModuleState[] | null
  desired?: ModuleState[] | null
  status?: Partial<Record<ModuleName, ModuleStatus>>
  /** Turns the whole robot, in radians, counterclockwise positive. */
  robotAngle?: number
  className?: string
  /** Makes the modules, the frame and the center buttons. */
  onSelect?: (selection: WidgetSelection) => void
  selected?: WidgetSelection | null
}) {
  const onModuleClick = onSelect
  const order = moduleOrder(config)
  // Until a location is entered (a blank config), a module is drawn in its own corner.
  const locationOf = (name: ModuleName) => {
    const { front, left } = config.modules[name].location
    return Number.isFinite(front) && Number.isFinite(left)
      ? { front, left }
      : { front: name.startsWith("front") ? 10 : -10, left: name.endsWith("left") ? 10 : -10 }
  }
  // Inches to drawing units: the farthest module sits 62 units from the center.
  const reach = Math.max(1, ...order.map((name) => Math.max(Math.abs(locationOf(name).front), Math.abs(locationOf(name).left))))
  const scale = 62 / reach
  const speeds = [...(current ?? []), ...(desired ?? [])].map((s) => Math.abs(s.velocity))
  // The spin test's 0.1 m/s draws a full arrow, and a still wheel's noise next to nothing.
  const maxSpeed = Math.max(0.1, ...speeds)
  const frame = 62 + 24

  return (
    <svg
      viewBox="-120 -120 240 240"
      className={cn("h-auto w-full max-w-sm lg:max-w-none", className)}
      role="img"
      aria-label="Top-down view of the swerve drive. The front of the robot points up."
    >
      <g transform={`rotate(${(-robotAngle * 180) / Math.PI})`}>
        <rect
          x={-frame}
          y={-frame}
          width={frame * 2}
          height={frame * 2}
          rx={10}
          className={cn("fill-muted/40", selected === "physical" ? "stroke-primary" : "stroke-border", onSelect && "cursor-pointer")}
          strokeWidth={2}
          data-part="frame"
          role={onSelect ? "button" : undefined}
          aria-label={onSelect ? "Physical properties" : undefined}
          onClick={onSelect ? () => onSelect("physical") : undefined}
        />
        {/* The center: the swerve drive itself. */}
        {onSelect && (
          <g
            data-part="center"
            role="button"
            aria-label="Swerve drive"
            className="cursor-pointer outline-none"
            onClick={() => onSelect("swerve")}
          >
            <circle r={16} className={selected === "swerve" ? "fill-primary/15 stroke-primary" : "fill-background/60 stroke-border"} strokeWidth={1.5} />
            <path d="M 0 -9 L 0 9 M -9 0 L 9 0" className="stroke-muted-foreground" strokeWidth={1.5} strokeLinecap="round" />
          </g>
        )}
        {/* The front of the robot. */}
        <path d={`M -14 ${-frame + 14} L 0 ${-frame + 2} L 14 ${-frame + 14} Z`} className="fill-primary" />
        <text y={-frame + 28} textAnchor="middle" className="fill-muted-foreground font-mono" fontSize={9}>
          FRONT
        </text>
        {order.map((name, index) => {
          const { front, left } = locationOf(name)
          const x = -left * scale
          const y = -front * scale
          const state = current?.[index]
          const want = desired?.[index]
          const degrees = state ? (-state.angle * 180) / Math.PI : 0
          const length = state ? (state.velocity / maxSpeed) * 34 : 0
          return (
            <g
              key={name}
              transform={`translate(${x} ${y})`}
              className={cn(STATUS_CLASS[status[name] ?? "idle"], onModuleClick && "cursor-pointer outline-none")}
              data-module={name}
              role={onModuleClick ? "button" : undefined}
              tabIndex={onModuleClick ? 0 : undefined}
              aria-label={onModuleClick ? `The ${name} module` : undefined}
              onClick={onModuleClick ? () => onModuleClick(name) : undefined}
              onKeyDown={onModuleClick ? (e) => (e.key === "Enter" || e.key === " ") && onModuleClick(name) : undefined}
            >
              {/* A bigger target to click, and a ring around the picked module. */}
              {onModuleClick && (
                <circle
                  r={24}
                  className={selected === name ? "fill-primary/10 stroke-primary" : "fill-transparent stroke-transparent"}
                  strokeWidth={1.5}
                  strokeDasharray="4 3"
                />
              )}
              {want && (
                <g transform={`rotate(${(-want.angle * 180) / Math.PI})`} className="fill-none stroke-foreground/50" strokeWidth={1.5}>
                  <rect x={-8} y={-17} width={16} height={34} rx={4} strokeDasharray="3 3" />
                  {/* Which way the wheel's forward should point: half a turn off looks the same without it. */}
                  <path d="M -5 -20 L 0 -25 L 5 -20" strokeLinecap="round" strokeLinejoin="round" />
                </g>
              )}
              <g transform={`rotate(${degrees})`}>
                <rect x={-7} y={-16} width={14} height={32} rx={3} fill="currentColor" fillOpacity={0.25} stroke="currentColor" strokeWidth={2} />
                {/* Which way is forward for this wheel. */}
                <path d="M -4 -9 L 0 -14 L 4 -9" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
                {Math.abs(length) > 2 && (
                  <g>
                    <line x1={0} y1={0} x2={0} y2={-length} stroke="currentColor" strokeWidth={3} strokeLinecap="round" />
                    <path
                      d={length > 0 ? `M -5 ${-length + 6} L 0 ${-length} L 5 ${-length + 6}` : `M -5 ${-length - 6} L 0 ${-length} L 5 ${-length - 6}`}
                      fill="none"
                      stroke="currentColor"
                      strokeWidth={3}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </g>
                )}
              </g>
              <text
                y={front >= 0 ? 37 : -30}
                textAnchor="middle"
                className="fill-current font-mono font-bold"
                fontSize={10}
              >
                {SHORT_NAMES[name]}
              </text>
            </g>
          )
        })}
        {/* Outside the frame, beside each module, clear of its wheel and arrow. */}
        {currents &&
          order.map((name) => {
            const { front, left } = locationOf(name)
            return <CurrentBars key={name} name={name} currents={currents} x={left >= 0 ? -frame - 17 : frame + 17} y={-front * scale} />
          })}
      </g>
    </svg>
  )
}

/** How quickly the current bars follow the motors: about a second, so a flicker doesn't look like a difference. */
const CURRENT_SMOOTHING = 0.1

/** Every module's drive and azimuth stator current, smoothed, or undefined while off or not published. */
function useModuleCurrents(on: boolean): ModuleCurrents | undefined {
  const { nt, driveName } = useLive()
  const [currents, setCurrents] = useState<ModuleCurrents | undefined>(undefined)
  useEffect(() => {
    if (!on) return
    const t = swerveTopics(driveName)
    let smooth: ModuleCurrents = {}
    const id = setInterval(() => {
      const next: ModuleCurrents = {}
      for (const m of MODULE_KEYS) {
        const drive = nt.get<number>(t.drive.statorCurrent(m))
        const azimuth = nt.get<number>(t.azimuth.statorCurrent(m))
        if (typeof drive !== "number" || typeof azimuth !== "number") continue
        const before = smooth[m]
        // Some motor controllers sign the current by direction.
        const follow = (amps: number, last: number | undefined) => (last === undefined ? Math.abs(amps) : last + (Math.abs(amps) - last) * CURRENT_SMOOTHING)
        next[m] = { drive: follow(drive, before?.drive), azimuth: follow(azimuth, before?.azimuth) }
      }
      smooth = next
      setCurrents(Object.keys(next).length ? next : undefined)
    }, 100)
    return () => {
      clearInterval(id)
      setCurrents(undefined)
    }
  }, [on, nt, driveName])
  return currents
}

/** The widget, fed with what the robot is publishing right now. */
export function LiveSwerveWidget({
  config,
  status,
  showDesired = false,
  showCurrents = false,
  turnWithGyro = false,
  gyroZero = 0,
  className,
  onSelect,
  selected,
}: {
  config: ConfigData
  status?: Partial<Record<ModuleName, ModuleStatus>>
  showDesired?: boolean
  /** Draw each module's drive and azimuth stator currents beside it. */
  showCurrents?: boolean
  /** Turn the drawing with the gyro, from `gyroZero` (radians). */
  turnWithGyro?: boolean
  gyroZero?: number
  className?: string
  onSelect?: (selection: WidgetSelection) => void
  selected?: WidgetSelection | null
}) {
  const live = useLive()
  const base = `/Mechanisms/${live.driveName}`
  const currentRaw = useNtValue<Uint8Array>(`${base}/states/current`)
  const desiredRaw = useNtValue<Uint8Array>(`${base}/states/desired`)
  const gyroRaw = useNtValue<Uint8Array>(`${base}/gyro`)
  const current = useMemo(() => decodeModuleStates(currentRaw), [currentRaw])
  const desired = useMemo(() => (showDesired ? decodeModuleStates(desiredRaw) : null), [desiredRaw, showDesired])
  const gyro = decodeRotation2d(gyroRaw)
  const currents = useModuleCurrents(showCurrents)
  return (
    <SwerveWidget
      config={config}
      current={current}
      desired={desired}
      currents={currents}
      status={status}
      robotAngle={turnWithGyro && gyro !== null ? gyro - gyroZero : 0}
      className={className}
      onSelect={onSelect}
      selected={selected}
    />
  )
}

/** What the widget beside the steps shows for the step that's open. */
export interface WidgetView {
  status?: Partial<Record<ModuleName, ModuleStatus>>
  showDesired?: boolean
  showCurrents?: boolean
  turnWithGyro?: boolean
  gyroZero?: number
}

export const WidgetViewContext = createContext<(view: WidgetView) => void>(() => {})

/** Sets what the widget beside the steps shows, while this step is open. */
export function useWidgetView(view: WidgetView) {
  const set = useContext(WidgetViewContext)
  const key = JSON.stringify(view)
  useEffect(() => {
    set(JSON.parse(key) as WidgetView)
  }, [set, key])
  useEffect(() => () => set({}), [set])
}
