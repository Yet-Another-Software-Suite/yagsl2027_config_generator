// Builds a whole robot project in the browser for Guided Setup (the beta): the latest YAGSL release's example project,
// with the config from the form in src/main/deploy/swerve/base and the team number set.
//
// Each YAGSL release uploads its example projects to the CDN, which config.yagsl.com serves at /yagsl-examples/. The
// SystemCore package carries its own copy at the same path, since the robot may have no internet.

import JSZip from "jszip"
import { withBasePath } from "./base-path"
import { configFiles } from "./zip-utils"
import type { ConfigData } from "./types"

export type Framework = "commands2" | "commands3"

export const FRAMEWORKS: { value: Framework; label: string }[] = [
  { value: "commands2", label: "Commands v2" },
  { value: "commands3", label: "Commands v3" },
]

/** Where the example projects live. A copy of the site served from anywhere else (pnpm dev) falls back to the CDN's. */
const EXAMPLES = [withBasePath("/yagsl-examples"), "https://config.yagsl.com/yagsl-examples"]

/** Where the example project keeps its swerve config, inside the project. */
export const CONFIG_DIR = "src/main/deploy/swerve/base"

async function fetchExample(file: string): Promise<Response> {
  let lastError: unknown = null
  for (const base of EXAMPLES) {
    try {
      const res = await fetch(`${base}/${file}`, { cache: "no-cache" })
      // A static host answers a missing file with its 404 page, so check it is the file asked for.
      const type = res.headers.get("content-type") ?? ""
      if (res.ok && !type.includes("text/html")) return res
      lastError = new Error(`${base}/${file} answered ${res.status}`)
    } catch (error) {
      lastError = error
    }
  }
  throw new Error(
    `Couldn't download the YAGSL example project (${lastError instanceof Error ? lastError.message : "no answer"}). Check your internet connection and try again.`,
  )
}

/** The YAGSL version of the example projects, such as "2026.12.01", or null if it can't be read. */
export async function examplesVersion(): Promise<string | null> {
  try {
    const release = await (await fetchExample("release.json")).json()
    return typeof release.version === "string" ? release.version : null
  } catch {
    return null
  }
}

/** The project's folder (and zip) name, such as yagsl-swerve-9658. */
export function projectName(team: string): string {
  return team ? `yagsl-swerve-${team}` : "yagsl-swerve"
}

/** The example project for `framework`, with this config and team number, as a zip with one folder in it. */
export async function buildProject(config: ConfigData, framework: Framework, team: string): Promise<Blob> {
  // Check the config first, so a bad config fails before anything is downloaded.
  const files = configFiles(config)
  const example = await JSZip.loadAsync(await (await fetchExample(`example-${framework}.zip`)).arrayBuffer())
  const name = projectName(team)
  const project = new JSZip()

  const entries = Object.values(example.files).filter((entry) => !entry.dir)
  for (const entry of entries) {
    // Every file is in the example's one top folder (commands2/ or commands3/).
    const path = entry.name.slice(entry.name.indexOf("/") + 1)
    // The example's own config is replaced by this one.
    if (path.startsWith(`${CONFIG_DIR}/`)) continue
    let data: string | Uint8Array = await entry.async("uint8array")
    if (path === ".wpilib/wpilib_preferences.json" && team) {
      const preferences = JSON.parse(new TextDecoder().decode(data))
      preferences.teamNumber = Number.parseInt(team, 10)
      data = JSON.stringify(preferences, null, 2) + "\n"
    }
    // Keep gradlew runnable on macOS and Linux.
    project.file(`${name}/${path}`, data, {
      unixPermissions: entry.unixPermissions ?? undefined,
      dosPermissions: entry.dosPermissions ?? undefined,
      date: entry.date,
    })
  }
  for (const [path, text] of Object.entries(files)) {
    project.file(`${name}/${CONFIG_DIR}/${path}`, text + "\n")
  }
  return project.generateAsync({ type: "blob", platform: "UNIX", compression: "DEFLATE" })
}
