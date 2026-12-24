import { expect, test } from '@playwright/test';
import { serveBuild } from '../../tests/subfolder';

// Spec 12 sizes. Views and seas are added here as they are built.
const sizes = [
  { width: 390, height: 760 },
  { width: 1280, height: 800 },
];

for (const viewport of sizes) {
  test(`picture at ${viewport.width}x${viewport.height}`, async ({ page }) => {
    const server = await serveBuild();
    try {
      await page.setViewportSize(viewport);
      await page.goto(server.url);
      await expect(page.locator('#app')).toHaveAttribute('data-ready', 'true');
      await page.screenshot({ path: `shots/start-${viewport.width}x${viewport.height}.png` });
    } finally {
      server.close();
    }
  });
}
