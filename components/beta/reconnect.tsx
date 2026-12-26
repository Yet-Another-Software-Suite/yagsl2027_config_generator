"use client"

import { useEffect, useState } from "react"
import { Loader2, Plug } from "lucide-react"
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { targetHost, type LiveTarget } from "@/lib/live-nt"
import { ON_SYSTEMCORE } from "@/lib/site"
import { useLive } from "@/components/live/live-context"

/** How long to try before saying what to check. */
const HELP_AFTER_MS = 5000

/**
 * Refreshing the page drops the connection to the robot. This offers to connect again from the step that's open, to the
 * robot connected to last, rather than going back to Connect. Put off, a bar with the same button stays.
 */
export function Reconnect({ team, onSettings }: { team: string; onSettings: () => void }) {
  const live = useLive()
  const [putOff, setPutOff] = useState(false)
  const [slow, setSlow] = useState(false)
  // Pressed here. A connection the robot dropped, such as by restarting, comes back by itself, so it gets no popup.
  const [asked, setAsked] = useState(false)
  // Served from a SystemCore, the robot is the one serving the page.
  const target: LiveTarget =
    live.lastTarget ?? (ON_SYSTEMCORE ? { kind: "custom", host: window.location.hostname } : { kind: "robot", team: live.team || team })
  const host = targetHost(target)
  const connecting = live.status === "connecting"

  useEffect(() => {
    setSlow(false)
    if (!connecting) return
    const id = setTimeout(() => setSlow(true), HELP_AFTER_MS)
    return () => clearTimeout(id)
  }, [connecting])

  const connected = live.status === "connected"
  useEffect(() => {
    if (connected) setAsked(false)
  }, [connected])

  if (connected) return null
  const reconnect = () => {
    if (!host) return
    setAsked(true)
    void live.connect(target, host)
  }
  const button = (
    <Button size="sm" disabled={connecting || !host} onClick={reconnect}>
      {connecting ? <Loader2 className="h-4 w-4 motion-safe:animate-spin" /> : <Plug className="h-4 w-4" />}
      {connecting ? "Connecting..." : "Reconnect"}
    </Button>
  )
  const help = "Still trying. Check that the robot is on and this computer is on its network."

  return (
    <>
      <div role="status" className="flex flex-wrap items-center gap-3 rounded-md border border-amber-600/40 bg-amber-500/10 px-3 py-2">
        <p className="text-sm text-amber-700 dark:text-amber-400">
          {connecting ? (slow ? help : `Connecting to ${live.host}...`) : "Not connected to the robot."}
        </p>
        {button}
        <Button size="sm" variant="ghost" onClick={onSettings}>
          Connection settings
        </Button>
      </div>
      <AlertDialog open={!putOff && (asked || !connecting)} onOpenChange={(open) => !open && setPutOff(true)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Reconnect to the robot?</AlertDialogTitle>
            <AlertDialogDescription>
              {connecting && slow
                ? help
                : host
                  ? `This page isn't connected to the robot at ${host} anymore. Your progress is saved, so you can carry on from here.`
                  : "This page isn't connected to the robot anymore. Your progress is saved. Enter its team number or address in Connection settings."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Not now</AlertDialogCancel>
            <Button variant="outline" className="bg-transparent" onClick={onSettings}>
              Connection settings
            </Button>
            {button}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
