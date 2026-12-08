/** Sized derivatives of the public team portraits; retain external URLs unchanged. */
export function portraitSource(source: string, size: 192 | 512 = 192) {
  if (!/^\/assets\/(team\/[^/]+|founder-avatar)\.(jpg|png)$/i.test(source)) return source;
  return source.replace(/\.(jpg|png)$/i, `-${size}.webp`);
}
