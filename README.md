# kouyutong-h5-to-pencil

[中文说明](README.zh-CN.md)

Capture the live [Kouyutong](https://kouyutong.shellingfordhams.workers.dev/) H5 and write a native Pencil `.pen` file. Each screen is editable frames and text, rebuilt from the visible DOM, computed styles, and icon screenshots. It is not a full-page screenshot pasted onto the canvas.

Pencil CLI login is not required to generate the file. Open the result in the Pencil desktop app.

## Run it

Requirements: Node.js 22+, macOS or Linux, network access to the H5.

```bash
git clone https://github.com/Shellingfordh/kouyutong-h5-to-pencil.git
cd kouyutong-h5-to-pencil
chmod +x run.sh
./run.sh --help
```

Full site (logged-out flows, logged-in flows, and the admin console). This takes several minutes.

```bash
./run.sh
```

Main tabs only: home, study, photo, friends, profile, memory, plans, bills, chat, settings, history, interpretation.

```bash
./run.sh --primary
```

Smoke test, four screens:

```bash
./run.sh --limit 4 --out artifacts/pencil/smoke.pen
```

Add another pass under the screens already in the file:

```bash
./run.sh --primary --append
```

The same commands work through npm after `npm install` and `npx playwright install chromium`:

```bash
npm run full
npm run primary
```

## Output

| Path | What it is |
| --- | --- |
| `artifacts/pencil/kouyutong-full-site.pen` | Pencil document. Open this in Pencil. |
| `artifacts/pencil/state-index.json` | Screen names, sizes, and layer counts |
| `artifacts/pencil/assets/` | Icon PNGs referenced by the `.pen` file. Keep this folder next to the `.pen` file. |

Default page: `https://kouyutong.shellingfordhams.workers.dev/`. Override with `--url`.

Logged-in screens use the public demo account built into the H5 (`acctTestQuick`, phone `123`). The script does not send messages, pay, delete, upload, or open the camera or microphone.

## What is included

- Phone frame at the design size 406×862
- Primary tabs and the secondary states the page exposes through safe navigation handlers
- Admin console pages opened with `?admin=1` after the demo admin login
- One extra “bottom of the scroll” screen when a phone page actually scrolls

Web clicks are not turned into Pencil prototype links. `state-index.json` records which screen was captured so links can be added later in Pencil.

## Options

```text
--url <href>     Page to open
--out <file.pen> Output file (default artifacts/pencil/kouyutong-full-site.pen)
--limit <n>      Stop after n screens (0 = no limit)
--primary        Named primary pages only
--append         Append to an existing --out file
PEN_ONLY=<label> With --primary, capture one Chinese screen label
```

## License

MIT
