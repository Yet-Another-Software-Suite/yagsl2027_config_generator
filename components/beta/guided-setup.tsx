"use client"

// Guided Setup (beta): the config one question at a time, a whole robot project built in the browser, then a verifier
// that checks the robot live and helps tune it. From Connect on, a swerve widget stays on the right; clicking a module,
// the frame or the center opens that part of the config in an editor under the step. Saving a change sends you back to
// Download and deploy with the new config, and the checks start over. A demo robot can stand in for a real one.

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react"
import Image from "next/image"
import Link from "next/link"
import FileSaver from "file-saver"
import {
  ArrowRight,
  Check,
  Circle,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  Download,
  FilePlus,
  FlaskConical,
  Loader2,
  Lock,
  MessageCircle,
  OctagonX,
  Pause,
  Pencil,
  Play,
  Power,
  RefreshCw,
  RotateCcw,
  Settings,
  Upload,
  X,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Checkbox } from "@/components/ui/checkbox"
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { ThemeToggle } from "@/components/theme-toggle"
import { PrintButton } from "@/components/print-button"
import { ConfigPrintView } from "@/components/config-print-view"
import { SiteFooter } from "@/components/site-footer"
import { GyroConfig } from "@/components/gyro-config"
import { ModuleConfig } from "@/components/module-config"
import { PhysicalProperties } from "@/components/physical-properties"
import { CosineCompensationField } from "@/components/drive-advanced"
import { ProjectControls } from "@/components/beta/project-controls"
import { SwerveAlignAnimation } from "@/components/swerve-align-animation"
import { useToast } from "@/hooks/use-toast"
import { cn } from "@/lib/utils"
import { withBasePath } from "@/lib/base-path"
import type { ConfigData } from "@/lib/types"
import { BLANK_CONFIG, MODULE_KEYS, MODULE_NAMES, type ModuleName, withInversion, withModule } from "@/lib/config-state"
import { sectionProblems } from "@/lib/config-validation"
import { buildZip, configFiles } from "@/lib/zip-utils"
import { configFromDrop, configFromPickedFolder, configFromZip } from "@/lib/config-import"
import { CONFIG_DIR, FRAMEWORKS, type Framework, buildProject, examplesVersion, projectName } from "@/lib/beta-project"
import { DemoNT, cornerOf, type DemoOp } from "@/lib/demo-nt"
import { DemoContext, DemoGyroFault, DemoModuleFaults } from "@/components/beta/demo-breaker"
import { GAIN_KEYS, LiveProvider, swerveTopics, useLive, useNtHas, useNtValue, useRobotState } from "@/components/live/live-context"
import { LiveConnectionCard, RobotStatus, useConnected } from "@/components/live/live-connection"
import { ON_BLOCKS_CHECKLIST, SafetyDialog } from "@/components/live/live-safety"
import { LiveAutoGains } from "@/components/live/live-auto"
import { LiveTunerControls, type TuneMode } from "@/components/live/live-tuner"
import { LiveSwerveWidget, moduleOrder, SwerveWidget, WidgetViewContext, useWidgetView, type WidgetSelection, type WidgetView } from "@/components/beta/swerve-widget"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { BetaDisclaimer, DISCLAIMER_VERSION } from "@/components/beta/beta-disclaimer"
import { Reconnect } from "@/components/beta/reconnect"
import { ReapplyTuned } from "@/components/live/live-reapply"
import { decodeModuleStates, wrapDegrees } from "@/lib/beta-telemetry"
import { AlignCheck, type CheckResult, GyroCheck, OffsetsCheck, RotateCheck, SkipCheck, WheelCheck } from "@/components/beta/beta-checks"

// ---- Stages ----

const STAGES = [
  { id: "start", group: "Configure", title: "Start" },
  { id: "physical", group: "Configure", title: "Module type" },
  { id: "frontleft", group: "Configure", title: "Front left module" },
  { id: "frontright", group: "Configure", title: "Front right module" },
  { id: "backleft", group: "Configure", title: "Back left module" },
  { id: "backright", group: "Configure", title: "Back right module" },
  { id: "swerve", group: "Configure", title: "Gyro" },
  { id: "project", group: "Project", title: "Create project" },
  { id: "connect", group: "Project", title: "Connect" },
  { id: "rotate", group: "Check", title: "Turn each module" },
  // Right after the modules turn the right way: the wheels stay pointed forward, bevel gears left, for rolling them.
  { id: "offsets", group: "Check", title: "Wheel offsets" },
  { id: "wheels", group: "Check", title: "Roll each wheel" },
  { id: "gyro-check", group: "Check", title: "Rotate the robot" },
  { id: "tune-azimuth", group: "Tune", title: "Tune the azimuth" },
  { id: "tune-drive", group: "Tune", title: "Tune the drive" },
  { id: "spin", group: "Tune", title: "Spin test" },
  { id: "finish", group: "Tune", title: "Save and finish" },
] as const

type StageId = (typeof STAGES)[number]["id"]
const GROUPS = ["Configure", "Project", "Check", "Tune"] as const
/** The parts of the config, each marked done on its own, in the order they're filled in. */
const CONFIG_SECTIONS = ["physical", "frontleft", "frontright", "backleft", "backright", "swerve"] as const
type ConfigSection = (typeof CONFIG_SECTIONS)[number]
const isConfigSection = (id: string): id is ConfigSection => (CONFIG_SECTIONS as readonly string[]).includes(id)
/** The step each part of the widget opens while configuring. */
const SELECTION_STAGE: Record<WidgetSelection, StageId> = {
  physical: "physical",
  swerve: "swerve",
  frontleft: "frontleft",
  frontright: "frontright",
  backleft: "backleft",
  backright: "backright",
}
const stageIndex = (id: StageId) => STAGES.findIndex((s) => s.id === id)

// ---- Saved progress ----

interface Progress {
  rotate: Partial<Record<ModuleName, CheckResult>>
  wheels: Partial<Record<ModuleName, CheckResult>>
  gyro?: CheckResult
  offsetsRecorded: boolean
  /** Skipped, with the risk acknowledged, rather than recorded and checked. */
  offsetsSkipped?: boolean
  /** What the recorded offsets depend on (offsetDependencies), so a deploy that leaves it alone keeps them. */
  offsetsFor?: string
  aligned: Partial<Record<ModuleName, CheckResult>>
  azimuthTuned: boolean
  driveTuned: boolean
  spinMatches: boolean
  /** Skipped, with the risk acknowledged. */
  spinSkipped?: boolean
  /** The final config was deployed: the robot came back with the recorded offsets. */
  finalDeployed?: boolean
}

interface BetaState {
  v: 3
  demo: boolean
  framework: Framework
  team: string
  config: ConfigData
  /** The config the robot is running: what the robot code reads, and where the widget draws each module. */
  deployedConfig: ConfigData | null
  /** Counts deploys, so the checks start fresh after each. */
  deployCount: number
  /** The config the demo robot was first deployed with: how the demo robot is built. */
  demoBuiltFrom: ConfigData | null
  /** The demo robot's faults, or null before it is first deployed (it then gets random ones). */
  demoOps: DemoOp[] | null
  /** Counts demo robots, so a new one gets a fresh connection. */
  demoRobot: number
  stage: StageId
  furthest: number
  downloaded: boolean
  deployed: boolean
  /** The parts of the config marked done. */
  configDone: ConfigSection[]
  /** Demo only: the next deploy crashes the robot program at startup. */
  demoCrash?: boolean
  progress: Progress
}

/**
 * What the absolute encoder offsets depend on: each module's absolute encoder (which one, its inversion and gear
 * ratio), where the module is, and the offsets themselves. A fix that changes none of it, such as a motor inversion or
 * the gyro, keeps the recorded offsets.
 */
function offsetDependencies(config: ConfigData) {
  return JSON.stringify(
    MODULE_KEYS.map((m) => {
      const mod = config.modules[m]
      return [mod.absoluteEncoder, mod.absoluteEncoderInverted, mod.absoluteEncoderGearRatio ?? 1, mod.location, mod.absoluteEncoderOffset]
    }),
  )
}

/** Progress after a deploy: the checks start over, but offsets recorded for this config's encoders are kept. */
function progressAfterDeploy(progress: Progress, config: ConfigData): Progress {
  const keep = progress.offsetsRecorded && progress.offsetsFor === offsetDependencies(config)
  return keep ? { ...EMPTY_PROGRESS, offsetsRecorded: true, offsetsFor: progress.offsetsFor, aligned: progress.aligned } : EMPTY_PROGRESS
}

const EMPTY_PROGRESS: Progress = {
  rotate: {},
  wheels: {},
  offsetsRecorded: false,
  aligned: {},
  azimuthTuned: false,
  driveTuned: false,
  spinMatches: false,
}

const INITIAL: BetaState = {
  v: 3,
  demo: false,
  framework: "commands2",
  team: "",
  config: BLANK_CONFIG,
  deployedConfig: null,
  deployCount: 0,
  demoBuiltFrom: null,
  demoOps: null,
  demoRobot: 0,
  stage: "start",
  furthest: 0,
  downloaded: false,
  deployed: false,
  configDone: [],
  progress: EMPTY_PROGRESS,
}

const STATE_KEY = "yagsl-beta-state"
const DISCLAIMER_KEY = "yagsl-beta-disclaimer"

