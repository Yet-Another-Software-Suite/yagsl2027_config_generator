// The config the form starts with, and the rules for changing it that the generator and the beta share.

import type { ConfigData, ModuleConfigData } from "./types"
import { withMotorDefaults } from "./default-gains"
import { type ModuleInversion, findModuleType, moduleInversion } from "./module-presets"

export type ModuleName = keyof ConfigData["modules"]

export const MODULE_NAMES: Record<ModuleName, string> = {
  frontleft: "Front Left",
  frontright: "Front Right",
  backleft: "Back Left",
  backright: "Back Right",
}

export const MODULE_KEYS = Object.keys(MODULE_NAMES) as ModuleName[]

/** Every module with the picked module type and configuration's inversions; unchanged when nothing was picked. */
export function withInversion(modules: ConfigData["modules"], picked: ModuleInversion | undefined): ConfigData["modules"] {
  // Only picking a module type sets the inversions; other changes to the properties leave them alone.
  if (!picked) return modules
  // An inversion the module type doesn't give is turned off.
  const inversion = picked
  const set = (module: ModuleConfigData) => ({
    ...module,
    inverted: {
      ...module.inverted,
      angle: inversion.angleMotor ?? false,
      drive: inversion.driveMotor ?? false,
    },
    absoluteEncoderInverted: inversion.absoluteEncoder ?? false,
  })
  return {
    frontleft: set(modules.frontleft),
    frontright: set(modules.frontright),
    backleft: set(modules.backleft),
    backright: set(modules.backright),
  }
}

/** The drive or angle motor type most of the modules use (three of the four), if there is one. */
function majorityMotorType(modules: ConfigData["modules"], side: "drive" | "angle"): string | undefined {
  const counts = new Map<string, number>()
  for (const module of Object.values(modules)) {
    counts.set(module[side].type, (counts.get(module[side].type) ?? 0) + 1)
  }
  return [...counts].find(([, count]) => count > Object.keys(modules).length / 2)?.[0]
}

/**
 * The config with one module changed. The PID gains are shared by every module, so they switch to a motor's defaults
 * only once most modules (three of the four) use that motor, and not if the user has already typed their own.
 */
export function withModule(config: ConfigData, name: ModuleName, updated: ModuleConfigData): ConfigData {
  const modules = { ...config.modules, [name]: updated }
  let pidfproperties = config.pidfproperties
  for (const side of ["drive", "angle"] as const) {
    const before = majorityMotorType(config.modules, side)
    const after = majorityMotorType(modules, side)
    if (after && after !== before) {
      pidfproperties = withMotorDefaults(pidfproperties, side, after)
    }
  }
  return { ...config, modules, pidfproperties }
}

// The form starts with an SDS MK4i L2.
const DEFAULT_MODULE_TYPE = findModuleType("sds-mk4i")!
const DEFAULT_MODULE_CONFIGURATION = DEFAULT_MODULE_TYPE.configurations.find((c) => c.id === "l2")!
const DEFAULT_INVERSION = moduleInversion(DEFAULT_MODULE_TYPE, DEFAULT_MODULE_CONFIGURATION)

function defaultModule(firstId: number, front: number, left: number): ModuleConfigData {
  return {
    drive: { type: "sparkmax_neo", id: firstId, canbus: "" },
    angle: { type: "sparkmax_neo", id: firstId + 1, canbus: "" },
    inverted: { drive: DEFAULT_INVERSION.driveMotor ?? false, angle: DEFAULT_INVERSION.angleMotor ?? false },
    absoluteEncoder: { type: "cancoder_can", id: firstId + 2, channel: 0, canbus: "" },
    absoluteEncoderOffset: 0,
    absoluteEncoderInverted: DEFAULT_INVERSION.absoluteEncoder ?? false,
    location: { front, left },
  }
}

export const DEFAULT_CONFIG: ConfigData = {
  swervedrive: {
    gyro: {
      type: "pigeon2_can",
      id: 0,
      canbus: "",
    },
    gyroAxis: "yaw",
    gyroInvert: false,
    modules: ["frontleft.json", "frontright.json", "backleft.json", "backright.json"],
  },
  modules: {
    frontleft: defaultModule(1, 10, 10),
    frontright: defaultModule(4, 10, -10),
    backleft: defaultModule(7, -10, 10),
    backright: defaultModule(10, -10, -10),
  },
  physicalproperties: {
    gearing: {
      drive: { gearRatio: DEFAULT_MODULE_CONFIGURATION.driveGearRatio, diameter: DEFAULT_MODULE_TYPE.wheelDiameter },
      angle: { gearRatio: DEFAULT_MODULE_TYPE.angleGearRatio },
    },
  },
  // The default PID gains for the default sparkmax_neo modules (lib/default-gains.ts).
  pidfproperties: {
    drive: { p: 1, i: 0, d: 0 },
    angle: { p: 40, i: 0, d: 0.3 },
  },
}

/** A module with nothing picked yet, for Guided Setup's blank config. */
function blankModule(): ModuleConfigData {
  return {
    drive: { type: "", id: Number.NaN, canbus: "" },
    angle: { type: "", id: Number.NaN, canbus: "" },
    inverted: { drive: false, angle: false },
    absoluteEncoder: { type: "", id: Number.NaN, channel: Number.NaN, canbus: "" },
    absoluteEncoderOffset: 0,
    absoluteEncoderInverted: false,
    location: { front: Number.NaN, left: Number.NaN },
  }
}

/**
 * A config with nothing picked or typed in: empty types and NaN numbers, which the forms show as empty. Guided Setup
 * starts a new config from it, so every field is chosen on purpose and checked (lib/config-validation.ts).
 */
export const BLANK_CONFIG: ConfigData = {
  swervedrive: {
    gyro: { type: "", id: Number.NaN, canbus: "" },
    gyroAxis: "yaw",
    gyroInvert: false,
    modules: ["frontleft.json", "frontright.json", "backleft.json", "backright.json"],
  },
  modules: {
    frontleft: blankModule(),
    frontright: blankModule(),
    backleft: blankModule(),
    backright: blankModule(),
  },
  physicalproperties: {
    gearing: {
      drive: { gearRatio: Number.NaN, diameter: Number.NaN },
      angle: { gearRatio: Number.NaN },
    },
  },
  pidfproperties: DEFAULT_CONFIG.pidfproperties,
}
