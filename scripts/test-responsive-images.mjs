import assert from 'node:assert/strict';
import test from 'node:test';
import { responsiveImageProps } from '../src/lib/responsiveImage.ts';
import { publicCoverImage } from '../src/lib/publicCoverImage.ts';

test('external images and SVG artwork keep their original URL', () => {
  for (const source of ['https://example.com/portrait.webp', '/assets/projects/mindnode-logo.svg']) {
    assert.deepEqual(responsiveImageProps(source), { src: source });
  }
});

test('small mascot slots expose fingerprinted candidates and their actual layout size', () => {
  const props = responsiveImageProps('/assets/ribo/ribo-curious.webp', '64px');
  assert.equal(props.sizes, '64px');
  assert.ok(props.width > 0 && props.height > 0);
  assert.match(props.srcSet, /-128-[a-f0-9]{12}\.webp 128w/);
  assert.ok(!props.srcSet.includes('http'));
});

test('published covers never trigger on-demand generation and retain real local artwork', () => {
  assert.equal(publicCoverImage('https://image.pollinations.ai/prompt/example'), '/assets/generated/scenes/lolabo-living-archive.webp');
  assert.equal(publicCoverImage('/assets/projects/mindnode-logo.svg'), '/assets/projects/mindnode-logo.svg');
  assert.equal(publicCoverImage('https://example.com/cover.jpg'), 'https://example.com/cover.jpg');
});
