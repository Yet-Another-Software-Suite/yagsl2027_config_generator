// A pretend robot for Guided Setup's demo mode. It stands in for the NetworkTables connection (LiveNT), publishing the
// same topics a YAGSL swerve drive does, so the checks, the swerve widget and the tuning graphs work without a robot.
//
// The robot is four physical modules, one in each corner, each with its own motors and absolute encoder and their CAN
// IDs. Like the real robot code, the config finds each motor and encoder by its CAN ID, so a config that doesn't match
// the hardware reads the wrong module, the wrong way or the wrong distance.
//
// The demo robot is built from the config it was first deployed with, then two of its four modules get random faults,
// so there are always modules that pass and modules for the checks to catch. Clicking a module in the swerve widget
// turns its faults on and off (see DemoOp): a sensor or motor that reads backwards, the wrong gear installed (so its
// azimuth gear ratio isn't the config's), two modules swapped, or two absolute encoders' CAN IDs swapped. Each change
// is kept as an operation, so the page can save them and build the same robot again after a reload.
//
// With the robot disabled, buttons stand in for turning a module, rolling a wheel and rotating the robot by hand.
// Enabled in Utility mode, it runs the live tuning command: the modules follow the gains typed in, through a simple
// model of a motor.

import { LiveNT, type ConnectionStatus, type SampleListener } from "./live-nt"
import type { ConfigData } from "./types"
import { MODULE_KEYS, type ModuleName } from "./config-state"

const DRIVE = "swerve"
const MECH = `/Mechanisms/${DRIVE}`
const TUNE = `/Tuning/${DRIVE}`
const LOOP_S = 0.02

/** One change to the demo robot's hardware. Doing one twice undoes it. */
export type DemoOp =
  | { kind: "encoder-inverted" | "motor-inverted" | "drive-inverted" | "gearing" | "binding"; corner: Corner }
  | { kind: "swap-modules" | "swap-encoder-ids"; a: Corner; b: Corner }
  | { kind: "gyro-inverted" }

/** What's wrong with the module in a corner, against how it was built. */
export interface CornerFaults {
  /** The config module whose hardware sits here. */
  holds: ModuleName
  /** The corner that hardware was built for. */
  holdsFrom: Corner
  encoderInverted: boolean
  motorInverted: boolean
  driveInverted: boolean
  gearing: boolean
  /** Built wrong, so it binds: it stops partway around. */
  binding: boolean
  /** The corner whose module's absolute encoder CAN ID this module's encoder has, if not its own. */
  encoderIdFrom: Corner | null
}

/** A corner of the robot, named like the module the config puts there. */
export type Corner = ModuleName

/** The raw absolute encoder reading of each corner's module with its wheel pointing forward, bevel gear left. */
const FORWARD_READING: Record<Corner, number> = { frontleft: 132.363, frontright: 309.023, backleft: 271.143, backright: 12.656 }
/** An MK4 (12.8:1) set up as an MK4i (150/7:1): the real azimuth gear ratio against the config's. */
const WRONG_RATIO_SCALE = 12.8 / (150 / 7)
/** Where each corner's module happens to point when the demo starts, in rotations. */
const START_ANGLE: Record<Corner, number> = { frontleft: 0.12, frontright: -0.31, backleft: 0.43, backright: 0.07 }

/** A physical module, in one corner of the robot. */
interface Physical {
  /** The config module this hardware was built as. */
  builtAs: ModuleName
  /** The corner it was built for. */
  home: Corner
  /** How it was built, before any changes. */
  base: { encoderId: number; angleReversed: boolean; driveReversed: boolean; encoderReversed: boolean; angleRatio: number }
  driveId: number
  angleId: number
  encoderId: number
  angleReversed: boolean
  driveReversed: boolean
  encoderReversed: boolean
  /** The real azimuth gear ratio. */
  angleRatio: number
  /** The module's real angle, rotations, counterclockwise positive, 0 is forward. */
  angle: number
  /** Real wheel travel, meters, forward positive. */
  distance: number
  /**
   * A module built wrong binds at this angle (rotations): it can't turn past it, either way round, so it only moves
   * within the turn below it. Null when it turns freely.
   */
  bindStop: number | null
}

