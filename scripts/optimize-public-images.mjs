import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import sharp from 'sharp';

// Keep source artwork untouched. Commit these deterministic, fingerprinted derivatives.
const sources = new Set(['/assets/v4/product-showcase.jpg']);
for (const directory of ['public/assets/ribo', 'public/assets/generated/scenes', 'public/assets/projects/generated']) {
  for (const file of await fs.readdir(directory, { recursive: true })) {
    if (/\.(webp|png|jpe?g)$/i.test(file)) sources.add('/' + path.join(directory, file).replace(/^public\//, ''));
  }
}
for (const post of JSON.parse(await fs.readFile('public/blog/posts.json', 'utf8'))) {
  if (/^\/assets\/.*\.(webp|png|jpe?g)$/i.test(post.coverImage)) sources.add(post.coverImage);
}
await fs.mkdir('public/assets/responsive', { recursive: true });
const manifest = {};
const outputs = new Set();
const generator = `webp78e5-1281923847681280-${sharp.versions.sharp}-${sharp.versions.vips}`;
let previous = {};
try { previous = JSON.parse(await fs.readFile('src/data/responsiveImages.json', 'utf8')); } catch { /* First build. */ }
for (const source of [...sources].sort()) {
  const input = Buffer.from(await fs.readFile('public' + source));
  const sourceHash = createHash('sha256').update(input).digest('hex');
  const cached = previous[source];
  const imageGenerator = source === '/assets/ribo/ribo-curious.webp' ? `${generator}-hero512` : generator;
  if (cached?.sourceHash === sourceHash && cached.generator === imageGenerator && (await Promise.all(cached.candidates.map(candidate => fs.stat('public' + candidate.src).then(stat => stat.size === candidate.bytes).catch(() => false)))).every(Boolean)) {
    manifest[source] = cached;
    for (const candidate of cached.candidates) outputs.add(path.basename(candidate.src));
    continue;
  }
  const metadata = await sharp(input).metadata();
  const candidateWidths = source === '/assets/ribo/ribo-curious.webp'
    ? [128, 192, 384, 512, 768, 1280]
    : [128, 192, 384, 768, 1280];
  const widths = [...new Set(candidateWidths.filter(width => width < metadata.width).concat(Math.min(metadata.width, 1280)))];
  const candidates = [];
  for (const width of widths) {
    const { data, info } = await sharp(input).rotate().resize({ width, withoutEnlargement: true }).webp({ quality: 78, effort: 5 }).toBuffer({ resolveWithObject: true });
    const hash = createHash('sha256').update(data).digest('hex').slice(0, 12);
    const filename = `${path.basename(source, path.extname(source))}-${info.width}-${hash}.webp`;
    await fs.writeFile('public/assets/responsive/' + filename, data);
    outputs.add(filename);
    candidates.push({ src: '/assets/responsive/' + filename, width: info.width, height: info.height, bytes: data.length });
  }
  manifest[source] = { width: metadata.width, height: metadata.height, candidates, sourceHash, generator: imageGenerator };
}
await fs.writeFile('src/data/responsiveImages.json', JSON.stringify(manifest, null, 2) + '\n');
for (const file of await fs.readdir('public/assets/responsive')) {
  if (/^[a-z0-9-]+-\d+-[a-f0-9]{12}\.webp$/.test(file) && !outputs.has(file)) await fs.unlink('public/assets/responsive/' + file);
}
console.log(`Generated responsive derivatives for ${sources.size} public images.`);
