// Markdown → a small document model that the DOCX, PDF and PPTX writers share.
// Raw HTML in the Markdown is never rendered (markdown-it html:false), so it shows as text.
import { readFileSync } from 'node:fs';
import { dirname, resolve, basename } from 'node:path';
import { readImage } from './images.mjs';

export const LAYOUTS = ['cards', 'steps'];
const HINT_RE = /^ {0,3}<!--\s*layout:\s*([a-z-]+)\s*-->\s*$/;

export function slug(s) {
  return String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
}

// Slide layout hints: a line `<!-- layout: cards -->` under a `##` heading. The line is
// blanked (not removed, so line numbers still match the parser) and stored by the line of
// the `##` above it. Lines inside fenced code are left alone.
export function extractHints(src, warn, where) {
  const lines = src.split(/\r?\n/);
  const hints = new Map();
  let fence = null, h2Line = -1;
  lines.forEach((line, n) => {
    const f = line.match(/^ {0,3}(`{3,}|~{3,})/);
    if (fence) {
      if (f && f[1][0] === fence[0] && f[1].length >= fence.length && /^ {0,3}[`~]+\s*$/.test(line)) fence = null;
      return;
    }
    if (f) { fence = f[1]; return; }
    if (/^ {0,3}##(\s|$)/.test(line)) h2Line = n;
    const m = line.match(HINT_RE);
    if (!m) return;
    lines[n] = '';
    if (!LAYOUTS.includes(m[1])) warn(`${where}:${n + 1}: unknown layout "${m[1]}" ignored (use ${LAYOUTS.join(' | ')})`);
    else if (h2Line < 0) warn(`${where}:${n + 1}: layout hint before the first ## heading ignored`);
    else hints.set(h2Line, m[1]);
  });
  return { text: lines.join('\n'), hints };
}

const safeDecode = (s) => { try { return decodeURIComponent(s); } catch { return s; } };
const findClose = (tokens, i) => {
  const close = tokens[i].type.replace(/_open$/, '_close');
  for (let j = i + 1; j < tokens.length; j++) if (tokens[j].type === close && tokens[j].level === tokens[i].level) return j;
  return tokens.length - 1;
};
export const plainText = (runs) => runs.map((r) => (r.br ? ' ' : r.text || '')).join('').replace(/\s+/g, ' ').trim();

