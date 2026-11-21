// A picture at its parent's width, such as a photo taken from a camera.
export function Photo({ src, alt }: { src: string; alt: string }) {
  return <img src={src} alt={alt} className="block w-full rounded-lg" />;
}