/** What the robot code runs for one module of the config. */
interface Running {
  /** The reading the azimuth motor's position started from at boot, synchronized with the absolute encoder. */
  motorZero: number
  /** Measured azimuth and drive speed, in the motor's own direction. */
  azimuthSpeed: number
  driveSpeed: number
  /** Each motor's stator current, in amps. */
  azimuthCurrent: number
  driveCurrent: number
  /** The azimuth's error last loop, for the d gain. */
  lastError: number
}

interface Motion {
  /** Changes the robot by this fraction of the motion; called each frame until done. */
  apply: (fraction: number) => void
  duration: number
  elapsed: number
}

/** A module's azimuth gear ratio in a config: its own, or the shared one. */
export function angleRatio(config: ConfigData, name: ModuleName): number {
  return (config.modules[name].gearing ?? config.physicalproperties.gearing).angle.gearRatio
}

/** The corner a config puts a module in. */
export function cornerOf(config: ConfigData, name: ModuleName): Corner {
  const { front, left } = config.modules[name].location
  return `${front >= 0 ? "front" : "back"}${left >= 0 ? "left" : "right"}` as Corner
}

export class DemoNT extends LiveNT {
  private demoValues = new Map<string, unknown>()
  private demoListeners = new Set<() => void>()
  private demoSampleListeners = new Set<SampleListener>()
  private demoVersion = 0
  private timer: ReturnType<typeof setInterval> | null = null
  private timeUs = 1_000_000
  private physical: Record<Corner, Physical> | null = null
  private deployed: ConfigData | null = null
  private running = Object.fromEntries(
    MODULE_KEYS.map((name) => [name, { motorZero: 0, azimuthSpeed: 0, driveSpeed: 0, azimuthCurrent: 0, driveCurrent: 0, lastError: 0 }]),
  ) as Record<ModuleName, Running>
  private heading = 0
  private gyroReversed = false
  private enabled = false
  private motions: Motion[] = []
  private demoNotifyScheduled = false
  private demoAnnounced = new Set<string>()

  private builtFrom: ConfigData | null = null

  /**
   * `ops` rebuilds a robot changed before, or is null for a new robot with random faults. `onOps` hears every change,
   * to save them.
   */
  constructor(
    private ops: DemoOp[] | null = null,
    private onOps?: (ops: DemoOp[]) => void,
  ) {
    super()
    // For poking at the demo robot from the browser's console while developing.
    if (process.env.NODE_ENV !== "production" && typeof window !== "undefined") {
      ;(window as unknown as { yagslDemo?: DemoNT }).yagslDemo = this
    }
  }

  /**
   * Start publishing, as if the robot just booted with this config. The robot is built as `builtFrom` (the config it
   * was first deployed with) says, plus the picked mistakes.
   */
  deploy(config: ConfigData, builtFrom: ConfigData = config) {
    if (!this.physical) {
      this.builtFrom = structuredClone(builtFrom)
      this.physical = build(builtFrom)
      this.gyroReversed = builtFrom.swervedrive.gyroInvert
      if (this.ops === null) {
        this.ops = randomFaults(this.encodersHaveIds())
        this.onOps?.(this.ops)
      }
      for (const op of this.ops) this.applyOp(op)
    }
    this.deployed = structuredClone(config)
    this.enabled = false
    this.motions = []
    // Booting synchronizes each azimuth motor with its absolute encoder, less the offset.
    for (const name of MODULE_KEYS) {
      const r = this.running[name]
      r.azimuthSpeed = 0
      r.driveSpeed = 0
      r.motorZero = 0
      r.motorZero = (this.encoderReading(name) - config.modules[name].absoluteEncoderOffset) / 360 - this.motorPosition(name)
    }
    this.resetTuning(config)
    this.publishAll()
  }

  // ---- Hand motions, for the checks done with the robot disabled ----

