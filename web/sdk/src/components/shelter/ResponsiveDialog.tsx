// One dialog API: a Drawer below `md`, a Dialog from `md` and on the TV (U9).
import { useContext, type ReactNode } from "react";
import { SurfaceContext } from "../../host";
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
  children?: ReactNode;
}

export function ResponsiveDialog({ open, onOpenChange, title, description, footer, children }: ResponsiveDialogProps) {
  const wide = useMediaQuery(MD_UP);
  const tv = useContext(SurfaceContext) === "tv";
  if (wide || tv) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent
          data-dialog="dialog"
          className="max-h-screen overflow-y-auto outline-none"
          // On the TV the remote's focus is norigin's; a DOM focus on the first control would
          // draw a second ring, so the dialog itself holds it.
          onOpenAutoFocus={tv ? keepFocusOnDialog : undefined}
        >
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
      <DrawerContent data-dialog="drawer" className="max-h-screen">
        <DrawerHeader className="text-left">
          <DrawerTitle>{title}</DrawerTitle>
          {description ? <DrawerDescription>{description}</DrawerDescription> : null}
        </DrawerHeader>
        <div className="min-h-0 overflow-y-auto px-4 pb-4">{children}</div>
        {footer ? <DrawerFooter>{footer}</DrawerFooter> : null}
      </DrawerContent>
    </Drawer>
  );
}

function keepFocusOnDialog(event: Event) {
  event.preventDefault();
  if (event.currentTarget instanceof HTMLElement) event.currentTarget.focus();
}
