import {test, expect, login} from './fixtures';

const products = '/en/admin/products';
const isRead = (response: import('@playwright/test').Response) =>
  new URL(response.url()).pathname === products && response.request().method() === 'POST';

async function ready(page: import('@playwright/test').Page) {
  await page.goto(products);
  await expect(page.locator('[data-table-refresh]:enabled')).toHaveCount(1);
  await expect(page.locator('[data-table-refresh]')).toHaveCount(1);
}

test('@tables refresh click, hold, animation and automatic refresh', async ({page}) => {
  test.setTimeout(120_000);
  await page.clock.install();
  await login(page);
  await page.emulateMedia({reducedMotion: 'no-preference'});
  await ready(page);
  const refresh = page.locator('[data-table-refresh]');
  let reads = 0;
  page.on('request', request => { if (new URL(request.url()).pathname === products && request.method() === 'POST') reads++; });
  const manual = page.waitForResponse(isRead);
  await refresh.click();
  expect((await manual).ok()).toBe(true);
  await expect(refresh).toBeEnabled();
  const count = reads;
  const box = await refresh.boundingBox();
  expect(box).toBeTruthy();
  await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
  await page.mouse.down();
  await expect(page.locator('.ui-refresh-hold-progress circle')).toBeVisible();
  await expect(page.locator('.ui-refresh-hold-progress circle')).toHaveCSS('animation-name', 'ui-refresh-hold');
  await expect(refresh).toHaveAttribute('data-auto-refresh', 'true');
  await page.mouse.up();
  expect(reads).toBe(count);
  await expect(refresh).toHaveAttribute('aria-pressed', 'true');
  await expect(refresh.locator('[data-refresh-icon]')).toHaveCSS('animation-name', 'ui-auto-refresh-cycle');
  const automatic = page.waitForResponse(isRead);
  await page.clock.fastForward(30_000);
  expect((await automatic).ok()).toBe(true);
  await expect(refresh).toBeEnabled();
  await refresh.press('Shift+Enter');
  await expect(refresh).toHaveAttribute('data-auto-refresh', 'false');
  const stopped = reads;
  await page.clock.fastForward(60_000);
  expect(reads).toBe(stopped);
});

test('@tables column draft, cancel, apply, ordering and reset', async ({adminPage: page}) => {
  await page.setViewportSize({width: 1500, height: 1100});
  await ready(page);
  const columns = page.locator('[data-table-columns]');
  const panel = page.getByRole('group', {name: 'Columns', exact: true});
  const currency = page.locator('thead [data-column-key="currency"]');
  await expect(currency).toBeVisible();
  await columns.click();
  await expect(panel).toBeVisible();
  await expect(panel.locator('[data-column-settings="actions"], [data-column-settings="selection"]')).toHaveCount(0);
  await panel.locator('[data-column-settings="currency"]').getByRole('button', {name: 'Hide', exact: true}).click();
  await expect(currency).toBeVisible();
  await panel.getByRole('button', {name: 'Cancel', exact: true}).click();
  await expect(currency).toBeVisible();
  await columns.click();
  await panel.locator('[data-column-settings="name"]').getByRole('button', {name: 'Move up: Name', exact: true}).click();
  await panel.getByRole('button', {name: 'Apply', exact: true}).click();
  await expect(page.locator('thead th').nth(1)).toHaveAttribute('data-column-key', 'name');
  await expect(page.locator('thead th').first()).toHaveAttribute('data-column-key', 'selection');
  await expect(page.locator('thead th').last()).toHaveAttribute('data-column-key', 'actions');
  const visibleKeys = () => page.locator('thead th:visible').evaluateAll(nodes => nodes.map(node => node.getAttribute('data-column-key')));
  const beforeHide = await visibleKeys();
  await panel.locator('[data-column-settings="currency"]').getByRole('button', {name: 'Hide', exact: true}).click();
  await panel.getByRole('button', {name: 'Apply', exact: true}).click();
  await expect(currency).toBeHidden();
  expect(await visibleKeys()).toEqual(beforeHide.filter(key => key !== 'currency'));
  await panel.locator('[data-column-settings="currency"]').getByRole('button', {name: 'Always show', exact: true}).click();
  await panel.getByRole('button', {name: 'Apply', exact: true}).click();
  expect(await visibleKeys()).toEqual(beforeHide);
  // Hiding the first data column must not hide the rest or be blocked by its index.
  await panel.locator('[data-column-settings="name"]').getByRole('button', {name: 'Hide', exact: true}).click();
  await panel.getByRole('button', {name: 'Apply', exact: true}).click();
  expect(await visibleKeys()).toEqual(beforeHide.filter(key => key !== 'name'));

  await panel.getByRole('button', {name: 'Reset automatic layout', exact: true}).click();
  await expect(currency).toBeVisible();
  await expect(page.locator('thead th').nth(1)).toHaveAttribute('data-column-key', 'code');
  await page.screenshot({path: test.info().outputPath('columns-desktop.png'), fullPage: true});
  await panel.getByRole('button', {name: 'Close columns', exact: true}).click();
  await expect(columns).toBeFocused();
});

