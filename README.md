# 📸 Lumina

**Website:** https://techgendm.github.io/Lumina/ · **Install:** [Chrome Web Store](https://chromewebstore.google.com/detail/lumina/neehgkodbckehgnalbnamgaabcaaglae)

A Chrome extension (Manifest V3) that captures full-page screenshots, from the top of the page to the bottom, and lets you annotate and export them. It scrolls the page first so lazy-loaded content is included, then opens the result in a clean viewer with a built-in editor.

## ✨ Features

- **Full-page capture**: captures the whole scrolling page in one image, without stitching seams.
- **Lazy-load support**: scrolls through the page first so lazy-loaded images and dynamic content are included.
- **Built-in editor**: crop, draw rectangles, ellipses, arrows and lines, write text, add numbered markers, highlight, and hide sensitive areas with blur, pixelate or solid redaction. Undo and redo are supported.
- **Exports**: save as PNG, export to PDF, or copy to the clipboard.
- **Light and dark mode**.
- **Private by design**: capturing, editing and exporting all happen on your device. No accounts, analytics or trackers. The only time anything is sent over the internet is when you choose to send an issue report (see [Privacy](#-privacy)).

### Limits to know about

- Chrome cannot capture more than 16,384 pixels in one image. Very long pages are captured at standard (1x) resolution so they fit, and pages longer than 16,384 px are cut off at that point. Lumina tells you when either happens.
- Chrome's own pages (`chrome://`, the New Tab page, the Chrome Web Store) and the built-in PDF viewer cannot be captured. Local `file://` pages need "Allow access to file URLs" turned on for Lumina in `chrome://extensions`.
- While a capture is running, Chrome shows a "Lumina started debugging this browser" bar. That is expected: the debugger API is what makes full-page capture possible. It disappears when the capture finishes.

---

## 🚀 Installation (from source)

Works in Google Chrome and other Chromium browsers (Edge, Brave).

1. **Download**: clone or download this repository.
2. **Open the Extensions page**: go to `chrome://extensions/`.
3. **Enable Developer mode**: use the toggle in the top right corner.
4. **Load the extension**: click **Load unpacked** and select the `Lumina` folder (the one that contains `manifest.json`).
5. **Pin it (recommended)**: click the puzzle-piece icon in the toolbar, find **Lumina** and click the pin.

---

## 🛠️ How to Use

1. Open the web page you want to capture.
2. Click the **Lumina** icon in the toolbar.
3. Wait a moment. The page scrolls by itself to load all content.
4. A new tab opens with the capture. From its toolbar you can:
   - 🌓 toggle dark mode
   - 📋 copy to the clipboard
   - ✏️ open the editor
   - 📄 export as PDF
   - 🖼️ save as PNG
5. Use the zoom controls at the bottom to inspect the capture.

The capture lives only in that tab. If you reload or close the tab without saving, capture the page again.

### Editor shortcuts

| Key | Tool | Key | Tool |
| --- | --- | --- | --- |
| `V` | Pointer | `P` | Pen |
| `R` | Rectangle | `H` | Highlighter |
| `C` | Ellipse | `T` | Text |
| `A` | Arrow | `N` | Number marker |
| `L` | Line | `B` | Blur |

`Cmd/Ctrl+Z` undo · `Cmd/Ctrl+Shift+Z` redo · `Cmd/Ctrl+D` duplicate · `Delete` remove · hold `Space` and drag to pan · `Ctrl` + scroll (or pinch) to zoom.

---

## 🔒 Privacy

See [PRIVACY_POLICY.md](PRIVACY_POLICY.md). In short:

- Screenshots never leave your device.
- The optional **Report an Issue** form sends your message, your email address (only if you enter one), your browser version and the time to the developer through the [EmailJS](https://www.emailjs.com/) service, and only when you click **Send report**.

---

## 👨‍💻 Development

Requires Node.js (only for the helper scripts; the extension itself has no build step).

```bash
npm run dev     # auto-reloads the unpacked extension whenever you save a file
npm run build   # creates dist/Lumina_v<version>.zip for the Chrome Web Store
```

- `npm run dev` starts `watch.js`. The extension connects to it through `dev-reloader.js`, which is loaded only from a source checkout.
- `npm run build` copies just the runtime files into `dist/unpacked`, removes the dev-reloader hook from `background.js`, checks the result (manifest, referenced files, no remote code, no dev leftovers) and zips it. Dev files (`watch.js`, `build.js`, `dev-reloader.js`, `package.json`, docs) are never included.
- To release a new version, change `"version"` in `manifest.json` and run `npm run build` again.

### Website

The landing page lives in [`docs/`](docs/) and is served by GitHub Pages (Settings → Pages → Deploy from a branch → `main` / `/docs`). It is plain HTML with GSAP bundled in `docs/vendor/`, so there is no build step: edit `docs/index.html`, merge, and the site updates. `docs/` is not part of the extension ZIP.

### Chrome Web Store listing

Everything for the store page lives in [`store/`](store/). It is not part of the extension ZIP.

| File | Where it goes in the developer dashboard |
| --- | --- |
| `manifest.json` → `name`, `description` | Store name and summary (they come from the ZIP, so changing them needs a new version) |
| [`store/description.txt`](store/description.txt) | Store listing → Description |
| `store/images/1-full-page.png` … `5-save-and-share.png` | Store listing → Screenshots (1280×800, upload in this order) |
| `store/images/small-promo-tile-440x280.png` | Store listing → Small promo tile |
| `store/images/marquee-1400x560.png` | Store listing → Marquee promo tile (needed to be featured on the store home page) |

The screenshots are real: `store/build-images.js` loads Lumina in Chromium, captures the demo pages in `store/src/pages` (made-up brands and fake data), draws the markup and redactions with the real editor tools, and renders the layouts in `store/src/art` around them. To rebuild the images after a UI change:

```bash
npm run store:images                     # capture + render (needs Playwright's Chromium, and internet for Google Fonts)
node store/build-images.js --art-only   # only re-render the layouts from the last captures
```

The layouts follow the landing page style (light grey, red markup boxes, yellow highlights). Keep headlines short: the store shows screenshots at 640×400, so text must still read at half size.

### Tests

End-to-end capture tests use [Playwright](https://playwright.dev/). They load Lumina as an unpacked extension in Chromium, capture a test page, and check the screenshot that opens in the viewer: its size, and the colour of known spots at the top, the bottom and in lazy-loaded content.

```bash
npm install
npx playwright install chromium   # first time only
npm test                          # tests the source checkout
npm run test:build                # builds, then tests dist/unpacked (the store build)
```

- `tests/pages/long-page.html` is a long page that scrolls the window and adds a block only once the end of the page is in view.
- `tests/pages/inner-scroll.html` is an app-style page like Notion: the window does not scroll, a sidebar and top bar stay fixed, and the document lives in an inner scroller that loads more blocks as you scroll. It runs twice, once with Notion's class names and once with neutral ones, so both Lumina's known-selector path and its generic scroller detection are covered.
- A test cannot click the toolbar icon, so it calls `captureTab()` in the service worker, the same function the icon click runs.
- Set `HEADED=1` to watch the browser.

### Tech stack

- **Manifest V3** service worker.
- **Chrome Debugger API** (`Page.captureScreenshot`) for full-page rendering.
- **[Fabric.js](http://fabricjs.com/) 5.3.0** (MIT) for the editor canvas, bundled locally.
- **[jsPDF](https://github.com/parallax/jsPDF) 2.5.1** (MIT) for PDF export, bundled locally. One change was made to the bundled file: the URL of an optional CDN script (`pdfobject`, used by a feature Lumina never calls) was replaced with an empty string, so the package contains no reference to remotely hosted code.
- Plain HTML/CSS/JS, no framework.

## License

Lumina is released under the [MIT License](LICENSE).
