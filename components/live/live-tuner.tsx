"use client"

import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react"
import { Bar, CartesianGrid, ComposedChart, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { decodeModuleStates, wrapDegrees } from "@/lib/beta-telemetry"
import { cn } from "@/lib/utils"
import { GAIN_KEYS, swerveTopics, useLive, useModuleNames, useNtValue, type GainKey } from "@/components/live/live-context"
import { LiveAutoGains } from "@/components/live/live-auto"
import { sysIdTrace } from "@/lib/sysid-trace"
import { SETTLED_FRACTION, SETTLED_HOLD_SECONDS, SettlingTracker, type SettlingResult } from "@/lib/settling"

export type TuneMode = "azimuth" | "drive"

const SETPOINTS: Record<TuneMode, { presets: number[]; unit: string; step: number; min: number; max: number; auto: [number, number] }> = {
  azimuth: { presets: [0, 15, 45, 90], unit: "°", step: 5, min: -180, max: 180, auto: [0, 15] },
  drive: { presets: [0, 0.1, 0.5, 1, 2], unit: "m/s", step: 0.1, min: -5, max: 5, auto: [0, 1] },
}

/** A number box that shows the robot's value until you type, and sends yours when you leave it (or on Enter). */
export function NumberField({
  value,
  onCommit,
  step,
  className,
  id,
  ariaLabel,
  disabled,
  dataLive,
}: {
  value: number | undefined
  onCommit: (value: number) => void
  step: number
  className?: string
  id?: string
  ariaLabel?: string
  disabled?: boolean
  dataLive?: string
}) {
  const [text, setText] = useState("")
  const [editing, setEditing] = useState(false)
  useEffect(() => {
    if (!editing) setText(value === undefined ? "" : String(Number(value.toPrecision(6))))
  }, [value, editing])
  const commit = () => {
    setEditing(false)
    const n = Number.parseFloat(text)
    if (Number.isFinite(n) && n !== value) onCommit(n)
  }
  return (
    <Input
      id={id}
      data-live={dataLive}
      aria-label={ariaLabel}
      type="number"
      step={step}
      inputMode="decimal"
      disabled={disabled}
      className={cn("h-8", className)}
      value={text}
      onFocus={() => setEditing(true)}
      onChange={(e) => {
        setEditing(true)
        setText(e.target.value)
      }}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur()
        if (e.key === "Escape") {
          setEditing(false)
          ;(e.target as HTMLInputElement).blur()
        }
      }}
    />
  )
}

/** Setpoint presets, a typed setpoint, and switching between two setpoints on a timer. */
export function LiveSetpoint({ mode }: { mode: TuneMode }) {
  const live = useLive()
  const t = swerveTopics(live.driveName)
  const topic = mode === "azimuth" ? t.azimuth.angle : t.drive.velocity
  const value = useNtValue<number>(topic)
  const tuningOn = useNtValue<boolean>(t[mode].enabled)
  const voltageOn = useNtValue<boolean>(t[mode].voltageEnabled)
  // The setpoint is ignored while Auto drives the motors at a voltage.
  const on = tuningOn === true && voltageOn !== true
  const spec = SETPOINTS[mode]
  const [auto, setAuto] = useState(false)
  const autoId = useId()
  const [autoA, autoB] = spec.auto

  useEffect(() => {
    if (!auto || !on) return
    let high = false
    const id = setInterval(() => {
      high = !high
      live.nt.set(topic, high ? autoB : autoA)
    }, 2000)
    return () => clearInterval(id)
  }, [auto, on, live.nt, topic, autoA, autoB])

  useEffect(() => {
    if (!on) setAuto(false)
  }, [on])

  const set = (n: number) => live.nt.set(topic, Math.max(spec.min, Math.min(spec.max, n)))

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-medium">{mode === "azimuth" ? "Angle" : "Velocity"}</span>
        {spec.presets.map((p) => (
          <Button
            key={p}
            size="sm"
            variant={value === p ? "default" : "outline"}
            className={cn("h-7 px-2", value !== p && "bg-transparent")}
            disabled={!on}
            onClick={() => {
              setAuto(false)
              set(p)
            }}
          >
            {p}
            {mode === "azimuth" ? "°" : ""}
          </Button>
        ))}
        <NumberField
          value={value}
          step={spec.step}
          className="h-7 w-24"
          ariaLabel={mode === "azimuth" ? "Angle in degrees" : "Velocity in meters per second"}
          disabled={!on}
          onCommit={(n) => {
            setAuto(false)
            set(n)
          }}
        />
        <span className="text-xs text-muted-foreground">{spec.unit}</span>
      </div>
      <div className="flex items-center gap-2">
        <Switch id={autoId} checked={auto} disabled={!on} onCheckedChange={setAuto} />
        <Label htmlFor={autoId} className="text-xs">
          Switch between {autoA} and {autoB}
          {spec.unit === "°" ? "°" : ` ${spec.unit}`} every 2 seconds
        </Label>
      </div>
    </div>
  )
}

