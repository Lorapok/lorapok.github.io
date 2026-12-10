import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { responsiveImageProps } from '../src/lib/responsiveImage.ts';

const manifest = JSON.parse(fs.readFileSync('src/data/responsiveImages.json', 'utf8'));

test('every published responsive asset exists, decodes and matches its declared width', async () => {
  for (const image of Object.values(manifest)) {
    for (const candidate of image.candidates) {
      const file = path.join('dist', candidate.src);
      const data = fs.readFileSync(file);
      const decoded = await sharp(data).metadata();
      assert.equal(decoded.width, candidate.width, file);
      assert.equal(decoded.height, candidate.height, file);
      assert.equal(data.length, candidate.bytes, file);
    }
  }
});

test('critical image preloads match the responsive candidates rendered by the app', () => {
  for (const [route, source, sizes] of [
    ['', '/assets/ribo/ribo-curious.webp', '(max-width: 700px) 230px, (max-width: 1050px) 39vw, 560px'],
    ['about', '/assets/ribo/generated/20261117/founder-navigator.webp', '128px'],
    ['agents', '/assets/generated/scenes/agent-command-deck.webp', '(max-width: 1280px) 100vw, 1280px'],
  ]) {
    const html = fs.readFileSync(path.join('dist', route, 'index.html'), 'utf8');
    const props = responsiveImageProps(source, sizes);
    assert.ok(html.includes(`href="${props.src}"`), route);
    assert.ok(html.includes(`imagesrcset="${props.srcSet}"`), route);
    assert.ok(html.includes(`imagesizes="${sizes}"`), route);
  }
});

test('mobile hero uses a 512px candidate and does not preload route-only Motion', () => {
  assert.ok(manifest['/assets/ribo/ribo-curious.webp'].candidates.some(candidate => candidate.width === 512));
  const chunks = JSON.parse(fs.readFileSync('dist/.vite/manifest.json', 'utf8'));
  for (const key of ['index.html', 'src/pages/HomePage.tsx']) {
    assert.ok(!(chunks[key].imports || []).some(dep => /vendor-motion/.test(chunks[dep].file)), key);
  }
});

test('public entry chunks cannot eagerly import Firebase or Office', () => {
  const chunks = JSON.parse(fs.readFileSync('dist/.vite/manifest.json', 'utf8'));
  for (const route of ['index.html', 'src/pages/HomePage.tsx', 'src/pages/AboutPage.tsx', 'src/blog/BlogApp.tsx']) {
    const visited = new Set();
    const visit = key => {
      if (visited.has(key)) return;
      visited.add(key);
      const chunk = chunks[key];
      assert.ok(chunk, key);
      assert.ok(!/firebase|DevModePortal/.test(chunk.file), `${route}: ${chunk.file}`);
      for (const child of chunk.imports || []) visit(child);
    };
    visit(route);
  }
});

test('the news feed contains only public summaries, without fetching full article bodies', () => {
  const feed = JSON.parse(fs.readFileSync('dist/blog/feed.json', 'utf8'));
  assert.ok(feed.length > 0 && feed.length <= 3);
  assert.ok(feed.every(post => post.slug && post.title && !('content' in post)));
  assert.ok(fs.statSync('dist/blog/feed.json').size < 10_000);
});

test('article payloads contain only the requested body and a public catalog of related notes', () => {
  const catalog = JSON.parse(fs.readFileSync('dist/blog/catalog.json', 'utf8'));
  assert.ok(catalog.every(post => !post.content));
  for (const entry of catalog) {
    const posts = JSON.parse(fs.readFileSync(`dist/blog/data/${entry.slug}.json`, 'utf8'));
    assert.equal(posts.filter(post => Boolean(post.content)).length, 1);
    assert.ok(posts.find(post => post.slug === entry.slug).content);
    assert.ok(posts.every(post => post.status === 'published' && (post.source === 'manual' || post.gate === 'passed')));
    assert.ok(!fs.readFileSync(`dist/blog/${entry.slug}/index.html`, 'utf8').includes('as="image" fetchpriority="high" href="https://image.pollinations.ai/'));
  }
});

test('Bing Webmaster Tools verification file is published at the site root', () => {
  const xml = fs.readFileSync('dist/BingSiteAuth.xml', 'utf8');
  assert.match(xml, /<user>76068BB1ED7778E210FB0340EAEEC18C<\/user>/);
});
