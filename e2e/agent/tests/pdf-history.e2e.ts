import {readFile} from 'node:fs/promises';
import {test,describe} from '@e2e-dev/web';
import {expect} from 'e2e';
import {login,observer,conversation,until} from './browser-helpers.mjs';

describe('PDF privacy workspace',()=>{
 test('upload runs local PII before Send; linked PDF panes survive reload; Bob cannot read Alice history or attachment',async({app,screen,browser,request})=>{
  const ui={app,screen,browser,request};const fixture=await observer(ui,'/fixture',{rule:'PDF'});
  await login(ui,'alice');let chatPosts=0;
  await browser.route('**/api/v1/chat',async route=>{chatPosts++;await route.continue();});
  const original=await readFile('/samples/Commercial Invoice.pdf');
  // Padding keeps the PDF unchanged while exercising an actual upload above the old 2 MiB limit.
  const bytes=Buffer.concat([original,Buffer.from('\n%'+ ' '.repeat(3*1024*1024))]);
  await browser.evaluate(({base64,name})=>{
   const data=Uint8Array.from(atob(base64),character=>character.charCodeAt(0)),transfer=new DataTransfer();
   transfer.items.add(new File([data],name,{type:'application/pdf'}));
   const input=document.querySelector('[data-chat-composer] input[type=file]') as HTMLInputElement;
   input.files=transfer.files;input.dispatchEvent(new Event('change',{bubbles:true}));
  },{base64:bytes.toString('base64'),name:fixture.name});
  await browser.locator('[data-pdf-workspace] progress').waitFor();
  await until(ui,async()=>{
   const state=await browser.evaluate(()=>({status:document.querySelector('[data-pdf-workspace]')?.getAttribute('data-pdf-status')??null,
    brief:document.querySelector('[data-notification-strip]')?.textContent??''}));
   if(state.status==='failed')throw new Error('PDF preflight/render failed: '+await browser.evaluate(()=>document.querySelector('[data-pdf-workspace]')?.getAttribute('data-pdf-error')??'unknown'));return state.status==='ready'&&state.brief.includes('PDF uploaded');
  },'successful PDF preflight and short notification',180000);
  await browser.locator('[data-pdf-pair][data-ready="true"]').waitFor();
  const uuid=await conversation(ui);const snapshot=await observer(ui,'/snapshot',{id:fixture.id,conversationUuid:uuid});
  expect(chatPosts).toBe(0);expect(snapshot.providerTurns).toBe(0);expect(snapshot.previews).toBe(1);expect(snapshot.messages).toBe(1);
  expect(await browser.evaluate(()=>document.querySelectorAll('[data-pdf-pair] canvas').length)).toBe(2);
  expect(await browser.evaluate(()=>{
   const canvases=Array.from(document.querySelectorAll('[data-pdf-pair] canvas')) as HTMLCanvasElement[];
   const before=canvases[0].getContext('2d')!.getImageData(0,0,canvases[0].width,canvases[0].height).data;
   const after=canvases[1].getContext('2d')!.getImageData(0,0,canvases[1].width,canvases[1].height).data;
   let blacked=0;for(let i=0;i<before.length;i+=4)if(before[i]>200&&before[i+1]>200&&before[i+2]>200&&after[i]<32&&after[i+1]<32&&after[i+2]<32)blacked++;
   return blacked>100;
  })).toBe(true);
  const marker=await browser.evaluate(()=>{const node=document.querySelector('[data-pdf-finding]')!;node.scrollIntoView({block:'nearest'});const box=node.getBoundingClientRect();return {token:node.getAttribute('data-pdf-finding')!,x:box.x+box.width/2,y:box.y+box.height/2};});
  await browser.mouse.move(marker.x,marker.y);
  await until(ui,()=>browser.evaluate(()=>document.querySelectorAll('[data-pdf-token][data-active="true"]').length>=2),'linked PDF marks');
  await screen.getByRole('checkbox','Show tokens instead of black bars').tap();
  await until(ui,()=>browser.evaluate(()=>Array.from(document.querySelectorAll('[data-pdf-side="redacted"]')).some(node=>node.textContent?.startsWith('['))),'token preview');
  await browser.locator('[data-notification-trigger] button').tap();
  expect(await browser.evaluate(()=>Array.from(document.querySelectorAll('[data-notification-id]')).some(item=>item.textContent?.includes('PDF uploaded and saved')))).toBe(true);
  await browser.keyboard.press('Escape');
  await browser.reload();await browser.locator('[data-pdf-pair][data-ready="true"]').waitFor();
  expect(await conversation(ui)).toBe(uuid);
  await screen.getByRole('button','Back to chat').tap();
  await screen.getByRole('button','User panel').tap();await screen.getByRole('button','Sign out').tap();
  await screen.getByRole('button','Sign out').tap();await screen.getByRole('button','Sign in').waitFor();
  await login(ui,'bob');await screen.getByRole('button','History').tap();
  expect(await browser.evaluate(id=>document.querySelectorAll(`[data-chat-history-item="${id}"]`).length,uuid)).toBe(0);
  const denied=await browser.evaluate(async({uuid,attachment})=>({
   session:(await fetch('/api/v1/auth/session-status')).status,
   history:(await fetch('/api/v1/chat/conversations/'+uuid)).status,
   file:(await fetch('/api/v1/chat/attachments/'+attachment)).status,
  }),{uuid,attachment:snapshot.attachmentUuid});
  expect(denied.session).toBe(200);expect(denied.history).toBe(404);expect(denied.file).toBe(404);
  await browser.goto('/en/chat?conversation='+uuid);
  expect(await browser.evaluate(()=>document.querySelector('[data-chat-workspace]')!==null)).toBe(false);
 });
});