/** Where the closed loop runs, from the first module's telemetry: it sets the period gains are worked out for. */
function ClosedLoopPeriod({ mode }: { mode: TuneMode }) {
  const live = useLive()
  const modules = useModuleNames()
  const t = swerveTopics(live.driveName)
  const period = useNtValue<number>(modules.length ? t[mode].period(modules[0]) : "")
  if (period === undefined || !(period > 0)) return null
  const where = period <= 0.0015 ? "on the motor controller" : "on the SystemCore"
  return (
    <p className="text-xs text-muted-foreground">
      The {mode} closed loop runs {where}, every {Number((period * 1000).toPrecision(3))} ms.
    </p>
  )
}

const GAIN_LABELS: Record<GainKey, string> = {
  p: "feedback/p",
  i: "feedback/i",
  d: "feedback/d",
  s: "feedforward/s",
  v: "feedforward/v",
  a: "feedforward/a",
}

/** The feedback gains, the only ones shown when the feedforward isn't being tuned. */
const FEEDBACK_KEYS: GainKey[] = ["p", "i", "d"]

/**
 * The gains of one motor, read from the robot and sent back as you type: all six, or only the feedback ones without
 * the feedforward.
 */
export function LiveGains({ mode, feedforward = true }: { mode: TuneMode; feedforward?: boolean }) {
  const live = useLive()
  const t = swerveTopics(live.driveName)
  return (
    <div className={cn("grid grid-cols-2 gap-2 sm:grid-cols-3 short:grid-cols-2!", feedforward && "lg:grid-cols-6")}>
      {(feedforward ? GAIN_KEYS : FEEDBACK_KEYS).map((key) => (
        <GainField key={key} topic={t[mode].gain(key)} label={GAIN_LABELS[key]} name={`${mode}-${key}`} />
      ))}
    </div>
  )
}

function GainField({ topic, label, name }: { topic: string; label: string; name: string }) {
  const live = useLive()
  const id = useId()
  const value = useNtValue<number>(topic)
  const initial = useRef<number | undefined>(undefined)
  if (initial.current === undefined && value !== undefined) initial.current = value
  const changed = initial.current !== undefined && value !== undefined && value !== initial.current
  return (
    <div className="space-y-1">
      <Label htmlFor={id} className="font-mono text-xs">
        {label}
      </Label>
      <NumberField id={id} dataLive={name} value={value} step={0.01} onCommit={(n) => live.nt.set(topic, n)} />
      <p className="h-4 text-[11px] text-muted-foreground">
        {changed ? `was ${Number(initial.current!.toPrecision(6))}` : ""}
      </p>
    </div>
  )
}

const WINDOW_SECONDS = 10
/** The robot loop the SysId graph groups each wheel's samples into. */
const LOOP_SECONDS = 0.02
const SAMPLE_MS = 50
/** How long a module points away from the setpoint before it's a problem, rather than still turning. */
const BACKWARDS_AFTER_SECONDS = 1.5
/** Each stator current bar is the average over this long, so there are few enough to tell apart. */
const CURRENT_BAR_SECONDS = 0.25

// Categorical slots 1 to 4 of the reference chart palette, one per module; the setpoint is a neutral dashed line.
const SERIES_VARS = ["var(--live-series-1)", "var(--live-series-2)", "var(--live-series-3)", "var(--live-series-4)"]

// Both graphs' tooltips float over the chart like the site's other popovers: a border, raised with a shadow.
const TOOLTIP_STYLE = {
  background: "var(--popover)",
  border: "1px solid var(--border)",
  borderRadius: "var(--radius)",
  boxShadow: "0 4px 6px -1px rgb(0 0 0 / 0.1), 0 2px 4px -2px rgb(0 0 0 / 0.1)",
  fontSize: 12,
  color: "var(--popover-foreground)",
}