  /** Turn the module in a corner `turns` full turns counterclockwise, as if by hand. */
  turnModule(corner: Corner, turns = 1) {
    this.animate(1200 * turns, (f) => moveAngle(this.physical![corner], turns * f))
  }

  /** Point every wheel forward, as if by hand. */
  pointForward() {
    if (!this.physical) return
    const starts = MODULE_KEYS.map((c) => this.physical![c].angle)
    const ends = starts.map((a) => Math.round(a))
    let done = 0
    this.animate(1200, (f) => {
      done += f
      MODULE_KEYS.forEach((c, i) => {
        const p = this.physical![c]
        moveAngle(p, starts[i] + (ends[i] - starts[i]) * Math.min(1, done) - p.angle)
      })
    })
  }

  /** Roll the wheel in a corner forward, as if by hand. */
  rollWheel(corner: Corner, meters = 0.3) {
    this.animate(1200, (f) => (this.physical![corner].distance += meters * f))
  }

  /** Rotate the whole robot counterclockwise, as if by hand. */
  rotateRobot(degrees = 90) {
    this.animate(1800, (f) => (this.heading += ((degrees * Math.PI) / 180) * f))
  }

  // ---- Breaking the robot ----

  /** Change the hardware, as if rewiring the robot. The readings change on the next loop. */
  change(op: DemoOp) {
    if (!this.physical) return
    this.applyOp(op)
    this.ops = [...(this.ops ?? []), op]
    this.onOps?.(this.ops)
    this.publishAll()
  }

  /** Put the hardware back the way it was built. */
  fixEverything() {
    if (!this.physical || !this.builtFrom) return
    const fresh = build(this.builtFrom)
    // The modules stay where they were turned.
    for (const p of Object.values(fresh)) {
      const old = Object.values(this.physical).find((o) => o.builtAs === p.builtAs)!
      p.angle = old.angle
      p.distance = old.distance
    }
    this.physical = fresh
    this.gyroReversed = this.builtFrom.swervedrive.gyroInvert
    this.ops = []
    this.onOps?.(this.ops)
    this.publishAll()
  }

  faultsAt(corner: Corner): CornerFaults | null {
    if (!this.physical) return null
    const p = this.physical[corner]
    const idOwner = Object.values(this.physical).find((o) => o.base.encoderId === p.encoderId)
    return {
      holds: p.builtAs,
      holdsFrom: p.home,
      encoderInverted: p.encoderReversed !== p.base.encoderReversed,
      motorInverted: p.angleReversed !== p.base.angleReversed,
      driveInverted: p.driveReversed !== p.base.driveReversed,
      gearing: p.angleRatio !== p.base.angleRatio,
      binding: p.bindStop !== null,
      encoderIdFrom: idOwner && idOwner !== p ? idOwner.home : null,
    }
  }

  gyroInverted() {
    return this.builtFrom !== null && this.gyroReversed !== this.builtFrom.swervedrive.gyroInvert
  }

  /** Whether the hardware's absolute encoders have CAN IDs of their own, so they can be swapped. */
  encodersHaveIds() {
    if (!this.physical) return false
    const ids = Object.values(this.physical).map((p) => p.base.encoderId)
    return new Set(ids).size === ids.length
  }

  hasChanges() {
    return (this.ops ?? []).length > 0
  }

  private applyOp(op: DemoOp) {
    const ph = this.physical!
    switch (op.kind) {
      case "encoder-inverted":
        ph[op.corner].encoderReversed = !ph[op.corner].encoderReversed
        break
      case "motor-inverted":
        ph[op.corner].angleReversed = !ph[op.corner].angleReversed
        break
      case "drive-inverted":
        ph[op.corner].driveReversed = !ph[op.corner].driveReversed
        break
      case "binding": {
        // It stops about half a turn on from where it is.
        const p = ph[op.corner]
        p.bindStop = p.bindStop === null ? p.angle + 0.5 : null
        break
      }
      case "gearing": {
        const p = ph[op.corner]
        p.angleRatio = p.angleRatio === p.base.angleRatio ? p.base.angleRatio * WRONG_RATIO_SCALE : p.base.angleRatio
        break
      }
      case "swap-modules":
        ;[ph[op.a], ph[op.b]] = [ph[op.b], ph[op.a]]
        break
      case "swap-encoder-ids":
        ;[ph[op.a].encoderId, ph[op.b].encoderId] = [ph[op.b].encoderId, ph[op.a].encoderId]
        break
      case "gyro-inverted":
        this.gyroReversed = !this.gyroReversed
        break
    }
  }

