// Ported from shadcn's Tailwind 4 registry (docs/ui.md §3): markup kept, classes in Tailwind 3.
import { CircleNotch } from "@phosphor-icons/react"
import * as React from "react"

import { cn } from "../../lib/utils"

function Spinner({ className, ...props }: React.ComponentProps<"svg">) {
  return (
    <CircleNotch
      role="status"
      aria-label="Loading"
      className={cn("h-4 w-4 animate-spin", className)}
      {...props}
    />
  )
}

export { Spinner }
