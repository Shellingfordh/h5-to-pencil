# h5-to-pencil

[中文说明](README.zh-CN.md)

Open a web page and write a native [Pencil](https://pen.dev) `.pen` file. Each screen is editable frames and text, rebuilt from the visible boxes, computed styles, and small icon images. The tool does not paste a full-page screenshot onto the canvas.

You do not need to log in to the Pencil CLI. Open the `.pen` file in the Pencil app.

## Run

Node.js 22 or newer.

```bash
git clone https://github.com/Shellingfordh/h5-to-pencil.git
cd h5-to-pencil
chmod +x run.sh
./run.sh --url https://example.com
```

`./run.sh` installs dependencies and Chromium on the first run.

```bash
./run.sh --url https://example.com --root "#app" --viewport 390x844 --limit 8
./run.sh --url https://example.com --actions ./actions.json --append
```

Or, after `npm install` and `npx playwright install chromium`:

```bash
npm start -- --url https://example.com
```

## Output

| Path | What it is |
| --- | --- |
| `artifacts/pencil/site.pen` | Pencil document |
| `artifacts/pencil/state-index.json` | Screen names, sizes, and layer counts |
| `artifacts/pencil/assets/` | Icon images referenced by the `.pen` file. Keep this folder next to the file. |

## How far it clicks

From the loaded page it follows visible buttons, tabs, and same-site links, up to `--max-depth` (default 3) and `--limit` screens (default 30). Controls whose label looks destructive are skipped: delete, pay, submit, send, upload, logout, and the same ideas in Chinese.

Optional `actions.json` runs your own page script between the first load and the crawl. See `actions.example.json`. That file stays on your machine; do not commit private steps.

Clicks are not turned into Pencil prototype links. The index lists the screens so you can connect them in Pencil.

## Options

```text
--url         Page to open. Required.
--out         Output .pen. Default: artifacts/pencil/site.pen
--root        CSS selector to capture. Default: body
--viewport    WidthxHeight. Default: 1280x800
--limit N     Max screens. 0 means no limit. Default: 30
--max-depth N Click depth. Default: 3
--actions     JSON file of { "code", "label" } steps
--append      Keep screens already in --out
```

## License

GPL-3.0-only
