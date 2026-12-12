import {randomUUID} from 'node:crypto';
import {test, expect} from './fixtures';

test('administrator creates, searches, edits and permanently deletes own product', async ({adminPage: page}) => {
  const code = `E2E-${randomUUID().slice(0, 12)}`.toUpperCase();
  const name = `E2E product ${code}`;
  await page.goto('/en/admin/products');
  await page.getByRole('link', {name: 'Add product', exact: true}).click();
  const create = page.locator('#product-create-panel');
  await create.locator('input[name=code]').fill(code);
  await create.locator('input[name=name]').fill(name);
  await create.locator('input[name=price]').fill('12.3456');
  await create.locator('textarea[name=description]').fill('Disposable E2E product');
  await create.getByRole('button', {name: 'Save product', exact: true}).click();
  await expect(page.getByText(name, {exact: true}).first()).toBeVisible();
  await page.locator('button[aria-controls="products-search-form"]').click();
  await page.locator('#products-search').fill(code);
  await page.locator('#products-search-form button[type=submit]').click();
  await expect(page).toHaveURL(new RegExp(`search=${code}`));
  await page.getByRole('button', {name: `${name} — edit product`, exact: true}).click();
  const edit = page.locator('#product-edit-panel');
  await edit.locator('input[name=name]').fill(`${name} edited`);
  await edit.getByRole('button', {name: 'Save product', exact: true}).click();
  await expect(edit).toBeHidden();
  await expect(page.getByText(`${name} edited`, {exact: true}).first()).toBeVisible();
  await page.getByRole('button', {name: `${name} edited — permanently delete product`, exact: true}).click();
  await page.getByRole('dialog', {name: 'Delete permanently', exact: true})
    .getByRole('button', {name: 'Delete permanently', exact: true}).click();
  await expect(page.getByText(`${name} edited`, {exact: true})).toHaveCount(0);
  await page.reload();
  await expect(page.getByText('No products match your criteria.', {exact: true})).toBeVisible();
});
