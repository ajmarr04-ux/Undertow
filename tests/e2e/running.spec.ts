import { expect, test } from '@playwright/test';
import { difference, moonNow, playSteps, withGame } from './open';

// Only there to end a test that hangs. CI draws in software, at a frame or so a second.
test.describe.configure({ timeout: 20 * 60_000 });
test.use({ viewport: { width: 640, height: 400 } });

declare global {
  interface Window {
    loseContext?: WEBGL_lose_context;
  }
}

test('the picture comes back after a lost WebGL context', async ({ page }) => {
  // Nothing fades or shakes, so that two pictures of the same moment are the same.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await withGame(page, 'debug=paused&resonance=2', async () => {
    // Some play first, so that every texture holds more than a new coast does.
    await page.evaluate(() => {
      const game = window.undertow!;
      for (let t = 0; t < 900; t++) {
        const row = Math.floor(t / 75) % 2 === 0 ? 45 : 11;
        game.step({ held: true, moveX: 0, moveZ: row - game.state.moon.targetZ });
      }
      game.draw();
      const gl = document.querySelector('canvas')!.getContext('webgl2')!;
      window.loseContext = gl.getExtension('WEBGL_lose_context')!;
    });
    const before = await page.screenshot();
    expect(await difference(page, before, await page.screenshot())).toBeLessThan(0.1);

    const event = (name: string, act: 'loseContext' | 'restoreContext') =>
      page.evaluate(
        ([name, act]) =>
          new Promise<void>((done) => {
            document.querySelector('canvas')!.addEventListener(name, () => done(), { once: true });
            window.loseContext![act]();
          }),
        [name, act] as const,
      );
    await event('webglcontextlost', 'loseContext');
    // The bay is really gone, and the game does not mind.
    await page.evaluate(() => window.undertow!.draw());
    expect(await difference(page, before, await page.screenshot())).toBeGreaterThan(10);

    await event('webglcontextrestored', 'restoreContext');
    expect(await difference(page, before, await page.screenshot())).toBeLessThan(0.1);

    // The game goes on, and so does the picture.
    await page.evaluate(() => window.undertow!.pause(false));
    await playSteps(page, 30);
    expect(await difference(page, before, await page.screenshot())).toBeGreaterThan(1);

    // Again, in the middle of play.
    await event('webglcontextlost', 'loseContext');
    await playSteps(page, 10);
    await event('webglcontextrestored', 'restoreContext');
    await playSteps(page, 10);
    await page.evaluate(() => window.undertow!.pause(true));
    const colours = await page.evaluate(() => {
      window.undertow!.draw();
      const gl = document.querySelector('canvas')!.getContext('webgl2')!;
      const pixels = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4);
      gl.readPixels(
        0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, pixels,
      );
      return new Set(new Uint32Array(pixels.buffer)).size;
    });
    expect(colours).toBeGreaterThan(1000);
  });
});

test('the picture is never stretched, even when the window says nothing', async ({ page }) => {
  await withGame(page, 'debug=paused', async () => {
    // As an iPhone web app: it opens short, then fills the screen without a resize event.
    const sizes = [[402, 780], [402, 874], [874, 402]] as const;
    for (const [width, height] of sizes) {
      await page.evaluate(
        ([width, height]) => {
          const { style } = document.querySelector('canvas')!;
          style.width = `${width}px`;
          style.height = `${height}px`;
        },
        [width, height],
      );
      const drawn = (): Promise<number[]> =>
        page.evaluate(() => {
          const { width, height } = document.querySelector('canvas')!;
          return [width / window.devicePixelRatio, height / window.devicePixelRatio];
        });
      // It is told of the size as it draws, and CI can take seconds for that.
      await expect.poll(drawn, { timeout: 10 * 60_000 }).toEqual([width, height]);
      // The camera has the same shape: a step along x and one up are as long as each other.
      const shape = await page.evaluate(() => {
        const m = window.undertow!.camera.matrix;
        return Math.hypot(m[1]!, m[5]!, m[9]!) / Math.hypot(m[0]!, m[4]!, m[8]!);
      });
      expect(shape).toBeCloseTo(width / height, 4);
    }
  });
});

test('nothing runs in a hidden tab, and time away is not made up for', async ({ page }) => {
  await withGame(page, 'debug', async () => {
    await playSteps(page, 6);
    const hide = (hidden: boolean): Promise<void> =>
      page.evaluate((hidden) => {
        Object.defineProperty(document, 'hidden', { value: hidden, configurable: true });
        document.dispatchEvent(new Event('visibilitychange'));
      }, hidden);
    await page.mouse.move(300, 200);
    await page.mouse.down();
    await hide(true);
    const { tick } = await moonNow(page);
    await page.waitForTimeout(1500);
    expect((await moonNow(page)).tick).toBe(tick);

    // A whole second and a half would be 90 steps. The first frames may take 3 each.
    const afterTwoFrames = page.evaluate(
      () =>
        new Promise<number>((done) => {
          const game = window.undertow!;
          document.addEventListener(
            'visibilitychange',
            () =>
              requestAnimationFrame(() =>
                requestAnimationFrame(() => requestAnimationFrame(() => done(game.state.tick))),
              ),
            { once: true },
          );
        }),
    );
    await hide(false);
    expect((await afterTwoFrames) - tick).toBeLessThanOrEqual(6);
    await playSteps(page, 6);
    // The moon was let go of when the page was hidden.
    expect(await page.evaluate(() => window.undertow!.state.moon.idle)).toBeGreaterThan(0);
  });
});

test('sand and gold show once there are some, the multiplier during a streak', async ({ page }) => {
  await withGame(page, 'debug=paused&resonance=2', async () => {
    await expect(page.locator('#sand')).toBeHidden();
    await expect(page.locator('#gold')).toBeHidden();
    await expect(page.locator('#distance')).toHaveText('0 mcarved');
    await expect(page.locator('#multiplier')).toHaveText('');
    await expect(page.locator('#hint')).toContainText('Drag the moon');
    await page.evaluate(() => {
      const { state } = window.undertow!;
      const step = (): void => window.undertow!.step({ held: true, moveX: 0, moveZ: 0 });
      state.sand = 1234.5;
      state.resonance.steps = 5;
      state.resonance.lastCrest = state.tick;
      for (let t = 0; t < 6; t++) step();
      window.undertow!.draw();
    });
    await expect(page.locator('#sand')).toHaveText('1,234sand');
    await expect(page.locator('#gold')).toBeHidden();
    await expect(page.locator('#multiplier')).toHaveText('×2.25');
  });
});
