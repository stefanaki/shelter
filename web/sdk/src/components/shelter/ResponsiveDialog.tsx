// One dialog API: a Drawer below `md`, a Dialog from `md` (U9).
import type { ReactNode, RefObject } from "react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "../ui/dialog";
import { Drawer, DrawerContent, DrawerDescription, DrawerFooter, DrawerHeader, DrawerTitle } from "../ui/drawer";
import { MD_UP, useMediaQuery } from "./media-query";

export interface ResponsiveDialogProps {
  open: boolean;
  onOpenChange(open: boolean): void;
  title: ReactNode;
  description?: ReactNode;
  /** Main actions, at the bottom. */
  footer?: ReactNode;
  /** What takes the focus on open, which may be a link (the Dialog's default passes links over). */
  initialFocus?: RefObject<HTMLElement | null>;
  children?: ReactNode;
}

export function ResponsiveDialog({ open, onOpenChange, title, description, footer, initialFocus, children }: ResponsiveDialogProps) {
  const wide = useMediaQuery(MD_UP);
  const focusOnOpen = (event: Event) => {
    if (!initialFocus?.current) return;
    event.preventDefault();
    initialFocus.current.focus({ preventScroll: true }); // a tall dialog opens at its top
  };
  if (wide) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent data-dialog="dialog" className="max-h-dvh overflow-y-auto outline-hidden" onOpenAutoFocus={focusOnOpen}>
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            {description ? <DialogDescription>{description}</DialogDescription> : null}
          </DialogHeader>
          {children}
          {footer ? <DialogFooter>{footer}</DialogFooter> : null}
        </DialogContent>
      </Dialog>
    );
  }
  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent data-dialog="drawer" onOpenAutoFocus={focusOnOpen}>
        <DrawerHeader className="group-data-[vaul-drawer-direction=bottom]/drawer-content:text-left">
          <DrawerTitle>{title}</DrawerTitle>
          {description ? <DrawerDescription>{description}</DrawerDescription> : null}
        </DrawerHeader>
        <div className="min-h-0 overflow-y-auto px-4 pb-4" data-scroll="dialog">
          {children}
        </div>
        {footer ? <DrawerFooter>{footer}</DrawerFooter> : null}
      </DrawerContent>
    </Drawer>
  );
}
