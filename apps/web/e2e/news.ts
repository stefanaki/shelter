// The news plugin's fixtures: two groups of headlines and their images.
import type { JsonValue } from "../../../packages/ui/src/wire.gen";
import { artwork } from "./gallery";
import { fixture, type Fixture } from "./fixture";

type Json = Record<string, JsonValue>;

/** Images come from this host; `broken` ones answer 404, so their rows show none. */
export const NEWS_IMAGES = /^https:\/\/img\.news\.test\//;

export function newsImage(url: string): {
  status: number;
  contentType?: string;
  body?: string;
} {
  return url.includes("broken")
    ? { status: 404 }
    : { status: 200, contentType: "image/svg+xml", body: artwork(url) };
}

const HEADLINES: [string, string, string][] = [
  [
    "Harbour reopens after the storm as ferries return to the islands",
    "BBC News",
    "harbour",
  ],
  [
    "Council approves the budget for the new tram line through the centre",
    "The Guardian",
    "tram",
  ],
  [
    "Comet visible to the naked eye tonight for the first time in decades",
    "BBC News",
    "comet",
  ],
  [
    "Researchers map the coral reefs off the coast with underwater drones",
    "Reuters",
    "broken-reef",
  ],
  [
    "Rail strike called off after late-night talks between unions and ministers",
    "The Guardian",
    "rail",
  ],
  [
    "Football: the league leaders drop points in a rain-soaked draw",
    "BBC Sport",
    "football",
  ],
  [
    "Central bank holds rates as inflation eases for a third month",
    "Reuters",
    "rates",
  ],
  [
    "Museum returns ancient bronze to the village where it was found",
    "BBC News",
    "bronze",
  ],
  [
    "Snow closes mountain passes as the first winter storm arrives",
    "The Guardian",
    "snow",
  ],
  [
    "Startups bet on small satellites to watch over the farms of the plain",
    "Reuters",
    "satellites",
  ],
];

const TECH: [string, string, string][] = [
  [
    "A new open-source database promises faster queries on a laptop",
    "Ars Technica",
    "database",
  ],
  [
    "Browser makers agree on a common way to store passkeys",
    "The Verge",
    "passkeys",
  ],
  [
    "Why the next generation of chips runs cooler, explained",
    "Ars Technica",
    "",
  ],
];

// A summary as long as The Guardian's, in paragraphs: the sheet scrolls it.
const LONG: Record<string, string> = {
  "Council approves the budget for the new tram line through the centre": [
    "The council voted 31 to 12 late on Tuesday to fund the first stage of the tram line, which will run from the station through the old town to the university.",
    "Work on the tracks begins in the spring. The streets on the route close one block at a time, and buses take their place while each block is dug up and laid again.",
    "Shop owners on the high street asked for help through the months of works. The council set aside a fund for those whose trade falls, to be paid each quarter.",
    "Opponents said the money would do more for the bus network, which carries four times as many people today, and that the line would serve the centre at the cost of the edges.",
    "The first trams are due to run in three years. The council will vote on the second stage, out to the hospital and the new estates, once the first is under way.",
  ].join("\n"),
};

const linkOf = (i: number, title: string) =>
  `https://news.test/${i}/${encodeURIComponent(title.toLowerCase().replaceAll(" ", "-"))}`;

function items(
  rows: [string, string, string][],
  now: number,
  every: number,
): Json[] {
  return rows.map(([title, source, image], i) => ({
    id: `${image || "item"}-${i}`,
    title,
    link: linkOf(i, title),
    source,
    published: now - (i + 1) * every,
    summary:
      LONG[title] ??
      `${title}. The story so far, in the words of ${source}, cut to the first lines the feed sends with it.`,
    image: image ? `https://img.news.test/${image}.jpg` : null,
    first_seen: now - (i + 1) * every,
  }));
}

export function newsFixtures(now: number): Fixture[] {
  const world = items(HEADLINES, now, 47 * 60);
  const tech = items(TECH, now - 20 * 60, 3 * 3600);
  const feed = (list: Json[]) => ({
    items: list,
    count: list.length,
    latest_title: list[0]!.title!,
    latest_at: list[0]!.published!,
  });
  return [
    fixture("news.world", "World", ["news.feed"], feed(world)),
    fixture("news.tech", "Tech", ["news.feed"], feed(tech)),
  ];
}

/** This device's record: both groups shown up to items 2 h old, and World's third headline
 * opened. World's two headlines from the last 2 h are new; Tech has none so recent. */
export function newsSeen(now: number): string {
  const third = linkOf(2, HEADLINES[2]![0]);
  return JSON.stringify({
    read: [third],
    shown: { "news.world": now - 2 * 3600, "news.tech": now - 2 * 3600 },
  });
}