  /** The demo's Driver Station: enable in Utility mode, or disable. */
  setEnabled(on: boolean) {
    this.enabled = on
    if (!on) for (const name of MODULE_KEYS) this.running[name].driveSpeed = 0
    this.publishAll()
  }

  isDeployed() {
    return this.deployed !== null
  }

  private crashed = false

  /**
   * Make the robot program crash at startup, as a config with a CAN ID, CAN bus or motor controller that doesn't match
   * the robot makes YAGSL do: nothing connects and nothing is published.
   */
  setCrashed(crashed: boolean) {
    this.crashed = crashed
    if (crashed) this.demoValues.clear()
    else this.publishAll()
    this.demoNotify()
  }

  /** Run the robot's loop. The page starts it when it shows the demo, and stops it when it leaves. */
  start() {
    if (!this.timer) this.timer = setInterval(() => this.step(), LOOP_S * 1000)
  }

  stop() {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }

  // ---- LiveNT ----

  override getStatus(): ConnectionStatus {
    return this.deployed && !this.crashed && !this.restarting ? "connected" : "connecting"
  }

  private restarting = false

  /** The robot program restarting after a deploy: the connection drops for a moment, then comes back. */
  restartProgram(ms = 1500) {
    this.restarting = true
    this.demoNotify()
    setTimeout(() => {
      this.restarting = false
      this.demoNotify()
    }, ms)
  }
  override getServerTimeUs(): number | null {
    return this.timeUs
  }
  override getHost(): string | null {
    return "the demo robot"
  }
  override getVersion(): number {
    return this.demoVersion
  }
  override getAttemptStartedAt(): number | null {
    return null
  }
  override getConnectedAt(): number | null {
    return this.deployed ? Date.now() : null
  }
  override get<T = unknown>(topic: string): T | undefined {
    return this.demoValues.get(topic) as T | undefined
  }
  override has(topic: string): boolean {
    return this.demoValues.has(topic)
  }
  override topicNames(): string[] {
    return Array.from(this.demoValues.keys())
  }
  override announcedTopics(): string[] {
    return Array.from(this.demoValues.keys())
  }
  override subscribe = (listener: () => void): (() => void) => {
    this.demoListeners.add(listener)
    return () => this.demoListeners.delete(listener)
  }
  override onSample = (listener: SampleListener): (() => void) => {
    this.demoSampleListeners.add(listener)
    return () => this.demoSampleListeners.delete(listener)
  }
  override async connect(): Promise<void> {}
  override setPrefixes() {}
  override disconnect() {}
  override set(topic: string, value: boolean | number | string) {
    if (!this.deployed) return false
    this.publish(topic, value)
    const offset = topic.match(new RegExp(`^${TUNE}/modules/([a-z]+)/absoluteEncoderOffset$`))
    if (offset && typeof value === "number" && (MODULE_KEYS as string[]).includes(offset[1])) {
      this.setOffset(offset[1] as ModuleName, value)
    }
    return true
  }

  /** A new absolute encoder offset, as YAMS applies one: the module is seeded from its absolute encoder again. */
  private setOffset(name: ModuleName, degrees: number) {
    this.deployed!.modules[name].absoluteEncoderOffset = degrees
    const r = this.running[name]
    r.motorZero = 0
    r.motorZero = (this.encoderReading(name) - degrees) / 360 - this.motorPosition(name)
    this.publishAll()
  }

  // ---- What the robot code reads, through the config ----

