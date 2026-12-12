import {test as base, expect, type Page} from '@playwright/test';

export {expect};
export async function login(page: Page, role: 'ADMIN' | 'USER' = 'ADMIN') {
  const username = process.env[`E2E_${role}_EMAIL`];
  const password = process.env[`E2E_${role}_PASSWORD`];
  if (!username || !password) throw new Error('Run tests through pnpm test:e2e to provision disposable accounts.');
  await page.goto('/en');
  await page.getByRole('button', {name: 'Sign in', exact: true}).click();
  await expect(page.locator('input[name=username]')).toBeVisible();
  expect(new URL(page.url()).origin).toBe(new URL(process.env.E2E_ISSUER!).origin);
  await page.locator('input[name=username]').fill(username);
  await page.locator('input[name=password]').fill(password);
  await page.locator('#kc-login').click();
  await page.waitForURL(url => url.origin === new URL(process.env.E2E_BASE_URL!).origin && !url.pathname.startsWith('/api/'));
  await expect(page.getByRole('button', {name: 'User panel', exact: true})).toBeVisible();
}

export const test = base.extend<{adminPage: Page; userPage: Page}>({
  page: async ({page}, use, testInfo) => {
    const failures: {path: string; status: number}[] = [];
    page.on('response', response => {
      if (response.status() >= 500) failures.push({path: new URL(response.url()).pathname, status: response.status()});
    });
    try { await use(page); }
    finally {
      if (failures.length && testInfo.status !== testInfo.expectedStatus) {
        await testInfo.attach('http-errors', {body: JSON.stringify(failures, null, 2), contentType: 'application/json'});
      }
    }
  },
  adminPage: async ({page}, use) => { await login(page); await use(page); },
  userPage: async ({page}, use) => { await login(page, 'USER'); await use(page); },
});
