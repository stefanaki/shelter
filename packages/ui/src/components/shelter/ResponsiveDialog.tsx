import { ArrowLeftIcon } from "@phosphor-icons/react";
import {
  useId,
  useLayoutEffect,
  useRef,
  type Key,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { useSdkT } from "../../i18n";
import { cn } from "../../lib/utils";
import type { DialogSize } from "../../plugin-ui";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
} from "../ui/drawer";
import { EscapeTakersContext, useEscapeTakers } from "./dialog-escape";
import { IconButton } from "./IconButton";
import { MD_UP, useMediaQuery } from "./media-query";
import { HeadingLevel } from "./Page";
import { ScrollRegion } from "./ScrollRegion";

export interface ResponsiveDialogProps {
  open: boolean;
  onOpenChange(open: boolean): void;
  title: ReactNode;
  /** Goes back one step inside the content (a form's nested screen): a back button before the
   * title, and Escape goes back instead of closing. */
  back?: () => void;
  /** Why the step back waits (a call on its way), while it does: Back stays in place, disabled
   * with `aria-disabled` so it keeps a focus it has, and says why; Escape does nothing. */
  backWaits?: string | null;
  description?: ReactNode;
  /** Main actions, at the bottom. */
  footer?: ReactNode;
  /** `fit` by default. Either way, taller content scrolls in the body. */
  size?: DialogSize;
  /** What takes the focus on open, which may be a link (the Dialog's default passes links over). */
  initialFocus?: RefObject<HTMLElement | null>;
  /** When it changes, the body scrolls back to its top: a sheet that steps to another item. With
   * `back`, the back button takes the focus: the control that stepped is gone. The step's
   * content may then move the focus and the scroll itself. */
  scrollKey?: Key;
  children?: ReactNode;
}

// The Dialog keeps 2rem from the screen's edges; `fixed` is one height up to that. Its one
// column is its width: content wider than that (a shelf's row) scrolls in itself.
const DIALOG =
  "grid max-h-[calc(100dvh-4rem)] grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)_auto] gap-0 overflow-hidden p-0 outline-hidden";
const DIALOG_FIXED = "h-[min(46rem,calc(100dvh-4rem))] sm:max-w-2xl";

export function ResponsiveDialog({
  open,
  onOpenChange,
  title,
  back,
  backWaits = null,
  description,
  footer,
  size = "fit",
  initialFocus,
  scrollKey,
  children,
}: ResponsiveDialogProps) {
  const t = useSdkT();
  const wide = useMediaQuery(MD_UP);
  const body = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const backButton = useRef<HTMLButtonElement>(null);
  const stepped = useRef(false);
  const waitsId = useId();
  const escape = useEscapeTakers();
  // Before the content's own effects, so a step's content may place the focus and the
  // scroll itself (a `Place`, a `DetailLink` come back to).
  useLayoutEffect(() => {
    const scroller = body.current?.closest(
      '[data-radix-scroll-area-viewport], [data-scroll="dialog"]',
    );
    if (scroller) scroller.scrollTop = 0;
    // Not as it opens: then `initialFocus` decides.
    if (stepped.current) backButton.current?.focus();
    stepped.current = true;
  }, [scrollKey]);
  const keepOpen = (event: KeyboardEvent) => {
    if (back || escape.innermost() !== null) event.preventDefault();
  };
  const goBack = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    // Escape goes to the content that took it, else back one step, also when a tooltip in the
    // dialog took it to close. A popup portalled out of the content (a menu, a Select) closes
    // on it alone.
    if (
      event.key !== "Escape" ||
      !event.currentTarget.contains(event.target as Node)
    )
      return;
    const taker = escape.innermost();
    if (taker !== null) taker();
    else if (backWaits === null) back?.();
  };
  const backTo = back ? (
    <>
      <IconButton
        ref={backButton}
        icon={ArrowLeftIcon}
        label={t("action.back")}
        aria-disabled={backWaits !== null || undefined}
        aria-describedby={backWaits === null ? undefined : waitsId}
        className="aria-disabled:opacity-50"
        onClick={() => {
          if (backWaits === null) back();
        }}
      />
      {backWaits !== null && (
        <span id={waitsId} className="sr-only">
          {backWaits}
        </span>
      )}
    </>
  ) : null;
  const focusOnOpen = (event: Event) => {
    if (!initialFocus?.current) return;
    event.preventDefault();
    initialFocus.current.focus({ preventScroll: true }); // a tall dialog opens at its top
  };
  // vaul leaves the focus where it was, behind the sheet, so Tab walked the page that
  // `aria-hidden` hides. The sheet takes it, not its first field: a field would bring up a
  // phone's keyboard. Radix's trap then holds it inside.
  const focusSheet = (event: Event) => {
    event.preventDefault();
    if (initialFocus?.current)
      initialFocus.current.focus({ preventScroll: true });
    else sheet.current?.focus({ preventScroll: true });
  };
  if (wide) {
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent
          data-dialog="dialog"
          data-size={size}
          className={cn(DIALOG, size === "fixed" && DIALOG_FIXED)}
          onOpenAutoFocus={focusOnOpen}
          onEscapeKeyDown={keepOpen}
          onKeyDown={goBack}
        >
          {/* Clear of the close button. */}
          <DialogHeader className="px-6 pt-6 pb-4 pr-12">
            <Heading back={backTo}>
              <DialogTitle className="min-w-0 leading-snug">
                {title}
              </DialogTitle>
            </Heading>
            {description ? (
              <DialogDescription>{description}</DialogDescription>
            ) : null}
          </DialogHeader>
          <ScrollRegion data-scroll="dialog">
            <div ref={body} className={cn("px-6", footer ? "pb-4" : "pb-6")}>
              <EscapeTakersContext.Provider value={escape.takers}>
                {/* Under the dialog's title, its h2. */}
                <HeadingLevel.Provider value={3}>
                  {children}
                </HeadingLevel.Provider>
              </EscapeTakersContext.Provider>
            </div>
          </ScrollRegion>
          {footer ? (
            <DialogFooter className="border-t px-6 py-4">{footer}</DialogFooter>
          ) : null}
        </DialogContent>
      </Dialog>
    );
  }
  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent
        ref={sheet}
        data-dialog="drawer"
        data-size={size}
        className={cn(size === "fixed" && "h-[80dvh]", "outline-hidden")}
        onOpenAutoFocus={focusSheet}
        onEscapeKeyDown={keepOpen}
        onKeyDown={goBack}
      >
        <DrawerHeader className="group-data-[vaul-drawer-direction=bottom]/drawer-content:text-left">
          <Heading back={backTo}>
            <DrawerTitle className="min-w-0">{title}</DrawerTitle>
          </Heading>
          {description ? (
            <DrawerDescription>{description}</DrawerDescription>
          ) : null}
        </DrawerHeader>
        <div
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-4"
          data-scroll="dialog"
        >
          <div ref={body}>
            <EscapeTakersContext.Provider value={escape.takers}>
              <HeadingLevel.Provider value={3}>
                {children}
              </HeadingLevel.Provider>
            </EscapeTakersContext.Provider>
          </div>
        </div>
        {footer ? (
          <DrawerFooter className="border-t">{footer}</DrawerFooter>
        ) : null}
      </DrawerContent>
    </Drawer>
  );
}

function Heading({ back, children }: { back: ReactNode; children: ReactNode }) {
  if (!back) return children;
  // Pulled out by the button's padding, so the arrow lines up with the body's edge.
  return (
    <div className="-my-1 -ml-2 flex min-w-0 items-center gap-1">
      {back}
      {children}
    </div>
  );
}