  /** The physical module whose part has the CAN ID the config gives this module's part. */
  private find(name: ModuleName, part: "drive" | "angle" | "encoder"): Physical {
    const physical = Object.values(this.physical!)
    const module = this.deployed!.modules[name]
    const id = part === "drive" ? module.drive.id : part === "angle" ? module.angle.id : module.absoluteEncoder.id
    const key = part === "drive" ? "driveId" : part === "angle" ? "angleId" : "encoderId"
    const matches = physical.filter((p) => p[key] === id)
    // Encoders plugged into a motor controller have no CAN ID of their own: they go with the module.
    return matches.length === 1 ? matches[0] : physical.find((p) => p.builtAs === name)!
  }

  /** The azimuth motor's position, in rotations of the module as the config's gear ratio works them out. */
  private motorPosition(name: ModuleName) {
    const p = this.find(name, "angle")
    const sign = p.angleReversed !== this.deployed!.modules[name].inverted.angle ? -1 : 1
    return this.running[name].motorZero + (sign * p.angle * p.angleRatio) / angleRatio(this.deployed!, name)
  }

  /** The raw absolute encoder reading in degrees, 0 to 360. */
  private encoderReading(name: ModuleName) {
    const p = this.find(name, "encoder")
    const reversed = p.encoderReversed !== this.deployed!.modules[name].absoluteEncoderInverted
    const raw = FORWARD_READING[cornerHolding(this.physical!, p)] + (reversed ? -1 : 1) * p.angle * 360
    return ((raw % 360) + 360) % 360
  }

  private driveDistance(name: ModuleName) {
    const p = this.find(name, "drive")
    return (p.driveReversed !== this.deployed!.modules[name].inverted.drive ? -1 : 1) * p.distance
  }

  private gyroAngle() {
    return (this.gyroReversed !== this.deployed!.swervedrive.gyroInvert ? -1 : 1) * this.heading
  }

  private resetTuning(config: ConfigData) {
    const gains = (side: "drive" | "angle") => {
      const g = config.pidfproperties[side]
      return { p: g.p, i: g.i, d: g.d, s: g.s ?? 0, v: g.v ?? 0, a: g.a ?? 0 }
    }
    const paths = { p: "feedback/p", i: "feedback/i", d: "feedback/d", s: "feedforward/s", v: "feedforward/v", a: "feedforward/a" }
    for (const [mode, side] of [["azimuth", "angle"], ["drive", "drive"]] as const) {
      for (const [key, value] of Object.entries(gains(side))) {
        this.demoValues.set(`${TUNE}/modules/${mode}/${paths[key as keyof typeof paths]}`, value)
      }
      this.demoValues.set(`${TUNE}/modules/${mode}/enabled`, false)
      this.demoValues.set(`${TUNE}/modules/${mode}/voltage/enabled`, false)
      this.demoValues.set(`${TUNE}/modules/${mode}/voltage/setpoint`, 0)
    }
    this.demoValues.set(`${TUNE}/Live Tuning/running`, false)
    this.demoValues.set(`${TUNE}/modules/azimuth/angle`, 0)
    this.demoValues.set(`${TUNE}/modules/drive/velocity`, 0)
    this.demoValues.set(`${TUNE}/modules/drive/inplace`, false)
    this.demoValues.set(`${TUNE}/autoalign/enabled`, false)
    // Each module's absolute encoder offset, tunable as in YAMS: a new value applies at once.
    for (const name of MODULE_KEYS) {
      this.demoValues.set(`${TUNE}/modules/${name}/absoluteEncoderOffset`, config.modules[name].absoluteEncoderOffset)
    }
    this.demoAnnounced.clear()
  }

  private animate(ms: number, apply: (fraction: number) => void) {
    this.motions.push({ apply, duration: ms / 1000, elapsed: 0 })
  }

  private num(topic: string) {
    const v = this.demoValues.get(topic)
    return typeof v === "number" ? v : 0
  }

  private bool(topic: string) {
    return this.demoValues.get(topic) === true
  }

