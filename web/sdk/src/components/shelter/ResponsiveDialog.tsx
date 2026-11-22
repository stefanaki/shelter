// One dialog API: a Drawer below `md`, a Dialog from `md` (U9). The title and the footer stay
// in place; the body scrolls between them.
import { useEffect, useRef, type Key, type ReactNode, type RefObject } from "react";
import { cn } from "../../lib/utils";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "../ui/dialog";
import { Drawer, DrawerContent, DrawerDescription, DrawerFooter, DrawerHeader, DrawerTitle } from "../ui/drawer";
import { MD_UP, useMediaQuery } from "./media-query";
import { ScrollRegion } from "./ScrollRegion";

/** `fit` takes the content's height; `fixed` keeps one size whatever the content, for content
 * that loads or changes while it shows (lists, a sheet that steps through items). */
export type DialogSize = "fit" | "fixed";

export interface ResponsiveDialogProps {
  open: boolean;
  onOpenChange(open: boolean): void;
  title: ReactNode;
  description?: ReactNode;
  /** Main actions, at the bottom. */
  footer?: ReactNode;
  /** `fit` by default. Either way, taller content scrolls in the body. */
  size?: DialogSize;
  /** What takes the focus on open, which may be a link (the Dialog's default passes links over). */
  initialFocus?: RefObject<HTMLElement | null>;
  /** When it changes, the body scrolls back to its top: a sheet that steps to another item. */
  scrollKey?: Key;
  children?: ReactNode;
}

// The Dialog keeps 2rem from the screen's edges; `fixed` is one height up to that. Its one
// column is its width: content wider than that (a shelf's row) scrolls in itself.
const DIALOG =
  "grid max-h-[calc(100dvh-4rem)] grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)_auto] gap-0 overflow-hidden p-0 outline-hidden";
const DIALOG_FIXED = "h-[min(46rem,calc(100dvh-4rem))] sm:max-w-2xl";

export function ResponsiveDialog({ open, onOpenChange, title, description, footer, size = "fit", initialFocus, scrollKey, children }: ResponsiveDialogProps) {
  const wide = useMediaQuery(MD_UP);
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const scroller = body.current?.closest('[data-radix-scroll-area-viewport], [data-scroll="dialog"]');
    if (scroller) scroller.scrollTop = 0;
  }, [scrollKey]);
  const focusOnOpen = (event: Event) => {
    if (!initialFocus?.current) return;
    event.preventDefault();
    initialFocus.current.focus({ preventScroll: true }); // a tall dialog opens at its top
  };
  if (wide) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent data-dialog="dialog" data-size={size} className={cn(DIALOG, size === "fixed" && DIALOG_FIXED)} onOpenAutoFocus={focusOnOpen}>
          {/* Clear of the close button. */}
          <DialogHeader className="px-6 pt-6 pb-4 pr-12">
            <DialogTitle className="leading-snug">{title}</DialogTitle>
            {description ? <DialogDescription>{description}</DialogDescription> : null}
          </DialogHeader>
          <ScrollRegion data-scroll="dialog">
            <div ref={body} className={cn("px-6", footer ? "pb-4" : "pb-6")}>
              {children}
            </div>
          </ScrollRegion>
          {footer ? <DialogFooter className="border-t px-6 py-4">{footer}</DialogFooter> : null}
        </DialogContent>
      </Dialog>
    );
  }
  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent data-dialog="drawer" data-size={size} className={cn(size === "fixed" && "h-[80dvh]")} onOpenAutoFocus={focusOnOpen}>
        <DrawerHeader className="group-data-[vaul-drawer-direction=bottom]/drawer-content:text-left">
          <DrawerTitle>{title}</DrawerTitle>
          {description ? <DrawerDescription>{description}</DrawerDescription> : null}
        </DrawerHeader>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-4" data-scroll="dialog">
          <div ref={body}>{children}</div>
        </div>
        {footer ? <DrawerFooter className="border-t">{footer}</DrawerFooter> : null}
      </DrawerContent>
    </Drawer>
  );
}