test('@tables drag a column to hidden and apply a one-column phone profile', async ({adminPage: page}) => {
  test.setTimeout(120_000);
  await page.setViewportSize({width: 1500, height: 1200});
  await ready(page);
  await page.locator('[data-table-columns]').click();
  const panel = page.getByRole('group', {name: 'Columns', exact: true});
  const handle = panel.locator('[data-column-settings="currency"]').getByRole('button', {name: 'Drag column: Currency', exact: true});
  const drop = panel.locator('[data-column-hidden-drop-target]');
  const from = await handle.boundingBox(), to = await drop.boundingBox();
  expect(from && to).toBeTruthy();
  await page.mouse.move(from!.x + from!.width / 2, from!.y + from!.height / 2);
  await page.mouse.down();
  await page.mouse.move(to!.x + to!.width / 2, to!.y + to!.height / 2, {steps: 12});
  await expect(page.locator('[data-column-drag-preview]')).toBeVisible();
  await page.mouse.up();
  await expect(page.locator('[data-column-drag-preview]')).toHaveCount(0);
  await panel.getByRole('button', {name: 'Apply', exact: true}).click();
  await expect(page.locator('thead [data-column-key="currency"]')).toBeHidden();
  const phoneLimit = panel.getByRole('slider', {name: 'Number of visible columns: Phone', exact: true});
  const grip = await phoneLimit.boundingBox();
  const price = await panel.locator('[data-column-settings="price"]').boundingBox();
  expect(grip && price).toBeTruthy();
  await page.mouse.move(grip!.x + grip!.width / 2, grip!.y + grip!.height / 2);
  await page.mouse.down();
  await page.mouse.move(grip!.x + grip!.width / 2, price!.y + price!.height, {steps: 8});
  await expect(phoneLimit).toHaveAttribute('aria-valuenow', '3');
  await page.mouse.up();
  await phoneLimit.press('Home');
  await expect(phoneLimit).toHaveAttribute('aria-valuenow', '1');
  await panel.getByRole('button', {name: 'Apply', exact: true}).click();
  await panel.getByRole('button', {name: 'Close columns', exact: true}).click();
  await page.setViewportSize({width: 390, height: 844});
  await expect(page.locator('thead th:visible')).toHaveCount(3);
  await expect(page.locator('thead [data-column-key="selection"]')).toBeVisible();
  await expect(page.locator('thead [data-column-key="actions"]')).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({path: test.info().outputPath('columns-phone.png'), fullPage: true});
  await page.locator('[data-table-columns]').click();
  const codeRow = panel.locator('[data-column-settings="code"]');
  await expect(codeRow.getByRole('button', {name: 'Hide', exact: true})).toBeDisabled();
  await panel.locator('[data-column-settings="name"]').getByRole('button', {name: 'Always show', exact: true}).click();
  await codeRow.getByRole('button', {name: 'Hide', exact: true}).click();
  await panel.getByRole('button', {name: 'Apply', exact: true}).click();
  await expect(page.locator('thead th:visible')).toHaveCount(3);
  await expect(page.locator('thead [data-column-key="name"]')).toBeVisible();
  await expect(page.locator('thead [data-column-key="code"]')).toBeHidden();
  await panel.getByRole('button', {name: 'Close columns', exact: true}).click();
  await page.setViewportSize({width: 1500, height: 1100});
  await expect(page.locator('thead [data-column-key="code"]')).toBeVisible();

});


test('@tables shared toolbar and column metadata work on every administrative table', async ({adminPage: page}) => {
  test.setTimeout(180_000);
  for (const [route, count] of [['users', 7], ['files', 7], ['products', 9], ['tags', 6], ['queue', 7], ['settings', 7]] as const) {
    await page.goto(`/en/admin/${route}`);
    // Streaming hydration can briefly retain the fallback and resolved toolbar together.
    await expect(page.locator('[data-table-refresh]:enabled')).toHaveCount(1);
    await expect(page.locator('[data-table-refresh]')).toHaveCount(1);
    const headers = page.locator('[data-table-region] thead th');
    await expect(headers).toHaveCount(count);
    await expect(page.locator('[data-table-region] thead th:not([data-column-key])')).toHaveCount(0);
    await page.locator('[data-table-columns]').click();
    const panel = page.getByRole('group', {name: 'Columns', exact: true});
    await expect(panel).toBeVisible();
    await expect(panel.locator('[data-column-profile]')).toHaveCount(4);
    await expect(panel.locator('[data-column-settings="actions"], [data-column-settings="selection"]')).toHaveCount(0);
    await panel.getByRole('button', {name: 'Close columns', exact: true}).click();
  }
});


test('@tables dashboard, monitoring and queue use one hold-to-auto refresh control', async ({adminPage: page}) => {
  test.setTimeout(180_000);
  for (const [route, automatic] of [['', true], ['/monitoring', false], ['/queue', false]] as const) {
    await page.goto(`/en/admin${route}`);
    const refresh = page.locator('[data-table-refresh]');
    await expect(refresh).toHaveCount(1);
    await expect(refresh).toBeEnabled();
    await expect(refresh).toHaveAttribute('data-auto-refresh', String(automatic));
    await expect(page.getByRole('button', {name: 'Auto-refresh', exact: true})).toHaveCount(0);
    const read = page.waitForResponse(response => new URL(response.url()).pathname === `/en/admin${route}` && response.request().method() === 'POST');
    await refresh.click();
    expect((await read).ok()).toBe(true);
    await expect(refresh).toBeEnabled();
    const box = await refresh.boundingBox();
    expect(box).toBeTruthy();
    await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
    await page.mouse.down();
    await expect(page.locator('.ui-refresh-hold-progress circle')).toBeVisible();
    await expect(refresh).toHaveAttribute('data-auto-refresh', String(!automatic));
    await page.mouse.up();
    await refresh.press('Shift+Enter');
    await expect(refresh).toHaveAttribute('data-auto-refresh', String(automatic));
  }
});
