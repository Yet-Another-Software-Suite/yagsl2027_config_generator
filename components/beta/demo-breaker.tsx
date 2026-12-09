"use client"

// Demo mode's way to break the robot: click a module in the swerve widget, then pick what's wrong with the module in
// that corner. The demo robot changes right away, as if it were rewired.

import { createContext, useContext, useState, type ReactNode } from "react"
import { FlaskConical } from "lucide-react"
import { Checkbox } from "@/components/ui/checkbox"
import { MODULE_KEYS } from "@/lib/config-state"
import type { Corner, DemoNT, DemoOp } from "@/lib/demo-nt"

/** The demo robot, when Guided Setup is in demo mode. */
export const DemoContext = createContext<DemoNT | null>(null)

export function useDemo() {
  return useContext(DemoContext)
}

const CORNER_NAMES: Record<Corner, string> = {
  frontleft: "front left",
  frontright: "front right",
  backleft: "back left",
  backright: "back right",
}

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: () => void }) {
  return (
    <label className="flex cursor-pointer items-start gap-2 text-left text-sm">
      <Checkbox checked={checked} onCheckedChange={onChange} className="mt-0.5" />
      <span>{label}</span>
    </label>
  )
}

/**
 * The demo robot's hardware faults of the module in one corner, each one a toggle. They change the robot at once;
 * `onToggle` hears each one, so the pane can undo them on Cancel.
 */
export function DemoModuleFaults({ demo, corner, onToggle }: { demo: DemoNT; corner: Corner; onToggle?: (op: DemoOp) => void }) {
  const [, setTick] = useState(0)
  const faults = demo.faultsAt(corner)
  if (!faults) return null
  const change = (op: DemoOp) => {
    demo.change(op)
    setTick((t) => t + 1)
    onToggle?.(op)
  }
  const others = MODULE_KEYS.filter((c) => c !== corner)
  return (
    <DemoSection>
      <Toggle label="Absolute encoder reads backwards" checked={faults.encoderInverted} onChange={() => change({ kind: "encoder-inverted", corner })} />
      <Toggle label="Azimuth motor reads backwards" checked={faults.motorInverted} onChange={() => change({ kind: "motor-inverted", corner })} />
      <Toggle label="Drive motor reads backwards" checked={faults.driveInverted} onChange={() => change({ kind: "drive-inverted", corner })} />
      <Toggle label="Wrong azimuth gear installed" checked={faults.gearing} onChange={() => change({ kind: "gearing", corner })} />
      <Toggle label="Built wrong, gets stuck partway around" checked={faults.binding} onChange={() => change({ kind: "binding", corner })} />
      {others.map((c) => (
        <Toggle
          key={`swap-${c}`}
          label={`Swapped with the ${CORNER_NAMES[c]} module`}
          checked={faults.holdsFrom === c}
          onChange={() => change({ kind: "swap-modules", a: corner, b: c })}
        />
      ))}
      {demo.encodersHaveIds() &&
        others.map((c) => (
          <Toggle
            key={`ids-${c}`}
            label={`Encoder CAN ID swapped with the ${CORNER_NAMES[c]} module`}
            checked={faults.encoderIdFrom === c}
            onChange={() => change({ kind: "swap-encoder-ids", a: corner, b: c })}
          />
        ))}
    </DemoSection>
  )
}

/** The demo robot's gyro fault. */
export function DemoGyroFault({ demo, onToggle }: { demo: DemoNT; onToggle?: (op: DemoOp) => void }) {
  const [, setTick] = useState(0)
  return (
    <DemoSection>
      <Toggle
        label="Gyro reads backwards"
        checked={demo.gyroInverted()}
        onChange={() => {
          demo.change({ kind: "gyro-inverted" })
          setTick((t) => t + 1)
          onToggle?.({ kind: "gyro-inverted" })
        }}
      />
    </DemoSection>
  )
}

function DemoSection({ children }: { children: ReactNode }) {
  return (
    <fieldset className="space-y-2 rounded-md border border-dashed border-primary/50 p-3">
      <legend className="flex items-center gap-1.5 px-1 font-mono text-[11px] uppercase tracking-wider text-primary">
        <FlaskConical className="h-3.5 w-3.5" /> Demo hardware faults
      </legend>
      {children}
    </fieldset>
  )
}
