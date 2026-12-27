"use client"

// Guided Setup's hand checks, a verifier: with the robot disabled, turn each module, roll each wheel and rotate the
// robot, and check the readings. They go corner by corner, so they can tell which module the robot code thinks moved:
// a different module means a location in the config is wrong. Turning a module watches its azimuth motor's own encoder
// and its absolute encoder separately, so when only one of them belongs to a different module, it says which one: the
// azimuth motors' or the absolute encoders' CAN IDs are swapped. When something is wrong, a check says what, and opens the part of the config that
// sets it (the same editor as clicking that part of the swerve widget). The checks never change the config themselves.
//
// `deployed` is the config the robot is running, which decides what the robot code reads. Each check also sets what
// the swerve widget beside the steps shows (useWidgetView).

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { ArrowLeft, Circle, CircleAlert, CircleCheck, CircleDot, CircleSlash, Hand, Pencil, RotateCcw, SkipForward } from "lucide-react"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import type { ConfigData } from "@/lib/types"
import { MODULE_KEYS, MODULE_NAMES, type ModuleName } from "@/lib/config-state"
import { decodeModuleStates, decodeRotation2d, useTravel, wrapDegrees } from "@/lib/beta-telemetry"
import { sharesEncoderWithMotor } from "@/lib/config-options"
import { angleRatio, cornerOf, type Corner, type DemoNT } from "@/lib/demo-nt"
import { useLive, useNtValue, useRobotState } from "@/components/live/live-context"
import { moduleOrder, useWidgetView, type ModuleStatus, type WidgetSelection } from "@/components/beta/swerve-widget"

/** How a check went. A module can be skipped in the turn check, once its risks are acknowledged. */
export type CheckResult = "pass" | "skip"

/** Where in the config something is set: a module, the physical properties or the swerve drive (gyro). */
export type FixStage = WidgetSelection

/** Open the part of the config that sets what's wrong. */
export type OnFix = (stage: FixStage, problem: string) => void

const CORNERS: Corner[] = MODULE_KEYS
const CORNER_NAMES: Record<Corner, string> = {
  frontleft: "Front left",
  frontright: "Front right",
  backleft: "Back left",
  backright: "Back right",
}
const STAGE_NAMES: Record<FixStage, string> = {
  ...Object.fromEntries(MODULE_KEYS.map((m) => [m, `${MODULE_NAMES[m]} module`])),
  swerve: "Swerve drive",
  physical: "Physical properties",
} as Record<FixStage, string>

/** The module a config puts in a corner, or null if it puts none or more than one there. */
function moduleAt(config: ConfigData, corner: Corner): ModuleName | null {
  const here = MODULE_KEYS.filter((m) => cornerOf(config, m) === corner)
  return here.length === 1 ? here[0] : null
}

function topicsFor(driveName: string, module: ModuleName) {
  const base = `/Mechanisms/${driveName}/modules/${module}`
  return {
    motor: `${base}/azimuth/mechanism/position`,
    // The motor's own encoder, which YAGSL doesn't publish as of 2026.12.18. The mechanism position stands in for it,
    // but that is the absolute encoder when the motor closes its loop on it, as with a CANcoder on a TalonFX or an
    // encoder plugged into the motor controller.
    rotor: `${base}/azimuth/rotor/position`,
    encoder: `${base}/encoder`,
    drive: `${base}/drive/measurement/position`,
  }
}

/**
 * The index of the largest absolute value at or above `min`, or -1. Modules in `skip` are left out: ones an earlier
 * corner already found, which may still be moving from that check.
 */
function biggest(values: (number | undefined)[], min: number, skip: ModuleName[] = []) {
  let best = -1
  values.forEach((v, i) => {
    if (skip.includes(MODULE_KEYS[i])) return
    if (v !== undefined && Math.abs(v) >= min && (best < 0 || Math.abs(v) > Math.abs(values[best]!))) best = i
  })
  return best
}

/** The modules whose corners passed. They're done, so moving one again doesn't affect another corner's check. */
function passedModules(deployed: ConfigData, results: Partial<Record<Corner, CheckResult>>): ModuleName[] {
  return CORNERS.filter((c) => results[c] === "pass").flatMap((c) => moduleAt(deployed, c) ?? [])
}

/**
 * Widget colors: passed corners green, skipped ones amber, the open one highlighted, a problem red. A module that moved while another was
 * being checked (`strays`) is red too: likely an accident, so it doesn't fail the check, but it's worth seeing. One that
 * already passed stays green, as it often still moves while it's let go.
 */
function cornerStatuses(
  deployed: ConfigData,
  results: Partial<Record<Corner, CheckResult>>,
  active?: Corner,
  problem = false,
  strays: ModuleName[] = [],
) {
  const status: Partial<Record<ModuleName, ModuleStatus>> = {}
  for (const corner of CORNERS) {
    const module = moduleAt(deployed, corner)
    if (!module) continue
    const result = results[corner]
    status[module] = result === "pass" ? "pass" : corner === active ? (problem ? "fail" : "active") : (result ?? "idle")
  }
  for (const module of strays) if (status[module] !== "pass") status[module] = "fail"
  return status
}

