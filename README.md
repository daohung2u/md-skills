# md-skills

[Claude Code](https://code.claude.com/docs/en/skills) skills that turn Markdown into documents.

| Skill | What it does |
|---|---|
| [`md-document-html`](md-document-html/) | Turns Markdown into one self-contained HTML page that reads like a printed document: A4 sheets, cover, contents, outline pane, print to PDF. |
| [`md-office-docs`](md-office-docs/) | Builds Word (.docx), PDF and PowerPoint (.pptx) files from the same Markdown, with your colours and font: heading styles, contents with page numbers, native editable slides with card and step layouts. |

Both read the same `doc.json` and `tokens.json`, so one folder of Markdown can become a web page and three office files.

![md-document-html sample](md-document-html/images/01-desktop-schedule.png)

![md-office-docs sample slides](md-office-docs/images/01-slides.png)

## Install a skill

Paste this into Claude Code, with the skill name you want (`md-document-html` or `md-office-docs`):

```text
Install the <skill-name> skill from https://github.com/daohung2u/md-skills for me:
1. Clone the repository with --depth 1 into a temporary folder.
2. Copy its <skill-name> folder to ~/.claude/skills/<skill-name>. If that folder already exists, ask me before replacing it.
3. Run: npm ci --prefix ~/.claude/skills/<skill-name>/scripts
4. Run the skill's tests: npm test --prefix ~/.claude/skills/<skill-name>/scripts
5. Tell me the test result.
Do not run any other script from the repository, and delete the temporary clone when done.
```

Or by hand (copy only the skills you want):

```bash
git clone --depth 1 https://github.com/daohung2u/md-skills.git
cp -R md-skills/md-document-html md-skills/md-office-docs ~/.claude/skills/
npm ci --prefix ~/.claude/skills/md-document-html/scripts
npm ci --prefix ~/.claude/skills/md-office-docs/scripts
```

Requirements: Node.js 20 or later for `md-document-html`, 20.6 or later for `md-office-docs`. `md-office-docs` also needs Chrome, Chromium or Edge for PDF output; DOCX and PPTX work without a browser.

Claude Code picks the skills up in new sessions. Each skill's own README has the details.

## License

[MIT](LICENSE)