export function parseDocument(C, md, warn) {
  const partFiles = C.parts.map((p) => basename(p.file));
  const used = new Set();
  // Pass 1: parse each part and give every heading a bookmark-safe id (Word: letters, digits, _; ≤ 40 chars).
  const parsed = C.parts.map((p, pi) => {
    const { text, hints } = extractHints(readFileSync(p.file, 'utf8'), warn, basename(p.file));
    const tokens = md.parse(text, {});
    const ids = new Map();
    const partId = `p${pi + 1}`;
    let n = 0, firstH1 = true;
    tokens.forEach((t, i) => {
      if (t.type !== 'heading_open') return;
      const txt = tokens[i + 1].children.filter((c) => c.type === 'text' || c.type === 'code_inline').map((c) => c.content).join('');
      let id = t.tag === 'h1' && firstH1 ? partId : `${partId}_h${++n}`;
      if (t.tag === 'h1') firstH1 = false;
      while (used.has(id)) id += 'x';
      used.add(id);
      if (!ids.has(slug(txt))) ids.set(slug(txt), id);
      t.meta = { id };
    });
    return { tokens, ids, hints, partId, dir: dirname(p.file) };
  });

  // ---------- inline ----------
  function inline(children, pi) {
    const runs = [];
    const st = { b: 0, i: 0, s: 0, link: [] };
    const push = (r) => {
      const l = st.link[st.link.length - 1];
      runs.push({ ...r, b: st.b > 0 || undefined, i: st.i > 0 || undefined, s: st.s > 0 || undefined, ...(l || {}) });
    };
    for (const c of children || []) {
      switch (c.type) {
        case 'text': if (c.content) push({ text: c.content }); break;
        case 'code_inline': push({ text: c.content, code: true }); break;
        case 'softbreak': push({ text: ' ' }); break;
        case 'hardbreak': runs.push({ br: true }); break;
        case 'strong_open': st.b++; break; case 'strong_close': st.b--; break;
        case 'em_open': st.i++; break; case 'em_close': st.i--; break;
        case 's_open': st.s++; break; case 's_close': st.s--; break;
        case 'link_open': st.link.push(resolveLink(c.attrGet('href') || '', pi)); break;
        case 'link_close': st.link.pop(); break;
        case 'image': runs.push({ image: c }); break;
        default: if (c.content) push({ text: c.content });
      }
    }
    return marks(runs);
  }

  // Only http(s) and mailto links stay links. Relative links to another part (or a heading in it)
  // become internal jumps; any other relative path has no meaning outside the source folder.
  function resolveLink(href, pi) {
    if (/^(https?:|mailto:)/i.test(href)) return { href };
    if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith('//')) return null;
    const [file, hash] = href.split('#');
    const target = file ? partFiles.indexOf(basename(safeDecode(file))) : pi;
    if (target < 0) return null;
    const t = parsed[target];
    return { anchor: (hash && t.ids.get(slug(safeDecode(hash)))) || t.partId };
  }

  // Highlight rules and severity words become run-level marks.
  function marks(runs) {
    let out = runs;
    for (const h of C.highlights) {
      const next = [];
      for (const r of out) {
        if (!r.text || r.code || r.mark) { next.push(r); continue; }
        let last = 0;
        h.re.lastIndex = 0;
        for (const m of r.text.matchAll(h.re)) {
          if (!m[0]) continue;
          if (m.index > last) next.push({ ...r, text: r.text.slice(last, m.index) });
          next.push({ ...r, text: m[0], mark: h.style });
          last = m.index + m[0].length;
        }
        if (last < r.text.length) next.push({ ...r, text: r.text.slice(last) });
      }
      out = next;
    }
    return out.map((r) => (r.b && !r.mark && C.severity[r.text] ? { ...r, sev: C.severity[r.text] } : r));
  }

  function image(tok, pi) {
    const src = tok.attrGet('src') || '';
    const alt = tok.content || (tok.children || []).map((c) => c.content).join('');
    const caption = tok.attrGet('title') || alt;
    if (/^[a-z][a-z0-9+.-]*:/i.test(src) || src.startsWith('//')) {
      warn(`${basename(C.parts[pi].file)}: skipped remote image ${src.slice(0, 80)} (only local .png / .jpg files are embedded)`);
      return null;
    }
    const file = resolve(parsed[pi].dir, safeDecode(src.split(/[?#]/)[0]));
    return { type: 'image', img: readImage(file, basename(C.parts[pi].file)), alt, caption };
  }

  // ---------- blocks ----------
  function blocks(tokens, from, to, pi) {
    const out = [];
    let i = from;
    while (i < to) {
      const t = tokens[i];
      if (t.type === 'heading_open') {
        const runs = inline(tokens[i + 1].children, pi).filter((r) => !r.image);
        out.push({ type: 'heading', level: Math.min(+t.tag[1], 4), runs, text: plainText(runs), id: t.meta?.id,
          layout: t.tag === 'h2' && t.map ? parsed[pi].hints.get(t.map[0]) : undefined });
        i += 3;
      } else if (t.type === 'paragraph_open') {
        let runs = [];
        for (const r of inline(tokens[i + 1].children, pi)) {
          if (!r.image) { runs.push(r); continue; }
          if (plainText(runs)) out.push({ type: 'para', runs });
          runs = [];
          const im = image(r.image, pi);
          if (im) out.push(im);
        }
        if (plainText(runs)) out.push({ type: 'para', runs });
        i += 3;
      } else if (t.type === 'bullet_list_open' || t.type === 'ordered_list_open') {
        const end = findClose(tokens, i);
        const items = [];
        for (let j = i + 1; j < end; j++) {
          if (tokens[j].type !== 'list_item_open') continue;
          const ie = findClose(tokens, j);
          items.push({ blocks: blocks(tokens, j + 1, ie, pi) });
          j = ie;
        }
        out.push({ type: 'list', ordered: t.type === 'ordered_list_open', start: +(t.attrGet('start') || 1), items });
        i = end + 1;
      } else if (t.type === 'blockquote_open') {
        const end = findClose(tokens, i);
        out.push({ type: 'note', blocks: blocks(tokens, i + 1, end, pi) });
        i = end + 1;
      } else if (t.type === 'table_open') {
        const end = findClose(tokens, i);
        const head = [], rows = [], align = [];
        let row = null, inHead = false;
        for (let j = i + 1; j < end; j++) {
          const x = tokens[j];
          if (x.type === 'thead_open') inHead = true;
          else if (x.type === 'thead_close') inHead = false;
          else if (x.type === 'tr_open') row = [];
          else if (x.type === 'tr_close') { (inHead ? head : rows).push(row); row = null; }
          else if (x.type === 'th_open' || x.type === 'td_open') {
            if (inHead) align.push(((x.attrGet('style') || '').match(/text-align:(\w+)/) || [])[1] || 'left');
            row.push(inline(tokens[j + 1].children, pi).filter((r) => !r.image));
            j += 2;
          }
        }
        out.push({ type: 'table', head: head[0] || [], rows, align });
        i = end + 1;
      } else if (t.type === 'fence' || t.type === 'code_block') {
        out.push({ type: 'code', text: t.content.replace(/\n$/, ''), lang: (t.info || '').trim().split(/\s+/)[0] });
        i++;
      } else if (t.type === 'hr') { out.push({ type: 'hr' }); i++; }
      else i++;
    }
    return out;
  }

  // Pass 2: build each part. The first # is the part title; the rest of the headings keep their level.
  const parts = C.parts.map((p, pi) => {
    const { tokens, partId } = parsed[pi];
    const all = blocks(tokens, 0, tokens.length, pi);
    const h1 = all.findIndex((b) => b.type === 'heading' && b.level === 1);
    const title = h1 >= 0 ? all[h1].text : String(p.name || basename(p.file).replace(/\.\w+$/, ''));
    if (h1 >= 0) all.splice(h1, 1);
    return { id: partId, ref: C.parts.length > 1 ? String(p.ref || String.fromCharCode(65 + pi)) : '', title, blocks: all };
  });
  // Short inline Markdown from doc.json (classification note, control values), with the same marks.
  const inlineRuns = (s) => inline(md.parseInline(String(s), {})[0]?.children || [], 0).filter((r) => !r.image);
  return { parts, inlineRuns };
}

// Split a part into slides-sized sections: the intro before the first ##, then one per ##.
export function sections(part) {
  const out = [{ heading: null, blocks: [] }];
  for (const b of part.blocks) {
    if (b.type === 'heading' && b.level <= 2) out.push({ heading: b, blocks: [] });
    else out[out.length - 1].blocks.push(b);
  }
  return out;
}
