import {test,describe} from '@e2e-dev/web';
import {expect} from 'e2e';
import {login,send,inspector,conversation,until} from './browser-helpers.mjs';

describe('Chat anonymization',()=>{
 test('protected chat preserves stable aliases, Markdown, hover highlighting and history',async({app,screen,browser,request})=>{
  const ui={app,screen,browser,request};
  await login(ui);
  const email='alice.synthetic@example.invalid',company='Example Technologies';
  const firstReply=await send(ui,`Greet me by my profile first name, then return a Markdown table with columns Field and Value and rows Company ${company}, Repeated company ${company}, Email ${email}. No code fence.`);
  const uuid=await conversation(ui);
  expect(firstReply).toContain('Alicja');expect(firstReply).not.toContain('CHAT_CURRENT_USER_NAME');expect(firstReply).not.toContain(email);
  expect(await ui.browser.evaluate(()=>Boolean(document.querySelector('[data-chat-message="assistant"] table')))).toBe(true);
  expect(await ui.browser.evaluate(()=>document.querySelectorAll('[data-chat-processing] [data-status="complete"]').length)).toBe(4);
  const row=await inspector(ui,company);expect(row.token).toMatch(/^\[FIRMA_\d+\]$/);
  await ui.browser.mouse.move(row.x,row.y);
  await until(ui,()=>ui.browser.evaluate(token=>document.querySelectorAll('[data-chat-token][data-selected="true"]').length>1&&
   Array.from(document.querySelectorAll('[data-chat-token][data-selected="true"]')).every(mark=>mark.getAttribute('data-chat-token')===token),row.token),'linked token highlighting');
  const secondReply=await send(ui,`Return a Markdown table with one company row: ${company}. No extra words.`);
  expect(secondReply).toContain(row.token);
  expect(await ui.browser.evaluate(value=>Array.from(document.querySelectorAll('[data-chat-message="user"]')).some(element=>element.textContent?.includes(value)),company)).toBe(false);
  await ui.browser.reload();await ui.screen.getByRole('button','History').tap();
  await ui.browser.locator(`[data-chat-history-item="${uuid}"]`).tap();
  // Wait for this specific selection to finish. selectChat closes panels when
  // its asynchronous history load completes; opening one earlier races it.
  await ui.browser.locator(`[data-chat-conversation="${uuid}"][data-chat-pending="false"]`).waitFor();
  const restored=await inspector(ui,company);expect(restored.token).toBe(row.token);
  await expect(ui.screen.getByRole('switch','Safe mode')).toBeChecked();
 });
});

