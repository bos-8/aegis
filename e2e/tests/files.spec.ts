import {randomUUID} from 'node:crypto';
import {test, expect} from './fixtures';

test('administrator uploads, downloads and permanently deletes own file', async ({adminPage: page}) => {
  const name = `e2e-${randomUUID()}.txt`;
  const contents = Buffer.from('HoHoHack disposable browser upload\n');
  await page.goto('/en/admin/files');
  await page.getByRole('button', {name: 'Add file', exact: true}).click();
  const form = page.getByRole('form', {name: 'Add file', exact: true});
  await form.locator('input[type=file]').setInputFiles({name, mimeType: 'text/plain', buffer: contents});
  await form.getByRole('button', {name: 'Upload', exact: true}).click();
  await expect(form).toBeHidden();
  const row = page.getByRole('row').filter({has: page.getByText(name, {exact: true})});
  await expect(row).toBeVisible();
  const download = row.getByRole('link', {name: `Download ${name}, version 1`, exact: true});
  const href = await download.getAttribute('href');
  expect(href).toBeTruthy();
  const response = await page.request.get(href!);
  expect(response.status()).toBe(200);
  expect(await response.body()).toEqual(contents);
  // Public access to the exact same object must fail in a fresh request context.
  const anonymous = await page.context().browser()!.newContext({baseURL: process.env.E2E_BASE_URL});
  try { expect((await anonymous.request.get(href!)).status()).toBe(401); }
  finally { await anonymous.close(); }
  await row.getByRole('button', {name: `${name} — permanently delete all versions`, exact: true}).click();
  await page.getByRole('dialog', {name: 'Delete permanently', exact: true})
    .getByRole('button', {name: 'Delete permanently', exact: true}).click();
  await expect(row).toHaveCount(0);
  expect((await page.request.get(href!)).status()).toBe(404);
});
