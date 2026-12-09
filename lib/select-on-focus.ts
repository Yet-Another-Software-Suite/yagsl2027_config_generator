import type { FocusEvent, KeyboardEvent, MouseEvent } from "react"

/**
 * Props for an input whose whole value is selected when it gains focus, so typing replaces it.
 * Used for CAN IDs, which are nearly always changed outright rather than added to.
 *
 * A click focuses the input and then fires mouseup, which would collapse the selection to a caret,
 * so the mouseup that follows a focus is cancelled. Later clicks, or any once typing starts, place
 * the caret as usual.
 */
export const selectAllOnFocus = {
  onFocus: (e: FocusEvent<HTMLInputElement>) => {
    e.currentTarget.select()
    e.currentTarget.dataset.selectAllPending = "true"
  },
  onMouseUp: (e: MouseEvent<HTMLInputElement>) => {
    if (e.currentTarget.dataset.selectAllPending) {
      e.preventDefault()
      delete e.currentTarget.dataset.selectAllPending
    }
  },
  onKeyDown: (e: KeyboardEvent<HTMLInputElement>) => {
    delete e.currentTarget.dataset.selectAllPending
  },
  onBlur: (e: FocusEvent<HTMLInputElement>) => {
    delete e.currentTarget.dataset.selectAllPending
  },
}

/**
 * A CAN ID field: whole numbers from 0 to 62, so "-", "+", "." and "e" can't be typed.
 */
export const canIdInput = {
  type: "number",
  min: 0,
  max: 62,
  step: 1,
  inputMode: "numeric",
  onKeyDown: (e: KeyboardEvent<HTMLInputElement>) => {
    if (["-", "+", ".", ",", "e", "E"].includes(e.key)) e.preventDefault()
  },
} as const

/** A CAN ID from a field's text, keeping only its digits (as from a paste); empty is not set yet (NaN). */
export const parseCanId = (text: string) => {
  const digits = text.replace(/\D/g, "")
  return digits === "" ? Number.NaN : Number(digits)
}
