// What's missing or wrong in each part of a config, for Guided Setup: a part can only be marked done once it has none.

import type { ConfigData, ModuleConfigData } from "./types"
import { MODULE_KEYS, MODULE_NAMES, type ModuleName } from "./config-state"
import { canbusError, gyroConnection, moduleEncoderError } from "./config-options"

export type ConfigSection = "physical" | ModuleName | "swerve"

const CORNER_NAMES: Record<ModuleName, string> = {
  frontleft: "front left",
  frontright: "front right",
  backleft: "back left",
  backright: "back right",
}

const isCanId = (id: number) => Number.isInteger(id) && id >= 0 && id <= 62
const positive = (n: number) => Number.isFinite(n) && n > 0

/** Devices that can't share a CAN ID on the same bus: motor controllers by vendor, encoders by kind. */
function canFamily(type: string): string {
  if (/^(sparkmax|sparkflex)_/.test(type)) return "REV motor controller"
  if (/^talonfxs?_/.test(type)) return "CTRE motor controller"
  if (/^nova_/.test(type)) return "Thrifty Nova"
  return type.split("_")[0]
}

/** Every CAN device of the modules: what it is, its family, bus and ID. */
function canDevices(config: ConfigData) {
  return MODULE_KEYS.flatMap((m) => {
    const module = config.modules[m]
    const devices = [
      { module: m, what: "drive motor", type: module.drive.type, id: module.drive.id, canbus: module.drive.canbus },
      { module: m, what: "angle motor", type: module.angle.type, id: module.angle.id, canbus: module.angle.canbus },
    ]
    if (module.absoluteEncoder.type.endsWith("_can"))
      devices.push({ module: m, what: "absolute encoder", type: module.absoluteEncoder.type, id: module.absoluteEncoder.id, canbus: module.absoluteEncoder.canbus })
    return devices.filter((d) => d.type !== "" && isCanId(d.id))
  })
}

function moduleProblems(config: ConfigData, name: ModuleName): string[] {
  const module: ModuleConfigData = config.modules[name]
  const problems: string[] = []
  for (const [what, motor] of [
    ["drive motor", module.drive],
    ["angle motor", module.angle],
  ] as const) {
    if (!motor.type) problems.push(`Pick the ${what}.`)
    else if (!isCanId(motor.id)) problems.push(`The ${what}'s CAN ID must be a whole number from 0 to 62.`)
    const bus = motor.type ? canbusError(motor.type, motor.canbus) : null
    if (bus) problems.push(`The ${what}'s CAN bus: ${bus}`)
  }
  const encoder = module.absoluteEncoder.type
  if (!encoder) problems.push("Pick the absolute encoder.")
  else if (encoder.endsWith("_can") && !isCanId(module.absoluteEncoder.id))
    problems.push("The absolute encoder's CAN ID must be a whole number from 0 to 62.")
  else if ((encoder.endsWith("_dio") || encoder.endsWith("_analog")) && !(Number.isInteger(module.absoluteEncoder.channel) && module.absoluteEncoder.channel >= 0))
    problems.push("The absolute encoder's channel must be a whole number, 0 or more.")
  if (encoder && module.angle.type) {
    const error = moduleEncoderError(module)
    if (error) problems.push(error)
  }

  if (!Number.isFinite(module.absoluteEncoderOffset)) problems.push("Enter the absolute encoder offset (0 until it's measured).")

  const { front, left } = module.location
  if (!Number.isFinite(front) || !Number.isFinite(left)) problems.push("Enter the module's location, front and left.")
  else {
    const wantFront = name.startsWith("front") ? front > 0 : front < 0
    const wantLeft = name.endsWith("left") ? left > 0 : left < 0
    if (!wantFront || !wantLeft)
      problems.push(
        `The location puts this module somewhere other than the ${CORNER_NAMES[name]} corner: front should be ${name.startsWith("front") ? "positive" : "negative"} and left ${name.endsWith("left") ? "positive" : "negative"}.`,
      )
  }

  // A CAN ID another device of the same kind already uses on the same bus.
  const all = canDevices(config)
  for (const device of all.filter((d) => d.module === name)) {
    const clash = all.find(
      (other) =>
        other !== device &&
        other.id === device.id &&
        canFamily(other.type) === canFamily(device.type) &&
        (other.canbus || "0") === (device.canbus || "0"),
    )
    if (clash)
      problems.push(
        `The ${device.what}'s CAN ID ${device.id} is also ${clash.module === name ? "this module's" : `${MODULE_NAMES[clash.module]}'s`} ${clash.what}'s.`,
      )
  }
  return problems
}

/** What's missing or wrong in one part of the config; empty when it can be marked done. */
export function sectionProblems(config: ConfigData, section: ConfigSection): string[] {
  if (section === "physical") {
    const { drive, angle } = config.physicalproperties.gearing
    const problems: string[] = []
    if (!positive(drive.gearRatio) || !positive(angle.gearRatio) || !positive(drive.diameter)) {
      problems.push("Pick your module type and configuration, or enter the gear ratios and wheel diameter.")
    }
    return problems
  }
  if (section === "swerve") {
    const gyro = config.swervedrive.gyro
    if (!gyro.type) return ["Pick the gyro."]
    const onCan = gyro.type !== "custom" && gyroConnection(gyro.type) === "can"
    if (onCan && !isCanId(gyro.id)) return ["The gyro's CAN ID must be a whole number from 0 to 62."]
    const bus = onCan ? canbusError(gyro.type, gyro.canbus) : null
    return bus ? [`The gyro's CAN bus: ${bus}`] : []
  }
  return moduleProblems(config, section)
}
