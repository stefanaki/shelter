// Messages, in en and el.
import { defineMessages } from "@shelter/sdk";

const messages = {
  en: {
    "nav.label": "Show",
    "nav.home": "Home",
    "nav.search": "Search",
    "nav.queue": "Queue",
    "nav.devices": "Devices",
    "back": "Back",
    "more": "More",
    "failed": "Couldn't load this.",
    "empty": "Nothing here yet.",
    "section.recent": "Recently played",
    "section.playlists": "Your playlists",
    "section.albums": "Saved albums",
    "section.liked": "Liked songs",
    "section.tracks": "Tracks",
    "section.artists": "Artists",
    "section.top": "Popular",
    "section.album": "Album",
    "section.discography": "Albums",
    "item.play": "Play",
    "item.shuffle": "Shuffle play",
    "item.queue": "Add to queue",
    "item.queued": "Added to the queue: {title}",
    "item.save": "Save to your library",
    "item.unsave": "Remove from your library",
    "item.noPlayer": "Choose a player first.",
    "search.label": "Search Spotify",
    "search.placeholder": "Songs, albums, artists, playlists",
    "search.go": "Search",
    "search.kinds": "Results",
    "search.none": "Nothing found for “{text}”.",
    "search.hint": "Find songs, albums, artists and playlists.",
    "kind.track": "Songs",
    "kind.album": "Albums",
    "kind.artist": "Artists",
    "kind.playlist": "Playlists",
    "queue.next": "Next up",
    "queue.empty": "Nothing plays next.",
    "devices.title": "Spotify players",
    "devices.none": "No Spotify player is available.",
    "devices.move": "Play here",
    "devices.playing": "Playing here",
    "devices.paused": "Paused here",
    "devices.idle": "Not playing",
    "devices.off": "Unavailable",
  },
  el: {
    "nav.label": "Προβολή",
    "nav.home": "Αρχική",
    "nav.search": "Αναζήτηση",
    "nav.queue": "Ουρά",
    "nav.devices": "Συσκευές",
    "back": "Πίσω",
    "more": "Περισσότερα",
    "failed": "Δεν φορτώθηκε.",
    "empty": "Δεν υπάρχει τίποτα ακόμη.",
    "section.recent": "Πρόσφατα",
    "section.playlists": "Οι λίστες σου",
    "section.albums": "Αποθηκευμένα άλμπουμ",
    "section.liked": "Αγαπημένα τραγούδια",
    "section.tracks": "Κομμάτια",
    "section.artists": "Καλλιτέχνες",
    "section.top": "Δημοφιλή",
    "section.album": "Άλμπουμ",
    "section.discography": "Άλμπουμ",
    "item.play": "Αναπαραγωγή",
    "item.shuffle": "Τυχαία αναπαραγωγή",
    "item.queue": "Προσθήκη στην ουρά",
    "item.queued": "Μπήκε στην ουρά: {title}",
    "item.save": "Αποθήκευση στη βιβλιοθήκη",
    "item.unsave": "Αφαίρεση από τη βιβλιοθήκη",
    "item.noPlayer": "Διάλεξε πρώτα συσκευή.",
    "search.label": "Αναζήτηση στο Spotify",
    "search.placeholder": "Τραγούδια, άλμπουμ, καλλιτέχνες, λίστες",
    "search.go": "Αναζήτηση",
    "search.kinds": "Αποτελέσματα",
    "search.none": "Δεν βρέθηκε τίποτα για «{text}».",
    "search.hint": "Βρες τραγούδια, άλμπουμ, καλλιτέχνες και λίστες.",
    "kind.track": "Τραγούδια",
    "kind.album": "Άλμπουμ",
    "kind.artist": "Καλλιτέχνες",
    "kind.playlist": "Λίστες",
    "queue.next": "Ακολουθούν",
    "queue.empty": "Δεν ακολουθεί τίποτα.",
    "devices.title": "Συσκευές Spotify",
    "devices.none": "Δεν υπάρχει διαθέσιμη συσκευή Spotify.",
    "devices.move": "Αναπαραγωγή εδώ",
    "devices.playing": "Παίζει εδώ",
    "devices.paused": "Σε παύση εδώ",
    "devices.idle": "Δεν παίζει",
    "devices.off": "Μη διαθέσιμη",
  },
};

export const useT = defineMessages(messages);
export type Translate = ReturnType<typeof useT>;
export type MessageKey = Parameters<Translate>[0];

// Section ids are the plugin's, and mean one thing on the home and another in a detail
// (an artist's "albums" are not the saved ones).
const SECTIONS: Record<"home" | "detail", Record<string, MessageKey>> = {
  home: {
    recent: "section.recent",
    playlists: "section.playlists",
    albums: "section.albums",
    liked: "section.liked",
  },
  detail: {
    tracks: "section.tracks",
    artists: "section.artists",
    top: "section.top",
    album: "section.album",
    albums: "section.discography",
  },
};

/** A section's or a folder's title in the person's language; the plugin's English one for an
 * id it adds later. */
export function sectionTitle(section: { id: string; title: string }, where: "home" | "detail", t: Translate): string {
  const key = SECTIONS[where][section.id];
  return key ? t(key) : section.title;
}