/**
 * A graph's tooltip on touch: Recharts shows it while a finger drags across the graph and leaves it up after the finger
 * lifts. Hide it when the touch ends; the next touch or mouse move shows it again.
 */
function useTouchTooltip() {
  const [touchEnded, setTouchEnded] = useState(false)
  return {
    active: touchEnded ? false : undefined,
    handlers: {
      onTouchStart: () => setTouchEnded(false),
      onTouchEnd: () => setTouchEnded(true),
      onTouchCancel: () => setTouchEnded(true),
      onMouseMove: () => setTouchEnded(false),
    },
  }
}

/** A readout's key, drawn like its line on the graph. The readouts under each graph are its legend. */
function LineKey({ color, dashed }: { color: string; dashed: boolean }) {
  return (
    <span
      aria-hidden
      className="inline-block h-0.5 w-3"
      style={{
        background: dashed ? `repeating-linear-gradient(90deg, ${color} 0 5px, transparent 5px 9px)` : color,
      }}
    />
  )
}

/**
 * An angle in degrees with whole turns added, so it's the nearest to the one before it. An absolute encoder on the angle
 * motor controller reads within one turn, so a wheel moving from 0 to -1 degree reads 359.
 */
function followTurns(degrees: number, before: number | undefined): number {
  return before === undefined ? degrees : degrees + 360 * Math.round((before - degrees) / 360)
}

/**
 * Each module's line shifted by whole turns, so its latest point is nearest the setpoint. `flips` is 180 for a module the
 * robot itself sent to the opposite angle, reversing its drive, as YAMS before 2026.12.18 did when that was nearer. A
 * module that's half a turn off for any other reason shows it. The whole window is shifted together, so a line never jumps,
 * even while a wheel spins round and round.
 */
function nearestTurn(buffer: Sample[], modules: string[], flips: Map<string, number>): Sample[] {
  const latest = buffer[buffer.length - 1]
  const setpoint = latest?.setpoint ?? 0
  const shift: Record<string, number> = {}
  for (const m of modules) {
    const v = latest?.[m]
    const flip = flips.get(m) ?? 0
    shift[m] = typeof v === "number" ? flip + 360 * Math.round((v - flip - setpoint) / 360) : 0
  }
  return buffer.map((s) => {
    const shifted: Sample = { ...s }
    for (const m of modules) {
      const v = s[m]
      if (typeof v === "number") shifted[m] = v - shift[m]
    }
    return shifted
  })
}

/**
 * The samples with a `currentBar` on the middle one of each full CURRENT_BAR_SECONDS: the average current over it. A bar
 * keeps its samples as the graph scrolls, so its height never changes.
 */
function withCurrentBars(buffer: Sample[]): Sample[] {
  const bars = new Map<number, number[]>()
  buffer.forEach((s, i) => {
    if (typeof s.current !== "number") return
    const bar = Math.floor(s.t / CURRENT_BAR_SECONDS)
    bars.set(bar, [...(bars.get(bar) ?? []), i])
  })
  const shown = buffer.slice()
  const keys = [...bars.keys()]
  // The first bar is scrolling off and the last is still filling.
  for (const key of keys.slice(1, -1)) {
    const at = bars.get(key)!
    const middle = at[Math.floor(at.length / 2)]
    shown[middle] = { ...shown[middle], currentBar: at.reduce((sum, i) => sum + buffer[i].current!, 0) / at.length }
  }
  return shown
}

type Sample = { t: number } & Record<string, number | null>

/**
 * A rolling graph of the setpoint against what every module does. While Auto runs, it plots the samples Auto's SysId
 * fit records instead.
 */
export function LiveTrace({ mode }: { mode: TuneMode }) {
  const autoRunning = useSyncExternalStore(
    sysIdTrace.subscribe,
    () => sysIdTrace.isRunning(mode),
    () => false,
  )
  return autoRunning ? <SysIdTrace mode={mode} /> : <SetpointTrace mode={mode} />
}