/** Whether the robot is enabled. The checks only run with it disabled, since they move it by hand. */
function useEnabled() {
  return useRobotState()?.enabled === true
}

/** Shown while the robot is enabled: the checks wait for it to be disabled. */
function DisabledNotice({ demo }: { demo?: DemoNT }) {
  const enabled = useEnabled()
  if (!enabled) return null
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-md border border-amber-600/40 bg-amber-500/10 px-3 py-2">
      <p className="flex items-center gap-2 text-sm text-amber-700 dark:text-amber-400">
        <CircleAlert className="h-4 w-4 shrink-0" /> Disable the robot to run the checks.
      </p>
      {demo && (
        <Button size="sm" variant="outline" className="h-7 bg-transparent" onClick={() => demo.setEnabled(false)}>
          Disable
        </Button>
      )}
    </div>
  )
}

function Value({ label, value, unit, digits = 0 }: { label: string; value: number | undefined; unit: string; digits?: number }) {
  return (
    <span className="whitespace-nowrap font-mono text-xs text-muted-foreground">
      {label}{" "}
      <span className="text-foreground">{value === undefined ? "--" : `${value >= 0 ? "+" : ""}${value.toFixed(digits)}${unit}`}</span>
    </span>
  )
}

/** One test in a list: an icon for how it went, its name and readings, and when open, what to do or what's wrong. */
function TestRow({
  title,
  state,
  values,
  onOpen,
  children,
}: {
  title: string
  state: "pending" | "active" | "pass" | "skip" | "problem"
  values?: ReactNode
  /** Makes the row a button that opens this test. */
  onOpen?: () => void
  children?: ReactNode
}) {
  const Icon =
    state === "pass" ? CircleCheck : state === "skip" ? CircleSlash : state === "problem" ? CircleAlert : state === "active" ? CircleDot : Circle
  const Header = onOpen ? "button" : "div"
  return (
    <li className={cn(!onOpen && "px-3 py-2.5", (state === "active" || state === "problem") && "bg-muted/40")}>
      <Header
        {...(onOpen && { type: "button" as const, onClick: onOpen })}
        className={cn(
          "flex items-center gap-3",
          onOpen &&
            "w-full cursor-pointer px-3 py-2.5 text-left outline-none transition-[background-color] hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
        )}
      >
        <Icon
          className={cn(
            "icon-medium h-4 w-4 shrink-0",
            state === "pass" && "text-green-600 dark:text-green-400",
            state === "skip" && "text-amber-600 dark:text-amber-400",
            state === "problem" && "text-destructive",
            state === "active" && "text-primary",
            state === "pending" && "text-muted-foreground/50",
          )}
        />
        <span className={cn("text-sm font-medium", state === "pending" && "text-muted-foreground")}>{title}</span>
        <span className="ml-auto flex flex-wrap justify-end gap-x-3">{values}</span>
      </Header>
      {children && <div className="mt-2 space-y-2 pl-7">{children}</div>}
    </li>
  )
}

function TestList({ children }: { children: ReactNode }) {
  return <ul className="divide-y divide-border overflow-hidden rounded-md border border-border">{children}</ul>
}

/** What's wrong, and a way back to the step of the config that sets it. */
function Problem({ text, stage, onFix }: { text: string; stage: FixStage; onFix: OnFix }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <p className="text-sm text-destructive">{text}</p>
      <Button size="sm" variant="outline" className="h-7 bg-transparent" onClick={() => onFix(stage, text)}>
        <Pencil className="h-3.5 w-3.5" />
        Edit {STAGE_NAMES[stage]}
      </Button>
    </div>
  )
}

function Actions({ demoLabel, onDemo, onReset, children }: { demoLabel?: string; onDemo?: () => void; onReset: () => void; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap gap-2">
      {onDemo && (
        <Button size="sm" variant="secondary" className="h-7" onClick={onDemo}>
          <Hand className="h-3.5 w-3.5" />
          {demoLabel}
        </Button>
      )}
      <Button size="sm" variant="ghost" className="h-7" onClick={onReset}>
        <RotateCcw className="h-3.5 w-3.5" />
        Retry
      </Button>
      {children}
    </div>
  )
}

/** Skips a check, once `risk`, what goes unchecked and what that can do, is acknowledged. */
export function SkipCheck({ title, risk, onSkip }: { title: string; risk: string; onSkip: () => void }) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button size="sm" variant="ghost" className="h-7">
          <SkipForward className="h-3.5 w-3.5" />
          Skip
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{risk}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Keep checking</AlertDialogCancel>
          <AlertDialogAction onClick={onSkip}>I understand, skip it</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

// ---- Turn each module ----

interface CornerCheckProps {
  corner: Corner
  deployed: ConfigData
  resetKey: number | string
  skip: ModuleName[]
  onPass: () => void
  onProblem: (problem: boolean) => void
  /** Skips this corner. Without it, the check can't be skipped. */
  onSkip?: () => void
  /** The other modules that moved during this check, for the widget. */
  onStray?: (modules: ModuleName[]) => void
  onFix: OnFix
  demo?: DemoNT
}

