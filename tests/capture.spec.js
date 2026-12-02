// End-to-end capture tests: load Lumina unpacked, capture a test page, and
// check the screenshot that opens in the viewer.

const { test, expect, readScreenshot } = require('./fixtures');

const RED = [255, 0, 0];
const GREEN = [0, 200, 0];
const MAGENTA = [255, 0, 255];
const BLUE = [0, 0, 255];
const ORANGE = [255, 165, 0];

// Solid fills should come through exactly; allow a little slack for colour
// management anyway.
function expectColor(actual, expected, label) {
  const off = actual.some((v, i) => Math.abs(v - expected[i]) > 3);
  expect(off, `${label}: expected rgb(${expected}) but got rgb(${actual})`).toBe(false);
}

test.describe('long page (window scroll)', () => {
  test('captures the whole page, including content that loads on scroll', async ({ context, server, capture }) => {
    const page = await context.newPage();
    await page.goto(`${server}/long-page.html`);
    await page.evaluate(() => window.scrollTo(0, 1234));
    expect(await page.evaluate(() => document.body.dataset.lazyLoaded)).toBeUndefined();

    const viewer = await capture(page);

    // Lumina scrolled to the end, so the lazy block is now in the page.
    expect(await page.evaluate(() => document.body.dataset.lazyLoaded)).toBe('true');
    const { pageWidth, pageHeight, dpr } = await page.evaluate(() => ({
      pageWidth: document.documentElement.scrollWidth,
      pageHeight: document.documentElement.scrollHeight,
      dpr: window.devicePixelRatio
    }));
    expect(pageHeight).toBe(200 + 38 * 200 + 400 + 1 + 100); // top + bands + lazy + sentinel + bottom

    const h = pageHeight * dpr;
    const shot = await readScreenshot(viewer, [
      [10, 10],              // top band
      [10, h - 10],          // bottom band, i.e. the very end of the page
      [10, (pageHeight - 100 - 1 - 200) * dpr] // middle of the lazy block
    ]);

    expect(shot.width).toBe(pageWidth * dpr);
    expect(shot.height).toBe(h);
    expect(shot.height).toBeGreaterThan(800 * dpr * 5); // far more than one screen
    expectColor(shot.colors[0], RED, 'top of page');
    expectColor(shot.colors[1], GREEN, 'bottom of page');
    expectColor(shot.colors[2], MAGENTA, 'lazy-loaded block');
    expect(shot.notice).toBe('');

    // The page is put back where the user left it.
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(1234);
  });
});

for (const variant of ['notion', 'generic']) {
  test.describe(`inner-scroll page like Notion (${variant} class names)`, () => {
    test('captures the full inner scroller, not just the visible window', async ({ context, server, capture }) => {
      const page = await context.newPage();
      await page.goto(`${server}/inner-scroll.html?variant=${variant}`);
      // The window itself cannot scroll; only the inner scroller can.
      const before = await page.evaluate(() => ({
        windowScrollable: document.documentElement.scrollHeight > window.innerHeight,
        viewportHeight: window.innerHeight
      }));
      expect(before.windowScrollable).toBe(false);
      await page.evaluate(() => { document.querySelector('.scroller').scrollTop = 300; });

      const viewer = await capture(page);

      // Lumina scrolled the inner scroller far enough to load every batch.
      expect(await page.evaluate(() => document.body.dataset.allLoaded)).toBe('true');
      const contentHeight = 40 * 150;
      const topbar = 45;
      const dpr = await page.evaluate(() => window.devicePixelRatio);
      const h = (topbar + contentHeight) * dpr;

      const shot = await readScreenshot(viewer, [
        [100, h - 10],                    // sidebar, at the bottom of the capture
        [600, 10],                        // top bar
        [600, (topbar + 10) * dpr],       // first block
        [600, h - 10]                     // last block, the end of the document
      ]);

      expect(shot.height).toBe(h);
      expect(shot.height).toBeGreaterThan(before.viewportHeight * dpr * 5);
      expect(shot.width).toBe(1280 * dpr);
      expectColor(shot.colors[0], BLUE, 'sidebar');
      expectColor(shot.colors[1], ORANGE, 'top bar');
      expectColor(shot.colors[2], RED, 'first block');
      expectColor(shot.colors[3], GREEN, 'last block');
      expect(shot.notice).toBe('');

      // The inner scroller is put back where the user left it.
      await expect.poll(() => page.evaluate(() => document.querySelector('.scroller').scrollTop)).toBe(300);
    });
  });
}
