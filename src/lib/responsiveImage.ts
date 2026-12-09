import manifest from '../data/responsiveImages.json' with { type: 'json' };

type ImageEntry = { width: number; height: number; candidates: Array<{ src: string; width: number; height: number; bytes: number }> };
const images: Record<string, ImageEntry> = manifest;

/** The same candidates are used by React and the build's responsive LCP preloads. */
export function responsiveImageProps(source: string, sizes = '100vw') {
  const image = images[source];
  if (!image) return { src: source };
  const fallback = image.candidates.find(candidate => candidate.width >= 384) ?? image.candidates.at(-1)!;
  return {
    src: fallback.src,
    srcSet: image.candidates.map(candidate => `${candidate.src} ${candidate.width}w`).join(', '),
    sizes,
    width: image.width,
    height: image.height,
  };
}