/** Full turns asked for in the turn check: several turns make the gear ratio check precise. */
const TURNS = 4
const TARGET = 360 * TURNS
/**
 * The gear ratio check. The motor and the absolute encoder measure the same turning, so how far the hand wanders
 * doesn't matter; what's left is backlash, a fixed offset taken up in the first turn, and a degree or so of encoder
 * error. So it compares how far each moved from the end of the first turn to the end, about three turns, and allows
 * 0.2% (about 2°). That tells 26.09:1 from 26:1, which differ by 0.35%.
 */
const RATIO_TOLERANCE = 0.002
/** A ratio this far off shows on the first turn, without waiting for all four. */
const ROUGH_DEGREES = 45
/** How far another module can move before it shows red, and how long a check waits before watching for that. */
const STRAY_DEGREES = 30
const STRAY_GRACE_MS = 1500

/**
 * The modules, other than `module`, whose motor or absolute encoder moved more than STRAY_DEGREES. The readings are
 * taken from STRAY_GRACE_MS after the check opens, so a module still settling from the check before it doesn't count.
 */
function useStrays(motors: (number | undefined)[], encoders: (number | undefined)[], module: ModuleName | null, key: string) {
  const [base, setBase] = useState<number[] | null>(null)
  // No reading yet means it hasn't moved since the check opened.
  const now = [...motors, ...encoders].map((v) => v ?? 0)
  const latest = useRef(now)
  latest.current = now
  useEffect(() => {
    setBase(null)
    const id = setTimeout(() => setBase(latest.current), STRAY_GRACE_MS)
    return () => clearTimeout(id)
  }, [key]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!base) return []
  const moved = (i: number) => Math.abs(now[i] - base[i]) >= STRAY_DEGREES
  return MODULE_KEYS.filter((m, i) => m !== module && (moved(i) || moved(MODULE_KEYS.length + i)))
}

/**
 * How many turns one reading has counted, large, with a bar of TURNS segments that fills as the module turns: easy to
 * watch while turning, so a count running ahead of or behind the other shows early.
 */
function TurnCounter({ label, degrees, problem }: { label: string; degrees: number | undefined; problem: boolean }) {
  const turns = (degrees ?? 0) / 360
  return (
    <div className="min-w-0 flex-1 space-y-1.5">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="font-mono text-3xl font-semibold tabular-nums leading-none">
        {degrees === undefined ? "--" : turns.toFixed(1)}
        <span className="ml-1.5 text-sm font-normal text-muted-foreground">of {TURNS} turns</span>
      </p>
      <div className="flex gap-1" aria-hidden="true">
        {Array.from({ length: TURNS }, (_, i) => (
          <div key={i} className="h-2.5 flex-1 overflow-hidden rounded-sm bg-muted">
            <div
              className={cn("h-full", problem ? "bg-destructive" : "bg-primary")}
              style={{ width: `${Math.max(0, Math.min(1, turns - i)) * 100}%` }}
            />
          </div>
        ))}
      </div>
    </div>
  )
}