function load<T>(key: string): T | null {
  try {
    const text = window.localStorage.getItem(key)
    return text ? (JSON.parse(text) as T) : null
  } catch {
    return null
  }
}

function save(key: string, value: unknown) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // A private window can refuse storage; progress just isn't remembered.
  }
}

/** The config files that differ between what the robot runs and the config being edited. */
function changedFiles(state: BetaState): string[] {
  if (!state.deployedConfig) return []
  try {
    const before = configFiles(state.deployedConfig)
    const after = configFiles(state.config)
    return Object.keys(after).filter((file) => before[file] !== after[file])
  } catch {
    return []
  }
}

// ---- Small pieces ----

function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T
  options: { value: T; label: string }[]
  onChange: (value: T) => void
  label: string
}) {
  return (
    <div role="group" aria-label={label} className="inline-flex w-fit rounded-[calc(var(--radius)+3px)] border border-border bg-background p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            "flex items-center rounded-sm px-3 py-1 text-sm font-medium transition-colors",
            value === o.value ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

function StageHeading({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="space-y-1">
      <h2 className="text-lg font-semibold">{title}</h2>
      {children && <p className="text-sm text-muted-foreground">{children}</p>}
    </div>
  )
}

function Steps({ children }: { children: ReactNode }) {
  return <ol className="list-decimal space-y-1.5 pl-5 text-sm marker:text-muted-foreground">{children}</ol>
}

function Code({ children }: { children: ReactNode }) {
  return <code className="break-all rounded-sm bg-muted px-1.5 py-0.5 font-mono text-xs">{children}</code>
}

/** The demo's Driver Station, beside the robot's state. */
function DriveStationLine({ demo }: { demo: DemoNT | null }) {
  const state = useRobotState()
  const enabled = state?.enabled === true
  return (
    <div className="flex flex-wrap items-center gap-3">
      <RobotStatus requireUtility />
      {demo && (
        <Button size="sm" variant={enabled ? "destructive" : "default"} className="h-7" onClick={() => demo.setEnabled(!enabled)}>
          <Power className="h-3.5 w-3.5" />
          {enabled ? "Disable" : "Enable"}
        </Button>
      )}
    </div>
  )
}

/** Download the changed config, then confirm it was deployed again. */
function RedeployPanel({
  config,
  changed,
  demo,
  onDeployed,
}: {
  config: ConfigData
  changed: string[]
  demo: DemoNT | null
  onDeployed: () => void
}) {
  const { toast } = useToast()
  const [downloaded, setDownloaded] = useState(false)
  const download = async () => {
    try {
      FileSaver.saveAs(await buildZip(config), "swerve-config.zip")
      setDownloaded(true)
    } catch (error) {
      toast({ title: "Couldn't build the config", description: error instanceof Error ? error.message : String(error), variant: "destructive" })
    }
  }
  return (
    <div className="space-y-3 rounded-md border border-border p-4">
      <p className="text-sm">
        Changed: <span className="font-mono text-xs">{changed.join(", ")}</span>
      </p>
      <Steps>
        <li>Download the config.</li>
        <li>
          Replace the files in <Code>{CONFIG_DIR}</Code> with it.
        </li>
        <li>Deploy again.</li>
      </Steps>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" className="bg-transparent" onClick={download}>
          <Download className="h-4 w-4" />
          Download config
        </Button>
        <Button size="sm" disabled={!downloaded && !demo} onClick={onDeployed}>
          <RefreshCw className="h-4 w-4" />
          Deployed
        </Button>
      </div>
    </div>
  )
}

/** The live tuning of one motor. */
function TuneStage({
  mode,
  demo,
  onSaved,
  extra,
  advanced,
  wheelDiameterInches,
}: {
  mode: TuneMode
  demo: DemoNT | null
  /** From the config, so tuning doesn't ask for it again. */
  wheelDiameterInches?: number
  onSaved: (gains: Record<string, number>) => void
  extra?: ReactNode
  /** Config settings for this step, in one collapsed Advanced section. */
  advanced?: ReactNode
}) {
  const live = useLive()
  const t = swerveTopics(live.driveName)
  const running = useNtValue<boolean>(t.command)
  const on = useNtValue<boolean>(t[mode].enabled)
  const state = useRobotState()
  const ready = state !== null && state.enabled && state.mode === "utility" && !state.eStop
  const [safety, setSafety] = useState(false)
  // The feedforward only acts with a motion profile, so it's left alone unless turned on under Advanced.
  const [feedforward, setFeedforward] = useState(false)
  useWidgetView({ showDesired: true, status: Object.fromEntries(MODULE_KEYS.map((m) => [m, on ? "active" : "idle"])) })

  const start = () => {
    if (!running) live.nt.set(t.command, true)
    live.nt.set(t.autoalignEnabled, false)
    live.nt.set(t.drive.inplace, false)
    live.nt.set(t.drive.velocity, 0)
    live.nt.set(t.drive.voltageEnabled, false)
    live.nt.set(t.azimuth.voltageEnabled, false)
    if (mode === "azimuth") {
      live.nt.set(t.drive.enabled, false)
      live.nt.set(t.azimuth.angle, 0)
    } else live.nt.set(t.azimuth.enabled, false)
    live.nt.set(t[mode].enabled, true)
  }
  const tryStart = () => (live.safetyConfirmed || demo ? start() : setSafety(true))
  const pause = () => {
    live.nt.set(t.drive.velocity, 0)
    live.nt.set(t.drive.inplace, false)
    live.nt.set(t[mode].enabled, false)
  }
  const saveGains = () => {
    const gains = Object.fromEntries(GAIN_KEYS.map((k) => [k, Number((live.nt.get<number>(t[mode].gain(k)) ?? 0).toPrecision(6))]))
    live.stopAll()
    onSaved(gains)
  }

  return (
    <div className="space-y-4">
      <p className="flex items-center gap-2 text-sm text-amber-700 dark:text-amber-400">
        <CircleAlert className="h-4 w-4 shrink-0" /> Robot on blocks, every wheel clear.
      </p>
      <DriveStationLine demo={demo} />
      <div className="flex flex-wrap items-center gap-2">
        {on ? (
          <Button size="sm" variant="outline" className="bg-transparent" onClick={pause}>
            <Pause className="h-4 w-4" />
            Pause
          </Button>
        ) : (
          <Button size="sm" disabled={!ready} onClick={tryStart}>
            <Play className="h-4 w-4" />
            Start {mode} tuning
          </Button>
        )}
        <Button size="sm" variant="destructive" disabled={!running} onClick={live.stopAll}>
          <OctagonX className="h-4 w-4" />
          Stop
        </Button>
      </div>
      <LiveTunerControls mode={mode} wheelDiameterInches={wheelDiameterInches} feedforward={feedforward} auto={false} />
      {extra}
      <Button onClick={saveGains}>
        <Check className="h-4 w-4" />
        Keep these gains
      </Button>
      <Collapsible className="border-t border-border pt-4">
        <CollapsibleTrigger className="group flex w-full items-center gap-2 text-sm font-medium text-muted-foreground hover:text-foreground">
          <ChevronRight className="icon-medium h-4 w-4 motion-safe:transition-transform group-data-[state=open]:rotate-90" aria-hidden="true" />
          Advanced
        </CollapsibleTrigger>
        <CollapsibleContent className="mt-4 space-y-6">
          <div>
            <h4 className="mb-3 text-sm font-medium text-muted-foreground">Auto</h4>
            <LiveAutoGains mode={mode} wheelDiameterInches={wheelDiameterInches} feedforward={feedforward} />
          </div>
          <div>
            <h4 className="mb-3 text-sm font-medium text-muted-foreground">Feedforward</h4>
            <div className="flex items-center space-x-2">
              <Checkbox
                id={`${mode}-tune-feedforward`}
                aria-describedby={`${mode}-tune-feedforward-description`}
                checked={feedforward}
                onCheckedChange={(checked) => setFeedforward(checked === true)}
              />
              <Label htmlFor={`${mode}-tune-feedforward`} className="cursor-pointer">
                Tune the feedforward (s, v and a)
              </Label>
            </div>
            <p id={`${mode}-tune-feedforward-description`} className="mt-2 max-w-prose text-sm text-muted-foreground">
              The feedforward only acts when the {mode} follows a motion profile, so it&apos;s off by default and Auto
              above only works out the feedback. Turn it on to see the feedforward gains and have Auto set them too.
            </p>
          </div>
          {advanced}
        </CollapsibleContent>
      </Collapsible>
      <SafetyDialog
        open={safety}
        onOpenChange={setSafety}
        title="Before the modules move"
        intro="Live tuning sends what you type straight to the motors. Check each of these:"
        items={ON_BLOCKS_CHECKLIST}
        confirmLabel="Everything is clear, start"
        onConfirm={() => {
          live.setSafetyConfirmed(true)
          start()
        }}
      />
    </div>
  )
}

/** How fast each wheel drives in the spin test, in meters per second. */
const SPIN_SPEED = 0.1

/**
 * Its own step after drive tuning: every module spins the robot in place on the blocks, and the real modules are
 * compared with the widget. A module that doesn't match sends the user back to the checks.
 */
function SpinStage({
  demo,
  deployed,
  answered,
  skipped,
  onAnswer,
  onSkip,
  onWrong,
}: {
  demo: DemoNT | null
  deployed: ConfigData
  answered: boolean
  skipped: boolean
  onAnswer: (matches: boolean) => void
  onSkip: () => void
  /** The robot's own readings don't match what it asked for, whatever was answered. */
  onWrong: () => void
}) {
  const live = useLive()
  const t = swerveTopics(live.driveName)
  const driveOn = useNtValue<boolean>(t.drive.enabled)
  const inPlace = useNtValue<boolean>(t.drive.inplace)
  const state = useRobotState()
  const ready = state !== null && state.enabled && state.mode === "utility" && !state.eStop
  const [safety, setSafety] = useState(false)
  const spinning = driveOn && inPlace
  // The robot's own check, before asking: every module at the angle it was sent to, driving the way it was told.
  const current = decodeModuleStates(useNtValue<Uint8Array>(`/Mechanisms/${live.driveName}/states/current`))
  const desired = decodeModuleStates(useNtValue<Uint8Array>(`/Mechanisms/${live.driveName}/states/desired`))
  const [settled, setSettled] = useState(false)
  useEffect(() => {
    setSettled(false)
    if (!spinning) return
    const id = setTimeout(() => setSettled(true), 3000)
    return () => clearTimeout(id)
  }, [spinning])
  const readings = moduleOrder(deployed).flatMap((m, i) =>
    current?.[i] && desired?.[i]
      ? [{ name: MODULE_NAMES[m], off: Math.abs(wrapDegrees(((current[i].angle - desired[i].angle) * 180) / Math.PI)), reversed: Math.abs(desired[i].velocity) > 0.01 && current[i].velocity / desired[i].velocity < -0.25 }]
      : [],
  )
  const checking = spinning && settled
  const away = checking ? readings.filter((r) => r.off > 90).map((r) => r.name) : []
  const short = checking ? readings.filter((r) => r.off > 15 && r.off <= 90).map((r) => r.name) : []
  const reversed = checking ? readings.filter((r) => r.off <= 15 && r.reversed).map((r) => r.name) : []
  const wrong = away.length + short.length + reversed.length > 0
  // Every module is set up alike, so when only a few are wrong, it's likely those modules themselves.
  const few = wrong && (away.length + short.length + reversed.length) * 2 < readings.length
  useEffect(() => {
    if (wrong && answered) onWrong()
  }, [wrong, answered]) // eslint-disable-line react-hooks/exhaustive-deps
  useWidgetView({ showDesired: true, showCurrents: true, status: Object.fromEntries(MODULE_KEYS.map((m) => [m, spinning ? "active" : "idle"])) })

  const spin = () => {
    live.nt.set(t.command, true)
    live.nt.set(t.autoalignEnabled, false)
    live.nt.set(t.drive.voltageEnabled, false)
    live.nt.set(t.azimuth.voltageEnabled, false)
    live.nt.set(t.azimuth.enabled, false)
    live.nt.set(t.drive.enabled, true)
    live.nt.set(t.drive.inplace, true)
    live.nt.set(t.drive.velocity, SPIN_SPEED)
  }
  const trySpin = () => (live.safetyConfirmed || demo ? spin() : setSafety(true))

  return (
    <div className="space-y-4">
      <p className="flex items-center gap-2 text-sm text-amber-700 dark:text-amber-400">
        <CircleAlert className="h-4 w-4 shrink-0" /> Robot on blocks, every wheel clear.
      </p>
      <DriveStationLine demo={demo} />
      <div className="flex flex-wrap items-center gap-2">
        {spinning ? (
          <Button size="sm" variant="outline" className="bg-transparent" onClick={live.stopAll}>
            <Pause className="h-4 w-4" />
            Stop
          </Button>
        ) : (
          <Button size="sm" disabled={!ready} onClick={trySpin}>
            <RotateCcw className="h-4 w-4" />
            Spin at {SPIN_SPEED}m/s
          </Button>
        )}
        {answered && !wrong && (
          <span className="flex items-center gap-1.5 text-sm text-green-700 dark:text-green-400">
            <CircleCheck className="h-4 w-4" /> Matches
          </span>
        )}
        {!answered && !skipped && (
          <SkipCheck
            title="Skip the spin test?"
            risk="Nothing will have checked that the modules work together. If one points or drives the wrong way, the robot can lurch, fight itself or drive somewhere you don't expect the first time it's on the ground. You can come back and run it any time."
            onSkip={onSkip}
          />
        )}
      </div>
      {skipped && <p className="text-sm text-amber-700 dark:text-amber-400">Skipped. You can still run it.</p>}
      <p className="text-sm text-muted-foreground">
        If one module doesn&apos;t do what the others do, it&apos;s probably something physical: a loose wire or connector, a slipped
        encoder magnet, a loose gear or belt, or a module put together differently. If most of them are wrong, it&apos;s probably the
        config.
      </p>
      <p className="text-sm text-muted-foreground">
        The bars beside each module are its stator current in amps: <span className="font-mono">D</span> for the drive motor and{" "}
        <span className="font-mono">A</span> for the azimuth. They should all look alike. One that turns amber stands out from the
        others.
      </p>
      {wrong && (
        <div role="alert" className="space-y-2 rounded-md border border-destructive/50 bg-destructive/5 p-3">
          <p className="flex items-center gap-2 text-sm font-medium text-destructive">
            <CircleAlert className="h-4 w-4 shrink-0" /> The robot isn&apos;t spinning in place. Stop it.
          </p>
          {away.length > 0 && (
            <p className="text-sm">
              {away.join(", ")}: pointing away from the target. The azimuth motor turns the wrong way for its encoder and pushes the
              wheel to the opposite angle. {few ? "Compare its azimuth motor inversion with the others'." : "Flip its azimuth motor inversion."}
            </p>
          )}
          {short.length > 0 && (
            <p className="text-sm">
              {short.join(", ")}: not reaching the target angle. {away.length > 0 ? "Likely the same cause." : "Check the azimuth gains, and that the module turns freely."}
            </p>
          )}
          {reversed.length > 0 && <p className="text-sm">{reversed.join(", ")}: driving backwards. {few ? "Compare its drive motor inversion with the others'." : "Flip its drive motor inversion."}</p>}
          {few && (
            <p className="text-sm font-medium">
              The other modules are fine, so first look for something physical on this one, or a setting that isn&apos;t the same as theirs.
            </p>
          )}
          <Button size="sm" variant="outline" className="bg-transparent" onClick={() => onAnswer(false)}>
            Check the modules
          </Button>
        </div>
      )}
      {spinning && settled && !wrong && !answered && (
        <div className="space-y-2 rounded-md border border-border p-3">
          <p className="text-sm font-medium">Does every real module turn and drive like the widget?</p>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" className="bg-transparent" onClick={() => onAnswer(true)}>
              Yes
            </Button>
            <Button size="sm" variant="outline" className="bg-transparent" onClick={() => onAnswer(false)}>
              No
            </Button>
          </div>
        </div>
      )}
      <SafetyDialog
        open={safety}
        onOpenChange={setSafety}
        title="Before the modules move"
        intro="The spin test drives every wheel. Check each of these:"
        items={ON_BLOCKS_CHECKLIST}
        confirmLabel="Everything is clear, start"
        onConfirm={() => {
          live.setSafetyConfirmed(true)
          spin()
        }}
      />
    </div>
  )
}

/**
 * The last deploy, checked: after "I've deployed it", wait for the robot program to restart (the connection drops and
 * comes back), then compare each module's absoluteEncoderOffset tuning entry, which starts at the deployed offset, with
 * the recorded one. Waiting for the restart matters: the offsets sent live already match before any deploy.
 */
function FinalDeployCheck({
  config,
  driveName,
  demo,
  confirmed,
  onDeployed,
  onConfirmed,
}: {
  config: ConfigData
  driveName: string
  demo: DemoNT | null
  confirmed: boolean
  onDeployed: () => void
  onConfirmed: () => void
}) {
  const live = useLive()
  const connected = useConnected()
  type Phase = "idle" | "restarting" | "checking" | "mismatch" | "missing"
  const [phase, setPhase] = useState<Phase>("idle")
  const [mismatches, setMismatches] = useState<string[]>([])
  const dropped = useRef(false)
  const offsetTopic = (m: ModuleName) => `/Tuning/${driveName}/modules/${m}/absoluteEncoderOffset`

  useEffect(() => {
    if (phase !== "restarting") return
    if (!connected) dropped.current = true
    else if (dropped.current) setPhase("checking")
  }, [phase, connected])

  useEffect(() => {
    if (phase !== "checking") return
    const started = Date.now()
    const id = setInterval(() => {
      const values = MODULE_KEYS.map((m) => live.nt.get<number>(offsetTopic(m)))
      if (values.every((v) => typeof v === "number")) {
        clearInterval(id)
        const wrong = MODULE_KEYS.flatMap((m, i) => {
          const expected = config.modules[m].absoluteEncoderOffset
          return Math.abs((values[i] as number) - expected) > 0.01
            ? [`${MODULE_NAMES[m]} reads ${(values[i] as number).toFixed(2)}°, recorded ${expected.toFixed(2)}°`]
            : []
        })
        setMismatches(wrong)
        if (wrong.length === 0) {
          setPhase("idle")
          onConfirmed()
        } else setPhase("mismatch")
      } else if (Date.now() - started > 10_000) {
        clearInterval(id)
        setPhase("missing")
      }
    }, 500)
    return () => clearInterval(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase])

  const start = () => {
    dropped.current = false
    setPhase("restarting")
    onDeployed()
  }

  if (confirmed && phase === "idle") {
    return (
      <div className="space-y-2 rounded-md border border-green-600/40 bg-green-600/5 p-4">
        <p className="flex items-center gap-2 font-semibold text-green-700 dark:text-green-400">
          <CircleCheck className="icon-semibold h-5 w-5" /> Deployed. Your swerve drive is set up.
        </p>
        <p className="text-sm text-muted-foreground">The robot came back with the offsets you recorded.</p>
      </div>
    )
  }
  return (
    <div className="space-y-3 rounded-md border border-border p-4">
      <p className="text-sm font-semibold">Check the deploy</p>
      {phase === "idle" && (
        <>
          <p className="text-sm text-muted-foreground">
            Deploy the config or the new project, then press the button. Guided Setup waits for the robot program to
            restart and checks it uses your offsets.
          </p>
          <Button size="sm" onClick={start}>
            <CircleCheck className="h-4 w-4" />
            I&apos;ve deployed it
          </Button>
        </>
      )}
      {phase === "restarting" && (
        <div className="flex flex-wrap items-center gap-3">
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 motion-safe:animate-spin" /> Waiting for the robot program to restart...
          </p>
          <Button size="sm" variant="ghost" onClick={() => setPhase("checking")}>
            It already restarted
          </Button>
        </div>
      )}
      {phase === "checking" && (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 motion-safe:animate-spin" /> Reading the robot&apos;s offsets...
        </p>
      )}
      {phase === "mismatch" && (
        <>
          <p className="flex items-start gap-2 text-sm text-destructive">
            <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" /> The robot&apos;s offsets aren&apos;t the ones you
            recorded, so it may still run the old config. Deploy again.
          </p>
          <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
            {mismatches.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
          <Button size="sm" variant="outline" className="bg-transparent" onClick={start}>
            I&apos;ve deployed it again
          </Button>
        </>
      )}
      {phase === "missing" && (
        <>
          <p className="flex items-start gap-2 text-sm text-amber-700 dark:text-amber-400">
            <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" /> The robot doesn&apos;t publish its absolute encoder
            offsets, so the deploy can&apos;t be checked here. That needs a YAMS with each module&apos;s
            absoluteEncoderOffset tuning entry.
          </p>
          <Button size="sm" variant="outline" className="bg-transparent" onClick={() => setPhase("checking")}>
            Check again
          </Button>
        </>
      )}
    </div>
  )
}

/**
 * After a deploy, the robot program crashing at startup: never connecting, connecting and dropping again and again (the
 * program restarting), or connecting with no swerve drive. YAGSL doesn't check the devices; a vendor library throws an
 * exception for a CAN ID, CAN bus, motor controller or gyroscope type that doesn't match the robot, which the checks
 * before Create project can't see.
 */
function CrashHelp({
  connected,
  attempting,
  drivePublished,
  driveName,
  onReview,
}: {
  connected: boolean
  attempting: boolean
  drivePublished: boolean
  driveName: string
  onReview: () => void
}) {
  const [now, setNow] = useState(() => Date.now())
  const [startedAt] = useState(() => Date.now())
  const [connectedAt, setConnectedAt] = useState<number | null>(null)
  const [drops, setDrops] = useState(0)
  const wasConnected = useRef(false)

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [])
  useEffect(() => {
    if (connected && !wasConnected.current) setConnectedAt(Date.now())
    if (!connected && wasConnected.current) setDrops((d) => d + 1)
    wasConnected.current = connected
  }, [connected])

  const restarting = drops >= 2
  const neverConnected = attempting && !connected && drops === 0 && now - startedAt > 10_000
  const noDrive = connected && !drivePublished && connectedAt !== null && now - connectedAt > 6_000
  if (!restarting && !neverConnected && !noDrive) {
    return connected && !drivePublished ? (
      <p className="text-sm text-muted-foreground">Waiting for the swerve drive...</p>
    ) : null
  }
  const what = restarting
    ? "The robot program keeps restarting."
    : neverConnected
      ? "The robot program isn't answering. It may have crashed as it started."
      : `The robot program is running, but there's no swerve drive at /Mechanisms/${driveName}.`
  return (
    <div className="space-y-3 rounded-md border border-destructive/40 bg-destructive/5 p-4">
      <p className="flex items-start gap-2 text-sm font-semibold text-destructive">
        <CircleAlert className="mt-0.5 h-4 w-4 shrink-0" /> {what}
      </p>
      <p className="text-sm">
        YAGSL builds whatever the config describes. When it doesn&apos;t match the robot, the vendor library throws an
        exception and the robot program stops. The Driver Station&apos;s messages show the exception, which names the
        device. Most often it&apos;s one of these:
      </p>
      <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
        <li>You may have configured a CAN ID that belongs to a different motor controller, absolute encoder or gyroscope.</li>
        <li>You may have configured a CAN ID that no motor controller, absolute encoder or gyroscope on the robot has.</li>
        <li>Your motor controller, absolute encoder or gyroscope may be on a different CAN bus than the one you configured.</li>
        <li>You may have configured the wrong motor controller, absolute encoder or gyroscope type.</li>
      </ul>
      {!neverConnected || connected ? null : (
        <p className="text-xs text-muted-foreground">If the Driver Station shows no robot code at all, check the deploy finished.</p>
      )}
      <Button size="sm" variant="outline" className="bg-transparent" onClick={onReview}>
        <Pencil className="h-3.5 w-3.5" />
        Review the config
      </Button>
    </div>
  )
}

/** The first step: upload the config you have (a zip or a folder, dropped or picked), or create a new one. */
function StartStage({ onLoad, onNew }: { onLoad: (loading: Promise<ConfigData>, name: string) => void; onNew: () => void }) {
  const [dragging, setDragging] = useState(false)
  const zipInput = useRef<HTMLInputElement>(null)
  const folderInput = useRef<HTMLInputElement>(null)
  return (
    <div className="space-y-6">
      <StageHeading title="Start">Use the config you have, or create a new one.</StageHeading>
      <div className="grid gap-4 sm:grid-cols-2">
        <div
          onDragOver={(e) => {
            e.preventDefault()
            setDragging(true)
          }}
          // Moving over the text or the button inside isn't leaving.
          onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setDragging(false)}
          onDrop={(e) => {
            e.preventDefault()
            setDragging(false)
            const name = e.dataTransfer.files?.[0]?.name ?? "your config"
            onLoad(configFromDrop(e.dataTransfer), name)
          }}
          data-dropzone
          className={cn(
            "flex flex-col items-center justify-center gap-3 rounded-md border-2 border-dashed p-6 text-center transition-colors",
            dragging ? "border-primary bg-primary/10" : "border-border",
          )}
        >
          <Upload className="h-8 w-8 text-muted-foreground" />
          <div className="space-y-1">
            <p className="text-sm font-semibold">Upload your config</p>
            <p className="text-sm text-muted-foreground">
              Drop a config zip here, or the swerve folder, the deploy folder or your whole robot project
            </p>
          </div>
          <div className="flex flex-wrap justify-center gap-2">
            <Button variant="outline" className="bg-transparent" onClick={() => zipInput.current?.click()}>
              Select a zip
            </Button>
            <Button variant="outline" className="bg-transparent" onClick={() => folderInput.current?.click()}>
              Select a folder
            </Button>
          </div>
          <input
            ref={zipInput}
            type="file"
            accept=".zip"
            className="hidden"
            data-input="zip"
            onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ""
              if (file) onLoad(configFromZip(file), file.name)
            }}
          />
          <input
            ref={folderInput}
            type="file"
            className="hidden"
            data-input="folder"
            // Not in React's types, but every current browser picks a folder with it.
            {...({ webkitdirectory: "" } as Record<string, string>)}
            onChange={(e) => {
              const files = e.target.files
              const name = files?.[0]?.webkitRelativePath.split("/")[0] || "the folder"
              if (files && files.length > 0) onLoad(configFromPickedFolder(files), name)
              e.target.value = ""
            }}
          />
        </div>
        <div className="flex flex-col items-center justify-center gap-3 rounded-md border-2 border-border p-6 text-center">
          <FilePlus className="h-8 w-8 text-muted-foreground" />
          <div className="space-y-1">
            <p className="text-sm font-semibold">Create a new config</p>
            <p className="text-sm text-muted-foreground">Answer each question, one step at a time</p>
          </div>
          <Button onClick={onNew}>
            Create a new config
            <ArrowRight className="h-4 w-4" />
          </Button>
        </div>
      </div>
    </div>
  )
}

