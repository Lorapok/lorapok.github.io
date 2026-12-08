// Global cache for images already loaded during this browser session
export const loadedImageCache = new Set<string>();

export function preloadImage(src: string): Promise<void> {
  if (!src || loadedImageCache.has(src)) return Promise.resolve();
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      loadedImageCache.add(src);
      resolve();
    };
    img.onerror = () => resolve();
    img.src = src;
  });
}

export function preloadImages(srcList: string[]) {
  if (typeof window === "undefined" || !Array.isArray(srcList)) return;
  srcList.filter(Boolean).slice(0, 10).forEach(src => {
    if (!loadedImageCache.has(src)) {
      preloadImage(src);
    }
  });
}