/** The setpoint against what every module does. */
function SetpointTrace({ mode }: { mode: TuneMode }) {
  const live = useLive()
  const modules = useModuleNames()
  const moduleKey = modules.join("|")
  const [data, setData] = useState<Sample[]>([])
  /** The modules held pointing away from the setpoint. */
  const [backwards, setBackwards] = useState("")
  const [settling, setSettling] = useState<{ current: SettlingResult | null; previous: SettlingResult | null }>({
    current: null,
    previous: null,
  })

  useEffect(() => {
    const t = swerveTopics(live.driveName)
    const names = moduleKey ? moduleKey.split("|") : []
    const buffer: Sample[] = []
    const angles = new Map<string, number>()
    /** 180 for each module the robot sent to the opposite of the setpoint. */
    const flips = new Map<string, number>()
    const readFlips = () => {
      if (mode !== "azimuth") return
      const typed = live.nt.get<number>(setpointTopic)
      const sent = decodeModuleStates(live.nt.get(`/Mechanisms/${live.driveName}/states/desired`))
      names.forEach((m, i) => {
        const opposite = typeof typed === "number" && sent?.length === names.length && Math.abs(wrapDegrees((sent[i].angle * 180) / Math.PI - typed)) > 90
        flips.set(m, opposite ? 180 : 0)
      })
    }
    let backwardsSince: Record<string, number> = {}
    setData([])
    setSettling({ current: null, previous: null })
    const start = performance.now()
    let tick = 0
    const setpointTopic = mode === "azimuth" ? t.azimuth.angle : t.drive.velocity
    // Timed on the robot's clock: each measurement by when the robot took it, about every robot loop, and a setpoint
    // change by when the page sent it. Not by when values reach the browser, which is later.
    const tracker = new SettlingTracker(
      names,
      mode === "azimuth" ? (measured, setpoint) => wrapDegrees(measured - setpoint) : (measured, setpoint) => measured - setpoint,
      mode === "azimuth" ? MINIMUM_BAND.azimuth : MINIMUM_BAND.drive,
    )
    const measuredTopics = new Map(
      names.map((m) => [mode === "azimuth" ? t.azimuth.measured(m) : t.drive.measured(m), m] as const),
    )
    const serverSeconds = () => {
      const us = live.nt.getServerTimeUs()
      return us === null ? null : us / 1e6
    }
    const readSetpoint = (at: number) => {
      const sp = live.nt.get<number>(setpointTopic)
      if (typeof sp === "number") tracker.setpointAt(sp, at)
    }
    const stopListening = live.nt.onSample((topic, timestampUs, value) => {
      const module = measuredTopics.get(topic)
      if (!module || typeof value !== "number") return
      const now = serverSeconds()
      if (now !== null) readSetpoint(now)
      tracker.measurementAt(module, mode === "azimuth" ? value * 360 - (flips.get(module) ?? 0) : value, timestampUs / 1e6)
    })
    const id = setInterval(() => {
      const now = (performance.now() - start) / 1000
      const at = serverSeconds()
      readFlips()
      if (at !== null) {
        readSetpoint(at)
        // NetworkTables only sends a value when it changes, so a module holding perfectly still sends nothing. Check
        // each module's latest value now too, so holding still counts as staying settled.
        for (const [topic, module] of measuredTopics) {
          const v = live.nt.get<number>(topic)
          if (typeof v === "number") tracker.measurementAt(module, mode === "azimuth" ? v * 360 - (flips.get(module) ?? 0) : v, at)
        }
      }
      const sp = live.nt.get<number>(setpointTopic)
      const sample: Sample = { t: now, setpoint: sp === undefined ? null : sp }
      for (const m of names) {
        const v = live.nt.get<number>(mode === "azimuth" ? t.azimuth.measured(m) : t.drive.measured(m))
        if (v === undefined) sample[m] = null
        else if (mode === "azimuth") {
          const angle = followTurns(v * 360, angles.get(m))
          angles.set(m, angle)
          sample[m] = angle
        } else sample[m] = v
      }
      // Every module's motor added up. Some motor controllers sign it by direction, so add how much each one draws.
      const currents = names.map((m) => live.nt.get<number>(t[mode].statorCurrent(m))).filter((c) => typeof c === "number")
      sample.current = currents.length ? currents.reduce((sum, c) => sum + Math.abs(c), 0) : null
      buffer.push(sample)
      // Pointing away from the setpoint and staying there: the motor pushes it to the opposite angle.
      const holding = mode === "azimuth" && live.nt.get<boolean>(t.azimuth.enabled) === true && typeof sp === "number"
      const since: Record<string, number> = {}
      for (const m of names) {
        const v = sample[m]
        if (holding && typeof v === "number" && Math.abs(wrapDegrees(v - (flips.get(m) ?? 0) - sp)) > 90) since[m] = backwardsSince[m] ?? now
      }
      backwardsSince = since
      while (buffer.length && buffer[0].t < now - WINDOW_SECONDS) buffer.shift()
      // Sample twenty times a second, redraw ten.
      if (++tick % 2 === 0) {
        const shown = withCurrentBars(mode === "azimuth" ? nearestTurn(buffer, names, flips) : buffer)
        setData(shown.map((s) => ({ ...s, t: s.t - now })))
        setSettling({ current: tracker.current(), previous: tracker.previous() })
        setBackwards(names.filter((m) => backwardsSince[m] !== undefined && now - backwardsSince[m] > BACKWARDS_AFTER_SECONDS).join(", "))
      }
    }, SAMPLE_MS)
    return () => {
      clearInterval(id)
      stopListening()
    }
  }, [live.nt, live.driveName, mode, moduleKey])

  const unit = mode === "azimuth" ? "°" : " m/s"
  const fmt = (v: unknown) => (typeof v === "number" ? `${v.toFixed(mode === "azimuth" ? 1 : 2)}${unit}` : "")
  const amps = (v: unknown) => (typeof v === "number" ? `${v.toFixed(1)} A` : "")
  const hasCurrent = data.some((s) => typeof s.current === "number")
  // The scale goes up 20 A at a time, so an idle motor's noise doesn't fill the graph and it rarely changes.
  const topCurrent = Math.max(20, Math.ceil(Math.max(0, ...data.map((s) => s.currentBar ?? 0)) / 20) * 20)
  // Recharts sizes a bar for the gap between samples, far thinner than the time each one covers, so size them here: the
  // space between the axes, split into bars with a gap between.
  const chart = useRef<HTMLDivElement>(null)
  const barWidth = Math.max(2, (((chart.current?.clientWidth ?? 0) - 100) / (WINDOW_SECONDS / CURRENT_BAR_SECONDS)) * 0.8)
  const touchTooltip = useTouchTooltip()

  return (
    <figure className="live-chart space-y-1">
      <figcaption className="text-xs font-medium text-foreground">
        {mode === "azimuth" ? "Module angle against the setpoint" : "Wheel speed against the setpoint"}, last{" "}
        {WINDOW_SECONDS} seconds
        {hasCurrent && `. Bars: ${mode} stator current, all modules combined`}
      </figcaption>
      <div ref={chart} className="h-56 w-full rounded-sm border border-border bg-background short:h-36" {...touchTooltip.handlers}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 8, right: hasCurrent ? 0 : 12, bottom: 4, left: 0 }}>
            <CartesianGrid stroke="var(--border)" vertical={false} />
            <XAxis
              dataKey="t"
              type="number"
              domain={[-WINDOW_SECONDS, 0]}
              ticks={[-10, -8, -6, -4, -2, 0]}
              tickFormatter={(v) => `${v}s`}
              tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
              stroke="var(--border)"
            />
            <YAxis
              width={52}
              tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
              tickFormatter={(v) => `${Number(v.toFixed(2))}${mode === "azimuth" ? "°" : ""}`}
              stroke="var(--border)"
              domain={["auto", "auto"]}
              // Symbols follow the number, as °; a word unit labels the axis, as on the SysId graph.
              label={
                mode === "drive"
                  ? { value: "m/s", angle: -90, position: "insideLeft", fontSize: 11, fill: "var(--muted-foreground)" }
                  : undefined
              }
            />
            <Tooltip
              active={touchTooltip.active}
              isAnimationActive={false}
              formatter={(v, name) => [name === "stator current" ? amps(v) : fmt(v), name]}
              labelFormatter={(l) => (typeof l === "number" ? `${l.toFixed(1)} s` : "")}
              contentStyle={TOOLTIP_STYLE}
            />
            {/* First, so the bars are behind the lines. */}
            {hasCurrent && (
              <YAxis
                yAxisId="current"
                orientation="right"
                width={48}
                tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                tickFormatter={(v) => `${v} A`}
                stroke="var(--border)"
                domain={[0, topCurrent]}
                ticks={[0, 0.25, 0.5, 0.75, 1].map((part) => part * topCurrent)}
              />
            )}
            {hasCurrent && (
              <Bar
                yAxisId="current"
                dataKey="currentBar"
                name="stator current"
                fill="var(--muted-foreground)"
                fillOpacity={0.35}
                isAnimationActive={false}
                shape={({ x, y, width, height, fill, fillOpacity }: { x?: number; y?: number; width?: number; height?: number; fill?: string; fillOpacity?: number }) =>
                  height && height > 0 ? (
                    <rect x={(x ?? 0) + (width ?? 0) / 2 - barWidth / 2} y={y} width={barWidth} height={height} fill={fill} fillOpacity={fillOpacity} />
                  ) : (
                    <g />
                  )
                }
              />
            )}
            {modules.map((m, i) => (
              <Line
                key={m}
                dataKey={m}
                name={m}
                dot={false}
                stroke={SERIES_VARS[i % SERIES_VARS.length]}
                strokeWidth={2}
                isAnimationActive={false}
                connectNulls
              />
            ))}
            <Line
              dataKey="setpoint"
              name="setpoint"
              dot={false}
              stroke="var(--foreground)"
              strokeWidth={2}
              strokeDasharray="5 4"
              isAnimationActive={false}
              connectNulls
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      {backwards && (
        <p role="alert" className="text-sm text-destructive">
          {backwards}: pointing away from the setpoint. Turn tuning off. The azimuth motor turns the wrong way for its encoder,
          so it pushes the wheel to the opposite angle. Flip that module&apos;s azimuth motor inversion and deploy.
        </p>
      )}
      <LatestReadings sample={data[data.length - 1]} modules={modules} format={fmt} current={amps(data[data.length - 1]?.current)} />
      <SettlingTime mode={mode} modules={modules} current={settling.current} previous={settling.previous} />
    </figure>
  )
}

