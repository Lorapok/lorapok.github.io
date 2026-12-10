// Editorial flags are conservative: the generator does not execute benchmarks.
export function evidenceFlags(content: unknown): string[] {
  const text = String(content ?? '');
  const figures = [...text.matchAll(/!\[([^\]]+)\]\(data:image\/svg\+xml/gi)];
  const unsupported = figures.some(([, caption]) =>
    /\b(empirical|measured|experimental results?|benchmark results?)\b/i.test(caption) &&
    !/\b(illustrative|synthetic|hypothetical|not measured)\b/i.test(caption)
  );
  return unsupported
    ? ['An embedded illustration is labeled as measured evidence. Provide a reproducible source or label it as illustrative.']
    : [];
}
