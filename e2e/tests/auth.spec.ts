import {test, expect} from './fixtures';

test('ordinary user cannot open administration or upload files', async ({userPage: page}) => {
  await page.goto('/en/admin/products');
  await expect(page.getByRole('heading', {name: 'Access denied', exact: true})).toBeVisible();
  const response = await page.request.post('/api/v1/admin/files/upload', {
    headers: {origin: process.env.E2E_BASE_URL!, 'content-type': 'application/octet-stream', 'x-file-name': 'forbidden.txt'},
    data: Buffer.from('This must never be stored'),
  });
  expect(response.status()).toBe(403);
});

test('confirmed logout revokes the application session', async ({adminPage: page}) => {
  await page.getByRole('button', {name: 'User panel', exact: true}).click();
  await page.getByRole('button', {name: 'Sign out', exact: true}).click();
  const dialog = page.getByRole('dialog', {name: 'Sign out', exact: true});
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', {name: 'Sign out', exact: true}).click();
  await expect(page.getByRole('button', {name: 'Sign in', exact: true})).toBeVisible();
  expect((await page.request.get('/api/v1/auth/session-status')).status()).toBe(401);
});
