// Pictures for the fake hub's plugins: an SVG of its own colour per URL.

/** Each picture its own colour, from its ref, with a band where a title would be. */
export function artwork(path: string): string {
  let hash = 0;
  for (const c of path) hash = (hash * 31 + c.charCodeAt(0)) >>> 0;
  const hue = hash % 360;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" viewBox="0 0 640 360">
<rect width="640" height="360" fill="hsl(${hue} 35% 30%)"/><circle cx="480" cy="120" r="90" fill="hsl(${(hue + 40) % 360} 45% 55%)"/>
<rect y="250" width="640" height="110" fill="hsl(${(hue + 200) % 360} 25% 18%)"/></svg>`;
}
