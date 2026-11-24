// What a Settings list says when it has nothing in it.
import type { ReactNode } from "react";

export function Nothing({ children }: { children: ReactNode }) {
  return <p className="text-sm text-muted-foreground">{children}</p>;
}