/** The smallest settling band, so a small step isn't held to a band tighter than the sensor's noise. */
const MINIMUM_BAND = { azimuth: 0.5, drive: 0.02 }

/** How long the modules took to settle after the last setpoint change. */
function SettlingTime({
  mode,
  modules,
  current,
  previous,
}: {
  mode: TuneMode
  modules: string[]
  current: SettlingResult | null
  previous: SettlingResult | null
}) {
  if (!current) {
    return (
      <p className="text-xs text-muted-foreground" data-live={`${mode}-settling`}>
        Change the setpoint to see how long the modules take to settle.
      </p>
    )
  }
  const unit = mode === "azimuth" ? "°" : " m/s"
  const value = (v: number) => `${Number(v.toFixed(mode === "azimuth" ? 1 : 2))}${unit}`
  const describe = (r: SettlingResult) => {
    const times = modules.map((m) => [m, r.modules[m]] as const)
    const settled = times.filter((x): x is readonly [string, number] => x[1] !== null)
    const slowest = settled.reduce<readonly [string, number] | null>((a, b) => (a === null || b[1] > a[1] ? b : a), null)
    return { times, settled, slowest }
  }
  const step = (r: SettlingResult) => `${value(r.from)} to ${value(r.to)}`
  const minimumBand = mode === "azimuth" ? MINIMUM_BAND.azimuth : MINIMUM_BAND.drive
  // Name the slowest module only when it settled clearly after every other one.
  const settledApart = (r: SettlingResult) => {
    const s = Object.values(r.modules)
      .filter((x): x is number => x !== null)
      .sort((a, b) => b - a)
    return s.length > 1 && s[0] - s[1] >= 0.01
  }
  const { times, slowest } = describe(current)
  const shown = current.done || !previous ? null : describe(previous)

  return (
    <div className="space-y-1 text-xs" data-live={`${mode}-settling`}>
      {current.done && slowest ? (
        <p className="text-foreground">
          <span className="font-medium">Settled in {slowest[1].toFixed(2)} s</span> after the step from {step(current)}
          {settledApart(current) ? `, the slowest module being ${slowest[0]}` : ""}.
        </p>
      ) : (
        <p className="text-muted-foreground">Timing how long the modules take to settle after the step from {step(current)}...</p>
      )}
      <dl className="flex flex-wrap gap-x-4 gap-y-1">
        {times.map(([m, s]) => (
          <div key={m} className="flex items-center gap-1.5">
            <dt className="text-muted-foreground">{m}</dt>
            <dd className="font-mono tabular-nums text-foreground">
              {s !== null
                ? `${s.toFixed(2)} s`
                : current.errors[m] === null
                  ? "settling"
                  : `settling, ${value(Math.abs(current.errors[m] as number))} off`}
            </dd>
          </div>
        ))}
      </dl>
      {shown && previous && shown.slowest && previous.done && (
        <p className="text-muted-foreground">
          The step before, from {step(previous)}, settled in {shown.slowest[1].toFixed(2)} s.
        </p>
      )}
      {!current.done && previous && previous.interruptedAfter !== null && (
        <p className="text-amber-700 dark:text-amber-400">
          After the step before, from {step(previous)}, not every module settled in the{" "}
          {previous.interruptedAfter.toFixed(2)} s before the setpoint changed again.
        </p>
      )}
      <p className="text-muted-foreground">
        Settled means within {Math.round(SETTLED_FRACTION * 100)}% of the step, or {value(minimumBand)} if that is
        larger ({value(current.band)} here), and staying there for {SETTLED_HOLD_SECONDS} s, timed from when the setpoint
        changed.
      </p>
    </div>
  )
}

