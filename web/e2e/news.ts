// The news plugin's fixtures (slice 39b): two groups of headlines, their page and their images.
import { artwork } from "./jellyfin";

type Json = Record<string, unknown>;

/** Images come from this host; `broken` ones answer 404, so their rows show none. */
export const NEWS_IMAGES = /^https:\/\/img\.news\.test\//;

export function newsImage(url: string): { status: number; contentType?: string; body?: string } {
  return url.includes("broken") ? { status: 404 } : { status: 200, contentType: "image/svg+xml", body: artwork(url) };
}

const HEADLINES: [string, string, string][] = [
  ["Harbour reopens after the storm as ferries return to the islands", "BBC News", "harbour"],
  ["Council approves the budget for the new tram line through the centre", "The Guardian", "tram"],
  ["Comet visible to the naked eye tonight for the first time in decades", "BBC News", "comet"],
  ["Researchers map the coral reefs off the coast with underwater drones", "Reuters", "broken-reef"],
  ["Rail strike called off after late-night talks between unions and ministers", "The Guardian", "rail"],
  ["Football: the league leaders drop points in a rain-soaked draw", "BBC Sport", "football"],
  ["Central bank holds rates as inflation eases for a third month", "Reuters", "rates"],
  ["Museum returns ancient bronze to the village where it was found", "BBC News", "bronze"],
  ["Snow closes mountain passes as the first winter storm arrives", "The Guardian", "snow"],
  ["Startups bet on small satellites to watch over the farms of the plain", "Reuters", "satellites"],
];

const TECH: [string, string, string][] = [
  ["A new open-source database promises faster queries on a laptop", "Ars Technica", "database"],
  ["Browser makers agree on a common way to store passkeys", "The Verge", "passkeys"],
  ["Why the next generation of chips runs cooler, explained", "Ars Technica", ""],
];

function items(rows: [string, string, string][], now: number, every: number): Json[] {
  return rows.map(([title, source, image], i) => ({
    id: `${image || "item"}-${i}`,
    title,
    link: `https://news.test/${i}/${encodeURIComponent(title.toLowerCase().replaceAll(" ", "-"))}`,
    source,
    published: now - (i + 1) * every,
    summary: `${title}. The story so far, in the words of ${source}, cut to the first lines the feed sends with it.`,
    image: image ? `https://img.news.test/${image}.jpg` : null,
  }));
}

export function newsEntities(entity: (id: string, plugin: string, type: string, name: string, value: Json) => Json, now: number): Json[] {
  const world = items(HEADLINES, now, 47 * 60);
  const tech = items(TECH, now - 20 * 60, 3 * 3600);
  const feed = (list: Json[]) => ({ items: list, count: list.length, latest_title: list[0]!.title, latest_at: list[0]!.published });
  return [entity("news.world", "news", "news.feed", "World", feed(world)), entity("news.tech", "news", "news.feed", "Tech", feed(tech))];
}

export const NEWS_PAGE: Json = {
  id: "news.news",
  connection: "news",
  title: { en: "News", el: "Ειδήσεις" },
  icon: "newspaper",
  entities: ["news.world", "news.tech"],
  queries: [],
};
