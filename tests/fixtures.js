// Playwright fixtures that load Lumina as an unpacked extension.
//
// Extensions only run in a persistent Chromium context, and only in Chromium's
// full build (channel "chromium"), which also supports them headless.

const path = require('path');
const http = require('http');
const fs = require('fs');
const { test: base, expect, chromium } = require('@playwright/test');

// The folder with manifest.json. Set LUMINA_EXTENSION_DIR=dist/unpacked to
// test the store build from `npm run build` instead of the source checkout.
const EXTENSION_DIR = path.resolve(__dirname, '..', process.env.LUMINA_EXTENSION_DIR || '.');
const PAGES_DIR = path.join(__dirname, 'pages');

const test = base.extend({
  // A local web server for tests/pages. Lumina treats file:// pages specially
  // (they need an extra permission), so the test pages are served over http.
  server: [async ({}, use) => {
    const server = http.createServer((req, res) => {
      const name = path.basename(new URL(req.url, 'http://x').pathname);
      const file = path.join(PAGES_DIR, name);
      if (!name.endsWith('.html') || !fs.existsSync(file)) {
        res.writeHead(404).end();
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      fs.createReadStream(file).pipe(res);
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    await use(`http://127.0.0.1:${server.address().port}`);
    await new Promise((resolve) => server.close(resolve));
  }, { scope: 'worker' }],

  context: async ({}, use) => {
    const context = await chromium.launchPersistentContext('', {
      channel: 'chromium',
      headless: !process.env.HEADED,
      // No Playwright viewport emulation: Lumina sets its own device metrics
      // through chrome.debugger, and the two would fight over the viewport.
      viewport: null,
      args: [
        `--disable-extensions-except=${EXTENSION_DIR}`,
        `--load-extension=${EXTENSION_DIR}`,
        '--window-size=1280,800'
      ]
    });
    await use(context);
    await context.close();
  },

  serviceWorker: async ({ context }, use) => {
    let [worker] = context.serviceWorkers();
    if (!worker) worker = await context.waitForEvent('serviceworker');
    await use(worker);
  },

  // capture(page) does what a click on the toolbar icon does, then returns the
  // viewer tab that Lumina opens with the result.
  capture: async ({ context, serviceWorker }, use) => {
    await use(async (page) => {
      await page.bringToFront();
      const viewerPromise = context.waitForEvent('page', {
        predicate: (p) => p.url().includes('/output.html'),
        timeout: 60_000
      });
      await serviceWorker.evaluate(async ({ url, title }) => {
        // The toolbar click hands the listener the active tab, with its URL
        // readable thanks to activeTab. Build the same tab object here.
        const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
        // captureTab is the onClicked listener defined in background.js.
        // eslint-disable-next-line no-undef
        await captureTab({ ...tab, url, title });
      }, { url: page.url(), title: await page.title() });
      const viewer = await viewerPromise;
      await viewer.waitForLoadState();
      return viewer;
    });
  }
});

// Reads the screenshot shown in the viewer: its size, the capture notice, and
// the colour at each of the given points (in screenshot pixels).
async function readScreenshot(viewer, points = []) {
  expect(viewer.url(), 'Lumina opened its error page instead of a capture').not.toContain('error=');
  const img = viewer.locator('#screenshot-preview');
  await expect.poll(() => img.evaluate((el) => el.naturalWidth), { timeout: 15_000 }).toBeGreaterThan(0);
  return img.evaluate((el, pts) => {
    const canvas = document.createElement('canvas');
    canvas.width = el.naturalWidth;
    canvas.height = el.naturalHeight;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(el, 0, 0);
    const colorAt = ([x, y]) => {
      const [r, g, b] = ctx.getImageData(Math.round(x), Math.round(y), 1, 1).data;
      return [r, g, b];
    };
    const notice = document.getElementById('capture-notice');
    return {
      width: el.naturalWidth,
      height: el.naturalHeight,
      notice: notice ? notice.textContent.trim() : '',
      colors: pts.map(colorAt)
    };
  }, points);
}

module.exports = { test, expect, readScreenshot };