/**
 * What Auto's SysId fit records, as it records it: each wheel's speed in rotations per second, and the voltage Auto had
 * sent when each speed was measured. The same samples, not a second reading of the robot.
 */
function SysIdTrace({ mode }: { mode: TuneMode }) {
  const modules = useModuleNames()
  const [data, setData] = useState<Sample[]>([])

  useEffect(() => {
    const id = setInterval(() => {
      const now = performance.now() / 1000
      // One row a robot loop, holding every wheel measured in it, so the tooltip lists them all.
      const rows = new Map<number, Sample>()
      for (const s of sysIdTrace.samples(mode)) {
        if (s.t < now - WINDOW_SECONDS) continue
        const loop = Math.round(s.t / LOOP_SECONDS)
        const row = rows.get(loop) ?? { t: loop * LOOP_SECONDS - now }
        row[s.module] = s.velocity
        row.voltage = s.voltage
        rows.set(loop, row)
      }
      setData(Array.from(rows.values()).sort((a, b) => a.t - b.t))
    }, 100)
    return () => clearInterval(id)
  }, [mode])

  const touchTooltip = useTouchTooltip()
  const fmt = (v: unknown, name?: unknown) =>
    typeof v === "number" ? (name === "voltage" ? `${v.toFixed(2)} V` : `${v.toFixed(3)} rot/s`) : ""

  return (
    <figure className="live-chart space-y-1" data-live={`${mode}-sysid-trace`}>
      <figcaption className="text-xs font-medium text-foreground">
        What Auto&apos;s fit records: each wheel&apos;s speed and the voltage, last {WINDOW_SECONDS} seconds
      </figcaption>
      <div className="h-56 w-full rounded-sm border border-border bg-background short:h-36" {...touchTooltip.handlers}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 8, right: 4, bottom: 4, left: 0 }}>
            <CartesianGrid stroke="var(--border)" vertical={false} />
            <XAxis
              dataKey="t"
              type="number"
              domain={[-WINDOW_SECONDS, 0]}
              ticks={[-10, -8, -6, -4, -2, 0]}
              tickFormatter={(v) => `${v}s`}
              tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
              stroke="var(--border)"
            />
            <YAxis
              yAxisId="speed"
              width={52}
              tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
              tickFormatter={(v) => `${Number(v.toFixed(2))}`}
              stroke="var(--border)"
              domain={["auto", "auto"]}
              label={{ value: "rot/s", angle: -90, position: "insideLeft", fontSize: 11, fill: "var(--muted-foreground)" }}
            />
            <YAxis
              yAxisId="volts"
              orientation="right"
              width={44}
              tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
              tickFormatter={(v) => `${Number(v.toFixed(1))} V`}
              stroke="var(--border)"
              domain={["auto", "auto"]}
            />
            <Tooltip
              active={touchTooltip.active}
              isAnimationActive={false}
              formatter={(v, name) => [fmt(v, name), name]}
              labelFormatter={(l) => (typeof l === "number" ? `${l.toFixed(1)} s` : "")}
              contentStyle={TOOLTIP_STYLE}
            />
            {modules.map((m, i) => (
              <Line
                key={m}
                yAxisId="speed"
                dataKey={m}
                name={m}
                dot={false}
                stroke={SERIES_VARS[i % SERIES_VARS.length]}
                strokeWidth={2}
                isAnimationActive={false}
                connectNulls
              />
            ))}
            <Line
              yAxisId="volts"
              dataKey="voltage"
              name="voltage"
              dot={false}
              stroke="var(--foreground)"
              strokeWidth={2}
              strokeDasharray="5 4"
              isAnimationActive={false}
              connectNulls
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <LatestSysIdReadings data={data} modules={modules} format={fmt} />
    </figure>
  )
}

