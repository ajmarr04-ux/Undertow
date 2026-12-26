import { mkdir, readFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { expect, test, type Browser, type Page } from '@playwright/test';
import type { Game } from '../../src/game';
import { serveBuild } from '../../tests/subfolder';
import { playGame, playPrototype, type Play } from './play';

// Pictures of the game and of the prototype at the same moments, and the two side by side in
// shots/compare. Views and seas are added here as they are built.

const root = new URL('../../', import.meta.url);
const prototype = pathToFileURL(fileURLToPath(new URL('prototype/undertow3d.html', root))).href;

// Spec 12 sizes.
const sizes = [
  { width: 390, height: 760 },
  { width: 1280, height: 800 },
];

/** A swell on its way to the coast, and one on its way back to the deep. */
const moments: Readonly<Record<string, Play>> = {
  start: { swings: 0, into: 0 },
  swell: { swings: 30, into: 0.5 },
  undertow: { swings: 31, into: 0.5 },
};

/**
 * The layers of the first sea, spec 3.3. The cove is the one that spec 3.1 asks for: 10 rows ahead of
 * a coast that stands just before the second layer, so its face shows the next colour.
 */
const layers: Readonly<Record<string, { metres: number; view: string; play: Play }>> = {
  cove: {
    metres: 76, view: 'facing',
    play: { swings: 5, into: 0.5, cove: { from: 100, to: 140, rows: 10 } },
  },
  'cove-corner': {
    metres: 76, view: 'corner',
    play: { swings: 5, into: 0.5, cove: { from: 100, to: 140, rows: 10 } },
  },
  flint: { metres: 100, view: 'facing', play: { swings: 41, into: 0.5, health: 0.5 } },
  clay: { metres: 200, view: 'facing', play: { swings: 31, into: 0.5, health: 0.28 } },
  ironstone: {
    metres: 300, view: 'facing',
    play: { swings: 10, into: 0.5, health: 0.14, slab: { columns: 60, after: 22 } },
  },
};

/** Spec 3.2, taken at the moment `swell`. The pictures of moments use the view of a new game. */
const views = ['along', 'corner', 'facing'];

/** A line of help fades for 0.6 s after it is done, which is longer where drawing is slow. */
async function takePicture(page: Page): Promise<Buffer> {
  await page.waitForTimeout(3000);
  return page.screenshot();
}

async function takeGame(page: Page, url: string, play: Play, metres = 0): Promise<Buffer> {
  await page.goto(`${url}?debug=paused&seed=0&metres=${metres}${play.swings > 0 ? '&resonance=2' : ''}`);
  await expect(page.locator('#app')).toHaveAttribute('data-ready', 'true');
  await page.evaluate(() => document.fonts.ready);
  await playGame(page, play);
  return takePicture(page);
}

async function takePrototype(page: Page, play: Play): Promise<Buffer> {
  // The same letters, without asking Google for them.
  const font = await readFile(new URL('src/ui/fonts/pixelify-sans.woff2', root), 'base64');
  await page.route('https://fonts.googleapis.com/**', (route) =>
    route.fulfill({
      contentType: 'text/css',
      body:
        "@font-face{font-family:'Pixelify Sans';font-weight:400 700;" +
        `src:url(data:font/woff2;base64,${font}) format('woff2')}`,
    }),
  );
  await page.addInitScript(() => {
    (window as unknown as { UNDERTOW_TEST: boolean }).UNDERTOW_TEST = true;
    let seed = 1;
    Math.random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  });
  await page.goto(prototype);
  await page.evaluate(() => document.fonts.ready);
  await playPrototype(page, play);
  return takePicture(page);
}

/** The prototype on the left, the game on the right. */
async function sideBySide(browser: Browser, left: Buffer, right: Buffer, path: string) {
  const page = await browser.newPage();
  const image = (picture: Buffer, name: string) =>
    `<figure><figcaption>${name}</figcaption>` +
    `<img src="data:image/png;base64,${picture.toString('base64')}"></figure>`;
  await page.setContent(
    '<style>body{margin:0;display:inline-flex;gap:8px;background:#000;color:#fff;' +
      'font:16px sans-serif}figure{margin:0}figcaption{padding:4px 8px}img{display:block}</style>' +
      image(left, 'Prototype') +
      image(right, 'Game'),
  );
  await page.locator('body').screenshot({ path });
  await page.close();
}

test.describe.configure({ timeout: 5 * 60_000 });

for (const viewport of sizes) {
  for (const [moment, play] of Object.entries(moments)) {
    const name = `${moment}-${viewport.width}x${viewport.height}.png`;
    test(name, async ({ browser }) => {
      const server = await serveBuild();
      try {
        await mkdir(new URL('shots/compare/', root), { recursive: true });
        const ours = await browser.newPage({ viewport });
        const theirs = await browser.newPage({ viewport });
        const [game, reference] = await Promise.all([
          takeGame(ours, server.url, play),
          takePrototype(theirs, play),
        ]);
        await sideBySide(browser, reference, game, `shots/compare/${name}`);
        await ours.screenshot({ path: `shots/${name}` });
      } finally {
        server.close();
      }
    });
  }
  // The shop open on the moon, over a player's game with something bought, and the cliff pointed out.
  for (const lit of [false, true]) {
    const name = `shop${lit ? '-pulse' : ''}-${viewport.width}x${viewport.height}.png`;
    test(name, async ({ page }) => {
      const server = await serveBuild();
      try {
        await page.setViewportSize(viewport);
        await takeGame(page, server.url, moments.swell!);
        await page.evaluate(() => {
          const game = (window as unknown as { undertow: Game }).undertow;
          game.state.sand = 1700;
          game.state.gold = 14;
          game['refresh']();
        });
        await page.locator(`#systems [data-system="${lit ? 'cliff' : 'moon'}"]`).click();
        await page.locator('#shop li:not([hidden]) .buy').first().click();
        await page.evaluate((lit) => {
          const game = (window as unknown as { undertow: Game }).undertow;
          // Long enough for the purchase, and for the glow of the news to pass.
          game.step({ held: false, moveX: 0, moveZ: 0 });
          if (lit) {
            game['pulse'].start('cliff');
            for (let t = 0; t < 18; t++) game['pulse'].step();
          }
          game.draw();
        }, lit);
        await takePicture(page);
        await page.screenshot({ path: `shots/${name}` });
      } finally {
        server.close();
      }
    });
  }
  for (const view of views) {
    const name = `view-${view}-${viewport.width}x${viewport.height}.png`;
    test(name, async ({ page }) => {
      const server = await serveBuild();
      try {
        await page.setViewportSize(viewport);
        // As a player who chose this view last time.
        await page.addInitScript((view) => localStorage.setItem('undertow.view', view), view);
        await takeGame(page, server.url, moments.swell!);
        expect(
          await page.evaluate(
            () => (window as unknown as { undertow: Game }).undertow.camera.view,
          ),
        ).toBe(view);
        await page.screenshot({ path: `shots/${name}` });
      } finally {
        server.close();
      }
    });
  }
  // Crabs at work, most of them on the sea floor. Then pointed out, close to the first beat's peak.
  for (const [view, lit] of [...views.map((view) => [view, false] as const), ['corner', true] as const]) {
    const name = `crabs-${view}${lit ? '-pulse' : ''}-${viewport.width}x${viewport.height}.png`;
    test(name, async ({ page }) => {
      const server = await serveBuild();
      try {
        await page.setViewportSize(viewport);
        await page.addInitScript((view) => localStorage.setItem('undertow.view', view), view);
        await takeGame(page, server.url, moments.start!);
        await page.evaluate((lit) => {
          const game = (window as unknown as { undertow: Game }).undertow;
          game.state.upgrades['crab.count'] = 14;
          for (let t = 0; t < 1000; t++) {
            const row = t % 140 < 70 ? 45 : 11;
            game.step({ held: true, moveX: 0, moveZ: row - game.state.moon.targetZ });
          }
          if (lit) {
            game['pulse'].start('crabs');
            for (let t = 0; t < 18; t++) game['pulse'].step();
          }
          game.draw();
        }, lit);
        await takePicture(page);
        await page.screenshot({ path: `shots/${name}` });
      } finally {
        server.close();
      }
    });
  }
  for (const [layer, { metres, view, play }] of Object.entries(layers)) {
    const name = `layer-${layer}-${viewport.width}x${viewport.height}.png`;
    test(name, async ({ page }) => {
      const server = await serveBuild();
      try {
        await page.setViewportSize(viewport);
        await page.addInitScript((view) => localStorage.setItem('undertow.view', view), view);
        await takeGame(page, server.url, play, metres);
        await page.screenshot({ path: `shots/${name}` });
      } finally {
        server.close();
      }
    });
  }
}
