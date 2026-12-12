import {randomUUID} from 'node:crypto';
import {test, expect} from './fixtures';

test.skip(process.env.E2E_AGENT_LIVE !== '1', 'Run pnpm test:e2e:agent explicitly; this test calls Claude.');

test('@agent real Claude proposes a note, user confirms creation and permanent deletion', async ({userPage: page}) => {
  test.setTimeout(240_000);
  await page.goto('/en/chat');
  const privacy = page.getByRole('switch', {name: 'Anonymization', exact: true});
  await expect(privacy).toBeChecked();
  await privacy.uncheck();
  await expect(privacy).not.toBeChecked();
  const name = `E2E_AGENT_${randomUUID().replaceAll('-', '').slice(0, 12)}`;
  async function send(prompt: string) {
    const responsePromise = page.waitForResponse(response => new URL(response.url()).pathname === '/api/v1/chat' && response.request().method() === 'POST');
    await page.getByRole('textbox', {name: 'Message', exact: true}).fill(prompt);
    await page.getByRole('button', {name: 'Send', exact: true}).click();
    const response = await responsePromise;
    expect(response.status()).toBe(200);
    const events = (await response.text()).split('\n').filter(Boolean).map(line => JSON.parse(line));
    expect(events.filter(event => event.type === 'error').map(event => event.status)).toEqual([]);
    expect(events.some(event => event.type === 'done')).toBe(true);
    const saved = events.find(event => event.type === 'saved');
    return saved.conversation.uuid as string;
  }
  async function records(conversationUuid: string) {
    const response = await page.request.post('/api/v1/agent/tools', {headers: {Origin: new URL(page.url()).origin},
      data: {conversationUuid, name: 'database_read', input: {collection: 'records'}}});
    expect(response.status()).toBe(200);
    const body = await response.json();
    expect(body.isError).toBe(false);
    return JSON.parse(body.content).rows as {uuid: string; version: number; title: string}[];
  }
  const conversation = await send(`Use database_write to prepare a new record: collection records, title ${name}, content A synthetic browser test note, classification ai_allowed. Ask me to confirm using the application card. Do not claim execution.`);
  const panel = page.getByRole('region', {name: 'Confirm change', exact: true});
  await expect(panel.locator('[data-agent-approval]')).toHaveCount(1);
  expect(await records(conversation)).toEqual([]);
  await panel.getByRole('button', {name: 'Approve this operation', exact: true}).click();
  await expect(panel.getByText('Operation applied.', {exact: true})).toBeVisible();
  const created = (await records(conversation)).find(row => row.title === name);
  expect(created).toBeTruthy();
  await privacy.check();
  await expect(privacy).toBeChecked();
  await send(`Use database_delete to prepare permanent deletion: collection records, uuid ${created!.uuid}, expectedVersion ${created!.version}. Ask for confirmation using the application card.`);
  await expect(panel.locator('[data-agent-approval]')).toHaveCount(1);
  expect((await records(conversation)).some(row => row.uuid === created!.uuid)).toBe(true);
  await panel.getByRole('button', {name: 'Approve this operation', exact: true}).click();
  await expect(panel.locator('[data-agent-approval]')).toHaveCount(0);
  expect((await records(conversation)).some(row => row.uuid === created!.uuid)).toBe(false);
});