  private step() {
    if (!this.deployed || !this.physical || this.crashed) return
    this.timeUs += LOOP_S * 1e6
    // Hand motions.
    for (const motion of this.motions) {
      const ease = (x: number) => 0.5 - Math.cos(Math.PI * x) / 2
      const before = Math.min(1, motion.elapsed / motion.duration)
      motion.elapsed += LOOP_S
      const after = Math.min(1, motion.elapsed / motion.duration)
      motion.apply(ease(after) - ease(before))
    }
    this.motions = this.motions.filter((m) => m.elapsed < m.duration)

    const running = this.enabled && this.bool(`${TUNE}/Live Tuning/running`)
    const azimuthOn = running && this.bool(`${TUNE}/modules/azimuth/enabled`)
    const driveOn = running && this.bool(`${TUNE}/modules/drive/enabled`)
    const inPlace = driveOn && this.bool(`${TUNE}/modules/drive/inplace`)
    const gain = (mode: string, key: string) => this.num(`${TUNE}/modules/${mode}/${key}`)

    for (const name of MODULE_KEYS) {
      const r = this.running[name]
      const module = this.deployed.modules[name]
      // The azimuth: hold a setpoint with the gains typed in, or spin at a voltage for Auto.
      let target: number | null = null
      if (azimuthOn) target = gain("azimuth", "angle") / 360
      else if (inPlace) target = Math.atan2(module.location.front, -module.location.left) / (2 * Math.PI)
      else if (driveOn) target = 0
      let volts = 0
      if (azimuthOn && this.bool(`${TUNE}/modules/azimuth/voltage/enabled`)) volts = gain("azimuth", "voltage/setpoint")
      else if (this.enabled && target !== null) {
        const position = this.motorPosition(name)
        const error = target - position - Math.round(target - position)
        volts =
          gain("azimuth", "feedback/p") * error +
          (gain("azimuth", "feedback/d") * (error - r.lastError)) / LOOP_S +
          (Math.abs(error) > 0.002 ? gain("azimuth", "feedforward/s") * Math.sign(error) : 0)
        r.lastError = error
      }
      volts = Math.max(-12, Math.min(12, volts))
      // A motor: 12 V turns the module 8 times a second (as the config's ratio works it out), reaching speed in about
      // 40 ms, plus a little friction.
      const targetSpeed = Math.abs(volts) < 0.25 ? 0 : (volts / 12) * 8
      // The current follows the volts its speed doesn't cancel out: about 100 A stalled at 12 V, up to the config's limit.
      const limit = this.deployed.physicalproperties.statorCurrentLimit
      const current = (volts: number, speedVolts: number, limit: number) => (this.enabled ? Math.min(limit, (Math.abs(volts - speedVolts) * 100) / 12) : 0)
      r.azimuthCurrent = current(volts, (r.azimuthSpeed / 8) * 12, limit?.angle ?? 20)
      r.azimuthSpeed += (targetSpeed - r.azimuthSpeed) * Math.min(1, LOOP_S / 0.04)
      if (this.enabled) {
        const p = this.find(name, "angle")
        const sign = p.angleReversed !== module.inverted.angle ? -1 : 1
        moveAngle(p, (sign * r.azimuthSpeed * LOOP_S * angleRatio(this.deployed, name)) / p.angleRatio)
      } else r.azimuthSpeed = 0

      // The drive wheel: a velocity setpoint with feedforward and feedback, or a voltage for Auto.
      let driveVolts = 0
      if (driveOn && this.bool(`${TUNE}/modules/drive/voltage/enabled`)) driveVolts = gain("drive", "voltage/setpoint")
      else if (driveOn) {
        const setpoint = gain("drive", "velocity")
        driveVolts =
          gain("drive", "feedforward/v") * setpoint +
          (setpoint !== 0 ? gain("drive", "feedforward/s") * Math.sign(setpoint) : 0) +
          gain("drive", "feedback/p") * (setpoint - r.driveSpeed)
      }
      driveVolts = Math.max(-12, Math.min(12, driveVolts))
      // 12 V spins the wheel at 4.8 m/s (a feedforward v of 2.5), reaching speed in about 150 ms.
      r.driveCurrent = current(driveVolts, (r.driveSpeed / 4.8) * 12, limit?.drive ?? 40)
      r.driveSpeed += ((driveVolts / 12) * 4.8 - r.driveSpeed) * Math.min(1, LOOP_S / 0.15)
      if (this.enabled) {
        const p = this.find(name, "drive")
        p.distance += (p.driveReversed !== module.inverted.drive ? -1 : 1) * r.driveSpeed * LOOP_S
      } else r.driveSpeed = 0
    }
    this.publishAll()
  }

