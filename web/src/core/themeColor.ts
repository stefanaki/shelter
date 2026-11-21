// The browser's bars in the header's colour (docs/ui.md §8.1). The build writes the dark
// one; this keeps the tag on the live `sidebar` token as the system's scheme changes.

/** Sets the `theme-color` tag to the `sidebar` token now and when the scheme changes. */
export function followThemeColor(doc: Document = document): () => void {
  const scheme = doc.defaultView?.matchMedia("(prefers-color-scheme: light)");
  const paint = () => {
    const colour = getComputedStyle(doc.documentElement).getPropertyValue("--sidebar").trim();
    if (!colour) return;
    doc.querySelector('meta[name="theme-color"]')?.setAttribute("content", colour);
  };
  paint();
  scheme?.addEventListener("change", paint);
  return () => scheme?.removeEventListener("change", paint);
}
