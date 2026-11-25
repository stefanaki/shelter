// A dialog around a SchemaForm (docs/ui.md §8.5): one fixed size, while the form steps through
// the screens of nested objects. The form gives it each screen's title and way back, and puts
// Save and Cancel in its footer. The dialog stays mounted when its form is swapped (a step's
// operation changes), so it does not open again or move the focus.
import { createContext, useContext, useMemo, useState } from "react";
import {
  ResponsiveDialog,
  type ResponsiveDialogProps,
} from "../components/shelter/ResponsiveDialog";

/** What the form inside shows: a nested screen's title and its way back, or the first screen. */
export interface FormView {
  title: string | null;
  back: (() => void) | null;
  /** Counts the screens opened: each new one starts at its top. */
  opened: number;
}

interface FormHost {
  /** Where the form puts its buttons; null until it is drawn. */
  footer: HTMLElement | null;
  /** The form's view; undefined when no form is inside. */
  show(view: FormView | undefined): void;
}

const Host = createContext<FormHost | null>(null);
const Nested = createContext(false);

/** The FormDialog around a form, or null: the form then draws its own buttons and back. */
export const useFormHost = () => useContext(Host);

/** Whether the form in this FormDialog shows a nested screen: the caller's own inputs outside
 * the form (a step's action) belong to its first screen. */
export const useNestedScreen = () => useContext(Nested);

type FormDialogProps = Omit<
  ResponsiveDialogProps,
  "size" | "footer" | "scrollKey" | "back"
>;

export function FormDialog({
  title,
  description,
  children,
  ...rest
}: FormDialogProps) {
  const [footer, setFooter] = useState<HTMLDivElement | null>(null);
  const [view, setView] = useState<FormView | undefined>();
  const host = useMemo<FormHost>(() => ({ footer, show: setView }), [footer]);
  const back = view?.back ?? undefined;
  return (
    <ResponsiveDialog
      {...rest}
      size="fixed"
      title={view?.title ?? title}
      description={back ? undefined : description}
      back={back}
      scrollKey={view?.opened ?? 0}
      footer={
        view ? (
          <div
            ref={setFooter}
            className="flex w-full flex-col-reverse gap-2 md:flex-row md:justify-end"
          />
        ) : undefined
      }
    >
      <Host.Provider value={host}>
        <Nested.Provider value={!!back}>{children}</Nested.Provider>
      </Host.Provider>
    </ResponsiveDialog>
  );
}
