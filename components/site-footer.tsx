"use client"

import { useEffect, useState } from "react"
import { Download, Github } from "lucide-react"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { ON_SYSTEMCORE, REPO, REPO_URL } from "@/lib/site"

const VERSION = process.env.NEXT_PUBLIC_APP_VERSION ?? ""
/** A build from CI has a version such as 0.1.0+12.abc1234, ending in the short hash of its commit. */
const COMMIT = /\+\d+\.([0-9a-f]{7,40})$/.exec(VERSION)?.[1]

const RELEASES_URL = `${REPO_URL}/releases/latest`

/** The .ipk the Pages deploy built from the same commit and serves beside the site. */
const BUILT_IPK_FILE = process.env.NEXT_PUBLIC_IPK_FILE
const BUILT_IPK_VERSION = process.env.NEXT_PUBLIC_IPK_VERSION
const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH || ""

interface Ipk {
  url: string
  version: string
}

const BUILT_IPK: Ipk | null =
  BUILT_IPK_FILE && BUILT_IPK_VERSION
    ? { url: `${BASE_PATH}/${encodeURIComponent(BUILT_IPK_FILE)}`, version: BUILT_IPK_VERSION }
    : null

/**
 * Links to the .ipk built with this copy of the site. A build without one, such as `pnpm dev`, links to the .ipk
 * attached to the latest GitHub release instead, or the releases page if it can't be found.
 */
function IpkDownload() {
  const [latest, setLatest] = useState<Ipk | null>(null)
  const ipk = BUILT_IPK ?? latest

  useEffect(() => {
    if (BUILT_IPK) return
    const controller = new AbortController()
    fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
      headers: { Accept: "application/vnd.github+json" },
      signal: controller.signal,
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((release) => {
        const asset = release?.assets?.find((a: { name: string }) => a.name.endsWith(".ipk"))
        if (asset) setLatest({ url: asset.browser_download_url, version: release.tag_name })
      })
      .catch(() => {})
    return () => controller.abort()
  }, [])

  return (
    <div className="flex flex-col items-center gap-x-3 gap-y-1 md:flex-row">
      <Button variant="outline" size="sm" className="bg-transparent" asChild>
        <a
          href={ipk?.url ?? RELEASES_URL}
          download={BUILT_IPK ? BUILT_IPK_FILE : undefined}
          target={ipk ? undefined : "_blank"}
          rel="noreferrer"
          data-live="ipk-download"
        >
          <Download className="h-4 w-4" />
          Download for SystemCore (.ipk)
        </a>
      </Button>
      <span className="text-center text-xs text-muted-foreground md:text-left" data-live="ipk-hint">
        Install it by dragging the .ipk onto http://robot.local, then open the yagsl-config tile.
      </span>
    </div>
  )
}

/**
 * The footer the YASS web tools share: who made it and its source, then a download of this build as a SystemCore
 * package with how to install it, and its version.
 */
/** A team that tested the generator on its robot, linked to the team's own website. */
function TeamLink({ team, href }: { team: string; href: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      aria-label={`Team ${team}'s website`}
      className="font-medium underline underline-offset-4 transition-colors hover:text-foreground"
    >
      {team}
    </a>
  )
}

export function SiteFooter({ className }: { className?: string }) {
  const label = `YAGSL Config Generator v${VERSION}`
  return (
    <footer className={cn("no-print border-t border-border py-6 md:py-8", className)}>
      <div className="container mx-auto flex flex-col items-center justify-between gap-4 px-4 md:flex-row">
        <p className="text-center text-sm leading-loose text-muted-foreground md:text-left">
          Made with 💚 by nstrike, Rivet, and Yet Another Software Suite, and tested by{" "}
          <TeamLink team="8243" href="https://www.instagram.com/astrocircuits_8243/and" /> and{" "}
          <TeamLink team="2399" href="https://frc2399.org" />!
        </p>
        <a
          href={REPO_URL}
          target="_blank"
          rel="noreferrer"
          className="flex items-center gap-1 text-sm font-medium transition-colors hover:text-foreground/80"
        >
          <Github className="h-4 w-4" />
          <span>GitHub</span>
        </a>
      </div>
      <div className="container mx-auto mt-4 flex flex-col items-center justify-between gap-3 px-4 md:flex-row">
        {ON_SYSTEMCORE ? (
          <span className="text-xs text-muted-foreground">Served from this SystemCore.</span>
        ) : (
          <IpkDownload />
        )}
        <span className="font-mono text-xs text-muted-foreground" data-live="version">
          {COMMIT ? (
            <a
              href={`${REPO_URL}/commit/${COMMIT}`}
              target="_blank"
              rel="noreferrer"
              className="hover:text-foreground hover:underline"
              title="The commit this build came from"
            >
              {label}
            </a>
          ) : (
            label
          )}
        </span>
      </div>
    </footer>
  )
}