/** One part of the config, opened from the widget: a module, the physical properties or the swerve drive. */
function EditPane({
  selection,
  config,
  deployed,
  problem,
  demo,
  onSave,
  onCancel,
}: {
  selection: WidgetSelection
  config: ConfigData
  deployed: ConfigData
  problem: string | null
  demo: DemoNT | null
  onSave: (config: ConfigData) => void
  onCancel: () => void
}) {
  const [draft, setDraft] = useState(config)
  const [confirm, setConfirm] = useState(false)
  const changed = JSON.stringify(draft) !== JSON.stringify(config)
  // Demo faults toggled in this pane: they change the demo robot at once, Cancel undoes them, and Save keeps them
  // without asking, since the config stays the same.
  const faultsNow = () =>
    demo ? JSON.stringify([MODULE_KEYS.map((c) => demo.faultsAt(c)), demo.gyroInverted()]) : ""
  const [faultsAtOpen] = useState(faultsNow)
  const [faultOps, setFaultOps] = useState<DemoOp[]>([])
  const faultsChanged = faultOps.length > 0 && faultsNow() !== faultsAtOpen
  const onToggle = (op: DemoOp) => setFaultOps((ops) => [...ops, op])
  const cancel = () => {
    // Each fault toggle undoes itself, so toggling again, last first, puts the robot back.
    if (demo) for (const op of [...faultOps].reverse()) demo.change(op)
    onCancel()
  }
  const save = () => (changed ? setConfirm(true) : onCancel())
  // While the demo robot has an inversion fault, that inversion is greyed out: the fault is cleared instead.
  const demoFaults = demo && selection !== "physical" && selection !== "swerve" ? demo.faultsAt(cornerOf(deployed, selection)) : null
  const lockedInversions = {
    drive: demoFaults?.driveInverted,
    angle: demoFaults?.motorInverted,
    encoder: demoFaults?.encoderInverted,
  }
  const title =
    selection === "physical" ? "Physical properties" : selection === "swerve" ? "Swerve drive" : `${MODULE_NAMES[selection]} module`

  return (
    <div data-pane="editor" className="space-y-4 rounded-md border border-border p-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-base font-semibold">{title}</h3>
        <Button size="icon" variant="ghost" className="h-7 w-7" onClick={cancel} aria-label="Cancel">
          <X className="h-4 w-4" />
        </Button>
      </div>
      {problem && <p className="text-sm text-destructive">{problem}</p>}
      {selection === "physical" ? (
        <PhysicalProperties
          config={draft.physicalproperties}
          onChange={(updated, picked) => setDraft({ ...draft, physicalproperties: updated, modules: withInversion(draft.modules, picked) })}
        />
      ) : selection === "swerve" ? (
        <div className="space-y-6">
          <GyroConfig config={draft.swervedrive} onChange={(updated) => setDraft({ ...draft, swervedrive: updated })} />
          {demo && <DemoGyroFault demo={demo} onToggle={onToggle} />}
        </div>
      ) : (
        <div className="space-y-4">
          <ModuleConfig
            moduleName={MODULE_NAMES[selection]}
            sharedGearing={draft.physicalproperties.gearing}
            config={draft.modules[selection]}
            onChange={(updated) => setDraft(withModule(draft, selection, updated))}
            compact
            lockedInversions={lockedInversions}
          />
          {demo && <DemoModuleFaults demo={demo} corner={cornerOf(deployed, selection)} onToggle={onToggle} />}
        </div>
      )}
      <div className="flex justify-end gap-2 border-t border-border pt-3">
        <Button variant="outline" className="bg-transparent" onClick={cancel}>
          Cancel
        </Button>
        <Button disabled={!changed && !faultsChanged} onClick={save}>
          Save
        </Button>
      </div>
      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Do you want to apply it?</AlertDialogTitle>
            <AlertDialogDescription>
              You'll download and deploy the project again with this change, and the checks start over.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>No</AlertDialogCancel>
            <AlertDialogAction onClick={() => onSave(draft)}>Yes, apply it</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

// ---- The page ----

export function GuidedSetup() {
  const [accepted, setAccepted] = useState<boolean | null>(null)
  const [state, setState] = useState<BetaState | null>(null)
  const demoRef = useRef<DemoNT | null>(null)

  useEffect(() => {
    setAccepted(load<string>(DISCLAIMER_KEY) === DISCLAIMER_VERSION)
    const saved = load<BetaState>(STATE_KEY)
    setState(saved && saved.v === 3 ? { ...INITIAL, ...saved, progress: { ...EMPTY_PROGRESS, ...saved.progress } } : INITIAL)
  }, [])

  useEffect(() => {
    if (state) save(STATE_KEY, state)
  }, [state])

  if (state && state.demo && !demoRef.current)
    demoRef.current = new DemoNT(state.demoOps, (demoOps) => setState((s) => (s ? { ...s, demoOps } : s)))
  const demo = state?.demo ? demoRef.current : null
  // The demo robot runs while it's shown.
  useEffect(() => {
    if (!demo) return
    demo.start()
    return () => demo.stop()
  }, [demo])

  return (
    <div className="guided-setup min-h-screen bg-background">
      <header className="border-b border-border bg-background">
        <div className="container mx-auto px-4 py-4 md:py-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3">
              <Image
                src={withBasePath("/yagsl-logo.png")}
                alt="YAGSL logo"
                width={48}
                height={48}
                className="h-10 w-10 md:h-12 md:w-12"
                style={{ imageRendering: "pixelated" }}
              />
              <div>
                <h1 className="flex items-center gap-2 font-pixel text-[11px] leading-relaxed text-primary md:text-sm">
                  Guided Setup
                  <span className="rounded-sm bg-primary/15 px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider">Beta</span>
                </h1>
                <p className="mt-1 font-mono text-[11px] uppercase tracking-widest text-muted-foreground md:text-xs">
                  Configure, deploy and verify your swerve drive
                </p>
              </div>
            </div>
            <div className="no-print flex flex-wrap items-center gap-2">
              <Button variant="outline" size="sm" className="bg-transparent" asChild>
                <Link href="/">
                  <Settings className="h-4 w-4" />
                  Back to Config
                </Link>
              </Button>
              <Button variant="outline" size="sm" className="bg-transparent" asChild>
                <a href="https://discord.gg/yass" target="_blank" rel="noopener noreferrer">
                  <MessageCircle className="h-4 w-4" />
                  Need Help?
                </a>
              </Button>
              {accepted && state && <PrintButton />}
              <ThemeToggle />
            </div>
          </div>
        </div>
      </header>
      <div className="yass-stripe no-print" aria-hidden />
      <main className="container mx-auto px-4 py-4 pb-20 md:py-8 print:max-w-none print:p-0">
        {accepted === null || state === null ? (
          <div className="flex justify-center p-12">
            <Loader2 className="h-6 w-6 motion-safe:animate-spin" />
          </div>
        ) : !accepted ? (
          <BetaDisclaimer
            onAccept={() => {
              save(DISCLAIMER_KEY, DISCLAIMER_VERSION)
              setAccepted(true)
              window.scrollTo({ top: 0 })
            }}
          />
        ) : (
          <>
          {/* Printing gives the config, as the main page does, not the page around it. */}
          <div className="hidden print:block">
            <ConfigPrintView config={state.config} />
          </div>
          <div className="no-print">
          <DemoContext.Provider value={demo}>
            <LiveProvider key={state.demo ? `demo-${state.demoRobot}` : "robot"} nt={demo ?? undefined}>
              <Wizard
                state={state}
                setState={setState}
                demo={demo}
                restartRobot={(patch) => {
                  // A new robot, built again from the next deploy.
                  demoRef.current?.stop()
                  demoRef.current = null
                  setState((s) =>
                    s
                      ? {
                          ...s,
                          ...patch,
                          deployed: false,
                          deployedConfig: null,
                          demoBuiltFrom: null,
                          demoOps: null,
                          demoRobot: s.demoRobot + 1,
                          progress: EMPTY_PROGRESS,
                        }
                      : s,
                  )
                }}
                onStartOver={() => {
                  demoRef.current?.stop()
                  demoRef.current = null
                  setState({ ...INITIAL, demoRobot: (state.demoRobot ?? 0) + 1 })
                  window.scrollTo({ top: 0 })
                }}
              />
            </LiveProvider>
          </DemoContext.Provider>
          </div>
          </>
        )}
      </main>
      <SiteFooter />
    </div>
  )
}

function Wizard({
  state,
  setState,
  demo,
  restartRobot,
  onStartOver,
}: {
  state: BetaState
  setState: React.Dispatch<React.SetStateAction<BetaState | null>>
  demo: DemoNT | null
  restartRobot: (patch: Partial<BetaState>) => void
  onStartOver: () => void
}) {
  const { toast } = useToast()
  const live = useLive()
  const connected = useConnected()
  const statesPublished = useNtHas(`/Mechanisms/${live.driveName}/states/current`)
  // Each module's absoluteEncoderOffset tuning entry (YAMS at HIGH verbosity): offsets can be sent to the robot live.
  const offsetTopic = (m: ModuleName) => `/Tuning/${live.driveName}/modules/${m}/absoluteEncoderOffset`
  const liveOffsets = [
    useNtHas(offsetTopic("frontleft")),
    useNtHas(offsetTopic("frontright")),
    useNtHas(offsetTopic("backleft")),
    useNtHas(offsetTopic("backright")),
  ].every(Boolean)
  const index = stageIndex(state.stage)
  const stage = STAGES[index]
  const top = useRef<HTMLDivElement>(null)
  const [yagslVersion, setYagslVersion] = useState<string | null>(null)
  const [building, setBuilding] = useState(false)
  const [view, setView] = useState<WidgetView>({})
  const [editing, setEditing] = useState<{ selection: WidgetSelection; problem: string | null } | null>(null)

  const update = useCallback((change: (s: BetaState) => BetaState) => setState((s) => (s ? change(s) : s)), [setState])
  const setConfig = (config: ConfigData) => update((s) => ({ ...s, config }))
  const progress = (change: (p: Progress) => Progress) => update((s) => ({ ...s, progress: change(s.progress) }))

  useEffect(() => {
    void examplesVersion().then(setYagslVersion)
  }, [])

  // After a reload, the demo robot boots again with the deployed config.
  useEffect(() => {
    if (demo && state.deployed && !demo.isDeployed()) demo.deploy(state.deployedConfig ?? state.config, state.demoBuiltFrom ?? state.config)
    // Only on first render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [demo])

  // From Connect on, the live connection is on.
  useEffect(() => {
    if (index < stageIndex("connect")) return
    if (!live.enabled) live.turnOn()
    // Connect by the team number the project was built for.
    if (!live.team && state.team) live.setTeam(state.team)
  }, [index, live, state.team])

  const goTo = (id: StageId) => {
    const i = stageIndex(id)
    setEditing(null)
    // Leaving a tune step stops the tuning that was running, whichever way you leave.
    if (stage.group === "Tune" && id !== stage.id) live.stopAll()
    update((s) => ({ ...s, stage: id, furthest: Math.max(s.furthest, i) }))
    const el = top.current
    if (el && el.getBoundingClientRect().top < 0) el.scrollIntoView({ block: "start" })
  }

  /** The robot now runs the config: the demo robot boots with it. `change` changes the rest of the state too. */
  const deploy = (change: (s: BetaState) => BetaState = (s) => s) => {
    const builtFrom = state.demoBuiltFrom ?? state.config
    // Outside the state update: a new demo robot reports its random faults, which updates the state itself.
    if (demo) {
      demo.deploy(state.config, builtFrom)
      demo.setCrashed(state.demoCrash === true)
    }
    update((s) =>
      change({
        ...s,
        deployed: true,
        deployedConfig: s.config,
        deployCount: s.deployCount + 1,
        demoBuiltFrom: demo ? builtFrom : s.demoBuiltFrom,
      }),
    )
  }

  /** A change saved from the widget's editor: back to Download and deploy, and the checks start over. */
  const applyEdit = (config: ConfigData) => {
    setEditing(null)
    update((s) => ({ ...s, config, downloaded: false, progress: progressAfterDeploy(s.progress, config), stage: "project" }))
    window.scrollTo({ top: 0 })
  }

  const deployed = state.deployedConfig ?? state.config
  const changed = changedFiles(state)
  const p = state.progress
  const allPassed = (results: Partial<Record<ModuleName, CheckResult>>) => MODULE_KEYS.every((m) => results[m] === "pass")
  const allPassedOrSkipped = (results: Partial<Record<ModuleName, CheckResult>>) => MODULE_KEYS.every((m) => results[m] !== undefined)

  const offsetsDone = p.offsetsRecorded && allPassed(p.aligned) && (liveOffsets || changed.length === 0)
  const canContinue: Record<StageId, boolean> = {
    start: true,
    physical: sectionProblems(state.config, "physical").length === 0,
    frontleft: sectionProblems(state.config, "frontleft").length === 0,
    frontright: sectionProblems(state.config, "frontright").length === 0,
    backleft: sectionProblems(state.config, "backleft").length === 0,
    backright: sectionProblems(state.config, "backright").length === 0,
    swerve: sectionProblems(state.config, "swerve").length === 0,
    project: state.deployed && changed.length === 0,
    connect: connected && statesPublished,
    rotate: allPassedOrSkipped(p.rotate),
    wheels: allPassed(p.wheels),
    "gyro-check": p.gyro === "pass",
    // Sent to the robot live, or, on a robot without the tuning entry, deployed in the config.
    offsets: p.offsetsSkipped === true || offsetsDone,
    "tune-azimuth": p.azimuthTuned,
    "tune-drive": p.driveTuned,
    spin: p.spinMatches || p.spinSkipped === true,
    finish: p.finalDeployed === true,
  }

  const configDone = state.configDone ?? []
  const remaining = CONFIG_SECTIONS.filter((id) => !configDone.includes(id))
  /**
   * Mark only this part of the config done and go to the next part. After the last part, Create project once every
   * part is done, or else the first part that isn't.
   */
  const markDone = (id: ConfigSection) => {
    const done = configDone.includes(id) ? configDone : [...configDone, id]
    update((s) => ({ ...s, configDone: done }))
    const following = CONFIG_SECTIONS[CONFIG_SECTIONS.indexOf(id) + 1]
    goTo(following ?? CONFIG_SECTIONS.find((other) => !done.includes(other)) ?? "project")
  }

  const next = () => {
    if (index < STAGES.length - 1) goTo(STAGES[index + 1].id)
  }

  const downloadProject = async () => {
    setBuilding(true)
    try {
      const blob = await buildProject(state.config, state.framework, state.team)
      FileSaver.saveAs(blob, `${projectName(state.team)}.zip`)
      update((s) => ({ ...s, downloaded: true }))
    } catch (error) {
      toast({ title: "Couldn't build the project", description: error instanceof Error ? error.message : String(error), variant: "destructive" })
    } finally {
      setBuilding(false)
    }
  }

  /** Start from the config you have: every step up to Create project opens, starting at the module type. */
  const loadConfig = async (loading: Promise<ConfigData>, name: string) => {
    try {
      const config = await loading
      // Each part is still checked and marked done, one at a time.
      update((s) => ({ ...s, config, configDone: [], stage: "physical", furthest: Math.max(s.furthest, stageIndex("swerve")) }))
      toast({ title: `Loaded ${name}`, description: "Check each part and press Done." })
    } catch (error) {
      toast({ title: "Couldn't load that config", description: error instanceof Error ? error.message : String(error), variant: "destructive" })
    }
  }

  const onFix = (selection: WidgetSelection, problem: string) => {
    setEditing({ selection, problem })
  }

  // Config stages stay mounted, so the module type picked is remembered, as on the main page.
  const configStage = (id: StageId, content: ReactNode) => (
    <div key={id} className={cn(state.stage !== id && "hidden")}>
      {content}
    </div>
  )

  // A check starts over from fresh readings after a deploy, and after any demo fault is toggled: a toggled fault
  // makes a reading jump, which the check would otherwise take for the module being turned.
  const checkKey = `${state.deployCount}-${state.demoOps?.length ?? 0}`

  let body: ReactNode = null
  switch (state.stage) {
    case "start":
      body = (
        <StartStage
          onLoad={loadConfig}
          onNew={() => {
            update((s) => ({ ...s, config: BLANK_CONFIG, configDone: [] }))
            goTo("physical")
          }}
        />
      )
      break
    case "project":
      body = (
        <div className="space-y-6">
          <StageHeading title="Create project">
            The YAGSL {yagslVersion ? `${yagslVersion} ` : ""}example with your config, ready to deploy.
          </StageHeading>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="beta-team">Team number</Label>
              <Input
                id="beta-team"
                inputMode="numeric"
                className="w-32"
                placeholder="9658"
                value={state.team}
                onChange={(e) => update((s) => ({ ...s, team: e.target.value.replace(/\D/g, "").slice(0, 5) }))}
              />
            </div>
            <div className="space-y-2">
              <Label>Command framework</Label>
              <Segmented label="Command framework" value={state.framework} options={FRAMEWORKS} onChange={(framework) => update((s) => ({ ...s, framework }))} />
            </div>
            <div className="space-y-2">
              <Label>Robot</Label>
              <Segmented
                label="Robot"
                value={state.demo ? "demo" : "robot"}
                options={[
                  { value: "robot", label: "My robot" },
                  { value: "demo", label: "Demo robot" },
                ]}
                onChange={(v) => restartRobot({ demo: v === "demo" })}
              />
            </div>
          </div>
          <ul className="divide-y divide-border overflow-hidden rounded-md border border-border">
            {CONFIG_SECTIONS.map((id) => {
              const done = configDone.includes(id)
              return (
                <li key={id}>
                  <button
                    type="button"
                    onClick={() => goTo(id)}
                    className="flex w-full items-center gap-3 px-3 py-2 text-left text-sm transition-colors hover:bg-muted/40"
                  >
                    {done ? (
                      <CircleCheck className="icon-medium h-4 w-4 text-green-600 dark:text-green-400" />
                    ) : (
                      <Circle className="icon-medium h-4 w-4 text-muted-foreground/50" />
                    )}
                    <span className={cn("font-medium", !done && "text-muted-foreground")}>{STAGES[stageIndex(id)].title}</span>
                    <span className="ml-auto text-xs text-muted-foreground">{done ? "Done" : "Not done"}</span>
                  </button>
                </li>
              )
            })}
          </ul>
          {remaining.length > 0 && (
            <p className="text-sm text-muted-foreground">Mark every part done to create the project.</p>
          )}
          <Button onClick={downloadProject} disabled={building || remaining.length > 0 || !/^\d{1,5}$/.test(state.team)}>
            {building ? <Loader2 className="h-4 w-4 motion-safe:animate-spin" /> : <Download className="h-4 w-4" />}
            Create project
          </Button>
          {(state.downloaded || demo) && (
            <div className="space-y-3 border-t border-border pt-4">
              <Steps>
                <li>Unzip {projectName(state.team)}.zip and open the folder in WPILib VS Code.</li>
                <li>Put the robot on blocks, every wheel off the floor.</li>
                <li>Connect to the robot and run WPILib: Deploy Robot Code.</li>
              </Steps>
              {demo && (
                <label className="flex cursor-pointer items-center gap-2 text-sm">
                  <Checkbox
                    checked={state.demoCrash === true}
                    onCheckedChange={(checked) => update((s) => ({ ...s, demoCrash: checked === true }))}
                  />
                  Demo: the robot program crashes at startup, as with a wrong CAN ID
                </label>
              )}
              <Button
                variant="outline"
                className="bg-transparent"
                onClick={() => {
                  deploy((s) => ({ ...s, progress: progressAfterDeploy(s.progress, s.config) }))
                  next()
                }}
              >
                <CircleCheck className="h-4 w-4" />
                Robot project has been deployed
              </Button>
            </div>
          )}
        </div>
      )
      break
    case "connect":
      body = (
        <div className="space-y-4">
          <StageHeading title="Connect">Keep the robot disabled for the checks.</StageHeading>
          {demo ? (
            connected ? (
              <p className="flex items-center gap-2 text-sm text-green-700 dark:text-green-400">
                <CircleCheck className="h-4 w-4" /> Connected to the demo robot.
              </p>
            ) : (
              <p className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 motion-safe:animate-spin" /> Connecting to the demo robot...
              </p>
            )
          ) : (
            <LiveConnectionCard real />
          )}
          <CrashHelp
            key={state.deployCount}
            connected={connected}
            attempting={demo !== null || live.status !== "idle"}
            drivePublished={statesPublished}
            driveName={live.driveName}
            onReview={() => goTo("physical")}
          />
        </div>
      )
      break
    case "rotate":
      body = (
        <div className="space-y-4">
          <StageHeading title="Turn each module">Four full turns counterclockwise by hand, seen from above, one corner at a time in any order. Four turns check the gear ratio closely.</StageHeading>
          <RotateCheck
            deployed={deployed}
            results={p.rotate}
            resetKey={checkKey}
            demo={demo ?? undefined}
            onResult={(c) => progress((pr) => ({ ...pr, rotate: { ...pr.rotate, [c]: "pass" } }))}
            onSkip={(c) => progress((pr) => ({ ...pr, rotate: { ...pr.rotate, [c]: "skip" } }))}
            onFix={onFix}
          />
        </div>
      )
      break
    case "wheels":
      body = (
        <div className="space-y-4">
          <StageHeading title="Roll each wheel">With the wheels still pointing forward, bevel gears left, roll each one forward by hand.</StageHeading>
          <WheelCheck
            deployed={deployed}
            results={p.wheels}
            resetKey={checkKey}
            demo={demo ?? undefined}
            onResult={(c) => progress((pr) => ({ ...pr, wheels: { ...pr.wheels, [c]: "pass" } }))}
            onFix={onFix}
          />
        </div>
      )
      break
    case "gyro-check":
      body = (
        <div className="space-y-4">
          <StageHeading title="Rotate the robot">A quarter turn counterclockwise, seen from above.</StageHeading>
          <GyroCheck
            deployed={deployed}
            result={p.gyro}
            resetKey={checkKey}
            demo={demo ?? undefined}
            onResult={() => progress((pr) => ({ ...pr, gyro: "pass" }))}
            onFix={onFix}
          />
        </div>
      )
      break
    case "offsets":
      body = (
        <div className="space-y-4">
          <StageHeading title="Wheel offsets">
            Point every wheel forward, bevel gear on the left, then record.{" "}
            {liveOffsets ? "The robot uses them right away." : "Then deploy them."}
          </StageHeading>
          <div className="max-w-xs">
            <SwerveAlignAnimation />
          </div>
          <OffsetsCheck
            deployed={deployed}
            config={state.config}
            recorded={p.offsetsRecorded}
            skipped={p.offsetsSkipped === true}
            demo={demo ?? undefined}
            onSkip={offsetsDone || p.offsetsSkipped ? undefined : () => progress((pr) => ({ ...pr, offsetsSkipped: true }))}
            onRecord={(offsets) => {
              // Straight to the robot, when its modules have the tuning entry.
              if (liveOffsets) for (const m of MODULE_KEYS) if (offsets[m] !== undefined) live.nt.set(offsetTopic(m), offsets[m]!)
              update((s) => {
                const config = {
                  ...s.config,
                  modules: Object.fromEntries(
                    MODULE_KEYS.map((m) => [m, { ...s.config.modules[m], absoluteEncoderOffset: offsets[m] ?? s.config.modules[m].absoluteEncoderOffset }]),
                  ) as ConfigData["modules"],
                }
                return { ...s, config, progress: { ...s.progress, offsetsRecorded: true, offsetsSkipped: false, offsetsFor: offsetDependencies(config), aligned: {} } }
              })
            }}
          />
          {p.offsetsRecorded &&
            !p.offsetsSkipped &&
            (!liveOffsets && changed.length > 0 ? (
              <RedeployPanel config={state.config} changed={changed} demo={demo} onDeployed={() => deploy((s) => ({ ...s, progress: { ...s.progress, aligned: {} } }))} />
            ) : (
              <AlignCheck
                deployed={deployed}
                results={p.aligned}
                demo={demo ?? undefined}
                onResult={(m) => progress((pr) => ({ ...pr, aligned: { ...pr.aligned, [m]: "pass" } }))}
                onRecordAgain={() => progress((pr) => ({ ...pr, offsetsRecorded: false, aligned: {} }))}
              />
            ))}
        </div>
      )
      break
    case "tune-azimuth":
      body = (
        <div className="space-y-4">
          <StageHeading title="Tune the azimuth">Step between 0° and 15°. Raise p until it overshoots, add d until it doesn't. Or use Auto, under Advanced.</StageHeading>
          <TuneStage
            mode="azimuth"
            demo={demo}
            advanced={
              // Live tuning sets every gain, so only the settings it doesn't touch are here.
              <CosineCompensationField
                config={state.config.swervedrive}
                onChange={(updated) => setConfig({ ...state.config, swervedrive: updated })}
              />
            }
            onSaved={(gains) =>
              update((s) => ({
                ...s,
                config: { ...s.config, pidfproperties: { ...s.config.pidfproperties, angle: gains as ConfigData["pidfproperties"]["angle"] } },
                progress: { ...s.progress, azimuthTuned: true },
              }))
            }
          />
        </div>
      )
      break
    case "tune-drive":
      body = (
        <div className="space-y-4">
          <StageHeading title="Tune the drive">Raise p until the speed settles on the setpoint. Or use Auto, under Advanced.</StageHeading>
          <TuneStage
            mode="drive"
            demo={demo}
            wheelDiameterInches={deployed.physicalproperties.gearing.drive.diameter}
            advanced={
              // Live tuning sets every gain, so only the settings it doesn't touch are here.
              <CosineCompensationField
                config={state.config.swervedrive}
                onChange={(updated) => setConfig({ ...state.config, swervedrive: updated })}
              />
            }
            onSaved={(gains) =>
              update((s) => ({
                ...s,
                config: { ...s.config, pidfproperties: { ...s.config.pidfproperties, drive: gains as ConfigData["pidfproperties"]["drive"] } },
                progress: { ...s.progress, driveTuned: true },
              }))
            }
          />
        </div>
      )
      break
    case "spin":
      body = (
        <div className="space-y-4">
          <StageHeading title="Spin test">Spin the robot in place on the blocks and compare every module with the widget.</StageHeading>
          <SpinStage
            demo={demo}
            deployed={deployed}
            answered={p.spinMatches}
            skipped={p.spinSkipped === true}
            onSkip={() => {
              live.stopAll()
              progress((pr) => ({ ...pr, spinSkipped: true }))
            }}
            onWrong={() => progress((pr) => ({ ...pr, spinMatches: false }))}
            onAnswer={(matches) => {
              live.stopAll()
              if (matches) return progress((pr) => ({ ...pr, spinMatches: true, spinSkipped: false }))
              // A module that doesn't match goes back to the checks, where clicking it opens its fields.
              goTo("rotate")
              toast({
                title: "The spin didn't match",
                description: "Click the module that doesn't match to check its location, CAN IDs and inversions.",
              })
            }}
          />
        </div>
      )
      break
    case "finish":
      body = (
        <div className="space-y-4">
          <StageHeading title="Save and finish">Your config now has the measured offsets and the tuned PID gains. Take it with you.</StageHeading>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-3 rounded-md border border-border p-4">
              <p className="text-sm font-semibold">Download the config</p>
              <p className="text-sm text-muted-foreground">
                Replace the files in <Code>{CONFIG_DIR}</Code> with these, then deploy.
              </p>
              <Button onClick={async () => FileSaver.saveAs(await buildZip(state.config), "swerve-config.zip")}>
                <Download className="h-4 w-4" />
                Download swerve-config.zip
              </Button>
            </div>
            <div className="space-y-3 rounded-md border border-border p-4">
              <p className="text-sm font-semibold">Create a new project</p>
              <p className="text-sm text-muted-foreground">The YAGSL example again, with this config and team {state.team}.</p>
              <Button variant="outline" className="bg-transparent" onClick={downloadProject} disabled={building}>
                {building ? <Loader2 className="h-4 w-4 motion-safe:animate-spin" /> : <Download className="h-4 w-4" />}
                Create project
              </Button>
            </div>
          </div>
          <ProjectControls framework={state.framework} />
          <FinalDeployCheck
            config={state.config}
            driveName={live.driveName}
            demo={demo}
            confirmed={p.finalDeployed === true}
            onDeployed={() => {
              deploy()
              demo?.restartProgram()
            }}
            onConfirmed={() => progress((pr) => ({ ...pr, finalDeployed: true }))}
          />
        </div>
      )
      break
  }

  // Each phase's progress, from what's finished rather than which step is open: the bar above the steps and the bars
  // at the top.
  const count = (results: Partial<Record<ModuleName, CheckResult>>) => MODULE_KEYS.filter((m) => results[m] === "pass").length
  const progressOf = (group: (typeof GROUPS)[number]): { label: string; done: number; total: number } =>
    group === "Configure"
      ? { label: "Configuring the robot", done: configDone.length, total: CONFIG_SECTIONS.length }
      : group === "Project"
        ? { label: "Creating the project", done: (state.downloaded || demo ? 1 : 0) + (state.deployed ? 1 : 0) + (connected && statesPublished ? 1 : 0), total: 3 }
        : group === "Check"
          ? {
              label: "Verifying the robot",
              done: count(p.rotate) + count(p.wheels) + (p.gyro === "pass" ? 1 : 0) + (p.offsetsRecorded ? 1 : 0) + count(p.aligned),
              total: 14,
            }
          : {
              label: "Tuning",
              done: (p.azimuthTuned ? 1 : 0) + (p.driveTuned ? 1 : 0) + (p.spinMatches ? 1 : 0) + (p.finalDeployed ? 1 : 0),
              total: 4,
            }
  const phase = progressOf(stage.group)
  const phaseBar = (
    <div className="space-y-1.5" role="progressbar" aria-label={phase.label} aria-valuemin={0} aria-valuemax={phase.total} aria-valuenow={phase.done}>
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className="font-medium">{phase.label}</span>
        <span className="font-mono text-muted-foreground">
          {phase.done} of {phase.total}
        </span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-muted">
        <div className="h-full rounded-full bg-primary motion-safe:transition-[width] motion-safe:duration-500 motion-safe:ease-out" style={{ width: `${(phase.done / phase.total) * 100}%` }} />
      </div>
    </div>
  )
  const live_ = index >= stageIndex("connect") && connected
  // Modules, the frame and the center open their fields only while checking the robot.
  const canEdit = live_ && stage.group === "Check"
  // While configuring: the module being filled in is highlighted, the ones already filled in are green.
  const configStatus = Object.fromEntries(
    MODULE_KEYS.map((m) => [m, state.stage === m ? "active" : configDone.includes(m) ? "pass" : "idle"]),
  ) as Partial<Record<ModuleName, "idle" | "active" | "pass">>
  const nav = (
    <div className="flex items-center justify-between gap-4">
      <Button variant="outline" className="flex-1 bg-transparent md:flex-none" disabled={index === 0} onClick={() => goTo(STAGES[index - 1].id)}>
        <ChevronLeft className="h-4 w-4" />
        Back
      </Button>
      {isConfigSection(stage.id) ? (
        <Button className="flex-1 md:flex-none" disabled={!canContinue[stage.id]} onClick={() => markDone(stage.id as ConfigSection)}>
          <Check className="h-4 w-4" />
          Done
        </Button>
      ) : (
        stage.id !== "finish" &&
        stage.id !== "start" && (
          <Button className="flex-1 md:flex-none" disabled={!canContinue[stage.id]} onClick={next}>
            Next
            <ChevronRight className="h-4 w-4" />
          </Button>
        )
      )}
    </div>
  )

  const content = (
    <>
      {configStage(
        "physical",
        <div className="space-y-6">
          <PhysicalProperties
            config={state.config.physicalproperties}
            onChange={(updated, picked) => setConfig({ ...state.config, physicalproperties: updated, modules: withInversion(state.config.modules, picked) })}
          />
        </div>,
      )}
      {MODULE_KEYS.map((name) =>
        configStage(
          name,
          <div className="space-y-4">
            <StageHeading title={`${MODULE_NAMES[name]} module`} />
            <ModuleConfig
              moduleName={MODULE_NAMES[name]}
              sharedGearing={state.config.physicalproperties.gearing}
              config={state.config.modules[name]}
              onChange={(updated) => setConfig(withModule(state.config, name, updated))}
              compact
            />
          </div>,
        ),
      )}
      {configStage(
        "swerve",
        <div className="space-y-6">
          <GyroConfig config={state.config.swervedrive} onChange={(updated) => setConfig({ ...state.config, swervedrive: updated })} />
        </div>,
      )}
      {isConfigSection(state.stage) && sectionProblems(state.config, state.stage).length > 0 && (
        <div className="mt-6 space-y-1.5 rounded-md border border-border p-3">
          <p className="text-sm font-medium">Before this part is done</p>
          <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
            {sectionProblems(state.config, state.stage).map((problem) => (
              <li key={problem}>{problem}</li>
            ))}
          </ul>
        </div>
      )}
      {body}
      {editing && canEdit && (
        <div className="mt-6">
          <EditPane
            key={`${editing.selection}-${editing.problem}`}
            selection={editing.selection}
            config={state.config}
            deployed={deployed}
            problem={editing.problem}
            demo={demo}
            onSave={applyEdit}
            onCancel={() => setEditing(null)}
          />
        </div>
      )}
    </>
  )

  return (
    <div ref={top} className="scroll-mt-4 space-y-4">
      <nav aria-label="Progress" className="space-y-2">
        <ol className="grid grid-cols-4 gap-2">
          {GROUPS.map((group) => {
            const { done, total } = progressOf(group)
            return (
              <li key={group} className="space-y-1">
                <div className="h-1 overflow-hidden rounded-full bg-muted">
                  <div className="h-full bg-primary motion-safe:transition-[width] motion-safe:duration-300 motion-safe:ease-out" style={{ width: `${(Math.min(done, total) / total) * 100}%` }} />
                </div>
                <p className={cn("font-mono text-[11px] uppercase tracking-wider", group === stage.group ? "text-primary" : "text-muted-foreground")}>
                  {group}
                </p>
              </li>
            )
          })}
        </ol>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Select value={state.stage} onValueChange={(value) => goTo(value as StageId)}>
              <SelectTrigger className="h-9 w-56" aria-label="Go to a step" data-step={state.stage}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {GROUPS.map((group) => (
                  <SelectGroup key={group}>
                    <SelectLabel className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">{group}</SelectLabel>
                    {STAGES.map((s, i) =>
                      s.group === group ? (
                        <SelectItem key={s.id} value={s.id} disabled={i > state.furthest}>
                          <span className="flex items-center gap-2">
                            <span className="w-5 font-mono text-xs text-muted-foreground">{i + 1}</span>
                            {s.title}
                            {i > state.furthest && <Lock className="h-3 w-3 text-muted-foreground" />}
                          </span>
                        </SelectItem>
                      ) : null,
                    )}
                  </SelectGroup>
                ))}
              </SelectContent>
            </Select>
            {demo && (
              <span className="flex items-center gap-1 rounded-sm bg-primary/15 px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-primary">
                <FlaskConical className="h-3 w-3" /> Demo robot
              </span>
            )}
          </div>
          <Button variant="ghost" size="sm" onClick={onStartOver}>
            <RotateCcw className="h-4 w-4" />
            Start over
          </Button>
        </div>
      </nav>

      {!demo && index > stageIndex("connect") && <Reconnect team={state.team} onSettings={() => goTo("connect")} />}
      {/* On every step, so it keeps remembering while a fix is made in the earlier ones. */}
      <ReapplyTuned />

      <Card className="overflow-hidden p-0">
        <WidgetViewContext.Provider value={setView}>
          {/* On a wide screen, two panes the height of the window. Only the steps pane scrolls, and once it reaches its end the page scrolls on. */}
          <div className="grid lg:h-[calc(100dvh-13rem)] lg:min-h-[560px] lg:grid-cols-2">
            {/* The widget scales to fit the pane, so the pane never scrolls. */}
            <aside className="flex justify-center p-4 md:p-6 lg:min-h-0 lg:overflow-hidden lg:border-r lg:border-border">
              {live_ ? (
                <LiveSwerveWidget
                  config={deployed}
                  {...view}
                  className="lg:h-full"
                  selected={canEdit ? (editing?.selection ?? null) : null}
                  onSelect={canEdit ? (selection) => setEditing((e) => (e?.selection === selection ? null : { selection, problem: null })) : undefined}
                />
              ) : (
                <SwerveWidget
                  className="lg:h-full"
                  config={state.config}
                  status={configStatus}
                  selected={index > 0 && index < stageIndex("project") ? (state.stage as WidgetSelection) : null}
                  onSelect={(selection) => goTo(SELECTION_STAGE[selection])}
                />
              )}
            </aside>
            <div className="min-w-0 lg:flex lg:min-h-0 lg:flex-col">
              <div className="border-b border-border px-4 py-3 md:px-6">{phaseBar}</div>
              <div className="p-4 md:p-6 lg:min-h-0 lg:flex-1 lg:overflow-y-auto">{content}</div>
              <div className="border-t border-border bg-card px-4 py-3 md:px-6">{nav}</div>
            </div>
          </div>
        </WidgetViewContext.Provider>
      </Card>
    </div>
  )
}
