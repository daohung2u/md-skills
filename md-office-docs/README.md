# md-office-docs

A Claude Code skill that builds **Word (.docx), PDF and PowerPoint (.pptx) files from Markdown**, all three from the same source and in your own colours and font.

![Six slides from the sample deck: title, card layout, table, chart, numbered steps, part divider](images/01-slides.png)

You give it one or more `.md` files (or content still in the chat). It gives back:

- **DOCX** with real Word heading styles, a contents field, bookmarks and internal links between parts, numbered and bulleted lists, tables with a repeating header row, images, a cover with a document-control table, and a header and footer with page numbers.
- **PDF** printed by headless Chrome: cover, contents with real page numbers, PDF bookmarks, running header and footer with «Page n of N».
- **PPTX** with native, editable slides: a title slide, a divider per part, one slide per `##` section, tables and images on their own slides, optional **card** and **step** layouts, and speaker notes holding each slide's full text. Long sections continue on the next slide instead of being cut; only a long part introduction is shortened on its divider slide, and its notes keep the full text.

It reads the same `doc.json` and `tokens.json` as [`md-document-html`](../md-document-html/), so one folder of Markdown can become a web page and three office files.

## Screenshots

All screenshots come from the fictional sample in [`examples/data-retention/`](examples/data-retention/).

**PDF:** cover with document control, contents with page numbers, a table with severity and «not found» marks, a chart and a procedure.

![Four PDF pages](images/02-pdf-pages.png)

**DOCX** (rendered here by ONLYOFFICE; Word also fills in the page numbers in the contents):

![Three DOCX pages](images/03-docx-pages.png)

**PPTX:** the whole 17-slide deck.

![All slides of the sample deck](images/04-all-slides.png)

## Install

Requires Node.js 20.6 or later. PDF output also needs Chrome, Chromium or Edge installed; nothing is downloaded. DOCX and PPTX work without a browser.

### Let Claude Code install it

Paste this into Claude Code:

```text
Install the md-office-docs skill from https://github.com/daohung2u/md-skills for me:
1. Clone the repository with --depth 1 into a temporary folder.
2. Copy its md-office-docs folder to ~/.claude/skills/md-office-docs. If that folder already exists, ask me before replacing it.
3. Run: npm ci --prefix ~/.claude/skills/md-office-docs/scripts
4. Run the skill's tests: npm test --prefix ~/.claude/skills/md-office-docs/scripts
5. Tell me the test result and whether a Chrome-type browser was found (PDF tests are skipped without one).
Do not run any other script from the repository, and delete the temporary clone when done.
```

### Or install it by hand

```bash
git clone --depth 1 https://github.com/daohung2u/md-skills.git
cp -R md-skills/md-office-docs ~/.claude/skills/
npm ci --prefix ~/.claude/skills/md-office-docs/scripts
```

For one project only, copy it to `<project>/.claude/skills/md-office-docs/` instead. A symlinked folder works too.

If Chrome is not in its usual place, set `CHROME_PATH` to the browser's executable.

Claude Code picks the skill up in new sessions.

## Use

Ask Claude in plain words, for example:

- "Turn the md files in `docs/policy/` into a Word document and a PDF."
- "Make slides from `handover.md` for Monday's meeting."
- "I need this runbook as DOCX, PDF and PPTX."

Claude asks for anything it needs: **design tokens** first (colours and font), then the formats, cover and labels. It writes a `doc.json` next to your Markdown and builds the files into `dist/`.

You can also build them yourself:

```bash
node ~/.claude/skills/md-office-docs/scripts/build.mjs path/to/doc.json
node ~/.claude/skills/md-office-docs/scripts/build.mjs path/to/doc.json --formats pptx --out-dir ~/Desktop
node ~/.claude/skills/md-office-docs/scripts/check.mjs path/to/dist/document.pdf
```

`check.mjs` lists pages with little text, the usual sign of a page break in the wrong place.

### Slide layouts

Each `##` section becomes a slide. To show a short list as cards or a procedure as numbered steps, put a hint on its own line under the heading:

```markdown
## Principles

<!-- layout: cards -->

- **Keep less.** If nobody can name the reason a record is kept, it should not be kept.
- **Delete on schedule.** Deletion runs automatically wherever the system allows it.
- **Prove it.** Each deletion run leaves a record.
```

`cards` makes a grid (up to 6 per slide), `steps` a numbered row (up to 5 per slide). Word and PDF ignore the hint, and `md-document-html` removes it from its page. Details are in [`references/config.md`](references/config.md#slide-layout-hints).

### Design tokens

The builder will not run without a token file, so the files look like your organisation rather than a default theme. Office formats need plain colours: hex (`#1f3d33`) or `rgb()`. The sample's [`tokens.json`](examples/data-retention/tokens.json) is deep green, copper accent, IBM Plex Sans. An optional `brand.logo` (PNG or JPG) goes on the cover and the title slide.

### Minimal `doc.json`

```json
{
  "lang": "en",
  "title": "Retention rules",
  "tokens": "tokens.json",
  "parts": [{ "file": "retention.md" }],
  "office": { "formats": ["docx", "pdf"] }
}
```

Every field is described in [`references/config.md`](references/config.md).

### Try the sample

```bash
node ~/.claude/skills/md-office-docs/scripts/build.mjs ~/.claude/skills/md-office-docs/examples/data-retention/doc.json
```

The files land in `examples/data-retention/dist/`.

## Safety

- Raw HTML in Markdown is shown as text, never rendered.
- Only `http`, `https` and `mailto` links stay links; any other scheme becomes plain text.
- Images must be local `.png` or `.jpg` files, and their contents must really be PNG or JPEG. Remote images are skipped, never fetched.
- DOCX and PPTX builds never use the network. The PDF build runs Chrome with JavaScript off and lets the page load nothing but itself, inline images and, only if your tokens name one, a Google font.
- Token colours, font names and the font request are checked before use; a bad value stops the build with a message naming the field.
- Parts must be `.md` / `.markdown`. Output goes to `office.outDir`, which must stay inside the `doc.json` folder, under a plain `office.name`. So a `doc.json` from someone else cannot pull a key file into the output or write outside its folder.
- Packages load only from the skill's own `scripts/node_modules`, so building never runs code from the repository you are documenting.

A Markdown file can still name any local image the build can read, and the output is a copy of your content. Review Markdown you did not write before building it, and keep the output wherever you keep the source when the content is sensitive.

## Limits

- Labels (Contents, Part, Page … of) exist in English (`"lang": "en"`) and Vietnamese (`"lang": "vi"`).
- Word fills in the contents and its page numbers when the file is opened (it may ask to update fields). LibreOffice, ONLYOFFICE and Google Docs show the contents without page numbers.
- Fonts are not embedded in DOCX or PPTX. Readers without your font see a substitute.
- Images are PNG and JPEG only; convert SVG or WebP first.
- It builds new files. It does not edit an existing `.docx` or `.pptx`, or fill a template.

## Tests

```bash
npm test --prefix ~/.claude/skills/md-office-docs/scripts
```

153 tests cover config validation, the Markdown model, each format's output and the command line. Scenario tests build the kinds of documents people actually make (a runbook with screenshots in its steps, an onboarding deck with cards and a long table, an audit report with a cover and severity labels, plain handover notes) in every format and check that every word and picture arrives and every internal link lands. PDF tests are skipped when no browser is found. The tests write only to the system temp folder and stay offline. On Windows, `npm test` needs Node 21 or later (the test file pattern is expanded by Node, not by the shell).

## Folder

```
md-office-docs/
├── SKILL.md                  instructions Claude follows
├── README.md                 this file
├── scripts/
│   ├── build.mjs             the builder
│   ├── check.mjs             PDF layout check
│   ├── lib/                  config, Markdown model, DOCX / PDF / PPTX writers
│   ├── test/                 node:test suites
│   ├── package.json          dependencies
│   └── package-lock.json     pinned versions for npm ci
├── references/config.md      doc.json, token and slide-hint reference
├── examples/data-retention/  fictional sample: md, image, doc.json, tokens
└── images/                   screenshots for this README
```

## License

[MIT](../LICENSE)
