import { expect, holdKioskAwake, test } from './fixtures';

test.use({ viewport: { width: 1920, height: 1080 }, hasTouch: true });

test('signage loads compact floor maps and keeps shop selection and directions interactive', async ({
  page,
}) => {
  const floorRequests: string[] = [];
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname;
    if (path.startsWith('/maps/')) floorRequests.push(path);
  });
  await page.goto('/?device=K-001&signage=1');
  await holdKioskAwake(page);

  const ground = page.locator('.ground-floor-source[data-detection-status="ready"]');
  await expect(ground.locator('[data-signage-backdrop]')).toHaveCount(1);
  expect(await ground.locator('*').count()).toBeLessThan(2500);

  await page.getByRole('button', { name: 'Show First Floor', exact: true }).tap();
  const first = page.locator('.first-floor-source[data-map-status="ready"]');
  await expect(first.locator('[data-signage-backdrop]')).toHaveCount(1);
  expect(await first.locator('*').count()).toBeLessThan(2500);
  const cinema = first.getByRole('button', { name: /Cinépolis.*Unit/ }).first();
  await cinema.tap();
  await expect(page.getByRole('heading', { name: 'Cinépolis', exact: true })).toBeVisible();

  await page.getByRole('button', { name: /Search shops, dining/ }).tap();
  await page.getByRole('textbox', { name: 'Search stores and amenities' }).fill('Starbucks');
  await page.locator('.explorer-search-result').filter({ hasText: 'Starbucks' }).first().tap();
  await page.getByRole('button', { name: 'Get Directions', exact: true }).tap();
  await page.getByRole('combobox', { name: 'Destination' }).selectOption('ground-tenant-cafe-dori');
  await expect(page.locator('.directory-route-line').first()).toBeVisible();

  expect(floorRequests).toContain('/maps/ground-floor-signage.svg');
  expect(floorRequests).toContain('/maps/first-floor-signage.svg');
  expect(floorRequests.some((path) => path.endsWith('-floor-directory.svg'))).toBe(false);
});
