// Loading a config the user already has, for Guided Setup: a config zip, a folder, or a whole robot project as either.
// The config is wherever swervedrive.json sits with its modules folder beside it, such as src/main/deploy/swerve/base
// in a robot project.

import JSZip from "jszip"
import { uploadZip } from "./zip-utils"
import type { ConfigData } from "./types"

/** A file with its path inside what was picked or dropped, folders separated by "/". */
export interface PathFile {
  path: string
  file: Blob
}

/**
 * The folder (ending in "/", or "" for the top) that holds the config: the shallowest one with swervedrive.json and
 * modules/frontleft.json in it.
 */
function configRoot(paths: string[]): string | null {
  const all = new Set(paths)
  const roots = paths
    .filter((p) => p === "swervedrive.json" || p.endsWith("/swervedrive.json"))
    .map((p) => p.slice(0, -"swervedrive.json".length))
    .filter((root) => all.has(`${root}modules/frontleft.json`))
    .sort((a, b) => a.split("/").length - b.split("/").length)
  return roots[0] ?? null
}

/** The config in these files, wherever it sits among them. */
export async function configFromFiles(files: PathFile[]): Promise<ConfigData> {
  const paths = files.map((f) => f.path.replace(/^\/+/, ""))
  const root = configRoot(paths)
  if (root === null) {
    throw new Error("There's no swervedrive.json with a modules folder beside it in there.")
  }
  const zip = new JSZip()
  files.forEach((f, i) => {
    if (paths[i].startsWith(root)) zip.file(paths[i].slice(root.length), f.file)
  })
  return uploadZip(new File([await zip.generateAsync({ type: "blob" })], "config.zip"))
}

/** The config in a zip: a config zip, or a zip with the config anywhere inside, such as a whole robot project. */
export async function configFromZip(zipFile: Blob): Promise<ConfigData> {
  const zip = await JSZip.loadAsync(zipFile)
  const entries = Object.values(zip.files).filter((e) => !e.dir)
  return configFromFiles(await Promise.all(entries.map(async (e) => ({ path: e.name, file: await e.async("blob") }))))
}

/** Every file in a dropped folder, read through the browser's file system entries. */
async function readEntry(entry: FileSystemEntry): Promise<PathFile[]> {
  if (entry.isFile) {
    const file = await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject))
    return [{ path: entry.fullPath, file }]
  }
  const reader = (entry as FileSystemDirectoryEntry).createReader()
  const children: FileSystemEntry[] = []
  // A directory reader hands entries over in batches until it returns none.
  for (;;) {
    const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject))
    if (batch.length === 0) break
    children.push(...batch)
  }
  return (await Promise.all(children.map(readEntry))).flat()
}

/**
 * The config in what was dropped: a zip, a folder, or loose files. The entries are taken while the drop event is
 * running, since the browser only lets them be read then; reading their contents can finish later.
 */
export function configFromDrop(data: DataTransfer): Promise<ConfigData> {
  const entries = Array.from(data.items)
    .map((item) => item.webkitGetAsEntry?.())
    .filter((e): e is FileSystemEntry => !!e)
  const files = Array.from(data.files)
  return (async () => {
    if (entries.length === 1 && entries[0].isFile && files[0]?.name.toLowerCase().endsWith(".zip")) return configFromZip(files[0])
    if (entries.length > 0) return configFromFiles((await Promise.all(entries.map(readEntry))).flat())
    if (files.length === 1 && files[0].name.toLowerCase().endsWith(".zip")) return configFromZip(files[0])
    return configFromFiles(files.map((file) => ({ path: file.name, file })))
  })()
}

/** The config in a folder picked with a folder picker (each file knows its path inside it). */
export function configFromPickedFolder(files: FileList): Promise<ConfigData> {
  return configFromFiles(Array.from(files).map((file) => ({ path: file.webkitRelativePath || file.name, file })))
}
