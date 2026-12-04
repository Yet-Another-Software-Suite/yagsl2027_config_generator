import type { ConfigData } from "./types"

/** The generator's tabs, in order. */
export const TABS = ["properties", "gyro", "frontleft", "frontright", "backleft", "backright", "pidf"] as const
export type Tab = (typeof TABS)[number]

/** The part of the config each tab edits. The Gyro tab edits the gyro fields of swervedrive, Properties the rest. */
function tabSlice(config: ConfigData, tab: Tab): unknown {
  const { gyro, gyroAxis, gyroInvert, ...drive } = config.swervedrive
  switch (tab) {
    case "properties":
      return [config.physicalproperties, drive]
    case "gyro":
      return [gyro, gyroAxis, gyroInvert]
    case "pidf":
      return config.pidfproperties
    default:
      return config.modules[tab]
  }
}

/**
 * A value as text that only its values decide: keys sorted, and without the `$schema` a loaded file carries, so a
 * config loaded from a zip matches the form it was made from.
 */
function canonical(value: unknown): string {
  return JSON.stringify(value, (key, v) => {
    if (key === "$schema") return undefined
    if (v && typeof v === "object" && !Array.isArray(v)) {
      return Object.fromEntries(Object.keys(v).sort().map((k) => [k, (v as Record<string, unknown>)[k]]))
    }
    return v
  })
}

/** The tabs whose values differ between two configs. */
export function changedTabs(before: ConfigData, after: ConfigData): Tab[] {
  return TABS.filter((tab) => canonical(tabSlice(before, tab)) !== canonical(tabSlice(after, tab)))
}