  private publishAll() {
    if (!this.deployed || !this.physical || this.crashed) return
    const order = this.deployed.swervedrive.modules.map((f) => f.replace(/\.json$/, "")) as ModuleName[]
    const states = new Uint8Array(16 * order.length)
    const statesView = new DataView(states.buffer)
    const desired = new Uint8Array(16 * order.length)
    const desiredView = new DataView(desired.buffer)
    const azimuthOn = this.bool(`${TUNE}/modules/azimuth/enabled`)
    const driveOn = this.bool(`${TUNE}/modules/drive/enabled`)
    const inPlace = driveOn && this.bool(`${TUNE}/modules/drive/inplace`)
    order.forEach((name, i) => {
      const r = this.running[name]
      const base = `${MECH}/modules/${name}`
      const position = this.motorPosition(name)
      this.publish(`${base}/encoder`, Number(this.encoderReading(name).toFixed(3)))
      this.publish(`${base}/azimuth/mechanism/position`, position)
      // YAGSL publishes this only after 2026.12.18. Without it, the checks fall back to the mechanism position.
      this.publish(`${base}/azimuth/rotor/position`, position * angleRatio(this.deployed!, name))
      this.publish(`${base}/azimuth/mechanism/velocity`, r.azimuthSpeed)
      this.publish(`${base}/azimuth/current/stator`, r.azimuthCurrent)
      this.publish(`${base}/azimuth/closedloop/period`, 0.001)
      this.publish(`${base}/azimuth/closedloop/measurementDelay`, 0.001)
      this.publish(`${base}/drive/measurement/position`, this.driveDistance(name))
      this.publish(`${base}/drive/measurement/velocity`, r.driveSpeed)
      this.publish(`${base}/drive/current/stator`, r.driveCurrent)
      this.publish(`${base}/drive/closedloop/period`, 0.001)
      this.publish(`${base}/drive/closedloop/measurementDelay`, 0.001)
      statesView.setFloat64(i * 16, r.driveSpeed, true)
      statesView.setFloat64(i * 16 + 8, position * 2 * Math.PI, true)
      const { front, left } = this.deployed!.modules[name].location
      const want = azimuthOn
        ? (this.num(`${TUNE}/modules/azimuth/angle`) * Math.PI) / 180
        : inPlace
          ? Math.atan2(front, -left)
          : position * 2 * Math.PI
      desiredView.setFloat64(i * 16, driveOn ? this.num(`${TUNE}/modules/drive/velocity`) : 0, true)
      desiredView.setFloat64(i * 16 + 8, want, true)
    })
    this.publish(`${MECH}/states/current`, states)
    this.publish(`${MECH}/states/desired`, desired)
    const gyro = new Uint8Array(8)
    new DataView(gyro.buffer).setFloat64(0, this.gyroAngle(), true)
    this.publish(`${MECH}/gyro`, gyro)
    this.publish(`${MECH}/rotation`, gyro)
    // The ControlWord: Utility mode, Driver Station attached, enabled or not.
    const control = new Uint8Array(8)
    control[7] = 0b11 | (this.enabled ? 0b100 : 0) | 0b100000
    this.publish("/DriverStation/ControlWord", control)
    // Tuning values set at boot still need sending once.
    for (const [topic, value] of Array.from(this.demoValues)) {
      if (topic.startsWith(TUNE) && !this.demoAnnounced.has(topic)) {
        this.demoAnnounced.add(topic)
        this.demoSampleListeners.forEach((l) => l(topic, this.timeUs, value))
      }
    }
    this.demoNotify()
  }