function ActiveRotate({ corner, deployed, resetKey, skip, onPass, onProblem, onSkip, onStray, onFix, demo }: CornerCheckProps) {
  const live = useLive()
  const [attempt, setAttempt] = useState(0)
  // Whether the robot publishes the motors' own encoders, so a motor's reading is never its absolute encoder's.
  const separate = MODULE_KEYS.some((m) => typeof live.nt.get(topicsFor(live.driveName, m).rotor) === "number")
  const specs = MODULE_KEYS.flatMap((m) => {
    const t = topicsFor(live.driveName, m)
    return [
      separate
        ? // Rotor rotations to degrees of the module, through the azimuth gear ratio.
          { topic: t.rotor, scale: 360 / angleRatio(deployed, m) }
        : { topic: t.motor, wrap: 1, scale: 360 },
      { topic: t.encoder, wrap: 360 },
    ]
  })
  const travel = useTravel(live.nt, specs, `${corner}-${attempt}-${resetKey}`)
  const motors = MODULE_KEYS.map((_, i) => travel[2 * i])
  const encoders = MODULE_KEYS.map((_, i) => travel[2 * i + 1])
  const mi = biggest(motors, 90, skip)
  const ni = biggest(encoders, 90, skip)
  // The module whose azimuth motor turned, and the module whose absolute encoder turned.
  const moved = mi >= 0 ? MODULE_KEYS[mi] : null
  const encoderOf = ni >= 0 ? MODULE_KEYS[ni] : null
  const expected = moduleAt(deployed, corner)
  // Both readings on one other module: that module is in this corner. Otherwise the readings that matter are this
  // corner's module's.
  const module = moved && moved === encoderOf ? moved : (expected ?? moved ?? encoderOf)
  const at = module ? MODULE_KEYS.indexOf(module) : -1
  const m = at >= 0 ? (motors[at] ?? 0) : 0
  const e = at >= 0 ? (encoders[at] ?? 0) : 0
  // What each counter shows: the sensor that turned, even on another module.
  const motorAt = moved ? MODULE_KEYS.indexOf(moved) : at
  const encoderAt = encoderOf ? MODULE_KEYS.indexOf(encoderOf) : at

  // The readings at the end of the first turn, once backlash is taken up: the precise ratio is measured from here.
  const [anchor, setAnchor] = useState<{ m: number; e: number } | null>(null)
  useEffect(() => setAnchor(null), [attempt, module])
  useEffect(() => {
    if (!anchor && e >= 360) setAnchor({ m, e })
  }, [anchor, e, m])
  const span = anchor ? e - anchor.e : 0
  const ratioError = anchor && span >= 2 * 360 ? (m - anchor.m) / span - 1 : null
  const done = e >= TARGET - 90 && e <= TARGET + 90

  // Both readings are the absolute encoder: the motor controller closes its loop on it and reports it as its position.
  // That's fine, but the motor's reading then says nothing about the motor's own direction.
  const shared = !separate && module !== null && sharesEncoderWithMotor(deployed.modules[module])
  let problem: { text: string; stage: FixStage } | null = null
  const here = CORNER_NAMES[corner].toLowerCase()
  if (moved && moved === encoderOf && moved !== expected) {
    const c = cornerOf(deployed, moved)
    problem = {
      text: deployed.modules[moved].absoluteEncoder.type.endsWith("_attached")
        ? `The robot read this as ${MODULE_NAMES[moved]}, whose location says ${CORNER_NAMES[c].toLowerCase()}. Either that location is wrong, or the two modules' azimuth motor CAN IDs are swapped.`
        : separate
        ? `${MODULE_NAMES[moved]}'s azimuth motor and absolute encoder both turned, so the ${here} module is ${MODULE_NAMES[moved]} in the config, whose location says ${CORNER_NAMES[c].toLowerCase()}.`
        : `The robot read this as ${MODULE_NAMES[moved]}, whose location says ${CORNER_NAMES[c].toLowerCase()}. Either that location is wrong, or the two modules' CAN IDs are swapped: check the absolute encoders' first.`,
      stage: moved,
    }
  } else if (moved && encoderOf && moved !== expected && encoderOf !== expected && expected)
    problem = {
      text: `Wrong azimuth motor and wrong absolute encoder: the motor that turned is ${MODULE_NAMES[moved]}'s and the encoder is ${MODULE_NAMES[encoderOf]}'s. Check the CAN IDs of the ${here} module's motor and encoder.`,
      stage: expected,
    }
  else if (moved && expected && moved !== expected && encoderOf === expected)
    problem = {
      text: `Wrong azimuth motor: the absolute encoder is right, but the motor that turned is the one ${MODULE_NAMES[moved]} uses. Check both modules' azimuth motor CAN IDs.`,
      stage: expected,
    }
  else if (moved && expected && moved !== expected)
    problem = {
      text: `Wrong azimuth motor, and no absolute encoder turned: the motor that turned is the one ${MODULE_NAMES[moved]} uses. Check the ${here} module's azimuth motor CAN ID, and its encoder's type, CAN ID and wiring.`,
      stage: expected,
    }
  else if (moved && encoderOf && encoderOf !== moved)
    problem = {
      text: `Wrong absolute encoder: the azimuth motor is right, but the encoder that turned is the one ${MODULE_NAMES[encoderOf]} uses. Check both modules' absolute encoder CAN IDs.`,
      stage: moved,
    }
  else if (moved === null && encoderOf !== null)
    problem = { text: "Only an absolute encoder turned. Check the azimuth motor's type and CAN ID.", stage: module ?? "frontleft" }
  else if (moved !== null && encoderOf === null && m >= 90)
    problem = { text: "The absolute encoder didn't turn. Check its type, CAN ID and wiring.", stage: moved }
  else if (module && shared && e <= -45) problem = { text: "The absolute encoder reads clockwise. Invert it.", stage: module }
  else if (module && shared && m <= -45)
    problem = {
      text: "The azimuth motor controller reads the absolute encoder backwards. Don't invert the motor: YAGSL 2026.12.18 and older don't give the motor controller absoluteEncoderInverted, so this module needs a newer YAGSL.",
      stage: module,
    }
  else if (module && e <= -45 && m <= -45)
    problem = { text: "Both read clockwise. If you turned it counterclockwise, invert the motor and the encoder.", stage: module }
  else if (module && e <= -45) problem = { text: "The absolute encoder reads clockwise. Invert it.", stage: module }
  else if (module && m <= -45) problem = { text: "The azimuth motor reads clockwise. Invert it.", stage: module }
  else if (module && e >= 315 && Math.abs(m - e) > ROUGH_DEGREES) {
    const measured = Number(((angleRatio(deployed, module) * m) / e).toFixed(2))
    problem = {
      text: `The motor counted ${m.toFixed(0)}° for ${(e / 360).toFixed(1)} turns: an azimuth gear ratio of about ${measured}:1, not ${Number(angleRatio(deployed, module).toFixed(2))}:1.`,
      stage: module,
    }
  } else if (module && done && ratioError !== null && Math.abs(ratioError) > RATIO_TOLERANCE) {
    const configured = angleRatio(deployed, module)
    problem = {
      text: `The motor counted ${(m - anchor!.m).toFixed(1)}° while the absolute encoder turned ${span.toFixed(1)}°: an azimuth gear ratio of ${(configured * (1 + ratioError)).toFixed(2)}:1, not ${configured.toFixed(2)}:1.`,
      stage: module,
    }
  }
  // Stopped partway round its first turn and staying there: the module may bind. A pause after that is just a regrip.
  const [stalled, setStalled] = useState(false)
  const settledAt = `${Math.round(e)}|${Math.round(m)}`
  useEffect(() => {
    setStalled(false)
    if (problem || !moved || e < 90 || e >= 315) return
    const id = setTimeout(() => setStalled(true), 2000)
    return () => clearTimeout(id)
  }, [settledAt, attempt]) // eslint-disable-line react-hooks/exhaustive-deps
  const stuck = !problem && stalled
  const passed = !problem && done && ratioError !== null

  const strays = useStrays(motors, encoders, module, `${corner}-${attempt}-${resetKey}`)
  const strayKey = strays.join()
  // A module whose motor or encoder the problem already names didn't move by accident.
  const accidental = strays.filter((s) => s !== moved && s !== encoderOf && !skip.includes(s))
  useEffect(() => {
    onStray?.(strays)
  }, [strayKey]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (passed) onPass()
  }, [passed, onPass])
  useEffect(() => {
    onProblem(problem !== null || stuck)
  }, [problem !== null || stuck, onProblem]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <TestRow
      title={CORNER_NAMES[corner]}
      state={problem || stuck ? "problem" : "active"}
      values={
        <>
          <Value label="motor" value={motorAt >= 0 ? motors[motorAt] : undefined} unit="°" />
          <Value label="encoder" value={encoderAt >= 0 ? encoders[encoderAt] : undefined} unit="°" />
        </>
      }
    >
      <div className="flex flex-col gap-3 py-1">
        <TurnCounter
          label={encoderOf && encoderOf !== module ? `Absolute encoder (${MODULE_NAMES[encoderOf]}'s)` : "Absolute encoder"}
          degrees={encoderAt >= 0 ? encoders[encoderAt] : undefined}
          problem={problem !== null || stuck}
        />
        <TurnCounter
          label={moved && moved !== module ? `Azimuth motor (${MODULE_NAMES[moved]}'s)` : "Azimuth motor"}
          degrees={motorAt >= 0 ? motors[motorAt] : undefined}
          problem={problem !== null || stuck}
        />
      </div>
      {problem ? (
        <Problem text={problem.text} stage={problem.stage} onFix={onFix} />
      ) : stuck ? (
        <p className="text-sm text-destructive">
          It stopped at {e.toFixed(0)}°. If it won't turn any further, the module is binding: check how it's assembled,
          then retry.
        </p>
      ) : e > TARGET + 90 ? (
        <p className="text-sm text-muted-foreground">More than {TURNS} turns. Retry and stop at {TURNS}.</p>
      ) : (
        <p className="text-sm text-muted-foreground">
          Turn it {TURNS} full turns counterclockwise. Both counts should climb together.
        </p>
      )}
      {accidental.length > 0 && (
        <p className="text-sm text-muted-foreground">
          {accidental.map((s) => MODULE_NAMES[s]).join(" and ")} moved too, shown red. Only turn the {CORNER_NAMES[corner].toLowerCase()} module.
        </p>
      )}
      <Actions demoLabel={`Turn it ${TURNS} times`} onDemo={demo ? () => demo.turnModule(corner, TURNS) : undefined} onReset={() => setAttempt((a) => a + 1)}>
        {onSkip && (
          <SkipCheck
            title={`Skip the ${here} module?`}
            risk="Nothing will have checked its CAN IDs, inversions, location or azimuth gear ratio. If one is wrong, the module can spin out of control when the robot is enabled in the tuning steps. You can come back and turn it any time before then."
            onSkip={onSkip}
          />
        )}
      </Actions>
    </TestRow>
  )
}

