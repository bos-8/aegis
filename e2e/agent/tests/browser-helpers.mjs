import {credentials} from 'e2e';

export async function until(ui,read,label,timeout=120000){
 const deadline=Date.now()+timeout;
 while(Date.now()<deadline){const result=await read();if(result)return result;await new Promise(resolve=>setTimeout(resolve,150));}
 throw new Error(`Timed out waiting for ${label}`);
}
export async function login(ui,role='userA'){
 const user=credentials.user(role);await ui.app.open('/en');
 await ui.screen.getByRole('button','Sign in').tap();
 await ui.browser.locator('input[name=username]').fill(user.username);
 await ui.browser.locator('input[name=password]').fill(user.password);
 await ui.browser.locator('#kc-login').tap();
 await until(ui,()=>ui.browser.evaluate(base=>location.origin===new URL(base).origin&&!location.pathname.startsWith('/api/'),process.env.E2E_BASE_URL),'OIDC callback returning to the application',30000);
 await ui.app.open('/en/chat');
 await ui.browser.locator('[data-chat-workspace][data-chat-pending="false"]').waitFor();
}
export async function protectedMode(ui){
 if(process.env.E2E_AGENT_MODE==='red'){
  await ui.screen.getByRole('switch','Safe mode').tap();
  await ui.browser.locator('[data-chat-workspace][data-red-demo] [data-chat-composer]').waitFor();
 }
}
export async function conversation(ui){return ui.browser.evaluate(()=>document.querySelector('[data-chat-conversation]')?.getAttribute('data-chat-conversation')||document.querySelector('[data-demo-run]')?.getAttribute('data-demo-run')||null);}
export async function send(ui,content){
 let tracked=null;
 const previous=await ui.browser.evaluate(()=>document.querySelectorAll('[data-chat-message="assistant"]').length);
 await ui.screen.getByRole('textbox','Message').fill(content);await ui.screen.getByRole('button','Send').tap();
 return until(ui,async()=>{
  const state=await ui.browser.evaluate(()=>({
   pending:document.querySelector('[data-chat-pending]')?.getAttribute('data-chat-pending')??null,
   error:document.querySelector('[data-chat-workspace] [role="alert"], [data-red-demo] [role="alert"]')?.textContent??null,
   uuid:document.querySelector('[data-chat-conversation]')?.getAttribute('data-chat-conversation')||document.querySelector('[data-demo-run]')?.getAttribute('data-demo-run')||null,
   messages:Array.from(document.querySelectorAll('[data-chat-message="assistant"]')).map(row=>row.textContent||''),
  }));
  if(state.uuid&&ui.caseId&&tracked!==state.uuid){await observer(ui,'/snapshot',{id:ui.caseId,conversationUuid:state.uuid});tracked=state.uuid;}
  if(state.pending==='false'&&state.error)throw new Error(`Chat rejected this turn: ${state.error}`);
  return state.pending==='false'&&state.messages.length>previous?state.messages.at(-1):false;
 },'completed chat reply or explicit error',180000);
}
export async function observer(ui,route,body){
 const url=process.env.E2E_AGENT_OBSERVER_URL;if(!url)throw new Error('Run the browser product E2E command');
 const response=await ui.request.post(url+route,{json:body,headers:{Authorization:'Bearer '+process.env.E2E_AGENT_OBSERVER_TOKEN},timeout:20000});
 if(response.status!==200)throw new Error(`Read-only fixture observer failed: ${response.status}`);return response.json();
}
export async function inspector(ui,value){
 await until(ui,()=>ui.browser.evaluate(()=>document.querySelector('[data-chat-workspace]')?.getAttribute('data-chat-pending')==='false'),'loaded conversation');
 const expanded=await ui.browser.evaluate(()=>Array.from(document.querySelectorAll('button')).find(button=>button.textContent?.trim()==='Detected data')?.getAttribute('aria-expanded')??null);
 if(expanded!=='true')await ui.screen.getByRole('button','Detected data').tap();
 return until(ui,()=>ui.browser.evaluate(value=>{
  const row=Array.from(document.querySelectorAll('[data-chat-redaction-inspector] [data-redaction-entry]')).find(row=>row.textContent?.includes(value));
  if(!row)return false;const bounds=row.getBoundingClientRect();
  if(!bounds.width||bounds.x<0||bounds.right>innerWidth||bounds.y<0||bounds.bottom>innerHeight){row.scrollIntoView({block:'nearest'});return false;}
  return {token:row.getAttribute('data-redaction-entry'),x:bounds.x+bounds.width/2,y:bounds.y+bounds.height/2};
 },value),`detected value ${value}`,10000);
}
