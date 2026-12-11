#!/usr/bin/env node
// Build one self-contained, document-style HTML page (A4 sheets on a desk, cover, contents,
// outline pane, print to PDF) from one or more Markdown files described by a doc.json.
// Usage: node build-document.cjs <path/to/doc.json> [--out <file.html>]
// Config format: ../references/config.md
'use strict';
const fs = require('fs');
const path = require('path');

const REQUIRED_COLORS = ['desk', 'paper', 'ink', 'ink2', 'muted', 'rule', 'grid', 'headFill', 'primary', 'accent',
  'accentInk', 'link', 'danger', 'legal', 'noteBg', 'noteLine', 'codeBg', 'hlHigh', 'hlMid', 'hlLow', 'hlLegal'];

const LABELS = {
  vi: { outline: 'Dàn ý', print: 'In / PDF', printTitle: 'In hoặc lưu PDF', toc: 'Mục lục', cover: 'Bìa',
    coverOutline: 'Bìa và kiểm soát', control: 'Kiểm soát tài liệu', part: 'Phần', table: 'Bảng', code: 'Khối mã',
    skip: 'Bỏ qua dàn ý', closeOutline: 'Đóng dàn ý', outlineNav: 'Dàn ý tài liệu', parts: (n) => `${n} phần` },
  en: { outline: 'Outline', print: 'Print / PDF', printTitle: 'Print or save as PDF', toc: 'Contents', cover: 'Cover',
    coverOutline: 'Cover and control', control: 'Document control', part: 'Part', table: 'Table', code: 'Code block',
    skip: 'Skip outline', closeOutline: 'Close outline', outlineNav: 'Document outline', parts: (n) => `${n} parts` },
};

function fail(msg) { console.error('build-document: ' + msg); process.exit(1); }

// ---------- args + config ----------
const args = process.argv.slice(2);
if (!args[0] || args[0] === '-h' || args[0] === '--help') fail('usage: node build-document.cjs <doc.json> [--out <file.html>]');
const configPath = path.resolve(args[0]);
const configDir = path.dirname(configPath);
// A JSON syntax error quotes the start of the file. Never print it: a wrong path may point at
// a .env or key file, and its contents would land in the terminal or the chat.
function readJson(file, what) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (e) { fail(`cannot read ${what} ${file}: ${e.code || 'read error'}`); }
  try { return JSON.parse(text); } catch { fail(`cannot read ${what} ${file}: it is not valid JSON`); }
}
const cfg = readJson(configPath, 'doc.json');
if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg)) fail('doc.json must hold a JSON object');
const outIdx = args.indexOf('--out');
if (outIdx > 0 && !args[outIdx + 1]) fail('--out needs a file name, e.g. --out report.html');
// --out is typed by the user and may point anywhere. "output" comes from a doc.json that may be
// someone else's, so it must stay inside the doc.json folder.
let out;
if (outIdx > 0) out = path.resolve(args[outIdx + 1]);
else {
  if (cfg.output !== undefined && typeof cfg.output !== 'string') fail('"output" must be a file name like "report.html"');
  out = path.resolve(configDir, cfg.output || 'document.html');
  const rel = path.relative(configDir, out);
  if (rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel)) {
    fail(`"output" must stay inside the doc.json folder, got "${cfg.output}". Use --out to write elsewhere.`);
  }
}
// The builder only writes HTML and only reads Markdown and images, so a doc.json from someone
// else cannot overwrite other kinds of file or pull a key or .env file into the page.
if (!/\.html?$/i.test(out)) fail(`output must end in .html or .htm, got: ${out}`);

const lang = cfg.lang === undefined ? 'en' : String(cfg.lang);
if (!Object.hasOwn(LABELS, lang)) fail(`lang must be one of ${Object.keys(LABELS).join(', ')}, got "${cfg.lang}"`);
const L = LABELS[lang];
if (!Array.isArray(cfg.parts) || !cfg.parts.length) fail('doc.json needs "parts": [{ "file": "x.md" }, ...]');
cfg.parts.forEach((p, pi) => { if (!p || typeof p.file !== 'string') fail(`parts[${pi}] needs "file"`); });

// ---------- markdown-it ----------
// Only from this skill's own install (scripts/node_modules). Never from the project being
// documented: loading a package from someone else's repo would run their code.
function loadMarkdownIt() {
  let found = null;
  try { found = require.resolve('markdown-it', { paths: [__dirname] }); } catch { /* not installed */ }
  if (!found || !found.startsWith(path.join(__dirname, 'node_modules') + path.sep)) {
    fail(`markdown-it is not installed for this skill. Run once: npm ci --prefix "${__dirname}"`);
  }
  return require(found);
}
const MarkdownIt = loadMarkdownIt();

