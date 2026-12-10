/** Bound search snippets at a word boundary; visible editorial copy stays intact. */
export function truncateMetadata(value, limit) {
  const text = String(value || '').replace(/\s+/g, ' ').trim();
  if (text.length <= limit) return text;
  const prefix = text.slice(0, limit - 1);
  const space = prefix.lastIndexOf(' ');
  return `${prefix.slice(0, space > limit / 2 ? space : prefix.length).trimEnd()}…`;
}

export function serializeJsonLd(value) {
  return JSON.stringify(value).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');
}

export function isSafeBlogSlug(slug) {
  return typeof slug === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug);
}

/** Keep article headings from skipping a level. Page h1 is level 1, so body headings start at h2. */
export function nextHeadingLevel(requested, previous) {
  const ask = Number(requested);
  const prior = Number(previous);
  if (!Number.isFinite(ask) || !Number.isFinite(prior)) return 2;
  return Math.min(Math.max(ask, 2), prior + 1, 6);
}

/** Crawlable routes that must be linked from static HTML and listed in the sitemap. */
export const publicDiscoveryPaths = [
  ['/', 'Home'],
  ['/projects/', 'Products'],
  ['/engineering-craft/', 'Engineering Craft'],
  ['/creator-works/', 'Creator Works'],
  ['/mascots/', 'Mascots'],
  ['/partners/', 'Partners'],
  ['/agents/', 'Agents'],
  ['/blog/', 'Blog'],
  ['/guides/', 'Guides'],
  ['/changelog/', 'Releases'],
  ['/team/', 'Team'],
  ['/about/', 'About'],
  ['/contact/', 'Contact'],
  ['/privacy/', 'Privacy'],
  ['/terms/', 'Terms'],
  ['/security/', 'Security'],
];
