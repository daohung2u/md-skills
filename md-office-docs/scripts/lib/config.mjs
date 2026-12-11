// Read doc.json and its token file. The format is shared with the md-document-html skill:
// the same md + doc.json + tokens.json build an HTML page there and DOCX / PDF / PPTX here.
// Fields only this skill uses live under "office" in doc.json and "brand" in the token file.
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve, basename, relative, isAbsolute } from 'node:path';
import { fail } from './deps.mjs';
import { readImage } from './images.mjs';

export const REQUIRED_COLORS = ['desk', 'paper', 'ink', 'ink2', 'muted', 'rule', 'grid', 'headFill', 'primary', 'accent',
  'accentInk', 'link', 'danger', 'legal', 'noteBg', 'noteLine', 'codeBg', 'hlHigh', 'hlMid', 'hlLow', 'hlLegal'];

const LABELS = {
  en: { toc: 'Contents', part: 'Part', page: 'Page', of: 'of', control: 'Document control', cover: 'Cover',
    tocHint: 'Word fills in this table of contents when the file is opened. If Word asks to update fields, choose Yes.',
    cont: 'continued' },
  vi: { toc: 'Mục lục', part: 'Phần', page: 'Trang', of: '/', control: 'Kiểm soát tài liệu', cover: 'Bìa',
    tocHint: 'Word điền mục lục khi mở file. Nếu Word hỏi cập nhật trường (update fields), chọn Yes.',
    cont: 'tiếp' },
};