function CornerChecks({
  deployed,
  results,
  resetKey,
  onResult,
  onSkip,
  onFix,
  demo,
  Active,
  passText,
}: {
  deployed: ConfigData
  results: Partial<Record<Corner, CheckResult>>
  resetKey: number | string
  onResult: (corner: Corner) => void
  /** Lets corners be checked in any order, by clicking one, or skipped. */
  onSkip?: (corner: Corner) => void
  onFix: OnFix
  demo?: DemoNT
  Active: (props: CornerCheckProps) => ReactNode
  passText: string
}) {
  // The corner clicked, until it passes or is skipped. Otherwise the first one left.
  const [picked, setPicked] = useState<Corner | null>(null)
  const active = picked && results[picked] !== "pass" ? picked : CORNERS.find((c) => results[c] === undefined)
  const [problem, setProblem] = useState(false)
  const [strays, setStrays] = useState<ModuleName[]>([])
  const enabled = useEnabled()
  useEffect(() => setStrays([]), [active])
  useWidgetView({ status: cornerStatuses(deployed, results, active, problem && !enabled, enabled ? [] : strays) })
  return (
    <TestList>
      {CORNERS.map((corner) =>
        corner === active && enabled ? (
          <TestRow key={corner} title={CORNER_NAMES[corner]} state="active" values={<span className="text-xs text-muted-foreground">Paused</span>} />
        ) : corner === active ? (
          <Active
            key={`${corner}-${resetKey}`}
            corner={corner}
            deployed={deployed}
            resetKey={resetKey}
            skip={passedModules(deployed, results)}
            onPass={() => {
              setProblem(false)
              setPicked(null)
              onResult(corner)
            }}
            onSkip={
              onSkip &&
              (() => {
                setProblem(false)
                setPicked(null)
                onSkip(corner)
              })
            }
            onProblem={setProblem}
            onStray={setStrays}
            onFix={onFix}
            demo={demo}
          />
        ) : (
          <TestRow
            key={corner}
            title={CORNER_NAMES[corner]}
            state={results[corner] ?? "pending"}
            values={
              results[corner] && <span className="text-xs text-muted-foreground">{results[corner] === "pass" ? passText : "Skipped"}</span>
            }
            onOpen={onSkip && results[corner] !== "pass" ? () => setPicked(corner) : undefined}
          />
        ),
      )}
    </TestList>
  )
}

