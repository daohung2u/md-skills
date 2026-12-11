// Local PNG / JPEG images only. The file signature is checked, not just the extension, and
// nothing is ever fetched from the network: a remote image in the Markdown is skipped with a warning.
import { readFileSync, existsSync, statSync } from 'node:fs';
import { fail } from './deps.mjs';

const MAX_BYTES = 25 * 1024 * 1024;

function pngSize(b) {
  if (b.length < 24 || b.toString('latin1', 12, 16) !== 'IHDR') return null;
  return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
}

// Walk the JPEG markers until a start-of-frame segment, which holds the pixel size.
function jpgSize(b) {
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) { i++; continue; }
    const m = b[i + 1];
    if (m === 0xff) { i++; continue; }
    if (m === 0x01 || (m >= 0xd0 && m <= 0xd9)) { i += 2; continue; }
    const len = b.readUInt16BE(i + 2);
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
      return { height: b.readUInt16BE(i + 5), width: b.readUInt16BE(i + 7) };
    }
    i += 2 + len;
  }
  return null;
}

// Returns { data, type: 'png' | 'jpg', mime, width, height } or stops the build with a clear message.
export function readImage(file, what) {
  if (!/\.(png|jpe?g)$/i.test(file)) fail(`${what}: only .png, .jpg and .jpeg images are supported, got ${file}`);
  if (!existsSync(file)) fail(`${what}: image not found: ${file}`);
  const st = statSync(file);
  if (!st.isFile()) fail(`${what}: not a file: ${file}`);
  if (st.size > MAX_BYTES) fail(`${what}: image is larger than 25 MB: ${file}`);
  const data = readFileSync(file);
  let type = null, size = null;
  if (data.length > 8 && data[0] === 0x89 && data.toString('latin1', 1, 4) === 'PNG') { type = 'png'; size = pngSize(data); }
  else if (data.length > 4 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) { type = 'jpg'; size = jpgSize(data); }
  if (!type) fail(`${what}: ${file} is not a PNG or JPEG file (its contents do not match the extension)`);
  if (!size || !size.width || !size.height) fail(`${what}: cannot read the pixel size of ${file}`);
  return { data, type, mime: type === 'png' ? 'image/png' : 'image/jpeg', ...size };
}

// Fit an image into a box (any unit), keeping its aspect ratio.
export function fit(img, maxW, maxH) {
  const s = Math.min(maxW / img.width, maxH / img.height, 1e9);
  return { width: img.width * s, height: img.height * s };
}
