# md-document-html

A Claude Code skill that turns Markdown into **one self-contained HTML page that reads like a printed document**, not a web page.

![Desktop: outline pane, A4 sheet, Word-style table with severity highlights](images/01-desktop-schedule.png)

You give it one or more `.md` files (or content still in the chat). It gives back a single `.html` file with:

- **A4 sheets on a grey desk**, each part on its own sheet, with a running header and footer.
- **A cover** with a document-control table (status, version, owner, approver, source).
- **A contents page** with dot leaders.
- **An outline pane** that tracks where you are. On phones it becomes a drawer.
- **Highlighter labels** for the words reviewers look for: severity (High / Medium / Low), "NOT FOUND", "[LEGAL REVIEW NEEDED]", `[NAME]`-style placeholders. You choose the words.
- **Word-style tables.** Wide tables get fixed column widths. On phones they scroll sideways instead of breaking the page.
- **Print / PDF** that keeps the sheets, colours and page breaks.

The page has no external scripts. It reaches the network only for the web font (if your tokens name one) and for any remote images (`![](https://…)`) your Markdown links to.

## Screenshots

All screenshots come from the fictional sample in [`examples/data-retention/`](examples/data-retention/).

| Cover and document control | Contents with dot leaders |
|---|---|
| ![Cover sheet](images/02-cover.png) | ![Contents page](images/03-contents.png) |

| Headings, lists, code block, placeholder | Print to PDF (A4) |
|---|---|
| ![Procedures part](images/04-procedures.png) | ![Three PDF pages side by side](images/07-print-pdf.png) |

| Phone (390 px) | Outline drawer on a phone |
|---|---|
| ![Mobile page](images/05-mobile-page.png) | ![Mobile outline drawer](images/06-mobile-outline.png) |

## Install

Requires Node.js 20 or later (tested with Node 22).

### Let Claude Code install it

Paste this into Claude Code:

```text
Install the md-document-html skill from https://github.com/daohung2u/md-skills for me:
1. Clone the repository with --depth 1 into a temporary folder.
2. Copy its md-document-html folder to ~/.claude/skills/md-document-html. If that folder already exists, ask me before replacing it.
3. Run: npm ci --prefix ~/.claude/skills/md-document-html/scripts
4. Run the skill's tests: npm test --prefix ~/.claude/skills/md-document-html/scripts
5. Tell me the test result.
Do not run any other script from the repository, and delete the temporary clone when done.
```

### Or install it by hand

1. Get the folder and copy it into your skills folder:

   ```bash
   git clone --depth 1 https://github.com/daohung2u/md-skills.git
   cp -R md-skills/md-document-html ~/.claude/skills/
   ```

   For one project only, copy it to `<project>/.claude/skills/md-document-html/` instead.