export function RotateCheck(props: {
  deployed: ConfigData
  results: Partial<Record<Corner, CheckResult>>
  resetKey: number | string
  onResult: (corner: Corner) => void
  onSkip: (corner: Corner) => void
  onFix: OnFix
  demo?: DemoNT
}) {
  return (
    <div className="space-y-3">
      <DisabledNotice demo={props.demo} />
      <CornerChecks {...props} Active={ActiveRotate} passText="Passed" />
    </div>
  )
}

// ---- Roll each wheel ----

function ActiveWheel({ corner, deployed, resetKey, skip, onPass, onProblem, onFix, demo }: CornerCheckProps) {
  const live = useLive()
  const [attempt, setAttempt] = useState(0)
  const travel = useTravel(
    live.nt,
    MODULE_KEYS.map((m) => ({ topic: topicsFor(live.driveName, m).drive })),
    `${corner}-${attempt}-${resetKey}`,
  )
  const di = biggest(travel, 0.05, skip)
  const moved = di >= 0 ? MODULE_KEYS[di] : null
  const expected = moduleAt(deployed, corner)
  const module = moved ?? expected
  const d = module ? (travel[MODULE_KEYS.indexOf(module)] ?? 0) : 0

  let problem: { text: string; stage: FixStage } | null = null
  if (moved && moved !== expected)
    problem = {
      text: `The ${CORNER_NAMES[corner].toLowerCase()} wheel is ${MODULE_NAMES[moved]} in the config, whose location says ${CORNER_NAMES[cornerOf(deployed, moved)].toLowerCase()}.`,
      stage: moved,
    }
  else if (module && d <= -0.05) problem = { text: "Forward reads negative. Invert the drive motor.", stage: module }
  const passed = !problem && d >= 0.05

  useEffect(() => {
    if (passed) onPass()
  }, [passed, onPass])
  useEffect(() => {
    onProblem(problem !== null)
  }, [problem !== null, onProblem]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <TestRow
      title={CORNER_NAMES[corner]}
      state={problem ? "problem" : "active"}
      values={<Value label="distance" value={module && travel[MODULE_KEYS.indexOf(module)] !== undefined ? d * 100 : undefined} unit=" cm" />}
    >
      {problem ? (
        <Problem text={problem.text} stage={problem.stage} onFix={onFix} />
      ) : (
        <p className="text-sm text-muted-foreground">Roll the wheel forward.</p>
      )}
      <Actions demoLabel="Roll it" onDemo={demo ? () => demo.rollWheel(corner) : undefined} onReset={() => setAttempt((a) => a + 1)} />
    </TestRow>
  )
}

export function WheelCheck(props: {
  deployed: ConfigData
  results: Partial<Record<Corner, CheckResult>>
  resetKey: number | string
  onResult: (corner: Corner) => void
  onFix: OnFix
  demo?: DemoNT
}) {
  return (
    <div className="space-y-3">
      <DisabledNotice demo={props.demo} />
      <CornerChecks {...props} Active={ActiveWheel} passText="Passed" />
    </div>
  )
}

// ---- Rotate the robot ----