  /** Like NetworkTables, a value is only sent when it changes. */
  private publish(topic: string, value: unknown) {
    const before = this.demoValues.get(topic)
    if (before === value) return
    if (value instanceof Uint8Array && before instanceof Uint8Array && value.length === before.length && value.every((b, i) => b === before[i])) return
    this.demoValues.set(topic, value)
    this.demoSampleListeners.forEach((l) => l(topic, this.timeUs, value))
    this.demoNotify()
  }

  private demoNotify() {
    if (this.demoNotifyScheduled) return
    this.demoNotifyScheduled = true
    const flush = () => {
      this.demoNotifyScheduled = false
      this.demoVersion++
      this.demoListeners.forEach((l) => l())
    }
    if (typeof requestAnimationFrame === "function") requestAnimationFrame(flush)
    else setTimeout(flush, 16)
  }
}

/** Turn a module, unless it binds: then it stops just short of where it binds. */
function moveAngle(p: Physical, change: number) {
  let angle = p.angle + change
  if (p.bindStop !== null) angle = Math.min(p.bindStop - 0.001, Math.max(p.bindStop - 0.999, angle))
  p.angle = angle
}

/** The corner a physical module sits in. */
function cornerHolding(physical: Record<Corner, Physical>, p: Physical): Corner {
  return (Object.keys(physical) as Corner[]).find((c) => physical[c] === p)!
}

/** The demo robot's hardware, built as the config says. */
function build(config: ConfigData): Record<Corner, Physical> {
  const made = (name: ModuleName): Physical => {
    const m = config.modules[name]
    const base = {
      encoderId: m.absoluteEncoder.id,
      angleReversed: m.inverted.angle,
      driveReversed: m.inverted.drive,
      encoderReversed: m.absoluteEncoderInverted,
      angleRatio: angleRatio(config, name),
    }
    return {
      builtAs: name,
      home: "frontleft" as Corner,
      base,
      driveId: m.drive.id,
      angleId: m.angle.id,
      ...base,
      angle: 0,
      distance: 0,
      bindStop: null,
    }
  }
  // Each module in the corner the config puts it in, unless the config doubles one up.
  const corners = {} as Record<Corner, Physical>
  for (const name of MODULE_KEYS) {
    const corner = cornerOf(config, name)
    if (!corners[corner]) corners[corner] = made(name)
  }
  for (const name of MODULE_KEYS) {
    if (Object.values(corners).some((p) => p.builtAs === name)) continue
    const free = MODULE_KEYS.find((c) => !corners[c])!
    corners[free] = made(name)
  }
  for (const corner of MODULE_KEYS) {
    corners[corner].home = corner
    corners[corner].angle = START_ANGLE[corner]
  }
  return corners
}

/**
 * Faults for a new demo robot: two random modules get one or two each, and sometimes the two are swapped or have their
 * absolute encoders' CAN IDs swapped. The other two modules are left alone, so they pass.
 */
function randomFaults(encodersHaveIds: boolean): DemoOp[] {
  const pick = <T>(list: T[], n: number) => [...list].sort(() => Math.random() - 0.5).slice(0, n)
  const [a, b] = pick(MODULE_KEYS, 2)
  const kinds = ["encoder-inverted", "motor-inverted", "drive-inverted", "gearing", "binding"] as const
  const ops: DemoOp[] = []
  for (const corner of [a, b]) {
    for (const kind of pick([...kinds], 1 + Math.floor(Math.random() * 2))) ops.push({ kind, corner })
  }
  const roll = Math.random()
  if (roll < 0.3) ops.push({ kind: "swap-modules", a, b })
  else if (roll < 0.6 && encodersHaveIds) ops.push({ kind: "swap-encoder-ids", a, b })
  return ops
}