/** The latest speed of every wheel and the latest voltage, as text. */
function LatestSysIdReadings({
  data,
  modules,
  format,
}: {
  data: Sample[]
  modules: string[]
  format: (v: unknown, name?: unknown) => string
}) {
  const latest: Sample = { t: 0 }
  for (const row of data) for (const [k, v] of Object.entries(row)) if (k !== "t" && typeof v === "number") latest[k] = v
  return (
    <dl className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
      {["voltage", ...modules].map((name, i) => (
        <div key={name} className="flex items-center gap-1.5">
          <LineKey
            color={i === 0 ? "var(--foreground)" : SERIES_VARS[(i - 1) % SERIES_VARS.length]}
            dashed={i === 0}
          />
          <dt className="text-muted-foreground">{name}</dt>
          <dd className="font-mono tabular-nums text-foreground">{format(latest[name], name) || "-"}</dd>
        </div>
      ))}
    </dl>
  )
}

/** The latest value of every line, as text, so no reading depends on telling the colors apart. */
function LatestReadings({
  sample,
  modules,
  format,
  current,
}: {
  sample: Sample | undefined
  modules: string[]
  format: (v: unknown) => string
  /** The combined stator current, or empty without one. */
  current?: string
}) {
  if (!sample) return null
  return (
    <dl className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
      {["setpoint", ...modules].map((name, i) => (
        <div key={name} className="flex items-center gap-1.5">
          {/* The setpoint is dashed on the chart, so its key is too. */}
          <LineKey color={i === 0 ? "var(--foreground)" : SERIES_VARS[(i - 1) % SERIES_VARS.length]} dashed={i === 0} />
          <dt className="text-muted-foreground">{name}</dt>
          <dd className="font-mono tabular-nums text-foreground">{format(sample[name]) || "-"}</dd>
        </div>
      ))}
      {current && (
        <div className="flex items-center gap-1.5">
          <span aria-hidden className="inline-block h-2.5 w-2 bg-muted-foreground/35" />
          <dt className="text-muted-foreground">stator current</dt>
          <dd className="font-mono tabular-nums text-foreground">{current}</dd>
        </div>
      )}
    </dl>
  )
}

