import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { readImage, fit } from '../lib/images.mjs';
import { UserError } from '../lib/deps.mjs';
import { png, jpegHeader } from './helpers.mjs';

const dir = mkdtempSync(join(tmpdir(), 'mdo-img-'));
const put = (name, data) => { const p = join(dir, name); writeFileSync(p, data); return p; };
test.after(() => rmSync(dir, { recursive: true, force: true }));
const rejects = (file, pattern) => assert.throws(() => readImage(file, 'part.md'), (e) => e instanceof UserError && pattern.test(e.message));

test('HP: PNG gives type, mime and pixel size', () => {
  const img = readImage(put('a.png', png(40, 30)), 'part.md');
  assert.equal(img.type, 'png');
  assert.equal(img.mime, 'image/png');
  assert.deepEqual([img.width, img.height], [40, 30]);
});

test('EC: JPEG size is read from the frame header after other segments', () => {
  const img = readImage(put('b.jpeg', jpegHeader(640, 480)), 'part.md');
  assert.equal(img.type, 'jpg');
  assert.equal(img.mime, 'image/jpeg');
  assert.deepEqual([img.width, img.height], [640, 480]);
});

test('EC: extension check ignores case', () => {
  assert.equal(readImage(put('c.PNG', png(2, 2)), 'part.md').type, 'png');
});

test('EC: a PNG named .jpg is still read by its contents', () => {
  assert.equal(readImage(put('d.jpg', png(5, 6)), 'part.md').type, 'png');
});

test('NG: SVG and GIF are refused', () => {
  rejects(put('e.svg', '<svg/>'), /only \.png, \.jpg and \.jpeg/);
  rejects(put('f.gif', 'GIF89a'), /only \.png, \.jpg and \.jpeg/);
});
test('NG: text with a .png name is refused', () => rejects(put('g.png', 'not an image at all'), /not a PNG or JPEG/));
test('NG: missing file', () => rejects(join(dir, 'nope.png'), /image not found/));
test('NG: a folder named like an image', () => { mkdirSync(join(dir, 'h.png')); rejects(join(dir, 'h.png'), /not a file/); });
test('NG: PNG cut short before the size', () => rejects(put('i.png', png(4, 4).subarray(0, 14)), /cannot read the pixel size/));
test('NG: JPEG without a frame header', () => rejects(put('j.jpg', Buffer.from([0xff, 0xd8, 0xff, 0xd9, 0, 0, 0, 0, 0, 0, 0, 0])), /cannot read the pixel size/));

for (const [label, img, box, want] of [
  ['wide image limited by width', { width: 200, height: 100 }, [100, 100], { width: 100, height: 50 }],
  ['tall image limited by height', { width: 100, height: 400 }, [100, 100], { width: 25, height: 100 }],
  ['small image is scaled up to the box', { width: 10, height: 10 }, [50, 80], { width: 50, height: 50 }],
  ['exact fit', { width: 30, height: 20 }, [30, 20], { width: 30, height: 20 }],
]) {
  test(`EC: fit — ${label}`, () => assert.deepEqual(fit(img, ...box), want));
}