export function GyroCheck({
  deployed,
  result,
  resetKey,
  onResult,
  onFix,
  demo,
}: {
  deployed: ConfigData
  result: CheckResult | undefined
  resetKey: number | string
  onResult: () => void
  onFix: OnFix
  demo?: DemoNT
}) {
  const live = useLive()
  const topic = `/Mechanisms/${live.driveName}/gyro`
  const [attempt, setAttempt] = useState(0)
  const [zero, setZero] = useState(0)
  const [turned] = useTravel(live.nt, [{ topic, read: decodeRotation2d, wrap: 2 * Math.PI, scale: 180 / Math.PI }], `${attempt}-${resetKey}`)
  useEffect(() => {
    setZero(decodeRotation2d(live.nt.get(topic)) ?? 0)
  }, [attempt, resetKey, live.nt, topic])
  const enabled = useEnabled()
  const deg = turned ?? 0
  const problem = !enabled && deg <= -45
  const passed = !enabled && deg >= 45

  useEffect(() => {
    if (passed && result !== "pass") onResult()
  }, [passed, result, onResult])
  const order = moduleOrder(deployed)
  useWidgetView({
    status: Object.fromEntries(order.map((m) => [m, result === "pass" ? "pass" : problem ? "fail" : "active"])),
    turnWithGyro: true,
    gyroZero: zero,
  })

  return (
    <div className="space-y-3">
      <DisabledNotice demo={demo} />
      <TestList>
        <TestRow
          title="Gyro"
          state={result === "pass" ? "pass" : problem ? "problem" : "active"}
          values={<Value label="turned" value={turned} unit="°" />}
        >
          {result !== "pass" &&
            (problem ? (
              <Problem text="The gyro reads clockwise. Invert it." stage="swerve" onFix={onFix} />
            ) : (
              <p className="text-sm text-muted-foreground">Rotate the robot a quarter turn counterclockwise.</p>
            ))}
          {result !== "pass" && (
            <Actions demoLabel="Rotate it" onDemo={demo ? () => demo.rotateRobot(90) : undefined} onReset={() => setAttempt((a) => a + 1)} />
          )}
        </TestRow>
      </TestList>
    </div>
  )
}

// ---- Offsets ----

/**
 * An encoder reading as the offset to record: the same angle from 0 to 360, to 3 decimals. YAMS works out the reading of
 * an encoder on the motor controller as the wheel's angle plus the offset it already has, so it can be below 0 or past
 * 360, and REV's SPARKs only take an offset of 0 to 1 rotation.
 */
function offsetFrom(reading: number): number {
  const wrapped = Number((((reading % 360) + 360) % 360).toFixed(3))
  return wrapped === 360 ? 0 : wrapped
}

/** How long the robot gets to use new offsets before the relative encoders are lined up with its wheel angles. */
const LINE_UP_AFTER_MS = 1500