/** Everything for tuning one motor: the setpoint, the graph and the gains. */
/** @param wheelDiameterInches The wheel diameter from the config, so Auto doesn't ask for it. */
export function LiveTunerControls({
  mode,
  wheelDiameterInches,
  feedforward = true,
  auto = true,
}: {
  mode: TuneMode
  wheelDiameterInches?: number
  /** Show and set the feedforward gains (s, v and a), not only the feedback ones. */
  feedforward?: boolean
  /** Show Auto here; Guided Setup puts it under Advanced instead. */
  auto?: boolean
}) {
  return (
    // On a phone on its side, the gains sit beside the graph so both fit on the screen.
    <div className="space-y-3 short:grid short:grid-cols-[3fr_2fr] short:gap-4 short:space-y-0">
      <div className="min-w-0 space-y-3">
        <LiveSetpoint mode={mode} />
        <LiveTrace mode={mode} />
      </div>
      <div className="min-w-0 space-y-3">
        {auto && <LiveAutoGains mode={mode} wheelDiameterInches={wheelDiameterInches} feedforward={feedforward} />}
        <LiveGains mode={mode} feedforward={feedforward} />
        <ClosedLoopPeriod mode={mode} />
        <p className="text-xs text-muted-foreground">
          Type a gain, then click away: the robot uses it on its next loop. Don&apos;t press Enter, it disables the
          robot from the Driver Station. Nothing is saved until you download the gains.
        </p>
      </div>
    </div>
  )
}
