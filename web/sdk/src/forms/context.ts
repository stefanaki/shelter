// The kinds, messages and definitions of the form being drawn, for its fields and widgets.
import { createContext, useContext } from "react";
import type { KindContext } from "./draft";

const Forms = createContext<KindContext | null>(null);

export const FormsProvider = Forms.Provider;

export function useForms(): KindContext {
  const ctx = useContext(Forms);
  if (!ctx) throw new Error("A form field is drawn outside SchemaForm");
  return ctx;
}
