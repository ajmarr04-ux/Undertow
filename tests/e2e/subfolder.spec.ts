import { expect, test } from '@playwright/test';
import { serveBuild } from '../subfolder';

test('the built page loads from a subfolder path', async ({ page }) => {
  const server = await serveBuild();
  const failures: string[] = [];
  const loaded: string[] = [];
  page.on('pageerror', (error) => failures.push(error.message));
  page.on('requestfailed', (request) => failures.push(request.url()));
  page.on('response', (response) => {
    // The browser asks for /favicon.ico on its own; the page does not.
    if (response.url().endsWith('/favicon.ico')) return;
    if (response.ok()) loaded.push(new URL(response.url()).pathname);
    else failures.push(`${response.status()} ${response.url()}`);
  });
  try {
    await page.goto(server.url, { waitUntil: 'networkidle' });
    await expect(page.locator('#app')).toHaveAttribute('data-ready', 'true');
    expect(failures).toEqual([]);
    expect(loaded).toContainEqual(expect.stringMatching(/^\/Undertow\/assets\/.+\.js$/));
    expect(loaded).toContainEqual(expect.stringMatching(/^\/Undertow\/assets\/.+\.css$/));
  } finally {
    server.close();
  }
});
