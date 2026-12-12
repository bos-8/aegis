import {test, expect} from './fixtures';

for (const [locale, signIn] of [['en', 'Sign in'], ['pl', 'Zaloguj się']]) {
  test(`@smoke public homepage in ${locale}`, async ({page}) => {
    const response = await page.goto(`/${locale}`);
    expect(response?.status()).toBe(200);
    await expect(page.locator('html')).toHaveAttribute('lang', locale);
    await expect(page.getByRole('button', {name: signIn, exact: true})).toBeVisible();
    await expect(page.locator('main')).toBeVisible();
  });
}

test('@smoke anonymous upload is rejected', async ({request}) => {
  const response = await request.post('/api/v1/admin/files/upload', {
    headers: {origin: process.env.E2E_BASE_URL!, 'content-type': 'application/octet-stream', 'x-file-name': 'unauthorized.txt'},
    data: Buffer.from('This must never be stored'),
  });
  expect(response.status()).toBe(403);
});

test('@smoke administrator can open products and files', async ({adminPage: page}) => {
  for (const [route, heading] of [['products', 'Products'], ['files', 'Files']]) {
    await page.goto(`/en/admin/${route}`);
    await expect(page.getByRole('heading', {name: heading, exact: true})).toBeVisible();
    await expect(page.locator('tbody[aria-busy="true"]')).toHaveCount(0);
    await expect(page.getByRole('button', {name: 'Refresh table', exact: true})).toBeVisible();
  }
});

test('@smoke anonymous administration asks for login', async ({page}) => {
  await page.goto('/en/admin/products');
  await expect(page.getByRole('heading', {name: 'Sign in to continue', exact: true})).toBeVisible();
  await expect(page.getByRole('link', {name: 'Add product', exact: true})).toHaveCount(0);
});

test('@smoke public mobile homepage fits the viewport', async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  await page.goto('/en');
  await expect(page.locator('main')).toBeVisible();
  await expect(page.getByRole('button', {name: 'Sign in', exact: true})).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
