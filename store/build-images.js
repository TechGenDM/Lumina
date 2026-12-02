// Builds the Chrome Web Store images in store/images/.
//
//   node store/build-images.js
//
// 1. Loads Lumina (a temporary copy of the source) in Chromium and captures the
//    demo pages in store/src/pages with the real capture code, then draws the
//    markup and the redactions with the real editor tools.
// 2. Renders the layouts in store/src/art around those captures at the exact
//    sizes the store asks for: 5 screenshots (1280x800), the small promo tile
//    (440x280) and the marquee (1400x560).
//
// The demo pages use made-up brands (Tidewell, Quillspace, Acme Studio) and
// fake data, so no real company or person appears in the store images.

const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

let chromium;
try { ({ chromium } = require('@playwright/test')); } catch { ({ chromium } = require('playwright')); }

const ROOT = path.resolve(__dirname, '..');
const SRC = path.join(__dirname, 'src');
const CAPTURES = path.join(SRC, 'captures');
const OUT = path.join(__dirname, 'images');

// The files the extension needs, the same list build.js ships.
const EXTENSION_FILES = ['manifest.json', 'background.js', 'output.html', 'output.js', 'editor.html', 'editor.js', 'fabric.min.js', 'jspdf.umd.min.js', 'icons'];

// A throwaway copy of the extension. The only change: editor.js exposes its
// canvas and thickness setter so the script can map page positions to canvas
// positions and pick a stroke width, like moving the thickness slider.
function stageExtension() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lumina-store-'));
  for (const f of EXTENSION_FILES) fs.cpSync(path.join(ROOT, f), path.join(dir, f), { recursive: true });
  const editorPath = path.join(dir, 'editor.js');
  let js = fs.readFileSync(editorPath, 'utf8');
  js = js.replace(/(const canvas = new fabric\.Canvas\('main-canvas', \{[\s\S]*?\n {2}\}\);)/, '$1\n  window.__cv = canvas;');
  js = js.replace(/let currentThickness = (\d+);/, 'let currentThickness = $1; window.__setThick = (v) => { currentThickness = v; };');
  if (!js.includes('window.__cv') || !js.includes('window.__setThick')) throw new Error('Could not hook editor.js. Did its canvas or thickness setup change?');
  fs.writeFileSync(editorPath, js);
  return dir;
}

