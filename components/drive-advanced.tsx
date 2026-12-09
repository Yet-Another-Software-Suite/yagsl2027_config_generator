"use client"

import { useState } from "react"
import { ChevronRight } from "lucide-react"
import { Checkbox } from "@/components/ui/checkbox"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { Label } from "@/components/ui/label"
import type { SwervedriveConfig } from "@/lib/types"

interface DriveAdvancedSectionProps {
  config: SwervedriveConfig
  onChange: (config: SwervedriveConfig) => void
}

/**
 * Drive-wide settings from swervedrive.json that most robots leave alone, collapsed until opened: turning cosine
 * compensation off.
 */
export function DriveAdvancedSection({ config, onChange }: DriveAdvancedSectionProps) {
  const [open, setOpen] = useState(false)
  const cosineCompensation = config.cosineCompensation ?? true
  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger className="group flex w-full items-center gap-2 text-sm font-medium text-muted-foreground hover:text-foreground">
        <ChevronRight className="h-4 w-4 transition-transform group-data-[state=open]:rotate-90" aria-hidden="true" />
        Advanced
        {!cosineCompensation && <span className="font-normal">(cosine compensation off)</span>}
      </CollapsibleTrigger>
      <CollapsibleContent className="mt-4 space-y-6">
        <CosineCompensationField config={config} onChange={onChange} />
      </CollapsibleContent>
    </Collapsible>
  )
}

/** Turning cosine compensation off, without a collapsible of its own. */
export function CosineCompensationField({ config, onChange }: DriveAdvancedSectionProps) {
  // Written only when it's off: YAGSL turns it on when swervedrive.json leaves it out.
  const cosineCompensation = config.cosineCompensation ?? true
  return (
        <div>
          <h4 className="text-sm font-medium mb-3 text-muted-foreground">Cosine Compensation</h4>
          <div className="flex items-center space-x-2">
            <Checkbox
              id="cosine-compensation"
              aria-describedby="cosine-compensation-description"
              checked={cosineCompensation}
              onCheckedChange={(checked) => {
                const { cosineCompensation: _, ...rest } = config
                onChange(checked ? rest : { ...rest, cosineCompensation: false })
              }}
            />
            <Label htmlFor="cosine-compensation" className="cursor-pointer">
              Use cosine compensation
            </Label>
          </div>
          <p id="cosine-compensation-description" className="mt-2 max-w-prose text-sm text-muted-foreground">
            Slows each module&apos;s wheel by the cosine of how far the module still has to turn, so it doesn&apos;t
            push the robot the wrong way while it turns. On by default. Turning it off writes{" "}
            <code className="rounded-sm bg-muted px-1 py-0.5 font-mono text-xs">&quot;cosineCompensation&quot;: false</code>{" "}
            to swervedrive.json.
          </p>
        </div>
  )
}
