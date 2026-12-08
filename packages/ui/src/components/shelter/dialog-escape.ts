import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type RefObject,
} from "react";

type Taker = RefObject<(() => void) | null>;

interface EscapeTakers {
  /** Escape goes to `taker` until the returned function lets it go. */
  take(taker: Taker): () => void;
}

export const EscapeTakersContext = createContext<EscapeTakers | null>(null);

interface DialogEscape {
  takers: EscapeTakers;
  /** The last taker that still holds Escape, or null. */
  innermost(): (() => void) | null;
}

function dialogEscape(): DialogEscape {
  let held: Taker[] = [];
  return {
    takers: {
      take(taker) {
        held = [...held, taker];
        return () => {
          held = held.filter((each) => each !== taker);
        };
      },
    },
    innermost: () => held.at(-1)?.current ?? null,
  };
}

/** The takers of one dialog: the last to take Escape gets it. */
export function useEscapeTakers(): DialogEscape {
  const [escape] = useState(dialogEscape);
  return escape;
}

/** While `onEscape` is not null, Escape in the dialog around calls it instead of going back
 * or closing. Outside a ResponsiveDialog it does nothing. */
export function useDialogEscape(onEscape: (() => void) | null): void {
  const takers = useContext(EscapeTakersContext);
  const latest = useRef(onEscape);
  useEffect(() => {
    latest.current = onEscape;
  });
  const taking = onEscape !== null;
  useEffect(() => {
    if (!taking || takers === null) return;
    return takers.take(latest);
  }, [taking, takers]);
}