2. Install the one dependency ([markdown-it](https://github.com/markdown-it/markdown-it)). The builder only loads it from the skill's own folder, never from the project you are documenting:

   ```bash
   npm ci --prefix ~/.claude/skills/md-document-html/scripts
   ```

Claude Code picks the skill up in new sessions.

## Use

Ask Claude in plain words, for example:

- "Turn the md files in `docs/policy/` into one document I can print."
- "Make `runbook.md` easier to read as a document."
- "Write up this audit as a document page."

Claude asks for anything it needs: **design tokens** first (colours and font), then title, cover and labels. It writes a `doc.json` next to your Markdown and builds the page.

You can also build it yourself:

```bash
node ~/.claude/skills/md-document-html/scripts/build-document.cjs path/to/doc.json
```

Edit the Markdown, run the same command, and the page is rebuilt.

### Design tokens

The builder will not run without a token file. That is on purpose: the page should look like your organisation, not like a default theme.

- Have a design system? Ask Claude to derive the tokens from it.
- No design system? Start from [`references/tokens.example.json`](references/tokens.example.json), a neutral palette that passes 4.5:1 contrast.
- The sample uses [`examples/data-retention/tokens.json`](examples/data-retention/tokens.json): deep green, copper accent, IBM Plex Sans.

All keys are listed in [`references/config.md`](references/config.md).

### Minimal `doc.json`

```json
{
  "lang": "en",
  "title": "Retention rules",
  "cover": false,
  "tokens": "tokens.json",
  "parts": [{ "file": "retention.md" }],
  "output": "retention.html"
}
```

The full example with cover, control table, highlights, severity labels and wide-table widths is in [`examples/data-retention/doc.json`](examples/data-retention/doc.json). Every field is described in [`references/config.md`](references/config.md).

### Try the sample

```bash
node ~/.claude/skills/md-document-html/scripts/build-document.cjs ~/.claude/skills/md-document-html/examples/data-retention/doc.json
```

Then open `examples/data-retention/data-retention.html`. The PDF printed from it is `data-retention.pdf` in the same folder.

### Same Markdown, office files too

The sister skill [`md-office-docs`](../md-office-docs/) reads the same `doc.json` and `tokens.json` and builds DOCX, PDF and PPTX. Its slide-layout hints (`<!-- layout: cards -->` on its own line under a `##`) are removed from this page, so one Markdown source serves both.

## Safety

- Raw HTML in Markdown is escaped, not rendered.
- `javascript:` links are not turned into links.
- Token colours, font names and table widths are checked before they go into CSS. A bad value stops the build with a clear message.
- The builder reads only `.md` / `.markdown` parts, a `.json` token file and the PNG, JPEG, GIF or WebP images the Markdown names (their contents are checked, not just the extension). It writes only `.html` / `.htm`, and an `output` set in `doc.json` must stay inside that file's folder, so a `doc.json` from someone else cannot pull a key file into the page or overwrite files elsewhere. Error messages never quote a file's contents.
- Local images are embedded in the page, so it stays one file you can move or send.
- `markdown-it` is loaded only from the skill's own `scripts/node_modules`, so building a document never runs code from the repository you are documenting.
- The page loads no scripts from other sites.

The page is still a copy of your Markdown, and a Markdown file can name any local image the build can read. Review Markdown you did not write before building it. If the content is sensitive, keep the HTML wherever you keep the source, and avoid remote images: they load (and can be logged) every time someone opens the page.

## Limits

- The output is HTML (and PDF through the browser's print dialog). For `.docx`, `.pptx` or a PDF with printed page numbers in the contents, use [`md-office-docs`](../md-office-docs/) on the same files.
- Labels for the page chrome (Outline, Contents, Part, Print) exist in English (`"lang": "en"`) and Vietnamese (`"lang": "vi"`).
- Page numbers in the contents are part letters, not printed page numbers, because the browser decides page breaks.

## Tests

```bash
npm test --prefix ~/.claude/skills/md-document-html/scripts
```

The tests run the real builder on throwaway folders in the system temp folder: the sample page still matches a fresh build, links, escaping, highlights, embedded images, and every input the builder must refuse. Scenario tests build the kinds of documents people actually make (a runbook with screenshots in its steps, a two-part handbook, an audit report with a cover, plain handover notes) and check that every word and picture reaches the page and every in-page link lands. On Windows, `npm test` needs Node 21 or later (the test file pattern is expanded by Node, not by the shell).

## Folder

```
md-document-html/
├── SKILL.md                  instructions Claude follows
├── README.md                 this file
├── scripts/
│   ├── build-document.cjs    the builder
│   ├── test/                 node:test suite
│   ├── package.json          markdown-it dependency
│   └── package-lock.json     pinned versions for npm ci
├── references/
│   ├── config.md             doc.json and token reference
│   └── tokens.example.json   neutral starter palette
├── examples/data-retention/  fictional sample: md, doc.json, tokens, HTML, PDF
└── images/                   screenshots for this README
```

## License

[MIT](../LICENSE)
