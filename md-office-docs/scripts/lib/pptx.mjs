// PPTX: native, editable slides (text boxes, tables, shapes, pictures), not pictures of slides.
// One slide per `##` section, layout picked from the content; `<!-- layout: cards | steps -->`
// under a `##` asks for a card grid or numbered steps. Speaker notes carry the slide's full text.
import { writeFileSync } from 'node:fs';
import { load } from './deps.mjs';
import { sections, plainText } from './markdown.mjs';
import { fit } from './images.mjs';

const W = 13.333, H = 7.5, X = 0.6, CW = W - 2 * X;
const BODY_Y = 1.5, BODY_H = 5.25;
const BODY_PT = 18;

export async function writePptx(C, parts, inlineRuns, outFile, warn) {
  const PptxGenJS = (await load('pptxgenjs')).default;
  const h = C.tokens.hex;
  const FONT = C.tokens.officeFont;
  const MONO = C.tokens.officeMono;
  const MARK = { danger: { color: h.danger, bold: true, highlight: h.hlHigh }, legal: { color: h.legal, highlight: h.hlLegal }, placeholder: { highlight: h.hlMid } };
  const SEV = { high: h.hlHigh, mid: h.hlMid, low: h.hlLow };

  // ---------- plan: content → slide specs ----------
  const plan = [];
  const idSlide = new Map();
  const add = (spec, ids = []) => { plan.push(spec); for (const id of ids) if (!idSlide.has(id)) idSlide.set(id, plan.length); };

  // Flatten text blocks into paragraph items for a text box.
  function flatten(blocks, level = 0, out = []) {
    for (const b of blocks) {
      if (b.type === 'para') out.push({ kind: 'p', runs: b.runs, level });
      else if (b.type === 'heading') out.push({ kind: 'h', runs: b.runs, level: 0 });
      else if (b.type === 'note') { const n = flatten(b.blocks, level); n.forEach((x) => { x.note = true; }); out.push(...n); }
      else if (b.type === 'code') b.text.split('\n').forEach((l) => out.push({ kind: 'code', runs: [{ text: l || ' ' }], level }));
      else if (b.type === 'list') {
        b.items.forEach((it, k) => {
          let first = true;
          for (const x of it.blocks) {
            if (x.type === 'para' && first) { out.push({ kind: b.ordered ? 'num' : 'bul', num: b.start + k, runs: x.runs, level }); first = false; }
            else if (x.type === 'list') flatten([x], level + 1, out);
            else flatten([x], level + 1, out);
          }
        });
      } else if (b.type === 'table') [b.head, ...b.rows].forEach((r) => out.push({ kind: 'p', runs: [{ text: r.map((c) => plainText(c)).join('  ·  ') }], level }));
    }
    return out;
  }
  const lineCount = (it, pt, widthIn) => {
    const chars = plainText(it.runs).length + (it.kind === 'bul' || it.kind === 'num' ? 3 : 0);
    const per = Math.max(10, Math.floor((widthIn - 0.4 * it.level) * 72 / (pt * (it.kind === 'code' ? 0.6 : 0.5))));
    return Math.max(1, Math.ceil(chars / per));
  };
  const itemPt = (it) => (it.kind === 'code' ? 13 : it.kind === 'h' ? BODY_PT : BODY_PT);
  const itemHeight = (it, widthIn) => lineCount(it, itemPt(it), widthIn) * itemPt(it) * 1.22 + (it.kind === 'code' ? 0 : 7);

  // Split items over as many slides as needed.
  function textSlides(title, items, ids, widthIn = CW, extra = {}) {
    const cap = BODY_H * 72 * 0.93;
    let page = [], used = 0, n = 0;
    const flush = () => {
      if (!page.length) return;
      add({ kind: 'text', title: n++ ? `${title} (${C.L.cont})` : title, items: page, ...extra }, n === 1 ? ids : []);
      page = []; used = 0;
    };
    for (const it of items) {
      const hgt = itemHeight(it, widthIn);
      if (used + hgt > cap && page.length) flush();
      // A heading at the bottom of a slide moves to the next one with its text.
      page.push(it); used += hgt;
    }
    flush();
  }

  // A text box cannot hold a picture, so images inside a list item or a quote are moved out
  // to just after that block and get a slide of their own like any other image.
  function stripImages(b, found) {
    if (b.type === 'image') { found.push(b); return null; }
    const keep = (list) => list.map((x) => stripImages(x, found)).filter(Boolean);
    if (b.type === 'note') return { ...b, blocks: keep(b.blocks) };
    if (b.type === 'list') return { ...b, items: b.items.map((it) => ({ ...it, blocks: keep(it.blocks) })) };
    return b;
  }
  function hoistImages(blocks) {
    const out = [];
    for (const b of blocks) {
      const found = [];
      const kept = stripImages(b, found);
      if (kept) out.push(kept);
      out.push(...found);
    }
    return out;
  }

  // Card / step items come from whichever comes first in the section: a list (one card per
  // item) or ### subsections (one card each). k is the index of that first block.
  function cardSource(blocks) {
    const k = blocks.findIndex((b) => b.type === 'list' || (b.type === 'heading' && b.level >= 3));
    return k < 0 ? null : { k, fromList: blocks[k].type === 'list' };
  }
  function cardItems(blocks, src) {
    if (src.fromList) {
      return blocks[src.k].items.map((it) => {
        const p = it.blocks.find((x) => x.type === 'para');
        const runs = p ? p.runs : [];
        const lead = runs[0] && runs[0].b ? runs[0].text.replace(/[\s:.–—-]+$/, '') : '';
        const rest = lead ? runs.slice(1) : runs;
        const more = it.blocks.filter((x) => x !== p);
        const body = [plainText(rest).replace(/^[\s:.–—-]+/, ''), ...flatten(more).map((x) => plainText(x.runs))].filter(Boolean).join(' ');
        return { title: lead, body };
      });
    }
    const out = [];
    for (const b of blocks.slice(src.k)) {
      if (b.type === 'heading' && b.level >= 3) out.push({ title: b.text, body: '' });
      else if (out.length) { const t = flatten([b]).map((x) => plainText(x.runs)).join(' '); out[out.length - 1].body = [out[out.length - 1].body, t].filter(Boolean).join(' '); }
    }
    return out;
  }

  // Column widths follow the longest text in each column; row heights are estimated from them.
  function tableLayout(t) {
    const n = Math.max(t.head.length, ...t.rows.map((r) => r.length));
    const len = Array.from({ length: n }, (_, i) => Math.max(4, ...[t.head, ...t.rows].map((r) => Math.min(48, plainText(r[i] || []).length))));
    const wts = len.map((x) => Math.pow(x, 0.75));
    const sum = wts.reduce((a, x) => a + x, 0);
    const colW = wts.map((x) => (CW * x) / sum);
    const fs = n >= 6 ? 12 : n >= 4 ? 14 : 16;
    const rowHeight = (r) => Math.max(...Array.from({ length: n }, (_, i) => Math.ceil((plainText(r[i] || []).length * fs * 0.52) / Math.max(10, (colW[i] - 0.12) * 72)) || 1)) * fs * 1.2 / 72 + 0.14;
    return { n, colW, fs, headH: rowHeight(t.head), rowH: t.rows.map(rowHeight) };
  }

  function planSection(title, blocks, ids, layout) {
    blocks = hoistImages(blocks);
    if (layout) {
      const src = cardSource(blocks);
      // ### cards hold text only: when a subsection carries an image or a table, keep the default layout.
      const rich = !!src && !src.fromList && blocks.slice(src.k).some((b) => b.type === 'image' || b.type === 'table');
      const items = src && !rich ? cardItems(blocks, src) : [];
      if (rich) warn(`slide "${title}": layout ${layout} cannot put an image or table inside a card; using the default layout`);
      else if (items.length < 2) warn(`slide "${title}": layout ${layout} needs a list or ### subsections with 2+ items; using the default layout`);
      else {
        const { k } = src;
        const before = blocks.slice(0, k);
        const leadText = plainText(before.filter((b) => b.type === 'para').flatMap((b) => [...b.runs, { text: ' ' }]));
        const leadFits = before.every((b) => b.type === 'para') && leadText.length <= 240;
        // Text that does not fit above the grid gets its own slide first; nothing is dropped.
        if (before.length && !leadFits) { planSection(title, before, ids, undefined); ids = []; }
        const per = layout === 'cards' ? 6 : 5;
        const after = blocks[k].type === 'list' ? blocks.slice(k + 1) : [];
        const footText = flatten(after).map((x) => plainText(x.runs)).join(' ');
        const footFits = after.length && items.length <= per && after.every((b) => b.type === 'para' || b.type === 'note') && footText.length <= 240;
        for (let i = 0; i < items.length; i += per) {
          add({ kind: layout, title: i ? `${title} (${C.L.cont})` : title, lead: !i && leadFits ? leadText : '', foot: footFits ? footText : '', items: items.slice(i, i + per), start: i }, i ? [] : ids);
        }
        if (after.length && !footFits) planSection(`${title} (${C.L.cont})`, after, [], undefined);
        return;
      }
    }
    // Default: text, with tables and images on slides of their own, in document order.
    let buf = [];
    let first = true;
    const used = new Set();
    const take = () => { const x = first ? ids : []; first = false; return x; };
    const flushText = () => { if (buf.length) textSlides(title, flatten(buf), take()); buf = []; };
    blocks.forEach((b, i) => {
      if (b.type === 'table') {
        const lead = buf.length && buf.every((x) => x.type === 'para') && plainText(buf.flatMap((x) => x.runs)).length < 260 ? buf : null;
        if (!lead) flushText(); else buf = [];
        // Long tables are split here (not by pptxgenjs autoPage) so slide numbers for links stay right.
        const L = tableLayout(b);
        const leadRuns = lead ? lead.flatMap((x, k) => (k ? [{ text: ' ' }, ...x.runs] : x.runs)) : null;
        let chunk = [], used = L.headH + (leadRuns ? 0.8 : 0), n = 0;
        const flushRows = () => {
          add({ kind: 'table', title: n ? `${title} (${C.L.cont})` : title, lead: n ? null : leadRuns, table: b, rows: chunk, layout: L }, n ? [] : take());
          n++; chunk = []; used = L.headH;
        };
        b.rows.forEach((r, k) => {
          if (chunk.length && used + L.rowH[k] > BODY_H * 0.97) flushRows();
          chunk.push(r); used += L.rowH[k];
        });
        if (chunk.length || !n) flushRows();
      } else if (b.type === 'image') {
        // Short text right after an image goes beside it.
        const after = [];
        for (let j = i + 1; j < blocks.length && blocks[j].type !== 'image' && blocks[j].type !== 'table' && !(blocks[j].type === 'heading'); j++) after.push(blocks[j]);
        const lead = buf.length && buf.every((x) => x.type === 'para') && plainText(buf.flatMap((x) => x.runs)).length < 260 ? buf : null;
        if (!lead) flushText(); else buf = [];
        const items = flatten(after);
        const fits = items.reduce((a, it) => a + itemHeight(it, CW * 0.38), 0) < BODY_H * 72 * 0.9;
        add({ kind: 'image', title, image: b, items: fits ? items : [], lead: lead ? lead.flatMap((x, k) => (k ? [{ text: ' ' }, ...x.runs] : x.runs)) : null }, take());
        if (fits) after.forEach((x) => used.add(x));
      } else if (!used.has(b)) buf.push(b);
    });
    flushText();
  }

  add({ kind: 'title' });
  const multi = parts.length > 1;
  for (const p of parts) {
    const secs = sections(p);
    const intro = secs[0].blocks;
    if (multi) {
      const firstPara = intro.find((b) => b.type === 'para');
      add({ kind: 'divider', part: p, text: firstPara ? plainText(firstPara.runs) : '' }, [p.id]);
      const rest = intro.filter((b) => b !== firstPara);
      if (rest.length) planSection(p.title, rest, [], undefined);
    } else if (intro.length) planSection(p.title, intro, [p.id], undefined);
    for (const s of secs.slice(1)) planSection(s.heading.text, s.blocks, [s.heading.id], s.heading.layout);
    if (!multi && !idSlide.has(p.id)) idSlide.set(p.id, 2);
  }

  // ---------- render ----------
  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_WIDE';
  pptx.author = C.org || 'md-office-docs';
  pptx.company = C.org || '';
  pptx.title = C.title || C.htmlTitle;
  pptx.theme = { headFontFace: FONT, bodyFontFace: FONT };
  const footer = (C.runningHead || '').slice(0, 120);
  pptx.defineSlideMaster({
    title: 'MD_CONTENT',
    background: { color: h.paper },
    objects: [
      { text: { text: footer, options: { x: X, y: H - 0.48, w: 8, h: 0.3, fontFace: FONT, fontSize: 10, color: h.muted } } },
      { text: { text: C.classification.short, options: { x: W - X - 4.6, y: H - 0.48, w: 4, h: 0.3, fontFace: FONT, fontSize: 10, color: h.muted, align: 'right' } } },
    ],
    slideNumber: { x: W - X - 0.5, y: H - 0.48, w: 0.5, h: 0.3, fontFace: FONT, fontSize: 10, color: h.muted, align: 'right' },
  });

  const runOpts = (r, base = {}) => {
    const o = { ...base };
    if (r.b) o.bold = true;
    if (r.i) o.italic = true;
    if (r.s) o.strike = 'sngStrike';
    if (r.code) o.fontFace = MONO;
    if (r.mark) Object.assign(o, MARK[r.mark]);
    if (r.sev) Object.assign(o, { bold: true, highlight: SEV[r.sev] });
    if (r.href) o.hyperlink = { url: r.href };
    else if (r.anchor && idSlide.has(r.anchor)) o.hyperlink = { slide: idSlide.get(r.anchor) };
    return o;
  };
  const toText = (runs, base) => {
    const out = [];
    for (const r of runs) {
      if (r.br) out.push({ text: '', options: { ...base, breakLine: true } });
      else if (r.text) out.push({ text: r.text, options: runOpts(r, base) });
    }
    if (!out.length) out.push({ text: ' ', options: { ...base } });
    return out;
  };
  // pptxgenjs starts a new paragraph at every run that carries paragraph options (bullet,
  // indent, spacing), so those go on the first run of each paragraph only.
  const paragraphs = (items, pt = BODY_PT) => {
    const out = [];
    for (const it of items) {
      const size = it.kind === 'code' ? Math.round(pt * 0.72) : pt;
      const run = { fontFace: it.kind === 'code' ? MONO : FONT, fontSize: size, color: it.note || it.kind === 'code' ? h.ink2 : h.ink };
      if (it.note) run.italic = true;
      if (it.kind === 'h') Object.assign(run, { bold: true, color: h.primary });
      const para = { paraSpaceAfter: it.kind === 'code' ? 0 : Math.round(pt * 0.4), indentLevel: it.level || 0 };
      if (it.kind === 'h') para.paraSpaceBefore = Math.round(pt * 0.35);
      if (it.kind === 'bul') para.bullet = { indent: Math.round(pt * 1.1) };
      if (it.kind === 'num') para.bullet = { type: 'number', numberStartAt: it.num, indent: Math.round(pt * 1.4) };
      const t = toText(it.runs, run);
      t[0].options = { ...t[0].options, ...para };
      t[t.length - 1].options = { ...t[t.length - 1].options, breakLine: true };
      out.push(...t);
    }
    return out;
  };
  // Largest body size (up to 24 pt) at which a slide's text still fits its box.
  const bestPt = (items, widthIn, heightIn) => {
    for (const pt of [24, 22, 20]) {
      const used = items.reduce((a, it) => a + lineCount(it, it.kind === 'code' ? pt * 0.72 : pt, widthIn) * (it.kind === 'code' ? pt * 0.72 : pt) * 1.22 + pt * 0.4, 0);
      if (used <= heightIn * 72 * 0.9) return pt;
    }
    return BODY_PT;
  };
  const notesOf = (spec) => {
    if (spec.kind === 'text' || spec.kind === 'image') return [spec.lead ? plainText(spec.lead) : '', ...(spec.items || []).map((it) => plainText(it.runs))].filter(Boolean).join('\n');
    if (spec.kind === 'table') return [spec.lead ? plainText(spec.lead) : '', ...[spec.table.head, ...spec.rows].map((r) => r.map((c) => plainText(c)).join(' | '))].filter(Boolean).join('\n');
    if (spec.kind === 'cards' || spec.kind === 'steps') return [spec.lead, ...spec.items.map((x, i) => `${spec.kind === 'steps' ? `${spec.start + i + 1}. ` : ''}${[x.title, x.body].filter(Boolean).join(': ')}`), spec.foot].filter(Boolean).join('\n');
    if (spec.kind === 'divider') return [spec.part.title, spec.text].filter(Boolean).join('\n');
    return [C.title, C.subtitle].filter(Boolean).join('\n');
  };
  const titleBox = (s, title) => {
    s.addText(title, { x: X, y: 0.42, w: CW, h: 0.8, fontFace: FONT, fontSize: 28, bold: true, color: h.primary, valign: 'bottom', fit: 'shrink', margin: 0 });
    s.addShape('rect', { x: X, y: 1.28, w: 0.9, h: 0.06, fill: { color: h.accent }, line: { color: h.accent, width: 0 } });
  };

  for (const spec of plan) {
    if (spec.kind === 'title') {
      const s = pptx.addSlide();
      s.background = { color: h.paper };
      s.addShape('rect', { x: 0, y: 0, w: 0.32, h: H, fill: { color: h.primary }, line: { color: h.primary, width: 0 } });
      if (C.tokens.logo) {
        const f = fit(C.tokens.logo, 2.4, 0.8);
        s.addImage({ data: `${C.tokens.logo.mime};base64,${C.tokens.logo.data.toString('base64')}`, x: W - X - f.width, y: 0.6, w: f.width, h: f.height, altText: C.org || 'logo' });
      }
      if (C.org) s.addText(C.org.toUpperCase(), { x: 1.1, y: 1.9, w: 10, h: 0.4, fontFace: FONT, fontSize: 14, bold: true, color: h.accentInk, charSpacing: 3, margin: 0 });
      s.addText(C.title || parts[0].title, { x: 1.1, y: 2.4, w: 11, h: 1.6, fontFace: FONT, fontSize: 44, bold: true, color: h.primary, valign: 'top', fit: 'shrink', margin: 0 });
      if (C.subtitle) s.addText(toText(inlineRuns(C.subtitle), { fontFace: FONT, fontSize: 22, color: h.ink2 }), { x: 1.1, y: 4.1, w: 10.5, h: 1.1, valign: 'top', margin: 0 });
      const meta = [C.status, C.generated].filter(Boolean).join('  ·  ');
      s.addText(meta, { x: 1.1, y: 6.2, w: 8, h: 0.4, fontFace: FONT, fontSize: 13, color: h.muted, margin: 0 });
      s.addNotes(notesOf(spec));
      continue;
    }
    if (spec.kind === 'divider') {
      const s = pptx.addSlide();
      s.background = { color: h.primary };
      if (spec.part.ref) s.addText(spec.part.ref, { x: 1.1, y: 1.6, w: 3, h: 1.3, fontFace: FONT, fontSize: 72, bold: true, color: h.accent, margin: 0 });
      s.addText(spec.part.title, { x: 1.1, y: 3.0, w: 11, h: 1.2, fontFace: FONT, fontSize: 40, bold: true, color: h.paper, valign: 'top', fit: 'shrink', margin: 0 });
      if (spec.text) s.addText(spec.text.length > 320 ? spec.text.slice(0, 317) + '…' : spec.text, { x: 1.1, y: 4.35, w: 10.5, h: 1.8, fontFace: FONT, fontSize: 18, color: h.paper, valign: 'top', margin: 0, transparency: 10 });
      s.addNotes(notesOf(spec));
      continue;
    }
    const s = pptx.addSlide({ masterName: 'MD_CONTENT' });
    titleBox(s, spec.title);
    if (spec.kind === 'text') {
      s.addText(paragraphs(spec.items, bestPt(spec.items, CW, BODY_H)), { x: X, y: BODY_Y, w: CW, h: BODY_H, valign: 'top', margin: [2, 4, 2, 0], fit: 'shrink' });
    } else if (spec.kind === 'table') {
      let y = BODY_Y;
      if (spec.lead) { s.addText(toText(spec.lead, { fontFace: FONT, fontSize: 15, color: h.ink2 }), { x: X, y, w: CW, h: 0.7, valign: 'top', margin: 0, fit: 'shrink' }); y += 0.8; }
      const t = spec.table;
      const { n, colW, fs } = spec.layout;
      const border = { type: 'solid', pt: 0.75, color: h.grid };
      const cell = (runs, i, head) => ({ text: toText(runs || [], { fontFace: FONT, fontSize: fs, color: h.ink, ...(head ? { bold: true } : {}) }),
        options: { align: t.align[i] || 'left', valign: 'top', border, ...(head ? { fill: { color: h.headFill } } : {}) } });
      s.addTable([
        Array.from({ length: n }, (_, i) => cell(t.head[i], i, true)),
        ...spec.rows.map((r) => Array.from({ length: n }, (_, i) => cell(r[i], i, false))),
      ], { x: X, y, w: CW, colW, fontFace: FONT, fontSize: fs, margin: 0.06 });
    } else if (spec.kind === 'image') {
      const img = spec.image.img;
      const side = spec.items.length > 0;
      let top = BODY_Y;
      if (spec.lead) { s.addText(toText(spec.lead, { fontFace: FONT, fontSize: 16, color: h.ink2 }), { x: X, y: top, w: CW, h: 0.7, valign: 'top', margin: 0, fit: 'shrink' }); top += 0.8; }
      const boxW = side ? CW * 0.58 : CW, boxH = BODY_Y + BODY_H - top - (spec.image.caption ? 0.45 : 0);
      const f = fit(img, Math.min(boxW, img.width / 96 * 1.5), boxH);
      const x = side ? X : X + (CW - f.width) / 2;
      s.addImage({ data: `${img.mime};base64,${img.data.toString('base64')}`, x, y: top, w: f.width, h: f.height, altText: spec.image.alt || spec.image.caption || '' });
      if (spec.image.caption) s.addText(spec.image.caption, { x, y: top + f.height + 0.08, w: Math.max(f.width, 3), h: 0.35, fontFace: FONT, fontSize: 12, italic: true, color: h.muted, margin: 0 });
      if (side) s.addText(paragraphs(spec.items, bestPt(spec.items, CW - boxW - 0.35, BODY_Y + BODY_H - top)), { x: X + boxW + 0.35, y: top, w: CW - boxW - 0.35, h: BODY_Y + BODY_H - top, valign: 'top', margin: 0, fit: 'shrink' });
    } else if (spec.kind === 'cards' || spec.kind === 'steps') {
      let y = BODY_Y;
      if (spec.lead) { s.addText(spec.lead, { x: X, y, w: CW, h: 0.65, fontFace: FONT, fontSize: 17, color: h.ink2, valign: 'top', margin: 0, fit: 'shrink' }); y += 0.8; }
      const bottom = BODY_Y + BODY_H - (spec.foot ? 0.8 : 0);
      const n = spec.items.length;
      const est = (text, pt, wIn) => (text ? Math.ceil((text.length * pt * 0.5) / (wIn * 72)) * pt * 1.25 : 0) / 72;
      let used = y;
      if (spec.kind === 'cards') {
        const cols = n <= 3 ? n : n === 4 ? 2 : 3, rows = Math.ceil(n / cols), gap = 0.3;
        const cw = (CW - gap * (cols - 1)) / cols;
        const tPt = rows > 1 ? 18 : 22, bPt = rows > 1 ? 15 : 18;
        // Cards are as tall as their text needs, up to the space left on the slide.
        const need = Math.max(...spec.items.map((it) => est(it.title, tPt, cw - 0.5) + est(it.body, bPt, cw - 0.5))) + 0.7;
        const ch = Math.min((bottom - y - gap * (rows - 1)) / rows, Math.max(1.5, need));
        spec.items.forEach((it, i) => {
          const cx = X + (i % cols) * (cw + gap), cy = y + Math.floor(i / cols) * (ch + gap);
          s.addShape('rect', { x: cx, y: cy, w: cw, h: ch, fill: { color: h.noteBg }, line: { color: h.noteLine, width: 1 } });
          s.addShape('rect', { x: cx, y: cy, w: cw, h: 0.07, fill: { color: h.accent }, line: { color: h.accent, width: 0 } });
          const text = [];
          if (it.title) text.push({ text: it.title, options: { fontFace: FONT, fontSize: tPt, bold: true, color: h.primary, breakLine: true, paraSpaceAfter: 8 } });
          if (it.body) text.push({ text: it.body, options: { fontFace: FONT, fontSize: bPt, color: h.ink2 } });
          s.addText(text, { x: cx + 0.25, y: cy + 0.28, w: cw - 0.5, h: ch - 0.45, valign: 'top', margin: 0, fit: 'shrink' });
        });
        used = y + rows * ch + (rows - 1) * gap;
      } else {
        const gap = 0.35, d = 0.7;
        const cw = (CW - gap * (n - 1)) / n;
        const tPt = n <= 3 ? 20 : n === 4 ? 18 : 16, bPt = n <= 3 ? 17 : n === 4 ? 15 : 14;
        s.addShape('line', { x: X + cw / 2, y: y + d / 2, w: (n - 1) * (cw + gap), h: 0, line: { color: h.rule, width: 2 } });
        let tallest = 0;
        spec.items.forEach((it, i) => {
          const cx = X + i * (cw + gap);
          s.addShape('ellipse', { x: cx + cw / 2 - d / 2, y, w: d, h: d, fill: { color: h.accent }, line: { color: h.paper, width: 3 } });
          s.addText(String(spec.start + i + 1), { x: cx + cw / 2 - d / 2, y, w: d, h: d, fontFace: FONT, fontSize: 20, bold: true, color: h.paper, align: 'center', valign: 'middle', margin: 0 });
          const text = [];
          if (it.title) text.push({ text: it.title, options: { fontFace: FONT, fontSize: tPt, bold: true, color: h.primary, breakLine: true, paraSpaceAfter: 6, align: 'center' } });
          if (it.body) text.push({ text: it.body, options: { fontFace: FONT, fontSize: bPt, color: h.ink, align: 'center' } });
          const th = Math.min(bottom - (y + d + 0.3), est(it.title, tPt, cw) + est(it.body, bPt, cw) + 0.3);
          tallest = Math.max(tallest, th);
          s.addText(text, { x: cx, y: y + d + 0.3, w: cw, h: th, valign: 'top', margin: 0, fit: 'shrink' });
        });
        used = y + d + 0.3 + tallest;
      }
      if (spec.foot) s.addText(spec.foot, { x: X, y: Math.min(used + 0.35, BODY_Y + BODY_H - 0.7), w: CW, h: 0.7, fontFace: FONT, fontSize: 16, italic: true, color: h.ink2, valign: 'top', margin: 0, fit: 'shrink' });
    }
    s.addNotes(notesOf(spec));
  }
  // pptxgenjs writes an <a:pPr> before every run of a multi-run paragraph; only the first is
  // valid there (PowerPoint may offer to repair the file, other apps drop the bullet). Keep the first.
  const JSZip = (await load('jszip')).default;
  const zip = await JSZip.loadAsync(await pptx.write({ outputType: 'nodebuffer' }));
  for (const name of Object.keys(zip.files).filter((n) => /^ppt\/(slides|notesSlides|slideMasters|slideLayouts)\/[^/]+\.xml$/.test(n))) {
    const xml = await zip.file(name).async('string');
    zip.file(name, xml.replace(/(<\/a:r>|<a:br\/>)<a:pPr\b(?:[^>]*\/>|[^>]*>.*?<\/a:pPr>)/g, '$1'));
  }
  writeFileSync(outFile, await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));
}