// ---------- tokens ----------
function loadTokens() {
  const t = cfg.tokens;
  if (!t) fail('doc.json has no "tokens". Create a design-token file first (SKILL.md, step 2).');
  if (typeof t === 'object') return t;
  if (typeof t !== 'string') fail('"tokens" must be a path to a token file or an object');
  const file = path.resolve(configDir, t);
  if (!/\.json$/i.test(file)) fail(`the token file must be a .json file, got: ${t}`);
  if (!fs.existsSync(file)) fail(`token file not found: ${file}`);
  return readJson(file, 'token file');
}
const tokens = loadTokens();
if (!tokens || typeof tokens !== 'object' || Array.isArray(tokens)) fail('the token file must hold a JSON object');
const colors = tokens.colors || {};
const missing = REQUIRED_COLORS.filter((k) => !colors[k]);
if (missing.length) fail(`token set is missing colors: ${missing.join(', ')}`);
// Token values land inside <style> and a <link href>: accept only plain CSS values so a
// shared token file cannot inject markup or script into the page.
const COLOR_RE = /^(#[0-9a-fA-F]{3,8}|(rgb|rgba|hsl|hsla|oklch|oklab|lab|lch)\([0-9a-zA-Z.,%\s/+-]+\)|[a-zA-Z]+)$/;
const FONT_RE = /^[\w\s"',.-]+$/;
for (const k of REQUIRED_COLORS) if (!COLOR_RE.test(String(colors[k]).trim())) fail(`token color "${k}" is not a plain CSS color: ${colors[k]}`);
const font = tokens.font || {};
for (const k of ['family', 'fallback', 'mono']) if (font[k] && !FONT_RE.test(font[k])) fail(`token font.${k} has characters not allowed in a font list: ${font[k]}`);
if (font.googleFonts && !/^[A-Za-z0-9+:;@,.=-]+$/.test(font.googleFonts)) fail(`token font.googleFonts must look like "Inter:wght@400;600", got: ${font.googleFonts}`);
const fontStack = [font.family ? `"${font.family.replace(/"/g, '')}"` : null, font.fallback || 'system-ui,-apple-system,"Segoe UI",Roboto,sans-serif'].filter(Boolean).join(',');
const monoStack = font.mono || 'ui-monospace,SFMono-Regular,Menlo,monospace';
const kebab = (k) => k.replace(/[A-Z0-9]+/g, (m) => '-' + m.toLowerCase());
const rootVars = REQUIRED_COLORS.map((k) => `--${kebab(k)}:${colors[k]}`).join(';');

// ---------- helpers ----------
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const now = new Date(); // YYYY-MM-DD in local time, the same day md-office-docs prints
const generated = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
const fill = (s) => String(s).replace(/\{\{generated\}\}/g, generated);
function slug(s) {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
}

// Slide layout hints (`<!-- layout: cards -->`) are for the md-office-docs skill, which builds
// PPTX from the same Markdown. Raw HTML is off here, so blank those lines instead of printing
// them; lines inside fenced code stay as they are.
function stripLayoutHints(src) {
  let fence = null;
  return src.split(/\r?\n/).map((line) => {
    const f = line.match(/^ {0,3}(`{3,}|~{3,})/);
    if (fence) {
      if (f && f[1][0] === fence[0] && f[1].length >= fence.length && /^ {0,3}[`~]+\s*$/.test(line)) fence = null;
      return line;
    }
    if (f) { fence = f[1]; return line; }
    return /^ {0,3}<!--\s*layout:\s*[a-z-]+\s*-->\s*$/.test(line) ? '' : line;
  }).join('\n');
}

const safeDecode = (s) => { try { return decodeURIComponent(s); } catch { return s; } };
const headingIds = []; // per part: slug(heading text) -> element id, so "#some-heading" links still land
const md = new MarkdownIt({ html: false, linkify: false, typographer: false });
const partFiles = cfg.parts.map((p) => path.basename(p.file));
const docId = (i) => 'doc-' + String(i + 1).padStart(2, '0');

// Links to another part's .md become in-page anchors; external links open in a new tab.
const defaultLink = md.renderer.rules.link_open || ((t, i, o, e, s) => s.renderToken(t, i, o));
md.renderer.rules.link_open = (tokens_, idx, opts, env, self) => {
  const t = tokens_[idx];
  const href = t.attrGet('href') || '';
  const [file, hash] = href.split('#');
  // Only relative links can point at another part; https://…/x.md stays an external link.
  const relative = !/^[a-z][a-z0-9+.-]*:/i.test(href) && !href.startsWith('//');
  const target = !relative ? -1 : file ? partFiles.indexOf(path.basename(file)) : env.pi;
  if (target >= 0 && (file || hash !== undefined)) {
    const id = hash ? headingIds[target].get(slug(safeDecode(hash))) : docId(target);
    t.attrSet('href', '#' + (id || hash || docId(target)));
  } else if (/^https?:/.test(href)) { t.attrSet('target', '_blank'); t.attrSet('rel', 'noopener'); }
  return defaultLink(tokens_, idx, opts, env, self);
};
// Inline code: allow breaks after _ / . , so long identifiers wrap at natural points.
md.renderer.rules.code_inline = (tokens_, idx) =>
  '<code>' + esc(tokens_[idx].content).replace(/([_/.,])(?=[^\s])/g, '$1<wbr>') + '</code>';
// Scrollable wrappers, labelled later with the nearest heading.
md.renderer.rules.table_open = () => `<div class="table-wrap" data-region="${L.table}">\n<table>\n`;
md.renderer.rules.table_close = () => '</table></div>\n';
const defaultFence = md.renderer.rules.fence;
md.renderer.rules.fence = (...a) => `<div class="pre-wrap" data-region="${L.code}">` + defaultFence(...a) + '</div>';

// Local images are embedded as data URIs, so the page still shows them after it is moved or
// sent on. The file signature is checked, not just the extension. Remote images stay links.
const IMAGE_MAX = 25 * 1024 * 1024;
const IMAGE_TYPES = [
  { ext: /\.png$/i, mime: 'image/png', sig: (b) => b.length > 8 && b[0] === 0x89 && b.toString('latin1', 1, 4) === 'PNG' },
  { ext: /\.jpe?g$/i, mime: 'image/jpeg', sig: (b) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { ext: /\.gif$/i, mime: 'image/gif', sig: (b) => b.length > 6 && b.toString('latin1', 0, 4) === 'GIF8' },
  { ext: /\.webp$/i, mime: 'image/webp', sig: (b) => b.length > 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP' },
];
const imageCache = new Map();
function inlineImage(src, dir, where) {
  const file = path.resolve(dir, safeDecode(src.split(/[?#]/)[0]));
  if (imageCache.has(file)) return imageCache.get(file);
  const type = IMAGE_TYPES.find((t) => t.ext.test(file));
  if (!type) fail(`${where}: only .png, .jpg, .gif and .webp images can be embedded, got ${src}`);
  if (!fs.existsSync(file)) fail(`${where}: image not found: ${file}`);
  const st = fs.statSync(file);
  if (!st.isFile()) fail(`${where}: not a file: ${file}`);
  if (st.size > IMAGE_MAX) fail(`${where}: image is larger than 25 MB: ${file}`);
  const data = fs.readFileSync(file);
  if (!type.sig(data)) fail(`${where}: ${file} is not a ${type.mime.slice(6).toUpperCase()} file (its contents do not match the extension)`);
  const uri = `data:${type.mime};base64,${data.toString('base64')}`;
  imageCache.set(file, uri);
  return uri;
}
const defaultImage = md.renderer.rules.image;
md.renderer.rules.image = (tokens_, idx, opts, env, self) => {
  const t = tokens_[idx];
  const src = t.attrGet('src') || '';
  if (src && !/^[a-z][a-z0-9+.-]*:/i.test(src) && !src.startsWith('//')) {
    const pi = env && env.pi !== undefined ? env.pi : -1;
    const dir = pi >= 0 ? path.dirname(path.resolve(configDir, cfg.parts[pi].file)) : configDir;
    t.attrSet('src', inlineImage(src, dir, pi >= 0 ? path.basename(cfg.parts[pi].file) : 'doc.json'));
  }
  return defaultImage(tokens_, idx, opts, env, self);
};

// ---------- highlights (text only, never inside tags or attributes) ----------
const MARK_CLASS = { danger: 'nf', legal: 'legal', placeholder: 'ph' };
const highlightRules = (cfg.highlights || []).map((h, i) => {
  const cls = MARK_CLASS[h.style];
  if (!cls) fail(`highlights[${i}].style must be danger | legal | placeholder, got "${h.style}"`);
  if (!h.regex && !h.text) fail(`highlights[${i}] needs "text" or "regex"`);
  const src = h.regex ? h.regex : reEsc(esc(h.text));
  try { return { re: new RegExp(src, 'g'), cls }; } catch (e) { fail(`highlights[${i}].regex is not a valid regex: ${e.message}`); }
});
function applyHighlights(html) {
  if (!highlightRules.length) return html;
  return html.split(/(<[^>]+>)/).map((seg) => {
    if (seg.startsWith('<')) return seg;
    for (const r of highlightRules) seg = seg.replace(r.re, (m) => `<mark class="${r.cls}">${m}</mark>`);
    return seg;
  }).join('');
}
function applySeverity(html) {
  const sev = cfg.severity || {};
  for (const level of ['high', 'mid', 'low']) {
    const words = sev[level] || [];
    if (!words.length) continue;
    const re = new RegExp(`<strong>(${words.map((w) => reEsc(esc(w))).join('|')})</strong>`, 'g');
    html = html.replace(re, `<strong class="sev sev-${level}">$1</strong>`);
  }
  return html;
}

// ---------- parts ----------
const multi = cfg.parts.length > 1;
const wide = cfg.wideTable || {};
const wideMin = wide.minCols || 6;
const used = new Set();
const org = cfg.org || '';
const title = cfg.title || '';
const status = cfg.status || '';
const runLeft = cfg.runningHead || [org, title].filter(Boolean).join(' · ');
const runRight = (cfg.classification && cfg.classification.short) || '';
const footLeft = [status, generated].filter(Boolean).join(' · ');
const runhead = () => `<div class="runhead" aria-hidden="true"><span>${esc(runLeft)}</span><span>${esc(runRight)}</span></div>`;
const runfoot = (right) => `<div class="runfoot" aria-hidden="true"><span>${esc(footLeft)}</span><span>${esc(right)}</span></div>`;

let sheets = '';
let outline = '';
let tocRows = '';
let h2Total = 0;
// Pass 1: parse every part and give headings stable ids (links may point across parts).
const parsed = cfg.parts.map((p, pi) => {
  const file = path.resolve(configDir, p.file);
  if (!/\.(md|markdown)$/i.test(file)) fail(`parts[${pi}].file must be a .md or .markdown file, got: ${p.file}`);
  if (!fs.existsSync(file)) fail(`part file not found: ${file}`);
  const tokens_ = md.parse(stripLayoutHints(fs.readFileSync(file, 'utf8')), {});
  const id0 = docId(pi);
  const heads = [];
  const ids = new Map();
  let firstH1 = null;
  tokens_.forEach((t, i) => {
    if (t.type !== 'heading_open') return;
    const text = tokens_[i + 1].children.filter((c) => c.type === 'text' || c.type === 'code_inline').map((c) => c.content).join('');
    let id = t.tag === 'h1' && !firstH1 ? id0 : id0 + '-' + slug(text);
    if (t.tag === 'h1' && !firstH1) firstH1 = text;
    while (used.has(id)) id += '-x';
    used.add(id);
    if (!ids.has(slug(text))) ids.set(slug(text), id);
    t.attrSet('id', id);
    t.attrSet('data-title', text);
    if (t.tag === 'h2') heads.push({ id, text, sub: [] });
    if (t.tag === 'h3' && heads.length) heads[heads.length - 1].sub.push({ id, text });
  });
  headingIds[pi] = ids;
  return { tokens_, id0, heads, firstH1 };
});
// Pass 2: render.
cfg.parts.forEach((p, pi) => {
  const { tokens_, id0, heads, firstH1 } = parsed[pi];
  const depth = p.outlineDepth === 3 ? 3 : 2;
  h2Total += heads.length;
  const refRaw = multi ? String(p.ref || String.fromCharCode(65 + pi)) : '';
  const ref = esc(refRaw);
  const name = p.name || firstH1 || path.basename(p.file, '.md');
  const anchor = firstH1 ? id0 : (heads[0] && heads[0].id) || id0;

  let html = md.renderer.render(tokens_, md.options, { pi });
  html = html.replace(/<table>\n<thead>\n<tr>\n((?:<th[^>]*>[\s\S]*?<\/th>\n)+)<\/tr>/g, (m, ths) =>
    (ths.match(/<th/g) || []).length >= wideMin ? m.replace('<table>', '<table class="t-wide">') : m);
  // `last` goes into an attribute: escape the raw part name; heading titles below come from
  // data-title, which markdown-it has already escaped.
  let last = esc(name);
  html = html.replace(/<h[1-6] id="[^"]*" data-title="([^"]*)">|<div class="(table-wrap|pre-wrap)" data-region="([^"]*)">/g,
    (m, t, cls, kind) => {
      if (t !== undefined) { last = t; return m.replace(/ data-title="[^"]*"/, ''); }
      return `<div class="${cls}" tabindex="0" role="region" aria-label="${kind}: ${last}">`;
    });
  html = applySeverity(applyHighlights(html));

  const partLabel = refRaw ? `${L.part} ${refRaw} · ${name}` : name;
  sheets += `<section class="sheet"${firstH1 ? ` aria-labelledby="${id0}"` : ` aria-label="${esc(name)}"`}>\n${runhead()}\n${html}${runfoot(partLabel)}\n</section>\n`;

  outline += `<li class="ol-part"><a href="#${anchor}"><span class="ol-ref">${ref}</span>${esc(name)}</a><ul>` +
    heads.map((h) => `<li><a href="#${h.id}">${esc(h.text)}</a>` +
      (depth === 3 && h.sub.length ? `<ul>${h.sub.map((s) => `<li><a href="#${s.id}">${esc(s.text)}</a></li>`).join('')}</ul>` : '') +
      '</li>').join('') + '</ul></li>\n';

  const partTitle = ref ? `${L.part} ${ref}. ${esc(name)}` : esc(name);
  tocRows += `<li class="toc-part"><a class="toc-row" href="#${anchor}"><span class="toc-t">${partTitle}${p.extra ? ` <span class="toc-extra">(${esc(p.extra)})</span>` : ''}</span><span class="toc-lead"></span><span class="toc-ref">${ref}</span></a><ul>` +
    heads.map((h) => `<li><a class="toc-row" href="#${h.id}"><span class="toc-t">${esc(h.text)}</span><span class="toc-lead"></span><span class="toc-ref">${ref}</span></a></li>`).join('') +
    '</ul></li>\n';
});

// ---------- cover + contents ----------
const wantCover = cfg.cover !== false && !!title;
const wantToc = cfg.toc !== undefined ? !!cfg.toc : (multi || h2Total >= 6);
const inline = (s) => md.renderInline(fill(s));
let front = '';
if (wantCover) {
  const control = Array.isArray(cfg.control) && cfg.control.length
    ? `<h2 class="cover-h">${L.control}</h2>
<div class="table-wrap" tabindex="0" role="region" aria-label="${L.table}: ${L.control}"><table class="control"><tbody>
${cfg.control.map(([k, v]) => `<tr><th scope="row">${esc(k)}</th><td>${inline(v)}</td></tr>`).join('\n')}
</tbody></table></div>` : '';
  const note = cfg.classification && cfg.classification.note ? `<div class="classify">${inline(cfg.classification.note)}</div>` : '';
  front += `<section class="sheet cover" aria-labelledby="cover-title">
${org ? `<p class="cover-org">${esc(org)}</p>` : ''}
<div class="cover-main">
<h1 id="cover-title">${esc(title)}</h1>
${cfg.subtitle ? `<p class="cover-sub">${inline(cfg.subtitle)}</p>` : ''}
${note}
</div>
${control}
${runfoot(L.cover)}
</section>\n`;
}
if (wantToc) {
  front += `<section class="sheet toc" aria-labelledby="toc-title">
${runhead()}
<h1 id="toc-title">${L.toc}</h1>
<ol class="toc-list">
${tocRows}</ol>
${runfoot(L.toc)}
</section>\n`;
}
const body = applySeverity(applyHighlights(front)) + sheets;
const frontOutline = (wantCover ? `<li class="ol-part"><a href="#cover-title"><span class="ol-ref"></span>${cfg.control ? L.coverOutline : L.cover}</a></li>\n` : '') +
  (wantToc ? `<li class="ol-part"><a href="#toc-title"><span class="ol-ref"></span>${L.toc}</a></li>\n` : '');

// ---------- wide-table column widths ----------
const WIDTH_RE = /^\d+(\.\d+)?(rem|em|px|%|ch|mm)$/;
const widthCss = (wide.widths || []).map((w, i) => {
  if (!w) return '';
  if (!WIDTH_RE.test(String(w))) fail(`wideTable.widths[${i}] must be a CSS length like "4rem" or "20%", got: ${w}`);
  return `table.t-wide th:nth-child(${i + 1}){width:${w}}`;
}).filter(Boolean).join('\n');

const icon = {
  outline: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M3 5h14M6 10h11M6 15h11"/></svg>',
  print: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true"><path d="M6 7V3h8v4M6 14H3.5V8.5A1.5 1.5 0 0 1 5 7h10a1.5 1.5 0 0 1 1.5 1.5V14H14"/><path d="M6 11.5h8V17H6z"/></svg>',
  close: '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M5 5l10 10M15 5L5 15"/></svg>',
};
const fontLinks = font.googleFonts ? `<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=${font.googleFonts}&display=swap">\n` : '';
const appTitle = title || cfg.parts.map((p) => p.name).filter(Boolean)[0] || path.basename(out, '.html');
const appSub = [status, multi ? L.parts(cfg.parts.length) : ''].filter(Boolean).join(' · ');

const page = `<!DOCTYPE html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${cfg.noindex === false ? '' : '<meta name="robots" content="noindex">\n'}${fontLinks}<title>${esc(cfg.htmlTitle || appTitle)}</title>
<style>
:root{${rootVars};
  --bar-h:52px;--outline-w:272px;
  --sheet-w:210mm;--sheet-pad-x:20mm;--sheet-pad-top:14mm;--sheet-pad-bottom:12mm;
  --shadow:0 1px 2px rgba(20,30,50,.12),0 6px 18px rgba(20,30,50,.07);
}
*{box-sizing:border-box}
html{scroll-behavior:smooth;scroll-padding-top:calc(var(--bar-h) + 16px);-webkit-text-size-adjust:100%}
body{margin:0;background:var(--desk);color:var(--ink);font:14px/1.62 ${fontStack}}
::selection{background:var(--primary);color:var(--paper)}
:focus-visible{outline:2px solid var(--primary);outline-offset:2px}
a{color:var(--link);text-underline-offset:.18em;text-decoration-thickness:1px}
.skip{position:absolute;left:12px;top:-60px;z-index:50;background:var(--primary);color:var(--paper);padding:8px 14px}
.skip:focus{top:8px}

.appbar{position:sticky;top:0;z-index:30;height:var(--bar-h);display:flex;align-items:center;gap:10px;padding:0 12px 0 8px;background:var(--paper);border-bottom:1px solid var(--rule)}
.appbar-title{display:flex;flex-direction:column;min-width:0;flex:1;line-height:1.25}
.appbar-title strong{font-size:14px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.appbar-title span{font-size:12px;color:var(--muted)}
.tool{display:inline-flex;align-items:center;gap:6px;height:36px;min-width:36px;padding:0 10px;border:1px solid transparent;border-radius:6px;background:none;color:var(--ink-2);font:inherit;font-size:13px;cursor:pointer}
.tool:hover{background:var(--head-fill);color:var(--ink)}
.tool[aria-expanded="true"]{background:var(--head-fill);color:var(--primary)}
.tool svg{width:18px;height:18px;flex:none}

.desk{display:grid;grid-template-columns:var(--outline-w) minmax(0,1fr)}
body[data-outline="closed"] .desk{grid-template-columns:minmax(0,1fr)}
body[data-outline="closed"] #outline{display:none}

#outline{position:sticky;top:var(--bar-h);height:calc(100vh - var(--bar-h));overflow:auto;padding:22px 10px 40px 18px;font-size:13px;line-height:1.4;scrollbar-width:thin;scrollbar-color:var(--grid) transparent}
.ol-head{display:flex;align-items:center;justify-content:space-between;margin:0 0 10px 8px;font-size:12px;font-weight:600;color:var(--ink-2)}
.ol-head .tool{display:none}
#outline ul{list-style:none;margin:0;padding:0}
#outline ul ul{margin:2px 0 4px 10px}
#outline ul ul ul{margin-left:12px}
#outline a{display:block;padding:4px 8px;border-radius:4px;color:var(--ink-2);text-decoration:none}
#outline a:hover{background:var(--head-fill);color:var(--ink)}
#outline a.active{color:var(--primary);font-weight:600;background:var(--head-fill)}
.ol-part{margin-top:12px}
.ol-part>a{font-weight:600;color:var(--ink)}
.ol-ref{display:inline-block;width:1.4em;color:var(--accent-ink);font-weight:700}
.ol-ref:empty{width:0}

main{display:flex;flex-direction:column;align-items:center;gap:28px;padding:32px 24px 96px;min-width:0}
.sheet{width:100%;max-width:var(--sheet-w);background:var(--paper);box-shadow:var(--shadow);padding:var(--sheet-pad-top) var(--sheet-pad-x) var(--sheet-pad-bottom);display:flex;flex-direction:column}
.runhead,.runfoot{display:flex;justify-content:space-between;gap:16px;font-size:11px;line-height:1.4;color:var(--muted)}
.runhead{padding-bottom:7px;border-bottom:1px solid var(--rule);margin-bottom:12mm}
.runfoot{padding-top:7px;border-top:1px solid var(--rule);margin-top:auto}
.sheet>.runfoot{margin-top:14mm}

h1,h2,h3,h4{text-wrap:balance;line-height:1.3;color:var(--primary)}
.sheet h1{font-size:23px;font-weight:700;margin:0 0 18px;padding-bottom:10px;border-bottom:1.5px solid var(--primary)}
.sheet h2:not(.cover-h){font-size:17px;font-weight:600;margin:30px 0 10px}
.sheet h3{font-size:15px;font-weight:600;margin:24px 0 6px;color:var(--ink)}
.sheet h4,.sheet h5,.sheet h6{font-size:14px;font-weight:600;margin:18px 0 4px;color:var(--ink)}
p,ul,ol{margin:7px 0}
li{margin:3px 0}
li>ul,li>ol{margin:3px 0}
ul{padding-left:1.4em}
ol{padding-left:1.6em}
strong{font-weight:600}
code{font:.84em/1.4 ${monoStack};background:var(--code-bg);padding:1px 4px;border-radius:2px}
.pre-wrap{margin:12px 0;background:var(--code-bg);border:1px solid var(--rule);overflow:auto;scrollbar-width:thin}
pre{margin:0;padding:12px 14px;font-size:12.5px;line-height:1.55;white-space:pre-wrap;overflow-wrap:anywhere}
pre code{background:none;padding:0;font-size:inherit}
blockquote{margin:12px 0;padding:9px 13px;background:var(--note-bg);border:1px solid var(--note-line)}
blockquote p{margin:3px 0}
hr{border:none;border-top:1px solid var(--rule);margin:24px 0}
img{max-width:100%;height:auto}

.table-wrap{overflow-x:auto;margin:10px 0 16px;scrollbar-width:thin;scrollbar-color:var(--grid) transparent}
table{border-collapse:collapse;width:100%;font-size:12.5px;line-height:1.5;font-variant-numeric:tabular-nums}
th,td{border:1px solid var(--grid);padding:6px 8px;vertical-align:top;text-align:left}
thead th{background:var(--head-fill);font-weight:600;color:var(--ink)}
td{min-width:5.5rem}
td:first-child{min-width:3.5rem}
td code{font-size:.86em}
table.t-wide{table-layout:fixed;min-width:600px;font-size:12px}
table.t-wide td{min-width:0}
${widthCss}

mark{background:none;color:inherit;padding:0 1px}
.sev,mark.nf,mark.legal,mark.ph{box-decoration-break:clone;-webkit-box-decoration-break:clone}
.sev{font-weight:600;white-space:nowrap;background:linear-gradient(transparent 52%,var(--hl) 52%,var(--hl) 92%,transparent 92%);padding:0 2px}
.sev-high{--hl:var(--hl-high)}
.sev-mid{--hl:var(--hl-mid)}
.sev-low{--hl:var(--hl-low)}
mark.nf{color:var(--danger);font-weight:600;background:linear-gradient(transparent 55%,var(--hl-high) 55%,var(--hl-high) 92%,transparent 92%)}
mark.legal{color:var(--legal);background:linear-gradient(transparent 55%,var(--hl-legal) 55%,var(--hl-legal) 92%,transparent 92%)}
mark.ph{background:linear-gradient(transparent 50%,var(--hl-mid) 50%,var(--hl-mid) 92%,transparent 92%)}

.cover{min-height:297mm;padding-top:22mm}
.cover-org{margin:0;font-size:14px;font-weight:600;color:var(--primary);padding-bottom:10px;border-bottom:1px solid var(--rule)}
.cover-main{padding:46mm 0 18mm}
.cover h1{font-size:36px;line-height:1.15;font-weight:700;margin:0 0 14px;padding:0;border:none;max-width:14em}
.cover h1::after{content:"";display:block;width:64px;height:3px;background:var(--accent);margin-top:18px}
.cover-sub{font-size:15px;line-height:1.55;color:var(--ink-2);max-width:32em;margin:0 0 28px}
.classify{display:inline-block;max-width:34em;border:1.5px solid var(--danger);color:var(--danger);padding:9px 14px;font-size:13px}
.cover-h{font-size:13px;font-weight:600;color:var(--muted);margin:0 0 6px}
table.control th{width:34%;background:var(--head-fill);font-weight:500;color:var(--ink-2)}
table.control td{min-width:0}

.toc-list{list-style:none;padding:0;margin:4px 0 0}
.toc-list ul{list-style:none;padding:0 0 0 1.4em;margin:2px 0 14px}
.toc-row{display:flex;align-items:baseline;gap:6px;color:var(--ink);text-decoration:none;padding:3px 0}
.toc-row:hover .toc-t{color:var(--link);text-decoration:underline}
.toc-part>.toc-row{font-weight:600;color:var(--primary);padding-top:10px;font-size:15px}
.toc-extra{font-weight:400;color:var(--muted);font-size:13px}
.toc-lead{flex:1;border-bottom:1.5px dotted var(--grid);transform:translateY(-4px);min-width:24px}
.toc-ref{color:var(--muted);font-variant-numeric:tabular-nums}

.backdrop{display:none}

@media (max-width:1180px){
  .desk,body[data-outline="closed"] .desk{grid-template-columns:minmax(0,1fr)}
  #outline,body[data-outline="closed"] #outline{display:block;position:fixed;z-index:40;top:0;left:0;bottom:0;height:auto;width:min(320px,86vw);background:var(--paper);box-shadow:4px 0 24px rgba(20,30,50,.18);transform:translateX(-102%);visibility:hidden;transition:transform .22s cubic-bezier(.2,.8,.2,1),visibility 0s .22s}
  body[data-outline="open"] #outline{transform:none;visibility:visible;transition:transform .22s cubic-bezier(.2,.8,.2,1)}
  .ol-head .tool{display:inline-flex}
  body[data-outline="open"] .backdrop{display:block;position:fixed;inset:0;z-index:35;background:rgba(20,30,50,.32)}
  #outline a{padding:9px 8px}
}
@media (max-width:820px){
  main{padding:12px 8px 64px;gap:12px}
  .sheet{--sheet-pad-x:18px;--sheet-pad-top:16px;--sheet-pad-bottom:16px}
  .runhead{margin-bottom:22px}
  .runhead span:first-child{display:none}
  .sheet>.runfoot{margin-top:28px}
  .sheet h1{font-size:20px}
  .sheet h2:not(.cover-h){font-size:16px;margin-top:26px}
  .cover{min-height:auto;padding-top:20px}
  .cover-main{padding:56px 0 32px}
  .cover h1{font-size:28px}
  .tool .label{display:none}
}
@media (prefers-reduced-motion:reduce){
  html{scroll-behavior:auto}
  #outline,body[data-outline="open"] #outline{transition:none}
}
@media print{
  @page{size:A4;margin:16mm 16mm 18mm}
  body{background:#fff;font-size:10.5pt}
  .appbar,#outline,.backdrop,.skip,.runhead,.runfoot{display:none!important}
  .desk{display:block}
  main{display:block;padding:0}
  .sheet{max-width:none;box-shadow:none;padding:0;break-before:page}
  main>.sheet:first-child{break-before:auto}
  .cover{min-height:auto;padding-top:30mm}
  .table-wrap,.pre-wrap{overflow:visible}
  tr{break-inside:avoid}
  h1,h2,h3{break-after:avoid}
  a{color:inherit;text-decoration:none}
  .sev,mark{-webkit-print-color-adjust:exact;print-color-adjust:exact}
}
</style>
</head>
<body data-outline="open">
<a class="skip" href="#content">${L.skip}</a>
<header class="appbar">
<button class="tool" type="button" id="outline-toggle" aria-controls="outline" aria-expanded="true" title="${L.outline}">${icon.outline}<span class="label">${L.outline}</span></button>
<div class="appbar-title"><strong>${esc(appTitle)}</strong>${appSub ? `<span>${esc(appSub)}</span>` : ''}</div>
<button class="tool" type="button" id="print" title="${L.printTitle}">${icon.print}<span class="label">${L.print}</span></button>
</header>
<div class="desk">
<nav id="outline" aria-label="${L.outlineNav}">
<div class="ol-head"><span>${L.outline}</span><button class="tool" type="button" id="outline-close" aria-label="${L.closeOutline}">${icon.close}</button></div>
<ul>
${frontOutline}${outline}</ul>
</nav>
<div class="backdrop" id="backdrop"></div>
<main id="content" tabindex="-1">
${body}</main>
</div>
<script>
(() => {
  const narrow = matchMedia('(max-width:1180px)');
  const toggle = document.getElementById('outline-toggle');
  const set = (open) => { document.body.dataset.outline = open ? 'open' : 'closed'; toggle.setAttribute('aria-expanded', String(open)); };
  const openDrawer = () => {
    set(true);
    const active = document.querySelector('#outline a.active');
    if (active) active.scrollIntoView({ block: 'center' });
    document.getElementById('outline-close').focus({ preventScroll: true });
  };
  set(!narrow.matches);
  narrow.addEventListener('change', () => set(!narrow.matches));
  toggle.addEventListener('click', () => {
    if (document.body.dataset.outline === 'open') set(false);
    else if (narrow.matches) openDrawer();
    else set(true);
  });
  document.getElementById('outline-close').addEventListener('click', () => { set(false); toggle.focus(); });
  document.getElementById('backdrop').addEventListener('click', () => set(false));
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && narrow.matches && document.body.dataset.outline === 'open') { set(false); toggle.focus(); } });
  document.getElementById('print').addEventListener('click', () => print());
  const links = [...document.querySelectorAll('#outline a')];
  links.forEach((a) => a.addEventListener('click', () => { if (narrow.matches) set(false); }));
  const byId = new Map(links.map((a) => [a.getAttribute('href').slice(1), a]));
  const heads = [...document.querySelectorAll('main [id]')].filter((h) => /^H[1-6]$/.test(h.tagName) && byId.has(h.id));
  if (!heads.length) return;
  let cur = null, queued = false;
  const update = () => {
    queued = false;
    let best = heads[0];
    for (const h of heads) { if (h.getBoundingClientRect().top < 160) best = h; else break; }
    if (best === cur) return;
    if (cur) { const o = byId.get(cur.id); o.classList.remove('active'); o.removeAttribute('aria-current'); }
    cur = best;
    const a = byId.get(best.id);
    a.classList.add('active');
    a.setAttribute('aria-current', 'location');
    if (!narrow.matches) a.scrollIntoView({ block: 'nearest' });
  };
  addEventListener('scroll', () => { if (!queued) { queued = true; requestAnimationFrame(update); } }, { passive: true });
  update();
})();
</script>
</body>
</html>
`;
fs.writeFileSync(out, page);
console.log(`wrote ${out} (${page.length} bytes, ${cfg.parts.length} part(s), cover ${wantCover ? 'on' : 'off'}, contents ${wantToc ? 'on' : 'off'})`);
