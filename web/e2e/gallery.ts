// A page of SDK parts that no plugin page shows yet (slices 43c–43d): its connection, its page,
// and its UI module, written against the shell's shared modules as a built plugin UI is.
type Json = Record<string, unknown>;

export const GALLERY = "gallery";
export const GALLERY_PAGE: Json = { id: "gallery.media", connection: GALLERY, title: { en: "Media parts" }, icon: "film", entities: [], queries: [] };
export const GALLERY_UI = { entry: `/plugins/${GALLERY}/ui/index.js`, css: [] };

/** The module: the media toolbar over a sub-view's header and enough lines to scroll. */
export const GALLERY_MODULE = `
import { createElement as h } from "/sdk/v2/react.js";
import { Button, MediaToolbar, PageHeader, SearchField, Stack, Text, usePageRoute } from "/sdk/v2/sdk.js";

const SECTIONS = ["Home", "Films", "Shows", "Documentaries", "Kids", "Concerts"].map((label) => ({
  id: label.toLowerCase(),
  label,
  path: label === "Home" ? [] : [label.toLowerCase()],
}));

function Toolbar() {
  const route = usePageRoute();
  const current = SECTIONS.find((s) => s.path.join("/") === route.path.join("/"))?.id ?? null;
  return h(
    Stack,
    { gap: 6 },
    h(MediaToolbar, {
      sections: SECTIONS,
      current,
      search: h(SearchField, { label: "Search films and shows", onSearch: () => undefined }),
      end: h(Button, { variant: "outline", size: "sm" }, "Living room"),
    }),
    h(PageHeader, {
      title: "Aguirre, the Wrath of God",
      crumbs: [{ label: "Films", path: ["films"] }, { label: "Aguirre, the Wrath of God", path: ["item", "aguirre"] }],
      back: ["films"],
    }),
    ...Array.from({ length: 40 }, (_, i) => h(Text, { key: i, role: "body" }, "Line " + (i + 1) + ": the toolbar stays at the top while the page scrolls.")),
  );
}

export default { page: () => h(Toolbar) };
`;
