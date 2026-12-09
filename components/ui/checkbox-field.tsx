"use client"

import type { ReactNode } from "react"
import { Checkbox } from "@/components/ui/checkbox"
import { cn } from "@/lib/utils"

/**
 * A checkbox styled as a form field, the height and border of the inputs and selects beside it, so it lines up with
 * them instead of floating on its own. The whole row is the label.
 */
export function CheckboxField({
  id,
  checked,
  disabled,
  onCheckedChange,
  children,
  className,
}: {
  id: string
  checked: boolean
  disabled?: boolean
  onCheckedChange: (checked: boolean) => void
  children: ReactNode
  className?: string
}) {
  return (
    <label
      htmlFor={id}
      className={cn(
        "flex h-9 w-full items-center gap-2.5 rounded-md border border-input bg-transparent px-3 text-sm shadow-xs dark:bg-input/30",
        "transition-[color,border-color] has-[:focus-visible]:border-ring",
        checked && "border-primary/60",
        disabled ? "cursor-not-allowed text-muted-foreground" : "cursor-pointer hover:border-primary/60",
        className,
      )}
    >
      <Checkbox id={id} checked={checked} disabled={disabled} onCheckedChange={(value) => onCheckedChange(value === true)} />
      <span className="min-w-0 truncate">{children}</span>
    </label>
  )
}
