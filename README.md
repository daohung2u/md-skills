# claude-skills

Skills for [Claude Code](https://docs.claude.com/en/docs/claude-code/skills).

| Skill | What it does |
|---|---|
| [`md-document-html`](md-document-html/) | Turns Markdown into one self-contained HTML page that reads like a printed document: A4 sheets, cover, contents, outline pane, print to PDF. |

![md-document-html sample](md-document-html/images/01-desktop-schedule.png)

## Install a skill

```bash
git clone https://github.com/daohung2u/claude-skills.git
cp -R claude-skills/md-document-html ~/.claude/skills/
npm ci --prefix ~/.claude/skills/md-document-html/scripts
```

Each skill's own README has the details.

## License

[MIT](LICENSE)
