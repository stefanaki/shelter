"use client"

import * as React from "react"
import * as TabsPrimitive from "@radix-ui/react-tabs"

import { cn } from "../../lib/utils"
import { FOCUS_RING, mergeRefs, useTvFocus } from "../shelter/focus"

const Tabs = TabsPrimitive.Root

const TabsList = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.List>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.List>
>(({ className, ...props }, ref) => (
  <TabsPrimitive.List
    ref={ref}
    className={cn(
      "inline-flex h-9 items-center justify-center rounded-lg bg-muted p-1 text-muted-foreground",
      className
    )}
    {...props}
  />
))
TabsList.displayName = TabsPrimitive.List.displayName

const TabsTrigger = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.Trigger>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.Trigger> & {
    /** norigin's key for this tab, to move the TV's focus to it. */
    focusKey?: string
  }
>(({ className, focusKey, ...props }, ref) => {
  // TV remote (docs/ui.md §6): OK sends mouse down, on which Radix selects a tab.
  const own = React.useRef<HTMLButtonElement | null>(null)
  const focus = useTvFocus<HTMLButtonElement>({
    disabled: props.disabled,
    focusKey,
    onPress: () => {
      own.current?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }))
      // Radix focuses a pressed tab; its arrow keys would then switch tabs under norigin.
      own.current?.blur()
    },
  })
  const refs = React.useMemo(() => mergeRefs(ref, focus.ref, own), [ref, focus.ref])
  return (
    <TabsPrimitive.Trigger
      ref={refs}
      {...focus.focusProps}
      className={cn(
        "inline-flex items-center justify-center whitespace-nowrap rounded-md px-3 py-1 text-sm font-medium ring-offset-background transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 data-[state=active]:bg-background data-[state=active]:text-foreground data-[state=active]:shadow",
        FOCUS_RING,
        className
      )}
      {...props}
    />
  )
})
TabsTrigger.displayName = TabsPrimitive.Trigger.displayName

const TabsContent = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.Content>
>(({ className, ...props }, ref) => (
  <TabsPrimitive.Content
    ref={ref}
    className={cn(
      "mt-2 ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
      className
    )}
    {...props}
  />
))
TabsContent.displayName = TabsPrimitive.Content.displayName

export { Tabs, TabsList, TabsTrigger, TabsContent }