function servePages() {
  const server = http.createServer((req, res) => {
    const file = path.join(SRC, 'pages', path.basename(new URL(req.url, 'http://x').pathname));
    if (!file.endsWith('.html') || !fs.existsSync(file)) return res.writeHead(404).end();
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

async function makeCaptures() {
  const ext = stageExtension();
  const server = await servePages();
  const base = `http://127.0.0.1:${server.address().port}`;
  const ctx = await chromium.launchPersistentContext('', {
    channel: 'chromium', headless: true, viewport: null,
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--window-size=1280,800', '--force-device-scale-factor=2']
  });
  let [sw] = ctx.serviceWorkers();
  if (!sw) sw = await ctx.waitForEvent('serviceworker');

  // What a click on the toolbar icon does (see tests/fixtures.js).
  async function capture(page) {
    await page.bringToFront();
    const viewerPromise = ctx.waitForEvent('page', { predicate: (p) => p.url().includes('/output.html'), timeout: 60_000 });
    await sw.evaluate(async ({ url, title }) => {
      const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      // eslint-disable-next-line no-undef
      await captureTab({ ...tab, url, title });
    }, { url: page.url(), title: await page.title() });
    const viewer = await viewerPromise;
    await viewer.waitForLoadState();
    await viewer.waitForFunction(() => { const i = document.getElementById('screenshot-preview'); return i && i.complete && i.naturalWidth > 0; }, null, { timeout: 60_000 });
    await viewer.waitForTimeout(600);
    return viewer;
  }

  async function savePreview(viewer, name) {
    const b64 = await viewer.evaluate(async () => {
      const src = document.getElementById('screenshot-preview').src;
      if (src.startsWith('data:')) return src.split(',')[1];
      const bytes = new Uint8Array(await (await fetch(src)).arrayBuffer());
      let s = ''; for (const x of bytes) s += String.fromCharCode(x);
      return btoa(s);
    });
    fs.writeFileSync(path.join(CAPTURES, name), Buffer.from(b64, 'base64'));
  }

  async function openPage(file) {
    const page = await ctx.newPage();
    await page.goto(`${base}/${file}`);
    await page.waitForTimeout(400);
    return page;
  }

  // Plain captures: the full page, the visible screen, and the viewer UI.
  for (const [file, key] of [['tidewell.html', 'tidewell'], ['docs-app.html', 'docs']]) {
    const page = await openPage(file);
    await page.screenshot({ path: path.join(CAPTURES, `view-${key}.png`) });
    const viewer = await capture(page);
    await savePreview(viewer, `cap-${key}.png`);
    await viewer.screenshot({ path: path.join(CAPTURES, `viewer-${key}.png`) });
    await viewer.close(); await page.close();
  }

  // Editor scenes: draw with the real tools, then save the editor UI and the
  // edited image.
  async function editorScene(file, key, draw) {
    const page = await openPage(file);
    const v = await capture(page);
    await v.click('#edit-btn');
    await v.waitForURL(/editor\.html/);
    await v.waitForFunction(() => window.__cv && window.__cv.backgroundImage, null, { timeout: 30_000 });
    await v.waitForTimeout(600);

    const toScreen = (x, y) => v.evaluate(([x, y]) => {
      const cv = window.__cv;
      const p = fabric.util.transformPoint(new fabric.Point(x, y), cv.viewportTransform);
      const r = cv.upperCanvasEl.getBoundingClientRect();
      return [r.left + p.x, r.top + p.y];
    }, [x * 2, y * 2]); // page CSS px -> capture px (device scale factor 2)
    const h = {
      page,
      tool: (t) => v.click(`.left-sidebar .tool-btn[data-tool="${t}"]`),
      color: (hex) => v.evaluate((hx) => [...document.querySelectorAll('.color-swatch')].find((e) => e.getAttribute('style').toUpperCase().includes(hx)).click(), hex),
      thick: (n) => v.evaluate((n) => window.__setThick(n), n),
      async drag(x1, y1, x2, y2, steps = 8) {
        const a = await toScreen(x1, y1); const b = await toScreen(x2, y2);
        await v.mouse.move(a[0], a[1]); await v.mouse.down();
        await v.mouse.move(b[0], b[1], { steps }); await v.mouse.up();
        await v.waitForTimeout(250);
      },
      async click(x, y) { const a = await toScreen(x, y); await v.mouse.click(a[0], a[1]); await v.waitForTimeout(200); },
      // Bounding box of an element's text, in page coordinates
      text: (s) => page.evaluate((s) => {
        const el = [...document.querySelectorAll('*')].find((e) => e.children.length === 0 && e.textContent.trim() === s);
        const r = document.createRange(); r.selectNodeContents(el); const b = r.getBoundingClientRect();
        return [b.left + scrollX, b.top + scrollY, b.right + scrollX, b.bottom + scrollY];
      }, s),
      box: (sel) => page.evaluate((s) => { const b = document.querySelector(s).getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom]; }, sel),
      v
    };
    await draw(h);
    await v.waitForTimeout(800);
    await v.screenshot({ path: path.join(CAPTURES, `editor-${key}.png`) });
    const data = await v.evaluate(() => {
      const cv = window.__cv; const bg = cv.backgroundImage; const vt = cv.viewportTransform.slice();
      cv.discardActiveObject(); cv.setViewportTransform([1, 0, 0, 1, 0, 0]);
      const d = cv.toDataURL({ left: 0, top: 0, width: bg.width, height: bg.height, format: 'png' });
      cv.setViewportTransform(vt); return d;
    });
    fs.writeFileSync(path.join(CAPTURES, `edited-${key}.png`), Buffer.from(data.split(',')[1], 'base64'));
    await v.close(); await page.close();
  }

  await editorScene('pricing.html', 'markup', async (h) => {
    const plan = await h.box('.plan.hot');
    const typo = await h.text('Cost spliting');
    const btn = await h.text('Contact sales');
    await h.thick(6); await h.color('#FF3B30');
    await h.tool('Rectangle'); await h.drag(plan[0] - 10, plan[1] - 10, plan[2] + 10, plan[3] + 10);
    await h.tool('NumberMarker'); await h.click(plan[2] + 8, plan[1] - 8);
    await h.color('#FFCC00'); await h.thick(5); await h.tool('Highlight');
    await h.drag(typo[0] - 2, (typo[1] + typo[3]) / 2, typo[2] + 2, (typo[1] + typo[3]) / 2, 12);
    await h.color('#FF3B30'); await h.thick(6);
    await h.tool('NumberMarker'); await h.click(typo[2] + 26, (typo[1] + typo[3]) / 2);
    await h.tool('Arrow'); await h.drag(btn[2] + 150, btn[3] + 60, btn[2] + 22, (btn[1] + btn[3]) / 2 + 4);
    await h.tool('NumberMarker'); await h.click(btn[2] + 168, btn[3] + 74);
    await h.thick(3); await h.tool('Text'); await h.click(btn[2] + 60, btn[3] + 92);
    await h.v.keyboard.type('Make this stand out'); await h.v.keyboard.press('Escape');
    await h.tool('Pointer'); await h.v.mouse.click(1000, 1300);
    // Fit the page to the canvas width, as zooming in by hand would.
    await h.v.evaluate(() => {
      const cv = window.__cv, bg = cv.backgroundImage; const cw = cv.getWidth(), ch = cv.getHeight();
      const z = (cw - 48) / bg.width;
      cv.setViewportTransform([z, 0, 0, z, (cw - bg.width * z) / 2, (ch - bg.height * z) / 2]);
      document.getElementById('zoom-percentage').textContent = Math.round(z * 100) + '%';
      cv.requestRenderAll();
    });
  });

  await editorScene('account.html', 'redact', async (h) => {
    const pad = async (s, tool, color) => {
      const r = await h.text(s);
      if (color) await h.color(color);
      await h.tool(tool); await h.drag(r[0] - 6, r[1] - 5, r[2] + 6, r[3] + 5);
    };
    for (const s of ['maya.rodriguez@protonmail.com', '+1 (416) 555-0187', '212 Harbord St, Toronto, ON M5S 1H6']) await pad(s, 'Blur');
    await pad('4242 4242 4242 4242 · 08/29', 'Pixelate');
    await pad('tdw_key_9f2c41e8b7a64d03c5e1', 'Solid', '#000000');
    await pad('https://hooks.maya.dev/tidewell', 'Blur');
  });

  await ctx.close();
  server.close();
  fs.rmSync(ext, { recursive: true, force: true });
}

async function renderArt() {
  const browser = await chromium.launch();
  const jobs = [
    ['s1', 1280, 800, '1-full-page.png'],
    ['s2', 1280, 800, '2-notion.png'],
    ['s3', 1280, 800, '3-markup.png'],
    ['s4', 1280, 800, '4-hide-private-info.png'],
    ['s5', 1280, 800, '5-save-and-share.png'],
    ['tile', 440, 280, 'small-promo-tile-440x280.png'],
    ['marquee', 1400, 560, 'marquee-1400x560.png']
  ];
  for (const [name, width, height, out] of jobs) {
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
    await page.goto('file://' + path.join(SRC, 'art', `${name}.html`));
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(OUT, out) });
    await page.close();
    console.log(`  store/images/${out}`);
  }
  await browser.close();
}

(async () => {
  fs.mkdirSync(CAPTURES, { recursive: true });
  fs.mkdirSync(OUT, { recursive: true });
  if (!process.argv.includes('--art-only')) {
    console.log('Capturing demo pages with Lumina...');
    await makeCaptures();
  }
  console.log('Rendering store images:');
  await renderArt();
})().catch((e) => { console.error(e); process.exit(1); });
