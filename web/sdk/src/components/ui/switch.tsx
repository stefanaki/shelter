"use client"

import * as React from "react"
import * as SwitchPrimitives from "@radix-ui/react-switch"

import { cn } from "../../lib/utils"
import { FOCUS_RING, mergeRefs, useTvFocus } from "../shelter/focus"

const Switch = React.forwardRef<
  React.ElementRef<typeof SwitchPrimitives.Root>,
  React.ComponentPropsWithoutRef<typeof SwitchPrimitives.Root>
>(({ className, ...props }, ref) => {
  // Reachable with the TV remote through norigin (docs/ui.md §6).
  const focus = useTvFocus<HTMLButtonElement>({ disabled: props.disabled })
  const refs = React.useMemo(() => mergeRefs(ref, focus.ref), [ref, focus.ref])
  return (
  <SwitchPrimitives.Root
    // Checked is the flavour's "on" colour (docs/ui.md §4).
    className={cn(
      "peer inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:bg-on data-[state=unchecked]:bg-input",
      FOCUS_RING,
      className
    )}
    {...focus.focusProps}
    {...props}
    ref={refs}
  >
    <SwitchPrimitives.Thumb
      className={cn(
        "pointer-events-none block h-4 w-4 rounded-full bg-background data-[state=checked]:bg-on-foreground shadow-lg ring-0 transition-transform data-[state=checked]:translate-x-4 data-[state=unchecked]:translate-x-0"
      )}
    />
  </SwitchPrimitives.Root>
  )
})
Switch.displayName = SwitchPrimitives.Root.displayName

export { Switch }
