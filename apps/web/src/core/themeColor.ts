export function followThemeColor(doc: Document = document): () => void {
  const scheme = doc.defaultView?.matchMedia("(prefers-color-scheme: light)");
  const paint = () => {
    const colour = getComputedStyle(doc.documentElement)
      .getPropertyValue("--sidebar")
      .trim();
    if (!colour) return;
    doc
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute("content", colour);
  };
  paint();
  scheme?.addEventListener("change", paint);
  return () => scheme?.removeEventListener("change", paint);
}