const FORMATS = ['docx', 'pdf', 'pptx'];
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
// Same rules as md-document-html: plain CSS values only, so a shared token file cannot inject markup.
const COLOR_RE = /^(#[0-9a-fA-F]{3,8}|(rgb|rgba|hsl|hsla|oklch|oklab|lab|lch)\([0-9a-zA-Z.,%\s/+-]+\)|[a-zA-Z]+)$/;
const FONT_RE = /^[\w\s"',.-]+$/;
const GFONT_RE = /^[A-Za-z0-9+:;@,.=-]+$/;

// A JSON syntax error quotes the start of the file. Never print it: a wrong path may point at
// a .env or key file, and its contents would land in the terminal or the chat.
const readJson = (file, what) => {
  let text;
  try { text = readFileSync(file, 'utf8'); } catch (e) { fail(`cannot read ${what} ${file}: ${e.code || 'read error'}`); }
  try { return JSON.parse(text); } catch { fail(`cannot read ${what} ${file}: it is not valid JSON`); }
};

// Office formats need 6-digit hex. Accept #rgb, #rrggbb, #rrggbbaa and rgb()/rgba(); explain anything else.
function toHex(key, v) {
  const s = String(v).trim();
  let m = s.match(/^#([0-9a-f]{3})$/i);
  if (m) return m[1].split('').map((c) => c + c).join('').toUpperCase();
  m = s.match(/^#([0-9a-f]{6})([0-9a-f]{2})?$/i);
  if (m) return m[1].toUpperCase();
  m = s.match(/^rgba?\(\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})/i);
  if (m) return m.slice(1, 4).map((n) => Math.min(255, +n).toString(16).padStart(2, '0')).join('').toUpperCase();
  fail(`token color "${key}" is ${s}. DOCX, PPTX and this PDF need hex or rgb() colors (e.g. #1f3d33).`);
}

export function loadConfig(argv) {
  const args = argv.slice(2);
  if (!args[0] || args[0] === '-h' || args[0] === '--help') {
    fail('usage: node build.mjs <doc.json> [--formats docx,pdf,pptx] [--out-dir <folder>]');
  }
  const configPath = resolve(args[0]);
  const configDir = dirname(configPath);
  const cfg = readJson(configPath, 'doc.json');
  if (!isObj(cfg)) fail('doc.json must hold a JSON object');
  const opt = (name) => {
    const i = args.indexOf(name);
    if (i < 0) return undefined;
    if (!args[i + 1] || args[i + 1].startsWith('--')) fail(`${name} needs a value`);
    return args[i + 1];
  };

  const lang = cfg.lang === undefined ? 'en' : String(cfg.lang);
  if (!Object.hasOwn(LABELS, lang)) fail(`lang must be one of ${Object.keys(LABELS).join(', ')}, got "${cfg.lang}"`);
  if (!Array.isArray(cfg.parts) || !cfg.parts.length) fail('doc.json needs "parts": [{ "file": "x.md" }, ...]');

  if (cfg.office !== undefined && !isObj(cfg.office)) fail('"office" must be an object, e.g. { "formats": ["docx", "pdf"] }');
  const office = cfg.office || {};
  if (office.formats !== undefined && (!Array.isArray(office.formats) || !office.formats.every((f) => typeof f === 'string'))) fail('office.formats must be a list, e.g. ["docx", "pdf", "pptx"]');
  const formats = [...new Set((opt('--formats') || (office.formats || FORMATS).join(',')).split(',').map((f) => f.trim().toLowerCase()).filter(Boolean))];
  if (!formats.length) fail('no output format chosen');
  for (const f of formats) if (!FORMATS.includes(f)) fail(`unknown format "${f}"; use ${FORMATS.join(', ')}`);
  // office.outDir comes from a file that may be someone else's: keep it inside the doc.json folder.
  // --out-dir is typed by the user and may point anywhere.
  let outDir;
  if (opt('--out-dir')) outDir = resolve(opt('--out-dir'));
  else {
    if (office.outDir !== undefined && typeof office.outDir !== 'string') fail('office.outDir must be a folder name');
    outDir = resolve(configDir, office.outDir || 'dist');
    const rel = relative(configDir, outDir);
    if (rel.startsWith('..') || isAbsolute(rel)) fail(`office.outDir must stay inside the doc.json folder, got "${office.outDir}". Use --out-dir to write elsewhere.`);
  }
  const htmlOut = cfg.output ? basename(String(cfg.output)).replace(/\.html?$/i, '') : '';
  const name = String(office.name || htmlOut || 'document');
  if (!/^[\w.-]+$/.test(name) || name.startsWith('.')) fail(`office.name must be a plain file name (letters, digits, . _ -), got "${name}"`);

  const parts = cfg.parts.map((p, i) => {
    if (!p || typeof p.file !== 'string') fail(`parts[${i}] needs "file"`);
    const file = resolve(configDir, p.file);
    // Read only Markdown, so a doc.json from someone else cannot pull a key or .env file into the output.
    if (!/\.(md|markdown)$/i.test(file)) fail(`parts[${i}].file must be a .md or .markdown file, got: ${p.file}`);
    if (!existsSync(file)) fail(`part file not found: ${file}`);
    return { ...p, file };
  });

  // ---------- tokens ----------
  if (!cfg.tokens) fail('doc.json has no "tokens". Create a design-token file first (SKILL.md, step 2).');
  let tokens, tokenDir = configDir;
  if (isObj(cfg.tokens)) tokens = cfg.tokens;
  else {
    if (typeof cfg.tokens !== 'string') fail('"tokens" must be a path to a token file or an object');
    const tf = resolve(configDir, cfg.tokens);
    if (!/\.json$/i.test(tf)) fail(`the token file must be a .json file, got: ${cfg.tokens}`);
    if (!existsSync(tf)) fail(`token file not found: ${tf}`);
    tokens = readJson(tf, 'token file');
    tokenDir = dirname(tf);
  }
  if (!isObj(tokens)) fail('the token file must hold a JSON object');
  const colors = isObj(tokens.colors) ? tokens.colors : {};
  const missing = REQUIRED_COLORS.filter((k) => !colors[k]);
  if (missing.length) fail(`token set is missing colors: ${missing.join(', ')}`);
  const css = {}, hex = {};
  for (const k of REQUIRED_COLORS) {
    const v = String(colors[k]).trim();
    if (!COLOR_RE.test(v)) fail(`token color "${k}" is not a plain CSS color: ${v}`);
    css[k] = v;
    hex[k] = toHex(k, v);
  }
  const font = isObj(tokens.font) ? tokens.font : {};
  for (const k of ['family', 'fallback', 'mono']) if (font[k] && !FONT_RE.test(font[k])) fail(`token font.${k} has characters not allowed in a font list: ${font[k]}`);
  if (font.googleFonts && !GFONT_RE.test(font.googleFonts)) fail(`token font.googleFonts must look like "Inter:wght@400;600", got: ${font.googleFonts}`);
  const firstName = (stack) => (stack || '').split(',').map((s) => s.trim().replace(/^["']|["']$/g, ''))
    .find((s) => s && !/^(system-ui|-apple-system|ui-\w+|sans-serif|serif|monospace|BlinkMacSystemFont|SFMono-Regular)$/i.test(s));
  const fontFamily = (font.family || '').replace(/"/g, '');
  const office_font = fontFamily || firstName(font.fallback) || 'Arial';
  const office_mono = firstName(font.mono) || 'Consolas';

  let logo = null;
  if (tokens.brand && tokens.brand.logo) {
    if (typeof tokens.brand.logo !== 'string') fail('token brand.logo must be a path to a .png or .jpg file');
    logo = readImage(resolve(tokenDir, tokens.brand.logo), 'brand.logo');
  }

  // ---------- highlights / severity (same meaning as in md-document-html) ----------
  const STYLES = { danger: 'danger', legal: 'legal', placeholder: 'placeholder' };
  if (cfg.highlights !== undefined && !Array.isArray(cfg.highlights)) fail('"highlights" must be a list');
  const highlights = (cfg.highlights || []).map((h, i) => {
    if (!isObj(h)) fail(`highlights[${i}] must be an object like { "text": "TODO", "style": "danger" }`);
    if (!STYLES[h.style]) fail(`highlights[${i}].style must be danger | legal | placeholder, got "${h.style}"`);
    if (!h.regex && !h.text) fail(`highlights[${i}] needs "text" or "regex"`);
    const src = h.regex ? String(h.regex) : String(h.text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    try { return { re: new RegExp(src, 'g'), style: h.style }; } catch (e) { fail(`highlights[${i}].regex is not a valid regex: ${e.message}`); }
  });
  if (cfg.severity !== undefined && !isObj(cfg.severity)) fail('"severity" must be an object like { "high": ["High"] }');
  const severity = {};
  for (const level of ['high', 'mid', 'low']) {
    const words = (cfg.severity || {})[level];
    if (words !== undefined && !Array.isArray(words)) fail(`severity.${level} must be a list of words, e.g. ["High"]`);
    for (const w of words || []) severity[String(w)] = level;
  }
  if (cfg.control !== undefined && (!Array.isArray(cfg.control) || !cfg.control.every((r) => Array.isArray(r) && r.length === 2))) {
    fail('"control" must be a list of [label, value] pairs, e.g. [["Version", "1.0"]]');
  }

  const now = new Date(); // YYYY-MM-DD in local time, without relying on locale data
  const generated = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const fill = (s) => String(s ?? '').replace(/\{\{generated\}\}/g, generated);
  const title = cfg.title ? String(cfg.title) : '';
  const org = cfg.org ? String(cfg.org) : '';

  return {
    configDir, lang, L: LABELS[lang], formats, outDir, name, parts,
    title, subtitle: cfg.subtitle ? fill(cfg.subtitle) : '', org,
    htmlTitle: String(cfg.htmlTitle || title || name),
    runningHead: String(cfg.runningHead || [org, title].filter(Boolean).join(' · ')),
    status: cfg.status ? String(cfg.status) : '',
    classification: { short: cfg.classification?.short ? String(cfg.classification.short) : '', note: cfg.classification?.note ? fill(cfg.classification.note) : '' },
    control: (cfg.control || []).map(([k, v]) => [String(k), fill(v)]),
    cover: cfg.cover !== false && !!title,
    toc: cfg.toc !== undefined ? !!cfg.toc : parts.length > 1,
    generated, fill, highlights, severity,
    tokens: { css, hex, font: { family: fontFamily, fallback: font.fallback || 'system-ui,-apple-system,"Segoe UI",Roboto,sans-serif', mono: font.mono || 'ui-monospace,SFMono-Regular,Menlo,monospace', googleFonts: font.googleFonts || '' }, officeFont: office_font, officeMono: office_mono, logo },
  };
}
