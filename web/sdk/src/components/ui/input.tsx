import * as React from "react"

import { cn } from "../../lib/utils"
import { mergeRefs, useTvFocus } from "../shelter/focus"

const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<"input"> & { focusKey?: string }>(
  ({ className, type, focusKey, ...props }, ref) => {
    // Reachable with the TV remote (docs/ui.md §6); OK puts the caret in it, which opens the TV's keyboard.
    const focus = useTvFocus<HTMLInputElement>({ disabled: props.disabled, focusKey, onPress: () => focus.ref.current?.focus() })
    const refs = React.useMemo(() => mergeRefs(ref, focus.ref), [ref, focus.ref])
    return (
      <input
        type={type}
        className={cn(
          "flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-base shadow-sm transition-colors file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 md:text-sm",
          // The remote's focus draws FOCUS_RING's TV half; keyboard focus keeps the field's own ring.
          "data-[focused=true]:outline-none data-[focused=true]:ring-2 data-[focused=true]:ring-ring data-[focused=true]:ring-offset-2 data-[focused=true]:ring-offset-background",
          className
        )}
        ref={refs}
        {...focus.focusProps}
        {...props}
      />
    )
  }
)
Input.displayName = "Input"

export { Input }