/** With every wheel pointing forward, read each absolute encoder to record as its offset. */
export function OffsetsCheck({
  deployed,
  config,
  recorded,
  skipped,
  onRecord,
  onSkip,
  demo,
}: {
  deployed: ConfigData
  config: ConfigData
  recorded: boolean
  skipped: boolean
  /** Skips the offsets. Left out once they're recorded and checked. */
  onSkip?: () => void
  onRecord: (offsets: Partial<Record<ModuleName, number>>) => void
  demo?: DemoNT
}) {
  const live = useLive()
  const order = moduleOrder(deployed)
  // Each new reading renders this again.
  const raw = useNtValue<Uint8Array>(`/Mechanisms/${live.driveName}/states/current`)
  const readings = order.map((m) => live.nt.get<number>(topicsFor(live.driveName, m).encoder))
  const ready = readings.every((r) => typeof r === "number")
  // The azimuth motor's own encoder as the module's angle. Without rotor/position, the mechanism position is it, unless the
  // motor closes its loop on the absolute encoder.
  const motor = order.map((m) => {
    const t = topicsFor(live.driveName, m)
    const rotor = live.nt.get<number>(t.rotor)
    if (typeof rotor === "number") return (rotor * 360) / angleRatio(deployed, m)
    const mechanism = live.nt.get<number>(t.motor)
    return typeof mechanism === "number" && !sharesEncoderWithMotor(deployed.modules[m]) ? mechanism * 360 : undefined
  })
  // A relative encoder counts from wherever it was, so it's lined up with the wheel's angle here, again after each change
  // of offsets. It then reads 0° with the wheel forward if the offset is right, and follows the wheel from there.
  const latest = useRef<(number | null)[]>([])
  const angles = decodeModuleStates(raw)
  latest.current = order.map((_, i) => (motor[i] !== undefined && angles?.[i] ? motor[i]! - (angles[i].angle * 180) / Math.PI : null))
  const [zeros, setZeros] = useState<(number | null)[]>([])
  const seen = latest.current.every((z) => z !== null)
  const offsets = order.map((m) => config.modules[m].absoluteEncoderOffset).join()
  useEffect(() => {
    setZeros([])
    const id = setTimeout(() => setZeros(latest.current), LINE_UP_AFTER_MS)
    return () => clearTimeout(id)
  }, [offsets, recorded, seen])
  const relative = order.map((_, i) => (motor[i] !== undefined && typeof zeros[i] === "number" ? wrapDegrees(motor[i]! - zeros[i]!) : undefined))
  const enabled = useEnabled()
  const state = skipped ? "skip" : recorded ? "pass" : "active"
  useWidgetView({ status: Object.fromEntries(order.map((m) => [m, state])) })
  return (
    <div className="space-y-3">
      <DisabledNotice demo={demo} />
      {demo && (
        <Button size="sm" variant="secondary" className="h-7" onClick={() => demo.pointForward()}>
          <Hand className="h-3.5 w-3.5" />
          Point the wheels forward
        </Button>
      )}
      <TestList>
        {order.map((m, i) => (
          <TestRow
            key={m}
            title={MODULE_NAMES[m]}
            state={state}
            values={
              <>
                <span className="font-mono text-xs text-muted-foreground">
                  absolute <span className="text-foreground">{typeof readings[i] === "number" ? `${offsetFrom(readings[i] as number).toFixed(3)}°` : "--"}</span>
                </span>
                <span className="font-mono text-xs text-muted-foreground">
                  relative <span className="text-foreground">{relative[i] === undefined ? "--" : `${relative[i]!.toFixed(3)}°`}</span>
                </span>
                <span className="font-mono text-xs text-muted-foreground">
                  offset <span className="text-foreground">{config.modules[m].absoluteEncoderOffset}°</span>
                </span>
              </>
            }
          />
        ))}
      </TestList>
      {ready && motor.some((r) => r === undefined) && (
        <p className="text-sm text-muted-foreground">
          The robot doesn&apos;t send every motor&apos;s relative encoder. That needs a YAGSL newer than 2026.12.18.
        </p>
      )}
      {skipped && (
        <p className="text-sm text-amber-700 dark:text-amber-400">
          Skipped. The robot uses the offsets it was deployed with. You can still record them.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          disabled={!ready || enabled}
          onClick={() => onRecord(Object.fromEntries(order.map((m, i) => [m, offsetFrom(readings[i] as number)])))}
        >
          {recorded ? "Record again" : "Record offsets"}
        </Button>
        {onSkip && (
          <SkipCheck
            title="Skip the wheel offsets?"
            risk="Nothing will have checked that the robot knows which way its wheels point. If an offset is wrong, that wheel points the wrong way, and the robot can drive somewhere you don't expect or fight itself when it's enabled. You can come back and record them any time."
            onSkip={onSkip}
          />
        )}
      </div>
    </div>
  )
}

/** How long the robot gets to use new offsets before a module that isn't at 0° is a problem. */
const ALIGN_AFTER_MS = 3000

/** After deploying the offsets, with the wheels still forward, every module should read about 0°. */
export function AlignCheck({
  deployed,
  results,
  onResult,
  onRecordAgain,
  demo,
}: {
  deployed: ConfigData
  results: Partial<Record<ModuleName, CheckResult>>
  onResult: (module: ModuleName) => void
  onRecordAgain: () => void
  demo?: DemoNT
}) {
  const live = useLive()
  const order = moduleOrder(deployed)
  const raw = useNtValue<Uint8Array>(`/Mechanisms/${live.driveName}/states/current`)
  const states = useMemo(() => decodeModuleStates(raw), [raw])
  const angles = order.map((_, i) => (states?.[i] ? wrapDegrees((states[i].angle * 180) / Math.PI) : undefined))
  const [waited, setWaited] = useState(false)
  useEffect(() => {
    const id = setTimeout(() => setWaited(true), ALIGN_AFTER_MS)
    return () => clearTimeout(id)
  }, [])
  const off = waited ? order.filter((m, i) => results[m] !== "pass" && angles[i] !== undefined && Math.abs(angles[i]!) > 10) : []
  const backwards = order.some((m, i) => results[m] !== "pass" && angles[i] !== undefined && Math.abs(Math.abs(angles[i]!) - 180) <= 20)

  useEffect(() => {
    order.forEach((m, i) => {
      const a = angles[i]
      if (a !== undefined && Math.abs(a) <= 10 && results[m] !== "pass") onResult(m)
    })
  })
  useWidgetView({ status: Object.fromEntries(order.map((m) => [m, results[m] === "pass" ? "pass" : "active"])) })

  return (
    <div className="space-y-3">
      <DisabledNotice demo={demo} />
      <TestList>
        {order.map((m, i) => (
          <TestRow key={m} title={MODULE_NAMES[m]} state={results[m] === "pass" ? "pass" : "active"} values={<Value label="angle" value={angles[i]} unit="°" />} />
        ))}
      </TestList>
      {backwards && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <p className="text-sm text-destructive">A module reads backwards: its bevel gear was on the right when recorded.</p>
          <Button size="sm" variant="outline" className="h-7 bg-transparent" onClick={onRecordAgain}>
            <ArrowLeft className="h-3.5 w-3.5" />
            Record again
          </Button>
        </div>
      )}
      {!backwards && off.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <p className="text-sm text-destructive">
            {off.map((m) => MODULE_NAMES[m]).join(" and ")} should read 0° with the {off.length > 1 ? "wheels" : "wheel"} forward. Check
            that nothing moved, then record again.
          </p>
          <Button size="sm" variant="outline" className="h-7 bg-transparent" onClick={onRecordAgain}>
            <ArrowLeft className="h-3.5 w-3.5" />
            Record again
          </Button>
        </div>
      )}
    </div>
  )
}
