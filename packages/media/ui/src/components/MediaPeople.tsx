import { UserIcon } from "@phosphor-icons/react";
import type { ReactNode } from "react";
import { useImageUrl } from "../routes";
import type { MediaPerson } from "../types.gen";
import { MediaShelf } from "./MediaTiles";

/** Twice a face's width at 16px a rem. */
const PIXELS = 160;

/** An item's people as a shelf of faces, each with its name and role: a film's cast and
 * crew. Their pictures come from `source`'s image route. */
export function MediaPeople({
  source,
  people,
  title,
  bleed,
}: {
  source: string;
  people: readonly MediaPerson[];
  title?: ReactNode;
  bleed?: boolean;
}) {
  if (people.length === 0) return null;
  return (
    <MediaShelf title={title} count={people.length} bleed={bleed}>
      {/* A list of people: no buttons, since a person opens nothing. */}
      <ul className="flex gap-3">
        {people.map((p, i) => (
          // Names repeat (an actor in two roles), so the place is part of the key.
          <li
            key={`${i}:${p.name}`}
            className="flex w-24 shrink-0 flex-col items-center gap-1.5 text-center"
          >
            <Face source={source} person={p} />
            <span className="line-clamp-2 w-full text-sm font-medium wrap-break-word">
              {p.name}
            </span>
            {p.role ? (
              <span className="line-clamp-2 w-full text-xs text-muted-foreground wrap-break-word">
                {p.role}
              </span>
            ) : null}
          </li>
        ))}
      </ul>
    </MediaShelf>
  );
}

function Face({ source, person }: { source: string; person: MediaPerson }) {
  const src = useImageUrl(source, person.image, PIXELS);
  return (
    <span className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-full bg-muted text-muted-foreground">
      {src ? (
        <img
          src={src}
          alt=""
          loading="lazy"
          className="h-full w-full object-cover object-top"
        />
      ) : (
        <UserIcon className="h-8 w-8" aria-hidden />
      )}
    </span>
  );
}
