// Test fixtures: every test builds its own folder under the OS temp dir, never in the skill.
import { mkdtempSync, writeFileSync, readFileSync, mkdirSync, rmSync, cpSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

export const SCRIPTS = dirname(dirname(fileURLToPath(import.meta.url)));
export const EXAMPLE = join(dirname(SCRIPTS), 'examples', 'data-retention');
const EXAMPLE_TOKENS = JSON.parse(readFileSync(join(EXAMPLE, 'tokens.json'), 'utf8'));
// The example asks for a Google font; tests stay offline, so the default tokens drop it.
export const TOKENS = { ...EXAMPLE_TOKENS, font: { ...EXAMPLE_TOKENS.font, googleFonts: undefined } };

// A copy of the example folder with offline tokens, for tests that render it in Chrome.
export function exampleCopy() {
  const dir = mkdtempSync(join(tmpdir(), 'mdo-example-'));
  cpSync(EXAMPLE, dir, { recursive: true });
  writeFileSync(join(dir, 'tokens.json'), JSON.stringify(TOKENS));
  return { dir, doc: join(dir, 'doc.json'), cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

// A folder with doc.json, tokens.json and the given Markdown files. Returns its paths and a cleanup.
export function fixture({ files = { '01-a.md': '# Part A\n\nHello.\n\n## Section\n\nText.\n' }, doc = {}, tokens = TOKENS, extra = {} } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'mdo-test-'));
  for (const [name, body] of Object.entries({ ...files, ...extra })) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), body);
  }
  writeFileSync(join(dir, 'tokens.json'), JSON.stringify(tokens));
  const parts = Object.keys(files).filter((f) => /\.md$/.test(f)).map((file) => ({ file }));
  const cfg = { title: 'Test document', org: 'Example Org', tokens: 'tokens.json', parts, ...doc };
  writeFileSync(join(dir, 'doc.json'), JSON.stringify(cfg));
  return { dir, doc: join(dir, 'doc.json'), out: join(dir, 'dist'), cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

export const argv = (...a) => ['node', 'build.mjs', ...a];

// Smallest valid PNG of the given size (grey pixels), built by hand so tests need no image files.
export function png(width = 4, height = 3) {
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 0;
  const raw = Buffer.alloc((width + 1) * height, 0x80);
  for (let y = 0; y < height; y++) raw[y * (width + 1)] = 0;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

// JPEG header bytes with an APP0 segment before the SOF0 frame, enough for the size parser.
export function jpegHeader(width, height) {
  const app0 = Buffer.from([0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00]);
  const sof = Buffer.from([0xff, 0xc0, 0x00, 0x11, 0x08, height >> 8, height & 255, width >> 8, width & 255, 0x03, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]);
  return Buffer.concat([Buffer.from([0xff, 0xd8]), app0, sof, Buffer.from([0xff, 0xd9])]);
}

// Read one file out of a DOCX / PPTX (zip) as text.
export async function zipText(file, name) {
  const { load } = await import('../lib/deps.mjs');
  const JSZip = (await load('jszip')).default;
  const zip = await JSZip.loadAsync(readFileSync(file));
  if (name instanceof RegExp) {
    const names = Object.keys(zip.files).filter((n) => name.test(n)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
    return Promise.all(names.map(async (n) => ({ name: n, text: await zip.file(n).async('string') })));
  }
  return zip.file(name).async('string');
}

export function hasChrome() {
  return import('../lib/pdf.mjs').then((m) => { try { m.findChrome(); return true; } catch { return false; } });
}
