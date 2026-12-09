/** Archived generation endpoints are not a dependable published image CDN. */
export function publicCoverImage(source: string | undefined) {
  if (!source || /(?:^|\.)pollinations\.ai\//i.test(source.replace(/^https?:\/\//, ''))) {
    return '/assets/generated/scenes/lolabo-living-archive.webp';
  }
  return source;
}
